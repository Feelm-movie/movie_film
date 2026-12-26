import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { directionOptions, type DirectionId, type MoodId, type OttId, type RecommendRequest } from "@/types/api";
import { touchesAny } from "./care";
import { coupangOf, ottsOf, paidOtts, realOtts } from "./tmdb";
import { AiError, BudgetError, aiReady } from "./openai";
import { logUsage, readReplay, replayPath, writeReplay } from "./aiUsage";
import { pickRanked, SKIP_REASON_FALLBACK, splitText, type Ranked } from "./ragAi";
import { AI_CANDIDATES, TENDER } from "./ragConstants";
import { readSubtext, type Subtext } from "./subtext";
import type { RagCandidate, RagResult } from "./recommendRag";
import { MAX_PASSED, reallowOldest } from "./variety";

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
const SUBTEXT_TIMEOUT_MS = 3500; // 속뜻 읽기(subtext.ts). 넘기면 속뜻 없이 전처럼 찾는다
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
// AI에게 보여 줄 12편을 뽑는 위쪽 후보 수. 한 영화가 AI 앞에 놓일 확률은 많아야 AI_CANDIDATES / SAMPLE_POOL이다.
// 30편일 때는 40%였고, AI는 눈에 띄는 영화가 보이면 거의 늘 그 영화를 1위로 골라서
// 같은 칩을 고른 사람의 절반 가까이가 같은 영화를 받았다(12/9 실측: 26개 칩 중 4~5개가 40% 초과, 최고 63%).
// 통과선은 "같은 영화를 받는 사람이 40%를 넘지 않는다"(12/9 태오). 48편이면 확률이 25%라 여유가 있다. 고르게 섞어야 이 확률이 지켜진다(아래 shuffle).
const SAMPLE_POOL = 48;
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
  // 영화의 분위기 말 1~2개(잔잔함·유쾌함 등 10가지). 37,856편 모두에 붙어 있다. 사용자가 고른 결(MOOD_TAG)과 견준다
  moods?: string[];
  // 피할 소재 규칙(care.ts)에 걸리는 TMDB 키워드만 미리 적어 둔 것(scripts/movies/add-avoid-keywords.mjs). 걸리는 게 없는 영화에는 칸이 없다
  ak?: string[];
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

/** 미리 모은 목록에 쿠팡플레이를 더하고, 실제 작품 목록에 없는 OTT를 뺀 것 */
function knownOtts(map: Record<string, OttId[]>, id: number): OttId[] {
  const otts = map[String(id)] ?? [];
  return realOtts(id, coupangOf(id) !== null && !otts.includes("coupang") ? [...otts, "coupang"] : otts);
}

/**
 * 미리 모은 OTT 정보로 본 "볼 수 있는 영화"인가.
 * OTT를 골랐으면 그 OTT 중 하나에 있어야 하고, 안 골랐으면("상관없어요") 국내 OTT 어디든 하나에 있으면 된다.
 * 쿠팡플레이는 TMDB 목록에 없어 따로 맞춰 둔 파일(coupang-matched.json)로 본다(onCoupang).
 */
export function watchable(otts: OttId[] | undefined, onCoupang: boolean, myOtt: OttId[]): boolean {
  if (!myOtt.length) return (otts?.length ?? 0) > 0 || onCoupang;
  return (otts?.some((o) => myOtt.includes(o)) ?? false) || (onCoupang && myOtt.includes("coupang"));
}

export const localReady =() => process.env.RECOMMEND_ENGINE === "local" && aiReady();

const EMBED_URL = "https://api.openai.com/v1/embeddings";

