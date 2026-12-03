"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { REPORT_REASONS, type MovieComment, type ReportReason } from "@/types/api";
import { copy } from "@/content/copy";
import "./home.css";

const CLOSE_MS = 400; // 나가는 움직임 길이. home.css의 .home-sheet 닫힘 시간과 같아야 한다
const t = copy.result.reportDialog;

type Props = {
  /** 신고할 한줄평. null이면 닫혀 있다 */
  comment: MovieComment | null;
  onClose: () => void;
  onSubmit: (comment: MovieComment, reason: ReportReason) => void;
};

// 한줄평 신고 창 (12/3 태오). 의견이 다른 건 신고가 아니라서, 규칙 위반 4가지 중 하나를 골라야 보낼 수 있다.
// 서비스 의견 시트(OpinionDialog)와 같은 그릇·움직임을 쓴다: 화면 아래에서 올라오고, 들어온 길로 나간다.
// 브라우저의 <dialog>가 Esc로 닫기·뒤 화면 막기·창 안에 초점 가두기·닫은 뒤 신고 버튼으로 초점 돌려주기를 맡는다.
export default function ReportDialog({ comment, onClose, onSubmit }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [entered, setEntered] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  // 닫히는 동안에도 글이 사라지지 않게 마지막으로 연 글을 들고 있는다
  const [shownComment, setShownComment] = useState<MovieComment | null>(null);
  const titleId = useId();
  const open = comment !== null;
  const shown = open && entered;

  // 새 글로 열릴 때마다 아무것도 고르지 않은 상태로 시작한다(그리는 중에 맞추는 React 방식, 효과를 한 번 더 돌리지 않는다)
  const [prev, setPrev] = useState<MovieComment | null>(null);
  if (comment !== prev) {
    setPrev(comment);
    if (comment) {
      setShownComment(comment);
      setReason(null);
    }
  }

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      if (!el.open) el.showModal();
      const id = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(id);
    }
    if (!el.open) return;
    const timer = window.setTimeout(() => {
      setEntered(false);
      el.close();
    }, CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  const submit = () => {
    if (!comment || !reason) return;
    onSubmit(comment, reason);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        setEntered(false);
        if (open) onClose();
      }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 text-ink backdrop:bg-transparent"
    >
      <div aria-hidden onClick={onClose} data-open={shown} className="home-scrim absolute inset-0 bg-black/60" />

      <div
        data-open={shown}
        className="home-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[92%] w-full max-w-[560px] flex-col rounded-t-3xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:border-x"
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <h2 id={titleId} className="min-w-0 flex-1 text-lg font-bold leading-7">
            {t.title}
          </h2>
          <button type="button" onClick={onClose} aria-label={t.cancel} className="home-press -mr-2 -mt-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink">
            <X size={20} aria-hidden />
          </button>
        </div>

        <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto px-5 pb-5 pt-2">
          {/* 어떤 글을 신고하는지 다시 보여 준다 */}
          {shownComment && <p className="rounded-xl bg-white/[0.05] px-3 py-2.5 text-sm leading-relaxed text-ink-muted">“{shownComment.body}”</p>}
          <p className="mt-3 text-sm leading-relaxed">{t.notice}</p>

          <fieldset className="mt-3 flex flex-col gap-2">
            <legend className="sr-only">{t.reasonsLabel}</legend>
            {REPORT_REASONS.map((r) => {
              const on = reason === r;
              return (
                <label
                  key={r}
                  className={`home-press flex min-h-[50px] cursor-pointer items-center gap-3 rounded-xl border px-4 text-[15px] ${
                    on ? "border-amber bg-amber/10 text-amber-soft" : "border-white/15 text-ink hover:border-white/30"
                  }`}
                >
                  <input type="radio" name="report-reason" value={r} checked={on} onChange={() => setReason(r)} className="size-4 shrink-0 accent-amber" />
                  {t.reasons[r]}
                </label>
              );
            })}
          </fieldset>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onClose}
              className="home-press flex min-h-[50px] cursor-pointer items-center justify-center rounded-xl bg-white/[0.07] text-base font-semibold text-ink hover:bg-white/[0.12]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!reason}
              className="home-press flex min-h-[50px] cursor-pointer items-center justify-center rounded-xl bg-amber text-base font-semibold text-black hover:bg-amber-soft disabled:cursor-default disabled:bg-white/[0.07] disabled:text-ink-muted"
            >
              {t.submit}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
