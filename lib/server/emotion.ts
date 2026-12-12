import "server-only";
import { copy } from "@/content/copy";
import { DIRECTIONS, type DirectionId, type EmotionResponse } from "@/types/api";
import { hasCrisisWord } from "./crisisWords";
import { mockEmotion } from "./mockEmotion";
import { mockErrorFor } from "./mockRecommend";
import { aiReady, BudgetError } from "./openai";
import { readEmotion } from "./readEmotion";
import { checkRateLimit, limitError } from "./rateLimit";
import { fail, parseText, type HandlerResult } from "./recommend";

// POST /api/emotion 처리 순서:
// ① 입력 검사 → ② 위기 단어 확인(AI 부르기 전) → ③ 요청 제한 → ④ 감정 읽기
// ④는 OPENAI_API_KEY가 있으면 실제 AI(readEmotion), 없으면 가짜 응답이에요(자동 테스트는 키를 비우고 돌려요).
// AI가 4초 안에 못 읽거나 오류가 나면 오류 대신 emotion: null을 보내요(화면이 감정 목록 칩을 보여 줌).
// 그래서 이 API가 보내는 오류는 invalid_input·rate_limited(분당)·daily_cap(오늘 한도)·budget_exhausted뿐이에요.

// 예시 칩에 적어 둔 바람(content/copy.ts의 wish). 칩 id가 아니라 문장이 칩 문구와 똑같을 때만 쓴다(id는 브라우저가 보내는 값이라 믿지 않는다)
function chipWish(text: string): DirectionId | null {
  const wish = (copy.chips.find((c) => c.label === text) as { wish?: string } | undefined)?.wish;
  return DIRECTIONS.includes(wish as DirectionId) ? (wish as DirectionId) : null;
}

/** 감정도 바람도 못 읽은 답에만 칩의 바람을 채운다. AI가 읽은 값이 있으면 그대로 둔다 */
function withChipWish(body: EmotionResponse, text: string): EmotionResponse {
  if (!body.ok || body.crisis || body.emotion !== null || body.direction_guess !== null) return body;
  return { ...body, direction_guess: chipWish(text) };
}

export async function handleEmotion(raw: unknown, ip: string, device?: string | null): Promise<HandlerResult<EmotionResponse>> {
  if (typeof raw !== "object" || raw === null) return fail("invalid_input");
  const r = raw as Record<string, unknown>;
  const base = parseText(r);
  if (!base) return fail("invalid_input");
  if (r.skip_crisis_check !== undefined && typeof r.skip_crisis_check !== "boolean") return fail("invalid_input");

  // 위기 확인은 요청 제한보다 먼저 해요. 너무 자주 보낸 사람도 109 안내는 꼭 봐야 해요.
  if (r.skip_crisis_check !== true && hasCrisisWord(base.text)) {
    return { status: 200, body: { ok: true, crisis: true } };
  }

  // 오늘 추천을 다 쓴 사람은 여기서 막아요(문장을 읽고 방향까지 고른 뒤에야 "오늘은 여기까지"를 보지 않게, AI 비용도 아껴요).
  // 감정 읽기 자체는 IP당 하루 150번까지만 따로 세요 (lib/server/rateLimit.ts).
  const limit = await checkRateLimit("emotion", ip, device);
  if (limit.blocked) return fail(limitError(limit.blocked));

  const mockError = mockErrorFor(base.text);
  if (mockError === "rate_limited" || mockError === "daily_cap" || mockError === "budget_exhausted") return fail(mockError);

  const counting = limit.use(); // AI가 읽는 동안 같이 세요(응답이 늦어지지 않게)
  try {
    if (!aiReady()) return { status: 200, body: withChipWish(mockEmotion(base.text), base.text) };
    return { status: 200, body: withChipWish(await readEmotion(base.text, r.skip_crisis_check === true), base.text) };
  } catch (e) {
    if (e instanceof BudgetError) return fail("budget_exhausted");
    throw e;
  } finally {
    await counting;
  }
}
