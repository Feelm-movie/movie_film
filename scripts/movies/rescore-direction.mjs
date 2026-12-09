// 방향의 뜻(규칙표·기준 문장, classify.mjs)을 바꾼 뒤 그 방향의 점수만 다시 계산한다.
// rescore-dir.mjs와 다른 점: 기준 문장도 바뀐 경우에 쓴다. 기준 문장을 새로 임베딩하고(방향당 3문장, 비용 거의 0),
// 영화 벡터 파일(movies.vec.bin)과 비교해 유사도 백분위를 새로 구한다. 영화 임베딩은 다시 하지 않는다.
// dir = 0.5·규칙 점수 + 0.5·기준 문장 유사도 백분위 (만들 때와 같은 식, embed.mjs)
// 실행: node --env-file=.env.local scripts/movies/rescore-direction.mjs <방향...> [--write]
//   --write가 없으면 파일을 바꾸지 않고 바뀔 결과만 보여 준다(위쪽 영화, 다른 방향과의 상관)
import { readFileSync, writeFileSync } from "node:fs";
import { ANCHORS, DIRECTIONS, classify } from "./classify.mjs";
import { unpackVectors } from "./vecfile.mjs";

const args = process.argv.slice(2);
const write = args.includes("--write");
const targets = args.filter((a) => !a.startsWith("--"));
if (!targets.length || targets.some((d) => !DIRECTIONS.includes(d))) throw new Error(`방향을 알려 주세요: ${DIRECTIONS.join(" ")}`);

const RAG = "data/local/movies.rag.json";
const rag = JSON.parse(readFileSync(RAG, "utf8"));
const n = rag.movies.length;
const flat = unpackVectors(readFileSync(`data/local/${rag.vectorsFile}`), n, rag.dims);
const byId = new Map(JSON.parse(readFileSync("data/collected/movies.json", "utf8")).movies.map((m) => [m.id, m]));
const exaone = JSON.parse(readFileSync("data/curated/movie-themes.exaone.json", "utf8")).themes;

const list = targets.flatMap((dir) => ANCHORS[dir].map((s) => ({ dir, s })));
const res = await fetch("https://api.openai.com/v1/embeddings", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
  body: JSON.stringify({ model: rag.model, dimensions: rag.dims, input: list.map((a) => a.s) }),
});
if (!res.ok) throw new Error(`기준 문장 임베딩 실패 (${res.status})`);
const vecs = (await res.json()).data.map((d) => {
  const len = Math.hypot(...d.embedding) || 1;
  return d.embedding.map((x) => x / len);
});

const corr = (a, b) => {
  const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * db);
};

let missing = 0;
for (const dir of targets) {
  // 영화마다 기준 문장 3개 중 가장 가까운 유사도 → 전체 영화 안에서의 백분위
  const sims = new Float32Array(n).fill(-1);
  list.forEach((a, k) => {
    if (a.dir !== dir) return;
    for (let i = 0; i < n; i++) {
      let dot = 0, len = 0;
      const base = i * rag.dims;
      for (let j = 0; j < rag.dims; j++) { dot += flat[base + j] * vecs[k][j]; len += flat[base + j] ** 2; }
      dot /= Math.sqrt(len) || 1;
      if (dot > sims[i]) sims[i] = dot;
    }
  });
  const pct = new Float32Array(n);
  [...sims.keys()].sort((a, b) => sims[a] - sims[b]).forEach((idx, r) => (pct[idx] = r / (n - 1)));

  const before = rag.movies.map((m) => m.dir?.[dir] ?? 0);
  const after = rag.movies.map((m, i) => {
    const src = byId.get(m.id);
    if (!src) { missing++; return m.dir?.[dir] ?? 0; } // 원본 정보가 없으면 그대로 둔다
    return Math.round((0.5 * classify(src, exaone[m.id] ?? []).rule[dir] + 0.5 * pct[i]) * 100) / 100;
  });
  const show = (args.find((x) => x.startsWith("--show=")) ?? "").slice(7).split(",").filter(Boolean);
  for (const t of show) {
    const i = rag.movies.findIndex((m) => m.title === t);
    if (i < 0) { console.log(`${t}: 없음`); continue; }
    const src = byId.get(rag.movies[i].id);
    console.log(`${t}: 규칙 ${src ? classify(src, exaone[src.id] ?? []).rule[dir] : "-"} · 유사도 백분위 ${pct[i].toFixed(2)} · 전 ${before[i]} → 후 ${after[i]}`);
  }
  const known = (scores) => rag.movies.map((m, i) => ({ m, s: scores[i] })).filter((x) => (x.m.votes ?? 0) >= 1500).sort((a, b) => b.s - a.s).slice(0, 25).map((x) => `${x.m.title}(${x.s})`).join(", ");
  console.log(`\n== ${dir}: 0.5 이상 ${before.filter((x) => x >= 0.5).length}편 → ${after.filter((x) => x >= 0.5).length}편`);
  console.log(`전 위쪽: ${known(before)}`);
  console.log(`후 위쪽: ${known(after)}`);
  const top400 = rag.movies.map((m, i) => ({ m, s: after[i] })).sort((a, b) => b.s - a.s).slice(0, 400);
  const genreCount = {};
  for (const x of top400) for (const g of x.m.genres) genreCount[g] = (genreCount[g] ?? 0) + 1;
  console.log(`후 위쪽 400편 장르: ${Object.entries(genreCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([g, c]) => `${g} ${c}`).join(", ")}`);
  console.log(`다른 방향과의 상관(전 → 후): ${DIRECTIONS.filter((d) => d !== dir).map((d) => { const o = rag.movies.map((m) => m.dir?.[d] ?? 0); return `${d} ${corr(before, o).toFixed(2)}→${corr(after, o).toFixed(2)}`; }).join(", ")}`);
  rag.movies.forEach((m, i) => { if (m.dir) m.dir[dir] = after[i]; });
}
if (missing) console.log(`원본 정보가 없어 그대로 둔 영화 ${missing}편`);
if (write) { writeFileSync(RAG, JSON.stringify(rag)); console.log(`\n${RAG}에 썼습니다`); }
else console.log("\n미리 보기만 했습니다. 파일에 쓰려면 --write를 붙이세요");
