// 추천이 매번 같은 영화로 몰리지 않게, 확인을 통과한 후보 중 위쪽 몇 편에서 무작위로 고르는지 확인하는 테스트.
// 같은 문장을 3번 보내면 3번 모두 '패딩턴 2'가 나왔다(11/27 실측). AI 1등을 그대로 쓰지 않는다.
// 실행: `node --test lib/server/__tests__/variety.test.mjs` (서버 켤 필요 없음)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// "server-only"는 Next 밖에서 불러오면 일부러 오류를 낸다. 이 테스트에서만 빈 모듈로 바꿔 끼운다.
register('data:text/javascript,export async function resolve(s,c,n){return s==="server-only"?{url:"data:text/javascript,",shortCircuit:true}:n(s,c)}');
const { pickOne, TOP_PICKS } = await import('../variety.ts');

const list = ['a', 'b', 'c', 'd', 'e'];
const all = () => true;
const none = () => false;

test('조건에 맞는 위쪽 TOP_PICKS편 안에서만 고른다', () => {
  assert.equal(pickOne(list, all, all, () => 0), 'a');
  assert.equal(pickOne(list, all, all, () => 0.999), list[TOP_PICKS - 1]);
});

test('여러 번 고르면 1등만 나오지 않는다', () => {
  const picked = new Set(Array.from({ length: 50 }, () => pickOne(list, all, all)));
  assert.ok(picked.size > 1);
});

test('조건(내 OTT)에 맞는 후보를 먼저 본다', () => {
  const mine = (x) => x === 'c' || x === 'e';
  assert.equal(pickOne(list, mine, all, () => 0), 'c');
  assert.equal(pickOne(list, mine, all, () => 0.999), 'e');
});

test('조건에 맞는 후보가 없으면 넓힌 조건으로 고른다', () => {
  assert.equal(pickOne(list, none, (x) => x === 'd', () => 0.5), 'd');
});

test('둘 다 없으면 undefined', () => {
  assert.equal(pickOne(list, none, none), undefined);
});

// ── 최근 추천받은 영화(seen) 읽기 ──
// 브라우저가 보낸 값이라 믿지 않는다. 틀린 항목은 버리고(요청 전체를 거절하지 않음), 최대 500편만 쓴다.
// (12/22: 화면이 기억하는 편수를 20편에서 300편으로 늘렸고, 기록에 남긴 영화를 합쳐 보내므로 받는 쪽은 500편까지 받는다)
const { parseSeen } = await import('../variety.ts');

test('seen이 없거나 배열이 아니면 빈 배열', () => {
  assert.deepEqual(parseSeen(undefined), []);
  assert.deepEqual(parseSeen('패딩턴'), []);
});

test('모양이 맞는 항목만 남긴다', () => {
  const raw = [{ id: 1, title: '패딩턴 2' }, { id: '2', title: 'x' }, { id: 3 }, null, { id: -1, title: 'y' }, { id: 4, title: '인턴' }];
  assert.deepEqual(parseSeen(raw), [{ id: 1, title: '패딩턴 2' }, { id: 4, title: '인턴' }]);
});

test('앞에서부터 최대 500편만 쓴다', () => {
  const raw = Array.from({ length: 520 }, (_, i) => ({ id: i + 1, title: `영화 ${i + 1}` }));
  const out = parseSeen(raw);
  assert.equal(out.length, 500);
  assert.equal(out[0].id, 1);
  assert.equal(out[499].id, 500);
});

test('화면이 기억하는 300편은 잘리지 않고 그대로 받는다', () => {
  const raw = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, title: `영화 ${i + 1}` }));
  assert.equal(parseSeen(raw).length, 300);
});

test('제목이 너무 길면 버린다 (AI 지시문에 들어가므로)', () => {
  assert.deepEqual(parseSeen([{ id: 1, title: 'ㄱ'.repeat(101) }]), []);
});

// AI가 낸 제목 두 개가 같은 TMDB 영화로 이어지면 rejects 안에서 겹치거나 추천작과 같은 영화가 될 수 있었다(민주 요청 2, 11/27).
const { uniqueById } = await import('../variety.ts');

