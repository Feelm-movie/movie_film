// 추천 1편을 고르는 pickMovie가 엔진 설정(RECOMMEND_ENGINE)에 따라 RAG와 임시 로직을 올바르게 오가는지 확인하는 테스트.
// 외부 서비스(OpenAI·임베딩·Supabase·TMDB·위키데이터)는 모두 가짜다.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/pickMovieRag.test.mjs
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeFetch } from "./fakeFetch.mjs";
import { pickMovie } from "../pickMovie.ts";

const OPENAI = "https://api.openai.com/v1/chat/completions";
const GATEWAY = "https://ai-gateway.vercel.sh/v1/embeddings";
const RPC = "https://db.test/rest/v1/rpc/match_movies";
const TMDB = "https://api.themoviedb.org/3";

const dbMovies = Array.from({ length: 40 }, (_, i) => ({
  tmdb_id: i + 1, title: `영화${i + 1}`, year: 2010, vote_count: 100, review_count: 0, ott_cache: ["netflix"],
  direction_scores: { stay: 0.8 }, theme_levels: {}, sensitive_themes: [], tmdb_keywords: [],
  feel_sim: 0.8 - i / 100, sit_sim: 0.7 - i / 100, dir_sim: 0.75 - i / 100, near_sim: 0.6 - i / 100,
}));
const chat = (content) => Response.json({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] });
const systemOf = (init) => JSON.parse(init.body).messages[0].content;
/** TMDB 영화 상세. 넷플릭스에서 볼 수 있는 영화로 답한다 */
const tmdbMovie = (id, keywords = []) => ({
  id, title: `영화${id}`, original_title: `Movie ${id}`, release_date: "2010-01-01", overview: "줄거리", poster_path: "/p.jpg", runtime: 100,
  vote_average: 7, vote_count: 500, adult: false, genres: [{ name: "드라마" }],
  keywords: { keywords: keywords.map((name) => ({ name })) },
  "watch/providers": { results: { KR: { flatrate: [{ provider_name: "Netflix", logo_path: "/n.png" }] } } },
});

