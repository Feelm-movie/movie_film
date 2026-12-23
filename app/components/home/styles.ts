import type { CSSProperties } from "react";

// 첫 화면 흐름(HomeShell)의 여러 단계가 같이 쓰는 모양과 박자
const chipBase =
  "home-press flex min-h-11 shrink-0 cursor-pointer items-center rounded-full border px-3.5 text-sm";
const chipOff =
  "border-white/15 bg-surface/70 text-ink hover:border-amber/50 hover:text-amber-soft";
export const chip = `${chipBase} ${chipOff}`;
/** 떠오르기 시작을 늦추는 시간(초) */
export const delay = (s: number) =>
  ({ "--rise-delay": `${s}s` }) as CSSProperties;
