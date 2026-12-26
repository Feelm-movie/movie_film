import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { copy, mockApi } from "./helpers";

// 기록을 이미지로 (12/26 태오): 종이의 "이미지로 저장" → 미리보기 → 저장하거나 공유하기
const j = copy.journal;
const movie = { id: 496243, title: "기생충", poster: "/poster.jpg" };
const sheet = (note: string, m: object | null = movie) => ({
  id: "2026-12-19",
  day: "2026-12-19",
  mood: "조용히 쉬고 싶다",
  movie: m,
  after: null,
  note,
  at: 1,
});

const openPaper = async (page: Page, s: object, share: boolean) => {
  await mockApi(page);
  await page.addInitScript(
    ([journal, on]) => {
      const asked: { name: string; type: string }[][] = [];
      Object.assign(window, { asked });
      Object.defineProperty(navigator, "canShare", {
        value: on ? () => true : undefined,
      });
      Object.defineProperty(navigator, "share", {
        value: async ({ files }: { files: File[] }) => {
          asked.push(files.map((f) => ({ name: f.name, type: f.type })));
          if (asked.length === 1) throw new DOMException("", "AbortError"); // 첫 번째는 공유 창을 그냥 닫은 경우
        },
      });
      localStorage.setItem("feelm:typewriter", "type04_curved");
      localStorage.setItem("feelm:journal", journal as string);
    },
    [JSON.stringify([s]), share] as const,
  );
  await page.goto("/");
  await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
  const jr = page.getByRole("dialog", { name: j.title, exact: true });
  await expect(jr).toBeVisible();
  // 타자기 앞에서 시작한다. 그대로 앉으면 오늘 종이가 보이고, 한 장 앞으로 넘긴다
  await jr.getByRole("button", { name: j.pick }).click({ timeout: 30_000 });
  await expect(jr.locator(".tp-3d")).toHaveCount(0, { timeout: 30_000 });
  await jr.getByRole("button", { name: j.prev }).click();
  return jr;
};
const preview = (page: Page) =>
  page.getByRole("dialog", { name: j.imageTitle });
const openImage = async (page: Page, jr: ReturnType<Page["getByRole"]>) => {
  await jr.getByRole("button", { name: j.image }).click({ timeout: 30_000 });
  await expect(preview(page).getByRole("img").first()).toBeVisible({
    timeout: 30_000,
  });
};

test.describe("기록 이미지", () => {
  test.describe.configure({ timeout: 120_000 });

  test("1080×1920 이미지로 내려받고, 뒤로 가기는 미리보기만 닫는다", async ({
    page,
  }) => {
    const jr = await openPaper(page, sheet("계단 장면이 오래 남았다"), false);
    await openImage(page, jr);
    const img = preview(page).getByRole("img");
    await expect(img).toHaveCount(1);
    expect(
      await img.evaluate((e: HTMLImageElement) => [
        e.naturalWidth,
        e.naturalHeight,
      ]),
    ).toEqual([1080, 1920]);
    await expect(
      preview(page).getByRole("button", { name: j.imageShare, exact: true }),
    ).toHaveCount(0);

    const wait = page.waitForEvent("download");
    await preview(page).getByRole("button", { name: j.imageSave }).click();
    const file = await wait;
    expect(file.suggestedFilename()).toBe("Feelm 기록 2026-12-19.jpg");
    expect([...readFileSync(await file.path()).subarray(0, 2)]).toEqual([
      0xff, 0xd8,
    ]);
    await expect(preview(page).getByText(j.imageSaved)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(preview(page)).toBeHidden();
    await expect(jr.getByRole("button", { name: j.image })).toBeVisible();

    // 보관함에서 펼친 기록에서도 같은 미리보기가 열린다
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    await jr.locator(".ja-head").first().click();
    await jr.locator(".ja").getByRole("button", { name: j.image }).click();
    await expect(preview(page).getByRole("img")).toBeVisible();
  });

  test("글을 막 찍으면 이미지 카드가 한 번 올라오고, 다른 장으로 넘기면 사라진다", async ({
    page,
  }) => {
    const jr = await openPaper(page, sheet("계단 장면이 오래 남았다"), false);
    const offer = jr.getByRole("region", { name: j.imageTitle });
    await expect(jr.getByRole("button", { name: j.image })).toBeVisible();
    await expect(offer).toBeHidden(); // 예전 기록을 볼 때는 권하지 않는다

    const print = async (text: string) => {
      await jr.getByRole("button", { name: j.edit }).click();
      await jr.getByRole("textbox", { name: j.after }).fill(text);
      await jr.getByRole("button", { name: j.save }).click();
      await expect(offer).toBeVisible({ timeout: 15_000 });
    };
    await print("비 오는 장면이 오래 남았다");
    await offer.getByRole("button", { name: j.image }).click();
    await expect(preview(page).getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview(page)).toBeHidden();
    await expect(offer).toBeHidden();

    await print("비 오는 장면이 더 오래 남았다");
    await offer.getByRole("button", { name: j.imageClose }).click();
    await expect(offer).toBeHidden();

    await print("다시 봐도 비 오는 장면이다");
    await jr.getByRole("button", { name: j.next }).click();
    await expect(offer).toBeHidden();
    await jr.getByRole("button", { name: j.prev }).click();
    await expect(jr.getByText("다시 봐도 비 오는 장면이다")).toBeInViewport();
    await expect(offer).toBeHidden();
  });

  test("긴 글은 여러 장으로 나뉘고, 영화 없는 기록도 이미지가 된다", async ({
    page,
  }) => {
    const long = "오늘은 오래 걸었다 ".repeat(100).trim();
    const jr = await openPaper(page, sheet(long, null), false);
    await openImage(page, jr);
    const n = await preview(page).getByRole("img").count();
    expect(n).toBeGreaterThan(1);
    await expect(
      preview(page).getByRole("img", { name: j.page(n, n) }),
    ).toHaveCount(1);
  });

  test("글을 쓰지 않은 장에는 버튼이 없다", async ({ page }) => {
    const jr = await openPaper(page, sheet(""), false);
    await expect(jr.getByText(movie.title, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(jr.getByRole("button", { name: j.image })).toHaveCount(0);
  });

  test.describe("손가락으로 쓰는 기기", () => {
    test.use({ isMobile: true, hasTouch: true });
    test("휴대폰에서는 공유 창으로 이미지를 보낸다", async ({
      page,
    }) => {
      const jr = await openPaper(page, sheet("계단 장면이 오래 남았다"), true);
      await openImage(page, jr);
      const button = preview(page).getByRole("button", { name: /공유하기$/ });
      const asked = () =>
        page.evaluate(() => (window as unknown as { asked: object[][] }).asked);
      await button.click();
      await expect.poll(async () => (await asked()).length).toBe(1);
      // 공유 창을 그냥 닫은 것은 실패가 아니다
      await expect(preview(page).getByText(j.imageSaveFailed)).toHaveCount(0);
      await button.click();
      await expect.poll(async () => (await asked()).length).toBe(2);
      expect((await asked())[1]).toEqual([
        { name: "Feelm 기록 2026-12-19.jpg", type: "image/jpeg" },
      ]);
    });
  });
});
