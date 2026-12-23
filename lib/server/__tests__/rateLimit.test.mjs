// 감정·추천 호출 제한 테스트. 실제 DB 대신 가짜 DB(fetch를 바꿔치기)로 "무엇을 세고 어떻게 판단했는지"를 본다.
// 규칙: IP당 분당 20번 · 추천 기기당 하루 10번 · IP당 하루 150번(상한) · 기기 키가 없으면 IP 하나를 기기 하나로
//       하루 칸은 실제로 썼을 때(use)만 오른다: 막힌 요청·실패한 추천은 하루 횟수를 쓰지 않는다
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/rateLimit.test.mjs (서버 켤 필요 없음)
// 이 서버 복사본의 메모리가 테스트끼리 이어지므로, 테스트마다 다른 IP·기기 키를 쓴다.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const { checkRateLimit, limitError, PER_MINUTE, PER_DEVICE_DAY, PER_IP_DAY } = await import('../rateLimit.ts');

// 가짜 DB: request_counts 표 하나. 읽기(GET)와 올리기(RPC)를 흉내 낸다
let table, calls, down;
function fakeDb() {
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: u, body });
    if (down) return new Response('{}', { status: 500 });
    if (u.includes('/rpc/increment_counters')) {
      return Response.json(body.p_buckets.map((b) => { table.set(b, (table.get(b) ?? 0) + 1); return table.get(b); }));
    }
    const names = [...decodeURIComponent(u).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    return Response.json(names.filter((n) => table.has(n)).map((n) => ({ bucket: n, count: table.get(n) })));
  };
}
const now = new Date('2026-12-03T05:00:30Z'); // 한국 시각 14:00
const later = (i) => new Date(now.getTime() + i * 61_000); // 분당 20번에 먼저 걸리지 않게 1분씩 띄운 시각
const find = (part) => [...table.entries()].filter(([k]) => k.includes(part));
const dayCount = (part) => find(part).reduce((s, [, v]) => s + v, 0);

beforeEach(() => {
  Math.random = () => 0.5; // 쉰 번에 한 번 도는 기한 지난 칸 지우기(counters.ts bump)가 끼어들면 보낸 요청의 순서가 바뀐다
  table = new Map();
  calls = [];
  down = false;
  process.env.SUPABASE_URL = 'https://example.supabase.co/';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.IP_HASH_SALT = 'test-salt';
  delete process.env.VERCEL;
  fakeDb();
});

test('확인만 하면 분당 칸만 오르고, use()를 불러야 하루 칸이 오른다. IP·기기 키는 바꾼 값만 보낸다', async () => {
  const dev = 'aaaa1111-1111-4222-8333-944455556666';
  const limit = await checkRateLimit('recommend', '1.1.1.1', dev, now);
  assert.deepEqual([limit.blocked, limit.remaining], [null, PER_DEVICE_DAY]);
  assert.equal(find(':m:').length, 1);
  assert.equal(dayCount(':d:') + dayCount(':dv:'), 0, '쓰기 전에는 하루 칸이 오르지 않는다');

  assert.equal(await limit.use(), PER_DEVICE_DAY - 1);
  const names = [...table.keys()].sort();
  assert.match(names[0], /^rl:recommend:d:2026-12-03:[0-9a-f]{16}$/);
  assert.match(names[1], /^rl:recommend:dv:2026-12-03:[0-9a-f]{16}$/);
  assert.match(names[2], /^rl:recommend:m:\d+:[0-9a-f]{16}$/);
  const sent = JSON.stringify(calls);
  assert.ok(!sent.includes('1.1.1.1') && !sent.includes(dev), 'IP·기기 키 원문이 나가면 안 된다');
  const bumpDay = calls.find((c) => c.body?.p_buckets.length === 2);
  assert.deepEqual(bumpDay.body.p_expires_at.map((t) => new Date(t).getTime() - now.getTime()), [24 * 60 * 60_000, 24 * 60 * 60_000]);
});

