"use client";

import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import type { OttId } from "@/types/api";
import { copy } from "@/content/copy";
import { OTT_IDS } from "./OttPicker";
import { OTT_LOGO } from "./ottLogos";
import { useState } from "react";
import Onboarding from "./Onboarding";
import "./home.css";

// 느긋하게 떠오르는 박자 (11/30 태오 시안: "너무 빨리 떠오른다, 조금 더 여유 있게").
// 한 덩이가 떠오르는 시간은 1.1초(다른 화면은 0.7초)이고, 처음부터 끝까지 고르게 떠오르는 완만한 곡선을 쓴다.
// 이 화면과, 여기서 넘어간 직후의 첫 화면(HomeShell)이 같이 쓴다
const SOFT_DUR = "1.1s";
const SOFT_EASE = "cubic-bezier(0.3, 0.7, 0.3, 1)";
/** 느긋한 박자로 떠오르게 하는 값. home.css의 .home-rise가 읽는다 */
export const softRise = (delaySec: number) =>
  ({
    "--rise-delay": `${delaySec}s`,
    "--rise-dur": SOFT_DUR,
    "--rise-ease": SOFT_EASE,
  }) as CSSProperties;

type Props = {
  /** 지금까지 고른 OTT */
  picked: OttId[];
  onToggle: (id: OttId) => void;
  /** "다 골랐어요" 또는 "상관없어요"를 눌렀을 때. 첫 화면(한 줄 적기)으로 넘어간다 */
  onDone: () => void;
};

// 질문 하나짜리 첫 화면 (11/30 태오 비교 시안 /v1/first). 내 OTT를 한 번도 고른 적 없는 사람에게만, 첫 화면보다 먼저 나온다.
// 첫 화면에서는 "어디서 보세요?" 칩 줄을 놓치는 사람이 많고, 펼쳐진 칩 줄이 입력창을 아래로 밀어서 여기로 떼어 냈다.
// 사용법을 설명하지 않는다. 질문 하나만 묻고, "상관없어요"로 바로 넘어갈 수 있다. 첫 화면에는 "내 OTT: ○○ ✎" 한 줄이 남아 나중에 바꿀 수 있다.
// 제목 → 안내 → 로고 칩 → 버튼 → 맨 아래 한 줄이 차례로 떠오른다. 마지막 줄까지 약 2.4초.
// 로고 칩은 결과 화면 "보러 가기"와 같은 크기의 흰 알약(76×40)이다
export default function FirstAsk({ picked, onToggle, onDone }: Props) {
  const some = picked.length > 0;
  // 처음 온 사람에게는 세 장면짜리 온보딩을 먼저 덮어 보여 준다(12/21 시안). 닫으면 이 질문 화면이 남는다
  const [intro, setIntro] = useState(true);
  return (
    <div className="flex flex-1 flex-col items-center px-6 pb-6 text-center">
      {intro && <Onboarding onDone={() => setIntro(false)} />}
      {/* 온보딩이 닫힌 뒤에 그려야 제목부터 차례로 떠오르는 모습이 보인다(뒤에서 미리 다 떠올라 있으면 정적으로 넘어간다) */}
      {!intro && (
        <>
          <h1
            className="home-rise mt-4 font-serif text-xl leading-7"
            style={softRise(0.165)}
          >
            {copy.ott.question}
          </h1>
          <p
            className="home-rise mt-3 whitespace-pre-line text-sm leading-5 text-ink-muted"
            style={softRise(0.44)}
          >
            {copy.ott.firstGuide}
          </p>

          <div
            role="group"
            aria-label={copy.ott.question}
            className="home-rise mt-8 grid grid-cols-3 gap-x-3 gap-y-2"
            style={softRise(0.77)}
          >
            {OTT_IDS.map((id) => {
              const on = picked.includes(id);
              const logo = OTT_LOGO[id];
              return (
                // 누르는 칸은 48px이라 손가락으로 누르기 쉽다. 화면 읽기 프로그램에는 OTT 이름으로 읽힌다
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  aria-label={copy.ott.names[id]}
                  onClick={() => onToggle(id)}
                  className="home-press relative grid min-h-12 cursor-pointer place-items-center rounded-full px-1"
                >
                  {/* 선택 상태는 색만으로 구분하지 않는다: 앰버 테두리 + 오른쪽 위 체크 배지 (첫 화면의 OTT 칩과 같은 방식) */}
                  <span
                    className={`grid h-10 w-[76px] place-items-center rounded-full bg-white px-2.5 transition-[box-shadow,opacity] duration-200 ${
                      on
                        ? "shadow-[0_0_0_2px_var(--color-bg),0_0_0_4px_var(--color-amber)]"
                        : "opacity-80 hover:opacity-100"
                    }`}
                  >
                    {/* 디즈니+만 위쪽 아치 때문에 가운데에 두면 아래로 처져 보여서 살짝 올린다 */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={logo.src}
                      alt=""
                      draggable={false}
                      style={{ width: logo.w }}
                      className={`h-auto max-w-none shrink-0 ${id === "disney" ? "-translate-y-[2px]" : ""}`}
                    />
                  </span>
                  {on && (
                    <span
                      aria-hidden
                      className="absolute right-0 top-0 grid size-[18px] place-items-center rounded-full bg-amber text-black transition-[scale,opacity] duration-150 ease-out starting:scale-50 starting:opacity-0 motion-reduce:transition-none"
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* 하나라도 고르면 주 버튼("다 골랐어요"), 안 골랐으면 옅은 버튼("상관없어요"). 자리와 크기는 같아서 고르는 동안 버튼이 움직이지 않는다 */}
          <button
            type="button"
            onClick={onDone}
            style={softRise(1.1)}
            className={`home-rise home-press mt-8 inline-flex min-h-12 min-w-[168px] cursor-pointer items-center justify-center rounded-full px-6 text-base font-semibold ${
              some
                ? "bg-amber text-black hover:bg-amber-soft"
                : "border border-white/15 text-ink hover:border-amber/50 hover:text-amber-soft"
            }`}
          >
            {some ? copy.ott.done : copy.ott.any}
          </button>
          <p
            className="home-rise mt-3 text-xs text-ink-muted"
            style={softRise(1.265)}
          >
            {copy.ott.firstLater}
          </p>
        </>
      )}
    </div>
  );
}
