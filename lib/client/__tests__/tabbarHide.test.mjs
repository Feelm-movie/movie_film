import assert from "node:assert/strict";
import { test } from "node:test";
import { nextTabBar } from "../tabbarHide.ts";

// 스크롤 위치를 차례로 넣고, 마지막에 탭 바가 숨었는지 본다
const run = (tops, full = 2000, height = 800) => {
  let prev = { top: 0, run: 0 };
  let hidden = false;
  for (const top of tops) {
    const r = nextTabBar(prev, { top, height, full });
    prev = { top, run: r.run };
    if (r.hidden !== null) hidden = r.hidden;
  }
  return hidden;
};

test("읽어 내려가면 숨고, 조금 되돌리면 나타난다", () => {
  assert.equal(run([30, 40, 60]), true);
  assert.equal(run([30, 60, 300, 292, 286]), false);
});
test("손가락이 살짝 떨린 정도로는 바뀌지 않는다", () => {
  assert.equal(run([30, 60, 300, 295]), true);
  assert.equal(run([300, 280, 290, 295]), false);
});
test("맨 위와 맨 끝에서는 보인다. 아이폰의 튕김도 숨기지 않는다", () => {
  assert.equal(run([300, 600, 1195]), false);
  assert.equal(run([200, 0]), false);
  assert.equal(run([-60, -20, 0]), false);
  assert.equal(run([1200, 1240, 1200]), false);
});
