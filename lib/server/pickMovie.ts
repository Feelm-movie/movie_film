import "server-only";
import type { ApiError, DirectionId, EmotionId, MoodId, OttId, RecommendRequest, RecommendSuccess, Reject } from "@/types/api";
import { ALWAYS_AVOID, DARK_THEMES, careFor, touchesAny } from "./care";
import { getComments } from "./comments";
import { AiError, BudgetError, chatJson } from "./openai";
import { ONE_MOVIE_RULE, SKIP_REASON_FALLBACK } from "./ragAi";
import { NO_EMOTION, NO_EMOTION_RULE, SKIP_RULE, WISH_RANK_RULE, WISH_RULE, wishLines } from "./wish";
import { ragCandidates, ragReady, type RagResult } from "./recommendRag";
import { localCandidates, localReady } from "./localEngine";
import { myOttFirst, rejectReason } from "./rejectReason";
import { TmdbError, findMovie, movieInfo, type MovieInfo } from "./tmdb";
import { SEEN_PROMPT_MAX, pickOne, reallowOldest, uniqueById } from "./variety";

// 추천 1편 고르기. 후보를 뽑는 방법이 두 가지이고, 뽑은 뒤의 처리는 같다.
//  - 임시 로직(기본): AI가 기억으로 후보 8편을 떠올린다(getCandidates) → TMDB에서 제목으로 찾아 실제 영화인지 확인
//  - RAG(환경변수 RECOMMEND_ENGINE=rag): 영화 표에서 찾은 후보를 AI가 읽고 고른다(recommendRag.ts). 영화 id를 이미 알아 제목 검색이 필요 없다
// 그 뒤는 같다: TMDB로 지금 볼 수 있는 OTT 확인 → 거르기 → 위쪽 몇 편 중 1편 → 고민했던 후보 → 상세 주소·관객 반응.
// RAG는 검색 단계에서 실패하거나 후보가 모자라면 그 요청만 임시 로직으로 처리한다.

const TOTAL_MS = 17000; // 서버 전체 17초. 설계 문서는 15초였으나 늦은 검색을 오류 대신 기다리려고 늘렸다(11/29 동훈, ragConstants.ts SEARCH_BUDGET_MS). 화면은 20초까지 기다린다
const AI_TIMEOUT_MS = 10000; // 설계 문서는 6초지만 11/26 실측 7.5~8.4초라 10초로 정함(동훈 결정, 우현에게 알림). 전체 15초는 그대로
const RETRY_MIN_LEFT_MS = 7000; // 남은 시간이 이보다 적으면 AI를 다시 부르지 않는다
const DETAIL_RESERVE_MS = 1500; // 후보 확인을 이만큼 일찍 끊어, 한줄평(comments.ts)을 읽을 시간을 남긴다. 상세 주소는 표에서 바로 읽어 시간이 들지 않는다
const TMDB_CHECK_RESERVE_MS = 1000; // RAG에서 넘어온 요청이 AI 뒤에 후보를 TMDB에서 확인할 최소 시간
const CANDIDATES = 8;
const REJECTS = 4; // 고르는 과정 연출에서 빠지는 후보 수 (화면 Picking의 자리 4칸)
// 결과 화면 "고민했던 후보"도 이 값(같은 후보)을 그대로 쓴다. 늘려도 화면은 4편까지만, 줄이면 연출·결과 칸이 같이 준다(민주 요청 3)
// 후보 8편과 이유를 쓰는 데 추론까지 하면 6초를 넘었다(11/26 실측: low로 2회 모두 시간 초과). 그래서 추론을 최소로.
const CANDIDATE_EFFORT = process.env.OPENAI_CANDIDATE_EFFORT ?? "none";

// 마음이 약해져 있는 감정. 이때는 자살·안락사처럼 어두운 소재를 뺀다 (데모 care.ts의 규칙)
const TENDER: EmotionId[] = ["sad", "tired", "anxious", "lonely", "listless"];

