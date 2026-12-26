// 예전 엔진(localEngine.ts)의 후보 고르기 규칙 테스트. 영화 데이터 파일과 외부 서비스는 쓰지 않는다(순수 계산만).
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/localEngine.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOOD_TAG, W_PASSED, deferPassed, directionFit, passedPenalty, preferMood, rerankByDirection, shuffle, touchesAvoided, watchable } from "../localEngine.ts";
import { wishFor, wishLines } from "../wish.ts";
import { DIRECTIONS, DIRECTION_MOODS, EMOTIONS, EMOTION_DIRECTIONS, MOODS, MOODS_SHOWN } from "../../../types/api.ts";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("방향 점수: 고른 칩 점수가 가장 높으면 깎지 않는다", () => {
  near(directionFit({ rest: 0.93, laugh: 0.82, energy: 0.42 }, "rest", ["energy", "laugh"]), 0.93);
});

test("방향 점수: 함께 보인 다른 칩 점수가 더 높으면 그 차이만큼 깎는다", () => {
  // 12/9 실제 사례: "쉬고 싶어요"에 쉬기 0.63·웃기 0.99인 코미디가 추천됐다
  near(directionFit({ rest: 0.63, laugh: 0.99, energy: 0.38 }, "rest", ["energy", "laugh"]), 0.63 - 0.36);
});

test("방향 점수: 견주는 칩은 그 감정 화면에 보인 칩뿐이다", () => {
  // 무기력의 쉬기는 힘·몰입과 견준다. 웃기 점수가 높아도 화면에 웃기 칩이 없었으므로 깎지 않는다
  near(directionFit({ rest: 0.63, laugh: 0.99, energy: 0.38, thrill: 0.2 }, "rest", ["energy", "thrill"]), 0.63);
});

test("방향 점수: 점수가 없는 영화는 0으로 본다", () => {
  near(directionFit(undefined, "rest", ["laugh"]), 0);
  near(directionFit({ laugh: 0.5 }, "rest", ["laugh"]), -0.5);
});

test("다시 매기기: 옆 칩에 더 어울리는 영화가 고른 칩에 맞는 영화 뒤로 간다", () => {
  const movie = (id, dir) => ({ m: { id, title: `영화${id}`, originalTitle: "", year: 2020, language: "ko", genres: [], tagline: "", overview: "", votes: 1000, dir }, score: 0.5 });
  const comedy = movie(1, { rest: 0.63, laugh: 0.99 }); // 웃기 쪽 영화
  const calm = movie(2, { rest: 0.6, laugh: 0.4 }); // 쉬기 쪽 영화(쉬기 점수는 조금 낮다)
  const withSiblings = [comedy, calm].map((s) => ({ ...s }));
  rerankByDirection(withSiblings, "rest", ["laugh"]);
  assert.deepEqual(withSiblings.map((s) => s.m.id), [2, 1]);
  // 견줄 칩을 주지 않으면 예전처럼 고른 칩 점수만 본다
  const alone = [comedy, calm].map((s) => ({ ...s }));
  rerankByDirection(alone, "rest");
  assert.deepEqual(alone.map((s) => s.m.id), [1, 2]);
});

test("볼 수 있는 영화: OTT를 안 고르면 국내 OTT 어디든 하나에 있어야 한다", () => {
  assert.equal(watchable(["tving"], false, []), true);
  assert.equal(watchable([], true, []), true); // 쿠팡플레이에만 있는 영화
  assert.equal(watchable([], false, []), false);
  assert.equal(watchable(undefined, false, []), false);
});

test("볼 수 있는 영화: OTT를 고르면 그 OTT에 있어야 한다", () => {
  assert.equal(watchable(["tving", "watcha"], false, ["netflix"]), false);
  assert.equal(watchable(["tving", "watcha"], false, ["netflix", "watcha"]), true);
  assert.equal(watchable([], true, ["netflix"]), false); // 쿠팡에만 있는데 넷플릭스만 고름
  assert.equal(watchable([], true, ["coupang"]), true);
});

test("칩 문구: 모든 감정 × 방향 조합에 고른 말이 있고, 고르지 않은 말에 고른 말이 섞이지 않는다", () => {
  for (const emotion of EMOTIONS) {
    for (const direction of DIRECTIONS) {
      const w = wishFor(emotion, direction);
      assert.ok(w.chosen.length > 0, `${emotion} ${direction}`);
      assert.ok(!w.others.includes(w.chosen), `${emotion} ${direction}`);
      const shown = EMOTION_DIRECTIONS[emotion].options;
      assert.equal(w.others.length, shown.filter((d) => d !== direction).length, `${emotion} ${direction}`);
    }
  }
});

