import "server-only";
import {
  DIRECTIONS,
  EMOTIONS,
  type ApiError,
  type DirectionId,
  type EmotionId,
  type OttId,
  type RecommendRequest,
  type RecommendRequestV0,
  type RecommendResponse,
  type RecommendResponseV0,
} from "@/types/api";
import { takeColdStart } from "./coldStart";
import { hasCrisisWord } from "./crisisWords";
import { checkRateLimit, limitError } from "./rateLimit";
import { mockErrorFor, mockRecommend, mockRecommendV0 } from "./mockRecommend";
import { aiReady } from "./openai";
import { pickMovie } from "./pickMovie";
import { tmdbReady } from "./tmdb";
import { MAX_DISLIKED, MAX_LIKED, parseSeen } from "./variety";

// POST /api/recommend 처리 순서
// - 첫 배포 모양(요청에 emotion·direction 있음): ① 입력 검사 → ② 요청 제한 → ③ 추천
//   위기 확인은 /api/emotion에서 끝났으므로 여기서는 하지 않아요 (types/api.ts).
// - v0 모양(emotion·direction 없음): ① 입력 검사 → ② 위기 단어 확인 → ③ 요청 제한 → ④ 추천
//   화면이 첫 배포 모양으로 옮기는 동안만 남겨 둬요. 옮기고 나면 v0 갈래를 지워요.
// 첫 배포 모양은 OpenAI·TMDB 키가 둘 다 있으면 실제 추천(pickMovie), 없으면 가짜 응답이에요(자동 테스트는 키를 비우고 돌려요).
// v0 갈래는 화면이 다 옮겨 가면 지울 거라 가짜 응답 그대로 둬요.

export const MAX_TEXT = 300;
const OTT_IDS: OttId[] = ["netflix", "tving", "coupang", "disney", "wavve", "watcha"];

const ERROR_STATUS: Record<ApiError, number> = {
  invalid_input: 400,
  rate_limited: 429,
  daily_cap: 429,
  budget_exhausted: 503,
  timeout: 504,
  ai_invalid: 502,
  no_provider: 200,
};

export type HandlerResult<T> = { status: number; body: T };

export const fail = (error: ApiError): HandlerResult<{ ok: false; error: ApiError }> => ({
  status: ERROR_STATUS[error],
  body: { ok: false, error },
});

// 문장과 칩 ID는 /api/emotion과 /api/recommend가 같은 규칙으로 확인해요. 틀리면 null.
export function parseText(r: Record<string, unknown>): { text: string; chip_id?: string } | null {
  if (typeof r.text !== "string") return null;
  const text = r.text.trim();
  if (text.length === 0 || text.length > MAX_TEXT) return null;
  if (r.chip_id !== undefined && typeof r.chip_id !== "string") return null;
  return { text, chip_id: r.chip_id as string | undefined };
}

// 브라우저가 보낸 값은 믿지 않고 모양을 하나씩 확인해요.
// 첫 배포 모양이면 kind "v1", v0 모양이면 kind "v0", 틀리면 null.
type Parsed = { kind: "v1"; req: RecommendRequest } | { kind: "v0"; req: RecommendRequestV0 };

function parseRequest(raw: unknown): Parsed | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const base = parseText(r);
  if (!base) return null;
  if (!Array.isArray(r.my_ott) || !r.my_ott.every((o) => OTT_IDS.includes(o as OttId))) return null;
  const my_ott = r.my_ott as OttId[];

  // emotion·direction 중 하나라도 있으면 첫 배포 모양으로 보고, 둘 다 맞아야 통과해요.
  if (r.emotion !== undefined || r.direction !== undefined) {
    if (!EMOTIONS.includes(r.emotion as EmotionId)) return null;
    const emotion = r.emotion as EmotionId;
    // 방향은 10개 중 하나면 받아요. 감정 칩 목록 밖이어도 문장에서 읽은 바람이면 화면이 칩을 더해 보내요(설계 v2)
    if (!DIRECTIONS.includes(r.direction as DirectionId)) return null;
    // seen(최근 추천받은 영화)·disliked(싫어요 목록)는 선택 칸이라, 틀린 항목은 버리고 요청은 통과시켜요 (variety.ts)
    const seen = parseSeen(r.seen);
    const disliked = parseSeen(r.disliked, MAX_DISLIKED);
    const liked = parseSeen(r.liked, MAX_LIKED); // 본 뒤 '좋아졌어요'라고 한 영화(12/3). 비슷한 영화를 조금 앞세운다
    // 감정을 못 읽은 요청인지(12/12). false일 때만 뜻이 있어서 그때만 싣는다. 다른 값은 읽은 것으로 본다
    const unread = { ...(r.emotion_read === false ? { emotion_read: false } : {}), ...(r.direction_skipped === true ? { direction_skipped: true } : {}) };
    return { kind: "v1", req: { ...base, my_ott, emotion, direction: r.direction as DirectionId, seen, disliked, liked, ...unread } };
  }

  if (r.skip_crisis_check !== undefined && typeof r.skip_crisis_check !== "boolean") return null;
  return { kind: "v0", req: { ...base, my_ott, skip_crisis_check: r.skip_crisis_check as boolean | undefined } };
}

export async function handleRecommend(
  raw: unknown,
  ip: string,
  device?: string | null,
): Promise<HandlerResult<RecommendResponse> | HandlerResult<RecommendResponseV0>> {
  const startedAt = Date.now();

  const parsed = parseRequest(raw);
  if (!parsed) return fail("invalid_input");

  if (parsed.kind === "v0") {
    // 위기 확인은 요청 제한보다 먼저 해요. 비용이 들지 않고, 너무 자주 보낸 사람도 109 안내는 꼭 봐야 해요.
    // 사용자가 "영화 추천 계속 볼게요"를 누른 경우만 건너뛰어요.
    // 브라우저가 처음부터 붙여 보내도 영향받는 사람은 본인뿐이라 일부러 허용해요 (개발 가이드 5절).
    if (!parsed.req.skip_crisis_check && hasCrisisWord(parsed.req.text)) {
      return { status: 200, body: { ok: true, crisis: true } };
    }
  }

  const limit = await checkRateLimit("recommend", ip, device);
  if (limit.blocked) return fail(limitError(limit.blocked));

  const mockError = mockErrorFor(parsed.req.text);
  if (mockError) return fail(mockError);

  // 첫 요청 표시는 추천에 성공할 때만 써요. 오류로 끝난 요청이 써 버리면 GA의 cold_start가 틀려져요.
  // 하루 횟수는 추천에 성공했을 때만 써요(limit.use). 시간 초과 같은 실패는 횟수를 쓰지 않아요.
  if (parsed.kind === "v0") {
    await limit.use();
    return { status: 200, body: mockRecommendV0(parsed.req.my_ott, takeColdStart(), startedAt) };
  }
  if (!aiReady() || !tmdbReady()) {
    const body = mockRecommend(parsed.req, takeColdStart(), startedAt);
    if (body.ok) body.meta.remaining = await limit.use();
    return { status: 200, body };
  }
  const picked = await pickMovie(parsed.req, false, startedAt);
  if (!picked.ok) return fail(picked.error);
  picked.body.meta.cold_start = takeColdStart(); // 성공했을 때만 첫 요청 표시를 쓴다(위 주석과 같은 이유)
  picked.body.meta.remaining = await limit.use(); // 화면이 3번 남았을 때부터 "오늘 추천 ○번 남았어요"를 보여 준다
  return { status: 200, body: picked.body };
}
