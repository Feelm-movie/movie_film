// 규칙표(classify.mjs)를 고친 뒤 movies.rag.json의 방향 점수(dir)만 다시 계산한다. 임베딩은 다시 하지 않는다(비용 0).
// dir = 0.5·규칙 점수 + 0.5·기준 문장 유사도 백분위 (만들 때와 같은 식, embed.mjs)
// 유사도 백분위는 예전 dir과 예전 규칙 점수에서 되돌려 구한다: 백분위 = 2·예전 dir − 예전 규칙
// 실행: node scripts/movies/rescore-dir.mjs <수집 폴더>   (movies.json·tags.json이 있는 data/collected 폴더)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { classify, DIRECTIONS } from "./classify.mjs";

const SRC = process.argv[2];
if (!SRC) throw new Error("수집 폴더(data/collected)를 알려 주세요");
const RAG = "data/local/movies.rag.json";

const { movies: collected } = JSON.parse(readFileSync(path.join(SRC, "movies.json"), "utf8"));
const oldTags = JSON.parse(readFileSync(path.join(SRC, "tags.json"), "utf8"));
const byId = new Map(collected.map((m) => [m.id, m]));
const rag = JSON.parse(readFileSync(RAG, "utf8"));

let changed = 0, missing = 0;
const clamp = (x) => Math.min(1, Math.max(0, x));
for (const m of rag.movies) {
  const src = byId.get(m.id);
  const old = oldTags[m.id];
  if (!src || !old || !m.dir) { missing++; continue; }
  const rule = classify(src, old.avoid ?? []).rule;
  const dir = {};
  for (const d of DIRECTIONS) {
    const pct = clamp(2 * (m.dir[d] ?? 0) - (old.rule[d] ?? 0));
    dir[d] = Math.round((0.5 * rule[d] + 0.5 * pct) * 100) / 100;
    if (dir[d] !== m.dir[d]) changed++;
  }
  m.dir = dir;
}
writeFileSync(RAG, JSON.stringify(rag));
console.log(`바뀐 점수 ${changed}개, 원본 정보가 없어 그대로 둔 영화 ${missing}편`);

const ani = (m) => m.genres.includes("애니메이션");
for (const d of DIRECTIONS) {
  const top = [...rag.movies].sort((a, b) => (b.dir?.[d] ?? 0) - (a.dir?.[d] ?? 0)).slice(0, 400);
  console.log(`${d}: 위쪽 400편 중 애니메이션 ${top.filter(ani).length}편 · 예) ${top.filter((m) => m.votes >= 1000).slice(0, 5).map((m) => m.title).join(", ")}`);
}
