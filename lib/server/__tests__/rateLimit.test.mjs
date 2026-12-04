// 감정·추천 호출 제한 테스트. 실제 DB 대신 가짜 fetch로 "무엇을 보냈고 어떻게 판단했는지"만 본다.
// 규칙: IP당 분당 20번 · 기기당 하루 추천 10번·감정 읽기 20번 · IP당 하루 150번(상한) · 기기 키가 없으면 IP 하나를 기기 하나로
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/rateLimit.test.mjs (서버 켤 필요 없음)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const { checkRateLimit, PER_MINUTE, PER_DEVICE_DAY: DAY, PER_IP_DAY } = await import('../rateLimit.ts');
const PER_DEVICE_DAY = DAY.recommend;
const blocked = async (...a) => (await checkRateLimit(...a)).blocked !== null;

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
  assert.equal(await blocked('recommend', '1.2.3.4', DEV, now), false);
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
    await blocked('recommend', '1.2.3.4', d, now);
    assert.equal(calls[0].body.p_buckets.length, 2, String(d));
  }
});

test('감정과 추천은 칸 이름이 달라 따로 센다', async () => {
  serve(() => Response.json([1, 1, 1]));
  await blocked('emotion', '1.2.3.4', DEV, now);
  await blocked('recommend', '1.2.3.4', DEV, now);
  assert.match(calls[0].body.p_buckets[0], /^rl:emotion:/);
  assert.match(calls[1].body.p_buckets[0], /^rl:recommend:/);
});

test('기기 키가 있으면: 기기 10번·IP 150번까지 통과, 넘으면 막힘. 분당 20번도 그대로', async () => {
  for (const [m, ipDay, devDay, want, why] of [
    [1, 1, PER_DEVICE_DAY, false, '기기 10번째'],
    [1, 1, PER_DEVICE_DAY + 1, true, '기기 11번째'],
    [1, 100, 3, false, '같은 와이파이에서 다른 사람들이 이미 많이 썼어도 내 기기는 3번째'],
    [1, PER_IP_DAY, 1, false, 'IP 150번째'],
    [1, PER_IP_DAY + 1, 1, true, 'IP 151번째(시크릿 창으로 새 기기 키를 만들어도)'],
    [PER_MINUTE + 1, 1, 1, true, '분당 21번째'],
  ]) {
    serve(() => Response.json([m, ipDay, devDay]));
    assert.equal(await blocked('recommend', '1.2.3.4', DEV, now), want, why);
  }
});

test('기기 키가 없으면 IP 하나를 한 사람으로 보고 하루 10번', async () => {
  for (const [ipDay, want] of [[PER_DEVICE_DAY, false], [PER_DEVICE_DAY + 1, true]]) {
    serve(() => Response.json([1, ipDay]));
    assert.equal(await blocked('recommend', '1.2.3.4', null, now), want, `IP ${ipDay}번째`);
  }
});

test('DB가 실패하거나 키가 없으면 같은 규칙을 메모리로 센다', async () => {
  serve(() => new Response('{}', { status: 500 }));
  // 같은 기기: 11번째에 막힘 (분당 20번에 먼저 걸리지 않게 1분씩 띄운다)
  const r = [];
  for (let i = 0; i < PER_DEVICE_DAY + 1; i++) r.push(await blocked('recommend', '9.9.9.1', DEV, new Date(now.getTime() + i * 61_000)));
  assert.equal(r.indexOf(true), PER_DEVICE_DAY);

  delete process.env.SUPABASE_URL;
  calls = [];
  assert.equal(await blocked('emotion', '9.9.9.2', DEV, now), false);
  assert.equal(calls.length, 0, '키가 없으면 DB를 부르지 않는다');
  // 메모리에서도 분당 20번
  const m = [];
  for (let i = 0; i < PER_MINUTE + 1; i++) m.push(await blocked('emotion', '9.9.9.3', 'minute-device-0001', now)); // DEV는 위에서 감정 읽기를 이미 1번 써서 하루 20번에 먼저 걸린다
  assert.equal(m.indexOf(true), PER_MINUTE);
});

test('DB가 늦으면(1.5초 넘음) 기다리지 않고 메모리로 센다', async () => {
  globalThis.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const t = Date.now();
  assert.equal(await blocked('recommend', '9.9.9.4', 'other-device-0001', now), false); // 앞 테스트가 DEV를 이미 다 써서 다른 기기
  assert.ok(Date.now() - t < 2500, `${Date.now() - t}ms`);
});

test('남은 횟수와 막힌 이유: 기기·IP 중 적은 쪽, 분당과 하루를 나눈다', async () => {
  for (const [counts, dev, want, why] of [
    [[1, 1, 7], DEV, { blocked: null, remaining: 3 }, '기기 7번째 → 3번 남음'],
    [[1, 148, 2], DEV, { blocked: null, remaining: 2 }, 'IP 상한이 먼저 가까우면 그쪽'],
    [[1, 1, 10], DEV, { blocked: null, remaining: 0 }, '마지막 10번째는 통과, 남은 0'],
    [[1, 1, 11], DEV, { blocked: 'day', remaining: 0 }, '11번째는 하루 한도'],
    [[21, 1, 2], DEV, { blocked: 'minute', remaining: 8 }, '분당 21번째'],
    [[21, 1, 11], DEV, { blocked: 'day', remaining: 0 }, '둘 다 넘으면 하루가 먼저(기다려도 안 풀리니까)'],
    [[1, 4], null, { blocked: null, remaining: 6 }, '기기 키 없음: IP 4번째'],
  ]) {
    serve(() => Response.json(counts));
    assert.deepEqual(await checkRateLimit('recommend', '1.2.3.4', dev, now), want, why);
  }
});

test('감정 읽기는 기기당 하루 20번', async () => {
  for (const [n, want] of [[20, null], [21, 'day']]) {
    serve(() => Response.json([1, 1, n]));
    assert.equal((await checkRateLimit('emotion', '1.2.3.4', DEV, now)).blocked, want);
  }
});
