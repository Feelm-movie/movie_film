// 보관함 보는 방식(12/24 태오): 포스터 그리드와 목록. 마지막에 고른 것을 이 기기에 기억한다.
// 그리드와 목록은 같은 요소를 자리만 바꿔 놓은 것이라, 바뀔 때 포스터가 새 자리로 옮겨 갈 수 있다.
export type ArchiveView = "grid" | "list";
export const ARCHIVE_VIEW_KEY = "feelm:archive_view";

export function loadArchiveView(): ArchiveView {
  try {
    return window.localStorage.getItem(ARCHIVE_VIEW_KEY) === "list"
      ? "list"
      : "grid";
  } catch {
    return "grid";
  }
}

export function saveArchiveView(view: ArchiveView) {
  try {
    window.localStorage.setItem(ARCHIVE_VIEW_KEY, view);
  } catch {
    // 저장소를 쓸 수 없으면 이번에만 바꾼다
  }
}

const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
export const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** update가 자리를 바꾸는 동안, 화면에 보이던 포스터를 옛 자리에서 새 자리로 옮긴다. 맨 위에 보이던 장은 그 높이를 지킨다 */
export function movePosters(box: HTMLElement | null, update: () => void) {
  if (!box) return update();
  const heads = [...box.querySelectorAll<HTMLElement>(".ja-head")];
  const view = box.getBoundingClientRect();
  const seen = (r: DOMRect) => r.bottom > view.top && r.top < view.bottom;
  const from = heads.map((h) => h.children[0].getBoundingClientRect());
  const first =
    box.scrollTop > 0
      ? from.findIndex((r) => r.width > 0 && r.top >= view.top)
      : -1;
  update();
  if (first >= 0)
    box.scrollTop +=
      heads[first].children[0].getBoundingClientRect().top - from[first].top;

  const still = calm();
  const moves: Animation[] = [];
  heads.forEach((h, i) => {
    const [thumb, ...words] = [...h.children] as HTMLElement[];
    const to = thumb.getBoundingClientRect();
    const was = from[i];
    if (!to.width || !was.width || (!seen(to) && !seen(was))) return;
    if (!still)
      moves.push(
        thumb.animate(
          [
            {
              transformOrigin: "0 0",
              transform: `translate(${was.left - to.left}px, ${was.top - to.top}px) scale(${was.width / to.width})`,
            },
            { transformOrigin: "0 0", transform: "none" },
          ],
          { duration: 300, easing: EASE },
        ),
      );
    // 글은 자리가 크게 바뀌므로 옮기지 않고, 포스터가 거의 도착할 때 나타난다
    for (const w of words)
      w.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 180,
        delay: still ? 0 : 140,
        easing: "ease-out",
        fill: "backwards",
      });
  });
  if (!moves.length) return;
  // 옮겨 가는 동안에는 달 묶음의 가장자리에서 포스터가 잘리지 않게 한다
  box.dataset.moving = "";
  void Promise.allSettled(moves.map((m) => m.finished)).then(() => {
    delete box.dataset.moving;
  });
}

/** 그리드에서 장을 펼치거나 접을 때 누른 포스터가 제자리를 지키게 하고, 펼친 글이 화면 아래로 숨으면 그만큼 올린다 */
export function holdPoster(
  box: HTMLElement,
  head: HTMLElement,
  from: number,
  to: number,
) {
  const settle = (top: number) => {
    box.scrollTop += head.getBoundingClientRect().top - top;
  };
  if (calm()) return settle(to);
  const t0 = performance.now();
  let on = true;
  const stop = () => {
    on = false;
    for (const e of ["wheel", "touchstart", "keydown"])
      box.removeEventListener(e, stop);
  };
  // 사용자가 직접 굴리면 바로 놓아준다
  for (const e of ["wheel", "touchstart", "keydown"])
    box.addEventListener(e, stop, { passive: true, once: true });
  const step = () => {
    if (!on || !box.isConnected) return;
    const t = Math.min(1, (performance.now() - t0) / 300);
    settle(from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
    else stop();
  };
  step();
}

/** 같은 줄의 다른 포스터로 옮길 때: 칸의 높이만 새 글에 맞춰 움직이고, 화살표가 새 포스터 아래로 미끄러진다 */
export function swapPanel(panel: HTMLElement, height: number, arrowX: number) {
  if (calm()) return;
  panel.animate(
    [{ height: `${height}px` }, { height: `${panel.offsetHeight}px` }],
    {
      duration: 220,
      easing: EASE,
    },
  );
  const arrow = panel.querySelector<HTMLElement>(".ja-arrow");
  if (!arrow) return;
  const now = parseFloat(getComputedStyle(panel).getPropertyValue("--x")) || 0;
  arrow.animate([{ translate: `${arrowX - now}px 0` }, { translate: "0 0" }], {
    duration: 220,
    easing: EASE,
  });
}

/** 한 장을 지울 때: 그 장이 작아지며 사라지고, 남은 것들이 빈자리로 옮겨 온다 */
export async function closeGap(
  box: HTMLElement,
  gone: HTMLElement,
  update: () => void,
) {
  if (calm()) return update();
  await Promise.allSettled(
    [...gone.children].map(
      (c) =>
        c.animate([{}, { opacity: 0, scale: 0.94 }], {
          duration: 140,
          easing: EASE,
          fill: "forwards",
        }).finished,
    ),
  );
  // 그리드의 장은 자기 상자가 없어서(display: contents) 포스터 칸을, 목록에서는 한 줄 전체를 옮긴다
  const one = box.dataset.view === "grid" ? ".ja-head" : ".ja-entry";
  const rest = [
    ...box.querySelectorAll<HTMLElement>(`${one}, .ja-month, .ja-foot`),
  ].filter((e) => !gone.contains(e));
  const from = rest.map((e) => e.getBoundingClientRect());
  update();
  const view = box.getBoundingClientRect();
  const seen = (r: DOMRect) => r.bottom > view.top && r.top < view.bottom;
  const moves: Animation[] = [];
  rest.forEach((e, i) => {
    const to = e.getBoundingClientRect();
    const was = from[i];
    if (!to.width || !was.width || (!seen(to) && !seen(was))) return;
    const x = was.left - to.left;
    const y = was.top - to.top;
    if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
    moves.push(
      e.animate(
        [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
        { duration: 280, easing: EASE },
      ),
    );
  });
  if (!moves.length) return;
  box.dataset.moving = "";
  void Promise.allSettled(moves.map((m) => m.finished)).then(() => {
    delete box.dataset.moving;
  });
}
