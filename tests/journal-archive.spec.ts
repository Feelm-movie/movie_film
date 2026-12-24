import { expect, test, type Page } from "@playwright/test";
import { copy, mockApi } from "./helpers";

// 보관함 (12/23 태오): 남긴 기록을 다시 보는 길. 책장의 서랍 → 펼친 포스터 아래 "보관함 보기" → 달마다 쌓인 목록 → 누르면 그 자리에서 펼쳐진다
const j = copy.journal;
const parasite = { id: 496243, title: "기생충", poster: "/poster.jpg" };
const sheet = (id: string, movie: object | null, note: string, at: number) => ({
  id,
  day: id.slice(0, 10),
  mood: movie ? "조용히 쉬고 싶다" : "",
  movie,
  after: null,
  note,
  at,
});
const SHEETS = [
  sheet("2026-11-28", null, "퇴근길에 눈이 왔다\n주머니가 따뜻했다", 1),
  sheet("2026-12-19", parasite, "계단 장면이 오래 남았다", 2),
  // 같은 영화를 다시 보기로 해서 생긴 빈 장. 예전 기록을 가리면 안 된다
  sheet("2026-12-20", parasite, "", 3),
];

const openDrawer = async (page: Page, sheets: object[] = SHEETS) => {
  await mockApi(page);
  await page.addInitScript(
    ([journal, drawer]) => {
      // 진짜 공유 창은 테스트 기기에서 뜨지 않게 한다(공유 창 테스트가 따로 바꿔 끼운다)
      if (!("asked" in window))
        Object.defineProperty(navigator, "canShare", { value: undefined });
      localStorage.setItem("feelm:typewriter", "type04_curved");
      localStorage.setItem("feelm:journal", journal);
      localStorage.setItem("feelm:drawer", drawer);
    },
    [JSON.stringify(sheets), JSON.stringify([{ ...parasite, at: 5 }])],
  );
  await page.goto("/");
  await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
  const jr = page.getByRole("dialog", { name: j.title });
  // 타자기 앞에서 글자 버튼으로 책장에 물러난다
  await jr.getByRole("button", { name: j.toShelf }).click({ timeout: 30_000 });
  await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
  await jr.getByRole("button", { name: j.posters, exact: true }).click();
  await expect(jr.locator(".tp-card").first()).toBeVisible({ timeout: 30_000 });
  return jr;
};

