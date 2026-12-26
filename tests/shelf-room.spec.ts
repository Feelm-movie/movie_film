import { expect, test } from "@playwright/test";
import { copy, goToResult, mockApi } from "./helpers";

// 책장 위 스탠드와 안내 글이 겹치지 않기 (12/26 태오, 아이패드 화면을 보다가 찾음)
// 왜: 카메라가 책장 크기만 보고 멈춰서, 세로가 짧은 화면에서는 스탠드가 여는 말 위로 올라왔다
const j = copy.journal;

for (const [name, width, height] of [
  ["아이패드 가로", 1210, 802],
  ["아이패드 세로", 834, 1178],
  ["작은 폰", 360, 640],
] as const)
  test(`${name}: 여는 말이 스탠드와 겹치지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockApi(page);
    await goToResult(page);
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    // 여는 말은 카메라가 다가오는 동안만 있어서, 보이는 순간에 바로 잰다
    const bottom = await page
      .waitForFunction(
        (intro) => {
          const t = document.querySelector(".tp-shelf-title");
          return t?.textContent?.startsWith(intro)
            ? t.getBoundingClientRect().bottom
            : 0;
        },
        j.introTitle,
        { timeout: 30_000 },
      )
      .then((h) => h.jsonValue());
    const jr = page.getByRole("dialog", { name: j.title });
    await expect(jr.locator(".tp-chosen")).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
    const stage = jr.locator(".tp-stage3d");
    await expect(stage).toHaveAttribute("data-lamp-top", /\d+/);
    expect(Number(await stage.getAttribute("data-lamp-top"))).toBeGreaterThan(
      bottom,
    );
  });
