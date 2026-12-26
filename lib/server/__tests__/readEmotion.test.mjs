// 감정 읽기의 AI 답을 화면에 보낼 모양으로 거르는 규칙 (실제 AI는 부르지 않는다. 읽는 품질은 scripts/eval/emotion.mjs로 잰다)
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readEmotion } from "../readEmotion.ts";
import { DIRECTION_MOODS, DIRECTIONS, MOODS_SHOWN, moodsOf } from "../../../types/api.ts";

const TEXT = "약속 많다고 했는데 치과밖에 없어. 나도 좀 웃겨";
const real = globalThis.fetch;
const key = process.env.OPENAI_API_KEY;
const answer = (o) => {
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: JSON.stringify({ mind: "혼자인 것을 감추고 싶다", emotion: "lonely", direction_guess: null, key: "", moods: [], crisis: false, ...o }) } }] });
};
beforeEach(() => { process.env.OPENAI_API_KEY = "test"; });
afterEach(() => {
  globalThis.fetch = real;
  if (key === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = key;
});

test("밑줄은 문장에 글자 그대로 있는 대목만 받고, 속마음 문장은 내보내지 않는다", async () => {
  answer({ key: "치과밖에 없어.", moods: ["warm", "heavy", "없는 결", "warm"] });
  assert.deepEqual(await readEmotion(TEXT), { ok: true, emotion: "lonely", direction_guess: null, keywords: ["치과밖에 없어"], moods: ["warm", "heavy"] });
  for (const bad of ["치과 예약뿐", TEXT, 3, null]) {
    answer({ key: bad });
    assert.deepEqual((await readEmotion(TEXT)).keywords, [], String(bad));
  }
});

test("감정을 못 읽어도 바람과 결은 버리지 않고, 결이 이상한 모양이면 빈 배열", async () => {
  answer({ emotion: null, direction_guess: "laugh", moods: ["punchy"] });
  assert.deepEqual(await readEmotion(TEXT), { ok: true, emotion: null, direction_guess: "laugh", keywords: [], moods: ["punchy"] });
  answer({ moods: "warm" });
  assert.deepEqual((await readEmotion(TEXT)).moods, []);
});

test("결은 늘 세 개, 겹치지 않고, 고른 방향에서 보여 줄 수 있는 것만 나온다", () => {
  for (const d of DIRECTIONS)
    for (const fit of [undefined, [], ["eerie"], ["warm", "calm", "cheerful"], ["heavy", "dreamy", "tense", "punchy", "flutter"]]) {
      const shown = moodsOf(d, fit);
      assert.equal(new Set(shown).size, MOODS_SHOWN, d);
      assert.ok(shown.every((m) => DIRECTION_MOODS[d].includes(m)), d);
    }
  assert.deepEqual(moodsOf("laugh"), ["flutter", "warm", "punchy"]);
  assert.deepEqual(moodsOf("laugh", ["cheerful", "warm", "heavy"]), ["warm", "heavy", "flutter"]);
});

test("두 번째 감정은 기쁜 쪽과 속상한 쪽 사이에서 헷갈릴 때만 보낸다", async () => {
  answer({ emotion: "sad", alt: "happy" });
  assert.equal((await readEmotion(TEXT)).emotion_alt, "happy");
  for (const alt of [null, "lonely", "sad", "없는 감정", 1]) {
    answer({ emotion: "sad", alt });
    assert.ok(!("emotion_alt" in (await readEmotion(TEXT))), String(alt));
  }
});
