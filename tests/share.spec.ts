import { expect, test, type Page } from "@playwright/test";
import { copy, goToResult, mockApi, overflowsSideways } from "./helpers";

// 결과 화면의 "이 영화 공유하기" (12/23). 토스 공유창은 토스 앱에서만 열려서 여기서는 웹 쪽만 본다
type Shared = { text?: string; url?: string };
type W = { shared: Shared[]; copied: string[]; dataLayer: unknown[]; gtag: (...a: unknown[]) => void };

const setup = (page: Page, mode: "sheet" | "cancel" | "copy" | "blocked") =>
  page.addInitScript((mode) => {
    const w = window as unknown as W;
    w.shared = [];
    w.copied = [];
    w.dataLayer = [];
    w.gtag = (...a) => w.dataLayer.push(a);
    const share = async (d: Shared) => {
      w.shared.push(d);
      if (mode === "cancel") throw new DOMException("닫음", "AbortError");
    };
    Object.defineProperty(navigator, "share", { configurable: true, value: mode === "sheet" || mode === "cancel" ? share : undefined });
    const writeText = async (t: string) => {
      if (mode === "blocked") throw new Error("막힘");
      w.copied.push(t);
    };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  }, mode);

const button = (page: Page) => page.getByRole("button", { name: copy.result.share.button });
const read = <K extends keyof W>(page: Page, key: K) => page.evaluate((k) => (window as unknown as Record<string, unknown>)[k], key as string) as Promise<W[K]>;

test("공유창에는 영화 제목과 주소만 가고, 쓴 문장은 가지 않는다", async ({ page }) => {
  await setup(page, "sheet");
  const calls = await mockApi(page);
  await goToResult(page);
  await button(page).click();
  await expect.poll(async () => (await read(page, "shared")).length).toBe(1);
  const [sent] = await read(page, "shared");
  expect(sent).toEqual({ text: copy.result.share.message("기생충"), url: new URL(page.url()).origin });
  const written = String(calls.emotion[0].text);
  expect(written.length).toBeGreaterThan(1);
  expect(JSON.stringify(sent)).not.toContain(written);
  // GA에는 영화 번호만 간다
  const events = (await read(page, "dataLayer")).filter((e) => (e as unknown[])[1] === "share_click") as [string, string, Record<string, unknown>][];
  expect(events).toHaveLength(1);
  expect(Object.keys(events[0][2]).sort()).toEqual(["app_version", "movie_id"]);
});

test("공유창을 그냥 닫으면 복사하지 않고 안내도 뜨지 않는다", async ({ page }) => {
  await setup(page, "cancel");
  await mockApi(page);
  await goToResult(page);
  await button(page).click();
  await expect.poll(async () => (await read(page, "shared")).length).toBe(1);
  expect(await read(page, "copied")).toEqual([]);
  await expect(page.getByText(copy.result.share.failed)).toHaveCount(0);
  // 닫은 뒤 다시 누를 수 있다
  await button(page).click();
  await expect.poll(async () => (await read(page, "shared")).length).toBe(2);
});

test("공유창이 없으면 글과 주소를 복사하고 알려 준다", async ({ page }) => {
  await setup(page, "copy");
  await mockApi(page);
  await goToResult(page);
  await button(page).click();
  await expect(page.getByText(copy.result.share.copied)).toBeVisible();
  expect(await read(page, "copied")).toEqual([`${copy.result.share.message("기생충")}\n${new URL(page.url()).origin}`]);
  expect(await overflowsSideways(page)).toBe(false);
});

test("복사도 막혀 있으면 실패했다고 알려 준다", async ({ page }) => {
  await setup(page, "blocked");
  await mockApi(page);
  await goToResult(page);
  await button(page).click();
  await expect(page.getByText(copy.result.share.failed)).toBeVisible();
});
