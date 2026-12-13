import "server-only";
import type { ApiError, RecommendRequest } from "@/types/api";
import { CARES } from "./care";
import { EmbedError, embedReady, embedTexts } from "./embed";
import { detectCares, filterMovies, filtersByOtt, type Dropped } from "./movieFilter";
import { sampleCandidates, scoreMovies, strongCount, weightsFor, type ScoreMode, type Scored } from "./movieScore";
import { SearchError, fetchNoteIds, fetchProfiles, searchMovies, searchReady, type MovieRow, type Profile } from "./movieSearch";
import { AiError, BudgetError } from "./openai";
import { pickRanked, splitText, type Ranked, type Split } from "./ragAi";
import { DIRECTION_FLOOR, MIN_FEEL_SIM, MIN_POOL, NEAR_SITUATION_MAX, SAMPLE_POOL, SEARCH_BUDGET_MS, FALLBACK_MIN_MS } from "./ragConstants";
import { DIRECTION_VECS, SEED_VECS } from "./ragVectors";
import { traceEnabled, writeTrace } from "./trace";

// 추천 RAG: 영화 표(Supabase movies)에서 후보를 찾아 AI가 그 프로필 글을 읽고 고르는 방식 (설계서 3장).
// 임시 로직(pickMovie.ts의 getCandidates)은 AI가 기억으로 영화 8편을 떠올린다. 그럴듯하지만 왜 그 영화인지 확인할 방법이 없다.
// 여기서는 "어떤 영화가 몇 점으로 올라왔고 무엇이 왜 빠졌는지"가 숫자로 남는다.
//
// 흐름
//  ① 나누기 AI: 사용자 문장 → 감정 문장 / 경험 문장 / 조심할 상황
//  ② 임베딩: 두 문장을 숫자 목록(벡터)으로 (호출 1번)
//  ③ DB: 영화마다 닮은 정도를 받아 옴
//  ④ 코드: 피할 영화 거르기 → 점수 → 위쪽에서 12편 뽑기 → 그 영화들의 프로필 글 읽기
//     ── 여기까지가 "검색 단계". 실패하거나 늦으면 임시 로직으로 넘어간다(fallback) ──
//  ⑤ 고르기 AI: 12편의 글을 읽고 5편의 순위와 이유
//     ── 여기서 실패하면 오류로 끝낸다(error). 임시 로직은 혼자 8초쯤 걸려, 이 시점에는 돌릴 시간이 없다 ──
// 그 뒤(OTT 다시 확인, 위쪽 3편 중 무작위, 고민했던 후보)는 pickMovie.ts가 임시 로직과 똑같이 처리한다.

/** pickMovie.ts의 후보와 같은 모양에 영화 id가 붙은 것. id가 있어 TMDB 제목 검색을 건너뛸 수 있다 */
export type RagCandidate = { id: number; title: string; original_title: string; year: number; pick_reason: string; skip_reason: string };

export type RagResult =
  | { kind: "ok"; message: string; candidates: RagCandidate[]; excludedCount: number }
  | { kind: "fallback"; reason: string } // 임시 로직으로 넘어간다. reason에는 사용자 문장이 들어가지 않는다
  | { kind: "error"; error: ApiError };

/** 환경변수로 켰고(기본은 꺼짐) 임베딩·DB 키가 모두 있을 때만 RAG를 쓴다 */
export const ragReady = () => process.env.RECOMMEND_ENGINE === "rag" && embedReady() && searchReady();

// 시연 스위치(11/29 동훈): 시연하는 동안만 켜서 결과 화면에 한줄평이 꼭 보이게 한다. 한줄평이 있는 영화(약 560편)만 후보로 쓴다.
// 이때는 "후보 부족이면 임시 로직" 규칙을 풀어 준다. 임시 로직은 AI 기억으로 골라 한줄평 없는 영화가 나올 수 있어서다.
// 안전 거르기(소재·성인물 등)는 그대로 한다. 평소에는 끈다: 고를 수 있는 영화가 절반으로 줄어 추천이 덜 맞을 수 있다.
export const demoNotesOnly = () => process.env.RECOMMEND_DEMO_NOTES_ONLY === "1";

const SPLIT_TIMEOUT_MS = 2500; // 나누기는 보통 1~2초. 더 늦으면 원문으로 계속해 검색에 쓸 시간을 남긴다
const AFTER_PICK_RESERVE_MS = 3000; // 고르기 뒤에 TMDB 확인·상세 주소 조회가 남아 있어 그 몫을 떼어 둔다
const PICK_TIMEOUT_MS = 10000; // AI 호출 한 번의 시간 제한(임시 로직과 같음)
const round = (x: number) => Math.round(x * 1000) / 1000;

