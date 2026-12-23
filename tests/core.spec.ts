import { expect, test, type Page } from "@playwright/test";
import { SENTENCE, copy, emotionOk, goToResult, input, mockApi, overflowsSideways, passFirstAsk, provider, recommendOk, rejects, retryCard, send, skipButton, skipMood } from "./helpers";

// 핵심 흐름: 입력 → 방향 → 결과 → 보러 가기 (개발 가이드 7절 "배포 전마다")
test.describe("핵심 흐름", () => {
  test("문장을 보내고 방향을 고르면 한 편을 추천받고, 보러 가기가 OTT로 이어진다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await send(page);

    // 방향 고르기: 읽은 감정을 말해 주고, 그 감정의 방향 칩을 보여 준다
    await expect(page.getByText(`${copy.direction.lead} ${copy.direction.feel.tired}`)).toBeVisible();
    await expect(page.getByText(copy.direction.question)).toBeVisible();
    // 문장 속 감정 단어에 밑줄
    await expect(page.locator("span.underline", { hasText: "지쳤" })).toBeVisible();
    expect(calls.emotion).toEqual([{ text: SENTENCE }]);
    expect(calls.recommend).toHaveLength(0); // 방향을 고르기 전에는 추천을 요청하지 않는다

    await page.getByRole("button", { name: copy.direction.labels.tired.energy }).click();
    await skipMood(page);

    // 결과: 말 걸기, 제목, 고른 이유, 줄거리, 출처 표시
    await expect(retryCard(page)).toBeVisible();
    expect(calls.recommend).toEqual([{ text: SENTENCE, my_ott: [], emotion: "tired", direction: "energy" }]);
    await expect(page.getByText("오늘 많이 지쳤군요. 생각을 잠깐 내려놓을 영화를 골랐어요.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "기생충" })).toBeVisible();
    await expect(page.getByText("몰입해서 다른 생각을 잊게 해 줄 영화예요.")).toBeVisible();
    // JustWatch 제공 (필수 표시). 폰은 맨 아래 출처 글 위, 웹은 보러 가기 아래에 있다(둘 중 하나만 보인다)
    await expect(page.getByText(copy.result.watch.source).filter({ visible: true })).toHaveCount(1);
    await expect(page.getByText(copy.result.tmdbNotice)).toBeVisible(); // TMDB 출처 (필수 표시)

    // 보러 가기: 새 창으로, 서버가 준 주소 그대로
    const watch = page.getByRole("link", { name: new RegExp(`${copy.ott.names.netflix}${copy.result.watch.go}`) });
    await expect(watch).toHaveAttribute("href", "https://example.com/watch/netflix");
    await expect(watch).toHaveAttribute("target", "_blank");
    await expect(watch).toHaveAttribute("rel", /noopener/);

    expect(await overflowsSideways(page)).toBe(false);
  });

  test("예시 칩을 누르면 그 문장과 칩 ID가 바로 보내진다", async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: copy.chips[0].label, exact: true }).click();
    await expect(skipButton(page)).toBeVisible();
    expect(calls.emotion).toEqual([{ text: copy.chips[0].label, chip_id: copy.chips[0].id }]);
  });

  test('"그냥 골라 주세요"는 AI가 짐작한 방향을 쓰고, 짐작이 없으면 감정의 기본 방향을 쓴다', async ({ page }) => {
    test.skip(test.info().project.name === "phone", "폰 배치에서는 쓰는 동안 로고가 없다(12/21 태오 결정). 로고로 처음 가는 길은 PC에서만 본다");
    const calls = await mockApi(page, {
      emotion: (_body, nth) => (nth === 1 ? emotionOk({ emotion: "sad", direction_guess: "cry", keywords: [] }) : emotionOk({ emotion: "sad", direction_guess: null, keywords: [] })),
    });
    await goToResult(page);
    expect(calls.recommend[0]).toMatchObject({ emotion: "sad", direction: "cry" }); // 짐작한 방향

    await page.getByRole("button", { name: copy.logoLabel }).filter({ visible: true }).click();
    await send(page);
    await skipButton(page).click();
    await retryCard(page).waitFor();
    expect(calls.recommend[1]).toMatchObject({ emotion: "sad", direction: "comfort" }); // sad의 기본 방향
  });

  test("다른 영화 추천은 같은 감정·방향으로 추천만 다시 받고, 방향을 다시 묻지 않는다", async ({ page }) => {
    const calls = await mockApi(page, {
      recommend: (_body, nth) => recommendOk({ title: nth === 1 ? "기생충" : "리틀 포레스트" }),
    });
    await goToResult(page);
    await retryCard(page).click();

    await expect(page.getByRole("heading", { name: "리틀 포레스트" })).toBeVisible();
    expect(calls.emotion).toHaveLength(1); // 감정 읽기는 다시 하지 않는다
    expect(calls.recommend).toHaveLength(2);
    // 같은 감정·방향·문장으로 다시 요청한다. 달라지는 건 방금 본 영화를 빼 달라는 seen(tests/seen.spec.ts)과
    // 이 문장으로 지나간 영화를 빼 달라는 shown(tests/no-more.spec.ts)뿐이다
    // passed(12/22): 첫 추천에서 떨어진 후보 4편은 다음 요청부터 "뒤로 미뤄 달라"고 같이 간다
    const { seen, shown, passed, ...again } = calls.recommend[1];
    expect(again).toEqual(calls.recommend[0]);
    expect(passed).toHaveLength(4);
    expect(seen).toHaveLength(1);
    expect(shown).toHaveLength(5); // 추천 1편 + 고민했던 후보 4편
    await expect(skipButton(page)).toHaveCount(0);
  });

  test("고른 내 OTT가 추천 요청에 들어가고, 새로고침해도 기억된다", async ({ page }) => {
    const calls = await mockApi(page, { recommend: recommendOk({ providers: [provider("watcha"), provider("tving", { is_my_ott: true })] }, { meta: { latency_ms: 120, cold_start: false, on_my_ott: true } }) }, { firstVisit: true });
    await page.goto("/");
    // 처음 온 사람은 질문 하나짜리 화면에서 고른다
    await page.getByRole("button", { name: copy.ott.names.netflix }).click();
    await page.getByRole("button", { name: copy.ott.names.tving }).click();
    await passFirstAsk(page);
    await send(page);
    await skipButton(page).click();
    await retryCard(page).waitFor();
    expect(calls.recommend[0]).toMatchObject({ my_ott: ["netflix", "tving"] });

    // 내 OTT에 있는 곳이 보러 가기 맨 앞에 온다
    await expect(page.locator('section a[target="_blank"]').first()).toContainText(copy.ott.names.tving);

    await page.reload();
    await expect(page.getByRole("button", { name: new RegExp(copy.ott.edit) })).toContainText(`${copy.ott.names.netflix} · ${copy.ott.names.tving}`);
  });

  test("로고를 누르면 처음 화면으로 돌아간다", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "폰 배치에서는 쓰는 동안 로고가 없다(12/21 태오 결정). 로고로 처음 가는 길은 PC에서만 본다");
    await mockApi(page);
    await goToResult(page);
    await page.getByRole("button", { name: copy.logoLabel }).filter({ visible: true }).click();
    await expect(input(page)).toBeVisible();
    await expect(input(page)).toHaveValue("");
  });

  test("사용자가 쓴 문장은 주소와 페이지 제목에 들어가지 않는다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    expect(decodeURIComponent(page.url())).not.toContain("지쳤");
    expect(await page.title()).not.toContain("지쳤");
  });
});