/** 가짜 외부 서비스 한 벌 */
function world(o = {}) {
  return installFakeFetch([
    {
      match: (u) => u === OPENAI,
      reply: (_u, init) => {
        const system = systemOf(init);
        if (system.includes("나눈다")) return chat({ feel: "외롭다.", situation: "새 직장에서 혼자 지낸다.", care: [] });
        // RAG의 고르기(후보 목록에서 번호로 고름)와 임시 로직(기억으로 8편을 냄)은 지시문이 다르다
        if (system.includes("후보 목록")) return chat(o.ragPick ?? { message: "RAG가 건네는 말", ranked: [1, 2, 3, 4, 5].map((n) => ({ n, pick_reason: `추천${n}`, skip_reason: `잔잔해서 보다가 늘어질 것 같아요${n}` })) });
        // recall: 임시 로직의 AI가 기억으로 낸 후보들의 영화 번호(아래 TMDB 검색이 제목에서 번호를 읽어 그 영화로 답한다)
        const recalled = o.recall?.map((id) => ({ title: `기억${id}`, original_title: `Recall ${id}`, year: 2010, pick_reason: `기억 추천${id}`, skip_reason: `기억 탈락${id}` }));
        const answer = () => chat({ message: "임시 로직이 건네는 말", candidates: recalled ?? [{ ...(o.llmExtra ?? {}), title: "기억으로 고른 영화", original_title: "Recalled", year: 2010, pick_reason: "기억 추천", skip_reason: "기억 탈락" }] });
        if (!o.llmDelayMs) return answer();
        // 늦게 답하는 AI. 진짜 fetch처럼 시간 제한(signal)에 걸리면 그 자리에서 끊긴다
        return new Promise((res, rej) => {
          const timer = setTimeout(() => res(answer()), o.llmDelayMs);
          init.signal?.addEventListener("abort", () => { clearTimeout(timer); rej(init.signal.reason); });
        });
      },
    },
    { match: (u) => u === GATEWAY, reply: (_u, init) => Response.json({ data: JSON.parse(init.body).input.map(() => ({ embedding: [1, ...Array(511).fill(0)] })) }) },
    { match: (u) => u === RPC, reply: () => o.rpcReply?.() ?? Response.json(dbMovies) },
    {
      match: (u) => u.startsWith("https://db.test/rest/v1/movies?"),
      reply: (u) => (u.includes("comment_summary") ? Response.json([]) : Response.json(decodeURIComponent(u).match(/in\.\(([^)]*)\)/)[1].split(",").map((id) => ({ tmdb_id: Number(id), situation: "상황", character_feel: "인물", after_feel: "여운" })))),
    },
    {
      match: (u) => u.startsWith(`${TMDB}/search/movie`),
      reply: (u) => {
        if (o.tmdbReply) return o.tmdbReply();
        const id = o.recall && Number(new URL(u).searchParams.get("query")?.match(/^Recall (\d+)$/)?.[1]);
        if (id) return Response.json({ results: [{ id, title: `기억${id}`, original_title: `Recall ${id}`, release_date: "2010-05-05", adult: false }] });
        return Response.json({ results: [{ id: 900, title: "기억으로 고른 영화", original_title: "Recalled", release_date: "2010-05-05", adult: false }] });
      },
    },
    { match: (u) => u.startsWith(`${TMDB}/movie/`), reply: (u) => o.tmdbReply?.() ?? Response.json(tmdbMovie(Number(u.match(/\/movie\/(\d+)/)[1]), o.tmdbKeywords ?? [])) },
    { match: (u) => u.startsWith("https://www.wikidata.org/"), reply: () => Response.json({ query: { search: [] } }) },
  ]);
}
const tmdbSearches = (fake) => fake.calls.filter((c) => c.url.startsWith(`${TMDB}/search/movie`)).length;
const req = { text: "이직한 회사에 아는 사람이 없어서 점심마다 외로워", emotion: "lonely", direction: "stay", my_ott: ["netflix"] };

let fake;
const ENV = { OPENAI_API_KEY: "k", TMDB_API_KEY: "k", AI_GATEWAY_API_KEY: "k", SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "k" };
beforeEach(() => { Object.assign(process.env, ENV); delete process.env.RECOMMEND_ENGINE; delete process.env.RECOMMEND_TRACE_DIR; });
afterEach(() => { fake?.restore(); fake = undefined; for (const k of [...Object.keys(ENV), "RECOMMEND_ENGINE"]) delete process.env[k]; });

test("RAG를 켜면 영화 표에서 고른 영화를 추천하고, TMDB 제목 검색은 하지 않는다", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  fake = world();
  const r = await pickMovie(req, false, Date.now());
  assert.equal(r.ok, true);
  assert.equal(r.body.message, "RAG가 건네는 말");
  assert.ok(r.body.movie.id >= 1 && r.body.movie.id <= 40);
  assert.match(r.body.movie.reason, /^추천\d$/);
  assert.equal(tmdbSearches(fake), 0); // 영화 id를 이미 알고 있다
  assert.equal(r.body.rejects.length, 4);
  assert.ok(r.body.rejects.every((x) => /^잔잔해서 보다가 늘어질 것 같아요\d$/.test(x.reason) && x.id !== r.body.movie.id));
  assert.equal(r.body.meta.on_my_ott, true);
});

test("RAG를 켜지 않으면(기본) 임베딩·영화 표를 부르지 않고 임시 로직으로 추천한다", async () => {
  fake = world();
  const r = await pickMovie(req, false, Date.now());
  assert.equal(r.ok, true);
  assert.equal(r.body.message, "임시 로직이 건네는 말");
  assert.equal(r.body.movie.id, 900);
  assert.equal(fake.calls.filter((c) => c.url === GATEWAY || c.url === RPC).length, 0);
});