test('같은 영화(id)는 AI 순위가 높은 첫 번째만 남긴다', () => {
  const list = [{ id: 1, n: 'a' }, { id: 2, n: 'b' }, { id: 1, n: 'c' }, { id: 3, n: 'd' }];
  assert.deepEqual(uniqueById(list, (x) => x.id).map((x) => x.n), ['a', 'b', 'd']);
});

// 싫어요 목록(disliked)은 seen과 같은 모양이지만 최대 50편까지 받는다(types/api.ts MAX_DISLIKED, PRD "싫어요한 영화는 다시 안 뜨게 하기").
test('최대 편수를 넘기면 앞에서부터 그만큼만 쓴다(싫어요는 50편)', () => {
  const raw = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, title: `영화${i + 1}` }));
  assert.equal(parseSeen(raw, 50).length, 50);
  assert.equal(parseSeen(raw).length, 60); // 최대를 안 주면 seen 기준(500편)이라 60편이 다 들어온다
});

// 화면이 보낸 shown(이 문장으로 지나간 영화)을 입구에서 읽지 않아, "다른 영화 추천"에 같은 후보가 다시 나왔다(12/13 태오 QA).
const { parseLists } = await import('../variety.ts');

test('요청의 영화 목록 네 칸을 모두 읽는다 (shown 포함)', () => {
  const m = (id) => ({ id, title: `영화${id}` });
  const out = parseLists({ seen: [m(1)], disliked: [m(2)], liked: [m(3)], shown: [m(4), m(5)] });
  assert.deepEqual(out, { seen: [m(1)], disliked: [m(2)], liked: [m(3)], shown: [m(4), m(5)] });
});

test('shown이 없으면 칸을 만들지 않고, 최대 100편까지 받는다', () => {
  assert.equal('shown' in parseLists({}), false);
  const raw = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, title: `영화${i + 1}` }));
  assert.equal(parseLists({ shown: raw }).shown.length, 100);
});

// 5편 목록에 나왔지만 뽑히지 않은 영화(passed, 12/22). 빼지 않고 뒤로 미루는 데 쓴다
test('passed 칸을 읽는다. 없으면 칸을 만들지 않고, 최대 200편까지 받는다', () => {
  const m = (id) => ({ id, title: `영화${id}` });
  assert.equal('passed' in parseLists({}), false);
  assert.deepEqual(parseLists({ passed: [m(7), m(8)] }).passed, [m(7), m(8)]);
  const raw = Array.from({ length: 230 }, (_, i) => m(i + 1));
  const out = parseLists({ passed: raw }).passed;
  assert.equal(out.length, 200);
  assert.equal(out[0].id, 1); // 앞(최근 것)부터 남긴다
});

// 후보 고갈 안전장치(12/22): seen을 빼고 나서 모자랄 때만, 가장 오래된 seen부터 모자란 만큼 되살린다
const { reallowOldest } = await import('../variety.ts');
const id = (x) => x;

test('되살리기: 새 영화만으로 충분하면 아무것도 되살리지 않는다', () => {
  assert.deepEqual(reallowOldest(5, [1, 2, 3], id, [1, 2, 3], 5), []);
  assert.deepEqual(reallowOldest(9, [1, 2, 3], id, [1, 2, 3], 5), []);
});

test('되살리기: 모자란 만큼만, 가장 오래된 것(seen 목록의 뒤)부터 되살린다', () => {
  const seenOrder = [10, 20, 30, 40]; // 10이 가장 최근, 40이 가장 오래됨
  assert.deepEqual(reallowOldest(3, [10, 20, 30, 40], id, seenOrder, 5), [40, 30]);
  assert.deepEqual(reallowOldest(4, [20, 10, 40], id, seenOrder, 5), [40]); // 후보가 놓인 순서와 상관없다
});

test('되살리기: 되살릴 후보가 모자라면 있는 만큼만 돌려준다', () => {
  assert.deepEqual(reallowOldest(0, [10, 20], id, [10, 20], 5), [20, 10]);
  assert.deepEqual(reallowOldest(0, [], id, [10, 20], 5), []);
});

test('되살리기: seen 목록에 없는 후보는 가장 오래된 것으로 본다', () => {
  assert.deepEqual(reallowOldest(4, [10, 99], id, [10, 20], 5), [99]);
});
