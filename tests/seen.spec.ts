import { expect, test, type Page } from "@playwright/test";
import { MAX_SEEN } from "../types/api";
import { SENTENCE, goToResult, mockApi, recommendOk, rejects, retryCard, send, skipButton } from "./helpers";

// 최근 추천받은 영화를 브라우저에 기억했다가 다음 추천 요청에 seen으로 보낸다 (lib/client/seen.ts).
// 서버는 그 영화들을 빼고 고른다. 여기서는 화면이 seen을 제대로 기억하고 보내는지만 본다.
const KEY = "feelm:seen";

const A = { id: 496243, title: "기생충" };
const B = { id: 508442, title: "리틀 포레스트" };
const C = { id: 372058, title: "너의 이름은." };

/** 요청 순서대로 다른 영화를 돌려준다. 목록이 끝나면 마지막 영화를 계속 준다 */
const inOrder = (...movies: { id: number; title: string }[]) => ({
  recommend: (_body: Record<string, unknown>, nth: number) => recommendOk(movies[Math.min(nth, movies.length) - 1]),
});

const stored = (page: Page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null"), KEY);

/** 페이지가 열리기 전에 저장소에 값을 넣어 둔다 (이미 값이 있으면 건드리지 않아서, 새로고침해도 덮어쓰지 않는다) */
const seed = (page: Page, value: unknown) =>
  page.addInitScript(
    ([key, raw]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, raw);
    },
    [KEY, typeof value === "string" ? value : JSON.stringify(value)] as const,
  );

test.describe("최근 추천받은 영화 기억하기 (seen)", () => {
  test("처음 추천 요청에는 seen이 없다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(calls.recommend).toHaveLength(1);
    expect(calls.recommend[0].seen ?? []).toEqual([]);
  });

  test('결과 화면이 뜬 직후 "다른 영화 추천"을 누르면, 방금 본 영화가 seen 맨 앞에 들어간다', async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B, C));
    await goToResult(page);

    // 결과가 뜨자마자 바로 누른다 (옛 목록을 붙잡고 있으면 여기서 seen이 비어 나간다)
    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();
    expect(calls.recommend[1].seen).toEqual([A]);

    // 한 번 더: 가장 최근에 본 영화가 맨 앞이다
    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: C.title })).toBeVisible();
    expect(calls.recommend[2].seen).toEqual([B, A]);
  });

  test("결과 화면이 뜰 때 기억한다 (보러 가기를 누르지 않아도)", async ({ page }) => {
    await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(await stored(page)).toEqual([A]);
  });

  test("새로고침한 뒤 새로 요청해도 seen이 유지된다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);

    await page.reload();
    await send(page);
    await skipButton(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();

    expect(calls.recommend[1].seen).toEqual([A]);
    expect(await stored(page)).toEqual([B, A]);
  });

  test("같은 영화가 다시 나오면 중복되지 않고 맨 앞으로 온다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B, A, C));
    await goToResult(page); // A
    await retryCard(page).click(); // B
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();
    await retryCard(page).click(); // 다시 A
    await expect(page.getByRole("heading", { name: A.title })).toBeVisible();
    await retryCard(page).click(); // C
    await expect(page.getByRole("heading", { name: C.title })).toBeVisible();

    expect(calls.recommend[3].seen).toEqual([A, B]); // A가 두 번 들어가지 않는다
    expect(await stored(page)).toEqual([C, A, B]);
  });

  test(`${MAX_SEEN}편을 넘으면 오래된 것부터 빠진다`, async ({ page }) => {
    const old = Array.from({ length: MAX_SEEN }, (_, i) => ({ id: i + 1, title: `옛 영화 ${i + 1}` })); // 1이 가장 최근, 마지막 번호(MAX_SEEN)가 가장 오래됨
    await seed(page, old);
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);
    expect(calls.recommend[0].seen).toEqual(old); // 기억해 둔 목록(300편)을 그대로 보낸다

    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();

    const sent = calls.recommend[1].seen as { id: number }[];
    expect(sent).toHaveLength(MAX_SEEN);
    expect(sent[0]).toEqual(A);
    expect(sent.map((s) => s.id)).not.toContain(MAX_SEEN); // 가장 오래된 마지막 번호가 빠졌다
    expect(await stored(page)).toHaveLength(MAX_SEEN);
  });

  test("저장된 값에서 모양이 틀린 항목은 버리고, 맞는 것만 보낸다", async ({ page }) => {
    await seed(page, [
      B,
      { id: "12", title: "숫자가 아닌 ID" },
      { id: 7 }, // 제목 없음
      { id: -3, title: "음수 ID" },
      { id: 8, title: "" },
      { id: 9, title: "가".repeat(101) }, // 서버가 받지 않는 길이
      null,
      "기생충",
      B, // 같은 영화가 두 번
      { ...C, memo: "다른 칸은 보내지 않는다" },
    ]);
    const calls = await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(calls.recommend[0].seen).toEqual([B, C]);
    expect(await stored(page)).toEqual([A, B, C]); // 다시 저장할 때 깨끗한 목록으로 바뀐다
  });

  for (const [name, value] of [
    ["JSON이 아닌 글자", "{깨진 값"],
    ["배열이 아닌 값", { id: 1, title: "배열이 아님" }],
  ] as const) {
    test(`저장된 값이 깨져 있어도(${name}) 추천은 그대로 된다`, async ({ page }) => {
      await seed(page, value);
      const calls = await mockApi(page, inOrder(A));
      await goToResult(page);

      await expect(page.getByRole("heading", { name: A.title })).toBeVisible();
      expect(calls.recommend[0].seen ?? []).toEqual([]);
      expect(await stored(page)).toEqual([A]);
    });
  }

  test("저장소를 쓸 수 없어도 추천은 되고, 이번 방문 동안은 본 영화를 뺀다", async ({ page }) => {
    await page.addInitScript(() => {
      const blocked = () => {
        throw new Error("저장소 차단");
      };
      Storage.prototype.getItem = blocked;
      Storage.prototype.setItem = blocked;
    });
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page, undefined, { firstAsk: true }); // 저장된 값을 읽지 못해 처음 온 사람처럼 질문 화면부터 나온다
    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();

    expect(calls.recommend[1].seen).toEqual([A]);
  });

  // 예외는 기록(feelm:journal) 하나다. 사용자가 쓴 글을 기기에만 남기는 기능이라(12/21) 빼고 본다
  test("사용자가 쓴 문장은 기록 말고는 저장하지 않는다 (영화 ID와 제목만)", async ({ page }) => {
    await mockApi(page, inOrder(A));
    await goToResult(page);

    const everything = await page.evaluate(() => JSON.stringify({ ...window.localStorage, "feelm:journal": undefined }) + JSON.stringify({ ...window.sessionStorage }));
    expect(everything).not.toContain(SENTENCE);
    expect(everything).not.toContain("지쳤");
    for (const item of (await stored(page)) as object[]) expect(Object.keys(item).sort()).toEqual(["id", "title"]);
  });
});

