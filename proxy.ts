import { NextResponse, type NextRequest } from "next/server";

// 다른 주소에서 여는 화면(토스 앱인토스 미니앱)이 이 서버의 /api를 부를 수 있게 허락한다(CORS).
// 허락할 주소는 Vercel 환경변수 CORS_ORIGINS에 쉼표로 적는다. 비밀 값이 아니다.
//   예: https://feelm.apps.tossmini.com,https://feelm.private-apps.tossmini.com
// 비어 있으면 아무 주소도 허락하지 않는다(지금 웹은 같은 주소라 필요 없다).
const allowed = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || !allowed.includes(origin)) return NextResponse.next();

  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-feelm-device", // x-feelm-device = 기기 키(types/api.ts DEVICE_HEADER)
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  // 본 요청 전에 브라우저가 먼저 묻는 요청(preflight)에는 바로 답한다
  if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers });

  const res = NextResponse.next();
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  return res;
}

export const config = { matcher: "/api/:path*" };
