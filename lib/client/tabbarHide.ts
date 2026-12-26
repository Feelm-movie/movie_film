// 읽는 화면에서 탭 바를 숨겼다 꺼내기 (12/26 태오). 폰과 아이패드에서만 보이는 차이가 난다(PC의 탭 바는 숨지 않는다. 모양은 tabbar.css).
// 읽어 내려가면 숨고, 조금 되돌리거나 맨 위나 맨 끝에 닿으면 나타난다.
// 대상은 data-tabhide가 붙은 스크롤 상자뿐이다: 추천 결과, 기록 종이, 보관함. 홈과 책장에는 붙이지 않는다(스크롤이 거의 없어서 숨기면 꺼낼 방법이 없다)
const HIDE_AFTER = 24; // 이만큼 이어서 내려가면 숨긴다(px)
const SHOW_AFTER = 12; // 이만큼 이어서 올라가면 꺼낸다
const TOP = 24; // 맨 위 근처에서는 늘 보인다. 아이폰의 튕김(음수 스크롤)도 여기에 든다
const END = 8; // 끝에서 이만큼 안이면 끝에 닿은 것으로 본다

const setHidden = (hidden: boolean) => {
  const root = document.documentElement;
  if (hidden) root.dataset.tabbar = "hidden";
  else delete root.dataset.tabbar;
};
export const showTabBar = () => setHidden(false);
export const hideTabBar = () => setHidden(true);

/** 스크롤 한 번을 보고 숨길지 정한다. 이어서 간 거리(run)는 방향이 바뀌면 0부터 다시 센다 */
export function nextTabBar(
  prev: { top: number; run: number },
  box: { top: number; height: number; full: number },
): { run: number; hidden: boolean | null } {
  if (box.top <= TOP || box.top + box.height >= box.full - END)
    return { run: 0, hidden: false };
  const d = box.top - prev.top;
  const run = d * prev.run < 0 ? d : prev.run + d;
  if (run >= HIDE_AFTER) return { run, hidden: true };
  if (run <= -SHOW_AFTER) return { run, hidden: false };
  return { run, hidden: null };
}

/** 화면 전체에서 스크롤을 듣는다. 돌려주는 함수를 부르면 멈추고 탭 바를 꺼내 둔다 */
export function watchTabBar() {
  const seen = new WeakMap<Element, { top: number; run: number }>();
  const onScroll = (e: Event) => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || el.dataset.tabhide === undefined)
      return;
    const top = el.scrollTop;
    const { run, hidden } = nextTabBar(seen.get(el) ?? { top: 0, run: 0 }, {
      top,
      height: el.clientHeight,
      full: el.scrollHeight,
    });
    seen.set(el, { top, run });
    if (hidden !== null) setHidden(hidden);
  };
  document.addEventListener("scroll", onScroll, {
    capture: true,
    passive: true,
  });
  return () => {
    document.removeEventListener("scroll", onScroll, { capture: true });
    showTabBar();
  };
}
