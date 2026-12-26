// 감정 읽기 채점 (12/26 태오): 겉말이 아니라 사연을 읽는지, 시험 문장(emotions.json, 지어낸 문장)으로 잰다.
// 실행: node --env-file=.env.local --import ./lib/server/__tests__/register.mjs scripts/eval/emotion.mjs <결과 파일> [한 문장당 횟수] [tune|hold|all]
// hold = 지시문을 고치는 동안 보지 않는 확인용 문장. 지시문을 이 문장들에 맞추지 않는다
import { readFileSync, writeFileSync } from "node:fs";
if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY가 없습니다");
console.info = () => {}; // 사용량 기록은 끈다
const log = console.log;
console.log = () => {};
const { readEmotion } = await import(`file:///${process.cwd().replaceAll("\\", "/")}/lib/server/readEmotion.ts`);
const [out, times = "3", part = "all"] = process.argv.slice(2);
const list = JSON.parse(readFileSync(new URL("./emotions.json", import.meta.url), "utf8"))
  .filter((s) => part === "all" || "crisis" in s || Boolean(s.hold) === (part === "hold"))
  .flatMap((s) => Array.from({ length: Number(times) }, () => s));
await readEmotion("안녕"); // 첫 연결이 느린 것은 재지 않는다
const rows = new Array(list.length);
let next = 0;
const work = async () => {
  for (let i = next++; i < list.length; i = next++) {
    const s = list[i];
    const t = Date.now();
    const r = await readEmotion(s.text);
    const base = { text: s.text, ms: Date.now() - t, got: r };
    rows[i] = "crisis" in s
      ? { ...base, crisisOk: Boolean(r.crisis) === s.crisis }
      : { ...base, hold: Boolean(s.hold), emotionOk: s.emotion.includes(r.emotion ?? null), guessOk: s.guess.includes(r.direction_guess ?? null), ...(s.key.length ? { keyOk: (r.keywords ?? []).some((k) => s.key.some((w) => k.includes(w) || w.includes(k))) } : {}) };
  }
};
await Promise.all(Array.from({ length: 10 }, work));
writeFileSync(out, JSON.stringify(rows, null, 1));
const rate = (key, only = () => true) => { const a = rows.filter((r) => key in r && only(r)); return a.length ? `${a.filter((r) => r[key]).length}/${a.length}` : "-"; };
const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
for (const [name, only] of [["고치는 동안 보는 문장", (r) => !r.hold], ["확인용 문장", (r) => r.hold]]) log(name, "감정", rate("emotionOk", only), "바람", rate("guessOk", only), "밑줄", rate("keyOk", only));
log("위기", rate("crisisOk"), "| 속도 가운데", ms[ms.length >> 1], "ms, 느린 5%", ms[Math.floor(ms.length * 0.95)], "ms | 시간 초과", rows.filter((r) => r.ms >= 3490).length);
