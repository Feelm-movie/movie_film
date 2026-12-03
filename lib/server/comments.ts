import "server-only";
import { createHash } from "node:crypto";
import {
  COMMENTS_SHOWN,
  REPORT_REASONS,
  type CommentMood,
  type ReportReason,
  type CommentResponse,
  type MovieComment,
  type ReportResponse,
} from "@/types/api";
import { judgeComment } from "./commentFilter";

// 한줄평 읽기·남기기·신고 (docs/designs/comments-v1.md). 표는 새 DB의 movie_comments(supabase/v2/002_comments.sql).
// - 읽기: 추천할 때 추천작과 후보의 보이는 글을 한 번에 읽는다. 어떤 실패에도 추천은 그대로 나가야 해서 오류를 던지지 않고 undefined(칸 숨김).
// - 남기기·신고: 로그인이 없어서 request_counts로 횟수를 센다. 열쇠는 IP를 그대로 쓰지 않고 바꾼 값(해시)만 쓴다.
// 키는 apikey 칸에만 넣는다. 새 비밀 키(sb_secret_…)는 Authorization에 넣으면 거절된다(crisisCount.ts와 같음).

const READ_TIMEOUT_MS = 1500; // OTT 상세 주소 조회와 동시에 돌려서, 이 안에 끝나면 추천 시간은 늘지 않는다
const WRITE_TIMEOUT_MS = 4000;

export const LIMITS = {
  commentsPerDay: 5,  // 한 사람 하루 한줄평
  perMovie: 1,        // 한 사람 같은 영화 (30일)
  reportsPerDay: 20,  // 한 사람 하루 신고
};
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;

function db() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""); // 끝에 "/"를 붙여 입력해도 주소가 깨지지 않게
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}

// ── 읽기 ─────────────────────────────────────────────────

export type CommentSummary = { comments: MovieComment[]; counts: Record<CommentMood, number> };
const NONE = (): CommentSummary => ({ comments: [], counts: { bad: 0, okay: 0, good: 0 } });

/**
 * 영화마다 보이는 한줄평 3개(표정을 섞어 고른 것, 최신순)와 표정별 전체 개수. 고르기는 DB 함수 comment_summary가 한다.
 * 글이 없는 영화는 빈 배열·0개. 키 없음·오류·늦음이면 undefined
 */
