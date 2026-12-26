// 두 엔진의 결과(run.mjs가 만든 파일)를 순서를 가린 채 AI에게 견주게 한다. 문장마다 자리를 바꿔 2번 묻는다.
// 같은 회사의 AI가 매기는 점수라 참고용이다. 마지막 판단은 사람이 눈으로 읽고 한다.
// 실행: node --env-file=.env.local --import ./lib/server/__tests__/register.mjs scripts/eval/compare.mjs <전> <후>
import { readFileSync } from "node:fs";
const { chatJson } = await import(`file:///${process.cwd().replaceAll("\\", "/")}/lib/server/openai.ts`);
const [a, b] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f, "utf8")));
const show = (r) => `건네는 말: ${r.message}\n추천: ${r.picks[0].title}(${r.picks[0].year}) - ${r.picks[0].why}\n함께 고민한 영화: ${r.picks.slice(1).map((p) => p.title).join(", ")}`;
const SYSTEM = `친구가 한 말에 두 사람이 영화를 권했다. 어느 쪽이 더 나은지 두 가지로 고른다. JSON으로만 답한다.
heard: 겉말이 아니라 속뜻까지 알아듣고 골랐는지, 추천작의 인물이나 이야기가 이 사람의 처지와 닮았는지
want: "바라는 것"에 맞고 영화를 많이 보지 않는 사람도 편하게 볼 만한지
각각 "A", "B", "같음" 중 하나. 형식: {"heard": "A", "want": "B"}`;
const n = { heard: [0, 0, 0], want: [0, 0, 0] }, lost = [];
const jobs = a.flatMap((x, i) => [0, 1].map((flip) => ({ x, y: b[i], flip }))).filter((j) => j.x.picks && j.y.picks);
let next = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let i = next++; i < jobs.length; i = next++) {
    const { x, y, flip } = jobs[i];
    const [A, B] = flip ? [y, x] : [x, y];
    const r = await chatJson("rag.pick", SYSTEM, `친구의 말: ${x.text}\n바라는 것: ${x.direction}\n\n[A]\n${show(A)}\n\n[B]\n${show(B)}`, 2000, 30000, "low").catch(() => null);
    if (!r) continue;
    for (const k of ["heard", "want"]) {
      const v = r[k] === "A" ? (flip ? 1 : 0) : r[k] === "B" ? (flip ? 0 : 1) : 2;
      n[k][v]++;
      if (v === 0) lost.push(`${x.id}:${k}`);
    }
  }
}));
console.log("속뜻을 알아들음  전", n.heard[0], "후", n.heard[1], "같음", n.heard[2], "/ 바라는 것에 맞음  전", n.want[0], "후", n.want[1], "같음", n.want[2]);
console.log("전이 나았던 문장:", lost.sort().join(", "));
