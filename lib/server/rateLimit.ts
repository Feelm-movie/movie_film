import "server-only";
import { DEVICE_PATTERN, type ApiError } from "@/types/api";
import { bump, db, hashIp, kstDate, readCounts } from "./counters";

// 감정 읽기·추천 호출 제한 (12/3 태오, 12/8 검토 뒤 고침).
// - 추천: 기기당 하루 10번. 화면이 보내는 기기 키(types/api.ts DEVICE_HEADER)로 센다.
//   같은 와이파이(같은 IP)를 쓰는 여러 사람이 한도를 나눠 쓰지 않게.
// - IP당 하루 150번(상한): 시크릿 창으로 기기 키를 계속 새로 만들어도 한 IP에서는 여기서 막힌다. 감정 읽기와 추천을 따로 센다.
// - 기기 키가 없거나 모양이 이상하면(우리 화면이 아닌 직접 호출) IP 하나를 한 사람으로 보고 추천 10번.
// - 감정 읽기에는 기기 한도를 따로 두지 않는다. 오늘 추천을 다 쓴 사람은 감정 읽기에서 바로 "오늘은 여기까지"로 막는다.
//   (따로 두면 추천이 남았는데도 "오늘 추천은 여기까지예요"가 뜬다. 문장만 쓰고 방향을 안 고르는 경우)
// - IP당 분당 20번. 분당에 걸리면 "minute", 하루에 걸리면 "day"(화면 문구가 다르다).
//
// 세는 때가 둘로 나뉜다.
// - 분당 칸은 요청이 올 때마다 올린다(막힌 요청도 센다. 연타를 막는 칸이라서).
// - 하루 칸은 먼저 읽기만 하고, 실제로 쓴 뒤에 use()로 올린다. 막힌 요청과 실패한 추천(시간 초과 등)은 하루 횟수를 쓰지 않는다.
//   (왜: 한도를 넘긴 기기가 계속 눌러 같은 와이파이의 150번을 다 써 버리거나, 실패했는데 "○번 남았어요"가 줄어드는 일을 막는다)
//   읽기와 올리기 사이에 동시에 온 요청은 한도를 조금 넘길 수 있다. 분당 20번이 그 폭을 막는다.
//
// 새 DB의 request_counts로 센다. Vercel이 서버 복사본을 여러 개 띄워도 모두 같은 숫자를 본다.
// 칸 이름에는 IP·기기 키 대신 바꾼 값(해시)만 쓰고, 분 칸은 2분·하루 칸은 하루 뒤 만료된다.
// DB 키가 없거나(로컬·자동 테스트) DB가 늦거나 실패하면 같은 규칙을 이 복사본 메모리로 센다.
// DB에서 본 숫자는 메모리에도 적어 두어서, DB가 잠깐 끊겨도 1부터 다시 세지 않고 마지막으로 본 숫자에서 이어 센다.
export const PER_MINUTE = 20;
export const PER_DEVICE_DAY = 10; // 추천
export const PER_IP_DAY = 150;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DB_TIMEOUT_MS = 1500; // AI 부르기 전에 기다리는 시간. 첫 연결은 0.8초를 넘기기도 한다(12/3 실측). 넘기면 메모리로 센다

export type Scope = "recommend" | "emotion";
export type RateLimit = {
  blocked: "minute" | "day" | null;
  /** 이번 요청을 쓰기 전, 오늘 남은 추천 횟수(0 이상) */
  remaining: number;
  /** 실제로 썼을 때 부른다(추천 성공·감정 읽기 시작). 하루 칸을 올리고, 쓴 뒤 남은 추천 횟수를 돌려준다 */
  use: () => Promise<number>;
};

/** 막힌 이유를 화면에 보낼 오류 코드로 */
export const limitError = (blocked: "minute" | "day"): ApiError => (blocked === "day" ? "daily_cap" : "rate_limited");

type Bucket = [name: string, expires: Date];

