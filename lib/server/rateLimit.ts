import "server-only";
import { DEVICE_PATTERN } from "@/types/api";
import { bump, db, hashIp, kstDate } from "./counters";

// 감정 읽기·추천 호출 제한 (12/3 태오). 감정 읽기와 추천은 이름(scope)을 나눠 따로 센다.
// - 기기당 하루 30번: 화면이 보내는 기기 키(types/api.ts DEVICE_HEADER)로 센다. 같은 와이파이(같은 IP)를 쓰는 여러 사람이 한도를 나눠 쓰지 않게.
// - IP당 하루 150번(상한): 시크릿 창으로 기기 키를 계속 새로 만들어도 한 IP에서는 여기서 막힌다. 한 와이파이에 5명쯤 함께 쓴다고 본 숫자.
// - 기기 키가 없거나 모양이 이상하면(우리 화면이 아닌 직접 호출) IP당 하루 30번으로 센다.
// - IP당 분당 20번은 그대로.
// 새 DB의 request_counts로 센다. Vercel이 서버 복사본을 여러 개 띄워도 모두 같은 숫자를 본다.
// 칸 이름에는 IP·기기 키 대신 바꾼 값(해시)만 쓰고, 분 칸은 2분·하루 칸은 하루 뒤 만료된다.
//
// DB 키가 없거나(로컬·자동 테스트) DB가 늦거나 실패하면 같은 규칙을 이 복사본 메모리로 센다.
// (왜: 세기 실패 때문에 추천이 막히면 안 되고, 그렇다고 제한이 아예 꺼지면 안 된다)
// 서비스 전체 하루 상한(daily_cap)은 아직 없다.
export const PER_MINUTE = 20;
export const PER_DEVICE_DAY = 30;
export const PER_IP_DAY = 150;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DB_TIMEOUT_MS = 1500; // AI 부르기 전에 기다리는 시간. 첫 연결은 0.8초를 넘기기도 해서(12/3 실측) 한줄평 읽기와 같게 둔다. 넘기면 메모리로 센다

export type Scope = "recommend" | "emotion";

/** 이번 요청을 세고, 넘었으면 true */
export async function isRateLimited(scope: Scope, ip: string, device?: string | null, now = new Date()): Promise<boolean> {
  const dev = device && DEVICE_PATTERN.test(device) ? device : null;
  const ipKey = hashIp(ip);
  const buckets: [string, Date][] = [
    [`rl:${scope}:m:${Math.floor(now.getTime() / MINUTE_MS)}:${ipKey}`, new Date(now.getTime() + 2 * MINUTE_MS)],
    [`rl:${scope}:d:${kstDate(now)}:${ipKey}`, new Date(now.getTime() + DAY_MS)],
  ];
  if (dev) buckets.push([`rl:${scope}:dv:${kstDate(now)}:${hashIp(dev, "device")}`, new Date(now.getTime() + DAY_MS)]);

  const conn = db();
  let counts: number[] | null = null;
  if (conn) {
    counts = await bump(conn, buckets, DB_TIMEOUT_MS);
    if (!counts && process.env.VERCEL) console.warn("rate limit: DB count failed, using memory");
  }
  counts ??= memoryBump(buckets, now.getTime());

  const [perMinute, perIpDay, perDeviceDay] = counts;
  if (perMinute > PER_MINUTE) return true;
  if (!dev) return perIpDay > PER_DEVICE_DAY; // 기기 키 없는 직접 호출은 IP 하나를 한 사람으로 본다
  return perIpDay > PER_IP_DAY || perDeviceDay > PER_DEVICE_DAY;
}

// ── DB를 못 쓸 때: 이 복사본의 메모리 (increment_counters와 같은 동작) ─────────

const memory = new Map<string, { count: number; expires: number }>();

function memoryBump(buckets: [string, Date][], now: number): number[] {
  if (memory.size > 10_000) for (const [k, v] of memory) if (v.expires <= now) memory.delete(k); // 오래 켜진 복사본의 메모리가 쌓이지 않게
  return buckets.map(([name, expires]) => {
    const cur = memory.get(name);
    const next = cur && cur.expires > now ? { count: cur.count + 1, expires: cur.expires } : { count: 1, expires: expires.getTime() };
    memory.set(name, next);
    return next.count;
  });
}
