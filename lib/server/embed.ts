import "server-only";
import { logUsage, readReplay, replayPath, writeReplay } from "./aiUsage";

// 문장을 숫자 목록(임베딩 벡터)으로 바꾸는 함수. 뜻이 비슷한 문장은 비슷한 숫자 목록이 된다.
// 감정 예시 DB에 넣은 벡터와 같은 모델·차원이어야 비교가 맞으므로 둘 다 여기 한 곳에서 정한다.
// Vercel AI Gateway(여러 AI 회사 모델을 한 주소로 부르는 중계 서비스)를 통해 부른다.

export const EMBED_MODEL = "google/gemini-embedding-001";
export const EMBED_DIM = 512;

/** 임베딩 실패(시간 초과·HTTP 오류·모양 이상). 받는 쪽은 이걸 보고 임시 로직(LLM만)으로 넘어간다 */
export class EmbedError extends Error {}

const EMBED_URL = "https://ai-gateway.vercel.sh/v1/embeddings";

export const embedReady = () => Boolean(process.env.AI_GATEWAY_API_KEY);

/** 문장 하나를 길이 1로 정규화한 512차원 벡터로. 실패는 전부 EmbedError로 바꿔 던진다 */
export async function embedText(text: string, timeoutMs: number): Promise<number[]> {
  return (await embedTexts([text], timeoutMs))[0];
}

/**
 * 문장 여러 개를 호출 1번으로 벡터로 바꾼다(보낸 순서 그대로). 무료 한도가 분당 5회라 호출 수를 아끼려고 묶어 보낸다.
 * 실패(시간 초과·HTTP 오류·모양 이상)는 전부 EmbedError로 바꿔 던진다.
 */
export async function embedTexts(texts: string[], timeoutMs: number): Promise<number[][]> {
  const body = { model: EMBED_MODEL, input: texts, dimensions: EMBED_DIM };
  const startedAt = Date.now();
  // 측정용 응답 저장(aiUsage.ts, 내 PC에서만): 같은 문장 묶음을 이미 받아 둔 적이 있으면 Gateway를 부르지 않는다
  const replayFile = replayPath(EMBED_URL, EMBED_MODEL, body);
  let data = await readReplay(replayFile);
  const replayed = data !== undefined;
  if (!replayed) {
    try {
      const res = await fetch(EMBED_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new EmbedError(`http ${res.status}`);
      data = await res.json();
    } catch (e) {
      if (e instanceof EmbedError) throw e;
      throw new EmbedError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
    }
  }
  logUsage("embed.gateway", EMBED_MODEL, data, startedAt, replayed);
  const rows: unknown = (data as { data?: unknown } | null)?.data;

  if (!Array.isArray(rows) || rows.length !== texts.length) throw new EmbedError("bad vector");
  const vectors = rows.map((row) => {
    const vec: unknown = row?.embedding;
    if (!Array.isArray(vec) || vec.length !== EMBED_DIM || !vec.every((x) => typeof x === "number")) {
      throw new EmbedError("bad vector");
    }
    // DB 쪽 벡터도 길이 1로 맞춰 저장했으므로, 같은 기준으로 맞춰야 유사도(코사인) 값이 올바르다
    const norm = Math.hypot(...vec);
    if (!norm) throw new EmbedError("zero vector");
    return vec.map((x: number) => x / norm);
  });
  // 쓸 수 있는 벡터만 저장한다(모양이 깨진 답을 저장하면 다시 물어볼 기회가 사라진다)
  if (!replayed) await writeReplay(replayFile, data);
  return vectors;
}
