// 다시 뽑기·좋아요·만족도 이벤트에 "어느 추천(추천 번호·방향 칩)이었는지"가 같이 나가는지 (12/12)
// 칩별 적중률을 세려면 이 값이 있어야 한다. GA는 테스트에서 붙지 않으므로 gtag를 가짜로 두고 보낸 값을 모은다.
import { expect, test, type Page } from "@playwright/test";
import { copy, goToResult, mockApi, provider, recommendOk, retryCard } from "./helpers";

type Sent = { name: string; params: Record<string, unknown> };
async function catchGa(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __ga: unknown[]; gtag: (...a: unknown[]) => void };
    w.__ga = [];
    w.gtag = (kind, name, params) => { if (kind === "event") w.__ga.push({ name, params }); };
  });
}
const events = (page: Page, name: string) =>
  page.evaluate((n) => (window as unknown as { __ga: Sent[] }).__ga.filter((e) => e.name === n).map((e) => e.params), name);

test("다시 뽑기와 좋아요·싫어요에 추천 번호와 방향 칩이 실린다", async ({ page }) => {
  await catchGa(page);
  const first = recommendOk({ providers: [provider("netflix")] }, { recommendation_id: "rec-first", emotion: "tired", direction: "rest" });
  await mockApi(page, { recommend: first });
  await goToResult(page);

  await page.getByRole("button", { name: copy.result.feedback.like }).click();
  expect(await events(page, "feedback_like")).toEqual([
    expect.objectContaining({ recommendation_id: "rec-first", emotion: "tired", direction: "rest", movie_id: first.movie.id }),
  ]);

  await retryCard(page).click();
  expect(await events(page, "retry_click")).toEqual([
    expect.objectContaining({ recommendation_id: "rec-first", emotion: "tired", direction: "rest", movie_id: first.movie.id, rec_index: 1 }),
  ]);
});

test("보러 가기를 누르면 추천 번호와 칩을 기억했다가 만족도 답에 붙인다", async ({ page }) => {
  await catchGa(page);
  const rec = recommendOk({ providers: [provider("netflix")] }, { recommendation_id: "rec-watch", emotion: "tired", direction: "rest" });
  await mockApi(page, { recommend: rec });
  await goToResult(page);
  // 새 창으로 넘어가지 않게 기록만 남기고 이동은 막는다
  const link = page.getByRole("link", { name: new RegExp(`${copy.ott.names.netflix}${copy.result.watch.go}`) });
  await link.evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
  await link.click();
  const saved = await page.evaluate(() => JSON.parse(window.localStorage.getItem("feelm:watched") ?? "[]"));
  expect(saved[0]).toMatchObject({ id: rec.movie.id, rec_id: "rec-watch", emotion: "tired", direction: "rest" });

  // 3시간 넘게 지난 것으로 바꿔 다시 들어오면 카드가 묻고, 답에 그때의 추천 번호와 칩이 붙는다
  await page.evaluate(() => {
    const list = JSON.parse(window.localStorage.getItem("feelm:watched")!);
    list[0].at = Date.now() - 4 * 60 * 60 * 1000;
    window.localStorage.setItem("feelm:watched", JSON.stringify(list));
  });
  await page.goto("/");
  const card = page.getByRole("region", { name: copy.review.label });
  await card.getByRole("button", { name: "좋아졌어요" }).click();
  await card.getByRole("button", { name: copy.review.commentSkip }).last().click(); // 답은 한줄평을 남기거나 건너뛴 뒤에 나간다
  await expect.poll(() => events(page, "review_submit")).toEqual([
    expect.objectContaining({ after_mood: "good", movie_id: rec.movie.id, recommendation_id: "rec-watch", emotion: "tired", direction: "rest" }),
  ]);
});

test("예전에 저장된 기록(칩 정보 없음)도 카드가 뜨고 답이 나간다", async ({ page }) => {
  await catchGa(page);
  await page.addInitScript(() => {
    if (window.localStorage.getItem("feelm:watched") === null)
      window.localStorage.setItem("feelm:watched", JSON.stringify([{ id: 496243, title: "기생충", poster: null, at: Date.now() - 4 * 60 * 60 * 1000 }]));
  });
  await mockApi(page);
  await page.goto("/");
  const card = page.getByRole("region", { name: copy.review.label });
  await card.getByRole("button", { name: "별로였어요" }).click();
  await card.getByRole("button", { name: copy.review.commentSkip }).last().click();
  await expect.poll(() => events(page, "review_submit")).toEqual([expect.objectContaining({ after_mood: "bad", movie_id: 496243 })]);
  const sent = await events(page, "review_submit");
  expect(sent[0]).not.toHaveProperty("recommendation_id");
});
