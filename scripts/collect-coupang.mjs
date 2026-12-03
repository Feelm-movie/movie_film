// 쿠팡플레이 작품 목록을 모은다. 목적: 추천 영화의 "쿠팡플레이에서 보기" 링크를 걸고, 쿠팡플레이를 고른 사람에게 거기 있는 영화만 추천하기.
// TMDB에는 한국 쿠팡플레이 정보가 없어서(12/2 확인) 쿠팡플레이 공개 작품 페이지(/content/…)에서 직접 읽는다.
//
// 어떻게 읽나
// - ego-browser(사람이 쓰는 브라우저)의 페이지 하나에서, 공개 작품 페이지 HTML만 한 쪽씩 받는다.
//   이 브라우저에는 사용자 쿠팡 계정이 로그인돼 있을 수 있다 → 요청마다 credentials: "omit"으로 로그인 정보를 빼고 보낸다
//   (계정을 수집에 쓰지 않기 위해서. 로그인 상태로 받으면 앱 화면 /titles로 넘어가 작품 데이터도 없다).
// - 페이지 안 데이터(__NEXT_DATA__)에는 그 작품과 "관련 작품" 20편의 정보가 같이 들어 있다. 둘 다 저장하고,
//   이미 정보를 얻은 작품의 페이지는 다시 받지 않는다 → 요청 수가 크게 준다.
// - 사이트맵(날짜가 2026-01-24에 멈춰 있음)에 없는 새 작품은 관련 작품에서 발견하고, 그 페이지도 읽어 더 넓힌다.
// - 이용 방식을 기록한다: SVOD(구독으로 볼 수 있음) / TVOD(대여·구매 전용). 추천에는 SVOD만 쓴다(match-coupang.mjs).
//
// 지키는 것
// - robots.txt: /content 허용, /api 금지 → 작품 페이지만 읽는다.
// - 2초에 1쪽, 한 번에 한 쪽만.
// - 403·429(막힘)나 데이터가 없는 페이지(사람 확인 화면 등)가 나오면 그 자리에서 멈춘다. 우회하지 않는다.
//   막힌 작품은 기록하지 않으므로, 나중에 다시 돌리면 이어서 받는다.
//
// 실행: ego-browser nodejs -e "await import('file:///C:/Users/user/Desktop/feelm-main/scripts/collect-coupang.mjs')"
// 결과: data/local/coupang-catalog.json
//   { collectedAt, pages: { uuid: { status, at } }, titles: { uuid: { title, as, subType, availability, nonWow, expires, year, runtime, genres, directors, actors, from, seenAt } } }

const { readFileSync, writeFileSync, renameSync, existsSync } = await import("node:fs");
const { fileURLToPath } = await import("node:url");
const path = await import("node:path");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data/local/coupang-catalog.json");
const BASE = "https://www.coupangplay.com";
const GAP_MS = 2000;
// 시험할 때 쪽 수 제한: -e "globalThis.CP_MAX = 30; await import('file:///…/collect-coupang.mjs')"
const MAX_PAGES = Number(globalThis.CP_MAX) || Infinity;
const SPACE_NAME = "coupangplay catalog";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

const db = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { pages: {}, titles: {} };
const save = () => {
  writeFileSync(OUT + ".tmp", JSON.stringify({ ...db, collectedAt: now() }));
  renameSync(OUT + ".tmp", OUT);
};

// 작품 하나(본 작품이든 관련 작품이든 모양이 같다)에서 필요한 값만 꺼낸다
function pick(o, from) {
  const people = Array.isArray(o.people) ? o.people : [];
  const names = (role) => people.filter((p) => p?.role === role).map((p) => p.name).filter(Boolean);
  return {
    title: o.title ?? null,
    as: o.as ?? null, // MOVIE · TVSHOW 등
    subType: o.subType ?? null,
    availability: o.availability ?? null, // SVOD(구독) · TVOD(대여·구매)
    nonWow: o.nonWowAvailability ?? null,
    expires: o.expires_on ?? null,
    year: o.meta?.releaseYear ?? null,
    runtime: o.meta?.display_runtime ?? (o.running_time ? Math.round(o.running_time / 60) : null), // 분
    genres: (o.tags ?? []).filter((t) => t?.meta?.genre).map((t) => t.label ?? t.tag),
    directors: names("DIRECTOR"),
    actors: names("CAST").slice(0, 8),
    from,
    seenAt: now(),
  };
}

