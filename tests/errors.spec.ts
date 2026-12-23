import { expect, test } from "@playwright/test";
import type { ApiError } from "../types/api";
import { apiError, copy, emotionOk, input, mockApi, recommendOk, retryCard, send, skipButton, skipMood } from "./helpers";

// 오류 화면: 오류 코드별 화면, 서버 오류, 시간 초과 (개발 가이드 7절 "안정성 체크")

const message = (code: ApiError | "network") => copy.error.messages[code];
const retry = (page: import("@playwright/test").Page) => page.getByRole("button", { name: copy.error.retry });
const back = (page: import("@playwright/test").Page) => page.getByRole("button", { name: copy.error.back, exact: true }); // 로고 버튼("FEELM 처음으로")과 구분
// 오류 화면의 안내 상자. Next.js가 화면 밖에 숨겨 둔 안내 요소(role="alert")와 겹치지 않게 본문 안에서만 찾는다
const errorBox = (page: import("@playwright/test").Page) => page.getByRole("main").getByRole("alert");

// 다시 해도 소용없는 오류(오늘은 쉬어요, 입력 문제)에는 "다시 시도"가 없어야 한다
const NO_RETRY: ApiError[] = ["invalid_input", "rate_limited", "daily_cap", "budget_exhausted"];
const WITH_RETRY: ApiError[] = ["timeout", "ai_invalid", "no_provider"];

test.describe("오류 코드별 화면", () => {
  // 감정 읽기 단계가 보내는 오류 (개발 가이드: invalid_input·rate_limited·budget_exhausted)
  for (const code of ["invalid_input", "rate_limited", "budget_exhausted"] as ApiError[]) {
    test(`감정 읽기에서 ${code}`, async ({ page }) => {
      const calls = await mockApi(page, { emotion: apiError(code) });
      await page.goto("/");
      await send(page);

      await expect(errorBox(page)).toContainText(message(code).split("\n")[0]);
      await expect(retry(page)).toHaveCount(0);
      expect(calls.recommend).toHaveLength(0);

      await back(page).click();
      await expect(input(page)).toBeVisible();
    });
  }

  // 추천 단계의 오류
  for (const code of [...NO_RETRY.filter((c) => c !== "invalid_input"), ...WITH_RETRY]) {
    test(`추천에서 ${code}`, async ({ page }) => {
      await mockApi(page, { recommend: apiError(code) });
      await page.goto("/");
      await send(page);
      await skipButton(page).click();

      await expect(errorBox(page)).toContainText(message(code).split("\n")[0]);
      await expect(retry(page)).toHaveCount(WITH_RETRY.includes(code) ? 1 : 0);
      await expect(back(page)).toBeVisible();
    });
  }
});

test.describe("서버가 제대로 답하지 못할 때", () => {
  test("JSON이 아닌 응답(서버가 강제로 끊김)이면 다시 시도 화면을 보여 준다", async ({ page }) => {
    await mockApi(page, { emotion: { status: 500, raw: "<html>Internal Server Error</html>" } });
    await page.goto("/");
    await send(page);
    await expect(errorBox(page)).toContainText(message("network").split("\n")[0]);
    await expect(retry(page)).toBeVisible();
  });

  test("연결이 끊기면 다시 시도 화면을 보여 준다", async ({ page }) => {
    await mockApi(page, { recommend: "abort" });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();
    await expect(errorBox(page)).toContainText(message("network").split("\n")[0]);
    await expect(retry(page)).toBeVisible();
  });

  test("추천이 실패한 뒤 다시 시도하면 추천만 다시 요청하고 결과가 나온다", async ({ page }) => {
    const calls = await mockApi(page, { recommend: (_body, nth) => (nth === 1 ? apiError("timeout") : recommendOk()) });
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: copy.direction.labels.tired.laugh }).click();
    await skipMood(page);
    await retry(page).click();

    await expect(retryCard(page)).toBeVisible();
    expect(calls.emotion).toHaveLength(1); // 감정 읽기는 다시 하지 않는다
    expect(calls.recommend).toHaveLength(2);
    expect(calls.recommend[1]).toMatchObject({ emotion: "tired", direction: "laugh" }); // 고른 방향 그대로
  });

  test("감정 읽기가 실패한 뒤 다시 시도하면 감정 읽기부터 다시 한다", async ({ page }) => {
    const calls = await mockApi(page, { emotion: (_body, nth) => (nth === 1 ? { status: 502, raw: "Bad Gateway" } : emotionOk()) });
    await page.goto("/");
    await send(page);
    await retry(page).click();
    await expect(skipButton(page)).toBeVisible();
    expect(calls.emotion).toHaveLength(2);
  });
});

