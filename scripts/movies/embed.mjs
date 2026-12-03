// 모은 영화를 검색용 벡터로 바꾸고, 엔진이 읽는 파일 하나로 묶는다.
// 예전 movie_film-v0의 scripts/embed-movies.mjs와 같은 글(제목·장르·한 줄 소개·줄거리·키워드)과 같은 모델·차원을 쓴다.
//
// 사용: node --env-file=<.env.local 경로> scripts/movies/embed.mjs [--seed <예전 movies.rag.json>] [--dry]
//   --seed  예전 파일에 이미 있는 영화의 벡터를 그대로 가져온다 (같은 글·모델·차원으로 만든 것이라 다시 돈을 쓰지 않는다)
//   --dry   OpenAI를 부르지 않고, 새로 만들 편수와 예상 토큰·비용만 출력한다
// 진행분: data/collected/vectors.jsonl (끊겨도 다시 돌리면 이어서 한다)
// 결과:   data/local/movies.rag.json (lib/server/localEngine.ts가 읽는 형식), data/local/movies.meta.json
// 키 값은 출력하지 않는다.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { ANCHORS, DIRECTIONS, classify } from "./classify.mjs";
import { packVectors } from "./vecfile.mjs";

const MODEL = "text-embedding-3-large"; // 엔진의 MODEL·DIMS와 같아야 한다
const DIMS = 512;
const PRICE_PER_M = 0.13; // 달러 / 100만 토큰 (text-embedding-3-large 공개 가격 기준, 바뀌었을 수 있음)
const OVERVIEW_KEEP = 280; // 결과 파일에 남기는 줄거리 길이 (예전과 같음. 엔진은 220자까지 쓴다)

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const DRY = args.includes("--dry");
const CACHE = "data/collected/vectors.jsonl";

const collected = JSON.parse(readFileSync("data/collected/movies.json", "utf8"));
const movies = collected.movies;
const notCozy = new Set(JSON.parse(readFileSync("data/curated/not-cozy.json", "utf8")).ids.map((x) => x.id));
const exaone = JSON.parse(readFileSync("data/curated/movie-themes.exaone.json", "utf8")).themes;

