"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { copy } from "@/content/copy";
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
const line = { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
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

// 본 뒤 만족도 카드 (12/3 태오). 첫 화면의 칩 아래에 한 번 뜬다. 어떤 답이든 한 번 누르면 끝난다
export default function ReviewCard({ movie, onShown, onAnswer, onClose }: Props) {
  const [answered, setAnswered] = useState<AfterMood | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    onShown();
  }, [onShown]);

  const answer = (mood: AfterMood) => {
    if (answered) return;
    setAnswered(mood);
    window.setTimeout(() => onAnswer(mood), SHOW_THANKS_MS);
  };

  return (
    <section aria-label={copy.review.label} className="home-fade-in mx-4 mt-6 rounded-2xl border border-white/12 bg-surface/80 p-4 backdrop-blur-md lg:mx-auto lg:w-full lg:max-w-[440px]">
      <div className="flex items-start gap-3">
        {movie.poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={tmdbImage(movie.poster, "w92")} alt="" width={40} height={60} className="h-[60px] w-10 shrink-0 rounded-md object-cover" />
        ) : (
          <span aria-hidden className="h-[60px] w-10 shrink-0 rounded-md bg-white/10" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-muted">{copy.review.label}</p>
          <p className="mt-0.5 truncate text-sm font-bold text-ink">{movie.title}</p>
          <p role={answered ? "status" : undefined} className="mt-1 text-sm leading-5 text-ink">
            {answered ? (answered === "bad" ? copy.review.thanksBad : copy.review.thanks) : copy.review.question}
          </p>
        </div>
        {!answered && (
          <button type="button" onClick={onClose} aria-label={copy.review.close} className="home-press -mr-2 -mt-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-muted hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        )}
      </div>

      {!answered && (
        <>
          <div role="group" aria-label={copy.review.question} className="mt-3 grid grid-cols-3 gap-2">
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
          <button type="button" onClick={() => answer("not_yet")} className="home-press mt-2 min-h-11 w-full cursor-pointer rounded-xl text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline">
            {copy.review.notYet}
          </button>
        </>
      )}
    </section>
  );
}