test.describe("시간 초과", () => {
  test("10초가 넘으면 기다려 달라는 문구로 바뀌고, 20초가 넘으면 화면이 스스로 끊는다", async ({ page }) => {
    await page.clock.install(); // 시계를 테스트가 직접 넘긴다 (실제로 20초를 기다리지 않는다)
    await mockApi(page, { emotion: "hang" }); // 서버가 끝까지 답하지 않는다
    await page.goto("/");
    await send(page);

    await page.clock.runFor(500);
    await expect(page.getByRole("status")).toHaveText(copy.reading.status);

    await page.clock.runFor(10_000);
    await expect(page.getByRole("status")).toHaveText(copy.reading.slow);

    await page.clock.runFor(10_000); // 요청을 보낸 지 20초가 지났다
    await expect(async () => {
      await page.clock.runFor(300);
      await expect(errorBox(page)).toContainText(message("network").split("\n")[0], { timeout: 500 });
    }).toPass();
    await expect(retry(page)).toBeVisible();
  });
});

test.describe("감정을 못 읽었을 때", () => {
  // 태오 시안 11/30: 감정을 되묻지 않고 어느 감정에도 통하는 방향 칩 넷을 바로 보여 준다. "지금 마음이 ○○" 줄은 없다
  test("방향 칩 넷이 바로 나오고, 고른 방향에 맞는 감정으로 추천을 요청한다", async ({ page }) => {
    const calls = await mockApi(page, { emotion: emotionOk({ emotion: null, direction_guess: null, keywords: [] }) });
    await page.goto("/");
    await send(page);

    await expect(page.getByText(copy.direction.question)).toBeVisible();
    await expect(page.getByText(copy.direction.lead)).toHaveCount(0);
    for (const label of Object.values(copy.direction.unknownLabels)) await expect(page.getByRole("button", { name: label })).toBeVisible();

    await page.getByRole("button", { name: copy.direction.unknownLabels.thrill }).click();
    await skipMood(page);
    await expect(retryCard(page)).toBeVisible();
    // 감정은 자리만 채운 값이라, 못 읽었다는 것도 같이 알린다(서버가 감정을 단정해 말하지 않게)
    expect(calls.recommend[0]).toMatchObject({ emotion: "listless", direction: "thrill", emotion_read: false });
  });

  test('"그냥 골라 주세요"를 누르면 쉬는 쪽으로 찾는다', async ({ page }) => {
    const calls = await mockApi(page, { emotion: emotionOk({ emotion: null, direction_guess: null, keywords: [] }) });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ emotion: "tired", direction: "rest", emotion_read: false, direction_skipped: true });
  });

  // 12/12 태오: "가볍게 볼 거예요"처럼 감정 없이 바람만 쓴 문장. 전에는 바람을 버리고 늘 쉬기로 갔다
  test("감정은 없어도 문장에서 읽은 바람은 강조하고, \"그냥 골라 주세요\"도 그쪽으로 간다", async ({ page }) => {
    const calls = await mockApi(page, { emotion: emotionOk({ emotion: null, direction_guess: "laugh", keywords: [] }) });
    await page.goto("/");
    await send(page);
    await expect(page.getByRole("button", { name: copy.direction.unknownLabels.laugh })).toHaveClass(/border-amber /);
    await skipButton(page).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ direction: "laugh", emotion_read: false, direction_skipped: true });
  });

  test("읽은 바람이 공통 칩 넷에 없으면 맨 앞에 칩을 하나 더한다", async ({ page }) => {
    const calls = await mockApi(page, { emotion: emotionOk({ emotion: null, direction_guess: "cry", keywords: [] }) });
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: copy.direction.anyLabels.cry }).click();
    await skipMood(page);
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ direction: "cry", emotion_read: false });
    // 칩을 직접 골랐으면 건너뛴 것이 아니다
    expect(calls.recommend[0]).not.toHaveProperty("direction_skipped");
  });

  test("감정을 읽은 요청에는 emotion_read를 보내지 않는다", async ({ page }) => {
    const calls = await mockApi(page, {});
    await page.goto("/");
    await send(page);
    await skipButton(page).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).not.toHaveProperty("emotion_read");
  });
});

test.describe("바람이 감정의 칩 목록에 없을 때 (설계 v2)", () => {
  // "외로운데 힘 나는 영화": 외로움 칩에는 힘 얻기가 없다. 문장에서 읽은 바람을 맨 앞 칩으로 더하고 미리 강조한다
  test("읽은 바람 칩이 맨 앞에 더해지고, 누르면 그 방향으로 요청한다", async ({ page }) => {
    const calls = await mockApi(page, { emotion: emotionOk({ emotion: "lonely", direction_guess: "energy", keywords: [] }) });
    await page.goto("/");
    await send(page);

    const chip = page.getByRole("button", { name: copy.direction.anyLabels.energy });
    await expect(chip).toBeVisible();
    for (const label of Object.values(copy.direction.labels.lonely)) await expect(page.getByRole("button", { name: label })).toBeVisible();

    await chip.click();
    await skipMood(page);
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ emotion: "lonely", direction: "energy" });
  });

  test('"그냥 골라 주세요"도 읽은 바람으로 찾는다', async ({ page }) => {
    const calls = await mockApi(page, { emotion: emotionOk({ emotion: "lonely", direction_guess: "energy", keywords: [] }) });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ emotion: "lonely", direction: "energy" });
  });
});
