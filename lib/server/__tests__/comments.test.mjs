// 한줄평 거르기·읽기·남기기·신고 테스트 (docs/designs/comments-v1.md). 실제 DB 대신 가짜 fetch로 "무엇을 보냈는지"만 본다.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/comments.test.mjs (서버 켤 필요 없음)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const { judgeComment } = await import('../commentFilter.ts');
const { getComments, addComment, reportComment, hashIp } = await import('../comments.ts');

let calls;
// 주소마다 가짜 응답을 정한다. routes: [[주소에 든 글자, (url, body) => Response], ...]
function serve(routes) {
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: u, init, body });
    for (const [part, fn] of routes) if (u.includes(part)) return fn(u, body);
    throw new Error('예상 못 한 주소 ' + u);
  };
}
const counts = (...n) => () => Response.json(n);

beforeEach(() => {
  calls = [];
  Math.random = () => 0.5; // 쉰 번에 한 번 도는 기한 지난 칸 지우기(counters.ts bump)가 끼어들면 보낸 요청의 순서가 바뀐다
  process.env.SUPABASE_URL = 'https://example.supabase.co/';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.IP_HASH_SALT = 'test-salt';
  delete process.env.VERCEL;
});

// ── 거르기 ──
test('거르기: 길이·링크·연락처는 거절, 욕설·스포일러는 숨겨 두기, 나머지는 보임', () => {
  assert.deepEqual(judgeComment('  좋 아  '), { kind: 'shown', body: '좋 아' });
  assert.equal(judgeComment('a').kind, 'reject');
  assert.equal(judgeComment(' 가 ').error, 'too_short');
  assert.equal(judgeComment('가'.repeat(41)).error, 'too_long');
  assert.equal(judgeComment('가'.repeat(40)).kind, 'shown');
  for (const s of ['여기서 보세요 https://x.io', 'bit.ly 링크', '연락주세요 010-1234-5678', 'me@test.com 으로', '카톡 주세요']) {
    assert.equal(judgeComment(s).error, 'not_allowed', s);
  }
  for (const s of ['시발 진짜 별로', '씨 발 재미없음', '결말이 너무 허무해요', '범인은 처음부터 보였어요', '스포 주의 주인공이']) {
    assert.equal(judgeComment(s).kind, 'held', s);
  }
  for (const s of ['마지막 장면에서 한참 울었어요', '음악이 오래 남아요', '중반이 조금 늘어져요']) {
    assert.equal(judgeComment(s).kind, 'shown', s);
  }
  assert.equal(judgeComment('줄바꿈\n\n있는   글').body, '줄바꿈 있는 글');
});

// ── 읽기 ──
test('읽기: 추천작·후보를 DB 요약 함수로 한 번에 묻고, 3줄과 표정별 개수를 받는다. 없는 영화는 빈 배열·0개', async () => {
  serve([['comment_summary', () => Response.json([
    { tmdb_id: 10, bad: 1, okay: 3, good: 8, picks: [
      { id: 5, body: '다섯이에요', mood: 'good' },
      { id: 4, body: '넷이에요', mood: 'okay' },
      { id: 3, body: '셋이에요', mood: 'bad' },
      { id: 2, body: '넷째 줄은 빠져요', mood: 'good' },
    ] },
    { tmdb_id: 20, bad: 0, okay: 0, good: 2, picks: [
      { id: 1, body: '가'.repeat(41), mood: 'good' },
      { id: 0, body: '이상한 표정', mood: 'wow' },
    ] },
    { tmdb_id: 99, bad: 5, okay: 0, good: 0, picks: [] },
  ])]]);
  const map = await getComments([10, 20, 30, 10]);
  assert.deepEqual(map.get(10).comments.map((c) => c.id), [5, 4, 3]);
  assert.deepEqual(map.get(10).counts, { bad: 1, okay: 3, good: 8 });
  assert.deepEqual(map.get(20).comments, [], '규칙에 어긋난 줄은 뺀다');
  assert.deepEqual(map.get(20).counts, { bad: 0, okay: 0, good: 2 });
  assert.deepEqual(map.get(30), { comments: [], counts: { bad: 0, okay: 0, good: 0 } });
  assert.equal(map.has(99), false, '묻지 않은 영화는 넣지 않는다');
  assert.equal(new URL(calls[0].url).pathname, '/rest/v1/rpc/comment_summary');
  assert.deepEqual(calls[0].body, { p_ids: [10, 20, 30] });
  assert.equal(calls[0].init.headers.apikey, 'test-service-key');
  assert.ok(!('authorization' in calls[0].init.headers), '새 비밀 키는 Authorization에 넣으면 거절된다');
});

