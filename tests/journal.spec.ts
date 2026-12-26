import { expect, test } from "@playwright/test";
import { SENTENCE, copy, goToResult, input, mockApi, retryCard, skipButton } from "./helpers";
import { FIRST_TYPEWRITER } from "@/lib/client/typewriter";

// 기록 (12/21 태오, Platen 참고): 추천 결과가 뜨면 오늘 날짜 종이에 기분 한 줄과 영화가 찍히고,
// 종이 위에서 바로 감상을 남길 수 있다. 모두 이 기기의 저장소에만 남는다
const j = copy.journal;
const pages = (page: import("@playwright/test").Page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("feelm:journal") ?? "[]"),
  );

// 기록 탭에 들어가 책장에서 타자기를 꺼내 든다(들어올 때마다 책장부터 나온다)
const enter = async (
  page: import("@playwright/test").Page,
  id: keyof typeof j.typewriters = "type04_curved",
) => {
  await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
  const jr = page.getByRole("dialog", { name: j.title });
  // 처음 온 사람은 기본 타자기 앞에서, 고른 적이 있는 사람은 책장에서 시작한다
  const shelfTitle = jr.getByText(j.shelfTitle);
  const chosen = jr.locator(".tp-chosen");
  await expect(shelfTitle.or(chosen)).toBeVisible({ timeout: 30_000 }); // 3D 장면을 받아 올 때까지
  if (await chosen.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(shelfTitle).toBeVisible({ timeout: 30_000 });
  }
  await jr
    .getByRole("button", { name: j.typewriters[id], exact: true })
    .click();
  await jr.getByRole("button", { name: j.pick }).click();
  // 3D 장면을 걷어 내고 종이가 나올 때까지 기다린다(테스트 기기는 3D를 소프트웨어로 그려 여러 개가 함께 돌면 느리다)
  await expect(jr.locator(".tp-3d")).toHaveCount(0, { timeout: 30_000 });
};

