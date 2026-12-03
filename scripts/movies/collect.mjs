// 추천 엔진(lib/server/localEngine.ts)이 찾을 영화를 TMDB에서 모은다. 목표는 2만 편 이상.
// 예전 movie_film-v0의 scripts/collect-movies.mjs를 이어받았다. 기준은 같고(성인물 제외, 포스터·한글 줄거리 30자 이상),
// 넓힌 점: 장르·나라별 묶음 대신 "연도마다 평가 수 하한 이상 전부"를 모은다(TMDB discover는 한 번에 500쪽까지라 연도로 나눈다).
//
// 사용: node --env-file=<.env.local 경로> scripts/movies/collect.mjs [--min-votes 50]
//   1단계 목록: data/collected/list.json      (연도별 discover 결과. 이미 있으면 건너뜀)
//   2단계 상세: data/collected/details.jsonl  (한 줄에 한 편. 끊겨도 다시 돌리면 적은 영화는 건너뜀)
//   결과:      data/collected/movies.json     (embed.mjs·classify.mjs가 읽는다)
// 키 값은 출력하지 않는다.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const KEY = (process.env.TMDB_API_KEY ?? process.env.TMDB_ACCESS_TOKEN ?? "").trim();
if (!KEY) {
  console.error("TMDB 키: 없음");
  process.exit(1);
}
console.log("TMDB 키: 있음");
const V4 = KEY.length > 40; // v4 읽기 토큰(JWT)과 v3 키(32자) 둘 다 받는다
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const MIN_VOTES = Number(arg("min-votes", 50)); // 전체 영화의 평가 수 하한 (예전: 장르별 '많이 본 순' 상위 몇 쪽)
const KO_MIN_VOTES = 8; // 한국 영화는 예전과 같이 8 이상 (전체 순위에서 밀리므로 따로)
const JA_MIN_VOTES = 15; // 일본 영화도 예전과 같이 15 이상
const LIST_MIN = Math.min(MIN_VOTES, 30); // 목록은 넉넉히 받아 두고, 상세는 하한 이상만 부른다
const YEAR_FROM = 1920;
const YEAR_TO = new Date().getFullYear();
const DIR = "data/collected";
mkdirSync(DIR, { recursive: true });

