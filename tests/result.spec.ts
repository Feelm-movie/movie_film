import { expect, test } from "@playwright/test";
import { copy, goToResult, mockApi, overflowsSideways, passFirstAsk, provider, recommendOk, rejects, retryCard, send, skipButton } from "./helpers";

// 결과 화면: 값이 없을 때의 빈 칸 처리, 배지, 반응, 의견 남기기 (개발 가이드 7절 "빈 화면")
const card = (page: import("@playwright/test").Page) => page.locator("article").first();

test.describe("결과 화면의 빈 값 처리", () => {
  test("평점과 상영시간이 있으면 카드에 보여 준다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    await expect(card(page)).toContainText("8.5");
    await expect(card(page)).toContainText(`${copy.result.ratingSource} 1.8${copy.result.tenThousand} ${copy.result.votesUnit}`);
    await expect(card(page)).toContainText(`132${copy.result.runtimeUnit}`);
    await expect(card(page)).toContainText("코미디");
  });

  test("평점이 없으면 평점 칸만 빠진다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ rating: null, vote_count: 0 }) });
    await goToResult(page);
    await expect(card(page)).not.toContainText(copy.result.ratingSource);
    await expect(card(page)).toContainText(`132${copy.result.runtimeUnit}`);
  });

  test("평가한 사람이 100명 미만이면 평점을 숨긴다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ rating: 9.9, vote_count: 99 }) });
    await goToResult(page);
    await expect(card(page)).not.toContainText("9.9");
    await expect(card(page)).not.toContainText(copy.result.ratingSource);
  });

  // 앰비언트 글로우 (v1 시안): 포스터를 흐리게 번지게 해서 카드 뒤에 깐다. 꾸밈이라 화면 읽기 프로그램에는 읽히지 않는다
  test("카드 뒤에 포스터 색의 빛 번짐이 깔리고, 가로로 넘치지 않는다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    const glow = page.getByTestId("ambient");
    await expect(glow).toHaveCSS("background-image", /\/w500\/poster\.jpg/);
    await expect(glow).toHaveAttribute("aria-hidden", "true");
    await expect(glow).toHaveCSS("pointer-events", "none"); // 빛이 번진 자리의 버튼·글을 가로막지 않는다
    // 카드와 같은 자리·같은 크기에서 번진다 (번지기 전 크기)
    const size = await glow.evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]);
    expect(size).toEqual([240, 336]);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("상영시간·장르가 없어도 화면이 깨지지 않는다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ runtime: null, genres: [], rating: null, vote_count: 0 }) });
    await goToResult(page);
    await expect(page.getByRole("heading", { name: "기생충" })).toBeVisible();
    await expect(card(page)).not.toContainText(copy.result.runtimeUnit);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("제목과 줄거리가 아주 길어도 가로로 넘치지 않는다", async ({ page }) => {
    const longTitle = "세상에서 가장 긴 제목을 가진 영화의 아주아주 긴 한국어 제목 그리고 부제";
    await mockApi(page, { recommend: recommendOk({ title: longTitle, overview: "줄거리가 아주 깁니다. ".repeat(60), reason: "고른 이유도 깁니다. ".repeat(20) }) });
    await goToResult(page);
    await expect(page.getByRole("heading", { name: longTitle })).toBeVisible();
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("구독으로 못 보고 따로 결제해야 하는 곳은 '결제하고 보기'로 알려 준다", async ({ page }) => {
    if ((page.viewportSize()?.width ?? 0) < 768) await page.setViewportSize({ width: 360, height: 740 }); // 가장 좁은 폰에서도 글자가 잘리지 않아야 한다
    await mockApi(page, { recommend: recommendOk({ providers: [provider("coupang", { paid: true }), provider("wavve", { paid: true })] }) });
    await goToResult(page);
    const links = page.getByRole("link", { name: new RegExp(copy.result.watch.goPaidShort) }).filter({ visible: true });
    await expect(links).toHaveCount(2);
    await expect(page.getByRole("link", { name: new RegExp(copy.result.watch.goShort) }).filter({ visible: true })).toHaveCount(0);
    for (const label of await links.locator("span.truncate").all()) expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("볼 수 있는 곳이 여러 곳이면 모두 보러 가기로 나온다. PC에서는 개수도 알려 준다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ providers: [provider("netflix"), provider("wavve"), provider("watcha")] }) });
    await goToResult(page);
    // 폰은 화면 아래 막대, PC는 카드 아래 줄을 쓴다. 둘 다 그려 두고 하나만 보이므로 보이는 것만 센다(12/10)
    await expect(page.locator('section a[target="_blank"]').filter({ visible: true })).toHaveCount(3);
    // 개수 글자는 PC에만 있다. 폰 막대는 점으로 알려 준다
    if (test.info().project.name === "pc") await expect(page.getByText(`3${copy.result.watch.count}`)).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`${copy.ott.names.wavve}${copy.result.watch.go}`) })).toHaveAttribute("href", "https://example.com/watch/wavve");
    expect(await overflowsSideways(page)).toBe(false);
  });
});

