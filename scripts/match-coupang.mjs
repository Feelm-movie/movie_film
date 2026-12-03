// 쿠팡플레이 작품(collect-coupang.mjs 결과)을 TMDB 영화와 맞춘다.
// 대상: 영화(MOVIE) 중 구독으로 볼 수 있고(SVOD) 노출 종료일이 지나지 않은 작품만. 대여·구매 전용(TVOD)은 맞추지 않는다.
// 매번 처음부터 다시 맞춘다(구독·대여 상태가 바뀔 수 있어서). 결과 표에 노출 종료일(expires)을 같이 적는다.
// 맞추는 법: 제목에서 "(더빙)"·"(자막)"·"(2008)" 같은 꼬리를 떼고 TMDB 검색 → 제목이 같고 개봉 연도가 1년 안인 영화.
// 그런 영화가 여럿이거나 제목만 비슷하면 감독 이름(쿠팡플레이 페이지의 감독 ↔ TMDB 감독)으로 가린다.
// 확실하지 않은 것은 맞추지 않는다(엉뚱한 영화에 쿠팡플레이 버튼이 붙는 것보다 빠지는 편이 낫다).
// 실행: node --env-file=.env.local scripts/match-coupang.mjs   (중간에 멈춰도 다시 돌리면 이어서 한다)
// 결과: data/local/coupang-matched.json — { matchedAt, movies: { tmdbId: { cp, title, expires } }, unmatched: { cp: 이유 } }
import { readFileSync, writeFileSync } from "node:fs";

const KEY = process.env.TMDB_API_KEY || process.env.TMDB_ACCESS_TOKEN || "";
if (!KEY) throw new Error("TMDB 키가 없습니다");
const bearer = KEY.startsWith("eyJ");
const RAW = "data/local/coupang-catalog.json";
const OUT = "data/local/coupang-matched.json";

async function get(p, q = {}, tries = 4) {
  const u = new URL(`https://api.themoviedb.org/3${p}`);
  if (!bearer) u.searchParams.set("api_key", KEY);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, String(v));
  const res = await fetch(u, { headers: bearer ? { authorization: `Bearer ${KEY}` } : {} }).catch(() => null);
  if (res?.ok) return res.json();
  if (tries > 1 && (!res || res.status === 429 || res.status >= 500)) {
    await new Promise((r) => setTimeout(r, 1500));
    return get(p, q, tries - 1);
  }
  return null;
}

// 비교용 제목: 꼬리표·공백·문장부호를 뗀다
const clean = (t) =>
  t
    .replace(/\([^)]*(더빙|자막|감독판|확장판|리마스터|무삭제|\d{4})[^)]*\)/g, "")
    .replace(/^극장판\s+/, "")
    .replace(/\s*(더빙|자막)판?\s*$/, "")
    .trim();
const norm = (t) => (t ?? "").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

const directorsCache = new Map();
async function directorsOf(id) {
  if (directorsCache.has(id)) return directorsCache.get(id);
  const c = await get(`/movie/${id}/credits`, { language: "ko-KR" });
  const names = (c?.crew ?? []).filter((x) => x.job === "Director").flatMap((x) => [x.name, x.original_name]).map(norm);
  directorsCache.set(id, names);
  return names;
}

