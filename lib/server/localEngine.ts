import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { DirectionId, OttId, RecommendRequest } from "@/types/api";
import { coupangOf, ottsOf } from "./tmdb";
import { AiError, BudgetError, aiReady } from "./openai";
import { pickRanked, SKIP_REASON_FALLBACK, splitText, type Ranked } from "./ragAi";
import { AI_CANDIDATES, SAMPLE_POOL, TENDER } from "./ragConstants";
import type { RagCandidate, RagResult } from "./recommendRag";

// 예전 엔진(movie_film, 2026-11-12): 영화 6,682편을 파일 하나에 담아 두고 메모리에서 찾는다.
// 켜는 법: RECOMMEND_ENGINE=local. OpenAI 키 하나로 동작한다(Supabase·Gateway 필요 없음).
// 흐름: 문장 나누기(splitText) → 찾는 문장을 벡터로 → 6,682편과 비교 → 위쪽 30편 중 12편 → AI가 5편 순위와 이유(pickRanked).
// 그 뒤(TMDB로 OTT 확인·거르기·고민했던 후보)는 pickMovie.ts가 영화 표 RAG와 똑같이 처리한다.
// 데이터: data/local/movies.rag.json + movies.vec.bin (scripts/movies/collect.mjs → embed.mjs가 만든다. 줄거리·장르·키워드를 벡터로 만듦)
// 12/2부터 37,608편: 연도별 많이 본 영화 + 한국 OTT 6곳(TMDB 5곳 목록·쿠팡플레이 작품 페이지)에 있는 영화 전부

const MODEL = "text-embedding-3-large"; // 데이터를 만든 모델·차원과 같아야 한다. 다르면 질문과 영화가 다른 공간에 놓인다
const DIMS = 512;
const FAME_WEIGHT = 0.012; // 분위기가 비슷한 후보 사이에서는 많이 알려진 영화를 조금 앞세운다(예전 엔진 값)
const EMBED_TIMEOUT_MS = 4000;
const SPLIT_TIMEOUT_MS = 2500;
const PICK_TIMEOUT_MS = 10000;
const AFTER_PICK_RESERVE_MS = 3000; // 고르기 뒤 TMDB 확인·상세 주소 조회 몫
const OTT_BATCH = 40; // 한 번에 TMDB에 OTT를 묻는 편수(동시 요청 한도 안)
const OTT_SCAN_MAX = 400; // 내 OTT 영화를 찾아 내려가는 깊이(방향 점수로 다시 매긴 범위와 같다)
const OTT_CHECK_MS = 3500; // OTT 확인에 쓰는 시간. 한 번 물은 영화는 6시간 기억해 다음부터는 거의 0초
const MIN_MINE = 5; // OTT를 안 골랐을 때 고르기 AI에게 보여 줄 최소 편수
const OVERVIEW_MAX = 220; // AI에게 보여 줄 줄거리 길이. 12편이라 길면 고르기가 느려진다
// 마음이 약해진 사람에게 내밀지 않을 장르 (예전 엔진의 excludeGenres와 같은 생각)
const HARSH_FOR_TENDER = ["공포"];
// 애니메이션을 바라는 말. 이 말이 없으면 고르기 AI에게 보여 줄 12편 중 애니메이션은 ANI_MAX편까지
const WANTS_ANI = /애니|만화|아이(랑|와|들|하고)|애들|조카|어린이|키즈|픽사|지브리|디즈니 ?(영화|애니)/;
const ANI_MAX = 2;
// AI가 고른 5편 뒤에 예비 후보를 붙여 이 편수까지 채운다. pickMovie가 확인하는 최대 편수(CANDIDATES 8)와 같다
const BACKUP_TO = 8;
// 예비 후보의 추천 이유(결과 화면에서 그 후보로 바꿔 볼 때 보인다). AI가 쓰지 않았으므로 어느 영화에나 맞는 말로 둔다
const BACKUP_PICK_REASON = "지금 마음에 어울릴 만한 영화예요.";

type LocalMovie = {
  id: number;
  title: string;
  originalTitle: string;
  year: number | null;
  language: string;
  genres: string[];
  tagline: string;
  overview: string;
  votes?: number;
  // 미리 계산한 방향 점수(0~1, 규칙·기준 문장으로 만듦, LLM 없음). 22,251편 데이터부터 있다
  dir?: Partial<Record<DirectionId, number>>;
};