// 내 OTT에 맞는 영화가 없어서 다른 OTT의 영화를 추천했을 때의 안내 ("고른 곳엔 없어서, ○○에서 볼 수 있는 영화로 찾았어요.")
test.describe("내 OTT에 없는 영화 안내", () => {
  const meta = (on_my_ott: boolean) => ({ meta: { latency_ms: 120, cold_start: false, on_my_ott } });
  const notice = (page: import("@playwright/test").Page, names: string) =>
    page.getByRole("note").filter({ hasText: `${copy.result.notOnMyOtt.before}${names}${copy.result.notOnMyOtt.after}` });

  /** 첫 화면에서 넷플릭스를 내 OTT로 고르고 결과 화면까지 간다 */
  async function goWithNetflix(page: import("@playwright/test").Page) {
    await page.goto("/");
    await page.getByRole("button", { name: copy.ott.names.netflix }).click();
    await passFirstAsk(page);
    await send(page);
    await skipButton(page).click();
    await retryCard(page).waitFor();
  }

  test("내 OTT를 골랐는데 다른 OTT의 영화가 오면, 어디서 볼 수 있는지 안내한다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ providers: [provider("wavve"), provider("watcha")] }, meta(false)) }, { firstVisit: true });
    await goWithNetflix(page);
    await expect(notice(page, `${copy.ott.names.wavve}·${copy.ott.names.watcha}`)).toBeVisible();
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("추천받은 영화가 내 OTT에 있으면 안내하지 않는다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ providers: [provider("netflix", { is_my_ott: true })] }, meta(true)) }, { firstVisit: true });
    await goWithNetflix(page);
    await expect(notice(page, copy.ott.names.netflix)).toHaveCount(0);
  });

  test('내 OTT를 고르지 않았으면("상관없어요") 안내하지 않는다', async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ providers: [provider("wavve")] }, meta(false)) });
    await goToResult(page);
    await expect(notice(page, copy.ott.names.wavve)).toHaveCount(0);
  });
});

test.describe("청소년 관람불가 배지", () => {
  test('청소년관람불가 영화는 제목 옆에 "19" 배지가 붙는다', async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ adult_only: true }) });
    await goToResult(page);
    await expect(card(page).getByText(copy.result.adultLabel)).toBeAttached();
    await expect(card(page).getByText(copy.result.adultBadge, { exact: true })).toBeVisible();
  });

  test("그 밖의 영화에는 배지가 없다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    await expect(card(page).getByText(copy.result.adultLabel)).toHaveCount(0);
  });
});

test.describe("반응 카드", () => {
  test("반응을 고르면 감사 문구가 나오고 다시 고를 수 없다. 새 추천을 받으면 처음 상태로 돌아온다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    const like = page.getByRole("button", { name: copy.result.feedback.like });
    const dislike = page.getByRole("button", { name: copy.result.feedback.dislike });

    await expect(page.getByText(copy.result.feedback.label)).toBeVisible();
    await dislike.click();
    await expect(page.getByText(copy.result.feedback.thanks)).toBeVisible();
    await expect(like).toBeDisabled();
    await expect(dislike).toBeDisabled();

    await retryCard(page).click();
    await expect(page.getByText(copy.result.feedback.label)).toBeVisible();
    await expect(page.getByRole("button", { name: copy.result.feedback.like })).toBeEnabled();
  });
});

