import type { Page, Route } from "@playwright/test";
import type { EmotionSuccess, Provider, RecommendError, RecommendSuccess, Reject } from "../types/api";
import { copy } from "../content/copy";

export { copy };

// ── 가짜 서버 응답 ─────────────────────────────────────────
// 서버(app/api)를 실제로 부르지 않고, 약속(types/api.ts) 모양의 응답을 테스트가 직접 돌려준다.

export const SENTENCE = "오늘 회사에서 혼나서 너무 지쳤어요";

export function emotionOk(over: Partial<EmotionSuccess> = {}): EmotionSuccess {
  return { ok: true, emotion: "tired", direction_guess: "rest", keywords: ["지쳤"], ...over };
}

export function provider(id: Provider["id"], over: Partial<Provider> = {}): Provider {
  return { id, name: id, logo_path: "/logo.jpg", url: `https://example.com/watch/${id}`, link_type: "search", is_my_ott: false, ...over };
}

/** 고르는 과정 연출에서 빠지는 후보 n편 (서버 응답의 rejects 모양) */
export function rejects(n: number): Reject[] {
  return Array.from({ length: n }, (_, i) => ({ id: 1000 + i, title: `후보 영화 ${i + 1}`, poster_path: `/reject-${i + 1}.jpg`, reason: `오늘 기분과는 조금 달라서 뺐어요 ${i + 1}` }));
}

type MovieOver = Partial<RecommendSuccess["movie"]>;

export function recommendOk(movie: MovieOver = {}, over: Partial<Omit<RecommendSuccess, "movie">> = {}): RecommendSuccess {
  return {
    ok: true,
    recommendation_id: `rec-${Math.random().toString(36).slice(2)}`,
    emotion: "tired",
    direction: "rest",
    message: "오늘 많이 지쳤군요. 생각을 잠깐 내려놓을 영화를 골랐어요.",
    movie: {
      id: 496243,
      title: "기생충",
      original_title: "기생충",
      year: 2019,
      poster_path: "/poster.jpg",
      overview: "전원 백수로 살 길 막막하지만 사이는 좋은 기택 가족의 이야기.",
      runtime: 132,
      rating: 8.5,
      vote_count: 18000,
      genres: ["코미디", "스릴러"],
      still_paths: [],
      reason: "몰입해서 다른 생각을 잊게 해 줄 영화예요.",
      providers: [provider("netflix")],
      adult_only: false,
      ...movie,
    },
    rejects: rejects(4), // 서버는 항상 배열로 보낸다 (0~4편)
    meta: { latency_ms: 120, cold_start: false, on_my_ott: false },
    ...over,
  };
}

// no_more는 추천에만 있는 결과다(보여 줄 영화를 다 보여 줌). 나머지는 두 API 공통 오류
export const apiError = (error: RecommendError) => ({ ok: false as const, error });

// 응답 한 번을 어떻게 돌려줄지
// - 객체: 그 내용을 JSON으로 (오류 응답도 서버는 항상 JSON으로 보낸다)
// - { raw }: JSON이 아닌 응답 (서버가 강제로 끊긴 경우를 흉내)
// - "hang": 끝까지 답하지 않음 (시간 초과)
// - "abort": 연결이 끊김
export type Reply = object | { status?: number; raw: string } | "hang" | "abort";
type Handler = Reply | ((body: Record<string, unknown>, nth: number) => Reply);

async function answer(route: Route, reply: Reply) {
  if (reply === "hang") return; // 답하지 않는다
  if (reply === "abort") return route.abort();
  if ("raw" in reply) return route.fulfill({ status: reply.status ?? 500, contentType: "text/html", body: reply.raw });
  return route.fulfill({ json: reply });
}

