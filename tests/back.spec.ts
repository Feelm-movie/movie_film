import { expect, test, type Page } from "@playwright/test";
import { SENTENCE, copy, emotionOk, goToResult, input, mockApi, recommendOk, retryCard, send, skipButton, skipMood } from "./helpers";

// 브라우저 뒤로 가기·앞으로 가기 (QA 중-6): 주소는 그대로 두고 방문 기록에 단계만 쌓아서, 뒤로 가기가 사이트 밖이 아니라 앞 단계로 간다
// 단계: 입력 화면 → 문장을 보낸 뒤(방향 고르기) → 추천 결과

/** GA 스크립트는 실제 서비스 주소에서만 붙는다. 테스트에서는 가짜 gtag를 끼워서, 화면이 보내려던 이벤트를 dataLayer에 쌓아 둔다 */
const watchGa = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
    w.dataLayer = [];
    w.gtag = (...args) => w.dataLayer.push(args);
  });

/** 화면이 GA로 보내려던 이벤트 중 이름이 같은 것의 개수 */
const sentEvents = (page: Page, name: string) =>
  page.evaluate((n) => ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).filter((e) => e[0] === "event" && e[1] === n).length, name);

/** 방문 기록에 적어 둔 단계 깊이 (0 = 입력 화면) */
const depth = (page: Page) => page.evaluate(() => Number(window.history.state?.feelm ?? 0));

test.describe("뒤로 가기", () => {
  test("결과에서 뒤로 가면 방향 고르기로, 한 번 더 가면 입력 화면으로 돌아온다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    const url = page.url();

    await page.goBack();
    await expect(skipButton(page)).toBeVisible();
    await expect(retryCard(page)).toHaveCount(0);
    expect(page.url()).toBe(url); // 주소는 바뀌지 않는다 (사용자가 쓴 문장이 주소에 들어가지 않는다)

    await page.goBack();
    await expect(input(page)).toBeVisible();
    await expect(skipButton(page)).toHaveCount(0);
    expect(await depth(page)).toBe(0);
  });

  test("뒤로 갔다가 앞으로 가면 같은 추천이 다시 보이고, 다시 본 것은 GA에 또 세지 않는다", async ({ page }) => {
    await watchGa(page);
    const calls = await mockApi(page);
    await goToResult(page);
    expect(await sentEvents(page, "result_view")).toBe(1);
    expect(await sentEvents(page, "direction_shown")).toBe(1);

    await page.goBack();
    await expect(skipButton(page)).toBeVisible();
    await page.goForward();
    await expect(retryCard(page)).toBeVisible();
    await expect(page.getByRole("heading", { name: "기생충" })).toBeVisible();

    expect(calls.recommend).toHaveLength(1); // 추천을 다시 요청하지 않는다
    expect(await sentEvents(page, "result_view")).toBe(1);
    expect(await sentEvents(page, "direction_shown")).toBe(1);
  });

  test("뒤로 가서 다른 방향을 고르면 새 추천을 받는다", async ({ page }) => {
    await watchGa(page);
    const calls = await mockApi(page, {
      recommend: (_body, nth) => recommendOk(nth === 1 ? {} : { id: 2, title: "리틀 포레스트" }),
    });
    await goToResult(page);

    await page.goBack();
    await page.getByRole("button", { name: copy.direction.labels.tired.energy! }).click();
    await skipMood(page);
    await expect(page.getByRole("heading", { name: "리틀 포레스트" })).toBeVisible();

    expect(calls.recommend).toHaveLength(2);
    expect(calls.recommend[1]).toMatchObject({ emotion: "tired", direction: "energy" });
    expect(await sentEvents(page, "result_view")).toBe(2);
    expect(await sentEvents(page, "direction_shown")).toBe(1); // 방향 고르기를 다시 본 것은 세지 않는다
    expect(await sentEvents(page, "direction_select")).toBe(2); // 방향을 고른 것은 실제 행동이라 둘 다 센다
    expect(await depth(page)).toBe(2);
  });

  test("다시 추천받기를 여러 번 해도 뒤로 가기 한 번이면 방향 고르기로 돌아온다", async ({ page }) => {
    await mockApi(page, {
      recommend: (_body, nth) => recommendOk({ id: nth, title: `영화 ${nth}` }),
    });
    await goToResult(page);
    await retryCard(page).click();
    await expect(page.getByRole("heading", { name: "영화 2" })).toBeVisible();
    expect(await depth(page)).toBe(2);

    await page.goBack();
    await expect(skipButton(page)).toBeVisible();
  });

  test("응답을 기다리는 중에 뒤로 가면 입력 화면으로 돌아오고, 바로 다시 보낼 수 있다", async ({ page }) => {
    const calls = await mockApi(page, { emotion: (_body, nth) => (nth === 1 ? "hang" : emotionOk()) });
    await page.goto("/");
    await send(page);
    await expect(page.getByText(copy.reading.status)).toBeVisible();

    await page.goBack();
    await expect(input(page)).toBeVisible();

    await send(page, "다시 적어 볼게요");
    await expect(skipButton(page)).toBeVisible();
    expect(calls.emotion[1]).toMatchObject({ text: "다시 적어 볼게요" });
  });

  test("로고를 눌러 처음으로 돌아가면 방문 기록도 처음 자리로 돌아간다", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "폰 배치에서는 쓰는 동안 로고가 없다(12/21 태오 결정). 로고로 처음 가는 길은 PC에서만 본다");
    await mockApi(page);
    await goToResult(page);

    await page.getByRole("button", { name: copy.logoLabel }).click();
    await expect(input(page)).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);

    // 여기서 다시 보내도 평소처럼 이어진다
    await send(page, SENTENCE);
    await expect(skipButton(page)).toBeVisible();
    expect(await depth(page)).toBe(1);
  });

  test("결과 화면에서 새로고침하면 입력 화면으로 돌아오고, 방문 기록도 처음 자리로 돌아간다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);

    await page.reload();
    await expect(input(page)).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);
    await expect(retryCard(page)).toHaveCount(0);
  });
});
