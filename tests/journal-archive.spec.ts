import { statSync } from "node:fs";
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
    await expect(jr.getByRole("button", { name: j.posterWrite })).toHaveCount(
      0,
    );
    await expect(jr.getByRole("button", { name: j.archiveOpen })).toHaveCount(
      0,
    );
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

  const MANY = [
    ...SHEETS.slice(0, 2),
    sheet("2026-12-10", { ...parasite, id: 2, title: "소울" }, "불꽃", 4),
    sheet("2026-12-08", { ...parasite, id: 3, title: "벌새" }, "편지", 5),
    sheet("2026-12-05", { ...parasite, id: 4, title: "코코" }, "노래", 6),
  ];
  const openPaper = async (page: Page, sheets: object[] = MANY) => {
    await mockApi(page);
    await page.addInitScript((journal) => {
      if (localStorage.getItem("feelm:journal")) return;
      localStorage.setItem("feelm:typewriter", "type04_curved");
      localStorage.setItem("feelm:journal", journal);
    }, JSON.stringify(sheets));
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    await jr.getByRole("button", { name: j.pick }).click({ timeout: 30_000 });
    return jr;
  };

  test("쓰던 종이에서 보관함에 다녀와도 적던 글이 그대로 있다", async ({
    page,
  }) => {
    const jr = await openPaper(page);
    const field = jr.getByRole("textbox", { name: j.after });
    await field.fill("반쯤 쓴 글");
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    await expect(jr.locator(".ja-head")).toHaveCount(5);
    await jr.getByRole("button", { name: j.toPaper }).click();
    await expect(field).toHaveValue("반쯤 쓴 글");

    // 보관함에서 다른 장을 고치러 가도 적던 글은 남는다
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    await jr.locator(".ja-head").first().click();
    await jr.getByRole("button", { name: j.edit }).click();
    await expect(field).toHaveValue("계단 장면이 오래 남았다");
    await jr.getByRole("button", { name: j.cancel }).click();
    await jr
      .locator(".jr-slot")
      .last()
      .evaluate((e) => e.scrollIntoView({ inline: "center" }));
    await jr
      .locator(".jr-slot")
      .last()
      .getByRole("button", { name: j.resume, exact: true })
      .click();
    await expect(field).toHaveValue("반쯤 쓴 글");
  });

  test("그리드에서 누른 포스터의 줄 아래로 한 장만 펼쳐지고, 고른 보기를 기억한다", async ({
    page,
  }) => {
    const jr = await openPaper(page);
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    const heads = jr.locator(".ja-head");
    const body = jr.locator(".ja-entry[data-open] .ja-body");
    // 움직임이 모두 끝나고 스크롤도 멈출 때까지
    const settle = () =>
      jr.locator(".ja").evaluate(async (ja) => {
        const next = () => new Promise((r) => setTimeout(r, 400));
        await next();
        while (
          ja
            .getAnimations({ subtree: true })
            .some((x) => x.playState === "running")
        )
          await next();
      });
    const box = async (l: ReturnType<typeof heads.nth>) =>
      (await l.boundingBox())!;
    await settle();

    await heads.nth(0).click();
    await settle();
    // 같은 줄의 포스터는 위에, 펼친 글은 그 줄 바로 아래에, 화살표는 누른 포스터의 가운데에 있다
    for (const i of [0, 1, 2]) {
      const h = await box(heads.nth(i));
      expect((await box(body)).y).toBeGreaterThanOrEqual(h.y + h.height - 1);
    }
    const arrowOff = async (i: number) => {
      const a = await box(jr.locator(".ja-entry[data-open] .ja-arrow"));
      const h = await box(heads.nth(i));
      return Math.abs(a.x + a.width / 2 - h.x - h.width / 2);
    };
    expect(await arrowOff(0)).toBeLessThan(1.5);

    // 같은 줄의 다른 포스터: 한 장만 열려 있고, 누른 포스터는 움직이지 않는다
    const y = (await box(heads.nth(1))).y;
    await heads.nth(1).click();
    await settle();
    await expect(body).toHaveCount(1);
    await expect(body).toContainText("불꽃");
    expect(Math.abs((await box(heads.nth(1))).y - y)).toBeLessThan(2);
    expect(await arrowOff(1)).toBeLessThan(1.5);

    // 목록으로 바꾸면 한 줄에 하나씩, 옆으로 넘치지 않는다. 다시 들어와도 목록이다
    await jr.getByRole("button", { name: j.archiveList }).click();
    await settle();
    expect((await box(heads.nth(1))).y).toBeGreaterThan(
      (await box(heads.nth(0))).y + 40,
    );
    expect(
      await jr.locator(".ja").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBe(0);
    await jr.getByRole("button", { name: j.toPaper }).click();
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    await expect(jr.locator(".ja")).toHaveAttribute("data-view", "list");
  });

  test("보관함을 열면 종이 소리가 나고, 소리를 끄면 나지 않는다", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { played: number[]; ready: number[] };
      w.played = [];
      w.ready = [];
      const decode = BaseAudioContext.prototype.decodeAudioData;
      BaseAudioContext.prototype.decodeAudioData = async function (data) {
        const size = data.byteLength;
        const buffer = await decode.call(this, data);
        w.ready.push(size);
        return buffer;
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) {
        w.played.push(this.buffer?.duration ?? 0);
        return start.apply(this, a);
      };
    });
    const played = () =>
      page.evaluate(
        () => (window as unknown as { played: number[] }).played.length,
      );
    const jr = await openPaper(page);
    // 종이 소리가 모두 준비될 때까지 기다린다(준비 전에 누르면 뒤늦은 소리를 일부러 내지 않는다)
    const sizes = ["riffle", "page_1", "page_2", "switch"].map(
      (n) => statSync(`public/sounds/paper/${n}.wav`).size,
    );
    await expect
      .poll(
        () =>
          page.evaluate(
            (all) =>
              all.every((s) =>
                (window as unknown as { ready: number[] }).ready.includes(s),
              ),
            sizes,
          ),
        { timeout: 20_000 },
      )
      .toBe(true);
    const before = await played();
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    await expect.poll(played).toBe(before + 1);
    await jr.locator(".ja-head").first().click();
    await expect.poll(played).toBe(before + 2);
    await jr.getByRole("button", { name: j.toPaper }).click();
    await expect.poll(played).toBe(before + 3);

    await jr.getByRole("button", { name: j.soundOff }).click();
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    await jr.locator(".ja-head").first().click();
    await expect(jr.locator(".ja-entry[data-open]")).toHaveCount(1);
    expect(await played()).toBe(before + 3);
  });

  const stored = (page: Page) =>
    page.evaluate(() => {
      const read = (k: string) => JSON.parse(localStorage.getItem(k) ?? "[]");
      return {
        pages: read("feelm:journal").map((p: { id: string }) => p.id),
        drawer: read("feelm:drawer").map((m: { id: number }) => m.id),
      };
    });

  test("보관함에서 기록을 지우면 먼저 묻고, 그 영화의 다른 기록이 없을 때만 포스터도 빠진다", async ({
    page,
  }) => {
    const jr = await openDrawer(page, [
      sheet("2026-12-10", parasite, "처음 본 날", 1),
      sheet("2026-12-19", parasite, "다시 본 날", 2),
    ]);
    await jr.getByRole("button", { name: j.archiveOpen }).click();
    const entries = jr.locator(".ja-entry");
    const open = jr.locator(".ja-entry[data-open]");
    await entries.first().locator(".ja-head").click();
    const ask = open.getByRole("group");
    const eraser = open.getByRole("button", { name: j.erase, expanded: false });

    // 그대로 두기와 뒤로 가기는 묻는 칸만 접는다
    await eraser.click();
    await expect(ask).toContainText(j.eraseAsk);
    await expect(ask).not.toContainText(j.eraseWithPoster);
    await expect(ask.getByRole("button", { name: j.eraseKeep })).toBeFocused();
    await ask.getByRole("button", { name: j.eraseKeep }).click();
    await expect(ask).toBeHidden();
    await eraser.click();
    await expect(ask).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ask).toBeHidden();
    await expect(entries).toHaveCount(2);

    // 다른 기록이 남아 있으면 포스터는 그대로다
    await eraser.click();
    await ask.getByRole("button", { name: j.erase }).click();
    await expect(entries).toHaveCount(1);
    expect(await stored(page)).toEqual({
      pages: ["2026-12-10"],
      drawer: [parasite.id],
    });

    // 마지막 기록이면 포스터도 함께 빠지고, 빈 보관함에 머물지 않는다
    await entries.first().locator(".ja-head").click();
    await eraser.click();
    await expect(ask).toContainText(j.eraseWithPoster);
    await ask.getByRole("button", { name: j.erase }).click();
    await expect(jr.locator(".ja")).toHaveCount(0);
    expect(await stored(page)).toEqual({ pages: [], drawer: [] });
  });

  test("쓰는 종이에서 지우면 그 장이 사라지고 옆 장이 자리를 잡는다", async ({
    page,
  }) => {
    const jr = await openPaper(page, MANY);
    const slots = jr.locator(".jr-slot");
    await expect(slots).toHaveCount(6); // 다섯 장과 오늘의 빈 종이
    const offCenter = () =>
      jr.locator(".jr-rail").evaluate((r) => {
        const on = r.querySelector(".jr-on")!.getBoundingClientRect();
        return Math.round(Math.abs(on.left + on.width / 2 - innerWidth / 2));
      });
    // 아직 아무것도 남지 않은 오늘 종이에는 지우기가 없다
    await jr.getByRole("button", { name: j.cancel }).click();
    await expect(
      slots.last().getByRole("button", { name: j.erase }),
    ).toHaveCount(0);
    await jr.getByRole("button", { name: j.prev, exact: true }).click();
    const paper = jr.locator(".jr-paper.jr-on");
    await expect(paper.locator(".jr-note")).toHaveText(
      "계단 장면이 오래 남았다",
    );
    await paper.getByRole("button", { name: j.erase, expanded: false }).click();
    await expect.poll(offCenter).toBeLessThan(3); // 넘어오는 도중에 눌러도 이전 종이로 돌아가지 않는다
    await paper
      .getByRole("group")
      .getByRole("button", { name: j.erase })
      .click();
    await expect(slots).toHaveCount(5);
    expect((await stored(page)).pages).not.toContain("2026-12-19");
    // 가운데에 다음 장이 와 있다
    await expect.poll(offCenter).toBeLessThan(3);
  });

  test("기록이 있는 포스터를 밀면 묻고, 지우면 기록도 함께 없어진다", async ({
    page,
  }) => {
    const jr = await openDrawer(page);
    const card = jr.getByRole("button", { name: parasite.title, exact: true });
    const ask = jr.locator(".tp-erase").getByRole("group");
    const n = await jr.locator(".tp-card").count();
    const swipe = async () => {
      const b = (await card.boundingBox())!;
      const [x, y] = [b.x + b.width - 6, b.y + b.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(450);
      await page.mouse.move(x, y - b.height * 0.6, { steps: 6 });
      await page.mouse.up();
    };
    await swipe();
    await expect(ask).toContainText(j.erasePoster(1));
    await ask.getByRole("button", { name: j.eraseKeep }).click();
    await expect(ask).toBeHidden();
    await expect(jr.locator(".tp-card")).toHaveCount(n);
    expect((await stored(page)).pages).toContain("2026-12-19");

    // 뒤로 가기는 그대로 두기와 같다. 키보드로는 Delete
    await card.focus();
    await page.keyboard.press("Delete");
    await expect(ask).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ask).toBeHidden();
    await expect(jr.locator(".tp-card")).toHaveCount(n);

    await swipe();
    await ask.getByRole("button", { name: j.erase }).click();
    await expect(jr.locator(".tp-card")).toHaveCount(n - 1);
    const left = await stored(page);
    expect(left.pages).not.toContain("2026-12-19");
    expect(left.pages).toContain("2026-11-28"); // 다른 날의 글은 그대로다
    expect(left.drawer).toEqual([]);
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
