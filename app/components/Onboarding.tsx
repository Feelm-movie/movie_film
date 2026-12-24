"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { copy } from "@/content/copy";
import {
  setProfileProperty,
  track,
  type AgeGroup,
  type Gender,
} from "@/lib/client/analytics";
import Orb, { type OrbState } from "./Orb";
import "@/app/fonts/record/record.css"; // 기록 글씨
import "./onboarding.css";

// 처음 온 사람에게 첫 질문(FirstAsk)보다 먼저 나오는 온보딩.
// 12/23 태오: 직접 눌러 보며 익히는 방식은 피로하다. 손대지 않아도 저절로 흘러가는 짧은 영상처럼 보여 주되,
// 실제 화면을 찍은 것이 아니라 앱의 흐름을 따로 모션으로 그린다. 영상 파일이 아니라 코드로 그려서 어느 화면 크기에서도 선명하다.
// 1) 한 줄이 타자 치듯 적히고 오브로 날아간다 → 2) 방향과 결을 묻고, 손가락 표시가 하나씩 고른다 → 3) 카드 5장이 펼쳐졌다가 1장만 남는다
// → 4) 그 카드 옆으로 종이가 올라오며 글자가 찍힌다. 네 장면은 저절로 넘어가고, 화면을 누르면 다음 장면으로 바로 간다.
// 5) 마지막으로 나이대와 성별만 고른다(12/22 태오). 여기서만 멈춰 기다린다. 말하기 싫으면 위의 건너뛰기로 지나간다.
// 한 장면 안의 박자는 CSS 지연 시간(--d, --t)으로 맞춘다(onboarding.css). 여기서는 장면 길이와 오브 상태만 다룬다.
type Scene = 1 | 2 | 3 | 4 | 5;

const LAST = 5;
// 장면 길이. 진행 막대가 차오르는 시간도 같은 값을 쓴다
const LENGTH: Record<1 | 2 | 3 | 4, number> = {
  1: 3000,
  2: 4700,
  3: 3700,
  4: 3500,
};
// 장면마다 오브 상태가 바뀌는 때. 말이 오브에 닿으면 빨라지고, 답할 때 느려진다
const ORB_AT: Record<Scene, [number, OrbState][]> = {
  1: [
    [0, "idle"],
    [2450, "thinking"],
  ],
  2: [
    [0, "speaking"],
    [2050, "thinking"],
    [2500, "speaking"],
    [4250, "thinking"],
  ],
  3: [
    [0, "thinking"],
    [2100, "idle"],
  ],
  4: [[0, "idle"]],
  5: [[0, "idle"]],
};
const LEAVE = 220; // 장면이 나가는 시간. 들어오는 시간(500~700ms)보다 짧다
const HANDOFF = 520; // 닫을 때 오브가 첫 화면 오브 자리까지 날아가는 시간
const ms = (n: number) => ({ "--d": `${n}ms` }) as CSSProperties;

/** 글자가 하나씩 찍히는 문장. 자리는 처음부터 다 잡아 두어, 찍히는 동안 줄이 밀리지 않는다 */
function Typed({
  text,
  start,
  step,
}: {
  text: string;
  start: number;
  step: number;
}) {
  return (
    <span className="onb-typed">
      {[...text].map((ch, i) => (
        <span key={i} style={ms(start + i * step)}>
          {ch}
        </span>
      ))}
    </span>
  );
}

