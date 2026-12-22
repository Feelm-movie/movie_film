import { expect, test, type Page } from "@playwright/test";
import { MAX_SHOWN } from "../types/api";
import { apiError, copy, goToResult, input, mockApi, recommendOk, rejects, retryCard, send, skipButton } from "./helpers";

// "다른 영화 추천"을 거듭 눌러 이 감정·방향으로 보여 줄 영화가 더 없을 때의 안내 (11/27 태오 시안).
// 처음으로 돌려보내지 않고 "이 마음에 맞는 영화는 다 보여 드렸어요."를 띄운다.
// 서버가 no_more로 답하면 띄운다 (types/api.ts). 화면은 이 문장으로 지나간 영화를 shown에 모아 보내고, 서버가 그 영화들을 빼고 고른다.

const A = { id: 496243, title: "기생충" };
const B = { id: 508442, title: "리틀 포레스트" };
// 가짜 응답에 매번 들어 있는 고민했던 후보 4편 (shown에는 ID와 제목만 들어간다)
const REJECTS = rejects(4).map(({ id, title }) => ({ id, title }));

const notice = (page: Page) => page.getByRole("main").getByRole("status").filter({ hasText: copy.noMore.message.split("\n")[0] });
const fresh = (page: Page) => page.getByRole("button", { name: copy.noMore.fresh });
const back = (page: Page) => page.getByRole("button", { name: copy.noMore.back });

/** 앞의 영화들을 차례로 추천하고, 그다음부터는 "다 보여 줬음"으로 답한다 */
const thenNoMore = (...movies: { id: number; title: string }[]) => ({
  recommend: (_body: Record<string, unknown>, nth: number) => (nth <= movies.length ? recommendOk(movies[nth - 1]) : apiError("no_more")),
});

