// EXAONE이 매긴 힐링 점수(tag-exaone.mjs --reviews의 결과)를 movies.rag.json의 쉬기 점수(dir.rest)에 옮긴다. AI 호출 없음(비용 0).
// 왜: 쉬기는 "조용한 영화"가 아니라 "힐링 테마의 영화"다(12/10 태오). 예전 쉬기 점수는 장르·키워드·문장 유사도로 만들어서
//     조용하지만 쓸쓸한 영화(예: 〈생각의 여름〉 0.73)가 위로 올라왔다. 힐링인지는 영화 내용을 읽고 판정한 점수로 바꾼다.
// 새 쉬기 점수 = 판정 등급의 바닥 + 등급 폭 × 예전 점수. 등급이 순서를 정하고, 예전 점수는 같은 등급 안의 순서만 정한다.
//   3(힐링이 중심)  0.90 ~ 1.00
//   2(힐링 영화)    0.70 ~ 0.85
//   1(약함)         0.25 ~ 0.40
//   0(힐링 아님)    0.00 ~ 0.15
//   판정이 없는 영화는 예전 점수를 쓰되 0.45를 넘지 못한다. 판정받은 힐링 영화(2 이상)보다 앞에 설 수 없게 하려는 것이다.
//   (판정이 없는 영화: 후보에 들지 못한 영화, 또는 EXAONE이 끝내 답하지 못한 영화)
// 판정 요약은 data/curated/movie-heal.exaone.json에 남긴다(깃에 올린다). data/collected는 깃에 없어서, 이 파일이 없으면 다시 만들 수 없다.
// 주의: rescore-dir.mjs·rescore-direction.mjs를 rest로 돌리면 쉬기 점수가 예전 식으로 돌아간다. 그 뒤에는 이 스크립트를 다시 돌린다.
// 실행: node scripts/movies/apply-heal.mjs [--in=data/collected/exaone-heal.jsonl] [--write] [--show=제목,제목]
//   --in이 없으면 data/curated/movie-heal.exaone.json을 읽는다. --write가 없으면 파일을 바꾸지 않고 바뀔 결과만 보여 준다.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? "").slice(name.length + 3);
const write = process.argv.includes("--write");
const RAG = "data/local/movies.rag.json";
const KEEP = "data/curated/movie-heal.exaone.json";

const TIER = { 3: [0.9, 0.1], 2: [0.7, 0.15], 1: [0.25, 0.15], 0: [0, 0.15] };
const UNJUDGED_MAX = 0.45;
const round = (x) => Math.round(x * 100) / 100;
export const healScore = (grade, old) => (grade == null ? Math.min(old, UNJUDGED_MAX) : round(TIER[grade][0] + TIER[grade][1] * old));

// 판정 읽기: 수집 결과(jsonl)가 있으면 그것을, 없으면 깃에 남긴 요약을 쓴다
let judged; // id → { rest, kind }
if (arg("in")) {
  judged = {};
  for (const line of readFileSync(arg("in"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; } // 쓰다가 끊긴 줄은 건너뛴다
    if (Number.isInteger(r?.rest) && r.rest >= 0 && r.rest <= 3) judged[r.id] = { rest: r.rest, kind: r.restKind ?? null };
  }
} else {
  if (!existsSync(KEEP)) throw new Error(`${KEEP}가 없습니다. --in=수집 결과 파일을 알려 주세요`);
  judged = Object.fromEntries(Object.entries(JSON.parse(readFileSync(KEEP, "utf8")).heal).map(([id, [rest, kind]]) => [id, { rest, kind }]));
}

const rag = JSON.parse(readFileSync(RAG, "utf8"));
// 예전 점수는 처음 한 번만 떠 둔다(restOld). 다시 돌려도 같은 값이 나오게 하려는 것이다
const oldOf = (m) => m.restOld ?? m.dir?.rest ?? 0;
const before = rag.movies.map((m) => m.dir?.rest ?? 0);
const after = rag.movies.map((m) => (m.dir ? healScore(judged[m.id]?.rest, oldOf(m)) : 0));

const count = (g) => Object.values(judged).filter((j) => j.rest === g).length;
console.log(`판정 ${Object.keys(judged).length}편 (3점 ${count(3)}, 2점 ${count(2)}, 1점 ${count(1)}, 0점 ${count(0)}) · 영화 ${rag.movies.length}편`);
console.log(`쉬기 0.7 이상: ${before.filter((x) => x >= 0.7).length}편 → ${after.filter((x) => x >= 0.7).length}편`);
const top = (scores) => rag.movies.map((m, i) => ({ m, s: scores[i] })).filter((x) => (x.m.votes ?? 0) >= 1500).sort((a, b) => b.s - a.s).slice(0, 25).map((x) => `${x.m.title}(${x.s})`).join(", ");
console.log(`전 위쪽: ${top(before)}`);
console.log(`후 위쪽: ${top(after)}`);
for (const t of arg("show").split(",").filter(Boolean)) {
  const i = rag.movies.findIndex((m) => m.title === t);
  console.log(i < 0 ? `${t}: 없음` : `${t}: 판정 ${judged[rag.movies[i].id]?.rest ?? "없음"} · 전 ${before[i]} → 후 ${after[i]}`);
}

if (write) {
  rag.movies.forEach((m, i) => {
    if (!m.dir) return;
    if (m.restOld == null) m.restOld = m.dir.rest ?? 0;
    m.dir.rest = after[i];
  });
  writeFileSync(RAG, JSON.stringify(rag));
  if (arg("in")) {
    const heal = Object.fromEntries(Object.entries(judged).map(([id, j]) => [id, [j.rest, j.kind]]));
    writeFileSync(KEEP, JSON.stringify({ source: "EXAONE 힐링 판정 (사람 확인 전). scripts/movies/tag-exaone.mjs --reviews", at: new Date().toISOString().slice(0, 10), count: Object.keys(heal).length, heal }));
  }
  console.log(`\n${RAG}에 썼습니다`);
} else console.log("\n미리 보기만 했습니다. 파일에 쓰려면 --write를 붙이세요");