/** 서버 응답을 가짜로 바꿔 끼운다. 화면이 서버에 보낸 요청 본문은 돌려받은 calls에 순서대로 쌓인다. */
// firstVisit: 내 OTT를 고른 적 없는 "처음 온 사람"으로 연다. 이때는 첫 화면보다 먼저 질문 하나짜리 화면(FirstAsk)이 나온다.
// 따로 주지 않으면 내 OTT를 "상관없어요"로 이미 고른 사람으로 열어서, 바로 첫 화면(입력창)이 나온다. 대부분의 테스트는 이쪽이다
// 처음 온 사람(저장소를 막아 둔 테스트 포함)에게는 질문 화면 위에 세 장면짜리 온보딩(12/21)이 먼저 덮인다. 다른 테스트는 "건너뛰기"가 보이면 저절로 누르게 한다.
// keepOnboarding: 온보딩 자체를 보는 테스트(onboarding.spec.ts)는 저절로 누르지 않는다
export async function mockApi(page: Page, handlers: { emotion?: Handler; recommend?: Handler } = {}, opts: { firstVisit?: boolean; keepOnboarding?: boolean } = {}) {
  if (!opts.keepOnboarding) {
    // 온보딩 안의 버튼만 본다. 만족도 카드에도 같은 이름의 "건너뛰기"가 있어서, 화면 전체에서 찾으면 그쪽을 누르려다 멈춘다
    await page.addLocatorHandler(page.locator(".onb").getByRole("button", { name: copy.ott.onboard.skip, exact: true }), async (skip) => {
      await skip.click();
      await page.locator(".onb").waitFor({ state: "detached" });
    });
  }
  if (!opts.firstVisit) {
    await page.addInitScript((key) => {
      try {
        // 이미 값이 있으면(테스트 도중 새로고침) 건드리지 않는다
        if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, "[]");
      } catch {
        // 저장소를 막아 둔 테스트에서는 넣지 못한다. 그 테스트는 질문 화면을 직접 지나간다(passFirstAsk)
      }
    }, "feelm:my_ott");
  }
  const calls = { emotion: [] as Record<string, unknown>[], recommend: [] as Record<string, unknown>[] };

  const wire = (name: "emotion" | "recommend", fallback: Reply) =>
    page.route(`**/api/${name}`, async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      calls[name].push(body);
      const handler = handlers[name] ?? fallback;
      await answer(route, typeof handler === "function" ? handler(body, calls[name].length) : handler);
    });

  await wire("emotion", emotionOk());
  await wire("recommend", recommendOk());
  await page.route("**/api/warm", (route) => route.fulfill({ json: { ok: true } }));

  // 바깥 서비스에는 아무것도 보내지 않는다: 영화 이미지(TMDB), 글꼴, 보러 가기 주소, 구글폼, GA
  const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await page.route(/image\.tmdb\.org/, (route) => route.fulfill({ contentType: "image/png", body: PIXEL, headers: { "access-control-allow-origin": "*" } }));
  await page.route(/cdn\.jsdelivr\.net/, (route) => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route(/example\.com|googletagmanager\.com|google-analytics\.com/, (route) => route.abort());

  return calls;
}

// ── 화면 조작 ─────────────────────────────────────────────

/** 첫 화면을 열고, 문장을 적어 보낸다 */
export async function send(page: Page, text = SENTENCE) {
  await page.getByRole("textbox", { name: copy.input.label }).fill(text);
  await page.keyboard.press("Enter");
}

export const input = (page: Page) => page.getByRole("textbox", { name: copy.input.label });
export const skipButton = (page: Page) => page.getByRole("button", { name: copy.direction.skip });
/** 방향 칩을 고르면 나오는 "어떤 결의 영화가…" 질문(12/23)을 "알아서 골라 주세요"로 지나간다. 결 자체는 mood.spec.ts에서 본다 */
export const skipMood = (page: Page) => page.getByRole("button", { name: copy.direction.mood.skip }).click();
export const retryCard = (page: Page) => page.getByRole("button", { name: copy.result.retry });

/** 질문 하나짜리 화면("어디서 보세요?")에서 고른 것을 그대로 두고 첫 화면으로 넘어간다. 하나도 안 골랐으면 "상관없어요", 골랐으면 "다 골랐어요"다 */
export async function passFirstAsk(page: Page) {
  await page.getByRole("button", { name: new RegExp(`^(${copy.ott.any}|${copy.ott.done})$`) }).click();
  await input(page).waitFor();
}

/** 첫 화면 → 문장 보내기 → "그냥 골라 주세요" → 결과 화면까지 간다. firstAsk = 질문 화면을 "상관없어요"로 지나간 뒤에 시작한다 */
export async function goToResult(page: Page, text = SENTENCE, opts: { firstAsk?: boolean } = {}) {
  await page.goto("/");
  if (opts.firstAsk) await passFirstAsk(page);
  await send(page, text);
  await skipButton(page).click();
  await retryCard(page).waitFor();
}

/** 가로로 넘치는 내용이 없는지 (가로 스크롤이 생기면 안 된다) */
export const overflowsSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