test('읽기: 키 없음·오류·늦음이면 오류를 던지지 않고 undefined(칸 숨김)', async () => {
  delete process.env.SUPABASE_URL;
  serve([]);
  assert.equal(await getComments([1]), undefined);
  assert.equal(calls.length, 0);
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  serve([['comment_summary', () => new Response('{}', { status: 500 })]]);
  assert.equal(await getComments([1]), undefined);
  serve([['comment_summary', () => { throw new TypeError('fetch failed'); }]]);
  assert.equal(await getComments([1]), undefined);
  globalThis.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const hold = setTimeout(() => {}, 2000);
  const started = Date.now();
  assert.equal(await getComments([1], 50), undefined);
  clearTimeout(hold);
  assert.ok(Date.now() - started < 1000);
});

// ── 남기기 ──
const ok = { movie_id: 496243, mood: 'good', body: '끝나고 여운이 오래 남아요' };

test('남기기: 횟수를 센 뒤 보이는 글로 저장하고, IP는 어디에도 그대로 보내지 않는다', async () => {
  serve([['increment_counters', counts(1, 1, 1)], ['movie_comments', () => new Response(null, { status: 201 })]]);
  const r = await addComment(ok, '203.0.113.7', new Date('2026-12-03T05:00:00Z'));
  assert.deepEqual(r, { status: 201, body: { ok: true, status: 'shown' } });
  const [count, insert] = calls;
  assert.equal(count.body.p_buckets.length, 3);
  assert.ok(count.body.p_buckets[0].startsWith('c:d:2026-12-03:'));
  assert.ok(count.body.p_buckets[1].startsWith('c:m:496243:'));
  assert.deepEqual(insert.body, { tmdb_id: 496243, body: ok.body, mood: 'good', status: 'shown', held_reason: null });
  assert.ok(!calls.some((c) => c.init.body.includes('203.0.113')), 'IP 원문이 나가면 안 된다');
});

test('남기기: 욕설·스포일러는 숨겨 두고, 같은 글 반복도 숨겨 둔다', async () => {
  serve([['increment_counters', counts(1, 1, 1)], ['movie_comments', () => new Response(null, { status: 201 })]]);
  const held = await addComment({ ...ok, body: '결말이 너무 허무해요' }, '1.1.1.1');
  assert.deepEqual(held.body, { ok: true, status: 'held' });
  assert.equal(calls[1].body.held_reason, 'filter');
  calls = [];
  serve([['increment_counters', counts(2, 1, 2)], ['movie_comments', () => new Response(null, { status: 201 })]]);
  const repeat = await addComment(ok, '1.1.1.1');
  assert.deepEqual(repeat.body, { ok: true, status: 'held' });
  assert.equal(calls[1].body.held_reason, 'repeat');
});

test('남기기: 기한 지난 칸을 지우는 차례가 걸려도, 지우기가 실패해도 글은 그대로 저장한다', async () => {
  for (const sweep of [() => Response.json(3), () => new Response('{}', { status: 500 })]) {
    calls = [];
    Math.random = () => 0;
    serve([['delete_expired_counters', sweep], ['increment_counters', counts(1, 1, 1)], ['movie_comments', () => new Response(null, { status: 201 })]]);
    assert.deepEqual((await addComment(ok, '1.1.1.1')).body, { ok: true, status: 'shown' });
    assert.ok(calls.some((c) => c.url.includes('delete_expired_counters')), '지우기를 불러야 함');
    assert.equal(calls.filter((c) => c.url.includes('/movie_comments')).length, 1);
  }
});