// 고민했던 후보: 고르는 과정 연출에 나온 후보를 결과 화면에서 글로 다시 볼 수 있다 (연출과 같은 0~4편, 0편이면 숨김)
// 한줄평 (12/3, docs/designs/comments-v1.md): feelm에서 보고 온 사람이 남긴 0~3개. 정보 상자의 줄거리 아래에 나온다.
// 빈 배열이면 "첫 한줄평" 안내를 보여 주고, 칸이 없으면(서버 DB 오류) 칸 전체를 숨긴다
test.describe("한줄평 (먼저 본 사람들)", () => {
  const COMMENTS = [
    { id: 1, body: "잔잔해서 쉬는 날 보기 좋았어요", mood: "good" },
    { id: 2, body: "음식 장면이 마음을 편하게 해 줘요", mood: "okay" },
    { id: 3, body: "큰 사건이 없어서 조금 심심했어요", mood: "bad" },
  ] as const;
  const list = COMMENTS.map((c) => ({ ...c }));
  const title = (page: import("@playwright/test").Page) => page.getByText(copy.result.audienceTitle, { exact: true });
  /** 누가 쓴 글인지 안내: 제목 옆 ⓘ 아이콘(tip)을 올리거나 누르면 말풍선(source)으로 뜬다 */
  const source = (page: import("@playwright/test").Page) => page.getByText(copy.result.audienceSource, { exact: true });
  const tip = (page: import("@playwright/test").Page) => page.getByRole("button", { name: copy.result.audienceSource });
  /** 정보 상자에서 "먼저 본 사람들" 항목 */
  const box = (page: import("@playwright/test").Page) => page.locator("dl > div").filter({ has: title(page) });
  const report = (page: import("@playwright/test").Page) => box(page).getByRole("button", { name: copy.result.report, exact: true });

  test("3개가 오면 제목, 글 3줄과 표정, ⓘ 아이콘이 줄거리 아래에 보인다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ comments: list }) });
    await goToResult(page);

    await expect(title(page)).toBeVisible();
    const items = box(page).getByRole("listitem");
    await expect(items).toHaveCount(3);
    for (const [i, c] of COMMENTS.entries()) {
      await expect(items.nth(i)).toContainText(c.body);
      await expect(items.nth(i).getByRole("img", { name: copy.result.audienceMood[c.mood] })).toBeVisible();
    }
    await expect(tip(page)).toBeVisible();
    await expect(source(page)).toBeHidden();
    // 정보 상자의 세 번째 항목이다: 고른 이유 → 줄거리 → 먼저 본 사람들
    const terms = await page.locator("dl > div > dt").allTextContents();
    expect(terms).toHaveLength(3);
    expect(terms[2]).toContain(copy.result.audienceTitle);
  });

  test("제목 옆에 전체 인원, 그 아래에 표정별 인원이 나온다(3줄 밖의 글도 센다)", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ comments: list, comment_counts: { good: 8, okay: 3, bad: 0 } }) });
    await goToResult(page);

    await expect(box(page).locator("dt")).toContainText(copy.result.audienceCount(11));
    const breakdown = copy.result.audienceBreakdown([
      { label: copy.result.audienceMood.good, n: 8 },
      { label: copy.result.audienceMood.okay, n: 3 },
      { label: copy.result.audienceMood.bad, n: 0 },
    ]);
    await expect(box(page).getByRole("img", { name: breakdown })).toHaveText("830");
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("빈 배열이면 칸을 숨기지 않고 첫 한줄평 안내를 보여 준다(인원은 나오지 않는다)", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ comments: [], comment_counts: { good: 0, okay: 0, bad: 0 } }) });
    await goToResult(page);

    await expect(title(page)).toBeVisible();
    await expect(box(page).getByText(copy.result.audienceEmpty)).toBeVisible();
    await expect(box(page).getByRole("listitem")).toHaveCount(0);
    await expect(box(page).locator("dt")).not.toContainText(copy.result.audienceCount(0));
  });

  test("칸이 없으면(서버 DB 오류) 제목과 ⓘ 아이콘까지 아무것도 보이지 않는다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({}) });
    await goToResult(page);

    await expect(title(page)).toHaveCount(0);
    await expect(tip(page)).toHaveCount(0);
    await expect(page.locator("dl > div")).toHaveCount(2); // 고른 이유, 줄거리만
  });

  test("신고: 창이 뜨고 사유를 골라야 보낼 수 있다. 보내면 그 줄을 숨긴다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ comments: list }) });
    const sent: unknown[] = [];
    await page.route("**/api/comments/report", async (route) => {
      sent.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true } });
    });
    await goToResult(page);
    const d = copy.result.reportDialog;
    const dialog = page.getByRole("dialog", { name: d.title });

    // 취소하면 아무것도 보내지 않는다
    await report(page).first().click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(d.notice)).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(4);
    await expect(dialog.getByRole("button", { name: d.submit })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(sent).toHaveLength(0);

    await report(page).first().click();
    await dialog.getByRole("radio", { name: d.reasons.spoiler }).check();
    await dialog.getByRole("button", { name: d.submit }).click();
    await expect(dialog).toBeHidden();

    await expect(box(page).getByRole("listitem")).toHaveCount(2);
    await expect(box(page).getByRole("listitem").filter({ hasText: COMMENTS[0].body })).toHaveCount(0); // 닫힌 신고 창에는 마지막 글이 남아 있어 목록만 본다
    await expect(box(page).getByRole("status")).toHaveText(copy.result.reported);
    await expect.poll(() => sent).toEqual([{ comment_id: 1, reason: "spoiler" }]);
    // 신고 버튼도 누르는 곳이 44px 이상이다
    const b = (await report(page).first().boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
  });

  test("ⓘ 아이콘을 누르면 말풍선이 뜨고, 바깥을 누르면 닫힌다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({ comments: list }) });
    await goToResult(page);

    await tip(page).click();
    await expect(source(page)).toBeVisible();
    expect(await overflowsSideways(page)).toBe(false);
    const bubble = (await source(page).boundingBox())!;
    expect(bubble.x).toBeGreaterThanOrEqual(0);
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(page.viewportSize()!.width);

    await page.getByText(copy.result.reason, { exact: true }).click();
    await expect(source(page)).toBeHidden();
  });

  test("40자를 꽉 채운 3줄이 와도 가로로 넘치지 않고, 줄이 바뀐 글이 표정 아래로 들어가지 않는다", async ({ page }) => {
    const long = ["가", "나", "다"].map((ch, i) => ({ id: i + 1, body: ch.repeat(40), mood: "good" as const })); // 띄어쓰기 없는 40자: 줄바꿈하기 가장 나쁜 경우
    await mockApi(page, { recommend: recommendOk({ comments: long }) });
    await goToResult(page);

    await expect(box(page).getByRole("listitem")).toHaveCount(3);
    expect(await overflowsSideways(page)).toBe(false);
    for (const item of await box(page).getByRole("listitem").all()) {
      const face = (await item.getByRole("img").boundingBox())!;
      const text = (await item.getByText(/^(가|나|다)+$/).boundingBox())!;
      const btn = (await item.getByRole("button").boundingBox())!;
      expect(face.x + face.width).toBeLessThanOrEqual(text.x);
      expect(face.y).toBeGreaterThanOrEqual(text.y - 2);
      expect(face.y + face.height).toBeLessThan(text.y + 24);
      expect(text.x + text.width).toBeLessThanOrEqual(btn.x + 1); // 글이 신고 버튼 밑으로 들어가지 않는다
    }
  });

  test('칸이 생겨도 "볼 수 있는 곳"의 자리는 그대로다', async ({ page }) => {
    const top = async (movie: Parameters<typeof recommendOk>[0]) => {
      await mockApi(page, { recommend: recommendOk(movie) });
      await goToResult(page);
      await page.evaluate(() => document.fonts.ready);
      return (await page.getByRole("region", { name: copy.result.watch.label }).boundingBox())!.y; // 폰은 아래 막대, PC는 카드 아래 줄
    };
    const without = await top({});
    const withNotes = await top({ comments: ["가", "나", "다"].map((ch, i) => ({ id: i + 1, body: ch.repeat(40), mood: "good" as const })) });

    expect(withNotes).toBe(without);
  });
});