// 하-2: "그냥 골라 주세요"를 눌렀는데 위의 방향 칩이 눌린 것처럼 보이면 안 된다
test.describe("방향을 고른 뒤 찾는 중 표시", () => {
  /** 추천 응답을 늦춰서 찾는 중 화면을 볼 시간을 만든다 */
  const slowRecommend = (page: import("@playwright/test").Page) =>
    page.route("**/api/recommend", async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.fallback();
    });

  test('"그냥 골라 주세요"를 누르면 칩은 켜지지 않고, 그 줄에 찾는 중 표시가 붙는다', async ({ page }) => {
    await mockApi(page);
    await slowRecommend(page);
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(page.getByRole("status").filter({ hasText: copy.reading.finding })).toBeVisible();
    await expect(page.locator(".home-wait-glow")).toHaveCount(0); // 빛나는 칩이 없다
    await expect(skipButton(page)).toBeDisabled();
    await expect(skipButton(page).locator(".home-dots")).toBeVisible(); // 점 세 개는 누른 줄 옆에
  });

  test("칩을 직접 고르면 그 칩이 빛나고, 그냥 골라 주세요 줄은 사라진다", async ({ page }) => {
    await mockApi(page);
    await slowRecommend(page);
    await page.goto("/");
    await send(page);
    await skipButton(page).waitFor();
    await page.getByRole("list").filter({ has: skipButton(page) }).getByRole("button").first().click();
    await expect(page.locator(".home-wait-glow")).toHaveCount(0); // 방향만 고른 때는 아직 찾지 않는다
    await page.getByRole("button", { name: copy.direction.mood.labels.calm }).click(); // 짐작한 방향(쉬기)이 맨 앞 칩이다

    await expect(page.getByRole("status").filter({ hasText: copy.reading.finding })).toBeVisible();
    await expect(page.locator(".home-wait-glow")).toHaveCount(1);
    await expect(page.getByRole("button", { name: copy.direction.mood.skip })).toHaveCount(0);
  });
});