test("RAG 검색 단계가 실패하면 그 요청은 임시 로직으로 추천한다", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  fake = world({ rpcReply: () => new Response("x", { status: 500 }) });
  const r = await pickMovie(req, false, Date.now());
  assert.equal(r.ok, true);
  assert.equal(r.body.movie.id, 900);
  assert.equal(r.body.message, "임시 로직이 건네는 말");
});

test("RAG의 고르기 AI가 실패하면 임시 로직으로 넘어가지 않고 오류로 답한다", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  fake = world({ ragPick: "JSON이 아닌 답" });
  assert.deepEqual(await pickMovie(req, false, Date.now()), { ok: false, error: "ai_invalid" });
  assert.equal(tmdbSearches(fake), 0);
});

test("RAG 후보는 TMDB 키워드로 다시 거르지 않는다(영화 표의 소재 칸으로 이미 걸렀다)", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  // lonely는 마음이 약한 감정이라 임시 로직이면 suicide 키워드가 붙은 후보를 모두 버려 추천할 영화가 없어진다
  fake = world({ tmdbKeywords: ["suicide", "rape"] });
  const r = await pickMovie(req, false, Date.now());
  assert.equal(r.ok, true);
  assert.ok(r.body.movie.id <= 40);
});

test("RAG에서 싫어요로 뺀 영화 수가 응답에 실린다", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  fake = world();
  const r = await pickMovie({ ...req, disliked: [{ id: 1, title: "영화1" }, { id: 2, title: "영화2" }] }, false, Date.now());
  assert.equal(r.body.meta.excluded_count, 2);
  assert.ok(![1, 2].includes(r.body.movie.id) && r.body.rejects.every((x) => ![1, 2].includes(x.id)));
});

test("임시 로직의 AI가 후보에 id를 덧붙여도 믿지 않는다(제목으로 찾고 키워드로 거른다)", async () => {
  // id를 믿으면 엉뚱한 영화가 추천되고, 피할 소재 거르기도 건너뛰게 된다
  fake = world({ llmExtra: { id: 1 }, tmdbKeywords: ["suicide"] });
  const r = await pickMovie(req, false, Date.now());
  assert.equal(tmdbSearches(fake) > 0, true);
  assert.deepEqual(r, { ok: false, error: "no_provider" }); // lonely는 마음이 약한 감정이라 suicide 키워드 영화는 버린다
});

test("RAG 안에서 예상 못 한 오류가 나도 추천이 멈추지 않고 임시 로직으로 넘어간다", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  fake = world({ rpcReply: () => Response.json([null, 7, "이상한 줄"]) }); // 영화 표가 약속과 다른 모양을 돌려준 경우
  const r = await pickMovie(req, false, Date.now());
  assert.equal(r.ok, true);
  assert.equal(r.body.movie.id, 900);
});

test("RAG에서 늦게 넘어온 뒤 임시 로직 AI도 늦으면, 영화 확인 시간을 남기고 timeout으로 답한다", async () => {
  process.env.RECOMMEND_ENGINE = "rag";
  // 이미 9초가 지난 요청(남은 6초). RAG는 검색 시간이 없어 바로 넘어가고, 임시 로직 AI는 5초 뒤에 답한다.
  // AI에게 남은 6초를 다 주면 TMDB 확인 시간이 없어 후보를 전부 버리고 "볼 수 있는 곳 없음"으로 잘못 답한다
  fake = world({ llmDelayMs: 5000 });
  const r = await pickMovie(req, false, Date.now() - 9000);
  assert.deepEqual(r, { ok: false, error: "timeout" });
});