test('추천: 10번 쓰면 11번째는 하루 한도. 막힌 요청은 하루 칸을 올리지 않는다', async () => {
  const dev = 'bbbb1111-1111-4222-8333-944455556666';
  const left = [];
  for (let i = 0; i < PER_DEVICE_DAY; i++) {
    const limit = await checkRateLimit('recommend', '1.1.1.2', dev, later(i));
    assert.equal(limit.blocked, null, `${i + 1}번째`);
    left.push(await limit.use());
  }
  assert.deepEqual(left, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  for (let i = 0; i < 5; i++) {
    const limit = await checkRateLimit('recommend', '1.1.1.2', dev, later(20 + i));
    assert.deepEqual([limit.blocked, limit.remaining], ['day', 0]);
  }
  assert.equal(dayCount(':d:'), PER_DEVICE_DAY, '막힌 5번이 같은 와이파이의 IP 칸을 올리면 안 된다');
  assert.equal(dayCount(':dv:'), PER_DEVICE_DAY);
});

test('실패한 추천(use를 부르지 않음)은 횟수를 쓰지 않는다', async () => {
  const dev = 'cccc1111-1111-4222-8333-944455556666';
  for (let i = 0; i < 3; i++) await checkRateLimit('recommend', '1.1.1.3', dev, later(i)); // 시간 초과 등으로 끝난 요청
  const limit = await checkRateLimit('recommend', '1.1.1.3', dev, later(4));
  assert.equal(limit.remaining, PER_DEVICE_DAY);
  assert.equal(await limit.use(), PER_DEVICE_DAY - 1);
});

test('같은 와이파이: 다른 기기는 따로 10번, IP 150번이 차면 새 기기도 막힌다', async () => {
  const ip = '1.1.1.4';
  const a = await checkRateLimit('recommend', ip, 'dddd1111-aaaa-4222-8333-944455556666', now);
  await a.use();
  const b = await checkRateLimit('recommend', ip, 'dddd1111-bbbb-4222-8333-944455556666', later(1));
  assert.equal(b.remaining, PER_DEVICE_DAY, '옆 사람이 쓴 횟수가 내 기기 한도를 깎지 않는다');

  const [ipBucket] = find(':d:')[0];
  table.set(ipBucket, PER_IP_DAY - 1);
  const c = await checkRateLimit('recommend', ip, 'dddd1111-cccc-4222-8333-944455556666', later(2));
  assert.deepEqual([c.blocked, c.remaining], [null, 1], 'IP 상한이 먼저 가까우면 그쪽이 남은 횟수');
  assert.equal(await c.use(), 0);
  const d = await checkRateLimit('recommend', ip, 'dddd1111-eeee-4222-8333-944455556666', later(3));
  assert.equal(d.blocked, 'day', '기기 키를 새로 만들어도 IP 151번째는 막힌다');
});

test('기기 키가 없거나 모양이 이상하면 IP 하나를 한 사람으로 보고 하루 10번', async () => {
  for (const [i, d] of [undefined, null, '', 'short', 'has space in it!!', 'x'.repeat(65)].entries()) {
    const limit = await checkRateLimit('recommend', '1.1.1.5', d, later(i));
    assert.equal(limit.remaining, PER_DEVICE_DAY - i, String(d));
    await limit.use();
  }
  assert.equal(find(':dv:').length, 0, '기기 칸을 만들지 않는다');
  for (let i = 6; i < PER_DEVICE_DAY; i++) await (await checkRateLimit('recommend', '1.1.1.5', null, later(i))).use();
  assert.equal((await checkRateLimit('recommend', '1.1.1.5', null, later(30))).blocked, 'day');
});

test('분당 20번: 21번째는 분당 한도. 하루 한도와 함께 넘으면 하루가 먼저(기다려도 안 풀리니까)', async () => {
  const dev = 'eeee1111-1111-4222-8333-944455556666';
  const r = [];
  for (let i = 0; i < PER_MINUTE + 1; i++) r.push((await checkRateLimit('recommend', '1.1.1.6', dev, now)).blocked);
  assert.deepEqual([r.indexOf('minute'), r[PER_MINUTE]], [PER_MINUTE, 'minute']);
  assert.equal(dayCount(':d:'), 0, '분당에 걸린 요청이 하루 횟수를 깎지 않는다');

  for (let i = 0; i < PER_DEVICE_DAY; i++) await (await checkRateLimit('recommend', '1.1.1.7', dev, later(i + 1))).use();
  for (let i = 0; i < PER_MINUTE; i++) await checkRateLimit('recommend', '1.1.1.7', dev, later(40));
  assert.equal((await checkRateLimit('recommend', '1.1.1.7', dev, later(40))).blocked, 'day');
  assert.deepEqual([limitError('day'), limitError('minute')], ['daily_cap', 'rate_limited']);
});

test('감정 읽기: 추천이 남아 있으면 몇 번이든 통과(분당·IP 상한 안에서), 추천을 다 쓰면 감정 읽기에서 막는다', async () => {
  const dev = 'ffff1111-1111-4222-8333-944455556666';
  for (let i = 0; i < 25; i++) {
    const limit = await checkRateLimit('emotion', '1.1.1.8', dev, later(i));
    assert.equal(limit.blocked, null, `문장만 쓰고 나가기 ${i + 1}번째`);
    assert.equal(await limit.use(), PER_DEVICE_DAY, '감정 읽기는 추천 횟수를 쓰지 않는다');
  }
  assert.equal(dayCount('rl:emotion:d:'), 25);
  assert.equal(find('rl:emotion:dv:').length, 0, '감정 읽기 기기 칸은 없다');

  for (let i = 0; i < PER_DEVICE_DAY; i++) await (await checkRateLimit('recommend', '1.1.1.8', dev, later(30 + i))).use();
  assert.equal((await checkRateLimit('emotion', '1.1.1.8', dev, later(50))).blocked, 'day');

  const [ipBucket] = find('rl:emotion:d:')[0];
  table.set(ipBucket, PER_IP_DAY);
  assert.equal((await checkRateLimit('emotion', '1.1.1.8', 'ffff1111-2222-4222-8333-944455556666', later(51))).blocked, 'day', '감정 읽기 IP 150번');
});

test('DB가 실패하면 같은 규칙을 메모리로 세고, 마지막으로 본 숫자에서 이어 센다', async () => {
  const dev = 'abab1111-1111-4222-8333-944455556666';
  for (let i = 0; i < 8; i++) await (await checkRateLimit('recommend', '1.1.1.9', dev, later(i))).use();
  down = true; // DB가 끊김
  const limit = await checkRateLimit('recommend', '1.1.1.9', dev, later(9));
  assert.equal(limit.remaining, 2, '1부터 다시 세지 않는다');
  assert.equal(await limit.use(), 1);
  assert.equal(await (await checkRateLimit('recommend', '1.1.1.9', dev, later(10))).use(), 0);
  assert.equal((await checkRateLimit('recommend', '1.1.1.9', dev, later(11))).blocked, 'day');
  down = false; // DB가 돌아와도(끊긴 동안의 2번은 DB에 없다) 메모리로 센 횟수를 잃지 않는다
  assert.equal((await checkRateLimit('recommend', '1.1.1.9', dev, later(12))).blocked, 'day');
});

test('DB 키가 없으면 DB를 부르지 않고 메모리로 센다', async () => {
  delete process.env.SUPABASE_URL;
  const dev = 'cdcd1111-1111-4222-8333-944455556666';
  const left = [];
  for (let i = 0; i < PER_DEVICE_DAY; i++) left.push(await (await checkRateLimit('recommend', '1.1.1.10', dev, later(i))).use());
  assert.deepEqual(left, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  assert.equal((await checkRateLimit('recommend', '1.1.1.10', dev, later(20))).blocked, 'day');
  assert.equal(calls.length, 0);
});

test('DB가 늦으면(1.5초 넘음) 기다리지 않고 메모리로 센다', async () => {
  globalThis.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const t = Date.now();
  const limit = await checkRateLimit('recommend', '1.1.1.11', 'efef1111-1111-4222-8333-944455556666', now);
  assert.equal(limit.blocked, null);
  assert.ok(Date.now() - t < 2500, `${Date.now() - t}ms`);
});
