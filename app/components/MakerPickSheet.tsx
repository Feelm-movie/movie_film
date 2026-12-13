"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { ChevronUp, X } from "lucide-react";
import type { Provider } from "@/types/api";
import { copy } from "@/content/copy";
import type { MakerMovie } from "@/lib/client/makerPick";
import { tmdbImage } from "@/lib/client/tmdb";
import WatchRow from "./WatchRow";
import "./home.css";

const CLOSE_MS = 400; // 나가는 움직임 길이. home.css의 .home-sheet 닫힘 시간과 같아야 한다
const DISMISS_PX = 80; // 이만큼 끌어내리면 닫는다
const FLICK = 0.11; // 이보다 빠르게(px/ms) 아래로 튕기면 거리가 짧아도 닫는다

type Props = {
  /** 권할 영화. null이면 아무것도 그리지 않는다 */
  movie: MakerMovie | null;
  providers: Provider[];
  open: boolean;
  onClose: () => void;
  /** 나가는 움직임까지 끝난 뒤 (부모가 movie를 비운다) */
  onGone: () => void;
  onGo: (provider: Provider) => void;
};

// 만든 사람이 아끼는 영화 시트 (12/13 태오). 결과 화면 아래에서 올라오는 작은 시트다.
// 의견 시트(OpinionDialog)와 달리 뒤 화면을 막지 않는다: 어두운 막이 없고, 방금 받은 추천은 그대로 읽고 누를 수 있다.
// 닫는 길은 셋: 닫기 버튼, 위쪽을 잡고 끌어내리기, Esc. 닫을 때는 들어온 길(아래)로 나간다.
// 낮은 높이로 올라와서(약 90px) 받은 추천의 보러 가기를 가리지 않는다. 영화 줄을 누르면 볼 수 있는 곳이 펼쳐진다.
export default function MakerPickSheet({ movie, providers, open, onClose, onGone, onGo }: Props) {
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; startY: number; startT: number; y: number } | null>(null);
  const moved = useRef(0); // 마지막으로 끌었던 시각
  const [entered, setEntered] = useState(false); // 그려진 뒤 한 프레임이 지났는지 (들어오는 움직임의 출발점)
  const titleId = useId();
  const moreId = useId();
  const [expanded, setExpanded] = useState(false); // 볼 수 있는 곳까지 펼쳤는지
  const shown = open && entered;

  useEffect(() => {
    if (!movie) return;
    if (open) {
      const id = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(id);
    }
    const t = window.setTimeout(() => {
      setEntered(false);
      setExpanded(false);
      onGone();
    }, CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open, movie, onGone]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onClose]);

  if (!movie) return null;
  const text = copy.maker.movies[movie.key];

  const onGrabDown = (e: PointerEvent<HTMLDivElement>) => {
    // 닫기 버튼은 끌기가 아니다. 영화 줄은 눌러서 펼치기도 하고 잡고 끌어내리기도 한다
    if (drag.current || (e.target as HTMLElement).closest("[aria-label]")) return;
    drag.current = { id: e.pointerId, startY: e.clientY, startT: performance.now(), y: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (panel.current) panel.current.style.transition = "none";
  };
  const onGrabMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !panel.current || e.pointerId !== d.id) return;
    const dy = e.clientY - d.startY;
    d.y = dy >= 0 ? dy : -Math.sqrt(-dy) * 2; // 위로는 갈수록 덜 움직인다
    panel.current.style.transform = `translateY(${d.y}px)`;
  };
  const onGrabEnd = (e: PointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    const speed = d.y / Math.max(1, performance.now() - d.startT);
    if (panel.current) {
      panel.current.style.transition = "";
      panel.current.style.transform = "";
    }
    if (!cancelled && (d.y >= DISMISS_PX || (d.y > 24 && speed > FLICK))) onClose();
    // 끌었다 놓은 것이 누르기(펼치기)로 이어지지 않게 한다
    if (Math.abs(d.y) > 6) moved.current = performance.now();
  };

  return (
    <aside
      ref={panel}
      aria-labelledby={titleId}
      data-open={shown}
      // 닫혀 있는 동안에는 눌리지도 읽히지도 않게 한다
      inert={!shown}
      className="home-sheet fixed inset-x-0 bottom-0 z-40 mx-auto flex w-full max-w-[560px] flex-col rounded-t-3xl border-t border-line bg-surface pb-[calc(env(safe-area-inset-bottom)+8px)] shadow-[0_-12px_40px_rgba(0,0,0,0.5)] sm:border-x"
    >
      {/* 처음에는 낮게 올라온다: 포스터·제목·한 줄만. 받은 추천의 보러 가기를 가리지 않게 하려는 것이다.
          이 줄을 누르면 볼 수 있는 곳이 아래로 펼쳐진다. 위쪽을 잡고 끌어내리면 닫힌다 */}
      <div
        className="touch-none"
        onPointerDown={onGrabDown}
        onPointerMove={onGrabMove}
        onPointerUp={(e) => onGrabEnd(e)}
        onPointerCancel={(e) => onGrabEnd(e, true)}
      >
        <span aria-hidden className="mx-auto mt-2 block h-1 w-9 rounded-full bg-white/20" />
        <div className="flex items-center gap-1 pl-4 pr-1 pt-1.5">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={moreId}
            onClick={() => {
              if (performance.now() - moved.current > 300) setExpanded((v) => !v);
            }}
            className="home-press flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={tmdbImage(movie.posterPath, "w342")} alt="" width={40} height={60} draggable={false} className="h-[60px] w-10 shrink-0 rounded-md object-cover" />
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold text-amber-soft">{copy.maker.label}</span>
              <span id={titleId} className="block truncate text-base font-bold leading-6">
                {text.title}
              </span>
              {/* 한 줄 이유가 아직 없는 영화는 그 줄을 비워 둔다 */}
              {text.line && <span className={`block text-xs leading-[18px] text-ink-muted ${expanded ? "" : "truncate"}`}>{text.line}</span>}
            </span>
            <ChevronUp size={18} aria-hidden className={`shrink-0 text-ink-muted transition-transform duration-300 motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} />
            <span className="sr-only">{expanded ? copy.maker.less : copy.maker.more}</span>
          </button>
          <button type="button" onClick={onClose} aria-label={copy.maker.close} className="home-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>
      </div>

      <div id={moreId} data-open={expanded} inert={!expanded} className="home-fold grid">
        <div className="min-h-0 overflow-hidden">
          <div className="pb-1 pt-3">
            <p className="px-4 pb-3 text-xs text-ink-muted">
              {copy.maker.note}
              <span className="ml-2">
                {movie.year}
                {copy.maker.year}
              </span>
              <span className="ml-1.5">
                {movie.runtime}
                {copy.maker.minutes}
              </span>
            </p>
            <WatchRow providers={providers} title={text.title} onGo={onGo} />
          </div>
        </div>
      </div>
    </aside>
  );
}