// 고르는 과정 연출: 다른 테스트는 움직임 줄이기 설정으로 짧게 넘기므로, 평소 설정으로 한 번 끝까지 본다
test.describe("고르는 과정 연출", () => {
  test.use({ reducedMotion: "no-preference" });
  test.setTimeout(60_000);

  test("후보를 비교하다가 한 편을 고르고 결과로 넘어간다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(page.getByRole("status").filter({ hasText: copy.picking.comparing(5) })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: copy.picking.chosen })).toBeVisible({ timeout: 30_000 });
    await expect(retryCard(page)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("heading", { name: "기생충" })).toBeVisible();
  });

  test("서버가 준 후보가 2편이면 그 2편과 고른 영화만 비교한다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({}, { rejects: rejects(2) }) });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(page.getByRole("status").filter({ hasText: copy.picking.comparing(3) })).toBeVisible();
    // 들여다보는 후보의 제목과 서버가 준 뺀 이유가 떠오른다
    await expect(page.getByText("오늘 기분과는 조금 달라서 뺐어요 1")).toBeVisible({ timeout: 10_000 });
    await expect(retryCard(page)).toBeVisible({ timeout: 30_000 });
  });

  test("서버가 준 후보가 없으면 연출을 건너뛰고 바로 결과로 넘어간다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({}, { rejects: [] }) });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(retryCard(page)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("heading", { name: "기생충" })).toBeVisible();
  });

  // 최종 카드가 늘 오른쪽 아래에 있으면 두세 번 보고 나서 결과가 미리 보인다 (11/27 태오 시안).
  // 자리 번호: 0 오른쪽 위 · 1 왼쪽 아래 · 2 가운데 · 3 왼쪽 위 · 4 오른쪽 아래 (app/components/Picking.tsx의 SLOTS)
  test("최종으로 고를 카드의 자리가 추천마다 달라지고, 가운데에는 놓이지 않는다", async ({ page }) => {
    const pickSlot = async () => Number(await page.locator("[data-pick-slot]").getAttribute("data-pick-slot"));
    // 같은 영화가 연달아 와도(가짜 서버가 그렇다) 자리는 바뀌어야 한다. 여섯 번 받아 본다.
    // 실제 서버처럼 추천마다 새 추천 ID가 오게, 응답을 매번 새로 만든다
    await mockApi(page, { recommend: () => recommendOk() });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    const slots: number[] = [];
    for (let n = 0; n < 6; n++) {
      await expect(page.getByRole("status").filter({ hasText: copy.picking.comparing(5) })).toBeVisible();
      slots.push(await pickSlot());
      await page.getByRole("button", { name: copy.picking.skip }).click();
      await retryCard(page).click();
    }

    for (const slot of slots) expect([0, 1, 3, 4]).toContain(slot); // 가운데(2)가 아니다
    for (let n = 1; n < slots.length; n++) expect(slots[n]).not.toBe(slots[n - 1]); // 연달아 같은 자리가 아니다
    expect(new Set(slots).size).toBeGreaterThan(1);
  });

  test("최종으로 고를 카드의 자리가 영화에 따라 다르다", async ({ page }) => {
    const ids = [496243, 508442, 372058, 567646, 448491, 150540, 129, 13];
    await mockApi(page, { recommend: (_body, nth) => recommendOk({ id: ids[nth - 1], title: `영화 ${nth}` }) });
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    const slots: number[] = [];
    for (let n = 0; n < ids.length; n++) {
      await expect(page.getByRole("status").filter({ hasText: copy.picking.comparing(5) })).toBeVisible();
      const slot = Number(await page.locator("[data-pick-slot]").getAttribute("data-pick-slot"));
      slots.push(slot);
      // 표시만 바뀐 게 아니라 화면에서도 그 귀퉁이에 떠 있다: 무대 가운데에서 어느 쪽에 있는지 잰다
      const side = await page.locator("[data-pick-slot]").evaluate((card) => {
        const c = card.getBoundingClientRect();
        const stage = card.parentElement!.getBoundingClientRect();
        return { right: c.left + c.width / 2 > stage.left + stage.width / 2, below: c.top + c.height / 2 > stage.top + stage.height / 2 };
      });
      expect(side).toEqual({ right: slot === 0 || slot === 4, below: slot === 1 || slot === 4 });
      await page.getByRole("button", { name: copy.picking.skip }).click();
      if (n < ids.length - 1) await retryCard(page).click();
    }

    expect(slots).not.toContain(2);
    expect(new Set(slots).size).toBeGreaterThanOrEqual(3); // 네 귀퉁이 중 적어도 세 곳에 놓였다
  });

  // 중-7: 뺀 이유를 읽을 시간을 주면서 연출이 길어져서, 기다리기 싫으면 바로 결과로 갈 수 있어야 한다
  test("연출 도중에 '결과 바로 볼게요'를 누르면 바로 결과로 넘어간다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await page.getByRole("button", { name: copy.picking.skip }).click();
    await expect(retryCard(page)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("heading", { name: "기생충" })).toBeVisible();
  });

  // 카드를 키운 뒤에도 작은 폰에서 카드 묶음이 화면 밖으로 나가지 않는다 (무대를 통째로 줄인다)
  test("작은 화면에서도 후보 카드가 화면 밖으로 나가지 않는다", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await mockApi(page);
    await page.goto("/");
    await send(page);
    await skipButton(page).click();

    await expect(page.getByRole("status").filter({ hasText: copy.picking.comparing(5) })).toBeVisible();
    await page.waitForTimeout(3_500); // 다섯 장이 다 떠오르고 첫 장을 들여다볼 때까지
    const boxes = await page.locator("article").evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
    expect(boxes.length).toBe(5);
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
    }
    expect(await overflowsSideways(page)).toBe(false);
  });
});

