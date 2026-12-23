import { expect, test } from "@playwright/test";
import { copy, mockApi } from "./helpers";

// 처음 온 사람에게 질문 화면보다 먼저 덮이는, 저절로 흘러가는 온보딩 (12/23 태오).
// 한 줄 → 방향과 결 → 한 편 → 기록은 저절로 넘어가고, 나이대와 성별에서만 기다린다. 화면을 누르면 다음 장면으로 바로 간다. 언제든 "건너뛰기"로 닫을 수 있고, 닫으면 질문 화면이 떠오른다
const o = copy.ott.onboard;
/** 화면을 눌러 저절로 흘러가는 네 장면을 지나 마지막 장면까지 간다 */
async function tapThrough(page: import("@playwright/test").Page) {
  for (let i = 0; i < 4; i++) {
    await expect(page.locator(".onb-title:not(.onb-leave)")).toHaveText(o.titles[i]);
    await page.getByRole("button", { name: o.next, exact: true }).click();
  }
  await expect(page.locator(".onb-title:not(.onb-leave)")).toHaveText(o.titles[4]);
}
const question = (page: import("@playwright/test").Page) => page.getByRole("heading", { name: copy.ott.question });

test.describe("온보딩", () => {
  test("손대지 않아도 네 장면이 저절로 넘어가고, 마지막 장면에서 기다린다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    for (const title of o.titles) await expect(page.locator(".onb-title:not(.onb-leave)")).toHaveText(title, { timeout: 9_000 });
    await expect(page.getByRole("button", { name: o.next, exact: true })).toHaveCount(0); // 마지막 장면은 눌러도 넘어가지 않는다
    await page.waitForTimeout(1_500);
    await expect(page.locator(".onb")).toBeVisible();
  });

  test("눌러서 빨리 넘기고 나이대와 성별을 고르면 질문 화면이 나온다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await tapThrough(page);

    // 마지막 장면: 나이대와 성별을 둘 다 골라야 시작 버튼이 켜진다
    const start = page.getByRole("button", { name: o.start, exact: true });
    await expect(start).toBeVisible();
    await expect(start).toBeDisabled();
    await page.getByRole("radio", { name: o.s4Ages[1].label, exact: true }).click();
    await expect(start).toBeDisabled();
    await page.getByRole("radio", { name: o.s4Genders[0].label, exact: true }).click();
    await expect(start).toBeEnabled();
    await start.click();

    await expect(page.locator(".onb")).toHaveCount(0);
    await expect(question(page)).toBeVisible();
    // 고른 값은 이 기기에만, 정해 둔 값으로 남는다
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem("feelm:profile") ?? "null")),
    ).toEqual({ age_group: o.s4Ages[1].id, gender: o.s4Genders[0].id });
  });

  test("마지막 장면에서 건너뛰면 나이대와 성별을 남기지 않는다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true, keepOnboarding: true });
    await page.goto("/");
    await tapThrough(page);
    await page.getByRole("radio", { name: o.s4Ages[0].label, exact: true }).click();
    await page.getByRole("button", { name: o.skip, exact: true }).click();
    await expect(question(page)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("feelm:profile"))).toBeNull();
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
    await tapThrough(page);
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