export async function ragCandidates(
  req: RecommendRequest,
  directionAsk: string,
  startedAt: number,
  deadline: number,
  opts: { searchBudgetMs?: number; rnd?: () => number } = {},
): Promise<RagResult> {
  const searchEnd = startedAt + (opts.searchBudgetMs ?? SEARCH_BUDGET_MS);
  const left = () => Math.max(1, searchEnd - Date.now()); // 검색 단계에 남은 시간
  const ms: Record<string, number> = {};
  const lap = (name: string, from: number) => (ms[name] = Date.now() - from);
  // 추적 기록에 쌓아 갈 내용. 어떤 결과로 끝나든 finish()가 한 건으로 남긴다. 사용자 문장 원문은 넣지 않는다
  const trace: Record<string, unknown> = { at: new Date().toISOString(), emotion: req.emotion, direction: req.direction, my_ott: req.my_ott };
  const finish = async (picked: RagResult): Promise<RagResult> => {
    // 임시 로직으로 넘기려는데 남은 시간이 모자라면 넘기지 않고 시간 초과로 끝낸다(넘겨 봐야 실패한다). 넘기려던 까닭은 기록에 남긴다
    const late = picked.kind === "fallback" && deadline - Date.now() < FALLBACK_MIN_MS;
    if (late) trace.late_fallback = picked.reason;
    const result: RagResult = late ? { kind: "error", error: "timeout" } : picked;
    ms.total = Date.now() - startedAt;
    await writeTrace({ ...trace, result: result.kind, ...(result.kind === "fallback" ? { reason: result.reason } : {}), ...(result.kind === "error" ? { error: result.error } : {}), ms });
    return result;
  };

  // ① 나누기
  let t = Date.now();
  let split: Split;
  try {
    split = await splitText(req.text, req.emotion_read === false ? null : req.emotion, Math.min(SPLIT_TIMEOUT_MS, left()));
  } catch (e) {
    if (e instanceof BudgetError) return finish({ kind: "error", error: "budget_exhausted" });
    throw e;
  }
  lap("split", t);
  // 나누지 못했으면 split 안의 문장은 원문이다. 기록에는 원문이 남지 않게 표시만 한다
  trace.split = split.failed ? "나누기 실패" : { feel: split.feel, situation: split.situation };

  const cares = detectCares(req.text, split.care, req.direction);
  // 조심할 상황에 걸렸으면 경험 문장으로 찾지 않는다: 그 경험과 닮은 영화가 올라오기 때문이다.
  // 대신 그 상황에 "필요한 것" 문장(care.ts의 seed, 미리 만든 벡터)으로 찾는다.
  const mode: ScoreMode = cares.cares.length ? "seed" : split.situation ? "experience" : "none";
  trace.cares = { rule: cares.byRule.map((i) => CARES[i].theme), ai: cares.byAi.map((i) => CARES[i].theme), wants_it: cares.wantsIt };
  trace.mode = mode;
  trace.weights = weightsFor(req.direction, mode);

  // ② 임베딩: 감정 문장과 (있으면) 경험 문장을 호출 한 번에
  t = Date.now();
  let feelVec: number[];
  let experienceVec: number[] | null;
  try {
    const vecs = await embedTexts(split.situation ? [split.feel, split.situation] : [split.feel], left());
    feelVec = vecs[0];
    experienceVec = vecs[1] ?? null;
  } catch (e) {
    if (e instanceof EmbedError) return finish({ kind: "fallback", reason: `embed:${e.message}` });
    throw e;
  }
  lap("embed", t);

  // ③ DB 검색. 경험 문장은 점수에 안 쓰는 경우에도 near 자리로 보내 "얼마나 닮았는지"를 기록해 둔다
  t = Date.now();
  let rows: MovieRow[];
  try {
    const [all, noteIds] = await Promise.all([
      searchMovies(
        { feel: feelVec, situation: mode === "seed" ? SEED_VECS[cares.cares[0]] : mode === "experience" ? experienceVec : null, direction: DIRECTION_VECS[req.direction], near: experienceVec },
        left(),
      ),
      demoNotesOnly() ? fetchNoteIds(left()) : Promise.resolve(null),
    ]);
    rows = noteIds ? all.filter((m) => noteIds.has(m.tmdb_id)) : all;
    if (noteIds) trace.demo_notes_only = true;
  } catch (e) {
    if (e instanceof SearchError) return finish({ kind: "fallback", reason: "search" });
    throw e;
  }
  lap("search", t);

  // ④ 거르기
  const filtered = filterMovies(rows, {
    emotion: req.emotion,
    direction: req.direction,
    cares,
    myOtt: req.my_ott,
    seenIds: new Set([...(req.seen ?? []), ...(req.shown ?? [])].map((s) => s.id)),
    dislikedIds: new Set((req.disliked ?? []).map((s) => s.id)),
  });
  let pool = filtered.pool;
  const dropped: Dropped[] = filtered.dropped;
  // 아직 켜지 않은 안전망(ragConstants.ts): 숫자가 들어 있을 때만 경험과 너무 닮은 영화를 뺀다
  if (NEAR_SITUATION_MAX !== null && !cares.wantsIt) {
    const max = NEAR_SITUATION_MAX;
    for (const m of pool) if ((m.near_sim ?? 0) >= max) dropped.push({ id: m.tmdb_id, title: m.title, why: "경험과 너무 닮음" });
    pool = pool.filter((m) => (m.near_sim ?? 0) < max);
  }
  // 고른 방향 점수가 너무 낮은 영화는 뺀다(11/29: "쉬기" 점수 0인 〈빈집〉이 감정·상황 유사도만으로 후보에 들어 추천됨)
  const lowDir = (m: MovieRow) => (m.direction_scores[req.direction] ?? 0) < DIRECTION_FLOOR;
  for (const m of pool) if (lowDir(m)) dropped.push({ id: m.tmdb_id, title: m.title, why: "방향 점수 낮음" });
  pool = pool.filter((m) => !lowDir(m));
  const dislikedInRange = filtered.disliked.filter((m) => !lowDir(m));
  const strong = strongCount(pool, req.direction);
  const feelSimMax = pool.length ? Math.max(...pool.map((m) => m.feel_sim)) : null;
  const nearValues = pool.map((m) => m.near_sim).filter((x): x is number => x !== null);
  Object.assign(trace, {
    movies_total: rows.length,
    pool_size: pool.length,
    strong_count: strong,
    // 켜지 않은 기준 두 개의 값. 추천을 여러 번 시험한 뒤 이 기록으로 기준 숫자를 정한다(설계서 4·7장)
    feel_sim_max: feelSimMax,
    near_situation_max: nearValues.length ? Math.max(...nearValues) : null,
    dropped_counts: countBy(dropped.map((d) => d.why.replace(/^키워드 .*/, "TMDB 키워드"))),
    // 내 OTT에 없어서 빠진 영화는 수백 편이라 목록에는 넣지 않는다(개수는 위에 있다)
    dropped: dropped.filter((d) => d.why !== "내 OTT에 없음"),
  });

  // 후보 부족: 내 OTT 안에서 방향에 맞는 영화가 모자라면 영화 표 안에서 넓히지 않고 임시 로직에 맡긴다(11/28 결정)
  if (filtersByOtt(req.my_ott) && !demoNotesOnly() ? strong < MIN_POOL : pool.length === 0) return finish({ kind: "fallback", reason: `pool:${filtersByOtt(req.my_ott) ? strong : 0}` });
  if (MIN_FEEL_SIM !== null && (feelSimMax ?? 0) < MIN_FEEL_SIM) return finish({ kind: "fallback", reason: "low_sim" });

  const scored = scoreMovies(pool, req.direction, mode);
  // 싫어요 때문에 뺀 영화 수(GA excluded_count): 싫어요가 아니었다면 후보 범위(점수 위쪽 SAMPLE_POOL편)에 들었을 영화만 센다.
  // 임시 로직의 "AI가 낸 후보 중 싫어요라 뺀 수"와 같은 뜻이 되게 맞춘 것이다. 표에 있기만 한 싫어요 영화를 다 세면 늘 목록 크기만큼 나온다.
  const dislikedIds = new Set(dislikedInRange.map((m) => m.tmdb_id));
  const excludedCount = dislikedIds.size
    ? scoreMovies([...pool, ...dislikedInRange], req.direction, mode).slice(0, SAMPLE_POOL).filter((s) => dislikedIds.has(s.row.tmdb_id)).length
    : 0;
  const sampled = sampleCandidates(scored, opts.rnd);

  // 프로필 글 읽기: AI에게 보여 줄 후보 + (기록이 켜져 있으면) 점수 위쪽 10편
  t = Date.now();
  const top = scored.slice(0, 10);
  const ids = [...new Set([...sampled, ...(traceEnabled() ? top : [])].map((s) => s.row.tmdb_id))];
  let profiles: Map<number, Profile>;
  try {
    profiles = await fetchProfiles(ids, left());
  } catch (e) {
    if (e instanceof SearchError) return finish({ kind: "fallback", reason: "profiles" });
    throw e;
  }
  lap("profiles", t);
  trace.top = top.map((s) => traceRow(s, req, profiles.get(s.row.tmdb_id)));
  // 글이 없는 영화는 AI가 읽을 게 없으므로 후보에서 뺀다
  const shown = sampled.filter((s) => profiles.has(s.row.tmdb_id));
  trace.shown = shown.map((s) => s.row.title);
  if (!shown.length) return finish({ kind: "fallback", reason: "profiles" });
  if (Date.now() > searchEnd) return finish({ kind: "fallback", reason: "budget" });

  // ⑤ 고르기
  const pickMs = Math.min(PICK_TIMEOUT_MS, deadline - Date.now() - AFTER_PICK_RESERVE_MS);
  if (pickMs <= 0) return finish({ kind: "error", error: "timeout" });
  t = Date.now();
  let picked: { message: string; ranked: Ranked[] };
  try {
    picked = await pickRanked(
      {
        // 나누지 못했으면 split 안의 문장이 원문이므로 주지 않는다. 화면에서 정해진 감정만 알려 준다
        feel: split.failed ? `(감정 ${req.emotion})` : split.feel,
        situation: split.failed ? null : split.situation,
        emotion: req.emotion,
        emotionRead: req.emotion_read,
        skipped: req.direction_skipped,
        directionAsk,
        direction: req.direction,
        movies: shown.map((s) => {
          const p = profiles.get(s.row.tmdb_id) as Profile;
          return { title: s.row.title, year: s.row.year, situation: p.situation, character_feel: p.character_feel, after_feel: p.after_feel };
        }),
      },
      pickMs,
    );
  } catch (e) {
    if (e instanceof BudgetError) return finish({ kind: "error", error: "budget_exhausted" });
    if (e instanceof AiError) return finish({ kind: "error", error: e.message === "timeout" ? "timeout" : "ai_invalid" });
    throw e;
  }
  lap("pick", t);

  const candidates: RagCandidate[] = picked.ranked.map((r) => {
    const row = shown[r.index].row;
    // original_title은 임시 로직이 TMDB에서 제목으로 찾을 때 쓰는 칸이다. 여기서는 id로 찾으므로 제목을 그대로 넣는다
    return { id: row.tmdb_id, title: row.title, original_title: row.title, year: row.year ?? 0, pick_reason: r.pick_reason, skip_reason: r.skip_reason };
  });
  trace.excluded_count = excludedCount;
  // skip_replaced: 검사에 걸려 기본 문구로 바꾼 탈락 이유의 원래 문장. 많이 걸리면 처리 방법을 다시 정하려고 남긴다
  trace.picked = candidates.map((c, i) => ({ title: c.title, pick_reason: c.pick_reason, skip_reason: c.skip_reason, skip_replaced: picked.ranked[i].skip_replaced }));
  trace.skip_replaced_count = picked.ranked.filter((r) => r.skip_replaced !== null).length;
  return finish({ kind: "ok", message: picked.message, candidates, excludedCount });
}

function countBy(keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = (out[k] ?? 0) + 1;
  return out;
}

/** 추적 기록의 "검색 상위" 한 줄: 어느 숫자가 이 영화를 끌어올렸는지와 그 근거 글 */
function traceRow(s: Scored, req: RecommendRequest, p: Profile | undefined) {
  const m = s.row;
  return {
    title: m.title,
    year: m.year,
    score: round(s.score),
    lifted: s.lifted,
    feel_sim: round(m.feel_sim),
    sit_sim: m.sit_sim === null ? null : round(m.sit_sim),
    dir_sim: round(m.dir_sim),
    near_sim: m.near_sim === null ? null : round(m.near_sim),
    direction_score: m.direction_scores[req.direction] ?? 0,
    vote_count: m.vote_count,
    review_count: m.review_count, // 프로필이 실제 관객 반응을 얼마나 근거로 했는지. 0이면 줄거리로 추정한 값이다
    ott: m.ott_cache,
    situation: p?.situation,
    character_feel: p?.character_feel,
    after_feel: p?.after_feel,
  };
}