test.describe("보관함", () => {
  test.describe.configure({ timeout: 120_000 });

  test("포스터 아래 버튼으로 들어가 달마다 쌓인 기록을 펼쳐 읽고, 그 종이로 가서 고친다", async ({
    page,
  }) => {
    const jr = await openDrawer(page);
    const button = jr.getByRole("button", { name: j.archiveOpen });
    await expect(button).toBeVisible();
    // 버튼은 펼친 카드 아래에 있다
    const b = (await button.boundingBox())!;
    for (const c of await jr.locator(".tp-card").all()) {
      const r = (await c.boundingBox())!;
      expect(b.y).toBeGreaterThanOrEqual(r.y + r.height);
    }
    expect(b.height).toBeGreaterThanOrEqual(44);
    await button.click();

    // 최근 달이 위, 글이 없는 장은 빠진다
    const months = jr.locator(".ja-month");
    await expect(months).toHaveCount(2);
    await expect(months.first()).toContainText(j.archiveMonth(2026, 12));
    const heads = jr.locator(".ja-head");
    await expect(heads).toHaveCount(2);
    await expect(heads.nth(1)).toContainText("퇴근길에 눈이 왔다");

    // 맨 아래에 기록이 사라지는 경우를 알리고, 파일로 내보낼 수 있다
    await expect(jr.getByText(j.archiveNote)).toBeVisible();
    const file = page.waitForEvent("download");
    await jr.getByRole("button", { name: j.exportFile }).click();
    expect((await file).suggestedFilename()).toContain("feelm-journal");

    // 그 자리에서 펼쳐지고 다시 누르면 접힌다
    const note = jr.locator(".ja-body .jr-note");
    await heads.first().click();
    await expect(heads.first()).toHaveAttribute("aria-expanded", "true");
    await expect(note).toHaveText("계단 장면이 오래 남았다");
    await expect(jr.getByRole("button", { name: j.edit })).toBeVisible();
    await heads.first().click();
    await expect(heads.first()).toHaveAttribute("aria-expanded", "false");
    await expect(jr.getByRole("button", { name: j.edit })).toHaveCount(0);

    // 달을 접으면 그 달의 기록은 누를 수 없다
    await months.first().click();
    await expect(jr.getByRole("button", { name: /기생충/ })).toHaveCount(0);
    await months.first().click();

    // 고치기: 빈 새 장이 아니라 글이 있는 그 종이에서 이어 쓴다
    await heads.first().click();
    await jr.getByRole("button", { name: j.edit }).click();
    await expect(jr.getByRole("textbox", { name: j.after })).toHaveValue(
      "계단 장면이 오래 남았다",
    );
  });

  test("같은 영화의 빈 장이 새로 생겨도 포스터 뒤에 예전 기록이 보이고, 그 기록을 펼친 채로 연다", async ({
    page,
  }) => {
    const jr = await openDrawer(page);
    await jr.locator(".tp-card").first().click();
    await expect(jr.locator(".tp-card-text:not(.tp-card-gone)")).toContainText(
      "계단 장면이 오래 남았다",
    );
    await expect(jr.getByRole("button", { name: j.posterWrite })).toHaveCount(0);
    await expect(jr.getByRole("button", { name: j.archiveOpen })).toHaveCount(0);
    const card = jr.getByRole("button", { name: j.archiveCard });
    await expect
      .poll(async () => {
        const b = (await card.boundingBox())!;
        return Math.abs(b.x + b.width / 2 - page.viewportSize()!.width / 2);
      })
      .toBeLessThan(1.5);
    await card.click();
    await expect(jr.locator(".ja-head").first()).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    // 관람평은 원래 종이에서 적는다. 적는 칸이 보이는 자리로 간다
    await jr.getByRole("button", { name: j.share }).click();
    await expect(jr.getByText(j.shareTitle)).toBeInViewport();
  });

  test.describe("손가락으로 쓰는 기기", () => {
    test.use({ isMobile: true, hasTouch: true });
    test("휴대폰에서는 공유 창으로 기록 전체를 내보내고, 그냥 닫으면 아무 말도 하지 않는다", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        const asked: { name: string; text: string }[] = [];
        Object.assign(window, { asked });
        Object.defineProperty(navigator, "canShare", { value: () => true });
        Object.defineProperty(navigator, "share", {
          value: async ({ files }: { files: File[] }) => {
            asked.push({ name: files[0].name, text: await files[0].text() });
            // 첫 번째는 사용자가 공유 창을 닫은 경우
            if (asked.length === 1) throw new DOMException("", "AbortError");
          },
        });
      });
      const jr = await openDrawer(page);
      await jr.getByRole("button", { name: j.archiveOpen }).click();
      const button = jr.getByRole("button", { name: j.exportFile });
      const asked = () =>
        page.evaluate(
          () =>
            (window as unknown as { asked: { name: string; text: string }[] })
              .asked,
        );
      await button.click();
      await expect.poll(async () => (await asked()).length).toBe(1);
      await expect(jr.locator('.ja-foot [role="status"]')).toHaveText("");
      await button.click();
      await expect(jr.getByText(j.exportShared)).toBeVisible();
      const file = (await asked())[1];
      expect(file.name).toMatch(/^feelm-journal-.*\.json$/);
      // 목록에 안 보이는 글 없는 장까지 모두 담긴다
      expect(JSON.parse(file.text).pages).toHaveLength(3);
    });
  });

  test("보관함에서 Esc를 누르면 기록을 닫지 않고 책장으로 돌아간다", async ({
    page,
  }) => {
    const jr = await openDrawer(page);
    await jr.getByRole("button", { name: j.archiveOpen }).click();
    await expect(jr.locator(".ja")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
  });

  test("남긴 글이 없으면 보관함 보기 버튼이 없다", async ({ page }) => {
    const jr = await openDrawer(page, [SHEETS[2]]);
    await expect(jr.locator(".tp-archive")).toHaveCount(0);
  });

  test("3D 포스터는 화면의 포스터와 다른 주소로 받는다(먼저 본 그림 때문에 막히지 않게)", async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/w342/poster.jpg")) asked.push(r.url());
    });
    const jr = await openDrawer(page);
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    expect(asked.every((u) => u.endsWith("?pixels"))).toBe(true);
    await jr.getByRole("button", { name: j.archiveOpen }).click();
    await expect
      .poll(() => asked.some((u) => u.endsWith("/poster.jpg")))
      .toBe(true);
  });
});
