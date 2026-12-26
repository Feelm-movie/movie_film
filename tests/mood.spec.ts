import { expect, test } from "@playwright/test";
import { DIRECTIONS, DIRECTION_MOODS, moodsOf } from "../types/api";
import { SENTENCE, copy, mockApi, overflowsSideways, retryCard, send, skipButton } from "./helpers";

// 영화의 결 한 번 더 묻기 (12/23 태오): 방향 칩을 고르면 바로 찾지 않고, 고른 문장을 받아 준 뒤 결을 묻는다.
// 왜: 12/23 QA에서 "지쳤어요, 쉬고 싶어요"에 코미디가 나왔다. 같은 쉬기에도 잔잔한 영화와 웃음이 나는 영화가 섞여 있어 물어봐야 알 수 있다
const mood = copy.direction.mood;
const restChip = copy.direction.labels.tired.rest;

test.describe("영화의 결 한 번 더 묻기", () => {
  test("방향 칩을 고르면 고른 문장을 받아 주고, 그 방향의 결을 보여 준다. 결을 고르면 그 값으로 추천을 요청한다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: restChip }).click();

    await expect(page.getByText("아무 생각 없이 쉬고 싶으시군요.")).toBeVisible();
    await expect(page.getByText(mood.question)).toBeVisible();
    for (const id of moodsOf("rest")) await expect(page.getByRole("button", { name: mood.labels[id] })).toBeVisible();
    await expect(page.getByRole("button", { name: mood.skip })).toBeVisible();
    // 방향 칩과 "이 감정이 아니에요"는 물러나고, 결을 고르기 전에는 추천을 요청하지 않는다
    await expect(page.getByRole("button", { name: copy.direction.labels.tired.energy })).toHaveCount(0);
    await expect(page.getByRole("button", { name: copy.direction.notThis })).toHaveCount(0);
    expect(calls.recommend).toHaveLength(0);
    expect(await overflowsSideways(page)).toBe(false);

    await page.getByRole("button", { name: mood.labels.calm }).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend).toEqual([{ text: SENTENCE, my_ott: [], emotion: "tired", direction: "rest", mood: "calm" }]);
  });

  test('"알아서 골라 주세요"는 결 없이 고른 방향만으로 찾는다', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: restChip }).click();
    await page.getByRole("button", { name: mood.skip }).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend).toEqual([{ text: SENTENCE, my_ott: [], emotion: "tired", direction: "rest" }]);
  });

  test("서버가 사연을 읽어 결의 순서를 보내면, 그 방향에 맞는 결 세 개를 그 순서로 보여 준다", async ({ page }) => {
    const calls = await mockApi(page, {
      emotion: { ok: true, emotion: "lonely", direction_guess: null, keywords: ["지쳤"], moods: ["cheerful", "warm", "heavy", "eerie"] },
    });
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: copy.direction.labels.lonely.laugh }).click();
    const rows = page.getByRole("list", { name: mood.question }).getByRole("button");
    // 유쾌함은 웃기에서 가르는 뜻이 없고 오싹함은 웃기에 맞지 않아 빠지고, 모자란 자리는 기본값이 채운다
    await expect(rows).toHaveText([mood.labels.warm, mood.labels.heavy, mood.labels.flutter, mood.skip]);
    await page.getByRole("button", { name: mood.labels.heavy }).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend[0]).toMatchObject({ emotion: "lonely", direction: "laugh", mood: "heavy" });
  });

  test('"그냥 골라 주세요"는 다 맡긴다는 뜻이라 결을 묻지 않고 바로 찾는다', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);
    await skipButton(page).click();
    await expect(retryCard(page)).toBeVisible();
    await expect(page.getByText(mood.question)).toHaveCount(0);
    expect(calls.recommend[0]).not.toHaveProperty("mood");
  });

  test('"다시 고를게요"를 누르면 방향 칩으로 돌아가 다른 방향을 고를 수 있다', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: restChip }).click();
    await page.getByRole("button", { name: mood.back }).click();

    await expect(page.getByText(copy.direction.question)).toBeVisible();
    await expect(page.getByText(mood.question)).toHaveCount(0);
    await page.getByRole("button", { name: copy.direction.labels.tired.laugh }).click();
    await expect(page.getByText("웃고 싶으시군요.")).toBeVisible();
    await page.getByRole("button", { name: mood.labels[DIRECTION_MOODS.laugh[0]] }).click();
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend).toEqual([{ text: SENTENCE, my_ott: [], emotion: "tired", direction: "laugh", mood: DIRECTION_MOODS.laugh[0] }]);
  });

  test("결을 묻는 중에 브라우저 뒤로 가기를 누르면 방향 칩으로, 한 번 더 누르면 입력으로 간다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: restChip }).click();
    await expect(page.getByText(mood.question)).toBeVisible();

    await page.goBack();
    await expect(page.getByRole("button", { name: restChip })).toBeVisible();
    await expect(page.getByText(mood.question)).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("textbox")).toBeVisible();
    await expect(page.getByRole("button", { name: restChip })).toHaveCount(0);
    expect(calls.recommend).toHaveLength(0);
  });

  test("결과에서 뒤로 가면 결 질문이 아니라 방향 칩이 나온다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: restChip }).click();
    await page.getByRole("button", { name: mood.labels.calm }).click();
    await expect(retryCard(page)).toBeVisible();

    await page.goBack();
    await expect(page.getByRole("button", { name: restChip })).toBeVisible();
    await expect(page.getByText(mood.question)).toHaveCount(0);
  });

  test("남은 단계 게이지: 방향은 두 칸, 결은 세 칸이 차고, 뒤로 가면 줄어든다. 입력과 결과에는 없다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    const gauge = page.getByRole("progressbar", { name: copy.direction.stepsLabel });
    await expect(gauge).toHaveCount(0);
    await send(page);
    await expect(page.getByRole("button", { name: restChip })).toBeVisible();
    await expect(gauge).toHaveAttribute("aria-valuetext", copy.direction.stepsText(2, 3));
    const box = (await gauge.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);

    await page.getByRole("button", { name: restChip }).click();
    await expect(gauge).toHaveAttribute("aria-valuetext", copy.direction.stepsText(3, 3));
    expect((await gauge.boundingBox())!.y).toBe(box.y); // 질문이 바뀌어도 게이지 자리는 그대로다
    await page.getByRole("button", { name: mood.back }).click();
    await expect(gauge).toHaveAttribute("aria-valuetext", copy.direction.stepsText(2, 3));

    await skipButton(page).click();
    await expect(retryCard(page)).toBeVisible();
    await expect(gauge).toHaveCount(0);
  });

  test("찾는 동안에는 고른 결만 빛나고 나머지 줄은 누를 수 없다", async ({ page }) => {
    await mockApi(page, { recommend: "hang" }); // 추천이 오지 않는 동안의 화면을 본다
    await page.goto("/");
    await send(page);
    await page.getByRole("button", { name: restChip }).click();
    await page.getByRole("button", { name: mood.labels.warm }).click();

    await expect(page.getByRole("button", { name: mood.labels.warm })).toHaveClass(/border-amber /);
    await expect(page.getByRole("button", { name: mood.labels.calm })).toBeDisabled();
    await expect(page.getByRole("button", { name: mood.skip })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText(copy.reading.finding);
  });

  test("받아 주는 말은 모든 방향 칩 문구에서 자연스럽게 끝난다", () => {
    const labels = new Set<string>([
      ...Object.values(copy.direction.labels).flatMap((byEmotion) => Object.values(byEmotion)),
      ...Object.values(copy.direction.unknownLabels),
      ...DIRECTIONS.map((d) => copy.direction.anyLabels[d]),
    ]);
    for (const label of labels) expect(mood.echo(label), label).toMatch(/싶으시군요\.$/);
  });
});