// TMDB가 고장 나면(키 오류·서버 오류·연결 끊김) 영화를 확인하지 못한 것이지 "볼 수 있는 곳이 없는" 것이 아니다.
// no_provider로 답하면 화면이 "지금은 볼 수 있는 곳이 없어요"라고 잘못 안내한다(11/29 QA). 다시 해 볼 수 있는 timeout으로 답한다
for (const [name, reply] of [
  ["키 오류(401)", () => new Response("{}", { status: 401 })],
  ["서버 오류(503)", () => new Response("{}", { status: 503 })],
  ["연결 끊김", () => { throw new TypeError("fetch failed"); }],
]) {
  test(`RAG에서 TMDB가 고장 나면(${name}) no_provider가 아니라 timeout으로 답한다`, async () => {
    process.env.RECOMMEND_ENGINE = "rag";
    fake = world({ tmdbReply: reply });
    assert.deepEqual(await pickMovie(req, false, Date.now()), { ok: false, error: "timeout" });
  });
}

test("임시 로직에서도 TMDB가 고장 나면 timeout으로 답한다", async () => {
  fake = world({ tmdbReply: () => new Response("{}", { status: 401 }) });
  assert.deepEqual(await pickMovie(req, false, Date.now()), { ok: false, error: "timeout" });
});

test("TMDB에 없는 영화(404)는 고장이 아니므로 지금처럼 그 후보만 버린다", async () => {
  fake = world({ tmdbReply: () => new Response("{}", { status: 404 }) });
  assert.deepEqual(await pickMovie(req, false, Date.now()), { ok: false, error: "no_provider" });
});

test("RAG는 무작위 없이 AI의 1위를 추천하고, 나머지는 AI 순서대로 고민했던 후보가 된다", async () => {
  // 11/30 동훈 결정: "고민 끝에 4편을 떨어뜨리는" 연출과 맞도록 AI 1위가 실제 추천작이어야 한다
  process.env.RECOMMEND_ENGINE = "rag";
  for (let i = 0; i < 5; i++) {
    fake = world({ ragPick: { message: "m", ranked: [3, 1, 2, 4, 5].map((n) => ({ n, pick_reason: `추천${n}`, skip_reason: n === 3 ? "" : `1위보다 잔잔해서 웃음이 덜해요${n}` })) } });
    const r = await pickMovie(req, false, Date.now());
    assert.equal(r.body.movie.reason, "추천3"); // 후보 목록의 3번이 AI 1위
    assert.deepEqual(r.body.rejects.map((x) => x.reason), [1, 2, 4, 5].map((n) => `1위보다 잔잔해서 웃음이 덜해요${n}`));
    fake.restore(); fake = undefined;
  }
});

test("탈락 이유가 기본 문구인 후보는 진짜 이유가 있는 후보 뒤로 밀려, 여분이 있으면 화면에 나오지 않는다", async () => {
  // 12/9 태오: 같은 문장이 되풀이되면 "제대로 안 골랐구나"로 읽힌다. AI에게 6편을 받아 5편(추천 1 + 후보 4)을 보여 준다
  process.env.RECOMMEND_ENGINE = "rag";
  // 2위의 이유는 금지어(평점) 때문에 검사에 걸려 기본 문구로 바뀐다
  fake = world({ ragPick: { message: "m", ranked: [1, 2, 3, 4, 5, 6].map((n) => ({ n, pick_reason: `추천${n}`, skip_reason: n === 1 ? "" : n === 2 ? "평점이 낮아서 아쉬워요" : `1위보다 잔잔해서 웃음이 덜해요${n}` })) } });
  const r = await pickMovie(req, false, Date.now());
  assert.equal(r.body.movie.reason, "추천1");
  assert.deepEqual(r.body.rejects.map((x) => x.reason), [3, 4, 5, 6].map((n) => `1위보다 잔잔해서 웃음이 덜해요${n}`));
});

// ── 최근 추천받은 영화(seen) 300편 (12/22) ──
const seenList = (ids) => ids.map((id) => ({ id, title: `본영화${id}` }));