/** 분당 칸을 올리고 하루 칸을 읽어, 막을지와 오늘 남은 추천 횟수를 돌려준다. 하루 칸은 use()를 불러야 올라간다 */
export async function checkRateLimit(scope: Scope, ip: string, device?: string | null, now = new Date()): Promise<RateLimit> {
  const deviceKey = device && DEVICE_PATTERN.test(device) ? hashIp(device, "device") : null;
  const ipKey = hashIp(ip);
  const day = kstDate(now);
  const dayEnd = new Date(now.getTime() + DAY_MS);

  const minute: Bucket = [`rl:${scope}:m:${Math.floor(now.getTime() / MINUTE_MS)}:${ipKey}`, new Date(now.getTime() + 2 * MINUTE_MS)];
  const recommendIp: Bucket = [`rl:recommend:d:${day}:${ipKey}`, dayEnd];
  const recommendDevice: Bucket | null = deviceKey ? [`rl:recommend:dv:${day}:${deviceKey}`, dayEnd] : null;
  const emotionIp: Bucket = [`rl:emotion:d:${day}:${ipKey}`, dayEnd];

  // 오늘 추천이 얼마나 남았는지는 감정 읽기에서도 본다(다 쓴 사람은 감정 읽기에서 막는다)
  const recommendDay = recommendDevice ? [recommendIp, recommendDevice] : [recommendIp];
  const reading = scope === "emotion" ? [...recommendDay, emotionIp] : recommendDay;
  const [[perMinute], used] = await Promise.all([add([minute], now), peek(reading, now)]);

  const left = (ipUsed: number, deviceUsed: number | undefined) =>
    // 기기 키 없는 직접 호출은 IP 하나를 한 사람으로 본다
    deviceUsed === undefined ? PER_DEVICE_DAY - ipUsed : Math.min(PER_DEVICE_DAY - deviceUsed, PER_IP_DAY - ipUsed);
  const recommendLeft = left(used[0], recommendDevice ? used[1] : undefined);
  const emotionIpUsed = scope === "emotion" ? used[used.length - 1] : 0;

  const remaining = Math.max(0, recommendLeft);
  const blocked = recommendLeft <= 0 || emotionIpUsed >= PER_IP_DAY ? "day" : perMinute > PER_MINUTE ? "minute" : null;

  const use = async () => {
    if (scope === "emotion") {
      await add([emotionIp], now);
      return remaining;
    }
    const after = await add(recommendDay, now);
    return Math.max(0, left(after[0], recommendDevice ? after[1] : undefined));
  };
  return { blocked, remaining, use };
}

// ── DB로 세고, 못 쓰면 이 복사본의 메모리로 ─────────────────────
// DB 값과 메모리 값 중 큰 쪽을 쓴다: DB가 끊긴 동안 메모리로만 센 횟수를 DB가 돌아왔을 때 잃지 않게.

/** 칸을 1씩 올리고 올린 뒤의 값 */
async function add(buckets: Bucket[], now: Date): Promise<number[]> {
  const conn = db();
  const counts = conn ? await bump(conn, buckets, DB_TIMEOUT_MS) : null;
  if (conn && !counts && process.env.VERCEL) console.warn("rate limit: DB count failed, using memory");
  return buckets.map((b, i) => memorySet(b, Math.max(counts?.[i] ?? 0, memoryGet(b[0], now) + 1)));
}

/** 칸의 지금 값(올리지 않는다). 없는 칸은 0 */
async function peek(buckets: Bucket[], now: Date): Promise<number[]> {
  const conn = db();
  const counts = conn ? await readCounts(conn, buckets.map((b) => b[0]), now, DB_TIMEOUT_MS) : null;
  if (conn && !counts && process.env.VERCEL) console.warn("rate limit: DB read failed, using memory");
  return buckets.map((b, i) => {
    const count = Math.max(counts?.[i] ?? 0, memoryGet(b[0], now));
    return count > 0 ? memorySet(b, count) : 0;
  });
}

const MEMORY_MAX = 5000; // 이보다 많아지면 만료된 칸부터, 그래도 많으면 오래된 칸부터 지운다(DB 장애 중 기기 키를 바꿔 보내도 한없이 커지지 않게)
const memory = new Map<string, { count: number; expires: number }>();

function memoryGet(name: string, now: Date): number {
  const cur = memory.get(name);
  return cur && cur.expires > now.getTime() ? cur.count : 0;
}

function memorySet([name, expires]: Bucket, count: number): number {
  memory.delete(name); // 다시 넣어 가장 최근 칸으로 만든다(Map은 넣은 순서를 기억한다)
  memory.set(name, { count, expires: expires.getTime() });
  if (memory.size > MEMORY_MAX) {
    const now = Date.now();
    for (const [k, v] of memory) if (v.expires <= now) memory.delete(k);
    for (const k of memory.keys()) {
      if (memory.size <= MEMORY_MAX) break;
      memory.delete(k);
    }
  }
  return count;
}
