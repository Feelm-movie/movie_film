import { expect, test, type Page } from "@playwright/test";
import {
  copy,
  goToResult,
  input,
  mockApi,
  overflowsSideways,
  send,
  skipButton,
} from "./helpers";

// 가로로 든 아이패드 (12/26 태오 시안): 홈과 고르기는 두 단, 책장은 두 개, 종이는 두 장.
// 폰, 세로 아이패드, 마우스를 쓰는 PC는 전과 같아야 한다
const j = copy.journal;
const SIZES = [
  ["아이패드 11", 1210, 802],
  ["아이패드 미니", 1133, 660],
  ["아이패드 13", 1366, 950],
] as const;

test.use({ hasTouch: true, isMobile: true });
// 화면 크기를 직접 정하므로 폰과 PC 설정에서 두 번 돌릴 필요가 없다
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "pc", "화면 크기를 테스트가 직접 정한다");
});

const box = async (l: import("@playwright/test").Locator) =>
  (await l.boundingBox())!;

const toShelf = async (page: Page) => {
  await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
  const jr = page.getByRole("dialog", { name: j.title });
  await expect(jr.locator(".tp-chosen")).toBeVisible({ timeout: 30_000 });
  await jr.locator(".tp-toshelf").click();
  await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
  return jr;
};
const seedPages = (page: Page) =>
  page.addInitScript(() => {
    if (localStorage.getItem("feelm:journal")) return;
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
        p("2026-01-01", "새해 첫 기록"),
        p("2026-01-02", "둘째 날 기록"),
      ]),
    );
  });

for (const [name, width, height] of SIZES)
  test(`${name}: 말은 왼쪽, 적고 고르는 것은 오른쪽에 있고 보러 가기가 첫 화면에 보인다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await mockApi(page);
    await page.goto("/");
    const title = await box(page.getByRole("heading", { level: 1 }));
    const field = await box(input(page));
    expect(field.x).toBeGreaterThan(title.x + title.width);
    // 자판이 올라와도 가려지지 않게 화면 위쪽 절반 안에 있다
    expect(field.y + field.height).toBeLessThan(height / 2);
    expect(await overflowsSideways(page)).toBe(false);

    await send(page);
    const question = await box(page.locator("#dir-q"));
    const skip = await box(skipButton(page));
    expect(skip.x).toBeGreaterThan(question.x + question.width);
    expect(skip.y + skip.height).toBeLessThan(height);
    expect(await overflowsSideways(page)).toBe(false);

    await goToResult(page);
    const go = page.locator('a[href*="example.com/watch"]:visible').first();
    await expect(go).toBeVisible();
    // 떠오르는 움직임이 끝난 자리를 잰다
    await expect
      .poll(async () => {
        const b = await box(go);
        return b.y + b.height;
      })
      .toBeLessThanOrEqual(height);
    expect(await overflowsSideways(page)).toBe(false);
  });

for (const [name, width, height] of SIZES)
  test(`${name}: 책장 두 개가 한 화면에 서고 모든 타자기를 넘기지 않고 누른다`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height });
    await mockApi(page);
    await page.goto("/");
    const jr = await toShelf(page);
    const names = Object.values(j.typewriters);
    await expect(jr.locator(".tp-spot:not(.tp-spot-posters)")).toHaveCount(
      names.length,
    );
    for (const n of names) {
      const b = await box(jr.getByRole("button", { name: n, exact: true }));
      expect(b.x, n).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, n).toBeLessThanOrEqual(width);
      expect(b.y + b.height, n).toBeLessThanOrEqual(height);
    }
    await expect(jr.locator(".tp-nav, .tp-dots")).toHaveCount(0);
    // 스탠드가 글 아래에 있다
    const title = await box(jr.locator(".tp-shelf-title"));
    expect(
      Number(await jr.locator(".tp-stage3d").getAttribute("data-lamp-top")),
    ).toBeGreaterThan(title.y + title.height);
  });

test("아이패드를 돌리면 책장은 하나씩, 다시 돌리면 두 개가 된다", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1210, height: 802 });
  await mockApi(page);
  await page.goto("/");
  const jr = await toShelf(page);
  const spots = jr.locator(".tp-spot:not(.tp-spot-posters)");
  const all = Object.keys(j.typewriters).length;
  await expect(spots).toHaveCount(all);
  await page.setViewportSize({ width: 834, height: 1178 });
  await expect(jr.locator(".tp-nav")).toHaveCount(1);
  await expect.poll(() => spots.count()).toBeLessThan(all);
  await page.setViewportSize({ width: 1210, height: 802 });
  await expect(jr.locator(".tp-nav")).toHaveCount(0);
  await expect(spots).toHaveCount(all);
});

test("종이 두 장이 나란히 놓이고, 한 장씩 넘어가며, 왼쪽 장에도 바로 쓴다", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1210, height: 802 });
  await seedPages(page);
  await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
  const jr = page.getByRole("dialog", { name: j.title });
  await expect(jr.locator(".tp-chosen")).toBeVisible({ timeout: 30_000 });
  await jr.getByRole("button", { name: j.pick }).click();

  const papers = jr.locator(".jr-paper");
  await expect(papers).toHaveCount(3);
  const inView = async (i: number) => {
    const b = await box(papers.nth(i));
    return b.x >= 0 && b.x + b.width <= 1210;
  };
  // 오늘 장이 오른쪽, 그 앞 장이 왼쪽
  await expect.poll(() => inView(2)).toBe(true);
  expect(await inView(1)).toBe(true);
  expect((await box(papers.nth(1))).x).toBeLessThan(
    (await box(papers.nth(2))).x,
  );
  await expect(papers.nth(1)).toHaveCSS("opacity", "1");

  // 한 번 넘기면 한 장만 넘어간다
  await jr.getByRole("button", { name: j.prev }).click();
  await expect.poll(() => inView(0)).toBe(true);
  await expect.poll(() => inView(1)).toBe(true);
  await expect(papers.nth(1)).toHaveClass(/jr-on/);

  // 왼쪽 장의 고치기: 그 장에서 바로 고쳐 저장된다
  await papers.nth(0).getByRole("button", { name: j.edit }).click();
  const note = papers.nth(0).getByRole("textbox", { name: j.after });
  await note.fill("새해 첫 기록을 고쳤다");
  await papers.nth(0).getByRole("button", { name: j.save }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("feelm:journal") ?? "[]")[0].note,
      ),
    )
    .toBe("새해 첫 기록을 고쳤다");
  expect(await overflowsSideways(page)).toBe(false);
});

test("세로로 들면 전과 같이 한 단이다", async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1178 });
  await mockApi(page);
  await page.goto("/");
  const title = await box(page.getByRole("heading", { level: 1 }));
  const field = await box(input(page));
  expect(field.y).toBeGreaterThan(title.y + title.height);
});
