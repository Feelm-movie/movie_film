// 한국 OTT 5곳(넷플릭스·티빙·디즈니+·웨이브·왓챠)에 있는 영화 전체 목록을 TMDB discover로 받는다.
// 우리 데이터(movies.rag.json)에 없는 OTT 영화를 찾아 더하기 위해서다. 쿠팡플레이는 TMDB에 없어 collect-coupang.mjs가 맡는다.
// discover는 한 번에 500쪽(1만 편)까지만 주므로 개봉 연도 구간으로 나눠 받는다.
// 실행: node --env-file=.env.local scripts/collect-ott-catalog.mjs
// 결과: data/local/ott-catalog.json — { collectedAt, movies: { tmdbId: { title, year, votes, otts: [...] } } }
import { writeFileSync } from "node:fs";

const KEY = process.env.TMDB_API_KEY || process.env.TMDB_ACCESS_TOKEN || "";
if (!KEY) throw new Error("TMDB 키가 없습니다");
const bearer = KEY.startsWith("eyJ");

// TMDB 한국 제공처 ID (12/2 /watch/providers/movie?watch_region=KR로 확인)
const PROVIDERS = { netflix: [8, 1796], tving: [1883], disney: [337], wavve: [356], watcha: [97] };

async function get(path, q, tries = 3) {
  const u = new URL(`https://api.themoviedb.org/3${path}`);
  if (!bearer) u.searchParams.set("api_key", KEY);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, String(v));
  const res = await fetch(u, { headers: bearer ? { authorization: `Bearer ${KEY}` } : {} });
  if ((res.status === 429 || res.status >= 500) && tries > 1) {
    await new Promise((r) => setTimeout(r, 1500));
    return get(path, q, tries - 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const base = { watch_region: "KR", with_watch_monetization_types: "flatrate|free|ads", language: "ko-KR", include_adult: "false", sort_by: "popularity.desc" };

// 연도 구간을 반으로 나눠 가며 1만 편 이하가 되게 받는다
async function collectRange(pid, from, to, out) {
  const q = { ...base, with_watch_providers: pid, "primary_release_date.gte": `${from}-01-01`, "primary_release_date.lte": `${to}-12-31` };
  const first = await get("/discover/movie", { ...q, page: 1 });
  if (first.total_results > 10000 && from < to) {
    const mid = Math.floor((from + to) / 2);
    await collectRange(pid, from, mid, out);
    await collectRange(pid, mid + 1, to, out);
    return;
  }
  const pages = Math.min(first.total_pages, 500);
  const take = (d) => d.results.forEach((m) => out.set(m.id, m));
  take(first);
  for (let p = 2; p <= pages; p += 10) {
    const batch = await Promise.all(Array.from({ length: Math.min(10, pages - p + 1) }, (_, i) => get("/discover/movie", { ...q, page: p + i })));
    batch.forEach(take);
  }
}

const movies = {};
for (const [ott, pids] of Object.entries(PROVIDERS)) {
  const found = new Map();
  for (const pid of pids) {
    await collectRange(pid, 1900, new Date().getFullYear() + 1, found);
    // 개봉일이 없는 영화도 있어 날짜 조건 없이 한 번 더(앞 500쪽)
    const q = { ...base, with_watch_providers: pid };
    const first = await get("/discover/movie", { ...q, page: 1 });
    for (let p = 1; p <= Math.min(first.total_pages, 500); p += 10) {
      const batch = await Promise.all(Array.from({ length: Math.min(10, Math.min(first.total_pages, 500) - p + 1) }, (_, i) => get("/discover/movie", { ...q, page: p + i })));
      batch.forEach((d) => d.results.forEach((m) => found.set(m.id, m)));
    }
  }
  for (const m of found.values()) {
    const cur = (movies[m.id] ??= { title: m.title, originalTitle: m.original_title, year: Number(m.release_date?.slice(0, 4)) || null, votes: m.vote_count, otts: [] });
    if (!cur.otts.includes(ott)) cur.otts.push(ott);
  }
  console.log(`${ott}: ${found.size}편`);
}
writeFileSync("data/local/ott-catalog.json", JSON.stringify({ collectedAt: new Date().toISOString(), movies }));
console.log(`끝. OTT 5곳 영화 합계(중복 제외) ${Object.keys(movies).length}편`);
