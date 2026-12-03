// 벡터를 base64로 담은 예전 movies.rag.json을 새 형식(movies.rag.json + movies.vec.bin)으로 바꾼다. 한 번만 쓴다.
// 바꾸기 전후 검색 결과가 얼마나 같은지도 잰다(무작위 영화 200편을 질문 삼아 위쪽 30편이 겹치는 비율).
import { readFileSync, writeFileSync } from "node:fs";
import { packVectors, unpackVectors } from "./vecfile.mjs";

const RAG = "data/local/movies.rag.json";
const d = JSON.parse(readFileSync(RAG, "utf8"));
if (!d.vectors) throw new Error("이미 새 형식입니다");
const b = Buffer.from(d.vectors, "base64");
const flat = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const n = d.movies.length, D = d.dims;
const packed = packVectors(flat, n, D);
const back = unpackVectors(packed, n, D);

const top = (vecs, qi, k) => {
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) { let x = 0; for (let j = 0; j < D; j++) x += flat[qi * D + j] * vecs[i * D + j]; s[i] = x; }
  return [...s.keys()].sort((a, c) => s[c] - s[a]).slice(0, k);
};
let same = 0;
const TRIALS = 200;
for (let t = 0; t < TRIALS; t++) {
  const qi = Math.floor(Math.random() * n);
  const a = new Set(top(flat, qi, 30));
  same += top(back, qi, 30).filter((x) => a.has(x)).length / 30;
}
console.log(`위쪽 30편 겹침: 평균 ${((100 * same) / TRIALS).toFixed(1)}%`);

delete d.vectors;
d.vectorsFile = "movies.vec.bin";
d.vectorFormat = "int8-scaled";
writeFileSync("data/local/movies.vec.bin", packed);
writeFileSync(RAG, JSON.stringify(d));
console.log(`저장: ${RAG} ${(JSON.stringify(d).length / 1e6).toFixed(1)}MB · movies.vec.bin ${(packed.length / 1e6).toFixed(1)}MB`);