const DIRECTION_ASK: Record<DirectionId, string> = {
  cry: "실컷 울 수 있는 영화",
  comfort: "다독여 주고 마음을 가라앉혀 주는 따뜻한 영화",
  shift: "그 일에서 잠시 벗어나 기분을 바꿔 주는 영화",
  stay: "지금 기분에 공감하며 곁에 머무는 영화",
  // 쉬기는 조용한 영화가 아니라 힐링 테마의 영화다(12/10 태오). "잔잔하고 편안한"이라고 쓰면 검색과 AI가 조용하지만 쓸쓸한 영화를 고른다.
  // 이 말은 검색 문장(localEngine.ts)과 AI 지시문(ragAi.ts) 양쪽에 들어간다. 웃기는 영화는 "웃고 싶어요" 쪽이다
  rest: "아무 생각 없이 보다 보면 마음이 풀리는 힐링 영화",
  energy: "다시 해 볼 힘을 주는 영화",
  laugh: "가볍게 웃을 수 있는 영화",
  thrill: "푹 빠져들게 하는 몰입감 있고 두근거리는 영화",
  vent: "속이 시원해지는 통쾌한 영화",
  think: "보고 나서 여운이 남는 영화",
};

// 방향을 고른 뒤 한 번 더 물어 고른 영화의 결(12/23, types/api.ts의 MOODS). 화면 문구(content/copy.ts)와 같은 뜻을 영화를 꾸미는 말로 적는다
const MOOD_ASK: Record<MoodId, string> = {
  calm: "잔잔하게 흘러가는",
  cheerful: "유쾌하고 슬며시 웃음이 나는",
  warm: "마음이 따뜻해지는",
  flutter: "설레는",
  heavy: "가슴이 먹먹해지는",
  dreamy: "꿈결 같고 몽환적인",
  punchy: "통쾌하고 속이 뚫리는",
  tense: "긴장감 있고 숨죽이게 되는",
  eerie: "오싹하고 서늘한",
};

/** 고른 방향을 풀어 쓴 말. 결을 골랐으면 뒤에 붙인다. 검색 문장(localEngine.ts)과 AI 지시문 양쪽에 같은 말이 들어간다 */
export function askOf(direction: DirectionId, mood?: MoodId): string {
  return mood ? `${DIRECTION_ASK[direction]}. 그중에서도 ${MOOD_ASK[mood]} 결의 영화` : DIRECTION_ASK[direction];
}

// AI에게 알려 줄 OTT 이름 (화면 문구 파일과 따로 둔다: 서버 프롬프트용)
const OTT_NAME: Record<OttId, string> = {
  netflix: "넷플릭스", tving: "티빙", coupang: "쿠팡플레이", disney: "디즈니+", wavve: "웨이브", watcha: "왓챠",
};

// id는 RAG 후보에만 있다(영화 표의 TMDB id). 임시 로직 후보는 제목으로 TMDB에서 찾아야 한다
type Candidate = { id?: number; title: string; original_title: string; year: number; pick_reason: string; skip_reason: string };
type AiOut = { message?: unknown; candidates?: unknown };

