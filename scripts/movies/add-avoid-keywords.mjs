// 영화마다 "피할 소재에 걸리는 TMDB 키워드"만 골라 movies.rag.json의 ak 칸에 적어 둔다.
// 왜: 예전 엔진(localEngine.ts)은 피할 소재를 AI가 고른 뒤에야 TMDB 키워드로 걸렀다. 그래서 AI가 고른 영화가 뒤에서 빠지고,
//     빈자리를 AI가 본 적 없는 예비 후보가 채우면서 탈락 이유에 기본 문구("이번엔 다른 영화가 조금 더 맞았어요")가 붙었다.
//     (12/9 실측: 마음이 약한 감정 + 쉬기에서 추천 20건 중 13건. 잔잔한 영화에 "depressing" 키워드가 자주 붙어 있다)
//     키워드를 미리 적어 두면 AI에게 보여 주기 전에 거를 수 있다("거르는 일은 코드가 먼저" 원칙, movieFilter.ts).
// 낱말 목록은 서버 규칙(lib/server/care.ts)을 그대로 가져다 쓴다. 규칙을 바꾸면 이 스크립트를 다시 돌린다.
// embed.mjs로 movies.rag.json을 새로 만든 뒤에도 다시 돌린다(안 돌리면 예전처럼 AI가 고른 뒤에만 거른다. 안전은 그대로다).
// 실행: node --import ./lib/server/__tests__/register.mjs scripts/movies/add-avoid-keywords.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { ALWAYS_AVOID, CARES, DARK_THEMES, touchesAny } from "../../lib/server/care.ts";

const RAG = "data/local/movies.rag.json";
const vocab = [...new Set([...ALWAYS_AVOID, ...DARK_THEMES, ...CARES.flatMap((c) => c.keywords)])];
const byId = new Map(JSON.parse(readFileSync("data/collected/movies.json", "utf8")).movies.map((m) => [m.id, m.keywords ?? []]));
const rag = JSON.parse(readFileSync(RAG, "utf8"));
let tagged = 0, missing = 0;
const count = {};
for (const m of rag.movies) {
  delete m.ak;
  const kws = byId.get(m.id);
  if (!kws) { missing++; continue; }
  const hit = kws.filter((k) => touchesAny([k], vocab));
  if (!hit.length) continue;
  m.ak = hit;
  tagged++;
  for (const v of vocab) if (touchesAny(hit, [v])) count[v] = (count[v] ?? 0) + 1;
}
writeFileSync(RAG, JSON.stringify(rag));
console.log(`영화 ${rag.movies.length}편 중 ${tagged}편에 표시, 원본 정보가 없는 영화 ${missing}편`);
console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${v}`).join(" · "));