test("칩 문구: 같은 방향이라도 감정 화면에 보인 문구를 쓴다", () => {
  assert.equal(wishFor("sad", "comfort").chosen, "위로받고 싶어요");
  assert.equal(wishFor("anxious", "comfort").chosen, "마음을 가라앉히고 싶어요");
  assert.equal(wishFor("excited", "thrill").chosen, "더 두근거리고 싶어요");
  // 그 감정의 칩 목록에 없는 방향(문장에서 읽어 맨 앞에 더한 칩)은 공통 문구를 쓴다
  assert.equal(wishFor("tired", "cry").chosen, "실컷 울고 싶어요");
  assert.deepEqual(wishFor("tired", "rest").others, ["힘을 얻고 싶어요", "웃고 싶어요"]);
  assert.ok(wishLines("tired", "rest").includes('사용자가 고른 말: "아무 생각 없이 쉬고 싶어요"'));
});

test("피할 소재: 미리 적어 둔 키워드가 이번 요청에서 피할 소재에 걸리는 영화만 뺀다", () => {
  // 12/9: 잔잔한 영화에 "depressing"이 자주 붙어 있어, AI가 고른 뒤에 빠지면 빈자리에 기본 문구 후보가 들어갔다
  assert.equal(touchesAvoided(["depressing"], ["suicide", "depressing"]), true);
  assert.equal(touchesAvoided(["death of father"], ["suicide", "depressing"]), false); // 이번 요청에서 피할 소재가 아니다
  assert.equal(touchesAvoided(["dog"], []), false); // 피할 소재가 없는 요청
  assert.equal(touchesAvoided(undefined, ["suicide"]), false); // 걸리는 키워드가 없는 영화
});

test("섞기: 48편 중 12편을 뽑을 때 점수 1위도 꼴찌도 뽑힐 확률이 25% 언저리다", () => {
  // 통과선: 같은 영화를 받는 사람이 40%를 넘지 않는다(12/9 태오). 예전 섞기는 1위가 뽑힐 확률이 훨씬 높았다
  const N = 48, PICK = 12, TRIES = 20000;
  const hit = new Array(N).fill(0);
  const list = [...Array(N).keys()];
  for (let t = 0; t < TRIES; t++) for (const x of shuffle(list).slice(0, PICK)) hit[x]++;
  for (const i of [0, 1, 2, 24, 47]) assert.ok(Math.abs(hit[i] / TRIES - PICK / N) < 0.02, `${i + 1}위가 뽑힌 비율 ${hit[i] / TRIES}`);
});

test("섞기: 원래 목록은 그대로 두고, 같은 것들을 담은 새 목록을 돌려준다", () => {
  const list = [1, 2, 3, 4, 5];
  const out = shuffle(list);
  assert.deepEqual(list, [1, 2, 3, 4, 5]);
  assert.deepEqual([...out].sort(), [1, 2, 3, 4, 5]);
});

// ── 뽑히지 않은 후보 미루기 (12/22) ──
// 5편 목록에 나왔지만 추천 1편이 되지 못한 영화는 빼지 않고 점수만 깎는다. 최근에 본 것일수록 많이 깎는다.
const ranked = (n) => Array.from({ length: n }, (_, i) => ({ m: { id: i + 1 }, score: 0.9 - i * 0.005 })); // 1번이 1위, 뒤로 갈수록 0.005씩 낮다

test("미루기 감점: 방금 본 영화가 가장 크고, 뒤로 갈수록 줄어 목록 끝에서 0이 된다", () => {
  near(passedPenalty(0), W_PASSED);
  near(passedPenalty(100), W_PASSED / 2);
  assert.ok(passedPenalty(4) < passedPenalty(0) && passedPenalty(199) > 0);
  near(passedPenalty(200), 0);
  near(passedPenalty(-1), 0);
});

test("미루기 감점의 크기: 위쪽 48편의 점수 차(실측 중앙값 0.26)보다 크고, 다시 매긴 점수 전체 폭(0.95)보다는 작다", () => {
  assert.ok(W_PASSED > 0.26 && W_PASSED < 0.95);
});

