import { expect, test, type Locator, type Page } from "@playwright/test";
import { copy, goToResult, mockApi } from "./helpers";

// 탭 바의 자리와 숨기 (12/26 태오): 폰과 아이패드는 아래 가운데, PC는 오른쪽 위.
// 읽는 화면에서 내려가면 숨고, 되돌리거나 맨 끝에 닿으면 나온다
const j = copy.journal;
const bar = (page: Page) => page.getByRole("navigation", { name: j.tabsLabel });
const box = async (l: Locator) => (await l.boundingBox())!;
/** 화면 안에 다 보이는가 */
const shown = async (page: Page) => {
  const b = await box(bar(page));
  return b.y >= 0 && b.y + b.height <= page.viewportSize()!.height;
};
const scrollTo = (l: Locator, top: number | "end") =>
  l.evaluate((el, to) => {
    el.scrollTop = to === "end" ? el.scrollHeight : to;
  }, top);
const centered = async (page: Page) => {
  const b = await box(bar(page));
  const { width, height } = page.viewportSize()!;
  expect(Math.abs(b.x + b.width / 2 - width / 2)).toBeLessThan(1.5);
  expect(b.y + b.height).toBeGreaterThan(height - 40);
  // 누르는 곳은 44px 이상
  for (const item of await bar(page).getByRole("button").all()) {
    const i = await box(item);
    expect(Math.min(i.width, i.height)).toBeGreaterThanOrEqual(44);
  }
};

test.describe("손으로 누르는 화면", () => {
  test.use({ hasTouch: true, isMobile: true });
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "phone", "화면 크기를 테스트가 정한다");
  });

  for (const [name, width, height] of [
    ["폰", 390, 844],
    ["아이패드 세로", 834, 1178],
    ["아이패드 가로", 1210, 802],
    ["아이패드 13 세로", 1024, 1300],
  ] as const)
    test(`${name}: 홈에서 아래 가운데에 있다`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await mockApi(page);
      await page.goto("/");
      await expect(bar(page)).toBeVisible();
      await centered(page);
    });

  for (const [name, width, height] of [
    ["폰", 390, 700],
    ["아이패드 미니 가로", 1133, 600],
  ] as const)
    test(`${name}: 결과를 읽어 내려가면 숨고, 되돌리거나 끝에 닿으면 나온다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await mockApi(page);
      await goToResult(page);
      const main = page.locator("main");
      await expect.poll(() => shown(page)).toBe(true);
      await centered(page);
      const length = await main.evaluate((el) => el.scrollHeight);

      await scrollTo(main, 90);
      await expect.poll(() => shown(page)).toBe(false);
      // 숨어도 화면의 길이는 그대로다(길이가 바뀌면 끝에서 화면이 튄다)
      expect(await main.evaluate((el) => el.scrollHeight)).toBe(length);
      await scrollTo(main, 60);
      await expect.poll(() => shown(page)).toBe(true);
      await scrollTo(main, 95);
      await expect.poll(() => shown(page)).toBe(false);
      await scrollTo(main, "end");
      await expect.poll(() => shown(page)).toBe(true);
    });

  test("폰: 보러 가기는 탭 바 위에 있다가, 탭 바가 숨으면 바닥으로 내려온다", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await mockApi(page);
    await goToResult(page);
    const go = page.locator('a[href*="example.com/watch"]:visible').first();
    await expect
      .poll(async () => {
        const g = await box(go);
        return g.y + g.height <= (await box(bar(page))).y;
      })
      .toBe(true);
    const before = (await box(go)).y;
    await scrollTo(page.locator("main"), 120);
    await expect
      .poll(async () => (await box(go)).y - before)
      .toBeGreaterThan(50);
    const g = await box(go);
    expect(g.y + g.height).toBeLessThanOrEqual(700);
  });

  test("종이를 읽다 숨은 탭 바는 다른 장으로 넘기면 나온다", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 390, height: 700 });
    await page.addInitScript(() => {
      const p = (day: string, note: string) => ({
        id: day,
        day,
        mood: "하루의 마음",
        movie: null,
        after: null,
        note,
        at: 1,
      });
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          p("2026-01-01", "짧은 기록"),
          p("2026-01-02", "긴 기록을 한 줄씩 남긴다\n".repeat(40)),
        ]),
      );
    });
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    await expect(jr.locator(".tp-chosen")).toBeVisible({ timeout: 30_000 });
    await jr.getByRole("button", { name: j.pick }).click();
    const papers = jr.locator(".jr-paper");
    await expect(papers).toHaveCount(3);
    const rail = jr.locator(".jr-rail");
    const flip = (i: number) =>
      rail.evaluate((el, n) => {
        el.scrollLeft = n * el.clientWidth;
      }, i);
    await flip(1);
    await expect(papers.nth(1)).toHaveClass(/jr-on/);
    await expect.poll(() => shown(page)).toBe(true);
    await scrollTo(papers.nth(1), 200);
    await expect.poll(() => shown(page)).toBe(false);
    await flip(0);
    await expect(papers.nth(0)).toHaveClass(/jr-on/);
    await expect.poll(() => shown(page)).toBe(true);
    // 맨 끝까지 내려도 종이의 마지막 줄이 탭 바에 가리지 않는다
    await flip(1);
    await scrollTo(papers.nth(1), "end");
    const last = await box(papers.nth(1).locator(".jr-paper-foot"));
    expect(last.y + last.height).toBeLessThanOrEqual((await box(bar(page))).y);
  });
});

test("PC: 오른쪽 위에 있고, 읽어 내려가도 숨지 않는다", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "pc", "PC 화면에서만 본다");
  await page.setViewportSize({ width: 1440, height: 600 });
  await mockApi(page);
  await goToResult(page);
  const before = await box(bar(page));
  expect(before.y).toBeLessThan(40);
  expect(before.x + before.width).toBeGreaterThan(1380);
  await scrollTo(page.locator("main"), 120);
  await page.waitForTimeout(400);
  expect(await box(bar(page))).toEqual(before);
});