test.describe("다른 후보도 고민했어요", () => {
  const box = (page: import("@playwright/test").Page) => page.getByRole("button", { name: copy.result.considered });

  test("접혀 있다가 펼치면 연출에 나온 후보 4편의 제목·뺀 이유·썸네일이 모두 나온다", async ({ page }) => {
    await mockApi(page); // 서버가 후보 4편을 준다
    await goToResult(page);

    await expect(box(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText("오늘 기분과는 조금 달라서 뺐어요 1")).toBeHidden(); // 접혀 있는 동안에는 보이지 않는다

    await box(page).click();
    await expect(box(page)).toHaveAttribute("aria-expanded", "true");
    for (const n of [1, 2, 3, 4]) {
      await expect(page.getByText(`〈후보 영화 ${n}〉`)).toBeVisible();
      await expect(page.getByText(`오늘 기분과는 조금 달라서 뺐어요 ${n}`)).toBeVisible();
    }

    // 다시 누르면 접힌다
    await box(page).click();
    await expect(box(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText("〈후보 영화 1〉")).toBeHidden();
    await box(page).click();
    // 썸네일은 후보마다 늘 나온다(태오 시안 11/30). 서버가 화면 정보(movie)를 주지 않은 후보는 바꿀 수 없어서 버튼이 없다
    const list = page.getByRole("list").filter({ hasText: "〈후보 영화 1〉" });
    await expect(list.locator("img")).toHaveCount(4);
    await expect(list.getByRole("button")).toHaveCount(0);
    await expect(list.getByRole("link")).toHaveCount(0);
    expect(await overflowsSideways(page)).toBe(false);
  });

  test('"이 영화로 볼게요"를 누르면 그 후보가 결과가 되고, 처음 추천작은 후보 칸으로 내려간다', async ({ page }) => {
    const base = recommendOk();
    const swapTo = { ...base.movie, id: 1000, title: "후보 영화 1", reason: "바꾼 영화를 고른 이유", providers: [provider("watcha")] };
    const nowhere = { ...base.movie, id: 1001, title: "후보 영화 2", providers: [] };
    const [r1, r2] = rejects(2);
    await mockApi(page, { recommend: recommendOk({}, { rejects: [{ ...r1, movie: swapTo }, { ...r2, movie: nowhere }] }) });
    await goToResult(page);
    await box(page).click();

    // 볼 곳이 없는 후보는 버튼 대신 이유가 나온다
    await expect(page.getByRole("button", { name: copy.result.swap.button })).toHaveCount(1);
    await expect(page.getByText(copy.result.swap.nowhere)).toBeVisible();

    await page.getByRole("button", { name: copy.result.swap.button }).click();
    await expect(page.getByText("바꾼 영화를 고른 이유")).toBeVisible();
    await box(page).click();
    await expect(page.getByText(`〈기생충〉`)).toBeVisible();
    await expect(page.getByText(copy.result.swap.first)).toBeVisible();
    await expect(page.getByText("〈후보 영화 1〉")).toHaveCount(0);

    // 처음 추천작으로 되돌릴 수도 있다
    await page.getByRole("button", { name: copy.result.swap.button }).first().click();
    await expect(page.getByText(base.movie.reason)).toBeVisible();
    expect(await overflowsSideways(page)).toBe(false);
  });

  test("서버가 준 후보가 1편이면 그 1편만 보여 준다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({}, { rejects: rejects(1) }) });
    await goToResult(page);

    await box(page).click();
    await expect(page.getByText("〈후보 영화 1〉")).toBeVisible();
    await expect(page.getByText("〈후보 영화 2〉")).toHaveCount(0);
  });

  test("서버가 준 후보가 없으면 칸이 나오지 않는다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({}, { rejects: [] }) });
    await goToResult(page);

    await expect(box(page)).toHaveCount(0);
  });

  test("서버가 4편보다 많이 줘도 연출에 나오는 4편까지만 보여 준다", async ({ page }) => {
    await mockApi(page, { recommend: recommendOk({}, { rejects: rejects(6) }) });
    await goToResult(page);

    await box(page).click();
    await expect(page.getByText("〈후보 영화 4〉")).toBeVisible();
    await expect(page.getByText("〈후보 영화 5〉")).toHaveCount(0);
  });

  test("추천받은 영화와 같은 후보는 넣지 않는다", async ({ page }) => {
    const mine = recommendOk();
    const same = { id: mine.movie.id, title: mine.movie.title, poster_path: "/same.jpg", reason: "추천받은 영화와 같은 영화" };
    await mockApi(page, { recommend: recommendOk({}, { rejects: [same, ...rejects(2)] }) });
    await goToResult(page);

    await box(page).click();
    await expect(page.getByText(same.reason)).toHaveCount(0);
    await expect(page.getByText("〈후보 영화 2〉")).toBeVisible();
  });
});