// 12/22: 같은 영화가 다시 보이지 않게 하는 두 가지.
// - 5편 목록에 나왔지만 뽑히지 않은 후보를 기억했다가 passed로 보낸다(서버가 빼지 않고 뒤로 미룬다)
// - 기록(종이)에 남긴 영화를 요청의 seen 뒤에 합쳐 보낸다(저장된 feelm:seen은 그대로)
const PASSED_KEY = "feelm:passed";
const LOST = rejects(4).map((r) => ({ id: r.id, title: r.title })); // 가짜 응답에 늘 함께 오는 후보 4편
const storedPassed = (page: Page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null"), PASSED_KEY);
const seedKey = (page: Page, key: string, value: unknown) =>
  page.addInitScript(
    ([k, raw]) => {
      if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, raw);
    },
    [key, JSON.stringify(value)] as const,
  );

test.describe("뽑히지 않은 후보 기억하기 (passed)", () => {
  test("처음 추천 요청에는 passed가 없고, 결과가 뜨면 함께 나온 후보 4편을 기억해 다음 요청에 보낸다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);
    expect(calls.recommend[0].passed ?? []).toEqual([]);
    expect(await storedPassed(page)).toEqual(LOST); // 영화 ID와 제목만 저장한다(포스터나 탈락 이유는 저장하지 않는다)

    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();
    expect(calls.recommend[1].passed).toEqual(LOST);
    expect(calls.recommend[1].seen).toEqual([A]); // 추천 1편은 지금처럼 seen으로 간다. 후보는 seen에 넣지 않는다
  });

  test("새로고침한 뒤에도 passed가 유지되고, seen에 있는 영화는 빼고 보낸다", async ({ page }) => {
    await seedKey(page, PASSED_KEY, [B, C, { id: "x", title: "모양이 틀린 항목" }]);
    await seedKey(page, KEY, [C]);
    const calls = await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(calls.recommend[0].passed).toEqual([B]); // C는 seen에 있어 어차피 빠지므로 보내지 않는다
    expect(await storedPassed(page)).toEqual([...LOST, B, C]); // 최근 것이 앞이고, 틀린 항목은 버린다
  });
});

test.describe("기록에 남긴 영화는 다시 추천하지 않는다", () => {
  const D = { id: 129, title: "센과 치히로의 행방불명" };
  const pageOf = (day: string, at: number, movie: { id: number; title: string } | null) => ({
    id: day,
    day,
    mood: "그날의 기분",
    movie: movie && { ...movie, poster: "/p.jpg" },
    after: null,
    note: "",
    at,
  });

  test("기록 속 영화를 요청의 seen 뒤에 합쳐 보내고, 저장된 seen은 바꾸지 않는다", async ({ page }) => {
    await seedKey(page, "feelm:journal", [pageOf("2026-12-01", 1, D), pageOf("2026-12-02", 2, null), pageOf("2026-12-03", 3, B)]);
    await seedKey(page, KEY, [B]);
    const calls = await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(calls.recommend[0].seen).toEqual([B, D]); // B는 한 번만, 기록에만 있는 D가 뒤에 붙는다
    expect(await stored(page)).toEqual([A, B]); // feelm:seen에는 기록 속 영화를 섞어 넣지 않는다
  });

  test("seen이 비어 있어도 기록 속 영화는 보낸다", async ({ page }) => {
    await seedKey(page, "feelm:journal", [pageOf("2026-12-01", 1, D)]);
    const calls = await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(calls.recommend[0].seen).toEqual([D]);
  });
});