async function tmdb(path, params = {}) {
  const qs = new URLSearchParams({ language: "ko-KR", ...params, ...(V4 ? {} : { api_key: KEY }) });
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`https://api.themoviedb.org/3${path}?${qs}`, {
      headers: V4 ? { Authorization: `Bearer ${KEY}` } : {},
      signal: AbortSignal.timeout(20000),
    }).catch(() => null);
    if (res?.ok) return res.json();
    if (res && res.status !== 429 && res.status < 500) throw new Error(`TMDB ${path} ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
  throw new Error(`TMDB ${path} 재시도 초과`);
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i).catch((e) => (console.error(String(e.message ?? e)), null));
      }
    }),
  );
  return out;
}

// discover 한 묶음을 끝 쪽까지 받는다
async function discoverAll(params) {
  const first = await tmdb("/discover/movie", { ...params, include_adult: "false", sort_by: "vote_count.desc", page: "1" });
  const pages = Math.min(first.total_pages ?? 1, 500);
  const rest = await pool(Array.from({ length: pages - 1 }, (_, i) => i + 2), 6, (p) =>
    tmdb("/discover/movie", { ...params, include_adult: "false", sort_by: "vote_count.desc", page: String(p) }),
  );
  if ((first.total_pages ?? 0) > 500) console.log(`  ! 500쪽 넘음: ${JSON.stringify(params)}`);
  return [first, ...rest].flatMap((p) => p?.results ?? []);
}

// ── 1단계: 목록 ──
const LIST = `${DIR}/list.json`;
let list;
if (existsSync(LIST)) {
  list = JSON.parse(readFileSync(LIST, "utf8"));
  console.log(`목록 재사용: ${Object.keys(list.items).length}편 (하한 ${list.listMin})`);
} else {
  const items = {}; // id → { votes, lang, ok(포스터·한글 줄거리), src }
  const add = (rs, src) => {
    for (const m of rs) {
      if (items[m.id] || m.adult) continue;
      items[m.id] = {
        votes: m.vote_count ?? 0,
        lang: m.original_language,
        ok: Boolean(m.poster_path) && (m.overview ?? "").trim().length >= 30,
        src,
      };
    }
  };
  for (let y = YEAR_TO; y >= YEAR_FROM; y--) {
    const rs = await discoverAll({ primary_release_year: String(y), "vote_count.gte": String(LIST_MIN) });
    add(rs, "연도별");
    if (y % 10 === 0) console.log(`  ${y}년까지 ${Object.keys(items).length}편`);
  }
  // 1920년 이전 개봉작
  add(await discoverAll({ "primary_release_date.lte": `${YEAR_FROM - 1}-12-31`, "vote_count.gte": String(LIST_MIN) }), "연도별");
  for (const [lang, min] of [["ko", KO_MIN_VOTES], ["ja", JA_MIN_VOTES]]) {
    for (let d = 1920; d <= YEAR_TO; d += 10) {
      const rs = await discoverAll({
        with_original_language: lang,
        "vote_count.gte": String(min),
        "primary_release_date.gte": `${d}-01-01`,
        "primary_release_date.lte": `${d + 9}-12-31`,
      });
      add(rs, lang === "ko" ? "한국 영화" : "일본 영화");
    }
  }
  // 사람이 고른 영화
  const mustHave = JSON.parse(readFileSync("data/curated/must-have.json", "utf8")).movies;
  const missing = [];
  for (const want of mustHave) {
    const found = await tmdb("/search/movie", { query: want.query, year: String(want.year) }).catch(() => null);
    const hit = found?.results?.find((m) => m.poster_path);
    if (!hit) missing.push(want.memo ?? want.query);
    else if (!items[hit.id]) items[hit.id] = { votes: hit.vote_count ?? 0, lang: hit.original_language, ok: true, src: "직접 고른 영화" };
    else items[hit.id].src = "직접 고른 영화";
  }
  if (missing.length) console.log(`직접 고른 영화 중 못 찾음: ${missing.join(", ")}`);
  list = { listMin: LIST_MIN, at: new Date().toISOString().slice(0, 10), items };
  writeFileSync(LIST, JSON.stringify(list));
  console.log(`목록 저장: ${Object.keys(items).length}편`);
}

// 한국 OTT에 있는 영화는 평가 수·한글 줄거리와 상관없이 모두 넣는다(12/2 태오: 고른 OTT에 있는 영화를 빠짐없이 후보로).
// 목록: scripts/collect-ott-catalog.mjs(TMDB, 5곳) · 쿠팡플레이는 scripts/match-coupang.mjs가 맞춘 TMDB id
for (const file of ["data/local/ott-catalog.json", "data/local/coupang-matched.json"]) {
  if (!existsSync(file)) continue;
  const ids = Object.keys(JSON.parse(readFileSync(file, "utf8")).movies);
  for (const id of ids) {
    const cur = list.items[id];
    if (!cur) list.items[id] = { votes: 0, lang: null, ok: true, src: "OTT" };
    else if (cur.src !== "직접 고른 영화") Object.assign(cur, { ok: true, src: "OTT" });
  }
  console.log(`OTT 목록 ${file}: ${ids.length}편`);
}

// 하한별로 몇 편이 되는지 (기준을 고르는 근거로 남긴다)
const entries = Object.entries(list.items);
const keep = (x, min) => x.src === "직접 고른 영화" || x.src === "OTT" ||(x.lang === "ko" ? x.votes >= KO_MIN_VOTES : x.lang === "ja" ? x.votes >= Math.min(JA_MIN_VOTES, min) : x.votes >= min);
for (const min of [30, 50, 80, 100, 150, 200]) {
  const all = entries.filter(([, x]) => keep(x, min));
  console.log(`  하한 ${min}: 후보 ${all.length}편 → 포스터·한글 줄거리 있음 ${all.filter(([, x]) => x.ok).length}편`);
}

// ── 2단계: 상세 (키워드·등급·태그라인·상영 시간) ──
const DETAILS = `${DIR}/details.jsonl`;
const have = new Set(existsSync(DETAILS) ? readFileSync(DETAILS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);
const want = entries.filter(([, x]) => x.ok && keep(x, MIN_VOTES)).map(([id]) => Number(id));
const todo = want.filter((id) => !have.has(id));
console.log(`상세: 대상 ${want.length}편, 이미 받음 ${want.length - todo.length}편, 이번에 ${todo.length}편 (하한 ${MIN_VOTES})`);
let done = 0;
await pool(todo, 10, async (id) => {
  const d = await tmdb(`/movie/${id}`, { append_to_response: "keywords,release_dates,translations" });
  appendFileSync(DETAILS, JSON.stringify(slim(d)) + "\n");
  if (++done % 1000 === 0) console.log(`  상세 ${done}/${todo.length}`);
});

function slim(d) {
  return {
    id: d.id,
    adult: d.adult,
    title: d.title,
    original_title: d.original_title,
    release_date: d.release_date,
    original_language: d.original_language,
    origin_country: d.origin_country ?? [],
    genres: (d.genres ?? []).map((g) => g.name),
    keywords: (d.keywords?.keywords ?? []).map((k) => k.name),
    tagline: d.tagline ?? "",
    overview: d.overview ?? "",
    // 한글 줄거리가 없는 OTT 영화는 영어 줄거리로 검색용 글을 만든다(화면에는 쓰지 않는다)
    overview_en: d.overview ? "" : (d.translations?.translations ?? []).find((t) => t.iso_639_1 === "en")?.data?.overview ?? "",
    runtime: d.runtime || null,
    poster_path: d.poster_path,
    backdrop_path: d.backdrop_path,
    vote_average: d.vote_average ?? 0,
    vote_count: d.vote_count ?? 0,
    release_dates: (d.release_dates?.results ?? [])
      .filter((r) => ["KR", "US", "JP", "GB", "DE"].includes(r.iso_3166_1))
      .map((r) => ({ c: r.iso_3166_1, cert: r.release_dates.map((x) => (x.certification ?? "").trim()).find(Boolean) ?? "" })),
  };
}

// ── 결과: movies.json ──
const forcedAdult = new Set(JSON.parse(readFileSync("data/curated/adult.json", "utf8")).ids.map((x) => x.id));
const wantSet = new Set(want);
const rows = new Map();
for (const l of readFileSync(DETAILS, "utf8").split("\n")) if (l) rows.set(JSON.parse(l).id, JSON.parse(l));
const certOf = (d, c) => d.release_dates.find((r) => r.c === c)?.cert ?? "";
const movies = [...rows.values()]
  .filter((d) => wantSet.has(d.id) && !d.adult && d.poster_path && (d.overview.trim().length >= 30 || list.items[d.id]?.src === "OTT"))
  .map((d) => {
    const kr = certOf(d, "KR");
    const krAdult = /^(18|19)/.test(kr) || /청소년|restricted/i.test(kr);
    const abroadAdult = !kr && (certOf(d, "US") === "NC-17" || certOf(d, "JP") === "R18+" || certOf(d, "GB") === "18" || certOf(d, "DE") === "18");
    return {
      id: d.id,
      title: d.title,
      originalTitle: d.original_title,
      year: d.release_date ? Number(d.release_date.slice(0, 4)) : null,
      language: d.original_language,
      genres: d.genres,
      keywords: d.keywords.slice(0, 15),
      tagline: d.tagline.trim(),
      overview: d.overview.trim(),
      ...(d.overview_en ? { overviewEn: d.overview_en.trim() } : {}),
      runtime: d.runtime,
      posterPath: d.poster_path,
      backdropPath: d.backdrop_path,
      voteAverage: Math.round(d.vote_average * 10) / 10,
      voteCount: d.vote_count,
      certification: kr || null,
      adult: forcedAdult.has(d.id) || krAdult || abroadAdult,
      source: list.items[d.id]?.src ?? "연도별",
    };
  })
  .sort((a, b) => b.voteCount - a.voteCount);

writeFileSync(
  `${DIR}/movies.json`,
  JSON.stringify({ source: "TMDB", collectedAt: new Date().toISOString().slice(0, 10), minVotes: MIN_VOTES, count: movies.length, movies }),
);
const by = (f) => movies.reduce((acc, m) => ((acc[f(m)] = (acc[f(m)] ?? 0) + 1), acc), {});
console.log(`저장: ${movies.length}편 → ${DIR}/movies.json`);
console.log("묶음별:", by((m) => m.source));
console.log("언어 상위:", Object.entries(by((m) => m.language)).sort((a, b) => b[1] - a[1]).slice(0, 8));
console.log("청소년 관람불가:", movies.filter((m) => m.adult).length, "/ 한국 등급 없음:", movies.filter((m) => !m.certification).length, "/ 키워드 없음:", movies.filter((m) => !m.keywords.length).length);
