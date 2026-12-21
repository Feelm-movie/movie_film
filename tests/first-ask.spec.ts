import { expect, test, type Page } from "@playwright/test";
import { copy, input, mockApi, overflowsSideways, passFirstAsk, retryCard, send, skipButton } from "./helpers";

// 질문 하나짜리 첫 화면 (11/30 태오 비교 시안): 내 OTT를 고른 적 없는 사람에게, 첫 화면보다 먼저 "어디서 보세요?" 한 가지만 묻는다.
// 고르거나 "상관없어요"를 누르면 첫 화면(한 줄 적기)으로 넘어가고, 다음 방문부터는 나오지 않는다

const KEY = "feelm:my_ott";
const stored = (page: Page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null"), KEY);
const ottChip = (page: Page, id: keyof typeof copy.ott.names) => page.getByRole("button", { name: copy.ott.names[id], exact: true });
const doneButton = (page: Page) => page.getByRole("button", { name: copy.ott.done, exact: true });
const anyButton = (page: Page) => page.getByRole("button", { name: copy.ott.any, exact: true });
const question = (page: Page) => page.getByRole("heading", { name: copy.ott.question });
/** 첫 화면의 접힌 "내 OTT: ○○ ✎" 한 줄 */
const myOttLine = (page: Page) => page.getByRole("button", { name: new RegExp(copy.ott.edit) });

/** GA 스크립트는 실제 서비스 주소에서만 붙는다. 가짜 gtag를 끼워서 화면이 보내려던 이벤트를 모은다 */
const watchGa = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
    w.dataLayer = [];
    w.gtag = (...args) => w.dataLayer.push(args);
  });
const ottSelects = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { dataLayer?: unknown[][] }).dataLayer ?? []).filter((e) => e[0] === "event" && e[1] === "ott_select").map((e) => {
      // track()이 참·거짓을 글자("true"·"false")로 바꿔 보내고 app_version을 붙인다. 여기서는 두 값만 본다
      const p = e[2] as { providers: string; is_first: string };
      return { providers: p.providers, is_first: p.is_first };
    }),
  );

