// 기록과 쓰던 글을 이 기기에 남기는 부분(lib/client/journal.ts) 테스트. 브라우저 저장소를 흉내 낸다.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/client/__tests__/journal.test.mjs
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { cleanJournal, draftDays, loadDrafts, loadJournal, saveDraft, writeNote, writeResult } from "../journal.ts";

let box, full;
beforeEach(() => {
  box = new Map();
  full = false;
  globalThis.window = {
    localStorage: {
      getItem: (k) => box.get(k) ?? null,
      setItem: (k, v) => {
        if (full) throw new Error("QuotaExceededError");
        box.set(k, v);
      },
      removeItem: (k) => box.delete(k),
    },
  };
});

test("오래된 기록을 말없이 지우지 않는다: 400장을 넘어도 모두 남는다", () => {
  const start = Date.UTC(2024, 0, 1);
  const many = Array.from({ length: 900 }, (_, i) => {
    const day = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    return { id: day, day, mood: "", movie: null, after: null, note: `${i}`, at: i };
  });
  const pages = cleanJournal(many);
  assert.equal(pages.length, 900);
  assert.equal(pages[0].note, "0");
});

test("저장하지 못하면 null을 돌려주고, 먼저 있던 기록은 그대로다", () => {
  assert.equal(writeNote("2026-12-25", "어제 글").length, 1);
  full = true;
  assert.equal(writeNote("2026-12-26", "오늘 글"), null);
  full = false;
  assert.deepEqual(loadJournal().map((p) => p.note), ["어제 글"]);
});

test("자정을 넘겨 찍어도 쓰기 시작한 날의 장에 남는다", () => {
  const pages = writeNote("2026-12-25", "밤에 쓴 글", new Date(2026, 11, 26, 0, 5));
  assert.deepEqual(pages.map((p) => [p.day, p.note]), [["2026-12-25", "밤에 쓴 글"]]);
  assert.equal(writeNote("엉뚱한 값", "글").length, 1); // 날짜가 아니면 장을 만들지 않는다
});

test("쓰던 글이 있는 날 새 영화를 보기로 하면 새 장이 생기고, 쓰던 글은 그 영화에 붙지 않는다", () => {
  const now = new Date(2026, 11, 26, 20);
  const movie = (id) => ({ id, title: `영화${id}`, poster_path: null });
  saveDraft("2026-12-26", "눈이 와서 걸었다", 1);
  writeResult("", movie(7), now);
  assert.deepEqual(loadJournal().map((p) => [p.id, p.movie.id]), [["2026-12-26#7", 7]]);
  assert.deepEqual(draftDays(loadDrafts(), loadJournal()), ["2026-12-26"]); // 쓰던 글은 영화 없는 그날의 장에 남는다
  saveDraft("2026-12-26", "");
  box.delete("feelm:journal");
  writeResult("", movie(8), now);
  assert.equal(loadJournal()[0].id, "2026-12-26"); // 쓰던 글이 없으면 전처럼 그날의 빈 장에 찍힌다
});

test("쓰던 글: 장마다 따로 남고, 빈 글이면 지워지고, 깨진 값은 버린다", () => {
  saveDraft("2026-12-25", "하나", 1);
  saveDraft("2026-12-26#7", "둘", 2);
  assert.deepEqual(loadDrafts(), { "2026-12-25": { text: "하나", at: 1 }, "2026-12-26#7": { text: "둘", at: 2 } });
  assert.deepEqual(draftDays(loadDrafts(), []), ["2026-12-25"]); // 영화가 찍힌 장은 저장된 장이 있어야 한다
  saveDraft("2026-12-25", "  ");
  saveDraft("2026-12-26#7", "");
  assert.equal(box.size, 0);
  box.set("feelm:journal-drafts", '{"2026-12-25":3,"x":{"text":"a"}}');
  assert.deepEqual(loadDrafts(), {});
  box.set("feelm:journal-drafts", "깨진 값");
  assert.deepEqual(loadDrafts(), {});
});