// 폰·좁은 화면에서는 아래에서 올라오는 시트(dialog), 넓은 화면(1024px~)에서는 버튼 자리에서 펼쳐지는 칸(region)이다. 내용은 같다
const opinionBox = (page: import("@playwright/test").Page) => page.getByRole("dialog").or(page.getByRole("region", { name: copy.result.opinion }));

test.describe("서비스 의견 남기기", () => {
  test("만족도를 골라야 보낼 수 있고, 보내면 구글폼으로 전송된 뒤 감사 문구가 나온다", async ({ page }) => {
    await mockApi(page);
    let sent = "";
    await page.route(/docs\.google\.com/, (route) => {
      sent = decodeURIComponent((route.request().postData() ?? "").replace(/\+/g, " "));
      return route.fulfill({ status: 200, body: "ok" });
    });
    await goToResult(page);

    await page.getByRole("button", { name: copy.result.opinion }).click();
    const dialog = opinionBox(page);
    await expect(dialog.getByRole("heading", { name: copy.opinion.title })).toBeVisible();
    await expect(dialog.getByText(copy.opinion.privacy)).toBeVisible(); // 개인정보를 적지 말라는 안내

    const submit = dialog.getByRole("button", { name: copy.opinion.submit });
    await expect(submit).toBeDisabled();
    await dialog.getByRole("radio", { name: copy.opinion.scale[3], exact: true }).click();
    await dialog.getByRole("textbox").fill("추천이 마음에 들었어요");
    await submit.click();

    await expect(dialog.getByRole("status")).toContainText(copy.opinion.done.split("\n")[0]);
    expect(sent).toContain("=4"); // 만족도 4
    expect(sent).toContain("추천이 마음에 들었어요");
  });

  test("보내기에 실패하면 알려 주고 구글폼 링크를 안내한다", async ({ page }) => {
    await mockApi(page);
    await page.route(/docs\.google\.com/, (route) => route.abort());
    await goToResult(page);
    await page.getByRole("button", { name: copy.result.opinion }).click();
    const dialog = opinionBox(page);
    await dialog.getByRole("radio", { name: copy.opinion.scale[0], exact: true }).click();
    await dialog.getByRole("button", { name: copy.opinion.submit }).click();

    await expect(dialog.getByRole("alert")).toContainText(copy.opinion.failed);
    await expect(dialog.getByRole("link", { name: copy.opinion.openForm })).toHaveAttribute("target", "_blank");
  });

  test("Esc로 닫으면 쓰던 내용이 비워진다", async ({ page }) => {
    await mockApi(page);
    await goToResult(page);
    const open = page.getByRole("button", { name: copy.result.opinion });
    await open.click();
    const dialog = opinionBox(page);
    await dialog.getByRole("textbox").fill("닫으면 지워져야 하는 글");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await open.click();
    await expect(dialog.getByRole("textbox")).toHaveValue("");
  });
});