const noSubscribe = () => () => {}; // document.body는 바뀌지 않아 지켜볼 것이 없다

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const o = copy.ott.onboard;
  const [scene, setScene] = useState<Scene>(1);
  const [leaving, setLeaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [orb, setOrb] = useState<OrbState>("idle");
  const [age, setAge] = useState<AgeGroup | null>(null);
  const [gender, setGender] = useState<Gender | null>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, t: number) =>
    timers.current.push(window.setTimeout(fn, t));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // 측정: 다섯 장면 중 어디까지 보는지
  useEffect(() => {
    track("onboarding_view", { step: scene });
  }, [scene]);

  // 다음 장면으로. 3 → 4는 남은 카드 한 장이 그대로 이어지므로 화면을 비우지 않는다
  const next = () => {
    if (leaving || closing || scene === LAST) return;
    const to = (scene + 1) as Scene;
    if (scene === 3) {
      setScene(to);
      return;
    }
    setLeaving(true);
    later(() => {
      setScene(to);
      setLeaving(false);
    }, LEAVE);
  };
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });

  // 재생: 장면이 바뀔 때마다 오브 상태와 다음 장면을 예약한다. 눌러서 먼저 넘어가면 남은 예약은 지운다
  useEffect(() => {
    const ids = ORB_AT[scene].map(([at, state]) =>
      window.setTimeout(() => setOrb(state), at),
    );
    if (scene !== LAST)
      ids.push(window.setTimeout(() => nextRef.current(), LENGTH[scene]));
    return () => ids.forEach(clearTimeout);
  }, [scene]);

  // 오브 이어 주기: 온보딩을 닫으면 오브가 첫 질문 화면의 오브 자리로 날아가 그대로 이어진다.
  // 그동안 첫 화면 오브는 숨겨 두고(body.onb-active), 도착하면 바꿔 끼운다. 장면 글자와 바탕은 그보다 먼저(220ms) 빠진다
  useEffect(() => {
    document.body.classList.add("onb-active");
    return () => document.body.classList.remove("onb-active");
  }, []);

  const close = (how: "skip" | "done") => {
    if (closing) return;
    setClosing(true);
    if (how === "skip") track("onboarding_skip", { step: scene });
    else {
      if (age && gender) {
        setProfileProperty(age, gender);
        track("onboarding_profile", { age_group: age, gender });
      }
      track("onboarding_done");
    }
    const me = orbRef.current;
    const target = [...document.querySelectorAll<HTMLElement>(".orb")].find(
      (el) => !el.closest(".onb"),
    );
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (me && target && !reduce) {
      const a = me.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      me.style.transition = "transform 0.52s cubic-bezier(0.77, 0, 0.175, 1)";
      me.style.transform = `translate(${dx}px, ${dy}px) scale(${b.width / me.offsetWidth})`;
    }
    later(onDone, reduce ? LEAVE : HANDOFF);
  };

  // 첫 화면 안쪽은 움직임(transform) 때문에 fixed가 화면 전체를 덮지 못해서, body 바로 아래에 그린다
  const host = useSyncExternalStore<HTMLElement | null>(noSubscribe, () => document.body, () => null); // 서버에서는 body가 없어 그리지 않는다
  if (!host) return null;

  // 2장면에서 보여 주는 칩은 실제 화면의 문구를 그대로 쓴다. 문구를 고치면 여기도 같이 바뀐다
  const asks = [
    {
      question: copy.direction.question,
      chips: Object.values(copy.direction.labels.tired),
    },
    {
      question: copy.direction.mood.question,
      chips: [
        copy.direction.mood.labels.calm,
        copy.direction.mood.labels.cheerful,
        copy.direction.mood.labels.warm,
      ],
    },
  ];

  return createPortal(
    <div
      className={`onb ${closing ? "onb-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={o.label}
    >
      <header className="onb-top">
        {/* 온보딩에서는 폰에서도 로고를 보여 준다. 쓰기 시작하면 폰에서는 로고가 없다(12/21 태오 결정) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo/feelm-symbol.svg"
          width={180}
          height={230}
          alt="Feelm"
          draggable={false}
          className="onb-logo"
        />
        <ol className="onb-steps" aria-label={o.stepsLabel}>
          {o.steps.map((s, i) => (
            <li
              key={s}
              className={i + 1 < scene ? "done" : i + 1 === scene ? "now" : ""}
              style={
                { "--len": `${LENGTH[(i + 1) as 1] ?? 600}ms` } as CSSProperties
              }
              aria-current={i + 1 === scene ? "step" : undefined}
            >
              <span className="sr-only">{s}</span>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="onb-skip home-press"
          onClick={() => close("skip")}
        >
          {o.skip}
        </button>
      </header>

      <h2
        key={`cap-${scene}`}
        aria-live="polite"
        className={`onb-title onb-in ${leaving ? "onb-leave" : ""}`}
        style={ms(60)}
      >
        {o.titles[scene - 1]}
      </h2>

      <div className={`onb-orb onb-orb-${scene}`} ref={orbRef}>
        <Orb size={120} state={orb} />
        {scene === 1 && <span className="onb-ripple" style={ms(2450)} />}
        {scene === 2 && (
          <>
            <span className="onb-ripple" style={ms(2050)} />
            <span className="onb-ripple" style={ms(4250)} />
          </>
        )}
      </div>

      <main
        className={`onb-scene ${leaving ? "onb-leave" : ""}`}
        key={scene === 4 ? 3 : scene}
      >
        {/* 저절로 흘러가는 네 장면. 그림이라 스크린리더에는 위의 제목만 읽어 준다. 아무 데나 누르면 다음 장면으로 간다 */}
        {scene !== LAST && (
          <div aria-hidden className="onb-film">
            {scene === 1 && (
              <div className="onb-line">
                <Typed text={o.filmLine} start={650} step={95} />
                <span className="onb-send">
                  <span className="onb-tap" style={ms(1950)} />
                </span>
              </div>
            )}

            {scene === 2 &&
              asks.map((ask, g) => (
                <div
                  key={ask.question}
                  className="onb-ask"
                  style={{ "--g": `${g * 2300}ms` } as CSSProperties}
                >
                  <p className="onb-ask-q">{ask.question}</p>
                  {ask.chips.map((c, i) => (
                    <span
                      key={c}
                      className={`onb-wish ${i === 0 ? "onb-wish-on" : "onb-wish-off"}`}
                      style={{ "--i": i } as CSSProperties}
                    >
                      {c}
                      {i === 0 && <span className="onb-tap" />}
                    </span>
                  ))}
                </div>
              ))}

            {(scene === 3 || scene === 4) && (
              <div className={`onb-stage ${scene === 4 ? "onb-kept" : ""}`}>
                <div className="onb-fan">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`onb-card onb-card-${i} ${i === 2 ? "onb-keep" : "onb-out"}`}
                      style={{ "--i": i, "--k": i - 2 } as CSSProperties}
                    >
                      <div className="onb-card-face">
                        {i === 2 && (
                          <>
                            <span className="onb-card-shine" />
                            <span className="onb-card-tag">{o.filmPick}</span>
                            <span className="onb-card-wish">
                              {o.filmCard}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="onb-card-back" />
                    </div>
                  ))}
                </div>
                {scene === 4 && (
                  <div className="onb-paper">
                    <span className="onb-paper-date">{o.filmDate}</span>
                    <Typed text={o.filmNote} start={750} step={75} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {scene !== LAST && (
          <button
            type="button"
            className="onb-next"
            aria-label={o.next}
            onClick={next}
          />
        )}

        {scene === 5 && (
          <section className="onb-s4">
            <p className="onb-hint onb-s4-hint onb-in" style={ms(220)}>
              {o.s4Hint}
            </p>
            <div
              className="onb-pick onb-in"
              style={ms(360)}
              role="radiogroup"
              aria-label={o.s4Age}
            >
              <span className="onb-pick-label" aria-hidden>
                {o.s4Age}
              </span>
              <div className="onb-pick-row onb-pick-5">
                {o.s4Ages.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={age === a.id}
                    className={`onb-opt home-press ${age === a.id ? "onb-opt-on" : ""}`}
                    onClick={() => setAge(a.id as AgeGroup)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
            <div
              className="onb-pick onb-in"
              style={ms(480)}
              role="radiogroup"
              aria-label={o.s4Gender}
            >
              <span className="onb-pick-label" aria-hidden>
                {o.s4Gender}
              </span>
              <div className="onb-pick-row onb-pick-3">
                {o.s4Genders.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={gender === g.id}
                    className={`onb-opt home-press ${gender === g.id ? "onb-opt-on" : ""}`}
                    onClick={() => setGender(g.id as Gender)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="onb-start onb-in home-press"
              style={ms(600)}
              onClick={() => close("done")}
              disabled={!age || !gender}
            >
              {o.start}
            </button>
          </section>
        )}
      </main>
    </div>,
    host,
  );
}