async function embed(text: string, timeoutMs: number): Promise<number[]> {
  const body = { model: MODEL, input: text, dimensions: DIMS };
  const startedAt = Date.now();
  // 측정용 응답 저장(aiUsage.ts, 내 PC에서만): 같은 문장을 이미 벡터로 받아 둔 적이 있으면 OpenAI를 부르지 않는다
  const replayFile = replayPath(EMBED_URL, MODEL, body);
  let data = await readReplay(replayFile);
  const replayed = data !== undefined;
  if (!replayed) {
    let res: Response;
    try {
      res = await fetch(EMBED_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new AiError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
    }
    if (!res.ok) {
      const errBody = await res.text();
      if (res.status === 402 || /insufficient_quota|billing/i.test(errBody)) throw new BudgetError(errBody.slice(0, 200));
      throw new AiError(`embed http ${res.status}`);
    }
    data = await res.json();
  }
  logUsage("embed.local", MODEL, data, startedAt, replayed);
  const vec: unknown = (data as { data?: { embedding?: unknown }[] } | null)?.data?.[0]?.embedding;
  if (!Array.isArray(vec) || vec.length !== DIMS) throw new AiError("embed empty");
  if (!replayed) await writeReplay(replayFile, data);
  return vec as number[];
}

// 설계 v2 점수식: 점수 = 0.5·방향 점수 + 0.35·문장 유사도 + 0.1·지명도 (무게 차이 항은 무게 기준을 정한 뒤 더한다)
// 문장 유사도만 쓰면 "외로운데 힘 나는 영화"에서 외로움을 다룬 영화가 위로 올라와 바람이 묻혔다(12/2 평가 30문장).
// 유사도 위쪽 RERANK_POOL편 안에서만 다시 매겨, 문장과 상관없는 영화가 방향 점수만으로 올라오지 않게 한다.
const RERANK_POOL = 400;
const W_DIR = 0.5;
const W_SIM = 0.35;
const W_FAME = 0.1;
// 고른 칩보다 함께 보인 다른 칩에 더 어울리는 영화는 그 차이만큼 방향 점수를 깎는다 (12/9 태오 QA).
// 왜: 방향 점수는 칩끼리 같이 움직이는 쌍이 있다(37,856편 기준 상관: 쉬기–웃기 0.73, 울기–머물기 0.79, 위로–머물기 0.73, 위로–울기 0.70).
//     고른 칩 점수만 보면 "쉬고 싶어요"에 쉬기 0.63·웃기 0.99인 코미디가 1위로 올라온다. 사용자는 "웃고 싶어요"를 보고도 고르지 않았다.
//     고치기 전 실측(55건): 추천작의 24%가 옆 칩 점수가 더 높은 영화였고, 지침(쉬기)은 3건 중 2건이었다.
// 깎는 기준은 그 감정 화면에 함께 보인 칩이다(감정마다 다르다: 지침의 쉬기는 웃기·힘, 무기력의 쉬기는 힘·몰입과 견준다).
// 고른 칩 점수가 더 높거나 같으면 깎지 않는다. 두 칩에 모두 어울리는 영화(쉬기 0.93·웃기 0.82)는 그대로 남는다.
const W_OTHER = 1;
export function directionFit(dir: Partial<Record<DirectionId, number>> | undefined, direction: DirectionId, others: DirectionId[]): number {
  const mine = dir?.[direction] ?? 0;
  const best = others.reduce((hi, d) => Math.max(hi, dir?.[d] ?? 0), 0);
  return mine - W_OTHER * Math.max(0, best - mine);
}
export function rerankByDirection(scored: { m: LocalMovie; score: number }[], direction: DirectionId, others: DirectionId[] = []): void {
  const pool = scored.slice(0, RERANK_POOL);
  if (!pool.length || pool.every((s) => s.m.dir?.[direction] == null)) return; // 예전 데이터(방향 점수 없음)면 그대로
  const hi = pool[0].score;
  const lo = pool[pool.length - 1].score;
  const span = hi - lo || 1;
  const final = new Map(
    pool.map((s) => [
      s,
      W_DIR * directionFit(s.m.dir, direction, others) + W_SIM * ((s.score - lo) / span) + W_FAME * Math.min(1, Math.log10((s.m.votes ?? 0) + 1) / 4),
    ]),
  );
  // 뒤에서 12편을 점수 순으로 다시 늘어놓으므로 점수도 새 값으로 바꿔 둔다
  for (const s of pool) s.score = final.get(s)!;
  pool.sort((a, b) => b.score - a.score);
  scored.splice(0, pool.length, ...pool);
}

// ── 영화의 결 (12/23 태오) ──
// 방향을 고른 뒤 한 번 더 물어 고른 결(types/api.ts의 MOODS)을 영화 데이터의 분위기 말과 맞춘다.
// 왜 점수를 조금 올리지 않고 앞에 세우나: 12/23 QA에서 "지쳤어요, 쉬고 싶어요"에 코미디가 나왔다. 쉬기 점수 위쪽 400편은
//     잔잔함 195편·유쾌함 122편·설렘 114편·따뜻함 98편이 섞여 있어, 점수를 조금 올리는 정도로는 12편 뽑기에서 다른 결이 계속 끼어든다.
//     사용자가 직접 고른 값이므로 그 결의 영화가 후보(위쪽 SAMPLE_POOL편)를 먼저 채우게 한다.
// 다시 매긴 위쪽 RERANK_POOL편 안에서만 옮긴다: 문장·방향과 상관없는 영화가 분위기 말 하나로 올라오지 않게.
// 그 결의 영화가 모자라면(OTT를 좁게 골랐을 때) 남은 자리는 원래 순서대로 채워진다. 후보가 줄지는 않는다.
export const MOOD_TAG: Record<MoodId, string> = {
  calm: "잔잔함",
  cheerful: "유쾌함",
  warm: "따뜻함",
  flutter: "설렘",
  heavy: "먹먹함",
  dreamy: "몽환",
  punchy: "통쾌함",
  tense: "긴장감",
  eerie: "오싹함",
};
export function preferMood(scored: { m: { moods?: string[] }; score: number }[], mood: MoodId | undefined): void {
  if (!mood) return;
  const tag = MOOD_TAG[mood];
  const head = scored.slice(0, RERANK_POOL);
  const has = (s: (typeof head)[number]) => s.m.moods?.includes(tag) ?? false;
  if (!head.some(has)) return; // 분위기 말이 없는 예전 데이터면 그대로
  scored.splice(0, head.length, ...head.filter(has), ...head.filter((s) => !has(s)));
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

// 5편 목록에 나왔지만 추천 1편으로 뽑히지 않은 영화(req.passed)는 빼지 않고 뒤로 미룬다 (12/22 태오: 같은 영화가 또 보이면 추천을 못 믿게 된다)
// - 빼지 않는 이유: 사용자가 고른 것도 거절한 것도 아니다. 빼 버리면 회차마다 4편씩 사라져 좁은 조합(OTT 한 곳)이 금방 마른다.
// - 방법: 위쪽 RERANK_POOL편 안에서 점수를 깎고 다시 줄 세운다. 깎인 영화는 400편 안에 그대로 남으므로,
//   앞선 영화가 seen으로 빠지거나 후보가 모자라면(48편 이하) 저절로 다시 쓰인다.
// - 크기(W_PASSED 0.35): 다시 매긴 점수는 0~0.95(방향 0.5 + 문장 0.35 + 지명도 0.1)이고, AI 앞에 놓이는 범위는 위쪽 SAMPLE_POOL(48)편이다.
//   12/22 실측(실제 영화 데이터, OTT 4가지 × 감정별 방향 칩 = 104조합): 1위와 48위의 점수 차는 중앙값 0.26, 90%가 0.34 이하.
//   그래서 0.35를 깎으면 방금 본 영화는 1위였더라도 열에 아홉은 48편 밖으로 나간다(1위와 100위의 차 중앙값이 0.34라 100위 언저리로 간다).
//   그 자리에 올라오는 49~96위는 48위와 점수 차가 중앙값 0.07뿐이라 추천의 질은 거의 그대로다.
//   좋았던 영화 가점(W_LIKED 0.25)보다 크게 둔 것은, 가점은 순서를 조금 바꾸는 장치이고 이 감점은 범위 밖으로 내보내는 장치여서다.
// - 문장과 칩과 OTT를 똑같이 두고 계속 추천받는 최악의 경우를 흉내 낸 실측(12/22, 고르기 AI는 무작위로 대신함, 조합 3가지):
//   5편 목록에 같은 영화가 다시 나온 자리가 10회(하루 한도) 동안 50자리 중 15~17 → 0~2, 30회 동안 150자리 중 83~90 → 11~28로 줄었다.
//   더 크게 깎으면 되풀이는 더 줄지만 방향에 덜 맞는 영화가 올라온다(방향 적합도 평균: 감점 없음 0.71, 0.35일 때 0.59, 0.5일 때 0.55, 1.0일 때 0.48. 지침+쉬기 기준).
//   하루 치에서 되풀이가 거의 사라지는 가장 작은 값이라 0.35로 둔다.
// - 약해지기: 목록은 최근 것이 앞이다. 맨 앞이 W_PASSED, 뒤로 갈수록 고르게 줄어 MAX_PASSED번째에서 0이 된다(목록에서 밀려나는 순간과 이어진다).
//   회차마다 4편이 쌓이므로 25회차 전 영화는 절반(0.175)만 깎인다. 이때는 위쪽에 있던 영화부터 48편 안으로 돌아온다.
export const W_PASSED = 0.35;
export function passedPenalty(index: number, fade: number = MAX_PASSED): number {
  return index < 0 || index >= fade ? 0 : W_PASSED * (1 - index / fade);
}
export function deferPassed(scored: { m: { id: number }; score: number }[], passed: { id: number }[]): void {
  if (!passed.length) return;
  const at = new Map<number, number>();
  passed.forEach((p, i) => {
    if (!at.has(p.id)) at.set(p.id, i); // 같은 영화가 두 번 있으면 최근 것(앞)을 쓴다
  });
  const pool = scored.slice(0, RERANK_POOL);
  let moved = false;
  for (const s of pool) {
    const i = at.get(s.m.id);
    if (i === undefined) continue;
    s.score -= passedPenalty(i);
    moved = true;
  }
  if (!moved) return;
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

/**
 * 고르게 섞는다(피셔-예이츠). 전에는 sort(() => Math.random() - 0.5)로 섞었는데 이 방식은 고르지 않다:
 * 원래 앞에 있던 것이 앞에 남기 쉬워서, 30편 중 12편을 뽑을 때 점수 1위 영화가 뽑힐 확률이 40%가 아니라 52%였다(12/9, 2만 번 실측).
 * 그래서 같은 칩을 고른 사람의 절반이 같은 영화를 받았다.
 */
export function shuffle<T>(list: T[], rnd: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ── 속뜻에 어울리는 영화로 넓혀 찾기 (12/26 태오, subtext.ts) ──
// AI가 떠올린 영화들의 벡터를 평균 내고, 문장과의 닮음에 그 평균과의 닮음을 W_ANCHOR만큼 섞는다.
// 두 닮음은 크기가 달라서(영화끼리가 훨씬 높다) 평균과 퍼짐을 맞춘 뒤 섞는다.
export const W_ANCHOR = 0.7;
const ANCHOR_FAME = 0.14; // 맞춘 값은 닮음보다 10배쯤 커서, 지명도도 그만큼 키워 전과 같은 세기로 둔다
// AI 앞에 놓는 12편 중 AI가 떠올린 영화의 자리. 나머지는 닮은 영화가 채운다. 다 채우면 유명한 영화만 되풀이된다
export const ANCHOR_SEATS = 4;
const ANCHOR_DIR_MIN = 0.3; // 고른 방향 점수가 이보다 낮으면 자리를 주지 않는다. 속뜻이 맞아도 고른 말과 다르면 안 된다
export function zscore(xs: Float32Array): Float32Array {
  let sum = 0;
  for (const x of xs) sum += x;
  const mean = sum / (xs.length || 1);
  let sq = 0;
  for (const x of xs) sq += (x - mean) ** 2;
  const sd = Math.sqrt(sq / (xs.length || 1)) || 1;
  return xs.map((x) => (x - mean) / sd);
}
const titleKey = (t: string) => t.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
/** AI가 쓴 "제목, 연도"를 영화 데이터의 순번으로 바꾼다. 제목이 같고 연도가 1년 안쪽인 것만 받는다(같은 제목의 다른 영화를 막는다) */
export function findFilms(movies: { title: string; originalTitle: string; year: number | null }[], films: Subtext["films"]): number[] {
  if (!films.length) return [];
  const want = new Map(films.map((f) => [titleKey(f.title), f.year]));
  const found = new Map<string, number>();
  movies.forEach((m, i) => {
    for (const k of [titleKey(m.title), titleKey(m.originalTitle)]) {
      const year = want.get(k);
      if (!k || year === undefined || m.year === null) continue;
      const off = Math.abs(m.year - year);
      const had = found.get(k);
      if (off <= 1 && (had === undefined || off < Math.abs((movies[had].year ?? 0) - year))) found.set(k, i);
    }
  });
  return [...new Set(found.values())];
}

/** 영화에 미리 적어 둔 키워드(ak)가 이 요청에서 피할 소재에 걸리는지. 칸이 없는 영화는 걸리는 게 없는 영화다 */
export function touchesAvoided(ak: string[] | undefined, avoid: string[]): boolean {
  return !!ak && avoid.length > 0 && touchesAny(ak, avoid);
}

// avoid: 이 요청에서 피할 소재 키워드(pickMovie.ts가 정한다: 늘 피하는 것 + 마음이 약한 감정의 어두운 소재 + 문장에서 읽은 조심할 상황).
// AI에게 보여 주기 전에 거른다 (12/9 태오 QA). 전에는 AI가 고른 뒤에 TMDB 키워드로 걸러서, 빠진 자리를 AI가 본 적 없는 예비 후보가 채웠고
// 그 후보의 탈락 이유에 기본 문구가 붙었다(지침·무기력 + 쉬기 20건 중 13건). pickMovie의 뒤쪽 확인은 그대로 둔다(데이터가 낡았을 때의 안전망).
export async function localCandidates(req: RecommendRequest, directionAsk: string, startedAt: number, deadline: number, avoid: string[] = []): Promise<RagResult> {
  void startedAt;
  const { movies, q: mq, scales } = getStore();

  // ① 문장 나누기: 원문 대신 감정·상황 문장으로 찾는다(이름·숫자 같은 말이 빠진다)
  //    같은 때에 속뜻도 읽기 시작해 ②가 끝난 뒤에 받는다(기다리는 시간이 겹친다). 못 읽으면 속뜻 없이 전처럼 찾는다
  const emotion = req.emotion_read === false ? null : req.emotion;
  const subtext = readSubtext(req.text, emotion, directionAsk, SUBTEXT_TIMEOUT_MS, (req.seen ?? []).map((s) => s.title));
  subtext.catch(() => {}); // 아래에서 받기 전에 실패해도 서버가 "처리 안 된 오류"로 멈추지 않게. 오류는 받을 때 다룬다
  const split = await splitText(req.text, emotion, SPLIT_TIMEOUT_MS);
  const query = [directionAsk, split.failed ? req.text : split.feel, split.failed ? null : split.situation].filter(Boolean).join(". ");

  // ② 찾는 문장을 벡터로. 실패하면 이 요청만 임시 로직으로 넘긴다
  let q: number[];
  let sub: Subtext;
  try {
    q = await embed(query, EMBED_TIMEOUT_MS);
    sub = await subtext;
  } catch (e) {
    if (e instanceof BudgetError) return { kind: "error", error: "budget_exhausted" };
    return { kind: "fallback", reason: "local-embed" };
  }

  // ③ 모든 영화와 비교. 최근 본·싫어요·이번에 지나간 영화와, 본 뒤 좋았다고 한 영화(이미 본 영화)는 뺀다
  // seen만 따로 다룬다(12/22): 300편까지 빼므로, 빼고 나서 후보가 모자라면 가장 오래된 것부터 다시 허용한다(아래 reallowOldest).
  // 이번 문장에서 지나간 영화(shown)와 좋았다고 한 영화(liked)는 다시 허용하지 않는다
  const seenOrder = (req.seen ?? []).map((s) => s.id);
  const seen = new Set(seenOrder);
  const blocked = new Set([...(req.shown ?? []), ...(req.liked ?? [])].map((s) => s.id));
  const disliked = new Set((req.disliked ?? []).map((s) => s.id));
  const harsh = TENDER.includes(req.emotion) && req.direction !== "cry" ? HARSH_FOR_TENDER : [];
  const similarity = (v: ArrayLike<number>) => {
    const out = new Float32Array(movies.length);
    for (let i = 0; i < movies.length; i++) {
      let dot = 0;
      const base = i * DIMS;
      for (let d = 0; d < DIMS; d++) dot += v[d] * mq[base + d];
      out[i] = dot * scales[i];
    }
    return out;
  };
  let sims = similarity(q);
  let fameWeight = FAME_WEIGHT;
  const anchors = findFilms(movies, sub.films);
  if (anchors.length) {
    const center = new Float32Array(DIMS);
    for (const i of anchors) for (let d = 0; d < DIMS; d++) center[d] += mq[i * DIMS + d] * scales[i];
    const bySentence = zscore(sims);
    sims = zscore(similarity(center)).map((x, i) => W_ANCHOR * x + (1 - W_ANCHOR) * bySentence[i]);
    fameWeight = ANCHOR_FAME;
  }
  const scored: { m: LocalMovie; score: number }[] = [];
  for (let i = 0; i < movies.length; i++) {
    const m = movies[i];
    if (blocked.has(m.id) || m.genres.some((g) => harsh.includes(g))) continue;
    if (touchesAvoided(m.ak, avoid)) continue;
    scored.push({ m, score: sims[i] + fameWeight * Math.log10((m.votes ?? 0) + 1) });
  }
  scored.sort((a, b) => b.score - a.score);
  // OTT를 골랐으면 고르기 AI에게 보여 주기 전에 그 OTT에 있는 영화로만 좁힌다. 다른 OTT로 넓히지 않는다(12/2 태오:
  // "고른 OTT 안에서 추천하는 게 당연하다"). 좁히지 않으면 AI가 고른 5편 중 여럿이 고른 OTT에 없어 빠지고 "왜 후보에 넣었지?"가 된다.
  // 미리 모은 OTT 정보가 있으면 방향 점수로 다시 매기기 전에 전체에서 좁혀, 다시 매기는 400편도 모두 내 OTT 영화가 되게 한다.
  // OTT를 안 골랐어도("상관없어요") 국내 OTT 어디에도 없는 영화는 후보에서 뺀다 (12/9 태오 QA).
  // 왜: 37,856편 중 16,413편(43%)은 국내 OTT가 없다. 이 영화를 AI가 1위로 고르면 뒤의 확인에서 빠지고 2위 이하가 추천작이 되는데,
  //     건네는 말은 1위 영화를 보고 쓴 것이라 어긋나고, 빠진 1위는 탈락 이유가 없어 기본 문구("이번엔 다른 영화가…")가 붙었다.
  //     고치기 전 실측(OTT 안 고름 12건): AI가 고른 60편 중 18편이 국내 OTT 없음으로 빠졌고, AI 1위가 그대로 추천된 건 8건이었다.
  //     OTT를 고른 경우(12건)는 이미 좁혀 와서 12건 모두 AI 1위가 추천됐다. 그래서 안 고른 경우도 같은 방식으로 좁힌다.
  const map = getOttMap();
  const watch = map ? scored.filter((s) => watchable(knownOtts(map, s.m.id), false, req.my_ott)) : scored;
  // 구독으로 볼 수 있는 영화가 먼저다(12/26 태오). 따로 결제해야 하는 영화는 "상관없어요"이고 구독 영화가 모자랄 때만 맨 뒤에 더한다
  if (map && !req.my_ott.length && watch.filter((s) => !seen.has(s.m.id)).length < BACKUP_TO)
    watch.push(...scored.filter((s) => !watch.includes(s) && Object.keys(paidOtts(s.m.id)).length > 0));
  // 후보 고갈 안전장치: seen을 빼고 남은 영화가 BACKUP_TO편(pickMovie가 확인하는 편수)에 못 미치면 가장 오래된 seen부터 되살린다.
  // 12/22 실측으로는 가장 작은 OTT(쿠팡플레이)도 1,114편이라 seen 500편에 싫어요 50편, shown 100편까지 다 빼도 400편 넘게 남는다.
  // 그래도 데이터가 줄거나 피할 소재로 많이 걸러지는 조합에서 "seen 때문에 5편을 못 채우는" 일이 생기지 않게 둔다
  const fresh = watch.filter((s) => !seen.has(s.m.id));
  const back = new Set(
    reallowOldest(
      fresh.filter((s) => !disliked.has(s.m.id)).length,
      watch.filter((s) => seen.has(s.m.id) && !disliked.has(s.m.id)),
      (s) => s.m.id,
      seenOrder,
      BACKUP_TO,
    ),
  );
  const pool = back.size ? watch.filter((s) => !seen.has(s.m.id) || back.has(s)) : fresh;
  rerankByDirection(pool, req.direction, directionOptions(req.emotion, req.emotion_read !== false).filter((d) => d !== req.direction));
  boostLiked(pool, req.liked ?? []);
  deferPassed(pool, req.passed ?? []);
  preferMood(pool, req.mood);
  // 싫어요 때문에 위쪽에서 빠진 수(GA excluded_count)를 센 뒤 뺀다
  const excludedCount = pool.slice(0, SAMPLE_POOL).filter((s) => disliked.has(s.m.id)).length;
  const ranked = pool.filter((s) => !disliked.has(s.m.id));
  const top = req.my_ott.length && !map ? await onMyOtt(ranked, req.my_ott, deadline) : ranked.slice(0, SAMPLE_POOL);
  if (req.my_ott.length && top.length === 0) return { kind: "error", error: "no_provider" };
  if (top.length < (req.my_ott.length ? 1 : MIN_MINE)) return { kind: "fallback", reason: `local-pool:${top.length}` };

  // 같은 문장에 늘 같은 영화가 나오지 않게, 위쪽 SAMPLE_POOL편 중 12편을 무작위로 골라 점수 순으로 보여 준다.
  // 애니메이션은 사용자가 바랄 때(애니·만화·아이와 함께)만 넉넉히 넣고, 아니면 12편 중 ANI_MAX편까지만 넣는다.
  // 넣는 수를 막지 않았더니 '쉬고 싶어요'·'웃고 싶어요'에서 추천 20번 중 11번이 애니메이션이었다(12/2 평가, 태오 지적).
  const wantsAni = WANTS_ANI.test(req.text);
  // AI가 떠올린 영화는 그중 ANCHOR_SEATS편만 무작위로 앞에 세운다. 위에서 이미 거른 목록(ranked)에 있고, 고른 방향과 결에 맞는 것만
  const named = new Set(anchors.map((i) => movies[i]));
  const seats = shuffle(
    (map || !req.my_ott.length ? ranked : top).filter((s) => named.has(s.m) && (s.m.dir?.[req.direction] ?? 0) >= ANCHOR_DIR_MIN && (!req.mood || s.m.moods?.includes(req.mood))),
  ).slice(0, ANCHOR_SEATS);
  const shuffled = [...seats, ...shuffle(top.filter((s) => !seats.includes(s)))];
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
        core: sub.core,
        tone: sub.tone,
        emotion: req.emotion,
        emotionRead: req.emotion_read,
        skipped: req.direction_skipped,
        directionAsk,
        direction: req.direction,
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
