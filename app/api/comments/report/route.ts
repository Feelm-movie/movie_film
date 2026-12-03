import { reportComment } from "@/lib/server/comments";

export const maxDuration = 10;

// 한줄평 신고. 3번 쌓이면 DB 함수가 그 글을 숨겨 둔다 (docs/designs/comments-v1.md)
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = null;
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const { status, body } = await reportComment(raw, ip);
  return Response.json(body, { status });
}