type LocalFile = { model: string; dims: number; count: number; movies: LocalMovie[]; vectorsFile: string; vectorFormat: string };

// 벡터는 data/local/movies.vec.bin에 8비트 정수로 담겨 있다(scripts/movies/vecfile.mjs): [영화별 Float32 배율][영화별 Int8 × 512].
// 37,608편을 float32 글(base64)로 담으면 103MB라 GitHub 파일 한도를 넘어 줄였다. 위쪽 30편 겹침 99.4%(12/2 실측).
let store: { movies: LocalMovie[]; q: Int8Array; scales: Float32Array } | null = null;

function getStore() {
  if (store) return store;
  const dir = path.join(process.cwd(), "data/local");
  const file = JSON.parse(readFileSync(path.join(dir, "movies.rag.json"), "utf8")) as LocalFile;
  if (file.model !== MODEL || file.dims !== DIMS) throw new Error(`영화 데이터(${file.model}, ${file.dims})가 서버 설정과 다릅니다`);
  if (file.vectorFormat !== "int8-scaled") throw new Error(`영화 벡터 형식(${file.vectorFormat})을 읽을 수 없습니다`);
  const n = file.movies.length;
  const bytes = Uint8Array.from(readFileSync(path.join(dir, file.vectorsFile)));
  if (bytes.length !== n * 4 + n * DIMS) throw new Error("영화 데이터의 벡터 개수가 맞지 않습니다");
  store = { movies: file.movies, scales: new Float32Array(bytes.buffer, 0, n), q: new Int8Array(bytes.buffer, n * 4, n * DIMS) };
  return store;
}

// 영화별 한국 OTT(구독·무료·광고). scripts/collect-otts.mjs가 TMDB에서 미리 모은다.
// 있으면 2만여 편 전체를 고른 OTT로 먼저 좁히고, 없으면(파일 없음) 요청마다 TMDB에 묻는 onMyOtt로 돌아간다.
// OTT 목록은 바뀌므로 마지막 확인은 pickMovie가 그 순간의 TMDB 정보로 한 번 더 한다.
let ottMap: Record<string, OttId[]> | null | undefined;
function getOttMap() {
  if (ottMap !== undefined) return ottMap;
  try {
    ottMap = (JSON.parse(readFileSync(path.join(process.cwd(), "data/local/otts.json"), "utf8")) as { otts: Record<string, OttId[]> }).otts;
  } catch {
    ottMap = null;
  }
  return ottMap;
}

export const localReady =() => process.env.RECOMMEND_ENGINE === "local" && aiReady();

async function embed(text: string, timeoutMs: number): Promise<number[]> {
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: MODEL, input: text, dimensions: DIMS }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new AiError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
  }
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 402 || /insufficient_quota|billing/i.test(body)) throw new BudgetError(body.slice(0, 200));
    throw new AiError(`embed http ${res.status}`);
  }
  const vec: unknown = (await res.json())?.data?.[0]?.embedding;
  if (!Array.isArray(vec) || vec.length !== DIMS) throw new AiError("embed empty");
  return vec as number[];
}

// 설계 v2 점수식: 점수 = 0.5·방향 점수 + 0.35·문장 유사도 + 0.1·지명도 (무게 차이 항은 무게 기준을 정한 뒤 더한다)
// 문장 유사도만 쓰면 "외로운데 힘 나는 영화"에서 외로움을 다룬 영화가 위로 올라와 바람이 묻혔다(12/2 평가 30문장).
// 유사도 위쪽 RERANK_POOL편 안에서만 다시 매겨, 문장과 상관없는 영화가 방향 점수만으로 올라오지 않게 한다.
const RERANK_POOL = 400;
const W_DIR = 0.5;
const W_SIM = 0.35;
const W_FAME = 0.1;
export function rerankByDirection(scored: { m: LocalMovie; score: number }[], direction: DirectionId): void {
  const pool = scored.slice(0, RERANK_POOL);
  if (!pool.length || pool.every((s) => s.m.dir?.[direction] == null)) return; // 예전 데이터(방향 점수 없음)면 그대로
  const hi = pool[0].score;
  const lo = pool[pool.length - 1].score;
  const span = hi - lo || 1;
  const final = new Map(
    pool.map((s) => [
      s,
      W_DIR * (s.m.dir?.[direction] ?? 0) + W_SIM * ((s.score - lo) / span) + W_FAME * Math.min(1, Math.log10((s.m.votes ?? 0) + 1) / 4),
    ]),
  );
  // 뒤에서 12편을 점수 순으로 다시 늘어놓으므로 점수도 새 값으로 바꿔 둔다
  for (const s of pool) s.score = final.get(s)!;
  pool.sort((a, b) => b.score - a.score);
  scored.splice(0, pool.length, ...pool);
}

