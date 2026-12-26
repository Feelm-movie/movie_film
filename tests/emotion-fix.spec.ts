import { expect, test, type Page } from "@playwright/test";
import { SENTENCE, copy, mockApi, overflowsSideways, retryCard, send } from "./helpers";

// 감정을 틀리게 읽지 않기 (12/26 태오): 헷갈리면 단정하지 않고, 틀렸으면 문장을 다시 쓰지 않고 감정만 바꾼다
const { direction } = copy;
const restChip = direction.labels.tired.rest;
const lead = (page: Page) => page.getByText(direction.lead);
const pick = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test.describe("감정을 틀리게 읽지 않기", () => {
  test("웃자고 쓴 글인지 헷갈리면 감정을 단정하지 않고, 두 감정의 칩을 섞어 보여 준다", async ({ page }) => {
    const calls = await mockApi(page, {
      emotion: { ok: true, emotion: "happy", emotion_alt: "sad", direction_guess: null, keywords: ["지쳤"], moods: ["warm"] },
    });
    await page.goto("/");
    await send(page);
    const rows = page.getByRole("list", { name: direction.question }).getByRole("button");
    await expect(rows).toHaveText([
      direction.anyLabels.laugh,
      direction.anyLabels.comfort,
      direction.anyLabels.thrill,
      direction.anyLabels.cry,
      direction.skip,
    ]);
    await expect(lead(page)).toHaveCount(0);
    await expect(pick(page, direction.notThis)).toHaveCount(0);
    await expect(pick(page, direction.fix.open)).toBeVisible();

    // 추천에는 조심하는 쪽 감정을 보내되, 건네는 말이 감정을 단정하지 않게 알린다
    await pick(page, direction.anyLabels.laugh).click();
    await pick(page, direction.mood.skip).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ emotion: "sad", direction: "laugh", emotion_read: false });
  });

  test('"이 감정이 아니에요"를 누르면 문장은 그대로 두고 감정만 바꾼다', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);
    await expect(lead(page)).toBeVisible();
    await pick(page, direction.notThis).click();
    await expect(page.getByText(direction.fix.question)).toBeVisible();
    await expect(pick(page, direction.fix.labels.tired)).toHaveAttribute("aria-current", "true");
    expect(await overflowsSideways(page)).toBe(false);

    // 뒤로 가기는 방향 칩으로, 읽었던 감정을 다시 누르면 그대로 돌아간다
    await page.goBack();
    await expect(pick(page, restChip)).toBeVisible();
    await pick(page, direction.notThis).click();
    await pick(page, direction.fix.labels.tired).click();
    await expect(pick(page, restChip)).toBeVisible();

    await pick(page, direction.notThis).click();
    await pick(page, direction.fix.labels.lonely).click();
    await expect(page.getByText(direction.feel.lonely)).toBeVisible();
    await pick(page, direction.labels.lonely.comfort).click();
    await pick(page, direction.mood.skip).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ text: SENTENCE, emotion: "lonely", direction: "comfort" });
    expect(calls.recommend[0]).not.toHaveProperty("emotion_read");
  });

  test('감정을 고르는 화면에서 "문장을 다시 쓸게요"를 누르면 처음 화면으로 간다', async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await send(page);
    await pick(page, direction.notThis).click();
    await pick(page, direction.fix.rewrite).click();
    await expect(page.getByRole("textbox")).toBeVisible();
    await expect(page.getByText(direction.fix.question)).toHaveCount(0);
  });
});
