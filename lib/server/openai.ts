import "server-only";
import { logUsage, readReplay, replayPath, writeReplay, type AiCallName } from "./aiUsage";

// OpenAI 호출을 한 곳에 모은 파일. 감정 읽기와 추천이 같이 쓴다.
// 모델은 환경변수 OPENAI_MODEL(기본 gpt-6-luna, 동훈 결정 11/26).
// 응답은 항상 JSON 한 덩어리로 받는다(response_format: json_object).

const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";
// 추론 모델은 생각하는 데도 토큰을 써서 느려진다. 짧은 판단만 하므로 낮게 둔다. 비우면 보내지 않는다.
const REASONING = process.env.OPENAI_REASONING_EFFORT ?? "low";

/** 충전금이 떨어졌을 때. 재시도하지 않고 budget_exhausted로 보낸다 (설계 문서 "예산 소진 감지") */
export class BudgetError extends Error {}
/** 시간 초과·형식 오류·그 밖의 실패 */
export class AiError extends Error {}

export const aiReady = () => Boolean(process.env.OPENAI_API_KEY);

const CHAT_URL = "https://api.openai.com/v1/chat/completions";

/** name: 사용량 기록에서 어느 호출인지 구분하는 이름표(aiUsage.ts). 지시문·사용자 문장은 기록에 넣지 않는다 */
export async function chatJson<T>(
  name: AiCallName,
  system: string,
  user: string,
  maxTokens: number,
  timeoutMs: number,
  effort: string = REASONING, // 호출마다 추론 정도를 바꿀 수 있게
): Promise<T> {
  const body = {
    model: MODEL,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: maxTokens,
    ...(effort ? { reasoning_effort: effort } : {}),
  };
  const startedAt = Date.now();
  // 측정용 응답 저장(AI_REPLAY_DIR, 내 PC에서만): 같은 요청을 이미 받아 둔 적이 있으면 OpenAI를 부르지 않는다
  const replayFile = replayPath(CHAT_URL, MODEL, body);
  const saved = await readReplay(replayFile);

  let res: Response | undefined;
  if (saved === undefined) {
    try {
      res = await fetch(CHAT_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new AiError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
    }
  }

  // 본문을 읽다가 끊기거나(시간 초과) JSON이 아니어도 AiError로 바꾼다. 그래야 화면이 500 대신 약속된 오류를 받는다.
  try {
    let data: unknown = saved;
    if (res) {
      if (!res.ok) {
        const errBody = await res.text();
        // 결제·크레딧 부족은 429 + insufficient_quota로 온다. 요청이 많아서 난 429(rate limit)와 구분한다.
        if (res.status === 402 || /insufficient_quota|billing/i.test(errBody)) throw new BudgetError(errBody.slice(0, 200));
        throw new AiError(`http ${res.status}`);
      }
      data = await res.json();
    }
    // 답이 형식에 안 맞아 버려지더라도 토큰 값은 이미 나갔으므로, 검사하기 전에 사용량부터 남긴다
    logUsage(name, MODEL, data, startedAt, !res);
    const text: unknown = (data as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text) throw new AiError("empty");
    const parsed: unknown = JSON.parse(text);
    // AI가 null이나 배열을 돌려주면 받는 쪽에서 칸을 읽다 터지므로 객체만 통과시킨다
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new AiError("not an object");
    // 쓸 수 있는 답만 저장한다(형식이 깨진 답을 저장하면 다시 물어볼 기회가 사라진다)
    if (res) await writeReplay(replayFile, data);
    return parsed as T;
  } catch (e) {
    if (e instanceof BudgetError || e instanceof AiError) throw e;
    throw new AiError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "invalid response");
  }
}
