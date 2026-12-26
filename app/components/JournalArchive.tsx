"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { ChevronDown } from "lucide-react";
import { copy } from "@/content/copy";
import {
  closeGap,
  holdPoster,
  swapPanel,
  type ArchiveView,
} from "@/lib/client/archiveView";
import { playPaperSound } from "@/lib/client/paperSound";
import { haptic } from "@/lib/client/haptic";
import { inkSpot, paperDate, type JournalPage } from "@/lib/client/journal";
import { tmdbImage } from "@/lib/client/tmdb";
import EraseAsk from "./EraseAsk";

// 보관함 (12/23 태오, Platen 참고): 남긴 기록이 달마다 쌓여 있고, 하나를 누르면 그 자리에서 아래로 펼쳐져 전체가 보인다.
// 12/24 태오: 포스터 그리드로 먼저 보고, 글을 훑을 때는 목록으로 바꾼다. 둘은 같은 요소이고 자리만 다르다(journal.css의 [data-view]).
// 그리드에서는 누른 포스터의 줄 바로 아래에 한 장만 펼쳐진다. 목록에서는 여러 개를 함께 펼칠 수 있다.
// 고치기와 관람평은 원래 종이에서 한다. 여기서는 찾아 읽기만 한다.
const j = copy.journal;

const toggled = (set: Set<string>, key: string) => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