function systemPrompt(avoidThemes: string[]) {
  return `너는 지금 기분에 맞는 영화를 골라 주는 큐레이터다. 반드시 JSON 하나로만 답한다.
한국의 넷플릭스·티빙·쿠팡플레이·디즈니+·웨이브·왓챠에서 볼 수 있을 법한, 실제로 있는 영화만 고른다. 지어내지 않는다.
후보는 정확히 ${CANDIDATES}편, 어울리는 순서대로. 서로 비슷한 영화만 몰리지 않게 한다.
${WISH_RANK_RULE}
누구나 아는 대표작만 고르지 말고, 덜 알려졌지만 지금 기분에 잘 맞는 영화도 섞는다.
${avoidThemes.length ? `다음 소재가 중심인 영화는 고르지 않는다: ${avoidThemes.join(", ")}\n` : ""}각 후보: title(한국어 제목), original_title(원제, 원어 그대로), year(개봉 연도 숫자),
pick_reason(이 영화가 사용자가 고른 말에 어떻게 맞는지, 한 문장),
skip_reason(이번엔 고르지 않을 때 이유. 해요체 한 문장, 40자 이내, 영화 제목은 넣지 않는다. 화면에 "〈제목〉 이유"로 붙어 보인다).
message: 사용자에게 건네는 말 한두 문장. 해요체. 영화 제목은 넣지 않는다. ${ONE_MOVIE_RULE}
${NO_EMOTION_RULE}
${SKIP_RULE}
${WISH_RULE}
형식: {"message": "...", "candidates": [{"title": "", "original_title": "", "year": 2019, "pick_reason": "", "skip_reason": ""}]}`;
}

function parse(raw: AiOut): { message: string; candidates: Candidate[] } | null {
  if (typeof raw.message !== "string" || !Array.isArray(raw.candidates)) return null;
  const candidates = raw.candidates
    .filter(
      (c): c is Candidate =>
        typeof c?.title === "string" && typeof c?.original_title === "string" && Number.isInteger(c?.year) &&
        typeof c?.pick_reason === "string" && typeof c?.skip_reason === "string",
    )
    // 약속한 칸만 옮긴다. AI가 id 같은 칸을 덧붙여도 따라 들어오지 않게(id가 있으면 영화 표에서 온 후보로 다뤄 확인을 건너뛴다)
    .map(({ title, original_title, year, pick_reason, skip_reason }) => ({ title, original_title, year, pick_reason, skip_reason }));
  return candidates.length ? { message: raw.message, candidates } : null;
}

/** 남은 시간 안에 끝나지 않으면 fallback을 돌려준다. 늦은 작업은 결과를 버린다(전체 15초를 넘기지 않으려고) */
function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), Math.max(0, ms)))]);
}

/**
 * AI에게 후보를 받는다. 형식이 틀리면 남은 시간 안에서 1번만 다시 묻는다.
 * 실패하면 이유를 돌려준다: 시간 초과면 timeout, 형식 오류면 ai_invalid (화면·GA가 구분한다)
 */
// reserveMs: 이 호출 뒤의 일(TMDB 확인·상세 주소)에 남겨 둘 시간. RAG에서 늦게 넘어온 요청은 남은 시간을 AI가 다 쓰면
// 영화를 확인할 시간이 없어 후보를 전부 버리게 된다. 그럴 바에는 일찍 timeout으로 답해 화면이 다시 시도하게 한다.
async function getCandidates(req: RecommendRequest, avoidThemes: string[], deadline: number, reserveMs = 0) {
  // 고른 OTT를 AI에게 알려 준다. 모르고 고르면 후보 8편이 모두 다른 OTT 영화라 넓혀지는 경우가 생겼다(QA 상-1).
  const ott = req.my_ott.length ? `\n사용자가 구독한 OTT: ${req.my_ott.map((o) => OTT_NAME[o]).join(", ")} (한국에서 이 OTT로 볼 수 있는 영화를 우선 고른다)` : "";
  // 이 브라우저에서 최근 추천한 영화는 AI에게 미리 알려 빼게 한다. 그래도 내면 아래 pickMovie에서 ID로 한 번 더 거른다.
  // seen은 300편 넘게 올 수 있어 지시문에는 최근 SEEN_PROMPT_MAX편만 넣는다(토큰이 늘지 않게). 나머지는 ID로만 거른다
  const seen = req.seen?.length ? `\n이미 추천한 영화(고르지 않는다): ${req.seen.slice(0, SEEN_PROMPT_MAX).map((s) => s.title).join(", ")}` : "";
  // 싫어요한 영화도 같은 방식: AI가 후보 자리를 낭비하지 않게 미리 알리고, 아래에서 ID로 한 번 더 거른다(설계 문서 "싫어요한 영화는 다시 안 뜨게 하기").
  const disliked = req.disliked?.length ? `\n사용자가 싫다고 한 영화(고르지 않는다): ${req.disliked.map((s) => s.title).join(", ")}` : "";
  const user = `사용자 문장: ${req.text}\n감정: ${req.emotion_read === false ? NO_EMOTION : req.emotion}\n원하는 것: ${askOf(req.direction, req.mood)}${wishLines(req.emotion, req.direction, req.emotion_read !== false, req.direction_skipped === true)}${ott}${seen}${disliked}`;
  let failure: ApiError = "ai_invalid";
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now() - reserveMs;
    if (attempt > 0 && left < RETRY_MIN_LEFT_MS) break;
    if (left <= 0) {
      failure = "timeout";
      break;
    }
    try {
      // 다시 묻는 호출도 남은 시간보다 오래 기다리지 않는다
      const raw = await chatJson<AiOut>("pick.fallback", systemPrompt(avoidThemes), user, 1500, Math.min(AI_TIMEOUT_MS, left), CANDIDATE_EFFORT);
      const out = parse(raw);
      if (out) return { ok: true as const, ...out };
      failure = "ai_invalid";
    } catch (e) {
      if (!(e instanceof AiError)) throw e; // 충전금 소진은 바로 위로
      failure = e.message === "timeout" ? "timeout" : "ai_invalid";
    }
  }
  return { ok: false as const, error: failure };
}