// 웹 배치 (11/30 태오 시안): 창이 높으면 내용이 위에 몰리고 아래가 비어서, 남는 높이의 절반 + 창 높이의 5%만큼 내린다.
// 값은 app/components/home.css의 --home-shift에 있고, 오브 위의 빈 칸이 쓴다. 오브 뒤 빛 번짐은 두지 않는다(12/21)
test.describe("웹에서 내용의 세로 위치", () => {
  /** 오브 칸의 위쪽 자리 */
  const place = (page: Page) =>
    page.evaluate(() => {
      const orb = document.querySelector("main .w-40")!;
      return { top: orb.getBoundingClientRect().top };
    });
  const HEADER_AND_GAP = 68 + 36; // 헤더 높이 + 첫 화면의 오브 위 여백 (내리지 않았을 때 오브 칸의 자리)

  test("창이 높으면 내용이 내려온다", async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/");
    await expect(input(page)).toBeVisible();

    const high = await place(page);
    // (1100 - 800) ÷ 2 + 1100 × 5% = 205px
    expect(Math.round(high.top)).toBe(HEADER_AND_GAP + 205);

    // 창이 낮으면 내리지 않는다 (예전 배치 그대로)
    await page.setViewportSize({ width: 1440, height: 700 });
    const low = await place(page);
    expect(Math.round(low.top)).toBe(HEADER_AND_GAP);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("폰 배치에서는 창이 높아도 내리지 않는다", async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 1100 });
    await page.goto("/");
    await expect(input(page)).toBeVisible();

    const phone = await place(page);
    expect(Math.round(phone.top)).toBe(HEADER_AND_GAP);
  });

  test("오브 뒤에 빛 번짐이 없다 (첫 화면과 방향 고르기 모두)", async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/");
    await expect(input(page)).toBeVisible();
    await expect(page.locator(".home-glow")).toHaveCount(0);
    await send(page);
    await expect(skipButton(page)).toBeVisible();
    await expect(page.locator(".home-glow")).toHaveCount(0);
  });
});