// 본 뒤 '좋아졌어요'라고 한 영화(req.liked)와 결이 비슷한 영화를 조금 앞세운다 (12/3 태오: "다음 추천에 참고할게요"를 실제로 지키기)
// - 좋았던 영화들의 벡터(줄거리·장르·키워드)를 평균 내 '취향 방향'을 만들고, 위쪽 RERANK_POOL편 각각과 얼마나 가까운지 잰다
// - 가까운 정도를 400편 안에서 0~1로 펴서 W_LIKED만큼 더한다. 방향(0.5)·문장(0.35)보다 작게 둬서, 지금 마음에 맞는 영화가 먼저다
// - 좋았던 영화 자체는 후보에서 뺀다(이미 본 영화라 다시 내밀지 않는다)
const W_LIKED = 0.25;
let indexById: Map<number, number> | null = null;
function vecIndex(id: number) {
  const { movies } = getStore();
  indexById ??= new Map(movies.map((m, i) => [m.id, i]));
  return indexById.get(id);
}
function likedTaste(liked: { id: number }[]): Float32Array | null {
  const { q, scales } = getStore();
  const taste = new Float32Array(DIMS);
  let n = 0;
  for (const s of liked) {
    const i = vecIndex(s.id);
    if (i === undefined) continue; // 데이터에 없는 영화는 건너뛴다
    const base = i * DIMS;
    for (let d = 0; d < DIMS; d++) taste[d] += q[base + d] * scales[i];
    n++;
  }
  if (!n) return null;
  let len = 0;
  for (let d = 0; d < DIMS; d++) len += taste[d] * taste[d];
  len = Math.sqrt(len) || 1;
  for (let d = 0; d < DIMS; d++) taste[d] /= len;
  return taste;
}
export function boostLiked(scored: { m: LocalMovie; score: number }[], liked: { id: number }[]): void {
  if (!liked.length) return;
  const taste = likedTaste(liked);
  if (!taste) return;
  const { q, scales } = getStore();
  const pool = scored.slice(0, RERANK_POOL);
  const sims = pool.map((s) => {
    const i = vecIndex(s.m.id);
    if (i === undefined) return 0;
    let dot = 0;
    const base = i * DIMS;
    for (let d = 0; d < DIMS; d++) dot += taste[d] * q[base + d];
    return dot * scales[i];
  });
  const hi = Math.max(...sims);
  const lo = Math.min(...sims);
  const span = hi - lo || 1;
  pool.forEach((s, k) => (s.score += W_LIKED * ((sims[k] - lo) / span)));
  pool.sort((a, b) => b.score - a.score);
  scored.splice(0, pool.length, ...pool);
}

/**
 * 점수 순 목록을 위에서부터 OTT_BATCH편씩 TMDB에 물어, 고른 OTT에 있는 영화만 SAMPLE_POOL편까지 모은다.
 * 위쪽에 내 OTT 영화가 드물어도(예: 왓챠만 고름) 아래로 내려가며 채운다. 점수 순서는 그대로 지킨다.
 * 그만 찾는 때: SAMPLE_POOL편을 채웠거나, OTT_SCAN_MAX편까지 봤거나, OTT 확인 시간(OTT_CHECK_MS)을 다 썼을 때.
 * TMDB가 답하지 못한 영화는 "내 OTT에 없음"으로 보고 넣지 않는다(확인 못 한 영화를 내밀지 않는다).
 */