export default function JournalArchive({
  pages,
  start,
  view,
  shared,
  leaving,
  backup,
  onExport,
  onEdit,
  onImage,
  onShare,
  eraseText,
  onErase,
}: {
  /** 글을 남긴 장만, 날짜 오름차순 */
  pages: JournalPage[];
  /** 펼친 채로 시작할 장(뒤집은 포스터에서 넘어왔을 때) */
  start: string | null;
  view: ArchiveView;
  /** 관람평을 이미 올린 영화 번호 */
  shared: number[];
  leaving: boolean;
  /** 내보낸 뒤 한 줄 안내 */
  backup: string;
  onExport: () => void;
  onEdit: (p: JournalPage) => void;
  onImage: (p: JournalPage) => void;
  onShare: (p: JournalPage) => void;
  /** 지우기 전에 물을 말(함께 빠지는 포스터, 남는 관람평까지) */
  eraseText: (p: JournalPage) => string;
  onErase: (p: JournalPage) => void;
}) {
  const [picked, setOpen] = useState(() => new Set(start ? [start] : []));
  const grid = view === "grid";
  // 목록에서 여러 장을 펼친 채 그리드로 오면 마지막에 펼친 한 장만 남긴다
  const open = grid ? new Set([...picked].slice(-1)) : picked;
  // 한 번 펼친 장의 내용은 접혀도 남겨 둔다(접히는 동안 내용이 먼저 사라지지 않게)
  const [seen, setSeen] = useState(picked);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const list = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<string | null>(null); // 지울지 묻고 있는 장
  const erasing = useRef(false);
  const erase = (p: JournalPage, entry: HTMLElement | null) => {
    const box = list.current;
    if (erasing.current || !box || !entry) return;
    erasing.current = true;
    haptic("heavy");
    playPaperSound("close");
    void closeGap(box, entry, () => {
      flushSync(() => {
        setAsking(null);
        setOpen((s) => new Set([...s].filter((id) => id !== p.id)));
        onErase(p);
      });
      box.focus({ preventScroll: true });
    }).finally(() => (erasing.current = false));
  };

  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    const row = box.querySelector<HTMLElement>(".ja-entry[data-open] .ja-head");
    if (row)
      box.scrollTop +=
        row.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, []);

  // 펼친 칸의 화살표가 누른 포스터의 가운데를 가리키게 한다
  useLayoutEffect(() => {
    const box = list.current;
    if (!box || !grid) return;
    const aim = () => {
      for (const entry of box.querySelectorAll<HTMLElement>(
        ".ja-entry[data-open]",
      ))
        aimArrow(entry);
    };
    aim();
    const watch = new ResizeObserver(aim);
    watch.observe(box);
    return () => watch.disconnect();
  }, [grid, picked]);

  const toggle = (p: JournalPage, head: HTMLElement) => {
    haptic("tap");
    playPaperSound(open.has(p.id) ? "close" : "open");
    setAsking(null);
    const box = list.current;
    const change = () => {
      setSeen((s) => new Set(s).add(p.id));
      setOpen(
        grid ? new Set(open.has(p.id) ? [] : [p.id]) : toggled(open, p.id),
      );
    };
    if (!grid || !box || open.has(p.id)) return change();

    const entry = head.closest<HTMLElement>(".ja-entry")!;
    const before = box.querySelector<HTMLElement>(".ja-entry[data-open]");
    const old = before?.querySelector<HTMLElement>(".ja-panel");
    const top = head.getBoundingClientRect().top;
    const height = old?.offsetHeight ?? 0;
    const arrowX = parseFloat(old?.style.getPropertyValue("--x") ?? "") || 0;
    const sameRow =
      !!before &&
      Math.abs(
        before.querySelector(".ja-head")!.getBoundingClientRect().top - top,
      ) < 2;
    if (sameRow) box.dataset.swap = "";
    flushSync(change);
    aimArrow(entry);
    const panel = entry.querySelector<HTMLElement>(".ja-panel")!;
    const full = panel.querySelector<HTMLElement>(".ja-body")!.offsetHeight;
    if (sameRow) {
      swapPanel(panel, height, arrowX);
      void panel.offsetHeight; // 높이가 바로 바뀐 것을 확정한 뒤에 평소의 움직임을 되돌린다
      delete box.dataset.swap;
    }
    // 같은 줄에서 가장 긴 제목까지 센 줄의 높이
    const row = Math.max(
      ...[...entry.parentElement!.querySelectorAll<HTMLElement>(".ja-head")]
        .map((h) => h.getBoundingClientRect())
        .filter((r) => Math.abs(r.top - head.getBoundingClientRect().top) < 2)
        .map((r) => r.height),
    );
    const view = box.getBoundingClientRect();
    const need = view.bottom - 16 - full - row;
    holdPoster(
      box,
      head,
      top,
      need < top ? Math.min(top, Math.max(view.top + 12, need)) : top,
    );
  };

  let row = 0; // 위에서부터 차례로 올라온다(여덟 줄까지만 늦춘다)
  const months = new Map<string, JournalPage[]>();
  for (const p of [...pages].reverse()) {
    const key = p.day.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), p]);
  }

  return (
    <div
      className={`ja no-scrollbar ${leaving ? "ja-leaving" : ""}`}
      data-view={view}
      data-picked={(grid && open.size > 0) || undefined}
      ref={list}
      tabIndex={-1}
    >
      {[...months].map(([month, entries]) => {
        const shut = folded.has(month);
        const [y, m] = month.split("-").map(Number);
        return (
          <section key={month}>
            <h3>
              <button
                type="button"
                className="ja-month"
                aria-expanded={!shut}
                onClick={() => {
                  haptic("tap");
                  setFolded((s) => toggled(s, month));
                }}
              >
                <span className="ja-month-name">{j.archiveMonth(y, m)}</span>
                <span className="ja-count">{j.sheets(entries.length)}</span>
                <ChevronDown size={20} strokeWidth={1.8} aria-hidden />
              </button>
            </h3>
            <div className="ja-fold" data-open={!shut || undefined}>
              <div inert={shut} className="ja-month-box">
                <div className="ja-entries">
                  {entries.map((p) => (
                    <Entry
                      key={p.id}
                      grid={grid}
                      order={Math.min(row++, 8)}
                      page={p}
                      open={open.has(p.id)}
                      drawn={seen.has(p.id)}
                      shared={p.movie !== null && shared.includes(p.movie.id)}
                      onToggle={(head) => toggle(p, head)}
                      onEdit={() => onEdit(p)}
                      onImage={() => onImage(p)}
                      onShare={() => onShare(p)}
                      asking={asking === p.id}
                      eraseText={eraseText(p)}
                      onAsk={(on) => setAsking(on ? p.id : null)}
                      onErase={(entry) => erase(p, entry)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </section>
        );
      })}
      <footer className="ja-foot">
        <p className="ja-note">{j.archiveNote}</p>
        <button type="button" className="jr-link home-press" onClick={onExport}>
          {j.exportFile}
        </button>
        <p className="ja-note" role="status">
          {backup}
        </p>
      </footer>
    </div>
  );
}

function aimArrow(entry: HTMLElement) {
  const head = entry.querySelector(".ja-head")!.getBoundingClientRect();
  const panel = entry.querySelector<HTMLElement>(".ja-panel")!;
  const x = head.left + head.width / 2 - panel.getBoundingClientRect().left;
  panel.style.setProperty("--x", `${Math.round(x * 10) / 10}px`);
}

function Entry({
  page: p,
  grid,
  order,
  open,
  drawn,
  shared,
  onToggle,
  onEdit,
  onImage,
  onShare,
  asking,
  eraseText,
  onAsk,
  onErase,
}: {
  page: JournalPage;
  grid: boolean;
  order: number;
  open: boolean;
  drawn: boolean;
  shared: boolean;
  onToggle: (head: HTMLElement) => void;
  onEdit: () => void;
  onImage: () => void;
  onShare: () => void;
  asking: boolean;
  eraseText: string;
  onAsk: (on: boolean) => void;
  onErase: (entry: HTMLElement | null) => void;
}) {
  const entry = useRef<HTMLElement>(null);
  // 영화 없이 쓴 날은 글의 첫 줄이 제목이 된다
  const lines = p.note.trim().split("\n");
  const title = p.movie?.title ?? lines[0];
  const preview = p.movie ? p.note : lines.slice(1).join(" ").trim();
  const poster = p.movie?.poster ? tmdbImage(p.movie.poster, "w342") : null;
  return (
    <article
      ref={entry}
      className="ja-entry"
      data-open={open || undefined}
      style={
        {
          "--n": order,
          "--ink-at": inkSpot(p.id)
            .map((v) => `${v}px`)
            .join(" "),
        } as CSSProperties
      }
    >
      <button
        type="button"
        className="ja-head"
        aria-expanded={open}
        aria-label={`${paperDate(p.day)} ${title}`}
        onClick={(e) => onToggle(e.currentTarget)}
      >
        <span className="ja-thumb">
          {poster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={poster} alt="" loading="lazy" draggable={false} />
          ) : (
            // 영화 없이 쓴 날(또는 포스터가 없는 영화)은 글이 적힌 작은 종이를 놓는다
            <span className="ja-slip">{p.movie ? title : p.note.trim()}</span>
          )}
        </span>
        <span className="ja-text">
          <span className="ja-title">
            {grid && !p.movie ? j.archiveOwn : title}
          </span>
          {preview && (
            <span className="ja-fold" data-open={!open || undefined}>
              <span>
                <span className="ja-preview">{preview}</span>
              </span>
            </span>
          )}
        </span>
        <span className="ja-day">{j.archiveDay(Number(p.day.slice(8)))}</span>
      </button>
      <div className="ja-fold ja-panel" data-open={open || undefined}>
        <div inert={!open}>
          {drawn && (
            <div className="ja-body">
              <span className="ja-arrow" aria-hidden />
              {p.mood && (
                <div className="ja-top">
                  <p className="jr-label">{j.mood}</p>
                  <p className="jr-mood">“{p.mood}”</p>
                </div>
              )}
              {p.movie && <p className="jr-label">{j.after}</p>}
              <p className="jr-note">{p.note}</p>
              <div className="ja-links">
                <button
                  type="button"
                  className="jr-link home-press"
                  onClick={onEdit}
                >
                  {j.edit}
                </button>
                <button
                  type="button"
                  className="jr-link home-press"
                  onClick={() => {
                    haptic("tap");
                    onImage();
                  }}
                >
                  {j.image}
                </button>
                {p.movie &&
                  (shared ? (
                    <p className="jr-shared">{j.shared}</p>
                  ) : (
                    <button
                      type="button"
                      className="jr-link home-press"
                      onClick={onShare}
                    >
                      {j.share}
                    </button>
                  ))}
                <button
                  type="button"
                  className="jr-link home-press"
                  aria-expanded={asking}
                  onClick={() => {
                    haptic("tap");
                    onAsk(!asking);
                  }}
                >
                  {j.erase}
                </button>
              </div>
              <EraseAsk
                open={asking}
                text={eraseText}
                onErase={() => onErase(entry.current)}
                onKeep={() => onAsk(false)}
              />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