// 타자기를 이미 고른 사람으로 시작한다
// 기록에 들어오면 타자기 앞에 먼저 도착한다(고른 적이 없으면 기본 타자기, 있으면 쓰던 타자기). 거기서 물러나 책장을 본다
const toShelf = async (
  page: import("@playwright/test").Page,
  id: keyof typeof j.typewriters = FIRST_TYPEWRITER,
) => {
  const jr = page.getByRole("dialog", { name: j.title });
  await expect(jr.locator(".tp-chosen")).toHaveText(j.typewriters[id], {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
};

const withTypewriter = (page: import("@playwright/test").Page) =>
  page.addInitScript(() =>
    localStorage.setItem("feelm:typewriter", "type04_curved"),
  );

const noteBox = (page: import("@playwright/test").Page) =>
  page
    .getByRole("dialog", { name: j.title })
    .getByRole("textbox", { name: j.after });

test.describe("기록이 사라지지 않게 (12/26)", () => {
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.goto("/");
  });

  test("쓰다가 새로고침해도 글이 남아 이어 쓰고, 찍거나 그만 쓰면 쓰던 글은 지워진다", async ({
    page,
  }) => {
    const drafts = () =>
      page.evaluate(() => localStorage.getItem("feelm:journal-drafts"));
    await enter(page);
    await noteBox(page).fill("눈이 와서 오래 걸었다");
    await page.reload();
    await enter(page);
    await expect(noteBox(page)).toHaveValue("눈이 와서 오래 걸었다");
    await page.getByRole("button", { name: j.save }).click();
    await expect.poll(async () => (await pages(page))[0]?.note).toBe(
      "눈이 와서 오래 걸었다",
    );
    expect(await drafts()).toBeNull();
    await page.getByRole("button", { name: j.edit }).first().click();
    await noteBox(page).fill("고치다 만 글");
    expect(await drafts()).toContain("고치다 만 글");
    await page.getByRole("button", { name: j.cancel }).click();
    expect(await drafts()).toBeNull();
    expect((await pages(page))[0].note).toBe("눈이 와서 오래 걸었다");
  });

  test("지난 날 밤에 쓰다 만 글은 그날의 종이에서 이어 쓰고 그날의 기록으로 남는다", async ({
    page,
  }) => {
    await page.evaluate(() =>
      localStorage.setItem(
        "feelm:journal-drafts",
        JSON.stringify({ "2026-01-02": { text: "자정 전에 쓰던 글", at: 1 } }),
      ),
    );
    await enter(page);
    await expect(noteBox(page)).toHaveValue("자정 전에 쓰던 글");
    await page.getByRole("button", { name: j.save }).click();
    await expect.poll(async () => (await pages(page))[0]).toMatchObject({
      day: "2026-01-02",
      note: "자정 전에 쓰던 글",
    });
  });

  test("저장 공간이 꽉 차면 알리고 쓴 글은 그대로 두며, 비우면 다시 찍힌다", async ({
    page,
  }) => {
    await enter(page);
    await noteBox(page).fill("꽉 찬 폰에서 쓴 글");
    await page.evaluate(() => {
      let s = "x".repeat(1_000_000);
      for (let i = 0; s.length > 0; i++)
        try {
          localStorage.setItem(`fill${i}`, s);
        } catch {
          s = s.slice(0, s.length >> 1);
        }
    });
    await page.getByRole("button", { name: j.save }).click();
    await expect(page.getByText(j.saveFailed)).toBeVisible();
    await expect(noteBox(page)).toHaveValue("꽉 찬 폰에서 쓴 글");
    expect(await pages(page)).toHaveLength(0);
    await page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith("fill"))
        .forEach((k) => localStorage.removeItem(k)),
    );
    await page.getByRole("button", { name: j.save }).click();
    await expect.poll(async () => (await pages(page))[0]?.note).toBe(
      "꽉 찬 폰에서 쓴 글",
    );
    await expect(page.getByText(j.saveFailed)).toHaveCount(0);
  });

  test("타자기를 바꿔도 보고 있던 장과 쓰던 글이 그대로다", async ({
    page,
  }) => {
    await page.evaluate(() => {
      const p = (day: string, note: string) => ({
        id: day,
        day,
        mood: "",
        movie: null,
        after: null,
        note,
        at: 1,
      });
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          p("2026-01-01", "새해 첫 기록"),
          p("2026-01-02", "둘째 날 기록"),
          p("2026-01-03", "셋째 날 기록"),
        ]),
      );
    });
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    const on = jr.locator(".jr-on");
    const change = async () => {
      await jr.getByRole("button", { name: j.change, exact: true }).click();
      await jr
        .getByRole("button", {
          name: j.typewriters.type02_streamlined,
          exact: true,
        })
        .click({ timeout: 30_000 });
      await jr.getByRole("button", { name: j.pick }).click();
      await expect(jr.locator(".tp-3d")).toHaveCount(0, { timeout: 30_000 });
    };
    // 보기만 하던 장
    for (const note of ["셋째 날 기록", "둘째 날 기록"]) {
      await on.getByRole("button", { name: j.prev }).click();
      await expect(on.getByText(note)).toBeVisible();
      // 종이가 가운데에 멈춘 뒤에 다음 화살표를 누른다
      await expect
        .poll(() =>
          on.evaluate((e) => {
            const r = e.getBoundingClientRect();
            return Math.abs(r.left + r.width / 2 - innerWidth / 2) < 3;
          }),
        )
        .toBe(true);
    }
    await change();
    await expect(on.getByText("둘째 날 기록")).toBeVisible();
    await expect(noteBox(page)).toHaveCount(0);
    // 고치려고 열어만 둔 장(아직 한 글자도 치지 않았다)
    await on.getByRole("button", { name: j.edit }).click();
    await change();
    await expect(on).toContainText("2026. 1. 2.");
    await expect(on.getByRole("textbox", { name: j.after })).toHaveValue(
      "둘째 날 기록",
    );
    // 고치던 글
    await noteBox(page).fill("둘째 날을 고치는 중");
    await change();
    await expect(on).toContainText("2026. 1. 2.");
    await expect(on.getByRole("textbox", { name: j.after })).toHaveValue(
      "둘째 날을 고치는 중",
    );
  });

  test("기기가 3D 화면을 거둬 가도 같은 3D 장면이 다시 나오고 그대로 쓸 수 있다", async ({
    page,
  }) => {
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    await expect(jr.locator(".tp-chosen")).toBeVisible({ timeout: 30_000 });
    const old = await jr.locator("canvas").first().elementHandle();
    await old!.evaluate((c) => {
      const gl = (c as HTMLCanvasElement).getContext("webgl2");
      gl!.getExtension("WEBGL_lose_context")!.loseContext();
    });
    await expect
      .poll(() => old!.evaluate((c) => c.isConnected))
      .toBe(false);
    await expect(jr.locator(".tp-3d canvas")).toHaveCount(1, {
      timeout: 30_000,
    });
    await toShelf(page, "type04_curved");
    await jr
      .getByRole("button", { name: j.typewriters.type04_curved, exact: true })
      .click();
    await jr.getByRole("button", { name: j.pick }).click();
    await expect(noteBox(page)).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("기록", () => {
  // 3D 장면(모델과 구운 조명 그림)을 받아 그리는 데 테스트 기기에서 몇 초씩 걸린다
  test.describe.configure({ timeout: 120_000 });
  test("책장은 오른쪽으로 이어진다: 화살표나 밀기로 다음 책장으로 넘어가 거기 놓인 타자기를 고른다", async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    await toShelf(page);
    const shelf = jr.getByRole("group", { name: j.shelfLabel });
    await expect(shelf.getByRole("button")).toHaveCount(8); // 타자기 일곱과 포스터 서랍
    // 첫 책장에서는 다음으로 가는 화살표만 있다
    await expect(jr.getByRole("button", { name: j.prevShelf })).toHaveCount(0);
    await jr.getByRole("button", { name: j.nextShelf }).click();
    await expect(shelf.getByRole("button")).toHaveCount(5); // 두 번째 책장의 다섯 종류
    await expect(jr.getByRole("button", { name: j.nextShelf })).toHaveCount(0);
    // 오른쪽으로 밀면 이전 책장으로, 왼쪽으로 밀면 다음 책장으로 간다
    const box = (await jr.locator(".tp-3d").boundingBox())!;
    const slide = async (dx: number) => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width / 2 + dx,
        box.y + box.height * 0.3,
        { steps: 5 },
      );
      await page.mouse.up();
    };
    await slide(140);
    await expect(shelf.getByRole("button")).toHaveCount(8);
    await slide(-140);
    await expect(shelf.getByRole("button")).toHaveCount(5);
    await shelf
      .getByRole("button", { name: j.typewriters.type11_index_dial })
      .click();
    await expect(jr.locator(".tp-chosen")).toHaveText(
      j.typewriters.type11_index_dial,
    );
    // 두 번째 책장의 타자기는 잠겨 있다(12/21): 살펴보기는 되지만 고르는 버튼 대신 잠금 버튼이 나온다
    await expect(jr.getByRole("button", { name: j.pick })).toHaveCount(0);
    const lock = jr.getByRole("button", { name: j.locked });
    await expect(jr.getByText(j.lockedHint)).toBeVisible();
    await lock.click();
    await expect(jr.getByText(j.lockedAsked)).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("feelm:typewriter")),
    ).toBeNull();
  });

  test("잠기기 전에 고른 타자기가 지금 잠겨 있으면 기본 타자기 앞에서 다시 시작한다", async ({
    page,
  }) => {
    await mockApi(page);
    await page.addInitScript(() =>
      localStorage.setItem("feelm:typewriter", "type11_index_dial"),
    );
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    await toShelf(page, FIRST_TYPEWRITER);
  });

  test("처음 들어오면 카메라가 책장을 지나 기본 타자기 앞에 서고, 물러나 다른 타자기를 고르면 오늘 종이에 바로 쓴다", async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    // 버튼 없이 바로 책장이다: 카메라가 다가오는 동안 여는 말이 보인다
    await expect(jr.getByText(j.introTitle)).toBeVisible();
    // 처음 온 사람은 기본 타자기 앞에 선다: 이름과 고르는 버튼이 바로 보인다(아직 고른 것은 아니다)
    await expect(jr.locator(".tp-chosen")).toHaveText(
      j.typewriters[FIRST_TYPEWRITER],
      { timeout: 30_000 },
    );
    await expect(jr.getByRole("button", { name: j.pick })).toBeVisible();
    await expect(jr.locator(".tp-scene-pan")).toHaveCount(0);
    expect(
      await page.evaluate(() => localStorage.getItem("feelm:typewriter")),
    ).toBeNull();
    // 물러나면 책장이다. 다른 타자기도 둘러볼 수 있다
    await page.keyboard.press("Escape");
    await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
    const shelf = jr.getByRole("group", { name: j.shelfLabel });
    await expect(shelf.getByRole("button")).toHaveCount(8); // 기본 타자기와 칸의 여섯 종류, 포스터 서랍
    // 타자기를 누르면 그 앞으로 다가가 살펴본다(바로 넘어가지 않는다). 다가간 타자기는 눌러 볼 수 있다
    await shelf
      .getByRole("button", { name: j.typewriters.type02_streamlined })
      .click();
    await expect(jr.locator(".tp-chosen")).toHaveText(
      j.typewriters.type02_streamlined,
    );
    // 3D 타자기가 정면으로 서고, 위아래와 양옆으로 돌려 볼 수 있다(화살표와 끌기)
    const model = jr.getByRole("button", {
      name: j.tryIt(j.typewriters.type02_streamlined),
    });
    await expect(model).toHaveAttribute("data-ready", "true");
    await expect(model).toHaveAttribute("data-yaw", "0");
    await model.focus();
    await page.keyboard.press("ArrowRight");
    await expect(model).toHaveAttribute("data-yaw", "15");
    const pitch = Number(await model.getAttribute("data-pitch"));
    await page.keyboard.press("ArrowDown");
    await expect(model).toHaveAttribute("data-pitch", String(pitch + 15));
    const mb = (await model.boundingBox())!;
    await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
    await page.mouse.down();
    await page.mouse.move(mb.x + mb.width / 2 - 80, mb.y + mb.height / 2 - 40, {
      steps: 6,
    });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await model.getAttribute("data-yaw")))
      .toBeLessThan(0); // 왼쪽으로 끌면 왼쪽으로 돈다
    expect(Number(await model.getAttribute("data-pitch"))).toBeLessThan(
      pitch + 15,
    ); // 위로 끌면 위로 돈다
    const yaw = await model.getAttribute("data-yaw");
    await model.click(); // 끌지 않고 누르면 눌러 본 것이다(각도는 그대로)
    await expect(model).toHaveAttribute("data-yaw", yaw!);
    expect(
      await page.evaluate(() => localStorage.getItem("feelm:typewriter")),
    ).toBeNull();
    // Esc는 책장으로 물러난다(기록은 닫히지 않는다). 다른 타자기를 다시 볼 수 있다
    await page.keyboard.press("Escape");
    await expect(jr.locator(".tp-chosen")).toHaveCount(0);
    await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 }); // 3D 장면을 받아 올 때까지
    await shelf
      .getByRole("button", { name: j.typewriters.type02_streamlined })
      .click();
    // 고르는 버튼은 하나뿐이다
    await jr.getByRole("button", { name: j.pick }).click();
    // 나가는 모션(0.18초)이 끝난 뒤에 저장된다
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("feelm:typewriter")))
      .toBe("type02_streamlined");

    // 추천을 받지 않은 날에도 오늘 종이가 있고, 바로 칠 수 있다
    const box = jr.getByRole("textbox", { name: j.after });
    await expect(box).toBeFocused();
    // 종이는 고른 타자기의 플래튼이 물고 있다(그림이 실제로 받아져 그려진다)
    const platen = jr.locator(".ts-platen-img");
    await expect(platen).toHaveAttribute("src", /type02_streamlined_platen/);
    await expect
      .poll(() => platen.evaluate((e: HTMLImageElement) => e.naturalWidth))
      .toBeGreaterThan(0);
    // 여러 줄을 써도 지금 치는 줄은 플래튼 바로 위에 온전히 보인다(앞줄이 위로 올라간다)
    // 쓰는 자리가 여덟 줄쯤으로 넓어져서(12/22) 그보다 길게 써야 넘친다. 기록은 1500자까지다
    await box.fill("가나다라마바사 ".repeat(37));
    await expect
      .poll(() =>
        jr.locator(".ts-lines").evaluate((lines) => {
          const mark = lines.querySelector(".ts-mark")!.getBoundingClientRect();
          const area = lines.getBoundingClientRect();
          const text = lines.querySelector(".ts-text")!.getBoundingClientRect();
          return (
            text.height > area.height + 20 && // 정말로 넘쳤고
            mark.bottom <= area.bottom + 1 && // 마지막 줄은 영역 안에 있고
            area.bottom - mark.bottom < 12 // 플래튼 바로 위에 붙어 있다
          );
        }),
      )
      .toBe(true);
    // 1500자에서 멈추고, 다 찼다고 알려 준다. 그래도 치는 줄은 플래튼 위에 있다
    const kept = await box.inputValue();
    await expect(jr.locator(".jr-left")).toHaveCount(0);
    await box.fill("가".repeat(1499));
    await box.press("End");
    await box.pressSequentially("나다");
    expect((await box.inputValue()).length).toBe(1500);
    await expect(jr.locator(".jr-left")).toHaveText(
      `${copy.journal.noteFull} 1500 / 1500`,
    );
    await box.fill(kept);
    // 글 중간을 고치러 커서를 옮기면 캡슐이 그 자리를 따라가고, 그 줄이 플래튼 위로 내려온다
    const capsuleX = () =>
      jr.locator(".ts-capsule").evaluate((e) => e.getBoundingClientRect().x);
    const atPlaten = () =>
      jr.locator(".ts-lines").evaluate((lines) => {
        const mark = lines.querySelector(".ts-mark")!.getBoundingClientRect();
        const area = lines.getBoundingClientRect();
        return Math.abs(area.bottom - mark.bottom) < 12;
      });
    const endX = await capsuleX();
    await page.keyboard.press("Home");
    await expect.poll(capsuleX).toBeLessThan(endX - 20); // 맨 앞으로
    await expect.poll(atPlaten).toBe(true); // 첫 줄이 플래튼 위에 있다
    const homeX = await capsuleX();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(capsuleX).toBeGreaterThan(homeX + 10);
    await page.keyboard.type("참");
    await expect(box).toHaveValue(/^가나참다라/); // 캡슐이 가리킨 자리에 찍힌다
    await page.keyboard.press("End");
    await expect.poll(atPlaten).toBe(true);
    // 보이는 글자를 누르면 그 자리로 간다(한 줄일 때)
    await box.fill("오늘은 그냥 걸었다");
    const line = (await jr.locator(".ts-text").boundingBox())!;
    await page.mouse.click(line.x + 2, line.y + line.height / 2);
    await expect
      .poll(() => box.evaluate((e: HTMLInputElement) => e.selectionStart))
      .toBe(0);
    await page.keyboard.press("End");
    await jr.getByRole("button", { name: j.save }).click();
    await expect(
      jr.locator(".jr-on").getByText("오늘은 그냥 걸었다"),
    ).toBeVisible();
    const saved = await pages(page);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      mood: "",
      movie: null,
      note: "오늘은 그냥 걸었다",
    });

    // 홈에 다녀와 다시 들어와도 책장부터 나온다. 쓰던 타자기를 다시 집으면 기록으로 간다
    await page.getByRole("button", { name: j.tabHome, exact: true }).click();
    await expect(page.locator(".jr")).toHaveCount(0);
    await enter(page, "type02_streamlined");
    await expect(jr.getByText("오늘은 그냥 걸었다")).toBeVisible();
    await jr.getByRole("button", { name: j.change }).click();
    await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 }); // 3D 장면을 받아 올 때까지
    // 바꾸러 올 때는 카메라 무빙 없이 바로 고른다
    await expect(jr.locator(".tp-scene-pan")).toHaveCount(0);
  });

  test("추천을 받으면 기분 한 줄이, 보러 가기를 누르면 영화가 오늘 종이에 찍히고, 감상을 남길 수 있다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await goToResult(page);
    // 추천을 받은 순간에는 기분 한 줄만 적힌다. 영화는 아직 없다
    let saved = await pages(page);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ mood: SENTENCE, movie: null, note: "" });
    // 보러 가기를 눌러 보기로 하면 그 영화가 찍힌다
    await page
      .getByRole("link", {
        name: new RegExp(`${copy.ott.names.netflix}${copy.result.watch.go}`),
      })
      .first()
      .evaluate((a: HTMLAnchorElement) => {
        a.addEventListener("click", (e) => e.preventDefault(), { once: true });
        a.click();
      });
    await expect
      .poll(async () => (await pages(page))[0].movie?.title)
      .toBe("기생충");
    saved = await pages(page);
    expect(saved[0]).toMatchObject({ mood: SENTENCE, note: "" });

    await enter(page);
    const paper = page.locator(".jr-on");
    await expect(paper.getByText(`“${SENTENCE}”`)).toBeVisible();
    await expect(paper.getByText("기생충", { exact: true })).toBeVisible();
    // 오늘 글이 비어 있으면 열자마자 타자 줄이 나온다
    await paper
      .getByRole("textbox", { name: j.after })
      .fill("웃다가 마지막에 멍해졌다");
    await paper.getByRole("button", { name: j.save }).click();
    await expect(paper.getByText("웃다가 마지막에 멍해졌다")).toBeVisible();
    expect((await pages(page))[0].note).toBe("웃다가 마지막에 멍해졌다");
  });

  test("결과에서 기록에 들어갔다가 뒤로 가면 결과가 그대로 있고, 홈을 누르면 처음 화면이 나온다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await goToResult(page);
    const depth = () =>
      page.evaluate(() => Number(window.history.state?.feelm ?? 0));
    const jr = page.locator(".jr");
    const tab = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const before = await depth();

    // 뒤로 가기는 기록에서 한 걸음 물러날 뿐, 덮여 있던 결과를 방향 고르기로 돌리지 않는다
    await tab(j.tabJournal).click();
    await expect(jr).toBeVisible();
    // 타자기 앞이면 책장으로, 책장이면 결과로 나온다
    await expect(async () => {
      if (await jr.count()) await page.goBack();
      await expect(jr).toHaveCount(0, { timeout: 1500 });
    }).toPass({ timeout: 40_000 });
    await expect(retryCard(page)).toBeVisible();
    await expect(skipButton(page)).toHaveCount(0);
    await expect.poll(depth).toBe(before);

    // 홈은 어디서 들어왔든 처음 화면이다. 지나온 단계가 방문 기록에도 남지 않는다
    await tab(j.tabJournal).click();
    await expect(jr).toBeVisible();
    await tab(j.tabHome).click();
    await expect(jr).toHaveCount(0);
    await expect(input(page)).toBeVisible();
    await expect(retryCard(page)).toHaveCount(0);
    await expect(skipButton(page)).toHaveCount(0);
    await expect.poll(depth).toBe(0);
  });

  test("여러 날의 기록은 최근 장부터 보이고, 화살표로 이전 장으로 넘어간다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.addInitScript(() => {
      const movie = { id: 496243, title: "기생충", poster: null };
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          {
            day: "2026-12-01",
            mood: "첫째 날",
            movie,
            after: "good",
            note: "좋았다",
            at: 1,
          },
          {
            day: "2026-12-02",
            mood: "둘째 날",
            movie: { ...movie, id: 2 },
            after: null,
            note: "",
            at: 2,
          },
          {
            day: "2026-12-03",
            mood: "셋째 날",
            movie: { ...movie, id: 3 },
            after: null,
            note: "",
            at: 3,
          },
        ]),
      );
    });
    await page.goto("/");
    await enter(page);
    // 지난 세 장 뒤에 오늘의 빈 장이 있다
    await expect(page.getByText(j.page(4, 4))).toBeVisible();
    await expect(page.getByRole("button", { name: j.next })).toBeDisabled();

    await page.getByRole("button", { name: j.prev }).click();
    await expect(page.getByText(j.page(3, 4))).toBeVisible();
    await expect(page.locator(".jr-on").getByText("“셋째 날”")).toBeVisible();
    // 넘기는 움직임이 끝나면 종이가 화면 안에 있다(넘기는 도중에는 옆에 걸쳐 있으므로 멈출 때까지 기다린다)
    // 움직임 줄이기에서는 옆 종이도 기울이지 않으므로, 기울기는 보통 설정에서 잰다
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const vp = page.viewportSize()!;
    await expect(async () => {
      const box = (await page.locator(".jr-on").boundingBox())!;
      // 폰에서는 종이가 화면 폭을 꽉 채우고(12/22 태오), 넓은 화면에서는 양옆에 여백이 있다
      const edge = vp.width <= 640 ? 0 : 8;
      expect(box.x).toBeGreaterThanOrEqual(edge);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width - edge);
      if (edge === 0) expect(box.width).toBeGreaterThanOrEqual(vp.width - 1);
      // 웹에서는 폰 폭에 묶이지 않고 화면의 30~40%를 쓴다(12/23 태오)
      if (vp.width >= 1280) {
        expect(box.width / vp.width).toBeGreaterThan(0.3);
        expect(box.width / vp.width).toBeLessThan(0.4);
        // 가운데 종이는 반듯하고 옆 종이만 기운다
        const tilt = await page
          .locator(".jr-paper")
          .evaluateAll((l) => {
            // 느린 컴퓨터에서는 펴지는 모션이 몇 초씩 걸린다. 끝까지 보낸 뒤의 모양을 잰다
            for (const e of l)
              for (const a of e.getAnimations())
                if (a instanceof CSSTransition) a.finish();
            return l.map((e) => [
              e.classList.contains("jr-on"),
              Math.abs(new DOMMatrix(getComputedStyle(e).transform).b) > 0.001,
            ]);
          });
        for (const [on, leans] of tilt) expect(leans).toBe(!on);
      }
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    }).toPass({ timeout: 5000 });
  });

  test("서랍의 포스터를 누르면 펼쳐지고, 한 장을 누르면 뒤집혀 뒷면에 그 영화의 기록이 보인다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.addInitScript(() =>
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          {
            day: "2026-12-20",
            mood: "아무 생각 없이 쉬고 싶었다",
            movie: { id: 496243, title: "기생충", poster: "/poster.jpg" },
            after: null,
            note: "계단 장면이 오래 남았다",
            at: 1,
          },
        ]),
      ),
    );
    // 서랍에는 봤다고 알려 준 영화만 들어간다
    await page.addInitScript(() =>
      localStorage.setItem(
        "feelm:drawer",
        JSON.stringify([
          { id: 496243, title: "기생충", poster: "/poster.jpg", at: 5 },
        ]),
      ),
    );
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    await toShelf(page, "type04_curved");
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    // 본 영화가 맨 앞, 다섯 편이 안 되면 남는 자리는 기본으로 꽂아 둔 영화가 채운다
    const cards = jr.locator(".tp-card");
    await expect(cards).toHaveCount(5);
    await expect(cards.first()).toHaveAccessibleName("기생충");
    await expect(jr.getByText(j.shelfTitle)).toHaveCount(0);
    // 한 장을 누르면 뒤집힌다: 뒷면의 기록을 글자로도 읽을 수 있다
    await cards.first().click();
    await expect(cards.first()).toHaveAttribute("aria-pressed", "true");
    await expect(jr.locator(".tp-card-text:not(.tp-card-gone)")).toContainText(
      "계단 장면이 오래 남았다",
    );
    // 기록이 없는 영화의 뒷면은 비어 있다고 알려 준다
    await cards.first().click();
    await expect(cards.first()).toHaveAttribute("aria-pressed", "false");
    // 겹쳐 선 뒤쪽 포스터는 보이는 오른쪽 가장자리를 누른다
    const last = (await cards.nth(4).boundingBox())!;
    await cards
      .nth(4)
      .click({ position: { x: last.width - 6, y: last.height / 2 } });
    await expect(jr.locator(".tp-card-text:not(.tp-card-gone)")).toContainText(
      j.posterEmpty,
    );
    // Esc: 뒤집은 한 장을 내려놓고, 한 번 더 누르면 서랍으로 들어간다(기록은 닫히지 않는다)
    await page.keyboard.press("Escape");
    await expect(cards.nth(4)).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await expect(cards).toHaveCount(0);
    await expect(jr.getByText(j.shelfTitle)).toBeVisible();
    await expect(page.locator(".jr")).toBeVisible();
  });

  test("영화가 찍힌 장에 기록을 남기면 그 영화가 서랍에 꽂힌다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.addInitScript(() => {
      if (localStorage.getItem("feelm:journal")) return;
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          {
            day: "2026-12-20",
            mood: "쉬고 싶었다",
            movie: { id: 496243, title: "기생충", poster: "/poster.jpg" },
            after: null,
            note: "",
            at: 1,
          },
        ]),
      );
    });
    await page.goto("/");
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    const drawer = () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("feelm:drawer") ?? "[]").map(
          (m: { id: number }) => m.id,
        ),
      );
    expect(await drawer()).not.toContain(496243);
    // 영화가 찍힌 장에서 쓰기를 시작한다(이미 타자 줄이 나와 있으면 그대로 친다)
    const paper = jr.locator(".jr-paper", { hasText: "기생충" });
    const box = paper.getByRole("textbox", { name: j.after });
    if (!(await box.count()))
      await paper.getByRole("button", { name: j.write }).click();
    await paper
      .getByRole("textbox", { name: j.after })
      .fill("보고 나서 한참 앉아 있었다");
    await paper.getByRole("button", { name: j.save }).click();
    await expect.poll(drawer).toContain(496243);
    // 쓴 글은 서랍 목록에 들어가지 않는다(영화 번호와 제목, 포스터만)
    expect(
      await page.evaluate(() => localStorage.getItem("feelm:drawer")),
    ).not.toContain("한참");
  });

  test("종이에서 봤어요를 누른 영화만 서랍에 꽂히고, 여섯 장부터는 두 줄로 펼쳐진다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.addInitScript(() => {
      if (localStorage.getItem("feelm:journal")) return;
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          {
            day: "2026-12-20",
            mood: "쉬고 싶었다",
            movie: { id: 496243, title: "기생충", poster: "/poster.jpg" },
            after: null,
            note: "",
            at: 1,
          },
        ]),
      );
      localStorage.setItem(
        "feelm:drawer",
        JSON.stringify(
          [1, 2, 3, 4, 5].map((n) => ({
            id: n,
            title: `본 영화 ${n}`,
            poster: `/p${n}.jpg`,
            at: n,
          })),
        ),
      );
    });
    await page.goto("/");
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    // 추천만 받은 영화는 아직 서랍에 없다. 종이에서 봤어요를 누르면 들어간다
    const drawer = () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("feelm:drawer") ?? "[]").map(
          (m: { id: number }) => m.id,
        ),
      );
    expect(await drawer()).not.toContain(496243);
    const seen = jr.getByRole("button", { name: j.seen, exact: true });
    await seen.click();
    await expect(
      jr.getByRole("button", { name: j.seenOn, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    expect((await drawer())[0]).toBe(496243);
    // 책장으로 돌아가 서랍을 펼치면 여섯 장이 두 줄로 선다(윗줄에 최근 것)
    await jr.getByRole("button", { name: j.change }).click();
    await expect(jr.getByText(j.shelfTitle)).toBeVisible({ timeout: 30_000 });
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    const cards = jr.locator(".tp-card");
    await expect(cards).toHaveCount(6);
    await expect(cards.first()).toHaveAccessibleName("기생충");
    const top = (await cards.first().boundingBox())!;
    const bottom = (await cards.nth(5).boundingBox())!;
    expect(bottom.y).toBeGreaterThan(top.y + top.height * 0.8);
    // 모두 화면 안에 있다
    const vp = page.viewportSize()!;
    for (const c of await cards.all()) {
      const b = (await c.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(-1);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
    }
  });

  test("기록 칸에서 Enter는 줄을 바꾸고, Ctrl+Enter가 남기기다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.goto("/");
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    const box = jr.getByRole("textbox", { name: j.after });
    await box.pressSequentially("첫 줄");
    await box.press("Enter");
    await box.pressSequentially("둘째 줄");
    await expect(box).toHaveValue("첫 줄\n둘째 줄"); // 아직 남기지 않았다
    await box.press("Control+Enter");
    await expect(box).toHaveCount(0);
    await expect(jr.locator(".jr-note")).toHaveText("첫 줄\n둘째 줄", {
      useInnerText: true,
    });
  });

  test("웹: 마우스가 종이 밖에 있어도 휠로 긴 기록이 위아래로 넘어간다", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "pc", "마우스 휠은 데스크톱에서만 본다");
    await mockApi(page);
    await withTypewriter(page);
    await page.addInitScript(() => {
      if (localStorage.getItem("feelm:journal")) return;
      const d = new Date();
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          {
            day,
            mood: "지쳤다",
            movie: { id: 1, title: "영화", poster: "/poster.jpg" },
            after: null,
            note: "긴 글 ".repeat(90),
            at: 1,
          },
        ]),
      );
    });
    await page.setViewportSize({ width: 1280, height: 640 }); // 종이가 화면보다 길어지는 높이
    await page.goto("/");
    await enter(page);
    const paper = page.locator(".jr-paper").first();
    const top = () => paper.evaluate((e) => e.scrollTop);
    expect(
      await paper.evaluate((e) => e.scrollHeight - e.clientHeight),
    ).toBeGreaterThan(60);
    const box = (await paper.boundingBox())!;
    expect(await top()).toBe(0);
    await page.mouse.move(box.x + box.width + 120, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(top).toBeGreaterThan(50);
  });

  test("관람평은 기록과 따로 적는다: 빈 칸에서 시작하고, 올리기를 누를 때만 그 한 줄만 보낸다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    const NOTE =
      "계단 장면이 오래 남았다. 요즘 회사 일로 힘들었는데 위로가 됐다";
    await page.addInitScript((note) => {
      if (localStorage.getItem("feelm:journal")) return;
      localStorage.setItem(
        "feelm:journal",
        JSON.stringify([
          {
            day: "2026-12-20",
            mood: "아무한테도 말 못 한 기분",
            movie: { id: 496243, title: "기생충", poster: "/poster.jpg" },
            after: null,
            note,
            at: 1,
          },
        ]),
      );
    }, NOTE);
    const sent: unknown[] = [];
    await page.route("**/api/comments", async (route) => {
      sent.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, status: "shown" } });
    });
    await page.goto("/");
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    // 어제 장(영화와 글이 있는 장)으로 넘어간다
    await jr.getByRole("button", { name: j.prev }).click();
    const paper = jr.locator(".jr-slot").first();
    await paper.getByRole("button", { name: j.share }).click();
    expect(sent).toHaveLength(0); // 열기만 해서는 아무것도 보내지 않는다
    await expect(paper.getByText(j.shareNotice)).toBeVisible();
    // 기록에서 가져오지 않는다. 빈 칸에서 새로 적는다
    const field = paper.getByRole("textbox", { name: j.shareLabel });
    await expect(field).toHaveValue("");
    const send = paper.getByRole("button", { name: j.shareSend });
    await expect(send).toBeDisabled(); // 어땠는지 골라야 보낼 수 있다
    await paper
      .getByRole("button", { name: copy.review.choices[2].label })
      .click();
    await field.fill("계단 장면이 오래 남아요");
    await send.click();
    await expect(paper.getByText(copy.review.commentShown)).toBeVisible();
    expect(sent).toEqual([
      { movie_id: 496243, mood: "good", body: "계단 장면이 오래 남아요" },
    ]);
    expect(JSON.stringify(sent)).not.toContain("회사");
    expect(JSON.stringify(sent)).not.toContain("아무한테도");
    // 같은 영화에는 다시 묻지 않고, 관람평을 올린 영화는 서랍에 들어간다
    await expect(paper.getByRole("button", { name: j.share })).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        JSON.parse(localStorage.getItem("feelm:drawer") ?? "[]").map(
          (m: { id: number }) => m.id,
        ),
      ),
    ).toContain(496243);
  });

  test("펼친 포스터를 꾹 눌러 위로 밀면 서랍에서 빠진다. 살짝 밀면 제자리, 기록은 그대로", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    await page.addInitScript(() => {
      if (localStorage.getItem("feelm:drawer")) return;
      localStorage.setItem(
        "feelm:drawer",
        JSON.stringify(
          [1, 2, 3].map((n) => ({
            id: n,
            title: `본 영화 ${n}`,
            poster: `/p${n}.jpg`,
            at: 10 - n,
          })),
        ),
      );
    });
    await page.goto("/");
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    const jr = page.getByRole("dialog", { name: j.title });
    await toShelf(page, "type04_curved");
    await jr.getByRole("button", { name: j.posters, exact: true }).click();
    const cards = jr.locator(".tp-card");
    await expect(cards).toHaveCount(5); // 본 영화 셋 + 기본 둘
    await expect(jr.getByText(j.posterRemoveHint)).toBeVisible();
    // 안내는 처음 펼친 한 번만: 닫았다 다시 펼치면 없다
    expect(
      await page.evaluate(() => localStorage.getItem("feelm:poster_hint")),
    ).toBe("1");
    const ids = () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("feelm:drawer") ?? "[]").map(
          (m: { id: number }) => m.id,
        ),
      );
    const swipe = async (name: string, up: number) => {
      const b = (await jr
        .getByRole("button", { name, exact: true })
        .boundingBox())!;
      const x = b.x + b.width - 6; // 겹친 카드에서도 보이는 오른쪽 가장자리
      const y = b.y + b.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(450); // 꾹
      await page.mouse.move(x, y - b.height * up, { steps: 6 });
      await page.mouse.up();
    };
    // 조금만 밀고 놓으면 그대로다(뒤집히지도 않는다)
    await swipe("본 영화 2", 0.15);
    await expect(cards).toHaveCount(5);
    await expect(
      jr.getByRole("button", { name: "본 영화 2", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    // 충분히 밀면 빠진다
    await swipe("본 영화 2", 0.6);
    await expect(cards).toHaveCount(4);
    await expect(jr.getByText(j.posterRemoved("본 영화 2"))).toBeAttached();
    expect(await ids()).toEqual([1, 3]);
    // 키보드로는 Delete. 기본으로 꽂아 둔 영화는 뺀 것으로 적어 둔다
    await cards.last().focus();
    await page.keyboard.press("Delete");
    await expect(cards).toHaveCount(3);
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("feelm:drawer_hidden")!).length,
      ),
    ).toBe(1);
  });

  test("기록을 파일로 내보내고, 다른 기기에서 가져오면 장이 합쳐진다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page);
    const seed = (day: string, note: string, at: number) => ({
      day,
      mood: "",
      movie: null,
      after: null,
      note,
      at,
    });
    await page.addInitScript(
      (pages) => {
        if (!localStorage.getItem("feelm:journal"))
          localStorage.setItem("feelm:journal", JSON.stringify(pages));
      },
      [seed("2026-12-19", "첫 장", 1)],
    );
    await page.goto("/");
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    // 내보내기: 기록이 그대로 담긴 파일이 이 기기에 저장된다
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      jr.getByRole("button", { name: j.exportFile }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^feelm-journal-.*\.json$/);
    const stream = await download.createReadStream();
    let text = "";
    for await (const chunk of stream) text += chunk;
    const file = JSON.parse(text);
    expect(file).toMatchObject({ app: "feelm", kind: "journal" });
    expect(file.pages).toHaveLength(1);
    await expect(jr.getByText(j.exported)).toBeVisible();
    // 가져오기: 없는 날짜는 더해지고, 같은 날짜는 더 나중에 쓴 장이 남는다
    file.pages = [
      seed("2026-12-18", "다른 기기에서 쓴 장", 5),
      seed("2026-12-19", "나중에 고친 첫 장", 9),
    ];
    const upload = jr.locator('input[type="file"]');
    await upload.setInputFiles({
      name: "feelm-journal.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(file)),
    });
    await expect(jr.getByText(j.imported(1))).toBeVisible();
    const after = await pages(page);
    expect(after.map((p: { day: string }) => p.day)).toEqual([
      "2026-12-18",
      "2026-12-19",
    ]);
    expect(after[1].note).toBe("나중에 고친 첫 장");
    // 기록 파일이 아닌 것은 받지 않고, 있던 기록도 그대로다
    await upload.setInputFiles({
      name: "other.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"hello":1}'),
    });
    await expect(jr.getByText(j.importFailed)).toBeVisible();
    expect(await pages(page)).toHaveLength(2);
  });

  test("Esc로 닫히고, 옆으로 넘치지 않는다", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    // 책장에서 Esc를 누르면 기록이 닫힌다(쓰는 중에는 닫히지 않는다)
    await page.getByRole("button", { name: j.tabJournal, exact: true }).click();
    await toShelf(page); // 기본 타자기 앞에서의 Esc는 책장으로 물러날 뿐이다
    await expect(page.locator(".jr")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".jr")).toHaveCount(0);
  });

  test("타자 소리: 칠 때 고른 타자기의 소리 세트를 받아 오고, 끄면 기억한다", async ({
    page,
  }) => {
    await mockApi(page);
    await withTypewriter(page); // type04_curved: 소리 세트도 같은 이름
    const got: string[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/sounds/typewriters/") && r.ok())
        got.push(new URL(r.url()).pathname);
    });
    await page.goto("/");
    await enter(page);
    const jr = page.getByRole("dialog", { name: j.title });
    const sound = jr.getByRole("button", { name: j.soundOff });
    await expect(sound).toHaveAttribute("aria-pressed", "true");

    await jr.getByRole("textbox", { name: j.after }).pressSequentially("ab c");
    // 한 세트 아홉 개(글자 여섯, 스페이스, 줄바꿈, 종)를 모두 받는다
    await expect.poll(() => new Set(got).size, { timeout: 5000 }).toBe(9);
    expect(
      got.every((p) => p.startsWith("/sounds/typewriters/type04_curved/")),
    ).toBe(true);

    await sound.click();
    await expect(jr.getByRole("button", { name: j.soundOn })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      await page.evaluate(() => localStorage.getItem("feelm:typesound")),
    ).toBe("off");
    // 적은 글은 소리와 상관없이 그대로다
    await expect(jr.getByRole("textbox", { name: j.after })).toHaveValue(
      "ab c",
    );
  });
});