// old: 최근 추천받은 영화(seen)에만 걸린 후보. 평소에는 버리고, 5편을 못 채울 때만 오래된 것부터 다시 쓴다
type Checked = { c: Candidate; info: MovieInfo; old?: true };

export type PickResult = { ok: true; body: RecommendSuccess } | { ok: false; error: ApiError };

export async function pickMovie(req: RecommendRequest, coldStart: boolean, startedAt: number): Promise<PickResult> {
  const deadline = startedAt + TOTAL_MS;
  const care = careFor(req.text);
  const avoid = [...ALWAYS_AVOID, ...(TENDER.includes(req.emotion) && req.direction !== "cry" ? DARK_THEMES : []), ...care.keywords];

  // RAG가 켜져 있으면 먼저 영화 표에서 후보를 찾는다. 고르기 AI까지 가서 실패하면 오류로 끝내고(임시 로직을 돌릴 시간이 없다),
  // 그 전 단계에서 실패하거나 후보가 모자라면(fallback) 아래 임시 로직으로 넘어간다.
  let rag: RagResult | null = null;
  // 예전 엔진(RECOMMEND_ENGINE=local)도 같은 자리에 들어온다. 영화 6,682편 파일에서 찾는다(localEngine.ts)
  const local = localReady();
  if (local || ragReady()) {
    try {
      rag = local
        ? await localCandidates(req, askOf(req.direction, req.mood), startedAt, deadline, avoid)
        : await ragCandidates(req, askOf(req.direction, req.mood), startedAt, deadline);
    } catch (e) {
      // 예상하지 못한 오류(영화 표가 약속과 다른 모양을 주는 등)로 추천이 멈추면 안 된다. 오류 종류만 남기고 임시 로직으로 넘어간다
      if (local) console.warn("local engine error:", e instanceof Error ? e.message.slice(0, 200) : e); // 데이터 파일 경로·모양 문제를 찾으려고 남긴다(사용자 문장 없음)
      rag = { kind: "fallback", reason: `unexpected:${e instanceof Error ? e.name : "unknown"}` };
    }
  }
  if (rag?.kind === "error") return { ok: false, error: rag.error };
  if (rag?.kind === "fallback") console.warn("rag fallback:", rag.reason); // reason은 "search"·"pool:8" 같은 종류 이름뿐이다(사용자 문장 없음)

  let ai: Awaited<ReturnType<typeof getCandidates>>;
  if (rag?.kind === "ok") {
    ai = { ok: true, message: rag.message, candidates: rag.candidates };
  } else {
    try {
      // RAG를 거쳐 온 요청은 이미 시간을 썼으므로, 뒤의 영화 확인 몫을 미리 떼어 둔다
      ai = await getCandidates(req, care.themes, deadline, rag ? DETAIL_RESERVE_MS + TMDB_CHECK_RESERVE_MS : 0);
    } catch (e) {
      if (e instanceof BudgetError) return { ok: false, error: "budget_exhausted" };
      throw e;
    }
  }
  if (!ai.ok) return { ok: false, error: ai.error };

  // 후보를 동시에(병렬로) 확인한다. 못 찾은 영화·포스터/줄거리 없는 영화·성인물·피할 소재 영화는 버린다.
  // 한 후보에 TMDB를 여러 번 차례로 부르므로(검색 최대 2번 + 상세) 남은 시간 안에 못 끝난 후보는 버린다.
  // 최근 추천받은 영화(seen)·싫어요한 영화(disliked)도 버린다. 추천작뿐 아니라 고민했던 후보에도 다시 보이지 않게.
  // (seen에만 걸린 후보는 표시만 해 두었다가, 5편을 못 채울 때 오래된 것부터 다시 쓴다. 아래 안전장치)
  // 싫어요 때문에 뺀 영화 수는 GA excluded_count로 보낸다(같은 영화가 두 번 걸려도 1편으로 셈).
  const seenOrder = (req.seen ?? []).map((s) => s.id); // 앞이 최근
  const seenIds = new Set(seenOrder);
  const shownIds = new Set((req.shown ?? []).map((s) => s.id)); // shown: 이 문장으로 이미 지나간 영화. 다시 허용하지 않는다
  const dislikedIds = new Set((req.disliked ?? []).map((s) => s.id));
  const excluded = new Set<number>();
  let tmdbFailed = false; // 후보 중 하나라도 TMDB 장애로 확인하지 못했는지
  const checkBudget = deadline - Date.now() - DETAIL_RESERVE_MS;
  const checked = (
    await Promise.all(
      ai.candidates.slice(0, CANDIDATES).map((c) =>
        within(
          (async (): Promise<Checked | null> => {
            let info: MovieInfo | null;
            try {
              const id = c.id ?? (await findMovie(c.title, c.original_title, c.year));
              info = id ? await movieInfo(id) : null;
            } catch (e) {
              if (!(e instanceof TmdbError)) throw e;
              tmdbFailed = true; // 그 후보만 버린다. 아래에서 고를 영화가 없을 때 안내를 정하는 데 쓴다
              return null;
            }
            if (info && dislikedIds.has(info.id)) excluded.add(info.id);
            // RAG 후보(c.id 있음)는 영화 표의 소재 칸으로 이미 걸렀으므로 TMDB 키워드로 다시 거르지 않는다.
            // 다시 거르면 성폭력·아동학대처럼 사람이 다시 판정해 둔 결과가 키워드 때문에 뒤집힌다.
            // 예전 엔진은 소재 칸이 없으므로 TMDB 키워드로 거른다
            const safe = (c.id !== undefined && !local) || !touchesAny(info?.keywords ?? [], avoid);
            if (!info || shownIds.has(info.id) || dislikedIds.has(info.id) || !safe) return null;
            return seenIds.has(info.id) ? { c, info, old: true } : { c, info };
          })(),
          checkBudget,
          null,
        ),
      ),
    )
  ).filter((x): x is Checked => x !== null);
  // 지금 센다: 시간 초과로 버린 후보도 뒤늦게 끝나면 excluded에 더해지므로, 응답 직전에 읽으면 수가 부풀려진다
  // RAG는 싫어요한 영화를 검색 단계에서 미리 빼므로 여기까지 오지 않는다. 그때 뺀 수를 쓴다
  const excludedCount = rag?.kind === "ok" ? rag.excludedCount : excluded.size;
  // 제목이 달라도 같은 TMDB 영화면 하나만 남긴다(연출·고민했던 후보에 같은 영화가 겹치지 않게)
  const all = uniqueById(checked, (m) => m.info.id);
  if (Date.now() > deadline) return { ok: false, error: "timeout" };

  // "상관없어요"(빈 배열)면 OTT로 거르지 않는다. 내 OTT에 없으면 국내 OTT 어디든 있는 영화로 넓힌다(조건 풀기 2단계).
  const mine = (m: Checked) => req.my_ott.length === 0 || m.info.providers.some((p) => !p.paid && req.my_ott.includes(p.id));
  // AI 1등을 그대로 쓰지 않고 위쪽 몇 편 중 무작위로 고른다(같은 영화만 나오는 문제, variety.ts)
  // 구독으로 볼 수 있는 곳만 센다. 따로 결제해야 하는 영화(paid)는 구독 영화를 하나도 못 고를 때만 쓴다(12/26 태오: 구독이 먼저)
  const onAnyOtt = (m: Checked) => m.info.providers.some((p) => !p.paid);
  const onPaid = (m: Checked) => m.info.providers.length > 0;
  // RAG는 AI의 1위(조건을 통과한 첫 영화)를 그대로 추천한다. "고민 끝에 4편을 떨어뜨리는" 연출과 실제가 같도록(11/30 동훈 결정). 탈락 이유는 고른 방향에 비춰 쓴다(ragAi.ts).
  // 다양성은 검색 단계의 "위쪽 30편 중 12편 무작위 뽑기"가 맡는다. 임시 로직은 지금처럼 위쪽 3편 중 무작위
  // 예전 엔진은 고른 OTT 안에서만 추천한다(다른 OTT로 넓히지 않음, 12/2 태오). 후보도 이미 고른 OTT로 좁혀 왔다(localEngine.ts)
  const widen = local && req.my_ott.length ? (m: Checked) => onAnyOtt(m) && mine(m) : onAnyOtt;
  const strict = (m: Checked) => onAnyOtt(m) && mine(m);
  // 후보 고갈 안전장치(12/22): seen을 300편까지 빼므로, 새 영화만으로 5편(추천 1 + 고민했던 후보 4)을 못 채우면
  // seen에만 걸린 후보를 가장 오래된 것부터 모자란 만큼만 되살린다(variety.ts reallowOldest). 추천 1편은 새 영화에서 먼저 고른다
  const fresh = all.filter((m) => !m.old);
  const back = reallowOldest(fresh.filter(strict).length, all.filter((m) => m.old && strict(m)), (m) => m.info.id, seenOrder, 1 + REJECTS);
  const unique = [...fresh, ...back];
  const rnd = rag?.kind === "ok" ? () => 0 : undefined;
  const chosen = pickOne(fresh, strict, widen, rnd) ?? pickOne(back, strict, widen, rnd) ?? (req.my_ott.length ? undefined : pickOne(fresh, onPaid, onPaid, rnd));
  // 고를 영화가 없을 때: 확인하지 못한 후보가 있었다면 TMDB 장애라 "볼 수 있는 곳 없음"이 아니다. 다시 해 볼 수 있게 timeout으로 답한다
  if (!chosen) return { ok: false, error: tmdbFailed ? "timeout" : "no_provider" };

  const { keywords, ...movie } = chosen.info; // keywords는 거르기에만 쓰고 응답에는 넣지 않는다
  void keywords;
  // 연출용 "빠지는 후보": TMDB 확인을 통과한 나머지 후보를 AI 순위대로. 뺀 이유는 AI가 쓴 skip_reason,
  // 단 고른 OTT에 없어서 빠진 후보는 그 이유로 바꾼다. 추천작도 고른 OTT에 없으면(넓힌 경우) 바꾸지 않는다(rejectReason).
  // 확인된 영화만 쓰므로 포스터가 항상 있다. 모자라면 있는 만큼만(0편이면 화면이 연출을 건너뜀).
  const chosenOnMyOtt = mine(chosen);
  // 고른 OTT에 있는 후보를 먼저 채우고, 모자라면 없는 후보로 채운다(myOttFirst)
  // movie: 결과 화면에서 이 후보로 바꿀 때 쓰는 정보. 보러 가기 주소도 추천작과 똑같이 붙는다(tmdb.ts movieInfo)
  // 추천작이 고른 OTT에 있으면 고른 OTT에 없는 후보는 아예 보여 주지 않는다. "고른 OTT에는 없어요"가 보이면
  // "그럼 왜 후보에 넣었지?"가 된다(12/2 태오). 그래서 후보가 4편보다 적을 수 있다(화면은 있는 만큼만 보여 준다)
  const others = unique.filter((m) => m !== chosen && (!chosenOnMyOtt || mine(m)));
  // 볼 수 있는 곳이 없는 후보는 맨 뒤로 민다(12/9): 미리 모은 OTT 정보가 낡아 드물게 섞인다. 바꾸기로 골라도 보러 갈 곳이 없다
  // AI가 직접 쓴 탈락 이유가 있는 후보를 먼저 보여 준다. 기본 문구가 붙은 후보(이유가 검사에 걸렸거나 AI가 본 적 없는 예비 후보)는
  // 다른 후보가 모자랄 때만 나온다. 같은 문장이 한 화면에 되풀이되면 "제대로 안 골랐구나"로 읽힌다(12/9 태오)
  const realFirst = myOttFirst(others, (m) => m.c.skip_reason !== SKIP_REASON_FALLBACK);
  const rejects: Reject[] = myOttFirst(realFirst, (m) => mine(m) && onAnyOtt(m))
    .slice(0, REJECTS)
    .map((m) => {
      const { keywords: _k, ...info } = m.info;
      void _k;
      return {
        id: m.info.id,
        title: m.info.title,
        poster_path: m.info.poster_path,
        reason: rejectReason(m.c.skip_reason, m.info.providers.filter((p) => !p.paid), req.my_ott, chosenOnMyOtt),
        movie: { ...info, reason: m.c.pick_reason, providers: info.providers.map((p) => ({ ...p, is_my_ott: !p.paid && req.my_ott.includes(p.id) })) },
      };
    });

  // 한줄평은 추천작과 후보(바꾸기로 결과가 될 수 있음)를 한 번에 읽는다. 키 없음·오류·늦음이면 칸 없이 보낸다(comments.ts).
  const comments = await within(getComments([movie.id, ...rejects.map((r) => r.id)]), deadline - Date.now(), undefined);
  const withComments = (id: number) => {
    if (!comments) return {};
    const s = comments.get(id);
    return { comments: s?.comments ?? [], comment_counts: s?.counts ?? { bad: 0, okay: 0, good: 0 } };
  };
  for (const r of rejects) if (r.movie) Object.assign(r.movie, withComments(r.id));
  const providers = movie.providers.map((p) => ({
    ...p,
    is_my_ott: !p.paid && req.my_ott.includes(p.id), // 따로 결제해야 하면 내 OTT로 치지 않는다
  }));
  return {
    ok: true,
    body: {
      ok: true,
      recommendation_id: crypto.randomUUID(),
      emotion: req.emotion,
      direction: req.direction,
      message: ai.message,
      movie: { ...movie, providers, reason: chosen.c.pick_reason, ...withComments(movie.id) },
      rejects,
      meta: {
        latency_ms: Date.now() - startedAt,
        cold_start: coldStart,
        on_my_ott: providers.some((p) => p.is_my_ott), // 가짜 응답과 같은 기준: 고른 OTT에 실제로 있을 때만 true
        excluded_count: excludedCount,
      },
    },
  };
}