async function onMyOtt(ranked: { m: LocalMovie; score: number }[], myOtt: OttId[], deadline: number) {
  const until = Math.min(Date.now() + OTT_CHECK_MS, deadline - PICK_TIMEOUT_MS - AFTER_PICK_RESERVE_MS);
  const found: { m: LocalMovie; score: number }[] = [];
  for (let at = 0; at < Math.min(ranked.length, OTT_SCAN_MAX) && found.length < SAMPLE_POOL; at += OTT_BATCH) {
    const left = until - Date.now();
    if (left <= 0) break;
    const batch = ranked.slice(at, at + OTT_BATCH);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), left)));
    const otts = await Promise.all(batch.map((s) => Promise.race([ottsOf(s.m.id).catch(() => null), late])));
    clearTimeout(timer);
    batch.forEach((s, i) => {
      if (otts[i]?.some((o) => myOtt.includes(o))) found.push(s);
    });
  }
  return found.slice(0, SAMPLE_POOL);
}

export async function localCandidates(req: RecommendRequest, directionAsk: string, startedAt: number, deadline: number): Promise<RagResult> {
  void startedAt;
  const { movies, q: mq, scales } = getStore();

  // ① 문장 나누기: 원문 대신 감정·상황 문장으로 찾는다(이름·숫자 같은 말이 빠진다)
  const split = await splitText(req.text, req.emotion, SPLIT_TIMEOUT_MS);
  const query = [directionAsk, split.failed ? req.text : split.feel, split.failed ? null : split.situation].filter(Boolean).join(". ");

  // ② 찾는 문장을 벡터로. 실패하면 이 요청만 임시 로직으로 넘긴다
  let q: number[];
  try {
    q = await embed(query, EMBED_TIMEOUT_MS);
  } catch (e) {
    if (e instanceof BudgetError) return { kind: "error", error: "budget_exhausted" };
    return { kind: "fallback", reason: "local-embed" };
  }

  // ③ 모든 영화와 비교. 최근 본·싫어요·이번에 지나간 영화와, 본 뒤 좋았다고 한 영화(이미 본 영화)는 뺀다
  const seen = new Set([...(req.seen ?? []), ...(req.shown ?? []), ...(req.liked ?? [])].map((s) => s.id));
  const disliked = new Set((req.disliked ?? []).map((s) => s.id));
  const harsh = TENDER.includes(req.emotion) && req.direction !== "cry" ? HARSH_FOR_TENDER : [];
  const scored: { m: LocalMovie; score: number }[] = [];
  for (let i = 0; i < movies.length; i++) {
    const m = movies[i];
    if (seen.has(m.id) || m.genres.some((g) => harsh.includes(g))) continue;
    let dot = 0;
    const base = i * DIMS;
    for (let d = 0; d < DIMS; d++) dot += q[d] * mq[base + d];
    dot *= scales[i];
    scored.push({ m, score: dot + FAME_WEIGHT * Math.log10((m.votes ?? 0) + 1) });
  }
  scored.sort((a, b) => b.score - a.score);
  // OTT를 골랐으면 고르기 AI에게 보여 주기 전에 그 OTT에 있는 영화로만 좁힌다. 다른 OTT로 넓히지 않는다(12/2 태오:
  // "고른 OTT 안에서 추천하는 게 당연하다"). 좁히지 않으면 AI가 고른 5편 중 여럿이 고른 OTT에 없어 빠지고 "왜 후보에 넣었지?"가 된다.
  // 미리 모은 OTT 정보가 있으면 방향 점수로 다시 매기기 전에 전체에서 좁혀, 다시 매기는 400편도 모두 내 OTT 영화가 되게 한다.
  const map = req.my_ott.length ? getOttMap() : null;
  const wantCoupang = req.my_ott.includes("coupang");
  const pool = map
    ? scored.filter((s) => map[String(s.m.id)]?.some((o) => req.my_ott.includes(o)) || (wantCoupang && coupangOf(s.m.id) !== null))
    : scored;
  rerankByDirection(pool, req.direction);
  boostLiked(pool, req.liked ?? []);
  // 싫어요 때문에 위쪽에서 빠진 수(GA excluded_count)를 센 뒤 뺀다
  const excludedCount = pool.slice(0, SAMPLE_POOL).filter((s) => disliked.has(s.m.id)).length;
  const ranked = pool.filter((s) => !disliked.has(s.m.id));
  const top = req.my_ott.length && !map ? await onMyOtt(ranked, req.my_ott, deadline) : ranked.slice(0, SAMPLE_POOL);
  if (req.my_ott.length && top.length === 0) return { kind: "error", error: "no_provider" };
  if (top.length < (req.my_ott.length ? 1 : MIN_MINE)) return { kind: "fallback", reason: `local-pool:${top.length}` };

  // 같은 문장에 늘 같은 영화가 나오지 않게, 위쪽 30편 중 12편을 무작위로 골라 점수 순으로 보여 준다.
  // 애니메이션은 사용자가 바랄 때(애니·만화·아이와 함께)만 넉넉히 넣고, 아니면 12편 중 ANI_MAX편까지만 넣는다.
  // 넣는 수를 막지 않았더니 '쉬고 싶어요'·'웃고 싶어요'에서 추천 20번 중 11번이 애니메이션이었다(12/2 평가, 태오 지적).
  const wantsAni = WANTS_ANI.test(req.text);
  const shuffled = [...top].sort(() => Math.random() - 0.5);
  const isAni = (s: { m: LocalMovie }) => s.m.genres.includes("애니메이션");
  const chosen: typeof top = [];
  let aniCount = 0;
  for (const s of shuffled) {
    if (chosen.length >= AI_CANDIDATES) break;
    if (!wantsAni && isAni(s)) {
      if (aniCount >= ANI_MAX) continue;
      aniCount++;
    }
    chosen.push(s);
  }
  // 실사 영화가 모자라면(예: 디즈니+만 고름) 남은 애니메이션으로 채운다. 고른 OTT 안에서 추천하는 것이 먼저다
  for (const s of shuffled) if (chosen.length < MIN_MINE && !chosen.includes(s)) chosen.push(s);
  const shown = chosen.sort((a, b) => b.score - a.score).map((s) => s.m);

  // ④ 고르기
  const pickMs = Math.min(PICK_TIMEOUT_MS, deadline - Date.now() - AFTER_PICK_RESERVE_MS);
  if (pickMs <= 0) return { kind: "error", error: "timeout" };
  let picked: { message: string; ranked: Ranked[] };
  try {
    picked = await pickRanked(
      {
        feel: split.failed ? `(감정 ${req.emotion})` : split.feel,
        situation: split.failed ? null : split.situation,
        emotion: req.emotion,
        directionAsk,
        liked: (req.liked ?? []).map((s) => s.title),
        movies: shown.map((m) => ({
          title: m.title,
          year: m.year,
          overview: m.overview.length > OVERVIEW_MAX ? `${m.overview.slice(0, OVERVIEW_MAX)}…` : m.overview,
          genres: m.genres,
          tagline: m.tagline,
        })),
      },
      pickMs,
    );
  } catch (e) {
    if (e instanceof BudgetError) return { kind: "error", error: "budget_exhausted" };
    if (e instanceof AiError) return { kind: "error", error: e.message === "timeout" ? "timeout" : "ai_invalid" };
    throw e;
  }

  const candidates: RagCandidate[] = picked.ranked.map((r) => {
    const m = shown[r.index];
    return { id: m.id, title: m.title, original_title: m.originalTitle, year: m.year ?? 0, pick_reason: r.pick_reason, skip_reason: r.skip_reason };
  });
  // 화면은 언제나 5편(추천 1 + 고민했던 후보 4)이어야 한다(12/3 태오). AI가 5편을 다 못 고르거나, 고른 영화가 뒤의 확인(pickMovie)에서
  // 빠지면 4편 이하가 됐다. 그래서 AI가 보여 준 나머지 영화 → 그다음 점수 순 영화로 예비 후보를 붙여 둔다(AI 순위 뒤에 붙으므로 추천작은 그대로).
  // 예비 후보의 이유는 AI가 쓰지 않았으므로 기본 문구를 쓴다
  const used = new Set(candidates.map((c) => c.id));
  // 애니메이션을 바라지 않았으면 실사 영화를 먼저 붙이고, 그래도 모자랄 때만 애니메이션을 붙인다
  const rest = top.filter((s) => !shown.includes(s.m));
  const backups = [...shown, ...rest.filter((s) => wantsAni || !isAni(s)).map((s) => s.m), ...rest.filter((s) => !wantsAni && isAni(s)).map((s) => s.m)];
  for (const m of backups) {
    if (candidates.length >= BACKUP_TO) break;
    if (used.has(m.id)) continue;
    used.add(m.id);
    candidates.push({ id: m.id, title: m.title, original_title: m.originalTitle, year: m.year ?? 0, pick_reason: BACKUP_PICK_REASON, skip_reason: SKIP_REASON_FALLBACK });
  }
  return { kind: "ok", message: picked.message, candidates, excludedCount };
}
