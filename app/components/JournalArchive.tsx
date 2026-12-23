"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { ChevronDown } from "lucide-react";
import { copy } from "@/content/copy";
import { haptic } from "@/lib/client/haptic";
import { inkSpot, paperDate, type JournalPage } from "@/lib/client/journal";
import { tmdbImage } from "@/lib/client/tmdb";

// 보관함 (12/23 태오, Platen 참고): 남긴 기록이 달마다 쌓여 있고, 하나를 누르면 그 자리에서 아래로 펼쳐져 전체가 보인다.
// 여러 개를 함께 펼칠 수 있다(하나를 펼칠 때 위의 것이 접히면 누른 줄이 화면 밖으로 밀려난다).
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
  shared,
  leaving,
  backup,
  onExport,
  onEdit,
  onShare,
}: {
  /** 글을 남긴 장만, 날짜 오름차순 */
  pages: JournalPage[];
  /** 펼친 채로 시작할 장(뒤집은 포스터에서 넘어왔을 때) */
  start: string | null;
  /** 관람평을 이미 올린 영화 번호 */
  shared: number[];
  leaving: boolean;
  /** 내보낸 뒤 한 줄 안내 */
  backup: string;
  onExport: () => void;
  onEdit: (p: JournalPage) => void;
  onShare: (p: JournalPage) => void;
}) {
  const [open, setOpen] = useState(() => new Set(start ? [start] : []));
  // 한 번 펼친 장의 내용은 접혀도 남겨 둔다(접히는 동안 내용이 먼저 사라지지 않게)
  const [seen, setSeen] = useState(open);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    const row = box.querySelector<HTMLElement>(".ja-entry[data-open]");
    if (row)
      box.scrollTop +=
        row.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, []);

  let row = 0; // 위에서부터 차례로 올라온다(여덟 줄까지만 늦춘다)
  const months = new Map<string, JournalPage[]>();
  for (const p of [...pages].reverse()) {
    const key = p.day.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), p]);
  }

  return (
    <div
      className={`ja no-scrollbar ${leaving ? "ja-leaving" : ""}`}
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
              <div inert={shut}>
                {entries.map((p) => (
                  <Entry
                    key={p.id}
                    order={Math.min(row++, 8)}
                    page={p}
                    open={open.has(p.id)}
                    drawn={seen.has(p.id)}
                    shared={p.movie !== null && shared.includes(p.movie.id)}
                    onToggle={() => {
                      haptic("tap");
                      setSeen((s) => new Set(s).add(p.id));
                      setOpen((s) => toggled(s, p.id));
                    }}
                    onEdit={() => onEdit(p)}
                    onShare={() => onShare(p)}
                  />
                ))}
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

function Entry({
  page: p,
  order,
  open,
  drawn,
  shared,
  onToggle,
  onEdit,
  onShare,
}: {
  page: JournalPage;
  order: number;
  open: boolean;
  drawn: boolean;
  shared: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onShare: () => void;
}) {
  // 영화 없이 쓴 날은 글의 첫 줄이 제목이 된다
  const lines = p.note.trim().split("\n");
  const title = p.movie?.title ?? lines[0];
  const preview = p.movie ? p.note : lines.slice(1).join(" ").trim();
  const poster = p.movie?.poster ? tmdbImage(p.movie.poster, "w342") : null;
  return (
    <article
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
        onClick={onToggle}
      >
        <span className="ja-thumb">
          {poster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={poster}
              alt=""
              width={44}
              height={66}
              loading="lazy"
              draggable={false}
            />
          ) : (
            <span className="ja-blank" />
          )}
        </span>
        <span className="ja-text">
          <span className="ja-title">{title}</span>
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
      <div className="ja-fold" data-open={open || undefined}>
        <div inert={!open}>
          {drawn && (
            <div className="ja-body">
              {(poster || p.mood) && (
                <div className="ja-top">
                  {poster && (
                    <figure className="jr-poster">
                      <span className="jr-tape jr-tape-l" aria-hidden />
                      <span className="jr-tape jr-tape-r" aria-hidden />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={poster}
                        alt={`${title} ${copy.result.poster}`}
                        width={92}
                        height={138}
                        draggable={false}
                      />
                    </figure>
                  )}
                  {p.mood && (
                    <div className="jr-movie-text">
                      <p className="jr-label">{j.mood}</p>
                      <p className="jr-mood">“{p.mood}”</p>
                    </div>
                  )}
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
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
