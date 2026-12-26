import test from "node:test";
import assert from "node:assert/strict";
process.env.OPENAI_API_KEY = "test";
const { readSubtext, STAPLES, STAPLE_SKIP, FILM_MAX } = await import("../subtext.ts");
const { findFilms, zscore } = await import("../localEngine.ts");

const answer = (content, status = 200) => async (_url, init) => {
  answer.body = JSON.parse(init.body);
  return new Response(JSON.stringify({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }), { status });
};
const real = globalThis.fetch;
test.afterEach(() => (globalThis.fetch = real));
const read = (recent) => readSubtext("바쁘다고 했는데 사실 아니야", "lonely", "가볍게 웃을 수 있는 영화", 1000, recent);

test("속뜻과 온도, '제목|연도' 모양의 영화만 읽는다", async () => {
  globalThis.fetch = answer({ core: " 바쁜 척한다 ", tone: "light", films: ["가|2001", "연도 없음", 3, "나 | 2010 ", "다|20"] });
  assert.deepEqual(await read(), { core: "바쁜 척한다", tone: "light", films: [{ title: "가", year: 2001 }, { title: "나", year: 2010 }] });
});
test("모르는 온도는 진지한 쪽으로 보고, 영화가 많으면 자른다", async () => {
  globalThis.fetch = answer({ core: "속뜻", tone: "?", films: Array.from({ length: 30 }, (_, i) => `영화${i}|2000`) });
  const r = await read();
  assert.equal(r.tone, "heavy");
  assert.equal(r.films.length, FILM_MAX);
});
test("속뜻이 없으면 영화가 있어도 쓰지 않는다", async () => {
  globalThis.fetch = answer({ core: "", tone: "light", films: ["가|2001"] });
  assert.deepEqual((await read()).films, []);
});
test("AI가 실패하거나 모양이 틀려도 추천이 멈추지 않게 빈 값을 준다", async () => {
  for (const f of [answer("깨진 답"), async () => new Response("x", { status: 500 }), async () => { throw new Error("끊김"); }]) {
    globalThis.fetch = f;
    assert.deepEqual(await read(), { core: "", tone: "heavy", films: [] });
  }
});
test("충전금이 떨어진 오류는 위로 알린다", async () => {
  globalThis.fetch = async () => new Response("insufficient_quota", { status: 429 });
  await assert.rejects(read());
});
test("단골 영화 일부와 최근 추천한 영화를 빼 달라고 한다", async () => {
  globalThis.fetch = answer({ core: "속뜻", films: [] });
  await read(["방금 본 영화"]);
  const line = answer.body.messages[1].content.split("films에 쓰지 않는 영화: ")[1];
  assert.ok(line.includes("방금 본 영화"));
  assert.equal(STAPLES.filter((t) => line.split(", ").includes(t)).length, STAPLE_SKIP);
});
test("제목은 띄어쓰기와 부호가 달라도 찾고, 연도가 다른 같은 제목은 받지 않는다", () => {
  const movies = [
    { title: "허니", originalTitle: "Honey", year: 2003 },
    { title: "허니", originalTitle: "Bal", year: 2010 },
    { title: "사랑도 통역이 되나요?", originalTitle: "Lost in Translation", year: 2003 },
    { title: "연도 없음", originalTitle: "", year: null },
  ];
  const find = (title, year) => findFilms(movies, [{ title, year }]);
  assert.deepEqual(find("허니", 2010), [1]);
  assert.deepEqual(find("허니", 1995), []);
  assert.deepEqual(find("사랑도 통역이 되나요", 2004), [2]);
  assert.deepEqual(find("lost in translation", 2003), [2]);
  assert.deepEqual(find("지어낸 영화", 2003), []);
  assert.deepEqual(find("연도 없음", 2003), []);
  assert.deepEqual(find("???", 2003), []);
});
test("zscore는 평균 0으로 맞추고, 모두 같은 값이어도 나누기 오류가 없다", () => {
  assert.ok(Math.abs(zscore(Float32Array.from([1, 2, 3])).reduce((a, b) => a + b, 0)) < 1e-5);
  assert.deepEqual([...zscore(Float32Array.from([2, 2]))], [0, 0]);
});