test.describe("질문 하나짜리 첫 화면", () => {
  test("처음 온 사람에게는 입력창보다 먼저 질문 하나만 보인다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");

    await expect(question(page)).toBeVisible();
    await expect(page.getByText(copy.ott.firstLater)).toBeVisible();
    for (const id of Object.keys(copy.ott.names) as (keyof typeof copy.ott.names)[]) await expect(ottChip(page, id)).toBeVisible();
    await expect(anyButton(page)).toBeVisible();
    // 첫 화면의 내용은 아직 없다
    await expect(input(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: copy.input.title.split("\n")[0] })).toHaveCount(0);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("고르는 동안에는 넘어가지 않고, 버튼 글자만 바뀐다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");

    await ottChip(page, "netflix").click();
    await expect(ottChip(page, "netflix")).toHaveAttribute("aria-pressed", "true");
    await expect(doneButton(page)).toBeVisible();
    await expect(anyButton(page)).toHaveCount(0);
    await expect(question(page)).toBeVisible(); // 누르자마자 첫 화면으로 넘어가지 않는다

    // 다시 눌러 다 지우면 "상관없어요"로 돌아온다
    await ottChip(page, "netflix").click();
    await expect(ottChip(page, "netflix")).toHaveAttribute("aria-pressed", "false");
    await expect(anyButton(page)).toBeVisible();
    await expect(question(page)).toBeVisible();
  });

  test('고르고 "다 골랐어요"를 누르면 첫 화면으로 넘어가고, 고른 곳이 한 줄로 남는다', async ({ page }) => {
    const calls = await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await ottChip(page, "tving").click();
    await ottChip(page, "watcha").click();
    await doneButton(page).click();

    await expect(input(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    // 첫 화면의 내 OTT 줄은 펼쳐지지 않고 접힌 한 줄이다
    await expect(myOttLine(page)).toContainText(`${copy.ott.names.tving} · ${copy.ott.names.watcha}`);
    await expect(ottChip(page, "netflix")).toHaveCount(0);
    expect(await stored(page)).toEqual(["tving", "watcha"]);

    // 고른 곳이 추천 요청에 들어간다
    await send(page);
    await skipButton(page).click();
    await retryCard(page).waitFor();
    expect(calls.recommend[0]).toMatchObject({ my_ott: ["tving", "watcha"] });
  });

  test('고르지 않고 "상관없어요"를 누르면 첫 화면으로 넘어가고, 다음 방문에는 묻지 않는다', async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await anyButton(page).click();

    await expect(input(page)).toBeVisible();
    await expect(myOttLine(page)).toContainText(copy.ott.any);
    expect(await stored(page)).toEqual([]);

    await page.reload();
    await expect(input(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test("한 번 고른 사람에게는 질문 없이 바로 첫 화면이 나온다", async ({ page }) => {
    await page.addInitScript((key) => window.localStorage.setItem(key, JSON.stringify(["netflix"])), KEY);
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");

    await expect(input(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await expect(myOttLine(page)).toContainText(copy.ott.names.netflix);
  });

  test("로고를 눌러도 질문을 건너뛰지 않는다", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "폰 배치에서는 쓰는 동안 로고가 없다(12/21 태오 결정). 로고로 처음 가는 길은 PC에서만 본다");
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await question(page).waitFor();
    await page.getByRole("button", { name: copy.logoLabel }).click();
    await page.waitForTimeout(400); // 화면이 바뀐다면 0.15초 뒤에 바뀐다
    await expect(question(page)).toBeVisible();
    await expect(input(page)).toHaveCount(0);
  });

  test("첫 화면에서 로고를 눌러 처음으로 돌아와도 질문은 다시 나오지 않는다", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "폰 배치에서는 쓰는 동안 로고가 없다(12/21 태오 결정). 로고로 처음 가는 길은 PC에서만 본다");
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await passFirstAsk(page);
    await send(page);
    await skipButton(page).waitFor();
    await page.getByRole("button", { name: copy.logoLabel }).click();
    await expect(input(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });

  test("GA에는 첫 화면의 내 OTT 줄과 같은 이벤트(ott_select)가 나간다", async ({ page }) => {
    await watchGa(page);
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await ottChip(page, "tving").click();
    await ottChip(page, "netflix").click();
    await doneButton(page).click();
    await input(page).waitFor();

    // 누를 때마다 한 번씩. 처음 고른 것만 is_first가 true이고, 값은 알파벳순이다. "다 골랐어요"는 따로 보내지 않는다
    expect(await ottSelects(page)).toEqual([
      { providers: "tving", is_first: "true" },
      { providers: "netflix,tving", is_first: "false" },
    ]);
  });

  test('"상관없어요"로 넘어가면 ott_select가 any로 한 번 나간다', async ({ page }) => {
    await watchGa(page);
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await anyButton(page).click();
    await input(page).waitFor();
    expect(await ottSelects(page)).toEqual([{ providers: "any", is_first: "true" }]);
  });

  test("저장소를 쓸 수 없어도 질문을 지나 추천까지 받을 수 있다", async ({ page }) => {
    await page.addInitScript(() => {
      const blocked = () => {
        throw new Error("저장소 차단");
      };
      Storage.prototype.getItem = blocked;
      Storage.prototype.setItem = blocked;
    });
    const calls = await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await anyButton(page).click();
    await send(page);
    await skipButton(page).click();
    await retryCard(page).waitFor();
    expect(calls.recommend[0]).toMatchObject({ my_ott: [] });
  });

  test("키보드만으로 고르고 넘어갈 수 있다", async ({ page }) => {
    await mockApi(page, {}, { firstVisit: true });
    await page.goto("/");
    await ottChip(page, "netflix").focus();
    await page.keyboard.press("Space");
    await expect(ottChip(page, "netflix")).toHaveAttribute("aria-pressed", "true");
    await doneButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(input(page)).toBeVisible();
  });
});
