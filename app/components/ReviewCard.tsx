"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { X } from "lucide-react";
import { copy } from "@/content/copy";
import type { CommentResult } from "@/lib/client/api";
import { readPalette } from "@/lib/client/posterPalette";
import { tmdbImage } from "@/lib/client/tmdb";
import type { Watched } from "@/lib/client/watched";
import { COMMENT_MAX, COMMENT_MIN, type CommentMood } from "@/types/api";

export type AfterMood = CommentMood | "not_yet";

type Props = {
  movie: Watched;
  /** 카드가 처음 보일 때 한 번 (GA review_prompt_shown) */
  onShown: () => void;
  /** 다 끝났을 때 (GA review_submit). 고른 표정을 넘긴다. 감사 문구를 잠깐 보여 준 뒤 부른다 */
  onAnswer: (mood: AfterMood) => void;
  /** 한줄평 남기기. 보내고 결과를 받는다 */
  onComment: (mood: CommentMood, body: string) => Promise<CommentResult>;
  /** 표정을 고르기 전에 X로 닫았을 때. 같은 영화는 다시 묻지 않는다 */
  onClose: () => void;
};

// ask = 표정 고르기 → write = 한줄평(선택) → done = 감사 문구 뒤 닫힘
type Phase = "ask" | "write" | "done";

// 표정 세 개 (FaceIcon과 같은 선 굵기·둥근 끝). 색은 글자색을 따라간다
const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;
const eyes = (
  <>
    <circle cx={8} cy={9} r={1.6} fill="currentColor" />
    <circle cx={16} cy={9} r={1.6} fill="currentColor" />
  </>
);
const FACE = {
  bad: <path d="M8 17C10.6667 14.6667 13.3333 14.6667 16 17" {...line} />,
  okay: <path d="M8.5 15.5H15.5" {...line} />,
  good: <path d="M7.5 14C10.5 17.5 13.5 17.5 16.5 14" {...line} />,
} as const;

/** 표정 그림. 결과 화면의 한줄평 줄에도 같은 그림을 쓴다 */
export function MoodFace({ mood, size = 24, label }: { mood: CommentMood; size?: number; label?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {eyes}
      {FACE[mood]}
    </svg>
  );
}

const SHOW_THANKS_MS = 1800;

// 움직임 값은 서비스에 이미 있는 효과들의 평균 (12/3)
// - 들어옴 440ms: 떠오름 700·감사 화면 400·OTT 자리잡기 220·시트 700·화면 전환 300·안내 문구 550·말풍선 160의 평균. 곡선은 대부분이 쓰는 --home-ease-linger
// - 나감 240ms: 시트 400·말풍선 120·화면 나감 150·OTT 접힘 165·카드 빠짐 357의 평균. 곡선은 나가는 효과가 모두 쓰는 --home-ease-exit
const ENTER_MS = 440;
const EXIT_MS = 240;
const EASE_EXIT = "cubic-bezier(0.8, 0, 0.8, 0)"; // home.css의 --home-ease-exit와 같은 값

