import { addComment } from "@/lib/server/comments";

export const maxDuration = 10;

// 한줄평 남기기. API 입구만 담당하고 처리는 lib/server/comments.ts에 있다 (docs/designs/comments-v1.md)
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = null; // JSON이 아니면 invalid_input
  }
  // Vercel이 넣어 주는 실제 접속 IP. 여러 개면 첫 번째가 사용자. 해시로만 쓰고 저장하지 않는다
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const { status, body } = await addComment(raw, ip);
  return Response.json(body, { status });
}