test("미루기: 방금 떨어진 후보는 위쪽 48편 밖으로 나가지만 목록에서 사라지지는 않는다", () => {
  const list = ranked(120);
  deferPassed(list, [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
  const top = list.slice(0, 48).map((s) => s.m.id);
  for (const id of [1, 2, 3, 4]) assert.ok(!top.includes(id), `${id}번이 위쪽 48편에 남아 있다`);
  assert.equal(list.length, 120);
  assert.deepEqual(list.map((s) => s.m.id).sort((a, b) => a - b), Array.from({ length: 120 }, (_, i) => i + 1));
  assert.deepEqual(list.map((s) => s.score), [...list.map((s) => s.score)].sort((a, b) => b - a)); // 점수 순으로 다시 줄 세웠다
});

test("미루기: 오래전에 떨어진 후보는 덜 밀린다", () => {
  const list = ranked(120);
  // 1번은 방금(0번째), 2번은 오래전(196번째)에 떨어졌다
  const passed = Array.from({ length: 197 }, (_, i) => ({ id: i === 0 ? 1 : i === 196 ? 2 : 1000 + i }));
  deferPassed(list, passed);
  const at = (id) => list.findIndex((s) => s.m.id === id);
  assert.ok(at(2) < 5, "오래된 2번은 거의 제자리다");
  assert.ok(at(1) >= 48, "방금 본 1번은 48편 밖이다");
});

test("미루기: 후보가 모자라면(48편 이하) 미룬 영화도 그대로 후보에 남는다", () => {
  const list = ranked(6);
  deferPassed(list, [{ id: 1 }, { id: 2 }]);
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((s) => s.m.id), [3, 4, 5, 6, 1, 2]); // 뒤로 갔을 뿐이다. 더 최근에 본 1번이 2번보다 더 깎이지만 원래 점수가 높아 앞이다
});

test("미루기: passed가 비었거나 겹치는 영화가 없으면 그대로다", () => {
  const list = ranked(10);
  const before = list.map((s) => [s.m.id, s.score]);
  deferPassed(list, []);
  deferPassed(list, [{ id: 999 }]);
  assert.deepEqual(list.map((s) => [s.m.id, s.score]), before);
});

test("미루기: 다시 매기는 범위(위쪽 400편) 밖의 영화는 건드리지 않는다", () => {
  const list = ranked(450);
  const beforeTail = list.slice(400).map((s) => [s.m.id, s.score]);
  deferPassed(list, [{ id: 1 }, { id: 430 }]);
  assert.deepEqual(list.slice(400).map((s) => [s.m.id, s.score]), beforeTail);
  assert.equal(list.findIndex((s) => s.m.id === 1) < 400, true); // 400편 안에서만 뒤로 간다
});

// ── 영화의 결 (12/23) ──
const withMoods = () => [
  { m: { id: 1, moods: ["유쾌함"] }, score: 0.9 },
  { m: { id: 2, moods: ["잔잔함", "따뜻함"] }, score: 0.8 },
  { m: { id: 3, moods: ["유쾌함"] }, score: 0.7 },
  { m: { id: 4, moods: ["잔잔함"] }, score: 0.6 },
];

test("영화의 결: 고른 결의 영화가 앞에 서고, 각 묶음 안의 순서는 그대로다", () => {
  const pool = withMoods();
  preferMood(pool, "calm");
  assert.deepEqual(pool.map((s) => s.m.id), [2, 4, 1, 3]);
});

test("영화의 결: 고르지 않았거나 그 결의 영화가 하나도 없으면 순서를 건드리지 않는다", () => {
  const none = withMoods();
  preferMood(none, undefined);
  assert.deepEqual(none.map((s) => s.m.id), [1, 2, 3, 4]);
  const missing = withMoods();
  preferMood(missing, "eerie");
  assert.deepEqual(missing.map((s) => s.m.id), [1, 2, 3, 4]);
  const old = [{ m: { id: 1 }, score: 1 }, { m: { id: 2 }, score: 0.5 }]; // 분위기 말이 없는 예전 데이터
  preferMood(old, "calm");
  assert.deepEqual(old.map((s) => s.m.id), [1, 2]);
});

test("영화의 결: 다시 매긴 위쪽 400편 밖의 영화는 결이 맞아도 올라오지 않는다", () => {
  const pool = Array.from({ length: 401 }, (_, i) => ({ m: { id: i, moods: [i === 400 ? "잔잔함" : i === 399 ? "잔잔함" : "유쾌함"] }, score: 1 - i / 1000 }));
  preferMood(pool, "calm");
  assert.equal(pool[0].m.id, 399);
  assert.equal(pool[400].m.id, 400);
  assert.equal(pool.length, 401);
});

test("영화의 결: 방향마다 보여 주는 결은 목록 안의 값이고 겹치지 않으며, 모두 분위기 말과 맞는다", () => {
  for (const d of DIRECTIONS) {
    const list = DIRECTION_MOODS[d];
    assert.ok(list.length >= MOODS_SHOWN, d); // 화면에는 이 가운데 세 개만 나온다(moodsOf)
    assert.equal(new Set(list).size, list.length, d);
    for (const mood of list) assert.ok(MOODS.includes(mood), `${d}: ${mood}`);
  }
  for (const mood of MOODS) assert.ok(MOOD_TAG[mood], mood);
});
