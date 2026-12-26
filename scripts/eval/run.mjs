// 추천 엔진이 문장을 얼마나 알아듣는지 시나리오로 본다. 지금 폴더의 엔진을 돌려 결과를 파일로 남긴다(사용자 문장이 아니라 지어낸 문장만 쓴다).
// 실행: node --env-file=.env.local --import ./lib/server/__tests__/register.mjs scripts/eval/run.mjs <결과 파일> [시나리오 파일] [한 문장당 횟수]
import { readFileSync, writeFileSync } from "node:fs";
process.env.RECOMMEND_ENGINE = "local";
const [out, file = new URL("./scenarios.json", import.meta.url), times = "1"] = process.argv.slice(2);
if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY가 없습니다");
const { localCandidates } = await import(`file:///${process.cwd().replaceAll("\\", "/")}/lib/server/localEngine.ts`);
const { askOf } = await import(`file:///${process.cwd().replaceAll("\\", "/")}/lib/server/pickMovie.ts`);
const list = JSON.parse(readFileSync(file, "utf8")).flatMap((s) => Array.from({ length: Number(times) }, (_, k) => ({ ...s, k })));
const rows = new Array(list.length);
let next = 0;
const work = async () => {
  for (let i = next++; i < list.length; i = next++) {
    const { id, k, ...s } = list[i];
    const t = Date.now();
    const r = await localCandidates({ my_ott: [], ...s }, askOf(s.direction), t, t + 17000, []).catch((e) => ({ kind: "throw", error: e.message }));
    rows[i] = { id, k, text: s.text, direction: s.direction, ms: Date.now() - t, kind: r.kind, error: r.error ?? r.reason, message: r.message, picks: r.candidates?.slice(0, 5).map((c) => ({ id: c.id, title: c.title, year: c.year, why: c.pick_reason })) };
  }
};
await Promise.all([work(), work(), work(), work()]);
writeFileSync(out, JSON.stringify(rows, null, 1));
console.log(rows.filter((r) => r.kind === "ok").length, "/", rows.length, "성공, 평균", Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length), "ms");