export async function getComments(
  movieIds: number[],
  timeoutMs = READ_TIMEOUT_MS,
): Promise<Map<number, CommentSummary> | undefined> {
  const conn = db();
  const ids = [...new Set(movieIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (!conn || ids.length === 0) return undefined;
  try {
    const res = await fetch(`${conn.url}/rest/v1/rpc/comment_summary`, {
      method: "POST",
      headers: { apikey: conn.key, "content-type": "application/json" },
      body: JSON.stringify({ p_ids: ids }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.warn("comments read failed: http", res.status);
      return undefined;
    }
    const rows: unknown = await res.json();
    if (!Array.isArray(rows)) return undefined;
    const out = new Map<number, CommentSummary>(ids.map((id) => [id, NONE()]));
    for (const r of rows as Record<string, unknown>[]) {
      const id = Number(r?.tmdb_id);
      if (!out.has(id)) continue;
      const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 0);
      const picks = Array.isArray(r.picks) ? (r.picks as Record<string, unknown>[]) : [];
      out.set(id, {
        comments: picks.map(cleanRow).filter((c): c is MovieComment => c !== null).slice(0, COMMENTS_SHOWN),
        counts: { bad: count(r.bad), okay: count(r.okay), good: count(r.good) },
      });
    }
    return out;
  } catch (e) {
    console.warn("comments read failed:", e instanceof Error ? e.name : "unknown");
    return undefined;
  }
}

// 표에 넣을 때 이미 검사하지만, 화면과의 약속(types/api.ts)은 마지막으로 서버가 한 번 더 지킨다
function cleanRow(r: Record<string, unknown>): MovieComment | null {
  if (!r || typeof r.id !== "number" || typeof r.body !== "string") return null;
  const body = r.body.trim();
  if (body.length < 2 || body.length > 40) return null;
  if (r.mood !== "bad" && r.mood !== "okay" && r.mood !== "good") return null;
  return { id: r.id, body, mood: r.mood };
}

// ── 횟수 세기 ─────────────────────────────────────────────

/** IP를 바꾼 값. 같은 IP라도 소금(IP_HASH_SALT)이 없으면 되돌려 알아낼 수 없다. 소금이 없으면 서버 비밀 키를 소금으로 쓴다 */
export function hashIp(ip: string, extra = ""): string {
  const salt = process.env.IP_HASH_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return createHash("sha256").update(`${salt}:${extra}:${ip}`).digest("hex").slice(0, 16);
}

function kstDate(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 여러 칸을 한 번에 1씩 올리고 올린 뒤의 값을 돌려준다. 실패하면 null */
async function bump(conn: { url: string; key: string }, buckets: [string, Date][]): Promise<number[] | null> {
  try {
    const res = await fetch(`${conn.url}/rest/v1/rpc/increment_counters`, {
      method: "POST",
      headers: { apikey: conn.key, "content-type": "application/json" },
      body: JSON.stringify({ p_buckets: buckets.map((b) => b[0]), p_expires_at: buckets.map((b) => b[1].toISOString()) }),
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn("comment count failed: http", res.status);
      return null;
    }
    const counts: unknown = await res.json();
    return Array.isArray(counts) && counts.length === buckets.length ? counts.map(Number) : null;
  } catch (e) {
    console.warn("comment count failed:", e instanceof Error ? e.name : "unknown");
    return null;
  }
}

// ── 남기기 ───────────────────────────────────────────────

type Result<T> = { status: number; body: T };
const MOODS: CommentMood[] = ["bad", "okay", "good"];

export async function addComment(raw: unknown, ip: string, now = new Date()): Promise<Result<CommentResponse>> {
  const r = raw as { movie_id?: unknown; mood?: unknown; body?: unknown } | null;
  const movieId = r?.movie_id;
  if (
    typeof movieId !== "number" || !Number.isInteger(movieId) || movieId <= 0 ||
    !MOODS.includes(r?.mood as CommentMood) ||
    typeof r?.body !== "string" || r.body.length > 400
  ) {
    return { status: 400, body: { ok: false, error: "invalid_input" } };
  }
  const judged = judgeComment(r.body);
  if (judged.kind === "reject") return { status: 400, body: { ok: false, error: judged.error } };

  const conn = db();
  if (!conn) {
    if (process.env.VERCEL) console.warn("comment skipped: SUPABASE env missing");
    return { status: 503, body: { ok: false, error: "unavailable" } };
  }

  // 하루 개수 · 같은 영화 · 같은 글 반복을 한 번에 센다
  const day = hashIp(ip, kstDate(now));
  const person = hashIp(ip);
  const sameText = createHash("sha256").update(`${person}:${judged.body}`).digest("hex").slice(0, 16);
  const counts = await bump(conn, [
    [`c:d:${kstDate(now)}:${day}`, new Date(now.getTime() + DAY_MS)],
    [`c:m:${movieId}:${person}`, new Date(now.getTime() + MONTH_MS)],
    [`c:t:${sameText}`, new Date(now.getTime() + MONTH_MS)],
  ]);
  if (!counts) return { status: 503, body: { ok: false, error: "unavailable" } };
  const [perDay, perMovie, repeat] = counts;
  if (perDay > LIMITS.commentsPerDay || perMovie > LIMITS.perMovie) {
    return { status: 429, body: { ok: false, error: "rate_limited" } };
  }

  const status = judged.kind === "held" || repeat > 1 ? "held" : "shown";
  const heldReason = judged.kind === "held" ? "filter" : repeat > 1 ? "repeat" : null;
  try {
    const res = await fetch(`${conn.url}/rest/v1/movie_comments`, {
      method: "POST",
      headers: { apikey: conn.key, "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({ tmdb_id: movieId, body: judged.body, mood: r.mood, status, held_reason: heldReason }),
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn("comment insert failed: http", res.status);
      return { status: 503, body: { ok: false, error: "unavailable" } };
    }
  } catch (e) {
    console.warn("comment insert failed:", e instanceof Error ? e.name : "unknown");
    return { status: 503, body: { ok: false, error: "unavailable" } };
  }
  return { status: 201, body: { ok: true, status } };
}

// ── 신고 ─────────────────────────────────────────────────

export async function reportComment(raw: unknown, ip: string, now = new Date()): Promise<Result<ReportResponse>> {
  const r = raw as { comment_id?: unknown; reason?: unknown } | null;
  const id = r?.comment_id;
  const reason = r?.reason;
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0 || !REPORT_REASONS.includes(reason as ReportReason)) {
    return { status: 400, body: { ok: false, error: "invalid_input" } };
  }
  const conn = db();
  if (!conn) return { status: 503, body: { ok: false, error: "unavailable" } };

  const counts = await bump(conn, [
    [`r:d:${kstDate(now)}:${hashIp(ip, kstDate(now))}`, new Date(now.getTime() + DAY_MS)],
    [`r:${id}:${hashIp(ip)}`, new Date(now.getTime() + MONTH_MS)],
  ]);
  if (!counts) return { status: 503, body: { ok: false, error: "unavailable" } };
  const [perDay, sameComment] = counts;
  if (perDay > LIMITS.reportsPerDay) return { status: 429, body: { ok: false, error: "rate_limited" } };
  // 같은 사람이 같은 글을 또 누르면 세지 않고 같은 답을 준다(혼자 3번 눌러 숨기지 못하게)
  if (sameComment > 1) return { status: 200, body: { ok: true } };

  try {
    const res = await fetch(`${conn.url}/rest/v1/rpc/report_comment`, {
      method: "POST",
      headers: { apikey: conn.key, "content-type": "application/json" },
      body: JSON.stringify({ p_id: id, p_reason: reason }),
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    });
    if (!res.ok) console.warn("comment report failed: http", res.status);
  } catch (e) {
    console.warn("comment report failed:", e instanceof Error ? e.name : "unknown");
  }
  return { status: 200, body: { ok: true } };
}
