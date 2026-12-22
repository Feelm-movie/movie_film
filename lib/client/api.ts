import { DEVICE_HEADER } from "@/types/api";
import { deviceIdReady } from "./device";
import type { ApiError, CommentError, CommentRequest, CommentResponse, ReportRequest, ReportResponse, EmotionRequest, EmotionResponse, RecommendError, RecommendRequest, RecommendResponse } from "@/types/api";

// 화면이 서버와 대화하는 함수들. 화면은 app/api/를 통해서만 서버와 대화한다 (모양의 원본은 types/api.ts).
// 흐름: 한 줄 입력 → ① 감정 읽기(/api/emotion) → 화면이 방향 칩을 보여 줌 → ② 추천(/api/recommend, 감정·방향을 붙여서)

// 화면은 20초가 지나면 스스로 끊는다 (서버 15초 + 여유). 사용자가 끝없이 기다리지 않게 하려는 것
const CLIENT_TIMEOUT_MS = 20_000;

// 서버 주소. 웹(Vercel)은 같은 주소라 비워 두고, 토스용 정적 빌드는 Vercel 주소를 넣는다 (예: https://moviefilm-kappa.vercel.app)
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

/** 서버 응답을 못 받았을 때(연결 끊김·JSON이 아님·20초 초과) 화면이 쓰는 값. "다시 시도" 화면으로 간다. */
export type ClientError = ApiError | "network";
/** 추천 요청의 실패 값. 추천에만 있는 no_more(보여 줄 영화를 다 보여 줌)가 더 있다. 오류가 아니라 안내로 이어진다. */
export type RecommendClientError = RecommendError | "network";
type Failed<E = ClientError> = { ok: false; error: E };
export type EmotionResult = Exclude<EmotionResponse, { ok: false }> | Failed;
export type RecommendResult = Exclude<RecommendResponse, { ok: false }> | Failed<RecommendClientError>;

/** 서버 미리 깨우기. 첫 화면이 열릴 때 1번 부르고, 응답은 기다리지 않는다. */
export function warm() {
  void fetch(`${API_BASE}/api/warm`).catch(() => {});
}

// 실패해도 예외를 던지지 않고 항상 `{ ok: false, error }` 모양으로 돌려준다
async function post<T extends { ok: boolean }>(url: string, body: unknown): Promise<T | Failed> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const device = await deviceIdReady(); // 토스에서는 익명 키를 받은 뒤의 값 (웹에서는 바로 돌아온다)
    const res = await fetch(`${API_BASE}${url}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [DEVICE_HEADER]: device },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    // HTTP 상태가 아니라 본문의 ok·error 값으로 판단한다
    const data = (await res.json()) as T;
    if (typeof data?.ok !== "boolean") return { ok: false, error: "network" };
    return data;
  } catch {
    return { ok: false, error: "network" };
  } finally {
    clearTimeout(timer);
  }
}

/** ① 감정 읽기. 위기 확인도 여기서 한다. 감정을 못 읽으면 오류가 아니라 `emotion: null`이 온다. */
export function requestEmotion(body: EmotionRequest): Promise<EmotionResult> {
  return post<EmotionResponse>("/api/emotion", body) as Promise<EmotionResult>;
}

/** ② 추천. 감정과 방향을 붙여 보낸다. */
export function requestRecommend(body: RecommendRequest): Promise<RecommendResult> {
  return post<RecommendResponse>("/api/recommend", body) as Promise<RecommendResult>;
}

export type CommentResult = Exclude<CommentResponse, { ok: false }> | { ok: false; error: CommentError | "network" };

/** 한줄평 남기기. 거르기에 걸리면 status: "held"(숨겨 두고 확인), 거절이면 error */
export function sendComment(body: CommentRequest): Promise<CommentResult> {
  return post<CommentResponse>("/api/comments", body) as Promise<CommentResult>;
}

/** 한줄평 신고. 결과를 기다리지 않아도 된다(화면은 누르는 즉시 그 줄을 숨긴다) */
export function sendReport(body: ReportRequest) {
  void post<ReportResponse>("/api/comments/report", body);
}
