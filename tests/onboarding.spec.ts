import { expect, test } from "@playwright/test";
import { copy, mockApi } from "./helpers";

// 처음 온 사람에게 질문 화면보다 먼저 덮이는 세 장면짜리 온보딩 (12/21 시안).
// 기분 칩 → 방향 칩 → 카드 한 장 → "내 OTT 고르고 시작하기". 언제든 "건너뛰기"로 닫을 수 있고, 닫으면 질문 화면이 떠오른다
const o = copy.ott.onboard;
const question = (page: import("@playwright/test").Page) => page.getByRole("heading", { name: copy.ott.question });

test.describe("온보딩", () => {
  test("세 장면을 눌러 지나가면 질문 화면이 나온다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(question(page)).toHaveCount(0);

    await page.getByRole("button", { name: o.s1Chips[0], exact: true }).click();
    await expect(page.getByText(o.s2Title)).toBeVisible();
    await expect(page.getByText(o.s2Read(o.s1Chips[0]))).toBeVisible();

    await page.getByRole("button", { name: o.s2Chips[1], exact: true }).click();
    const start = page.getByRole("button", { name: o.start, exact: true });
    await expect(start).toBeVisible();
    await start.click();

    await expect(page.locator(".onb")).toHaveCount(0);
    await expect(question(page)).toBeVisible();
  });

  test("건너뛰기를 누르면 바로 질문 화면이 나온다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await page.getByRole("button", { name: o.skip, exact: true }).click();
    await expect(page.locator(".onb")).toHaveCount(0);
    await expect(question(page)).toBeVisible();
  });

  test("폰에서는 온보딩에만 로고가 있고, 닫은 뒤에는 로고가 없다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await expect(page.locator(".onb-logo")).toBeVisible();
    await page.getByRole("button", { name: o.skip, exact: true }).click();
    await expect(question(page)).toBeVisible();
    const logo = page.getByRole("button", { name: copy.logoLabel });
    if (test.info().project.name === "phone") await expect(logo).toBeHidden();
    else await expect(logo).toBeVisible();
  });

  test("작은 폰(320x568)에서도 마지막 장면의 시작 버튼이 화면 안에 있다", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await page.getByRole("button", { name: o.s1Chips[0], exact: true }).click();
    await page.getByRole("button", { name: o.s2Chips[1], exact: true }).click();
    const start = page.getByRole("button", { name: o.start, exact: true });
    await expect(start).toBeVisible();
    await expect.poll(async () => (await start.boundingBox())!.y + (await start.boundingBox())!.height).toBeLessThanOrEqual(568);
  });

  test("내 OTT를 이미 고른 사람에게는 나오지 않는다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByRole("textbox")).toBeVisible();
    await expect(page.locator(".onb")).toHaveCount(0);
  });
});