const toText = (m) =>
  [
    `${m.title} (${m.originalTitle}${m.year ? `, ${m.year}` : ""})`,
    m.genres.length ? `장르: ${m.genres.join(", ")}` : "",
    m.language === "ko" ? "한국 영화" : m.language === "ja" ? "일본 영화" : "",
    m.tagline ? `한 줄 소개: ${m.tagline}` : "",
    `줄거리: ${(m.overview || m.overviewEn || "").slice(0, 600)}`,
    m.keywords.length ? `키워드: ${m.keywords.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    // 예전 파일은 LangChain이 줄바꿈을 공백으로 바꿔 임베딩했다. 같은 글로 맞춰야 예전 벡터와 새 벡터가 어긋나지 않는다 (5편 비교: 유사도 1.0000)
    .replace(/\n/g, " ");

const normalize = (v) => {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Float32Array.from(v, (x) => x / n);
};
const enc = (f32) => Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength).toString("base64");
const dec = (b64) => {
  const b = Buffer.from(b64, "base64");
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

// 진행분 읽기
mkdirSync("data/collected", { recursive: true });
const vecs = new Map();
// 글 모양이 다른 옛 진행분(fmt 없음)은 쓰지 않는다
const okLine = (r) => r.from === "seed" || r.fmt === "space";
if (existsSync(CACHE)) for (const l of readFileSync(CACHE, "utf8").split("\n")) if (l) { const r = JSON.parse(l); if (okLine(r)) vecs.set(r.id, r.v); }

// 예전 파일에서 가져오기
const seed = arg("seed");
if (seed) {
  const old = JSON.parse(readFileSync(seed, "utf8"));
  if (old.model !== MODEL || old.dims !== DIMS) throw new Error("예전 파일의 모델·차원이 다릅니다");
  const all = dec(old.vectors);
  const want = new Set(movies.map((m) => m.id));
  let got = 0;
  old.movies.forEach((m, i) => {
    if (!want.has(m.id) || vecs.has(m.id)) return;
    const v = enc(normalize(all.subarray(i * DIMS, (i + 1) * DIMS)));
    vecs.set(m.id, v);
    appendFileSync(CACHE, JSON.stringify({ id: m.id, v, from: "seed" }) + "\n");
    got++;
  });
  console.log(`예전 파일에서 가져온 벡터: ${got}편`);
}

const todo = movies.filter((m) => !vecs.has(m.id));
const chars = todo.reduce((s, m) => s + toText(m).length, 0);
// 한글은 대개 한 글자가 토큰 1개 안팎이라 글자 수를 그대로 토큰 수로 잡는다 (넉넉한 쪽)
console.log(`전체 ${movies.length}편 · 벡터 있음 ${movies.length - todo.length}편 · 새로 만들 것 ${todo.length}편`);
console.log(`예상: 약 ${(chars / 1e6).toFixed(2)}백만 토큰 이하 → 약 $${((chars / 1e6) * PRICE_PER_M).toFixed(2)} 이하`);

if (!DRY && todo.length) {
  if (!process.env.OPENAI_API_KEY) {
    console.error("OpenAI 키: 없음");
    process.exit(1);
  }
  console.log("OpenAI 키: 있음");
  let usedTokens = 0;
  let done = 0;
  const batches = [];
  for (let i = 0; i < todo.length; i += 100) batches.push(todo.slice(i, i + 100));
  let next = 0;
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      while (next < batches.length) {
        const batch = batches[next++];
        for (let attempt = 0; ; attempt++) {
          const res = await fetch("https://api.openai.com/v1/embeddings", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
            body: JSON.stringify({ model: MODEL, dimensions: DIMS, input: batch.map(toText) }),
            signal: AbortSignal.timeout(60000),
          }).catch(() => null);
          if (res?.ok) {
            const j = await res.json();
            usedTokens += j.usage?.total_tokens ?? 0;
            const lines = j.data.map((d) => JSON.stringify({ id: batch[d.index].id, v: enc(normalize(d.embedding)), fmt: "space" })).join("\n");
            appendFileSync(CACHE, lines + "\n");
            for (const d of j.data) vecs.set(batch[d.index].id, true);
            break;
          }
          const status = res?.status ?? "network";
          const body = res ? await res.text().catch(() => "") : "";
          // 잔액 부족은 기다려도 풀리지 않으니 바로 멈춘다. 한도(429)는 분당 토큰 제한이라 기다리면 풀린다
          if (status === 401 || status === 402 || /insufficient_quota/.test(body) || attempt >= 12) throw new Error(`OpenAI 임베딩 실패 (${status})`);
          const wait = Number(res?.headers.get("retry-after")) * 1000 || Math.min(60000, 5000 * (attempt + 1));
          await new Promise((r) => setTimeout(r, wait));
        }
        done += batch.length;
        if (done % 2000 < 100) console.log(`  ${done}/${todo.length} · 쓴 토큰 ${usedTokens}`);
      }
    }),
  );
  console.log(`임베딩 끝: 쓴 토큰 ${usedTokens} → 약 $${((usedTokens / 1e6) * PRICE_PER_M).toFixed(3)}`);
}
if (DRY) process.exit(0);

// ── 묶기 ──
const final = new Map();
for (const l of readFileSync(CACHE, "utf8").split("\n")) if (l) { const r = JSON.parse(l); if (okLine(r)) final.set(r.id, r.v); }
const ready = movies.filter((m) => final.has(m.id));
if (ready.length < movies.length) console.log(`! 벡터가 없는 영화 ${movies.length - ready.length}편은 뺀다`);
const flat = new Float32Array(ready.length * DIMS);
ready.forEach((m, i) => flat.set(dec(final.get(m.id)), i * DIMS));

// ── 분류: 규칙 점수 0.5 + 기준 문장 유사도(방향 안 백분위) 0.5 ──
const anchorList = Object.entries(ANCHORS).flatMap(([dir, ss]) => ss.map((s) => ({ dir, s })));
const ar = await fetch("https://api.openai.com/v1/embeddings", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
  body: JSON.stringify({ model: MODEL, dimensions: DIMS, input: anchorList.map((a) => a.s) }),
});
if (!ar.ok) throw new Error(`기준 문장 임베딩 실패 (${ar.status})`);
const aj = await ar.json();
console.log(`기준 문장 ${anchorList.length}개 임베딩: 토큰 ${aj.usage?.total_tokens}`);
const anchorVecs = aj.data.map((d) => normalize(d.embedding));
const sims = Object.fromEntries(DIRECTIONS.map((d) => [d, new Float32Array(ready.length)]));
for (let i = 0; i < ready.length; i++) {
  const v = flat.subarray(i * DIMS, (i + 1) * DIMS);
  for (const d of DIRECTIONS) sims[d][i] = -1;
  anchorList.forEach((a, k) => {
    let dot = 0;
    const av = anchorVecs[k];
    for (let j = 0; j < DIMS; j++) dot += v[j] * av[j];
    if (dot > sims[a.dir][i]) sims[a.dir][i] = dot;
  });
}
const pct = {};
for (const d of DIRECTIONS) {
  const order = [...sims[d].keys()].sort((a, b) => sims[d][a] - sims[d][b]);
  pct[d] = new Float32Array(ready.length);
  order.forEach((idx, r) => (pct[d][idx] = r / (ready.length - 1)));
}
const tags = ready.map((m, i) => {
  const { rule, avoidFrom, weightLabel, ...t } = classify(m, exaone[m.id] ?? []);
  void avoidFrom;
  void weightLabel;
  const dir = Object.fromEntries(DIRECTIONS.map((d) => [d, Math.round((0.5 * rule[d] + 0.5 * pct[d][i]) * 100) / 100]));
  return { ...t, dir };
});

// 보고서: 분포와 방향마다 위쪽 10편 (사람이 읽고 확인하는 용도)
const lines = [`# 영화 분류 보고 (${new Date().toISOString().slice(0, 10)}, ${ready.length}편)`, ""];
const hist = (f) => {
  const c = {};
  for (const t of tags) for (const x of [].concat(f(t))) c[x] = (c[x] ?? 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ");
};
lines.push(`- 무게: 0~0.33 ${tags.filter((t) => t.weight < 0.34).length} · 0.34~0.66 ${tags.filter((t) => t.weight >= 0.34 && t.weight < 0.67).length} · 0.67~1 ${tags.filter((t) => t.weight >= 0.67).length}`);
lines.push(`- 분위기(전체): ${hist((t) => t.moods)}`);
lines.push(`- 피할 소재: ${hist((t) => t.avoid)} · 없음 ${tags.filter((t) => !t.avoid.length).length}`);
lines.push(`- 가장 높은 방향: ${hist((t) => DIRECTIONS.reduce((a, b) => (t.dir[b] > t.dir[a] ? b : a)))}`);
lines.push("", "| 방향 | 0.7 이상 | 0.5 이상 | 평균 |", "|---|---|---|---|");
for (const d of DIRECTIONS) {
  const vs = tags.map((t) => t.dir[d]);
  lines.push(`| ${d} | ${vs.filter((v) => v >= 0.7).length} | ${vs.filter((v) => v >= 0.5).length} | ${(vs.reduce((a, b) => a + b, 0) / vs.length).toFixed(2)} |`);
}
for (const d of DIRECTIONS) {
  // 평가 수 1000 이상 중 위쪽 10편 (모르는 영화만 나오면 사람이 확인하기 어려워서)
  const top = ready.map((m, i) => ({ m, s: tags[i].dir[d] })).filter((x) => x.m.voteCount >= 1000).sort((a, b) => b.s - a.s).slice(0, 10);
  lines.push("", `## ${d} 위쪽 10편 (평가 1,000 이상)`, top.map((x) => `${x.m.title}(${x.m.year}) ${x.s}`).join(" · "));
}
writeFileSync("data/collected/report.md", lines.join("\n"));
console.log(lines.slice(0, 18).join("\n"));

const out = {
  source: "TMDB",
  collectedAt: collected.collectedAt,
  embeddedAt: new Date().toISOString().slice(0, 10),
  model: MODEL,
  dims: DIMS,
  count: ready.length,
  movies: ready.map((m, i) => ({
    id: m.id,
    title: m.title,
    originalTitle: m.originalTitle,
    year: m.year,
    language: m.language,
    genres: m.genres,
    tagline: m.tagline,
    overview: m.overview.slice(0, OVERVIEW_KEEP),
    votes: m.voteCount,
    posterPath: m.posterPath,
    voteAverage: m.voteAverage,
    ...(m.runtime ? { runtime: m.runtime } : {}),
    ...(notCozy.has(m.id) ? { notCozy: true } : {}),
    ...(m.adult ? { adult: true } : {}),
    ...(!m.adult && !m.certification ? { unrated: true } : {}),
    // 분류 (scripts/movies/classify.mjs 규칙 + 기준 문장 유사도). weight 0 가벼움~1 무거움, dir 방향별 0~1
    ...tags[i],
  })),
  // 벡터는 따로 담는다(vecfile.mjs). 한 파일에 base64로 넣으면 GitHub 파일 한도(100MB)를 넘는다
  vectorsFile: "movies.vec.bin",
  vectorFormat: "int8-scaled",
};
mkdirSync("data/local", { recursive: true });
writeFileSync("data/local/movies.vec.bin", packVectors(flat, ready.length, DIMS));
writeFileSync("data/local/movies.rag.json", JSON.stringify(out));
writeFileSync("data/local/movies.meta.json", JSON.stringify({ source: out.source, collectedAt: out.collectedAt, count: out.count }));
console.log(`저장: data/local/movies.rag.json · ${out.count}편 × ${DIMS}차원`);
