// 추천 요청에 실어 보내는 영화 목록 만들기(lib/client/seen.ts, journal.ts) 테스트. 브라우저 저장소는 쓰지 않는다(순수 계산만).
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/client/__tests__/seen.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addPassed, addSeen, cleanSeen, passedForRequest, seenForRequest } from "../seen.ts";
import { cleanJournal, journalMovies } from "../journal.ts";
import { MAX_PASSED, MAX_SEEN, MAX_SEEN_SENT } from "../../../types/api.ts";

const m = (id) => ({ id, title: `영화${id}` });
const many = (n, from = 1) => Array.from({ length: n }, (_, i) => m(from + i));

test("기억하는 편수: 최근 추천받은 영화는 300편까지 남는다", () => {
  assert.equal(MAX_SEEN, 300);
  assert.equal(cleanSeen(many(320)).length, 300);
  const next = addSeen(many(300), m(999));
  assert.equal(next.length, 300);
  assert.equal(next[0].id, 999);
  assert.equal(next.some((s) => s.id === 300), false); // 가장 오래된 것이 빠졌다
});

test("기록에 남긴 영화: 영화가 있는 장만, 최근 장부터, 번호와 제목만 꺼낸다(사용자가 쓴 글은 꺼내지 않는다)", () => {
  const page = (day, at, movie, mood = "오늘 힘들었다", note = "좋았다") => ({ id: `${day}#${at}`, day, mood, movie, after: null, note, at });
  const pages = cleanJournal([
    page("2026-12-20", 1, { id: 11, title: "첫 영화", poster: "/a.jpg" }),
    page("2026-12-21", 2, null), // 글만 있는 장
    page("2026-12-22", 3, { id: 33, title: "나중 영화", poster: null }),
  ]);
  assert.deepEqual(journalMovies(pages), [{ id: 33, title: "나중 영화" }, { id: 11, title: "첫 영화" }]);
  assert.deepEqual(journalMovies([]), []);
});

test("요청의 seen: 기억해 둔 목록 뒤에 기록 속 영화를 붙이고, 같은 영화는 한 번만 넣는다", () => {
  const seen = [m(3), m(2), m(1)];
  assert.deepEqual(seenForRequest(seen, [m(2), m(9), m(8)]), [m(3), m(2), m(1), m(9), m(8)]);
  assert.deepEqual(seenForRequest(seen, []), seen); // 기록이 없으면 그대로다
  assert.deepEqual(seenForRequest([], [m(9)]), [m(9)]); // seen이 비어 있어도 기록 속 영화는 보낸다
  assert.deepEqual(seen, [m(3), m(2), m(1)]); // 기억해 둔 목록 자체는 바꾸지 않는다
});

test("요청의 seen: 합쳐서 서버가 받는 편수(500편)를 넘지 않고, 기억해 둔 300편은 잘리지 않는다", () => {
  const out = seenForRequest(many(300), many(400, 1000));
  assert.equal(out.length, MAX_SEEN_SENT);
  assert.deepEqual(out.slice(0, 300), many(300));
  assert.equal(out[300].id, 1000);
});

test("뽑히지 않은 후보: 이번 후보가 맨 앞에 들어가고, 다시 나온 영화는 앞으로 옮겨지고, 200편을 넘으면 오래된 것부터 빠진다", () => {
  assert.deepEqual(addPassed([m(1), m(2)], [m(7), m(8), m(2)]), [m(7), m(8), m(2), m(1)]);
  const full = addPassed(many(200), [m(900), m(901)]);
  assert.equal(full.length, MAX_PASSED);
  assert.deepEqual(full.slice(0, 2), [m(900), m(901)]);
  assert.equal(full.some((p) => p.id === 199 || p.id === 200), false);
});

test("요청의 passed: 어차피 빠지는 영화(seen에 있는 것)는 빼고, 순서는 그대로 보낸다", () => {
  assert.deepEqual(passedForRequest([m(5), m(4), m(3)], [m(4)]), [m(5), m(3)]);
  assert.deepEqual(passedForRequest([m(5)], []), [m(5)]);
});
