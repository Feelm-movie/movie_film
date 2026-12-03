"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import { copy } from "@/content/copy";
import { readPalette } from "@/lib/client/posterPalette";
import { tmdbImage } from "@/lib/client/tmdb";
import type { Watched } from "@/lib/client/watched";

export type AfterMood = "bad" | "okay" | "good" | "not_yet";

type Props = {
  movie: Watched;
  /** 카드가 처음 보일 때 한 번 (GA review_prompt_shown) */
  onShown: () => void;
  /** 답을 골랐을 때 (GA review_submit). 고른 뒤 감사 문구를 잠깐 보여 주고 닫힌다 */
  onAnswer: (mood: AfterMood) => void;
  /** X로 닫았을 때. 같은 영화는 다시 묻지 않는다 */
  onClose: () => void;
};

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
  onClose,
}: Props) {
  const [answered, setAnswered] = useState<AfterMood | null>(null);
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

  const answer = (mood: AfterMood) => {
    if (answered) return;
    setAnswered(mood);
    window.setTimeout(() => leave(() => onAnswer(mood)), SHOW_THANKS_MS);
  };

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
              key={answered ? "thanks" : "question"}
              role={answered ? "status" : undefined}
              className={`mt-1 text-sm leading-5 text-ink ${answered ? "home-fade-in" : ""}`}
              style={
                answered ? { animationDuration: `${ENTER_MS}ms` } : undefined
              }
            >
              {answered
                ? answered === "bad"
                  ? copy.review.thanksBad
                  : answered === "good"
                    ? copy.review.thanksGood
                    : copy.review.thanks
                : copy.review.question}
            </p>
          </div>
          <button
            type="button"
            onClick={() => leave(onClose)}
            aria-label={copy.review.close}
            inert={!!answered}
            className={`home-press -mr-2 -mt-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink ${answered ? "opacity-0" : ""}`}
            style={{
              transitionDuration: answered ? `${EXIT_MS}ms` : undefined,
            }}
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        {/* 답한 뒤 고르기 버튼은 흐려지며 접힌다(카드 높이가 뚝 줄지 않게) */}
        <div
          inert={!!answered}
          className={`grid transition-[grid-template-rows,opacity] motion-reduce:transition-[opacity] ${answered ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}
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
                  onClick={() => answer(c.mood as AfterMood)}
                  className="home-press flex min-h-[64px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-transparent bg-white/[0.07] text-xs text-ink hover:border-amber/50 hover:text-amber-soft"
                >
                  <svg viewBox="0 0 24 24" width={24} height={24} aria-hidden>
                    {eyes}
                    {FACE[c.mood as keyof typeof FACE]}
                  </svg>
                  {c.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => answer("not_yet")}
              className="home-press mt-2 min-h-11 w-full cursor-pointer rounded-xl text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
            >
              {copy.review.notYet}
            </button>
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