test.describe("추천을 다 보여 줬을 때 안내", () => {
  test('"다른 영화 추천"에 다 보여 줬다는 답이 오면 오류 화면 대신 안내가 뜬다', async ({ page }) => {
    await mockApi(page, thenNoMore(A));
    await goToResult(page);
    await retryCard(page).click();

    await expect(notice(page)).toBeVisible();
    await expect(fresh(page)).toBeVisible();
    await expect(back(page)).toBeVisible();
    // 오류가 아니다: 오류 화면과 "다시 시도"는 없다
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("button", { name: copy.error.retry })).toHaveCount(0);
  });

  // 서버가 no_more를 보내기 전까지 쓰던 임시 신호. 서버 구현이 머지되면 화면 코드와 함께 지운다
  test('"다른 영화 추천"에 no_provider가 와도 아직은 안내가 뜬다 (서버 구현 전까지)', async ({ page }) => {
    await mockApi(page, { recommend: (_body, nth) => (nth === 1 ? recommendOk(A) : apiError("no_provider")) });
    await goToResult(page);
    await retryCard(page).click();

    await expect(notice(page)).toBeVisible();
    await expect(page.getByText(copy.error.messages.no_provider)).toHaveCount(0);
  });

  test('"방금 영화 다시 보기"를 누르면 직전 결과로 돌아가고, 추천을 다시 요청하지 않는다', async ({ page }) => {
    const calls = await mockApi(page, thenNoMore(A, B));
    await goToResult(page);
    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();
    await retryCard(page).click();
    await expect(notice(page)).toBeVisible();

    await back(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible(); // 맨 처음 영화가 아니라 방금 본 영화
    expect(calls.recommend).toHaveLength(3);
  });

  test('"다른 마음으로 찾기"를 누르면 첫 화면으로 돌아간다', async ({ page }) => {
    await mockApi(page, thenNoMore(A));
    await goToResult(page);
    await retryCard(page).click();
    await expect(notice(page)).toBeVisible();

    await fresh(page).click();
    await expect(input(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test("안내에서 뒤로 가기를 누르면 방향 고르기로 돌아간다", async ({ page }) => {
    await mockApi(page, thenNoMore(A));
    await goToResult(page);
    await retryCard(page).click();
    await expect(notice(page)).toBeVisible();

    await page.goBack();
    await expect(skipButton(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test("다시 돌아간 결과에서 한 번 더 눌러도 안내가 다시 뜬다", async ({ page }) => {
    await mockApi(page, thenNoMore(A));
    await goToResult(page);
    await retryCard(page).click();
    await back(page).click();
    await expect(page.getByRole("heading", { name: A.title })).toBeVisible();

    await retryCard(page).click();
    await expect(notice(page)).toBeVisible();
  });

  test("다른 영화 추천이 다른 오류로 실패한 뒤 다시 시도했을 때도, 다 보여 줬으면 안내가 뜬다", async ({ page }) => {
    await mockApi(page, {
      recommend: (_body, nth) => (nth === 1 ? recommendOk(A) : nth === 2 ? apiError("timeout") : apiError("no_more")),
    });
    await goToResult(page);
    await retryCard(page).click();
    await page.getByRole("button", { name: copy.error.retry }).click();

    await expect(notice(page)).toBeVisible();
  });

  test("첫 추천에서 볼 수 있는 곳이 없으면 지금처럼 오류 화면이 뜬다 (안내가 아니다)", async ({ page }) => {
    await mockApi(page, { recommend: apiError("no_provider") });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(page.getByRole("main").getByRole("alert")).toContainText(copy.error.messages.no_provider);
    await expect(notice(page)).toHaveCount(0);
  });

  test("뒤로 가서 방향을 다시 골랐을 때 다 보여 줬다는 답이 와도 안내가 뜨고, 방금 영화로 돌아갈 수 있다", async ({ page }) => {
    await mockApi(page, thenNoMore(A));
    await goToResult(page);
    await page.goBack();
    await skipButton(page).click(); // "다른 영화 추천"이 아니라 방향 고르기에서 보낸 요청

    await expect(notice(page)).toBeVisible();
    await back(page).click();
    await expect(page.getByRole("heading", { name: A.title })).toBeVisible();
    // 결과에서 뒤로 가면 평소처럼 방향 고르기다
    await page.goBack();
    await expect(skipButton(page)).toBeVisible();
  });

  // 약속(types/api.ts): shown이 빈 첫 추천에는 no_more가 오지 않는다. 그래도 오면 돌아갈 결과가 없어 안내를 띄울 수 없다
  test("첫 추천에 no_more가 잘못 와도 빈 화면이 아니라 오류 화면이 뜬다", async ({ page }) => {
    await mockApi(page, { recommend: apiError("no_more") });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(page.getByRole("main").getByRole("alert")).toContainText(copy.error.messages.no_provider);
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe("이 문장으로 지나간 영화 보내기 (shown)", () => {
  test("첫 추천 요청에는 shown이 없다", async ({ page }) => {
    const calls = await mockApi(page, thenNoMore(A));
    await goToResult(page);

    expect(calls.recommend).toHaveLength(1);
    expect(calls.recommend[0].shown).toBeUndefined();
  });

  test('"다른 영화 추천"을 누르면 지나간 추천 1편과 고민했던 후보를 최근 것부터 보낸다', async ({ page }) => {
    const calls = await mockApi(page, thenNoMore(A, B));
    await goToResult(page);
    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();
    expect(calls.recommend[1].shown).toEqual([A, ...REJECTS]);

    // 한 번 더: 방금 본 영화가 맨 앞이고, 같은 영화는 한 번만 들어간다
    await retryCard(page).click();
    await expect(notice(page)).toBeVisible();
    expect(calls.recommend[2].shown).toEqual([B, ...REJECTS, A]);
  });

  test(`${MAX_SHOWN}편까지만 보낸다`, async ({ page }) => {
    test.slow(); // 추천을 스무 번 넘게 받는다
    // 회차마다 새 영화 1편과 새 후보 4편이 지나간다
    const calls = await mockApi(page, {
      recommend: (_body, nth) =>
        recommendOk(
          { id: nth, title: `영화 ${nth}` },
          { rejects: rejects(4).map((r, i) => ({ ...r, id: nth * 100 + i, title: `후보 ${nth}-${i}` })) },
        ),
    });
    await goToResult(page);
    const rounds = MAX_SHOWN / 5 + 1; // 한도를 한 회차 넘긴다
    for (let n = 2; n <= rounds + 1; n++) {
      await retryCard(page).click();
      await expect(page.getByRole("heading", { name: `영화 ${n}`, exact: true })).toBeVisible();
    }

    const last = calls.recommend[rounds].shown as { id: number; title: string }[];
    expect(last).toHaveLength(MAX_SHOWN);
    expect(last[0]).toEqual({ id: rounds, title: `영화 ${rounds}` }); // 가장 최근 것이 맨 앞
    expect(last.some((m) => m.id === 1)).toBe(false); // 가장 오래된 것부터 빠진다
  });

  test("새 문장을 보내면 비운다", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "폰 배치에서는 쓰는 동안 로고가 없다(12/21 태오 결정). 로고로 처음 가는 길은 PC에서만 본다");
    const calls = await mockApi(page, thenNoMore(A, B));
    await goToResult(page);
    await page.getByRole("button", { name: copy.logoLabel }).click();
    await send(page, "오늘은 그냥 웃고 싶어요");
    await skipButton(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();

    expect(calls.recommend[1].shown).toBeUndefined();
  });

  test("브라우저에 저장하지 않는다 (새로고침하면 사라진다)", async ({ page }) => {
    const calls = await mockApi(page, thenNoMore(A, B));
    await goToResult(page);
    // shown은 저장하지 않는다. 후보 제목이 저장되는 곳은 뽑히지 않은 후보 목록(feelm:passed, 12/22) 하나뿐이다 (seen에는 추천 1편만 들어간다)
    const saved = await page.evaluate(() => {
      const all: Record<string, string> = { ...window.localStorage, ...window.sessionStorage };
      delete all["feelm:passed"];
      return JSON.stringify(all);
    });
    expect(saved).not.toContain(REJECTS[0].title);

    await page.reload();
    await send(page);
    await skipButton(page).click();
    await expect(page.getByRole("heading", { name: B.title })).toBeVisible();
    expect(calls.recommend[1].shown).toBeUndefined();
  });
});
