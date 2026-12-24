"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { copy } from "@/content/copy";
import { calm } from "@/lib/client/archiveView";

// 기록을 지우기 전에 그 자리에서 한 번 묻는다(12/24 태오). 기록은 이 기기에만 있어서 지우면 되살릴 수 없다.
// 접혀 있을 때도 자리에 있고, 열고 닫을 때 .ja-fold(journal.css)가 펼쳤다 접는다
const j = copy.journal;

export default function EraseAsk({
  open,
  text,
  onErase,
  onKeep,
}: {
  open: boolean;
  text: string;
  onErase: () => void;
  onKeep: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const from = useRef<HTMLElement | null>(null);

  const stay = () => {
    onKeep();
    from.current?.focus({ preventScroll: true });
  };

  // 뒤로 가기는 먼저 묻는 칸만 접는다
  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      stay();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useEffect(() => {
    if (!open) return;
    from.current = document.activeElement as HTMLElement | null;
    keep.current?.focus({ preventScroll: true });
    // 다 펼쳐진 뒤에도 버튼이 화면 아래에 가려 있으면 보이는 만큼만 올린다
    const t = window.setTimeout(() => {
      const scroller = box.current?.closest<HTMLElement>(".ja, .jr-paper");
      if (!scroller || !box.current) return;
      const over =
        box.current.getBoundingClientRect().bottom +
        (scroller.matches(".jr-paper") ? 56 : 16) - // 종이 아래쪽 그림자까지 피한다
        scroller.getBoundingClientRect().bottom;
      if (over > 0)
        scroller.scrollBy({ top: over, behavior: calm() ? "auto" : "smooth" });
    }, 290);
    return () => window.clearTimeout(t);
  }, [open]);

  return (
    <div className="ja-fold jr-erase" data-open={open || undefined}>
      <div inert={!open}>
        <div className="jr-erase-box" role="group" aria-label={text} ref={box}>
          <p>{text}</p>
          <div className="jr-erase-actions">
            <button
              type="button"
              className="jr-btn home-press"
              onClick={onErase}
            >
              {j.erase}
            </button>
            <button
              type="button"
              className="jr-btn jr-btn-ghost home-press"
              ref={keep}
              onClick={stay}
            >
              {j.eraseKeep}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
