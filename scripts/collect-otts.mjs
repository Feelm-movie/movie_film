// 영화 2만여 편이 한국 어느 OTT(구독·무료·광고)에 있는지 TMDB에서 미리 모은다.
// 실행: node --env-file=.env.local scripts/collect-otts.mjs
// 결과: data/local/otts.json — { collectedAt, count, otts: { "영화id": ["netflix", ...] } }
// 중간에 멈춰도 다시 돌리면 이미 모은 영화는 건너뛴다. 키 값은 출력하지 않는다.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const KEY = process.env.TMDB_API_KEY || process.env.TMDB_ACCESS_TOKEN || "";
if (!KEY) throw new Error("TMDB 키가 없습니다 (.env.local의 TMDB_API_KEY 또는 TMDB_ACCESS_TOKEN)");
const bearer = KEY.startsWith("eyJ");

const SRC = "data/local/movies.rag.json";
const OUT = "data/local/otts.json";
const CONCURRENCY = 20;

// lib/server/tmdb.ts의 ottIdOf와 같은 규칙
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function ottIdOf(name) {
  const n = norm(name);
  if (n.includes("netflix")) return "netflix";
  if (n.includes("tving")) return "tving";
  if (n.includes("coupang")) return "coupang";
  if (n.includes("disney")) return "disney";
  if (n.includes("wavve")) return "wavve";
  if (n.includes("watcha")) return "watcha";
  return null;
}

async function providers(id, tries = 3) {
  const url = new URL(`https://api.themoviedb.org/3/movie/${id}/watch/providers`);
  if (!bearer) url.searchParams.set("api_key", KEY);
  const res = await fetch(url, { headers: bearer ? { authorization: `Bearer ${KEY}` } : {} });
  if (res.status === 404) return { otts: [], names: [] };
  if (res.status === 429 || res.status >= 500) {
    if (tries <= 0) throw new Error(`HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 1500));
    return providers(id, tries - 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const kr = (await res.json()).results?.KR ?? {};
  const list = [...(kr.flatrate ?? []), ...(kr.free ?? []), ...(kr.ads ?? [])];
  const names = list.map((p) => p.provider_name);
  const otts = [...new Set(names.map(ottIdOf).filter(Boolean))];
  return { otts, names };
}

const ids = JSON.parse(readFileSync(SRC, "utf8")).movies.map((m) => m.id);
const saved = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).otts : {};
const todo = ids.filter((id) => !(String(id) in saved));
console.log(`전체 ${ids.length}편, 이미 모음 ${ids.length - todo.length}편, 남음 ${todo.length}편`);

const nameCount = new Map();
let done = 0, failed = 0;
const save = () =>
  writeFileSync(OUT, JSON.stringify({ collectedAt: new Date().toISOString(), count: Object.keys(saved).length, otts: saved }));

let next = 0;
async function worker() {
  while (next < todo.length) {
    const id = todo[next++];
    try {
      const { otts, names } = await providers(id);
      saved[String(id)] = otts;
      for (const n of names) nameCount.set(n, (nameCount.get(n) ?? 0) + 1);
    } catch {
      failed++;
    }
    if (++done % 1000 === 0) { save(); console.log(`${done}/${todo.length} (실패 ${failed})`); }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
save();

// 집계: OTT별 편수, 한국 제공처 이름 상위(쿠팡플레이가 실제로 나오는지 확인용)
const per = {};
let any = 0;
for (const list of Object.values(saved)) {
  if (list.length) any++;
  for (const o of list) per[o] = (per[o] ?? 0) + 1;
}
console.log(`끝. 실패 ${failed}편. 6개 OTT 중 하나라도 있는 영화 ${any}편`);
console.log("OTT별:", per);
console.log("이번에 본 한국 제공처 이름 상위:", [...nameCount].sort((a, b) => b[1] - a[1]).slice(0, 25));
