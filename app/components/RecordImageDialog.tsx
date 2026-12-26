"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { copy } from "@/content/copy";
import { track } from "@/lib/client/analytics";
import { haptic } from "@/lib/client/haptic";
import type { JournalPage } from "@/lib/client/journal";
import { recordImages, type RecordImages } from "@/lib/client/recordImage";
import {
  canShareImages,
  isApple,
  saveImages,
  shareImages,
} from "@/lib/client/saveImage";
import { isToss } from "@/lib/client/toss";
import "./home.css";

const CLOSE_MS = 400; // 나가는 움직임 길이. home.css의 .home-sheet 닫힘 시간과 같아야 한다
const j = copy.journal;

export type ImageFrom = "offer" | "paper" | "archive";
type Made = RecordImages & { urls: string[] };

// 기록 이미지 미리보기 (12/26 태오). 무엇이 담기는지 먼저 보여 주고, 저장하거나 공유하는 것은 사용자가 고른다.
// 공유 창은 누른 바로 그 순간에만 열 수 있어서, 이미지는 창이 뜰 때 미리 만들어 둔다.
// 신고 창(ReportDialog)과 같은 그릇과 움직임을 쓴다.
export default function RecordImageDialog({
  page,
  from,
  onClose,
}: {
  /** 이미지로 만들 장. null이면 닫혀 있다 */
  page: JournalPage | null;
  /** 어디서 열었는지(GA) */
  from: ImageFrom;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [entered, setEntered] = useState(false);
  const [made, setMade] = useState<Made | "failed" | null>(null);
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const open = page !== null;
  const shown = open && entered;

  // 닫히는 동안에는 그림이 남아 있고, 새로 열 때 비운다
  const [prev, setPrev] = useState<JournalPage | null>(null);
  if (page !== prev) {
    setPrev(page);
    if (page) {
      setMade(null);
      setNote("");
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

  useEffect(() => {
    if (!page) return;
    let alive = true;
    recordImages(page)
      .then((r) => {
        if (alive)
          setMade({ ...r, urls: r.files.map((f) => URL.createObjectURL(f)) });
      })
      .catch(() => alive && setMade("failed"));
    return () => {
      alive = false;
    };
  }, [page, turn]);
  useEffect(() => {
    if (!made || made === "failed") return;
    return () => made.urls.forEach((u) => URL.revokeObjectURL(u));
  }, [made]);

  // 뒤로 가기는 이 창만 닫고, 좌우 화살표가 뒤의 종이를 넘기지 않게 한다
  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.startsWith("Arrow")) e.stopImmediatePropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  const ready = made !== null && made !== "failed" ? made : null;
  const sharable = ready !== null && canShareImages(ready.files);
  const onlyShare = sharable && isApple();

  const send = async (how: "share" | "save") => {
    if (!ready || busy) return;
    haptic("tap");
    setNote("");
    setBusy(true);
    const result = await (how === "share" ? shareImages : saveImages)(
      ready.files,
    );
    setBusy(false);
    if (result === "saved") setNote(j.imageSaved);
    if (result === "failed") setNote(j.imageSaveFailed);
    if (result === "saved" || result === "shared")
      track("journal_image", { how, from, sheets: ready.files.length });
  };

  const main =
    "home-press flex min-h-[50px] flex-1 cursor-pointer items-center justify-center rounded-xl text-base font-semibold disabled:cursor-default disabled:bg-white/[0.07] disabled:text-ink-muted";
  const strong = `${main} bg-amber text-black hover:bg-amber-soft`;
  const frame =
    "aspect-[9/16] h-[min(56svh,620px)] shrink-0 snap-center rounded-md";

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
      <div
        aria-hidden
        onClick={onClose}
        data-open={shown}
        className="home-scrim absolute inset-0 bg-black/60"
      />
      <div
        data-open={shown}
        className="home-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[96%] w-full max-w-[560px] flex-col rounded-t-3xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:border-x"
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <h2 id={titleId} className="min-w-0 flex-1 text-lg font-bold leading-7">
            {j.imageTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={j.imageClose}
            className="home-press -mr-2 -mt-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink"
          >
            <X size={20} aria-hidden />
          </button>
        </div>

        <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto pb-5 pt-3">
          {ready ? (
            <div
              className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto px-5"
              tabIndex={ready.urls.length > 1 ? 0 : undefined}
            >
              {ready.urls.map((u, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={u}
                  src={u}
                  alt={`${j.imageAlt(prev?.movie?.title ?? j.archiveOwn)}${ready.urls.length > 1 ? ` ${j.page(i + 1, ready.urls.length)}` : ""}`}
                  width={1080}
                  height={1920}
                  className={`${frame} w-auto max-w-none ${i === 0 ? "ml-auto" : ""} ${i === ready.urls.length - 1 ? "mr-auto" : ""}`}
                />
              ))}
            </div>
          ) : (
            <div
              className={`${frame} mx-auto grid place-content-center gap-3 bg-white/[0.05] px-4 text-center text-sm text-ink-muted`}
            >
              <p role="status">
                {made === "failed" ? j.imageFailed : j.imageMaking}
              </p>
              {made === "failed" && (
                <button
                  type="button"
                  onClick={() => {
                    setMade(null);
                    setTurn((n) => n + 1);
                  }}
                  className="home-press min-h-11 cursor-pointer font-semibold text-ink underline underline-offset-4"
                >
                  {j.imageRetry}
                </button>
              )}
            </div>
          )}

          <div className="mt-4 flex gap-2 px-5">
            {!onlyShare && (
              <button
                type="button"
                disabled={!ready || busy}
                onClick={() => void send("save")}
                className={
                  sharable
                    ? `${main} bg-white/[0.07] text-ink hover:bg-white/[0.12]`
                    : strong
                }
              >
                {j.imageSave}
              </button>
            )}
            {sharable && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void send("share")}
                className={strong}
              >
                {onlyShare ? j.imageShareOrSave : j.imageShare}
              </button>
            )}
          </div>
          <p
            role="status"
            className="mt-3 min-h-5 whitespace-pre-line px-5 text-center text-[13px] leading-5 text-ink-muted"
          >
            {[
              ready?.cut && j.imageCut(ready.files.length),
              note ||
                (ready &&
                  !sharable &&
                  !isToss &&
                  window.matchMedia("(pointer: coarse)").matches &&
                  j.imageHold),
            ]
              .filter(Boolean)
              .join("\n")}
          </p>
        </div>
      </div>
    </dialog>
  );
}