test('남기기: 하루 5개·같은 영화 1개를 넘으면 저장하지 않는다', async () => {
  serve([['increment_counters', counts(6, 1, 1)]]);
  assert.deepEqual((await addComment(ok, '1.1.1.1')).body, { ok: false, error: 'rate_limited' });
  serve([['increment_counters', counts(2, 2, 1)]]);
  assert.deepEqual((await addComment(ok, '1.1.1.1')).body, { ok: false, error: 'rate_limited' });
  assert.ok(!calls.some((c) => c.url.includes('/movie_comments')), '저장 요청이 없어야 함');
});

test('남기기: 잘못된 입력·거절할 글은 DB에 묻지도 않는다', async () => {
  serve([]);
  for (const bad of [null, {}, { ...ok, movie_id: '1' }, { ...ok, movie_id: 1.5 }, { ...ok, mood: 'not_yet' }, { ...ok, body: 3 }]) {
    assert.equal((await addComment(bad, '1.1.1.1')).body.error, 'invalid_input');
  }
  assert.equal((await addComment({ ...ok, body: 'x' }, '1.1.1.1')).body.error, 'too_short');
  assert.equal((await addComment({ ...ok, body: '010-1234-5678 연락' }, '1.1.1.1')).body.error, 'not_allowed');
  assert.equal(calls.length, 0);
});

test('남기기: DB 키 없음·DB 오류면 unavailable', async () => {
  delete process.env.SUPABASE_URL;
  serve([]);
  assert.equal((await addComment(ok, '1.1.1.1')).body.error, 'unavailable');
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  serve([['increment_counters', () => new Response('{}', { status: 500 })]]);
  assert.equal((await addComment(ok, '1.1.1.1')).body.error, 'unavailable');
  serve([['increment_counters', counts(1, 1, 1)], ['movie_comments', () => new Response('{}', { status: 400 })]]);
  assert.equal((await addComment(ok, '1.1.1.1')).body.error, 'unavailable');
});

// ── 신고 ──
test('신고: 한 사람이 같은 글을 여러 번 눌러도 한 번만 센다', async () => {
  serve([['increment_counters', counts(1, 1)], ['report_comment', () => Response.json('shown')]]);
  assert.deepEqual((await reportComment({ comment_id: 7, reason: 'spoiler' }, '1.1.1.1')).body, { ok: true });
  assert.deepEqual(calls[1].body, { p_id: 7, p_reason: 'spoiler' });
  calls = [];
  serve([['increment_counters', counts(2, 2)]]);
  assert.deepEqual((await reportComment({ comment_id: 7, reason: 'ad' }, '1.1.1.1')).body, { ok: true });
  assert.ok(!calls.some((c) => c.url.includes('report_comment')));
  serve([['increment_counters', counts(21, 1)]]);
  assert.equal((await reportComment({ comment_id: 8, reason: 'abuse' }, '1.1.1.1')).body.error, 'rate_limited');
  assert.equal((await reportComment({ comment_id: 'x', reason: 'abuse' }, '1.1.1.1')).body.error, 'invalid_input');
});

test('신고: 사유가 없거나 정해진 4개가 아니면 거절한다(의견이 달라요 같은 사유는 없다)', async () => {
  serve([['increment_counters', counts(1, 1)]]);
  calls = [];
  for (const reason of [undefined, '', 'disagree', 'SPOILER']) {
    assert.equal((await reportComment({ comment_id: 7, reason }, '1.1.1.1')).body.error, 'invalid_input');
  }
  assert.equal(calls.length, 0, '거절할 때는 횟수도 세지 않는다');
});

test('IP 해시: 같은 IP는 같은 값, 날짜가 다르면 다른 값, 원문이 드러나지 않는다', () => {
  assert.equal(hashIp('1.2.3.4'), hashIp('1.2.3.4'));
  assert.notEqual(hashIp('1.2.3.4', '2026-12-03'), hashIp('1.2.3.4', '2026-12-04'));
  assert.match(hashIp('1.2.3.4'), /^[0-9a-f]{16}$/);
});