// 본 뒤 만족도 카드 (12/3 태오). 첫 화면의 칩 아래에 한 번 뜬다. 어떤 답이든 한 번 누르면 끝난다
export default function ReviewCard({
  movie,
  onShown,
  onAnswer,
  onComment,
  onClose,
}: Props) {
  const [phase, setPhase] = useState<Phase>("ask");
  const [mood, setMood] = useState<CommentMood | null>(null);
  const [doneText, setDoneText] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const ids = useId();
  const card = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const shown = useRef(false);
  // 포스터에서 읽은 빛 색 세 개. undefined = 아직 읽는 중, null = 못 읽음(기본 호박색 빛)
  const [palette, setPalette] = useState<string[] | null | undefined>(
    movie.poster ? undefined : null,
  );
  useEffect(() => {
    if (!movie.poster) return;
    let alive = true;
    readPalette(movie.poster).then((p) => alive && setPalette(p));
    return () => {
      alive = false;
    };
  }, [movie.poster]);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    onShown();
  }, [onShown]);

  // 나갈 때: 살짝 내려가며 흐려진 뒤 닫는다. 떠오름 애니메이션이 투명도를 붙잡고 있어서 CSS transition 대신 element.animate로 덮는다
  const leave = (done: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    const el = card.current;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!el?.animate) return done();
    const out = el.animate(
      [
        { opacity: 1, translate: "0 0" },
        { opacity: 0, translate: reduce ? "0 0" : "0 8px" },
      ],
      { duration: EXIT_MS, easing: EASE_EXIT, fill: "forwards" },
    );
    out.onfinish = done;
    out.oncancel = done;
  };

  // 감사 문구를 잠깐 보여 준 뒤 닫는다
  const finish = (m: AfterMood, thanks: string) => {
    setPhase("done");
    setDoneText(thanks);
    window.setTimeout(() => leave(() => onAnswer(m)), SHOW_THANKS_MS);
  };
  const thanksOf = (m: AfterMood) => (m === "bad" ? copy.review.thanksBad : m === "good" ? copy.review.thanksGood : copy.review.thanks);

  // 표정을 고르면 한줄평 칸이 펼쳐진다. 아직 안 봤어요는 바로 끝난다
  const choose = (m: AfterMood) => {
    if (phase !== "ask") return;
    if (m === "not_yet") return finish(m, thanksOf(m));
    setMood(m);
    setPhase("write");
  };
  useEffect(() => {
    if (phase === "write") input.current?.focus({ preventScroll: true });
  }, [phase]);

  const skip = () => mood && phase === "write" && finish(mood, thanksOf(mood));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!mood || phase !== "write" || sending || text.trim().length < COMMENT_MIN) return;
    setSending(true);
    setError("");
    const r = await onComment(mood, text);
    setSending(false);
    if (r.ok) return finish(mood, r.status === "held" ? copy.review.commentHeld : copy.review.commentShown);
    setError(copy.review.commentError[r.error]);
    input.current?.focus({ preventScroll: true });
  };

  const done = phase === "done";

  return (
    <div
      ref={card}
      className="home-rise relative mx-4 mt-6 lg:mx-auto lg:w-full lg:max-w-[440px]"
      style={
        {
          "--rise-dur": `${ENTER_MS}ms`,
          "--g1": palette?.[0] ?? "var(--color-amber)",
          "--g2": palette?.[1] ?? "var(--color-ember)",
          "--g3": palette?.[2] ?? "var(--color-amber-soft)",
        } as CSSProperties
      }
    >
      {/* 카드 테두리 선을 기준으로 포스터 색 세 개가 햇빛처럼 일렁인다. 색을 읽은 뒤에 천천히 켜진다
          - 선은 카드 밑에, 번짐은 카드 위에 둔다(번짐이 카드 밑에 있으면 카드 바탕에 가려 테두리에서 밝기가 끊긴다) */}
      <span
        aria-hidden
        data-testid="review-glow"
        className="home-review-glow"
        data-on={palette !== undefined ? "" : undefined}
      >
        <span className="home-review-ring">
          <span />
        </span>
      </span>
      <section
        aria-label={copy.review.label}
        className="relative rounded-2xl border border-white/12 bg-surface/80 p-4 backdrop-blur-md"
      >
        <div className="flex items-start gap-3">
          {movie.poster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tmdbImage(movie.poster, "w92")}
              alt=""
              width={40}
              height={60}
              className="h-[60px] w-10 shrink-0 rounded-md object-cover"
            />
          ) : (
            <span
              aria-hidden
              className="h-[60px] w-10 shrink-0 rounded-md bg-white/10"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-muted">{copy.review.label}</p>
            <p className="mt-0.5 truncate text-sm font-bold text-ink">
              {movie.title}
            </p>
            {/* 답한 뒤에는 질문 자리에 감사 문구가 서서히 나타난다 */}
            <p
              key={done ? "thanks" : "question"}
              role={done ? "status" : undefined}
              className={`mt-1 flex items-center gap-1.5 text-sm leading-5 text-ink ${done ? "home-fade-in" : ""}`}
              style={done ? { animationDuration: `${ENTER_MS}ms` } : undefined}
            >
              {/* 한줄평을 쓰는 동안 고른 표정을 질문 옆에 남겨 둔다 */}
              {phase === "write" && mood && (
                <span className="shrink-0 text-amber-soft">
                  <MoodFace mood={mood} size={18} label={copy.result.audienceMood[mood]} />
                </span>
              )}
              <span>{done ? doneText : copy.review.question}</span>
            </p>
          </div>
          {/* 표정을 고르기 전에는 닫기, 한줄평을 쓰는 중에는 건너뛰기와 같다(고른 표정은 버리지 않는다) */}
          <button
            type="button"
            onClick={() => (phase === "write" ? skip() : leave(onClose))}
            aria-label={phase === "write" ? copy.review.commentSkip : copy.review.close}
            inert={done}
            className={`home-press -mr-2 -mt-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink ${done ? "opacity-0" : ""}`}
            style={{ transitionDuration: done ? `${EXIT_MS}ms` : undefined }}
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        {/* 표정을 고르면 고르기 버튼은 흐려지며 접힌다(카드 높이가 뚝 줄지 않게) */}
        <div
          inert={phase !== "ask"}
          className={`grid transition-[grid-template-rows,opacity] motion-reduce:transition-[opacity] ${phase !== "ask" ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}
          style={{
            transitionDuration: `${EXIT_MS}ms`,
            transitionTimingFunction: EASE_EXIT,
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <div
              role="group"
              aria-label={copy.review.question}
              className="mt-3 grid grid-cols-3 gap-2"
            >
              {copy.review.choices.map((c) => (
                <button
                  key={c.mood}
                  type="button"
                  onClick={() => choose(c.mood as AfterMood)}
                  className="home-press flex min-h-[64px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-transparent bg-white/[0.07] text-xs text-ink hover:border-amber/50 hover:text-amber-soft"
                >
                  <MoodFace mood={c.mood as CommentMood} />
                  {c.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => choose("not_yet")}
              className="home-press mt-2 min-h-11 w-full cursor-pointer rounded-xl text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
            >
              {copy.review.notYet}
            </button>
          </div>
        </div>

        {/* 한줄평(선택). 표정을 고르면 펼쳐지고, 끝나면 흐려지며 접힌다 */}
        <div
          inert={phase !== "write"}
          className={`grid transition-[grid-template-rows,opacity] motion-reduce:transition-[opacity] ${phase === "write" ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"}`}
          style={{
            transitionDuration: `${phase === "write" ? ENTER_MS : EXIT_MS}ms`,
            transitionTimingFunction: phase === "write" ? "var(--home-ease-linger)" : EASE_EXIT,
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
              <label htmlFor={`${ids}-in`} className="text-xs text-ink-muted">
                {copy.review.commentLabel}
              </label>
              <div className="relative">
                <input
                  ref={input}
                  id={`${ids}-in`}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (error) setError("");
                  }}
                  maxLength={COMMENT_MAX}
                  placeholder={copy.review.commentPlaceholder}
                  autoComplete="off"
                  enterKeyHint="send"
                  aria-describedby={`${ids}-note${error ? ` ${ids}-err` : ""}`}
                  aria-invalid={error ? true : undefined}
                  className="min-h-11 w-full rounded-xl border border-white/12 bg-white/[0.07] py-2 pl-3 pr-14 text-sm text-ink outline-none placeholder:text-ink-muted/70 focus:border-amber/60"
                />
                <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs tabular-nums text-ink-muted">
                  {text.length}/{COMMENT_MAX}
                </span>
              </div>
              <p id={`${ids}-note`} className="text-xs leading-4 text-ink-muted">
                {copy.review.commentNotice}
              </p>
              {error && (
                <p id={`${ids}-err`} role="alert" className="text-xs leading-4 text-amber-soft">
                  {error}
                </p>
              )}
              <div className="mt-1 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={skip}
                  className="home-press min-h-11 cursor-pointer rounded-xl text-xs text-ink-muted hover:text-ink"
                >
                  {copy.review.commentSkip}
                </button>
                <button
                  type="submit"
                  disabled={sending || text.trim().length < COMMENT_MIN}
                  className="home-press min-h-11 cursor-pointer rounded-xl bg-amber text-xs font-bold text-black hover:bg-amber-soft disabled:cursor-default disabled:bg-white/[0.07] disabled:text-ink-muted"
                >
                  {sending ? copy.review.commentSending : copy.review.commentSend}
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
      <span
        aria-hidden
        className="home-review-glow home-review-halo"
        data-on={palette !== undefined ? "" : undefined}
      >
        <span>
          <span />
        </span>
        <span>
          <span />
        </span>
      </span>
    </div>
  );
}
