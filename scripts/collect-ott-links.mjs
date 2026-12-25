// 보러 가기 상세 주소 표(data/local/ott-links.json)의 재료를 모은다. 다음 단계는 scripts/match-ott-links.py
// 실행: node --env-file=.env.local scripts/collect-ott-links.mjs   (약 1시간 반. 멈춰도 다시 돌리면 이어서 한다)
//  1) 티빙, 왓챠: 검색 엔진용으로 공개한 사이트맵의 작품 페이지에서 제목, 감독, 배우, 연도, 상영 시간만 읽는다
//  2) 넷플릭스, 디즈니+, 티빙: 위키데이터의 작품 번호  3) 추천 영화의 감독, 배우, 다른 제목: TMDB API
// 지킬 것: 사이트마다 초당 5쪽까지, 403이나 429가 나오면 멈춘다. 넷플릭스, 디즈니+, 웨이브는 robots.txt가 자동 수집을 막아 페이지를 읽지 않는다(12/25 확인).
// 웨이브 번호는 공개 자료가 없어 아직 표에 없다. 돌리기 전에 각 사이트 robots.txt를 다시 본다.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const KEY = process.env.TMDB_API_KEY || process.env.TMDB_ACCESS_TOKEN || "";
if (!KEY) throw new Error("TMDB 키가 없습니다");
const bearer = KEY.startsWith("eyJ");
const DIR = "data/collected/ott-links";
const UA = { "user-agent": "movie-link-audit/1.0", "accept-language": "ko-KR" };
const PER_SEC = 5;
mkdirSync(DIR, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const doneIds = (f) => new Set(existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);

// 왓챠 번호는 m이 영화, t가 시리즈다. 극장판이 같은 이름의 TV판으로 이어지지 않게 영화만 읽는다
const SITES = {
  tving: { map: "https://www.tving.com/sitemap.xml", re: /\/contents\/(M\w+)$/, url: (id) => `https://www.tving.com/contents/${id}` },
  watcha: { map: "https://watcha.com/sitemap/sitemap.xml", re: /\/ko\/contents\/(m\w+)$/, url: (id) => `https://watcha.com/ko/contents/${id}` },
};

async function sitemapIds({ map, re }) {
  const maps = [map], seen = new Set(), ids = new Set();
  while (maps.length) {
    const u = maps.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error(`사이트맵 ${r.status} ${u}`);
    let b = Buffer.from(await r.arrayBuffer());
    if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
    const t = b.toString("utf8");
    const locs = [...t.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+)/g)].map((m) => m[1].trim());
    if (/<sitemapindex/.test(t)) maps.push(...locs);
    else for (const l of locs) { const id = l.match(re)?.[1]; if (id) ids.add(id); }
  }
  return [...ids];
}

function readPage(site, id, t) {
  const ld = [...t.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => { try { return JSON.parse(m[1]); } catch { return {}; } })
    .find((x) => x.name && x["@type"] !== "BreadcrumbList") ?? {};
  const names = (a) => [].concat(a ?? []).map((x) => x.name).filter(Boolean).slice(0, 6);
  const g = (re) => t.match(re)?.[1];
  const base = { id, type: ld["@type"], name: ld.name ?? g(/<title[^>]*>([^<|]*)/)?.trim(), dir: names(ld.director), act: names(ld.actor ?? ld.actors) };
  if (site === "tving") return { ...base, year: +(g(/"product_year":(\d{4})/) ?? 0), rel: +(g(/"release_date":(\d{4})/) ?? 0), sec: +(g(/"duration":(\d+)/) ?? 0) };
  const rt = (g(/<meta[^>]*content="([^"]*)"[^>]*name="description"/) ?? "").match(/(?:(\d+)시간)?\s*(?:(\d+)분)?\s*$/); // 왓챠 페이지에는 연도가 없다
  return { ...base, min: rt ? +(rt[1] ?? 0) * 60 + +(rt[2] ?? 0) : 0 };
}