function parseNextData(html) {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s);
  if (!m) return null;
  try {
    return JSON.parse(m[1])?.props?.pageProps ?? null;
  } catch {
    return null;
  }
}

// ---- 브라우저 준비: 이 작업 전용 스페이스 하나만 쓴다(다른 스페이스는 건드리지 않음)
const existing = (await listTaskSpaces()).find((s) => s.name === SPACE_NAME);
const task = !existing
  ? await taskSpace(SPACE_NAME)
  : existing.ownership === "user"
    ? await claimTaskSpace(existing.id)
    : existing.ownership === "agentDelegatedToUser"
      ? await takeOverTaskSpace(existing.id)
      : await taskSpace(existing.id);
const page = (await task.pages())[0] ?? (await task.adopt((await task.tabs())[0].page));
if (!(await page.url()).startsWith(BASE)) await page.goto(BASE + "/robots.txt", { timeout: 30000 });
console.log({ taskSpaceId: task.spaceId, page: page.label });

// ---- 받을 목록: 사이트맵에서 아직 모르는 작품 → 그다음 관련 작품에서 새로 알게 된 영화(페이지를 아직 안 읽은 것)
const sm = await page.fetch(BASE + "/sitemap.xml", { timeout: 30000, credentials: "omit" });
if (!sm.ok) throw new Error(`사이트맵 HTTP ${sm.status}`);
const sitemapIds = [...sm.body.matchAll(/<loc>https:\/\/www\.coupangplay\.com\/content\/([0-9a-f-]{36})<\/loc>/g)].map((x) => x[1]);
const inSitemap = new Set(sitemapIds);

function nextId() {
  for (const id of sitemapIds) if (!db.pages[id] && !db.titles[id]) return id;
  // 사이트맵에 없는 새 영화: 그 페이지의 관련 작품으로 더 넓힌다
  for (const [id, t] of Object.entries(db.titles)) if (!db.pages[id] && !inSitemap.has(id) && t.as === "MOVIE") return id;
  return null;
}

const tally = () => {
  const t = Object.values(db.titles);
  const movies = t.filter((x) => x.as === "MOVIE");
  return { 작품: t.length, 영화: movies.length, 구독영화: movies.filter((x) => x.availability === "SVOD").length, 읽은쪽: Object.keys(db.pages).length };
};
console.log(`사이트맵 ${sitemapIds.length}편 · 지금까지`, tally());

let n = 0;
let stop = null;
for (let id = nextId(); id && n < MAX_PAGES; id = nextId()) {
  const r = await page.fetch(`${BASE}/content/${id}`, { timeout: 30000, credentials: "omit" }).catch((e) => ({ status: 0, error: e.message }));
  n++;
  if (r.status === 403 || r.status === 429) { stop = `HTTP ${r.status} (막힘) — 멈춤`; break; }
  if (r.status === 0 || r.status >= 500) { stop = `요청 실패 ${r.status || r.error} — 멈춤`; break; }
  if (r.status !== 200) {
    db.pages[id] = { status: r.status, at: now() }; // 404 등: 내려간 작품
  } else {
    const p = parseNextData(r.body);
    if (!p?.metadata) { stop = "작품 데이터가 없는 페이지(사람 확인 화면일 수 있음) — 멈춤"; break; }
    db.titles[p.metadata.id ?? id] = pick(p.metadata, "page");
    if (p.metadata.id && p.metadata.id !== id) db.titles[id] = db.titles[p.metadata.id];
    for (const rel of p.relatedTitles ?? []) if (rel?.id && !(db.titles[rel.id]?.from === "page")) db.titles[rel.id] = pick(rel, "related");
    db.pages[id] = { status: 200, at: now() };
  }
  if (n % 50 === 0) { save(); console.log(`${n}쪽`, tally()); }
  await sleep(GAP_MS);
}
save();
console.log(stop ?? (nextId() ? `${MAX_PAGES}쪽까지 읽고 멈춤` : "끝"), tally());
if (!stop && !nextId()) await task.finish({ keep: [] });
