"use client";

import { useEffect, useId, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { copy } from "@/content/copy";
import { OPINION_FORM_URL } from "@/lib/client/links";
import { OPINION_TEXT_MAX, sendOpinion } from "@/lib/client/opinion";
import { openExternal } from "@/lib/client/toss";
import "./home.css";

// 만족도 5단계. 왼쪽이 1(아쉬웠어요), 오른쪽이 5(너무 좋았어요). 구글폼의 1~5 배율과 같은 순서다
const FACES = ["😞", "🙁", "😐", "🙂", "😍"];

const CLOSE_MS = 400; // 나가는 움직임 길이. home.css의 .home-sheet 닫힘 시간과 같아야 한다
const DISMISS_PX = 120; // 이만큼 끌어내리면 닫는다
const FLICK = 0.11; // 이보다 빠르게(px/ms) 아래로 튕기면 거리가 짧아도 닫는다

const action =
  "home-press flex min-h-[50px] w-full cursor-pointer items-center justify-center rounded-xl bg-white/[0.07] text-base font-semibold text-ink hover:bg-white/[0.12] disabled:cursor-default disabled:text-ink-muted disabled:hover:bg-white/[0.07]";

type FieldsProps = {
  onClose: () => void;
  titleId?: string;
  /** 제목 줄 위에 얹는 것(시트의 손잡이)과, 제목 줄을 잡고 끌 때 쓰는 핸들러(시트만) */
  handle?: ReactNode;
  grab?: HTMLAttributes<HTMLDivElement>;
};

// 서비스 의견 남기기의 내용: 만족도 이모지 5단계 + 자유 의견. 시트(폰·좁은 화면)와 제자리 펼침(넓은 화면)이 같이 쓴다.
// 쓰던 내용은 이 컴포넌트가 들고 있어서, 부모가 key를 바꿔 새로 그리면 빈 폼으로 시작한다.
export function OpinionFields({ onClose, titleId, handle, grab }: FieldsProps) {
  const [score, setScore] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "failed">("idle");
  const done = state === "done";

  const submit = async () => {
    if (score === null || state === "sending") return;
    setState("sending");
    setState((await sendOpinion(score, text)) ? "done" : "failed");
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div {...grab} className={`shrink-0 ${grab ? "touch-none" : ""}`}>
        {handle}
        <div className="flex items-start gap-3 px-5 pt-4">
          {/* 보낸 뒤에는 제목 자리가 감사 문구로 바뀐다 (v1 시안) */}
          <h2 id={titleId} className="min-w-0 flex-1 whitespace-pre-line text-lg font-bold leading-7">
            {done ? <span role="status">{copy.opinion.done}</span> : copy.opinion.title}
          </h2>
          <button type="button" onClick={onClose} aria-label={copy.opinion.close} className="home-press -mr-2 -mt-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink">
            <X size={20} aria-hidden />
          </button>
        </div>
      </div>

      {done ? (
        <div className="home-fade-in flex flex-col px-5 pb-6 pt-4">
          <button type="button" onClick={onClose} className={action}>
            {copy.opinion.close}
          </button>
        </div>
      ) : (
        // 시트가 화면보다 길어지면(작은 폰, 키보드가 올라왔을 때) 이 안쪽만 스크롤된다
        <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto px-5 pb-5 pt-2">
          <p className="text-sm leading-relaxed">{copy.opinion.desc}</p>

          <div role="radiogroup" aria-label={copy.opinion.scaleLabel} className="mt-4 grid grid-cols-5 gap-2">
            {FACES.map((face, i) => {
              const on = score === i + 1;
              return (
                <button
                  key={face}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={copy.opinion.scale[i]}
                  onClick={() => setScore(i + 1)}
                  className={`home-press grid min-h-[50px] cursor-pointer place-items-center rounded-xl border text-2xl leading-none ${
                    on ? "border-amber bg-amber/10" : "border-transparent bg-white/[0.07] hover:border-white/20"
                  }`}
                >
                  <span aria-hidden>{face}</span>
                </button>
              );
            })}
          </div>
          <div aria-hidden className="mt-2 flex justify-between text-sm">
            <span>{copy.opinion.low}</span>
            <span>{copy.opinion.high}</span>
          </div>

          <label className="mt-4 block">
            <span className="sr-only">{copy.opinion.placeholder}</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={OPINION_TEXT_MAX}
              rows={3}
              placeholder={copy.opinion.placeholder}
              className="block w-full resize-none rounded-xl border border-white/25 bg-transparent px-3 py-2.5 text-base leading-relaxed text-ink transition-colors duration-300 placeholder:text-ink-muted focus:border-amber/60"
            />
          </label>
          {/* 자유 글에 개인정보를 적지 않도록 안내한다 (설계 문서 화면 3 "의견 남기기", 구글폼의 안내와 같은 문구) */}
          <p className="mt-1.5 text-xs text-ink-muted">{copy.opinion.privacy}</p>

          <button type="button" onClick={submit} disabled={score === null || state === "sending"} className={`${action} mt-4 shrink-0`}>
            {state === "sending" ? copy.opinion.sending : copy.opinion.submit}
          </button>

          {state === "failed" && (
            <p role="alert" className="mt-3 text-center text-sm text-ink">
              {copy.opinion.failed}{" "}
              <a href={OPINION_FORM_URL} target="_blank" rel="noopener noreferrer" onClick={(e) => openExternal(e, OPINION_FORM_URL)} className="underline underline-offset-4 hover:text-amber-soft">
                {copy.opinion.openForm}
              </a>
            </p>
          )}

          <p className="mt-4 text-center text-sm text-ink">{copy.opinion.note}</p>
        </div>
      )}
    </div>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** 열 때마다 바뀌는 값. 바뀌면 빈 폼으로 시작한다 (닫았다 다시 열면 쓰던 내용이 남지 않는다) */
  session: number;
};

// 서비스 의견 남기기 시트 (v1 시안, 폰과 좁은 화면). 화면 아래에서 올라오고, 닫을 때는 들어온 길로 나간다.
// 손잡이와 제목 줄을 잡고 끌어내려 닫을 수 있다. 끄는 동안에는 손가락을 그대로 따라오고, 놓으면 제자리로 돌아가거나 닫힌다.
// 넓은 화면(1024px~)에서는 시트를 쓰지 않고, 결과 화면의 "서비스 의견 남기기" 자리에서 폼이 그대로 펼쳐진다 (Result).
//
// 브라우저의 <dialog>를 그릇으로 써서 Esc로 닫기, 뒤 화면 막기, 창 안에 초점 가두기를 브라우저에 맡긴다.
// dialog 자체는 화면 전체를 덮는 투명한 틀이고, 그 안의 어두운 막과 시트가 따로 움직인다.
export default function OpinionDialog({ open, onClose, session }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; startY: number; startT: number; y: number } | null>(null);
  const [entered, setEntered] = useState(false); // 그려진 뒤 한 프레임이 지났는지 (들어오는 움직임의 출발점을 만들려고)
  const titleId = useId();
  const shown = open && entered;

  // 열릴 때: 먼저 그려 놓고 다음 프레임에 들어오는 움직임을 시작한다. 닫힐 때: 나가는 움직임이 끝난 뒤에 dialog를 닫는다
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      if (!el.open) el.showModal();
      const id = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(id);
    }
    if (!el.open) return;
    const t = window.setTimeout(() => {
      setEntered(false);
      el.close(); // 브라우저가 열었던 버튼으로 초점을 돌려준다
    }, CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  const onGrabDown = (e: PointerEvent<HTMLDivElement>) => {
    // 이미 끄는 중이면 다른 손가락은 무시한다. 닫기 버튼을 누른 것도 끌기가 아니다
    if (drag.current || (e.target as HTMLElement).closest("button")) return;
    drag.current = { id: e.pointerId, startY: e.clientY, startT: performance.now(), y: 0 };
    e.currentTarget.setPointerCapture(e.pointerId); // 손가락이 손잡이 밖으로 나가도 계속 따라온다
    if (panel.current) panel.current.style.transition = "none";
    if (scrim.current) scrim.current.style.transition = "none";
  };

  const onGrabMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const el = panel.current;
    if (!d || !el || e.pointerId !== d.id) return;
    const dy = e.clientY - d.startY;
    // 아래로는 그대로 따라오고, 위로는 갈수록 덜 움직인다(벽처럼 막지 않고 저항을 준다)
    d.y = dy >= 0 ? dy : -Math.sqrt(-dy) * 2;
    el.style.transform = `translateY(${d.y}px)`;
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, 1 - Math.max(0, d.y) / el.offsetHeight));
  };

  const onGrabEnd = (e: PointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    const speed = d.y / Math.max(1, performance.now() - d.startT);
    // 직접 준 값을 걷어 내면, 지금 자리에서 전환이 이어받아 제자리로 돌아가거나 아래로 나간다
    if (panel.current) {
      panel.current.style.transition = "";
      panel.current.style.transform = "";
    }
    if (scrim.current) {
      scrim.current.style.transition = "";
      scrim.current.style.opacity = "";
    }
    if (!cancelled && (d.y >= DISMISS_PX || (d.y > 32 && speed > FLICK))) onClose();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Esc: 바로 사라지지 않고 나가는 움직임을 거쳐 닫히게 한다
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // 브라우저가 직접 닫은 경우(Esc를 연달아 누름 등)에도 부모의 상태를 맞춘다
      onClose={() => {
        setEntered(false);
        if (open) onClose();
      }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 text-ink backdrop:bg-transparent"
    >
      {/* 어두운 막: 누르면 닫는다. 시트와 같은 시간·곡선으로 움직여서 한 덩어리로 읽힌다 */}
      <div ref={scrim} aria-hidden onClick={onClose} data-open={shown} className="home-scrim absolute inset-0 bg-black/60" />

      <div
        ref={panel}
        data-open={shown}
        className="home-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[92%] w-full max-w-[560px] flex-col rounded-t-3xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:border-x"
      >
        <OpinionFields
          key={session}
          onClose={onClose}
          titleId={titleId}
          // 잡는 곳: 손잡이와 제목 줄. 아래의 폼은 스크롤해야 해서 끌기에 쓰지 않는다
          handle={<span aria-hidden className="mx-auto mt-2.5 block h-1 w-9 rounded-full bg-white/20" />}
          grab={{ onPointerDown: onGrabDown, onPointerMove: onGrabMove, onPointerUp: (e) => onGrabEnd(e), onPointerCancel: (e) => onGrabEnd(e, true) }}
        />
      </div>
    </dialog>
  );
}
