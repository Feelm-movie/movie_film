import { expect, test, type Page } from "@playwright/test";
import { MAX_DISLIKED } from "../types/api";
import { SENTENCE, copy, goToResult, mockApi, recommendOk, retryCard, send, skipButton } from "./helpers";

// "이 영화 제외하기"(싫어요)를 누른 영화를 브라우저에 기억했다가 다음 추천 요청에 disliked로 보낸다 (lib/client/seen.ts).
// 서버는 그 영화들을 추천과 고민했던 후보에서 뺀다. 여기서는 화면이 disliked를 제대로 기억하고 보내는지만 본다.
const KEY = "feelm:disliked";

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

const dislike = (page: Page) => page.getByRole("button", { name: copy.result.feedback.dislike });
const like = (page: Page) => page.getByRole("button", { name: copy.result.feedback.like });

/** "다른 영화 추천"을 누르고 그 영화가 뜰 때까지 기다린다 */
async function next(page: Page, movie: { title: string }) {
  await retryCard(page).click();
  await expect(page.getByRole("heading", { name: movie.title })).toBeVisible();
}

/** GA 스크립트는 실제 서비스 주소에서만 붙는다. 테스트에서는 가짜 gtag를 끼워서, 화면이 보내려던 이벤트를 dataLayer에 쌓아 둔다 */
const watchGa = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
    w.dataLayer = [];
    w.gtag = (...args) => w.dataLayer.push(args);
  });

/** 화면이 GA로 보내려던 이벤트 중 이름이 같은 것들에 실린 값 */
const sentParams = (page: Page, name: string) =>
  page.evaluate(
    (n) => ((window as unknown as { dataLayer?: unknown[][] }).dataLayer ?? []).filter((e) => e[0] === "event" && e[1] === n).map((e) => e[2] as Record<string, unknown>),
    name,
  );