async function match(item) {
  const title = clean(item.title ?? "");
  if (!title) return { fail: "제목 없음" };
  const year = item.year;
  const results = [];
  for (const q of year ? [{ query: title, year }, { query: title }] : [{ query: title }]) {
    const r = await get("/search/movie", { language: "ko-KR", include_adult: "false", ...q });
    for (const m of r?.results ?? []) if (!results.some((x) => x.id === m.id)) results.push(m);
    if (results.length) break;
  }
  if (!results.length) return { fail: "TMDB 검색 결과 없음" };
  const yearOk = (m) => !year || !m.release_date || Math.abs(Number(m.release_date.slice(0, 4)) - year) <= 1;
  const same = results.filter((m) => (norm(m.title) === norm(title) || norm(m.original_title) === norm(title)) && yearOk(m));
  const wantDir = (item.directors ?? []).map(norm).filter(Boolean);

  // 쿠팡플레이는 감독을 한글로, TMDB는 외국 감독을 대개 영어로 적는다. TMDB 쪽에도 한글 이름이 있을 때만 비교할 수 있다
  const hangul = /[가-힣]/;
  const comparable = (dirs) => wantDir.length > 0 && wantDir.some((d) => hangul.test(d)) && dirs.some((d) => hangul.test(d));
  const byDirector = async (list) => {
    const hits = [];
    for (const m of list.slice(0, 5)) {
      const dirs = await directorsOf(m.id);
      if (comparable(dirs) && dirs.some((d) => wantDir.includes(d))) hits.push(m);
    }
    return hits;
  };

  if (same.length === 1) {
    // 제목·연도가 하나로 맞아도, 감독을 비교할 수 있는데 어긋나면 맞추지 않는다
    const dirs = await directorsOf(same[0].id);
    // 한글 표기가 조금 달라 감독이 어긋나 보일 수 있다(예: 빈터베르/빈터베르그). 그때는 상영 시간이 맞으면 같은 영화로 본다
    if (comparable(dirs) && !dirs.some((d) => wantDir.includes(d))) {
      const rt = await runtimeOf(same[0].id);
      if (!item.runtime || !rt || Math.abs(rt - item.runtime) > 3) return { fail: "감독 다름" };
    }
    return { id: same[0].id, title: same[0].title };
  }
  // 상영 시간이 3분 안으로 같은 영화 (쿠팡플레이 display_runtime ↔ TMDB runtime)
  const byRuntime = async (list) => {
    if (!item.runtime) return [];
    const hits = [];
    for (const m of list.slice(0, 5)) if (Math.abs(((await runtimeOf(m.id)) ?? -99) - item.runtime) <= 3) hits.push(m);
    return hits;
  };
  const one = async (list, fail) => {
    for (const how of [byDirector, byRuntime]) {
      const hits = await how(list);
      if (hits.length === 1) return { id: hits[0].id, title: hits[0].title };
    }
    return { fail };
  };

  if (same.length > 1) return one(same, `같은 제목 ${same.length}편`);
  // 제목이 조금 다른 경우(부제·띄어쓰기 등): 연도가 맞는 위쪽 결과 중 감독이나 상영 시간이 맞는 영화 하나만
  return one(results.filter(yearOk), "제목 다름");
}

const runtimeCache = new Map();
async function runtimeOf(id) {
  if (!runtimeCache.has(id)) runtimeCache.set(id, (await get(`/movie/${id}`))?.runtime || null);
  return runtimeCache.get(id);
}

const catalog = JSON.parse(readFileSync(RAW, "utf8"));
const gone = new Set(Object.entries(catalog.pages).filter(([, p]) => p.status === 404).map(([id]) => id));
const live = (it) => !it.expires || Date.parse(it.expires) > Date.now();
const movies = Object.entries(catalog.titles).filter(([cp, it]) => it.as === "MOVIE" && !gone.has(cp));
const todo = movies.filter(([, it]) => it.availability === "SVOD" && live(it));
console.log(`쿠팡플레이 영화 ${movies.length}편 중 구독으로 볼 수 있는 영화 ${todo.length}편을 맞춘다 (대여·구매 전용 ${movies.filter(([, it]) => it.availability === "TVOD").length}편 제외)`);
const prev = { movies: {}, unmatched: {} };

const save = () => writeFileSync(OUT, JSON.stringify({ matchedAt: new Date().toISOString(), ...prev }));
let next = 0, n = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < todo.length) {
      const [cp, it] = todo[next++];
      const r = await match(it).catch((e) => ({ fail: `오류 ${e.message}` }));
      if (r.id) prev.movies[r.id] ??= { cp, title: r.title, expires: it.expires ?? null };
      else prev.unmatched[cp] = `${r.fail} · ${it.title} (${it.year ?? "?"})`;
      if (++n % 500 === 0) { save(); console.log(`  ${n}/${todo.length}`); }
    }
  }),
);
save();
const fails = {};
for (const v of Object.values(prev.unmatched)) { const k = v.split(" · ")[0]; fails[k] = (fails[k] ?? 0) + 1; }
console.log(`맞춤 ${Object.keys(prev.movies).length}편 · 못 맞춤 ${Object.keys(prev.unmatched).length}편`, fails);
