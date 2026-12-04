import "server-only";
import type { EmotionResponse } from "@/types/api";
import { hasCrisisWord } from "./crisisWords";
import { mockEmotion } from "./mockEmotion";
import { mockErrorFor } from "./mockRecommend";
import { aiReady, BudgetError } from "./openai";
import { readEmotion } from "./readEmotion";
import { checkRateLimit } from "./rateLimit";
import { fail, parseText, type HandlerResult } from "./recommend";

// POST /api/emotion 처리 순서:
// ① 입력 검사 → ② 위기 단어 확인(AI 부르기 전) → ③ 요청 제한 → ④ 감정 읽기
// ④는 OPENAI_API_KEY가 있으면 실제 AI(readEmotion), 없으면 가짜 응답이에요(자동 테스트는 키를 비우고 돌려요).
// AI가 4초 안에 못 읽거나 오류가 나면 오류 대신 emotion: null을 보내요(화면이 감정 목록 칩을 보여 줌).
// 그래서 이 API가 보내는 오류는 invalid_input·rate_limited(분당)·daily_cap(오늘 한도)·budget_exhausted뿐이에요.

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

  // 감정 읽기와 추천은 횟수를 따로 세요. 같이 세면 추천 한 번에 2회씩 써요.
  const limit = await checkRateLimit("emotion", ip, device);
  if (limit.blocked) return fail(limit.blocked === "day" ? "daily_cap" : "rate_limited");

  const mockError = mockErrorFor(base.text);
  if (mockError === "rate_limited" || mockError === "budget_exhausted") return fail(mockError);

  if (!aiReady()) return { status: 200, body: mockEmotion(base.text) };
  try {
    return { status: 200, body: await readEmotion(base.text, r.skip_crisis_check === true) };
  } catch (e) {
    if (e instanceof BudgetError) return fail("budget_exhausted");
    throw e;
  }
}