test.describe("싫어요한 영화 기억하기 (disliked)", () => {
  test("싫어요를 누른 적이 없으면 요청에 disliked가 없다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);
    await next(page, B);

    expect(calls.recommend).toHaveLength(2);
    for (const body of calls.recommend) expect(body).not.toHaveProperty("disliked");
    expect(await stored(page)).toBeNull();
  });

  test('싫어요를 누른 직후 "다른 영화 추천"을 누르면, 방금 싫어요한 영화가 disliked 맨 앞에 들어간다', async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B, C));
    await goToResult(page);

    // 누르자마자 바로 다음 추천을 요청한다 (옛 목록을 붙잡고 있으면 여기서 disliked가 비어 나간다)
    await dislike(page).click();
    await next(page, B);
    expect(calls.recommend[1].disliked).toEqual([A]);

    // 한 번 더: 가장 최근에 싫어요한 영화가 맨 앞이다
    await dislike(page).click();
    await next(page, C);
    expect(calls.recommend[2].disliked).toEqual([B, A]);
  });

  test("좋아요를 누른 영화는 disliked에 들어가지 않는다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);

    await like(page).click();
    await next(page, B);

    expect(calls.recommend[1]).not.toHaveProperty("disliked");
    expect(await stored(page)).toBeNull();
  });

  test("새로고침한 뒤 새로 요청해도 disliked가 유지된다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);
    await dislike(page).click();
    expect(await stored(page)).toEqual([A]);

    await page.reload();
    await send(page);
    await skipButton(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();

    expect(calls.recommend[1].disliked).toEqual([A]);
  });

  test("같은 영화를 다시 싫어요해도 중복되지 않고 맨 앞으로 온다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B, A, C));
    await goToResult(page); // A
    await dislike(page).click();
    await next(page, B);
    await dislike(page).click();
    await next(page, A); // 서버가 아직 빼 주지 않아 같은 영화가 다시 나온 경우
    await dislike(page).click();
    await next(page, C);

    expect(calls.recommend[3].disliked).toEqual([A, B]); // A가 두 번 들어가지 않는다
    expect(await stored(page)).toEqual([A, B]);
  });

  test(`${MAX_DISLIKED}편을 넘으면 오래된 것부터 빠진다`, async ({ page }) => {
    const old = Array.from({ length: MAX_DISLIKED }, (_, i) => ({ id: i + 1, title: `옛 영화 ${i + 1}` })); // 1이 가장 최근, 50이 가장 오래됨
    await seed(page, old);
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page);
    expect(calls.recommend[0].disliked).toEqual(old); // 기억해 둔 50편을 그대로 보낸다

    await dislike(page).click();
    await next(page, B);

    const sent = calls.recommend[1].disliked as { id: number }[];
    expect(sent).toHaveLength(MAX_DISLIKED);
    expect(sent[0]).toEqual(A);
    expect(sent.map((s) => s.id)).not.toContain(MAX_DISLIKED); // 가장 오래된 50번이 빠졌다
    expect(await stored(page)).toHaveLength(MAX_DISLIKED);
  });

  test("저장된 값에서 모양이 틀린 항목은 버리고, 맞는 것만 보낸다", async ({ page }) => {
    await seed(page, [B, { id: "12", title: "숫자가 아닌 ID" }, { id: 7 }, null, "기생충", B, { ...C, memo: "다른 칸은 보내지 않는다" }]);
    const calls = await mockApi(page, inOrder(A));
    await goToResult(page);

    expect(calls.recommend[0].disliked).toEqual([B, C]);
  });

  for (const [name, value] of [
    ["JSON이 아닌 글자", "{깨진 값"],
    ["배열이 아닌 값", { id: 1, title: "배열이 아님" }],
  ] as const) {
    test(`저장된 값이 깨져 있어도(${name}) 추천은 그대로 되고, 싫어요도 다시 기억한다`, async ({ page }) => {
      await seed(page, value);
      const calls = await mockApi(page, inOrder(A));
      await goToResult(page);

      await expect(page.getByRole("heading", { name: A.title })).toBeVisible();
      expect(calls.recommend[0]).not.toHaveProperty("disliked");

      await dislike(page).click();
      expect(await stored(page)).toEqual([A]);
    });
  }

  test("저장소를 쓸 수 없어도 추천은 되고, 이번 방문 동안은 싫어요한 영화를 보낸다", async ({ page }) => {
    await page.addInitScript(() => {
      const blocked = () => {
        throw new Error("저장소 차단");
      };
      Storage.prototype.getItem = blocked;
      Storage.prototype.setItem = blocked;
    });
    const calls = await mockApi(page, inOrder(A, B));
    await goToResult(page, undefined, { firstAsk: true }); // 저장된 값을 읽지 못해 처음 온 사람처럼 질문 화면부터 나온다
    await dislike(page).click();
    await next(page, B);

    expect(calls.recommend[1].disliked).toEqual([A]);
  });

  test("seen과 disliked는 따로 기억하고 따로 보낸다", async ({ page }) => {
    const calls = await mockApi(page, inOrder(A, B, C));
    await goToResult(page); // A: 싫어요 하지 않음
    await next(page, B);
    await dislike(page).click(); // B만 싫어요
    await next(page, C);

    expect(calls.recommend[2].seen).toEqual([B, A]);
    expect(calls.recommend[2].disliked).toEqual([B]);
  });

  // 예외는 기록(feelm:journal) 하나다. 사용자가 쓴 글을 기기에만 남기는 기능이라(12/21) 빼고 본다
  test("사용자가 쓴 문장은 기록 말고는 저장하지 않는다 (영화 ID와 제목만)", async ({ page }) => {
    await mockApi(page, inOrder(A));
    await goToResult(page);
    await dislike(page).click();

    const everything = await page.evaluate(() => JSON.stringify({ ...window.localStorage, "feelm:journal": undefined }) + JSON.stringify({ ...window.sessionStorage }));
    expect(everything).not.toContain(SENTENCE);
    expect(everything).not.toContain("지쳤");
    for (const item of (await stored(page)) as object[]) expect(Object.keys(item).sort()).toEqual(["id", "title"]);
  });
});

test.describe("싫어요로 뺀 후보 수를 GA로 보내기 (excluded_count)", () => {
  test("응답에 excluded_count가 있으면 recommend_success와 result_view에 그 값이 실려 간다", async ({ page }) => {
    await watchGa(page);
    await mockApi(page, { recommend: recommendOk(A, { meta: { latency_ms: 120, cold_start: false, on_my_ott: false, excluded_count: 2 } }) });
    await goToResult(page);

    const success = await sentParams(page, "recommend_success");
    const view = await sentParams(page, "result_view");
    expect(success).toHaveLength(1);
    expect(view).toHaveLength(1);
    expect(success[0].excluded_count).toBe(2);
    expect(view[0].excluded_count).toBe(2);
  });

  test("0도 그대로 보낸다 (서버가 세어 보니 0편)", async ({ page }) => {
    await watchGa(page);
    await mockApi(page, { recommend: recommendOk(A, { meta: { latency_ms: 120, cold_start: false, on_my_ott: false, excluded_count: 0 } }) });
    await goToResult(page);

    expect((await sentParams(page, "recommend_success"))[0].excluded_count).toBe(0);
    expect((await sentParams(page, "result_view"))[0].excluded_count).toBe(0);
  });

  test("응답에 excluded_count가 없으면 그 칸을 보내지 않는다", async ({ page }) => {
    await watchGa(page);
    await mockApi(page, inOrder(A));
    await goToResult(page);

    expect((await sentParams(page, "recommend_success"))[0]).not.toHaveProperty("excluded_count");
    expect((await sentParams(page, "result_view"))[0]).not.toHaveProperty("excluded_count");
  });
});
