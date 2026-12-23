// 본 뒤 만족도 카드 + 한줄평 (12/3, docs/designs/comments-v1.md)
// 표정을 고르면 한줄평 칸이 펼쳐지고, 남기기·건너뛰기 뒤에 감사 문구가 나온 다음 닫힌다
import { expect, test, type Page } from "@playwright/test";
import { copy, mockApi, overflowsSideways } from "./helpers";

const MOVIE = { id: 496243, title: "기생충", poster: null, at: Date.now() - 4 * 60 * 60 * 1000 }; // 4시간 전에 보러 감

async function openCard(page: Page, reply: object | ((body: unknown) => object) = { ok: true, status: "shown" }) {
  await page.addInitScript((w) => {
    if (window.localStorage.getItem("feelm:watched") === null) window.localStorage.setItem("feelm:watched", JSON.stringify([w]));
  }, MOVIE);
  await mockApi(page);
  const sent: unknown[] = [];
  await page.route("**/api/comments", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const r = typeof reply === "function" ? reply(body) : reply;
    await route.fulfill({ json: r });
  });
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  return sent;
}
const card = (page: Page) => page.getByRole("region", { name: copy.review.label });
const field = (page: Page) => card(page).getByRole("textbox", { name: copy.review.commentLabel });
/** 접혀 있는 한줄평 칸: 높이 0으로 접히고 inert라 누르거나 초점이 갈 수 없다. 요소는 남아 있어 toBeHidden으로는 가릴 수 없다 */
const expectFolded = async (page: Page) => {
  const fold = card(page).locator("div[inert]").filter({ has: page.locator("form") });
  await expect(fold).toHaveCount(1);
  await expect.poll(async () => (await fold.boundingBox())!.height).toBe(0);
};
const sendBtn = (page: Page) => card(page).getByRole("button", { name: copy.review.commentSend });
const choice = (page: Page, label: string) => card(page).getByRole("button", { name: label });

test("표정을 고르면 한줄평 칸이 펼쳐지고 바로 쓸 수 있다", async ({ page }) => {
  await openCard(page);
  await expectFolded(page);
  await choice(page, "좋아졌어요").click();
  await expect(field(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
  await expect(card(page).getByText(copy.review.commentNotice)).toBeVisible();
  // 두 글자가 안 되면 남기기를 누를 수 없다
  await expect(sendBtn(page)).toBeDisabled();
  await field(page).fill("가");
  await expect(sendBtn(page)).toBeDisabled();
  expect(await overflowsSideways(page)).toBe(false);
});

test("남기기: 표정·글을 보내고, 감사 문구 뒤에 카드가 닫힌다", async ({ page }) => {
  const sent = await openCard(page);
  await choice(page, "좋아졌어요").click();
  const text = "끝나고 여운이 오래 남아요";
  await field(page).fill(text);
  await expect(card(page).getByText(`${text.length}/40`)).toBeVisible();
  await field(page).press("Enter"); // 키보드만으로도 남길 수 있다
  await expect(card(page).getByRole("status")).toHaveText(copy.review.commentShown);
  expect(sent).toEqual([{ movie_id: MOVIE.id, mood: "good", body: text }]);
  await expect(card(page)).toHaveCount(0, { timeout: 5000 });
});

test("거르기에 걸리면(held) 확인한 뒤에 올라간다고 솔직하게 알린다", async ({ page }) => {
  await openCard(page, { ok: true, status: "held" });
  await choice(page, "별로였어요").click();
  await field(page).fill("결말이 허무해요");
  await sendBtn(page).click();
  await expect(card(page).getByRole("status")).toHaveText(copy.review.commentHeld);
});

test("거절되면 칸 아래에 이유를 띄우고, 고쳐 쓰면 사라진다", async ({ page }) => {
  await openCard(page, { ok: false, error: "not_allowed" });
  await choice(page, "그저 그랬어요").click();
  await field(page).fill("010-1234-5678 연락");
  await sendBtn(page).click();
  await expect(card(page).getByRole("alert")).toHaveText(copy.review.commentError.not_allowed);
  await expect(field(page)).toBeFocused();
  await field(page).fill("그럭저럭 볼 만해요");
  await expect(card(page).getByRole("alert")).toHaveCount(0);
});

test("건너뛰기: 아무것도 보내지 않고 표정에 맞는 감사 문구를 보여 준다", async ({ page }) => {
  const sent = await openCard(page);
  await choice(page, "별로였어요").click();
  await card(page).getByRole("button", { name: copy.review.commentSkip, exact: true }).first().click();
  await expect(card(page).getByRole("status")).toHaveText(copy.review.thanksBad);
  expect(sent).toHaveLength(0);
});

test("아직 안 봤어요는 한줄평 칸을 열지 않는다", async ({ page }) => {
  await openCard(page);
  await choice(page, copy.review.notYet).click();
  await expect(card(page).getByRole("status")).toHaveText(copy.review.thanks);
  await expectFolded(page);
});

for (const width of [360, 390, 412]) {
  test(`${width}px: 한줄평 칸이 가로로 넘치지 않고 버튼은 44px 이상`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openCard(page);
    await choice(page, "좋아졌어요").click();
    await field(page).fill("가".repeat(40));
    expect(await overflowsSideways(page)).toBe(false);
    const box = (await card(page).boundingBox())!;
    for (const el of [field(page), sendBtn(page)]) {
      const b = (await el.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
    }
  });
}
