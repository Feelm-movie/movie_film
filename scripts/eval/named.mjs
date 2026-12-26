// 속뜻 읽기(subtext.ts)가 시나리오마다 어떤 속뜻과 영화를 내는지, 얼마나 걸리는지, 어떤 영화를 되풀이하는지 본다.
// 실행: node --env-file=.env.local --import ./lib/server/__tests__/register.mjs scripts/eval/named.mjs [한 문장당 횟수]
import { readFileSync } from "node:fs";
const base = `file:///${process.cwd().replaceAll("\\", "/")}/lib/server/`;
const { readSubtext } = await import(base + "subtext.ts");
const { askOf } = await import(base + "pickMovie.ts");
const { directionOptions } = await import(base + "../../types/api.ts");
const all = JSON.parse(readFileSync(new URL("./scenarios.json", import.meta.url), "utf8"));
for (const s of all) if (!directionOptions(s.emotion, s.emotion_read !== false).includes(s.direction)) console.log("화면에 없는 방향:", s.id, s.emotion, s.direction, "→", directionOptions(s.emotion).join(","));
const list = all.flatMap((s) => Array.from({ length: Number(process.argv[2] ?? 1) }, () => s));
const count = new Map(), ms = [];
let next = 0, empty = 0;
const work = async () => {
  for (let i = next++; i < list.length; i = next++) {
    const s = list[i], t = Date.now();
    const r = await readSubtext(s.text, s.emotion_read === false ? null : s.emotion, askOf(s.direction), 9000);
    ms.push(Date.now() - t);
    if (!r.core) empty++;
    for (const f of new Set(r.films.map((f) => f.title))) count.set(f, (count.get(f) ?? 0) + 1);
    if (process.argv[3]) console.log(`[${s.id}] ${r.tone} ${r.core}\n   ${r.films.map((f) => f.title).join(", ")}`);
  }
};
await Promise.all(Array.from({ length: 8 }, work));
ms.sort((a, b) => a - b);
console.log("요청", list.length, "속뜻 없음", empty, "절반", ms[ms.length >> 1], "ms, 90%", ms[Math.floor(ms.length * 0.9)], "ms, 최대", ms.at(-1), "ms, 3.5초 넘음", ms.filter((x) => x > 3500).length);
console.log([...count].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([t, c]) => `${t} ${c}`).join(", "));
