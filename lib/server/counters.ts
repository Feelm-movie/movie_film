import "server-only";
import { createHash } from "node:crypto";

// 여러 서버 복사본이 함께 쓰는 횟수 세기 (새 DB의 request_counts + increment_counters, supabase/v2/001_setup.sql).
// 한줄평 남기기·신고(comments.ts)와 감정·추천 호출 제한(rateLimit.ts)이 같이 쓴다.
// 키는 apikey 칸에만 넣는다. 새 비밀 키(sb_secret_…)는 Authorization에 넣으면 거절된다(crisisCount.ts와 같음).

export type Conn = { url: string; key: string };

export function db(): Conn | null {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""); // 끝에 "/"를 붙여 입력해도 주소가 깨지지 않게
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}

/** IP를 바꾼 값. 같은 IP라도 소금(IP_HASH_SALT)이 없으면 되돌려 알아낼 수 없다. 소금이 없으면 서버 비밀 키를 소금으로 쓴다 */
export function hashIp(ip: string, extra = ""): string {
  const salt = process.env.IP_HASH_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return createHash("sha256").update(`${salt}:${extra}:${ip}`).digest("hex").slice(0, 16);
}

/** 한국 날짜. 예: 2026-12-03 */
export function kstDate(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 여러 칸을 한 번에 1씩 올리고 올린 뒤의 값을 돌려준다. 실패하면 null(이유는 로그에만) */
export async function bump(conn: Conn, buckets: [string, Date][], timeoutMs = 4000): Promise<number[] | null> {
  // 쉰 번에 한 번쯤 기한이 지난 칸을 같이 지운다. 올리는 요청과 나란히 보내서 응답을 늦추지 않는다
  const sweeping = Math.random() < SWEEP_CHANCE ? sweepExpired(conn) : null;
  try {
    const res = await fetch(`${conn.url}/rest/v1/rpc/increment_counters`, {
      method: "POST",
      headers: { apikey: conn.key, "content-type": "application/json" },
      body: JSON.stringify({ p_buckets: buckets.map((b) => b[0]), p_expires_at: buckets.map((b) => b[1].toISOString()) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.warn("counter failed: http", res.status);
      return null;
    }
    const counts: unknown = await res.json();
    return Array.isArray(counts) && counts.length === buckets.length ? counts.map(Number) : null;
  } catch (e) {
    console.warn("counter failed:", e instanceof Error ? e.name : "unknown");
    return null;
  } finally {
    await sweeping;
  }
}

const SWEEP_CHANCE = 0.02;

/**
 * 기한이 지난 칸을 DB에서 지운다(delete_expired_counters, supabase/v2/001_setup.sql).
 * 개인정보 처리방침에 "기한이 지난 값은 지운다"고 적었으므로 실제로 지워야 한다. 실패해도 추천은 막지 않는다
 */
export async function sweepExpired(conn: Conn, timeoutMs = 1500): Promise<number | null> {
  try {
    const res = await fetch(`${conn.url}/rest/v1/rpc/delete_expired_counters`, {
      method: "POST",
      headers: { apikey: conn.key, "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.warn("sweep failed: http", res.status);
      return null;
    }
    return Number(await res.json());
  } catch (e) {
    console.warn("sweep failed:", e instanceof Error ? e.name : "unknown");
    return null;
  }
}

/** 칸의 지금 값을 읽는다(올리지 않는다). 없거나 기한이 지난 칸은 0. 실패하면 null(이유는 로그에만) */
export async function readCounts(conn: Conn, names: string[], now: Date, timeoutMs = 4000): Promise<number[] | null> {
  try {
    const list = names.map((n) => `"${n}"`).join(",");
    const query = `bucket=in.(${encodeURIComponent(list)})&expires_at=gt.${encodeURIComponent(now.toISOString())}&select=bucket,count`;
    const res = await fetch(`${conn.url}/rest/v1/request_counts?${query}`, {
      headers: { apikey: conn.key },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.warn("counter read failed: http", res.status);
      return null;
    }
    const rows: unknown = await res.json();
    if (!Array.isArray(rows)) return null;
    const found = new Map<string, number>();
    for (const r of rows as { bucket?: unknown; count?: unknown }[]) {
      if (typeof r?.bucket === "string" && typeof r.count === "number") found.set(r.bucket, r.count);
    }
    return names.map((n) => found.get(n) ?? 0);
  } catch (e) {
    console.warn("counter read failed:", e instanceof Error ? e.name : "unknown");
    return null;
  }
}
