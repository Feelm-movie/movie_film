import { after } from "next/server";
import { countCrisisShown } from "@/lib/server/crisisCount";
import { DEVICE_HEADER } from "@/types/api";
import { handleRecommend } from "@/lib/server/recommend";

// Vercel 함수 최대 실행 시간(초). 추천은 전체 15초 예산(AI 10초 포함)이라, Vercel 함수 기본 제한에 잘리지 않게 넉넉히 둔다.
export const maxDuration = 20;

// API 입구만 담당해요. 처리 로직은 lib/server/recommend.ts에 있어요.
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = null; // JSON이 아니면 handleRecommend가 invalid_input으로 돌려줘요
  }
  // Vercel이 넣어 주는 실제 접속 IP. 여러 개면 첫 번째가 사용자예요.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const { status, body } = await handleRecommend(raw, ip, request.headers.get(DEVICE_HEADER)); // 기기 키: 호출 제한을 기기·IP 두 단계로 센다
  // 위기 안내를 보여 줄 때만 날짜별 횟수를 센다. 응답을 먼저 보내고 그 뒤에 세서 안내가 늦어지지 않게 한다.
  if ("crisis" in body && body.crisis === true) after(() => countCrisisShown());
  return Response.json(body, { status });
}
