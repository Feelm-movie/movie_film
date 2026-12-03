// 감정·추천 호출 제한 테스트. 실제 DB 대신 가짜 fetch로 "무엇을 보냈고 어떻게 판단했는지"만 본다.
// 규칙: IP당 분당 20번 · 기기당 하루 30번 · IP당 하루 150번(상한) · 기기 키가 없으면 IP당 하루 30번
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/rateLimit.test.mjs (서버 켤 필요 없음)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const { isRateLimited, PER_MINUTE, PER_DEVICE_DAY, PER_IP_DAY } = await import('../rateLimit.ts');

let calls;
function serve(fn) {
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), body });
    return fn(body);
  };
}
const now = new Date('2026-12-03T05:00:30Z'); // 한국 시각 14:00
const DEV = '3f2b9c1e-1111-4222-8333-944455556666';

beforeEach(() => {
  calls = [];
  process.env.SUPABASE_URL = 'https://example.supabase.co/';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.IP_HASH_SALT = 'test-salt';
  delete process.env.VERCEL;
});

test('DB로 센다: 분·IP 하루·기기 하루 칸을 한 번에 올리고, IP·기기 키는 바꾼 값만 보낸다', async () => {
  serve(() => Response.json([1, 1, 1]));
  assert.equal(await isRateLimited('recommend', '1.2.3.4', DEV, now), false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/rpc\/increment_counters$/);
  const [m, d, dv] = calls[0].body.p_buckets;
  assert.match(m, /^rl:recommend:m:\d+:[0-9a-f]{16}$/);
  assert.match(d, /^rl:recommend:d:2026-12-03:[0-9a-f]{16}$/);
  assert.match(dv, /^rl:recommend:dv:2026-12-03:[0-9a-f]{16}$/);
  const sent = JSON.stringify(calls[0].body);
  assert.ok(!sent.includes('1.2.3.4') && !sent.includes(DEV), 'IP·기기 키 원문이 나가면 안 된다');
  const [mExp, dExp, dvExp] = calls[0].body.p_expires_at.map((t) => new Date(t).getTime() - now.getTime());
  assert.deepEqual([mExp, dExp, dvExp], [2 * 60_000, 24 * 60 * 60_000, 24 * 60 * 60_000]);
});

test('기기 키가 없거나 모양이 이상하면 기기 칸 없이 IP 칸 2개만 센다', async () => {
  serve(() => Response.json([1, 1]));
  for (const d of [undefined, null, '', 'short', 'has space in it!!', 'x'.repeat(65)]) {
    calls = [];
    await isRateLimited('recommend', '1.2.3.4', d, now);
    assert.equal(calls[0].body.p_buckets.length, 2, String(d));
  }
});

test('감정과 추천은 칸 이름이 달라 따로 센다', async () => {
  serve(() => Response.json([1, 1, 1]));
  await isRateLimited('emotion', '1.2.3.4', DEV, now);
  await isRateLimited('recommend', '1.2.3.4', DEV, now);
  assert.match(calls[0].body.p_buckets[0], /^rl:emotion:/);
  assert.match(calls[1].body.p_buckets[0], /^rl:recommend:/);
});

test('기기 키가 있으면: 기기 30번·IP 150번까지 통과, 넘으면 막힘. 분당 20번도 그대로', async () => {
  for (const [m, ipDay, devDay, want, why] of [
    [1, 1, PER_DEVICE_DAY, false, '기기 30번째'],
    [1, 1, PER_DEVICE_DAY + 1, true, '기기 31번째'],
    [1, 100, 5, false, '같은 와이파이에서 다른 사람들이 이미 많이 썼어도 내 기기는 5번째'],
    [1, PER_IP_DAY, 1, false, 'IP 150번째'],
    [1, PER_IP_DAY + 1, 1, true, 'IP 151번째(시크릿 창으로 새 기기 키를 만들어도)'],
    [PER_MINUTE + 1, 1, 1, true, '분당 21번째'],
  ]) {
    serve(() => Response.json([m, ipDay, devDay]));
    assert.equal(await isRateLimited('recommend', '1.2.3.4', DEV, now), want, why);
  }
});

test('기기 키가 없으면 IP 하나를 한 사람으로 보고 하루 30번', async () => {
  for (const [ipDay, want] of [[PER_DEVICE_DAY, false], [PER_DEVICE_DAY + 1, true]]) {
    serve(() => Response.json([1, ipDay]));
    assert.equal(await isRateLimited('recommend', '1.2.3.4', null, now), want, `IP ${ipDay}번째`);
  }
});

test('DB가 실패하거나 키가 없으면 같은 규칙을 메모리로 센다', async () => {
  serve(() => new Response('{}', { status: 500 }));
  // 같은 기기: 31번째에 막힘 (분당 20번에 먼저 걸리지 않게 1분씩 띄운다)
  const r = [];
  for (let i = 0; i < PER_DEVICE_DAY + 1; i++) r.push(await isRateLimited('recommend', '9.9.9.1', DEV, new Date(now.getTime() + i * 61_000)));
  assert.equal(r.indexOf(true), PER_DEVICE_DAY);

  delete process.env.SUPABASE_URL;
  calls = [];
  assert.equal(await isRateLimited('emotion', '9.9.9.2', DEV, now), false);
  assert.equal(calls.length, 0, '키가 없으면 DB를 부르지 않는다');
  // 메모리에서도 분당 20번
  const m = [];
  for (let i = 0; i < PER_MINUTE + 1; i++) m.push(await isRateLimited('emotion', '9.9.9.3', DEV, now));
  assert.equal(m.indexOf(true), PER_MINUTE);
});

test('DB가 늦으면(1.5초 넘음) 기다리지 않고 메모리로 센다', async () => {
  globalThis.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const t = Date.now();
  assert.equal(await isRateLimited('recommend', '9.9.9.4', 'other-device-0001', now), false); // 앞 테스트가 DEV를 이미 다 써서 다른 기기
  assert.ok(Date.now() - t < 2500, `${Date.now() - t}ms`);
});
