import { expect, test, type Page } from "@playwright/test";
import { copy, input, mockApi, overflowsSideways, skipButton } from "./helpers";

// 입력 안정성: 빈 입력, 300자 초과 (개발 가이드 7절 "안정성 체크")
test.describe("입력", () => {
  test("아무것도 적지 않으면 보낼 수 없다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    const submit = page.getByRole("button", { name: copy.input.submit });

    await expect(submit).toBeDisabled();
    await input(page).press("Enter");

    await input(page).fill("     "); // 공백만 적은 경우
    await expect(submit).toBeDisabled();
    await input(page).press("Enter");

    await expect(input(page)).toBeVisible(); // 화면이 넘어가지 않는다
    expect(calls.emotion).toHaveLength(0); // 서버에 아무것도 보내지 않는다
  });

  test("300자를 넘게 적어도 300자까지만 들어가고 보내진다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");

    await input(page).fill("가".repeat(350));
    await expect(input(page)).toHaveValue("가".repeat(300));
    // 하-1: 안내 없이 잘리지 않게, 300자를 다 채우면 이유와 글자 수를 알려 준다
    await expect(page.getByRole("alert").filter({ hasText: copy.input.tooLong })).toBeVisible();
    await expect(page.getByText("300 / 300")).toBeVisible();

    await input(page).press("Enter");
    await expect(skipButton(page)).toBeVisible();
    expect((calls.emotion[0].text as string).length).toBe(300);
  });

  test("250자부터 글자 수가 보이고, 300자가 되기 전에는 길다는 안내가 없다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");

    await input(page).fill("가".repeat(249));
    await expect(page.getByText("249 / 300")).toHaveCount(0);

    await input(page).fill("가".repeat(250));
    await expect(page.getByText("250 / 300")).toBeVisible();
    await expect(page.getByText(copy.input.tooLong)).toHaveCount(0);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("문장 앞뒤의 공백은 빼고 보낸다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await input(page).fill("   오늘 좀 지쳤어요   ");
    await input(page).press("Enter");
    await expect(skipButton(page)).toBeVisible();
    expect(calls.emotion[0].text).toBe("오늘 좀 지쳤어요");
  });

  test("응답을 기다리는 동안 여러 번 눌러도 한 번만 보낸다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await input(page).fill("오늘 좀 지쳤어요");
    await input(page).press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(skipButton(page)).toBeVisible();
    expect(calls.emotion).toHaveLength(1);
  });
});

// 입력창 안의 예시 문장 (11/30 태오 시안): "예) …" 문장이 일곱 개 돌아가며 굴러 바뀐다.
// 진짜 placeholder가 아니라 입력창 위에 얹은 글자다. 문장은 content/copy.ts의 input.hints에 있다
test.describe("입력창 예시 문장", () => {
  const hint = (page: Page) => page.locator("[data-rolling-hint]");
  const current = (page: Page) => hint(page).locator("[data-current]");

  test("처음에는 첫 예시 문장이 보이고, 조금 지나면 다음 문장으로 바뀐다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");

    await expect(hint(page)).toContainText(copy.input.hintPrefix);
    await expect(current(page)).toHaveText(copy.input.hints[0]);
    await expect(input(page)).not.toHaveAttribute("placeholder"); // 진짜 placeholder는 쓰지 않는다(두 글자가 겹쳐 보인다)
    // 3.2초마다 다음 문장으로 넘어간다
    await expect(current(page)).toHaveText(copy.input.hints[1]);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("입력창에 들어가 있는 동안에는 멈추고, 나오면 다시 돈다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await input(page).focus();
    const shown = await current(page).textContent();

    await page.waitForTimeout(4_000); // 한 문장이 머무는 시간(3.2초)보다 길게 기다려도
    await expect(current(page)).toHaveText(shown!); // 그대로다

    await input(page).blur();
    await expect(current(page)).not.toHaveText(shown!);
  });

  test("글자를 쓰면 사라지고, 다 지우면 다시 나온다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(hint(page)).toBeVisible();

    await input(page).fill("오");
    await expect(hint(page)).toHaveCount(0);

    await input(page).fill("");
    await expect(hint(page)).toBeVisible();
  });

  test("예시 문장 위를 눌러도 입력창이 눌린다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    // 저장된 내 OTT를 읽기 전에는 첫 화면이 숨겨져 있고 자리도 다르다. 보이기 전에 위치를 재면 빈 곳을 누르게 된다
    await expect(current(page)).toBeVisible();
    const box = (await current(page).boundingBox())!;

    await page.mouse.click(box.x + 20, box.y + box.height / 2);
    await expect(input(page)).toBeFocused();
  });

  test("화면 읽기 프로그램에는 예시 문장이 읽히지 않는다 (입력창 이름은 그대로다)", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");

    await expect(hint(page)).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("textbox", { name: copy.input.label })).toBeVisible();
  });
});

// 입력창 아래 개인정보 안내 (11/30 태오 시안): 한 줄만 보이고, 자세한 내용은 ⓘ 말풍선에 있다.
// 말풍선은 결과 화면 "먼저 본 사람들"과 같은 것이고(tests/result.spec.ts), 화면 아래쪽이라 위로 뜬다
test.describe("개인정보 안내 말풍선", () => {
  const icon = (page: Page) => page.getByRole("button", { name: copy.input.privacyTipLabel });
  const tip = (page: Page) => page.getByText(copy.input.privacyTip, { exact: true });

  test("한 줄 안내가 보이고, 자세한 내용은 아이콘을 건드리기 전에는 닫혀 있다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");

    await expect(page.getByText(copy.input.privacyLine)).toBeVisible();
    await expect(icon(page)).toBeVisible();
    await expect(tip(page)).toBeHidden();
    // 아이콘의 이름은 짧게, 긴 설명은 덧붙는 설명으로 읽힌다
    await expect(icon(page)).toHaveAccessibleDescription(copy.input.privacyTip);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("아이콘을 누르면 말풍선이 위로 뜨고, 화면 밖으로 잘리지 않고, 바깥을 누르면 닫힌다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await icon(page).click();
    await expect(tip(page)).toBeVisible();

    const bubble = (await tip(page).boundingBox())!;
    const button = (await icon(page).boundingBox())!;
    expect(bubble.y + bubble.height).toBeLessThanOrEqual(button.y); // 아이콘 위쪽에 있다
    expect(bubble.x).toBeGreaterThanOrEqual(0);
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(bubble.y).toBeGreaterThanOrEqual(0);

    await page.getByRole("heading", { level: 1 }).click();
    await expect(tip(page)).toBeHidden();
  });

  test("키보드로 아이콘에 가면 말풍선이 뜨고, Esc로 닫힌다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    for (let i = 0; i < 40 && !(await icon(page).evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(icon(page)).toBeFocused();
    await expect(tip(page)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(tip(page)).toBeHidden();
    await expect(icon(page)).toBeFocused(); // 닫혀도 초점은 그대로다
  });
});
