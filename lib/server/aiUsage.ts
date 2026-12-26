import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// AI 호출의 (1) 사용량 기록과 (2) 측정용 응답 저장을 한 곳에 모은 파일.
// openai.ts(chatJson), localEngine.ts·embed.ts(임베딩)가 같이 쓴다.
//
// 왜: 12/9에 추천 품질을 재느라 실제 AI를 약 1,700건 불렀는데, 호출마다 토큰을 얼마 썼는지 남기지 않아
//     어느 호출이 비싼지 알 수 없었다. 먼저 재고(1), 측정 스크립트가 같은 입력으로 AI를 다시 부르지 않게 한다(2).
//
// 개인정보 규칙: 기록과 파일 이름에는 지시문·사용자 문장을 넣지 않는다. 요청 내용은 SHA-256 해시로만 쓴다.

// ---------- (1) 사용량 기록 ----------

/** Vercel 로그에서 이 글자로 검색한다. 바꾸면 예전 검색식이 안 맞으니 그대로 둔다 */
export const USAGE_PREFIX = "[ai-usage]";

export type AiCallName =
  | "emotion.read" // 감정 읽기 (readEmotion.ts)
  | "rag.split" // 문장 나누기 (ragAi.ts splitText)
  | "rag.subtext" // 문장의 속뜻과 어울리는 영화 떠올리기 (subtext.ts)
  | "rag.pick" // 후보 중 영화 고르기 (ragAi.ts pickRanked)
  | "pick.fallback" // 임시 로직: AI가 기억으로 후보를 낸다 (pickMovie.ts)
  | "embed.local" // 예전 엔진의 문장 임베딩 (localEngine.ts, OpenAI)
  | "embed.gateway"; // 추천 RAG의 문장 임베딩 (embed.ts, Vercel AI Gateway)

const count = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);

/**
 * 호출 한 건의 사용량을 서버 로그에 JSON 한 줄로 남긴다. 예:
 * [ai-usage] {"name":"rag.pick","model":"gpt-6-luna","in":2143,"out":612,"cached":0,"reasoning":0,"ms":4210}
 *  - in: 입력 토큰(cached 포함), out: 출력 토큰(reasoning 포함), cached: 할인받은 입력 토큰, reasoning: 생각하는 데 쓴 토큰
 *  - replay: true면 저장해 둔 응답을 돌려준 것이라 실제로는 돈이 나가지 않았다(토큰 수는 처음 불렀을 때의 값)
 * 응답에 usage가 없으면 토큰 칸 없이 이름·모델·시간만 남긴다. 기록 때문에 추천이 멈추면 안 되므로 절대 던지지 않는다.
 */
export function logUsage(name: AiCallName, model: string, data: unknown, startedAt: number, replay = false): void {
  try {
    const u = (data as { usage?: Record<string, unknown> } | null)?.usage ?? {};
    const line = {
      name,
      model,
      in: count(u.prompt_tokens),
      out: count(u.completion_tokens),
      cached: count((u.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens),
      reasoning: count((u.completion_tokens_details as Record<string, unknown> | undefined)?.reasoning_tokens),
      ms: Date.now() - startedAt,
      ...(replay ? { replay: true } : {}),
    };
    console.log(`${USAGE_PREFIX} ${JSON.stringify(line)}`);
  } catch {
    // 기록 실패는 무시한다
  }
}

// ---------- (2) 측정용 응답 저장 ----------
// 환경변수 AI_REPLAY_DIR(폴더 경로)을 정해 준 경우에만 켜진다. 저장소 밖 폴더를 쓴다(git에 올라가지 않게).
// 켜져 있으면 AI 응답을 <폴더>/<모델>-<요청 해시>.json으로 저장하고, 같은 요청이 다시 오면 AI를 부르지 않고 그 파일을 돌려준다.
//  - 파일에는 응답만 담는다. 요청(지시문·사용자 문장)은 담지 않고 파일 이름의 해시로만 쓰인다.
//    단, AI의 답 자체에 사정이 요약되어 담길 수 있으므로(예: 문장 나누기 결과) trace.ts와 같이 **내 PC에서만** 쓴다.
//  - 배포 환경(Vercel이 VERCEL=1을 넣어 준다)에서는 환경변수가 있어도 켜지지 않는다. 실제 사용자에게 예전 답이 나가면 안 된다.
//  - 요청 내용이 한 글자라도 다르면 해시가 달라 새로 부른다. 지시문·모델·출력 길이를 바꾸면 자동으로 새로 받는다.
//  - 한계: 추천은 후보를 무작위로 뽑으므로(localEngine.ts의 shuffle) 같은 문장이라도 "영화 고르기" 요청은 매번 달라져
//    저장분을 못 쓰는 경우가 많다. 감정 읽기·문장 나누기·임베딩처럼 입력이 문장으로 정해지는 호출은 그대로 재사용된다.

export function replayEnabled(): boolean {
  return Boolean(process.env.AI_REPLAY_DIR) && !process.env.VERCEL;
}

/** 꺼져 있으면 null. 켜져 있으면 이 요청의 저장 파일 경로(주소·모델·요청 내용의 SHA-256) */
export function replayPath(url: string, model: string, body: unknown): string | null {
  if (!replayEnabled()) return null;
  const hash = createHash("sha256").update(JSON.stringify([url, model, body])).digest("hex");
  // 모델 이름의 "/" 등은 파일 이름에 쓸 수 없어 "_"로 바꾼다
  return path.join(process.env.AI_REPLAY_DIR as string, `${model.replace(/[^\w.-]/g, "_")}-${hash}.json`);
}

/** 저장해 둔 응답. 없거나 읽지 못하면 undefined(그러면 평소처럼 AI를 부른다) */
export async function readReplay(file: string | null): Promise<unknown> {
  if (!file) return undefined;
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** 응답을 저장한다. 쓰기에 실패해도 조용히 넘어간다(저장 때문에 추천이 멈추면 안 된다) */
export async function writeReplay(file: string | null, data: unknown): Promise<void> {
  if (!file) return;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(data), "utf8");
  } catch (e) {
    console.warn("ai replay save failed:", e instanceof Error ? e.name : "unknown");
  }
}