async function crawl(site) {
  const s = SITES[site], out = `${DIR}/${site}.jsonl`, done = doneIds(out);
  const ids = (await sitemapIds(s)).filter((i) => !done.has(i));
  console.log(site, "읽을 작품", ids.length);
  let stop = false, fail = 0;
  const running = new Set();
  const one = async (id) => {
    try {
      const r = await fetch(s.url(id), { headers: UA, signal: AbortSignal.timeout(20000) });
      if (r.status === 403 || r.status === 429) { stop = true; console.log(site, "막힘", r.status); return; }
      const gone = !r.ok || !r.url.includes(id);
      appendFileSync(out, JSON.stringify(gone ? { id, gone: 1 } : readPage(site, id, await r.text())) + "\n");
    } catch { if (++fail > 200) stop = true; }
  };
  for (const id of ids) {
    if (stop) break;
    while (running.size >= 6) await Promise.race(running);
    const p = one(id).finally(() => running.delete(p));
    running.add(p);
    await wait(1000 / PER_SEC);
  }
  await Promise.all(running);
  console.log(site, stop ? "중간에 멈춤" : "끝", "실패", fail);
}

// 같은 항목의 TMDB, IMDb 번호를 함께 받아 두고 서로 어긋나면 match 단계에서 버린다
async function wikidata() {
  for (const [ott, prop] of [["netflix", "P1874"], ["disney", "P13902"], ["tving", "P11960"]]) {
    const q = `SELECT ?i ?v ?imdb ?t WHERE { ?i wdt:${prop} ?v . OPTIONAL { ?i wdt:P345 ?imdb } OPTIONAL { ?i wdt:P4947 ?t } }`;
    const r = await fetch("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q), { headers: UA, signal: AbortSignal.timeout(65000) });
    if (!r.ok) throw new Error(`위키데이터 ${ott} ${r.status}`);
    const rows = (await r.json()).results.bindings.map((x) => ({ q: x.i.value.split("/").pop(), v: x.v.value, imdb: x.imdb?.value, t: x.t?.value }));
    writeFileSync(`${DIR}/wikidata-${ott}.json`, JSON.stringify(rows));
    console.log("위키데이터", ott, rows.length);
    await wait(2000);
  }
}

async function tmdb() {
  const out = `${DIR}/tmdb.jsonl`, done = doneIds(out);
  const file = json("data/local/movies.rag.json"), otts = json("data/local/otts.json").otts, cp = json("data/local/coupang-matched.json").movies;
  const todo = (file.movies ?? file).map((m) => String(m.id)).filter((i) => ((otts[i] ?? []).length || cp[i]) && !done.has(i));
  console.log("TMDB 받을 영화", todo.length);
  let fail = 0;
  const one = async (id, tries = 4) => {
    const u = new URL(`https://api.themoviedb.org/3/movie/${id}`);
    u.search = new URLSearchParams({ language: "ko-KR", append_to_response: "credits,alternative_titles,translations,external_ids,watch/providers", ...(bearer ? {} : { api_key: KEY }) });
    try {
      const r = await fetch(u, { headers: bearer ? { authorization: `Bearer ${KEY}` } : {}, signal: AbortSignal.timeout(20000) });
      if (r.status === 404) return appendFileSync(out, JSON.stringify({ id, gone: 1 }) + "\n");
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json(), kr = d["watch/providers"]?.results?.KR ?? {};
      const alt = [
        ...(d.alternative_titles?.titles ?? []).filter((a) => ["KR", "US", "GB"].includes(a.iso_3166_1)).map((a) => a.title),
        ...(d.translations?.translations ?? []).filter((a) => ["ko", "en"].includes(a.iso_639_1)).map((a) => a.data?.title),
      ].filter(Boolean);
      const both = (c) => [c.name, c.original_name];
      appendFileSync(out, JSON.stringify({
        id, t: d.title, ot: d.original_title, y: d.release_date, rt: d.runtime, alt: [...new Set(alt)],
        dir: (d.credits?.crew ?? []).filter((c) => c.job === "Director").map(both), act: (d.credits?.cast ?? []).slice(0, 12).map(both),
        wd: d.external_ids?.wikidata_id, imdb: d.external_ids?.imdb_id,
        sub: [...new Set(["flatrate", "free", "ads"].flatMap((k) => (kr[k] ?? []).map((p) => p.provider_id)))],
      }) + "\n");
    } catch {
      if (tries > 1) { await wait(1500); return one(id, tries - 1); }
      fail++;
    }
  };
  await Promise.all(Array.from({ length: 16 }, async () => { while (todo.length) await one(todo.pop()); }));
  console.log("TMDB 끝, 실패", fail);
}

await Promise.all([crawl("tving"), crawl("watcha"), wikidata(), tmdb()]);
