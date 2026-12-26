// 기록 이미지의 자리 계산(lib/client/recordLayout.ts) 테스트. 글자 하나의 폭을 정해 두고 센다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTE_LINE, SHEETS_MAX, layoutRecord, wrapText } from "../recordLayout.ts";

const px = (w) => (t) => Array.from(t).length * w;
const make = (note, over = {}) =>
  layoutRecord({ note, title: "리틀 포레스트", hasPoster: true, measureNote: px(40), measureTitle: px(50), ...over });
const letters = (s) => s.replace(/\s/g, "");
const all = (l) => l.sheets.flatMap((s) => s.lines).join("");

test("띄어쓰기에서 줄을 바꾸고, 한 줄보다 긴 어절만 끊는다", () => {
  assert.deepEqual(wrapText("가나 다라 마바", 5, px(1)), ["가나 다라", "마바"]);
  assert.deepEqual(wrapText("가나다라마바사", 3, px(1)), ["가나다", "라마바", "사"]);
  assert.deepEqual(wrapText("가\n\n나", 5, px(1)), ["가", "", "나"]);
  assert.deepEqual(wrapText("가😀나", 2, px(1)), ["가😀", "나"]); // 그림 글자를 반으로 자르지 않는다
});

test("짧은 글은 큰 포스터와 한 장에 담긴다", () => {
  const l = make("짧은 글");
  assert.equal(l.poster, 560);
  assert.equal(l.sheets.length, 1);
});

test("조금 긴 글은 포스터를 줄여 한 장에 담는다", () => {
  const l = make("가".repeat(21 * 7));
  assert.equal(l.sheets.length, 1);
  assert.ok(l.poster < 560);
});

test("1500자도 빠짐없이 담기고, 어느 장도 바닥글을 넘지 않는다", () => {
  const note = "가나다 라마바사 아자차카 ".repeat(110).slice(0, 1500);
  const l = make(note);
  assert.equal(l.cut, false);
  assert.ok(l.sheets.length > 1);
  assert.equal(l.poster, 560);
  assert.equal(letters(all(l)), letters(note));
  for (const s of l.sheets) {
    assert.ok(s.noteTop + s.lines.length * NOTE_LINE <= 1640);
    assert.ok(s.lines[0] && s.lines.at(-1)); // 빈 줄로 시작하거나 끝나지 않는다
  }
});

test("줄바꿈만 가득한 글은 정해 둔 장 수에서 멈추고 알린다", () => {
  const l = make("가\n".repeat(750));
  assert.equal(l.sheets.length, SHEETS_MAX);
  assert.equal(l.cut, true);
});

test("영화나 포스터가 없어도 글이 담긴다", () => {
  assert.equal(make("그날의 글", { title: "", hasPoster: false }).sheets[0].noteTop, 372);
  const l = make("글", { hasPoster: false });
  assert.equal(l.poster, 0);
  assert.equal(l.title.length, 1);
});

test("아주 긴 제목은 세 줄에서 줄인다", () => {
  const l = make("글", { title: "가".repeat(100) });
  assert.equal(l.title.length, 3);
  assert.ok(l.title[2].endsWith("…"));
});