test("임시 로직의 AI 지시문에는 seen 중 최근 20편 제목만 들어간다(300편을 보내도 토큰이 늘지 않는다)", async () => {
  fake = world();
  const r = await pickMovie({ ...req, seen: seenList(Array.from({ length: 300 }, (_, i) => 5000 + i)) }, false, Date.now());
  assert.equal(r.ok, true);
  const user = fake.calls.find((c) => c.url === OPENAI).body.messages[1].content;
  assert.ok(user.includes("본영화5000") && user.includes("본영화5019"));
  assert.ok(!user.includes("본영화5020") && !user.includes("본영화5299"));
});

test("지시문에 없는 오래된 seen 영화를 AI가 후보로 내도, 새 영화가 5편 있으면 번호로 걸러 다시 보여 주지 않는다", async () => {
  fake = world({ recall: [711, 712, 713, 714, 715, 716, 717] });
  const seen = seenList([...Array.from({ length: 250 }, (_, i) => 5000 + i), 711, 716]); // 711과 716은 지시문(앞 20편) 밖의 오래된 seen
  const r = await pickMovie({ ...req, seen }, false, Date.now());
  assert.equal(r.ok, true);
  const five = [r.body.movie.id, ...r.body.rejects.map((x) => x.id)];
  assert.equal(five.length, 5);
  assert.deepEqual([...five].sort(), [712, 713, 714, 715, 717]);
});

test("후보 고갈 안전장치: seen에만 걸려 5편을 못 채우면 가장 오래된 seen부터 모자란 만큼 되살린다", async () => {
  fake = world({ recall: [721, 722, 723, 724, 725, 726, 727] });
  // 새 영화는 3편(721~723)뿐이다. seen 순서는 앞이 최근: 727(가장 최근) → 724(가장 오래됨)
  const r = await pickMovie({ ...req, seen: seenList([727, 726, 725, 724]) }, false, Date.now());
  assert.equal(r.ok, true);
  assert.ok([721, 722, 723].includes(r.body.movie.id), "추천 1편은 새 영화에서 고른다");
  const five = [r.body.movie.id, ...r.body.rejects.map((x) => x.id)];
  assert.deepEqual([...five].sort(), [721, 722, 723, 724, 725]); // 오래된 724와 725만 돌아오고 최근의 726과 727은 빠진 채다
});

test("후보 고갈 안전장치: 후보가 모두 seen이어도 추천이 끊기지 않는다(전에는 볼 수 있는 곳 없음 오류였다)", async () => {
  fake = world({ recall: [731, 732] });
  const r = await pickMovie({ ...req, seen: seenList([731, 732]) }, false, Date.now());
  assert.equal(r.ok, true);
  assert.deepEqual([r.body.movie.id, ...r.body.rejects.map((x) => x.id)].sort(), [731, 732]);
});

test("후보 고갈 안전장치: 이 문장에서 지나간 영화(shown)와 싫어요한 영화는 되살리지 않는다", async () => {
  fake = world({ recall: [741, 742, 743] });
  const lists = { seen: seenList([741, 742, 743]), shown: seenList([741]), disliked: seenList([742]) };
  const r = await pickMovie({ ...req, ...lists }, false, Date.now());
  assert.equal(r.ok, true);
  assert.equal(r.body.movie.id, 743);
  assert.deepEqual(r.body.rejects, []);
  // 남은 영화가 모두 shown이면 지금처럼 "볼 수 있는 곳 없음"으로 답하고, 화면이 "다 보여 드렸어요"로 받는다
  fake.restore();
  fake = world({ recall: [741, 742] });
  assert.deepEqual(await pickMovie({ ...req, seen: seenList([741, 742]), shown: seenList([741, 742]) }, false, Date.now()), { ok: false, error: "no_provider" });
});

test("passed(뽑히지 않은 후보)는 빼지 않는다: 임시 로직과 RAG에서는 그대로 후보가 된다", async () => {
  fake = world({ recall: [751, 752] });
  const r = await pickMovie({ ...req, passed: seenList([751, 752]) }, false, Date.now());
  assert.equal(r.ok, true);
  assert.deepEqual([r.body.movie.id, ...r.body.rejects.map((x) => x.id)].sort(), [751, 752]);
});
