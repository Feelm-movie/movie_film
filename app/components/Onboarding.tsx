"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { copy } from "@/content/copy";
import {
  setProfileProperty,
  track,
  type AgeGroup,
  type Gender,
} from "@/lib/client/analytics";
import Orb, { type OrbState } from "./Orb";
import "./onboarding.css";

// 처음 온 사람에게 첫 질문(FirstAsk)보다 먼저 나오는 세 장면짜리 온보딩 (12/21 시안).
// 1) 기분 칩을 누르면 글자가 오브로 날아가 빨려 들어간다 → 2) 오브 둘레에 방향 칩이 부채꼴로 펼쳐지고 하나를 누른다
// → 3) 오브에서 카드 5장이 부채처럼 나오고, 손가락이나 마우스로 기울일 수 있다. 4장이 뒤집혀 빠지고 1장이 남는다.
// 열림과 닫힘 모두 모션을 넣고, 닫힘은 열림보다 짧게 한다(태오 규칙 12/21). 움직임 줄이기 설정이면 옅게 바뀌기만 한다.
// 4) 마지막으로 나이대와 성별만 고른다(12/22 태오). 둘 다 골라야 시작 버튼이 켜지고, 말하기 싫으면 위의 건너뛰기로 지나간다.
type Scene = 1 | 2 | 3 | 4;
type Fly = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
  go: boolean;
};

const LEAVE = 220; // 장면이 나가는 시간. 들어오는 시간(500~700ms)보다 짧다
const HANDOFF = 520; // 닫을 때 오브가 첫 화면 오브 자리까지 날아가는 시간
const ms = (n: number) => ({ "--d": `${n}ms` }) as CSSProperties;

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const o = copy.ott.onboard;
  const [scene, setScene] = useState<Scene>(1);
  const [leaving, setLeaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [mood, setMood] = useState<string | null>(null);
  const [wish, setWish] = useState<string | null>(null);
  const [fly, setFly] = useState<Fly | null>(null);
  const [orb, setOrb] = useState<OrbState>("idle");
  const [dealt, setDealt] = useState(false);
  const [chosen, setChosen] = useState(false);
  const [age, setAge] = useState<AgeGroup | null>(null);
  const [gender, setGender] = useState<Gender | null>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const fanRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, t: number) =>
    timers.current.push(window.setTimeout(fn, t));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // 측정: 네 장면 중 어디까지 보는지
  useEffect(() => {
    track("onboarding_view", { step: scene });
  }, [scene]);

  const go = (next: Scene) => {
    setLeaving(true);
    later(() => {
      setScene(next);
      setLeaving(false);
    }, LEAVE);
  };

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

  // 1장면: 누른 칩의 글자가 오브 가운데로 날아가 작아지며 사라진다
  const pickMood = (label: string, el: HTMLElement) => {
    if (mood) return;
    setMood(label);
    const a = el.getBoundingClientRect();
    const b = orbRef.current!.getBoundingClientRect();
    setFly({
      text: label,
      x: a.left,
      y: a.top,
      w: a.width,
      h: a.height,
      dx: b.left + b.width / 2 - (a.left + a.width / 2),
      dy: b.top + b.height / 2 - (a.top + a.height / 2),
      go: false,
    });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setFly((f) => f && { ...f, go: true })),
    );
    later(() => setOrb("thinking"), 420);
    later(() => setFly(null), 700);
    later(() => go(2), 1300);
    later(() => setOrb("speaking"), 1300);
  };

  // 2장면: 방향을 고르면 나머지 칩이 흩어지고, 오브가 빠르게 돌며 고른다
  const pickWish = (label: string) => {
    if (wish) return;
    setWish(label);
    setOrb("thinking");
    later(() => go(3), 1100);
    later(() => setDealt(true), 1100 + LEAVE + 300);
    later(() => setChosen(true), 1100 + LEAVE + 2000);
    later(() => setOrb("idle"), 1100 + LEAVE + 2000);
  };

  // 3장면: 부채를 손가락이나 마우스 쪽으로 기울인다
  // 장면 어디에서 움직여도 따라온다(카드 밖으로 나가도 끊기지 않게). 카드 한가운데서 멀어질수록 더 기울고, 끝에서 멈춘다
  const tilt = (e: PointerEvent<HTMLElement>) => {
    const stage = fanRef.current?.parentElement;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    const lim = (v: number) => Math.max(-1, Math.min(1, v));
    const px = lim((e.clientX - (r.left + r.width / 2)) / (r.width / 2));
    const py = lim((e.clientY - (r.top + r.height / 2)) / r.height);
    fanRef.current?.style.setProperty("--ry", `${px * 34}deg`);
    fanRef.current?.style.setProperty("--rx", `${-py * 24}deg`);
  };
  const untilt = () => {
    fanRef.current?.style.setProperty("--ry", "0deg");
    fanRef.current?.style.setProperty("--rx", "0deg");
  };

  // 첫 화면 안쪽은 움직임(transform) 때문에 fixed가 화면 전체를 덮지 못해서, body 바로 아래에 그린다
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  if (!host) return null;

  return createPortal(
    <div
      className={`onb ${closing ? "onb-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={o.s1Title.replace("\n", " ")}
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
              className={
                i + 1 < scene || (chosen && i === 2)
                  ? "done"
                  : i + 1 === scene
                    ? "now"
                    : ""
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

      <div
        className={`onb-orb onb-orb-${Math.min(scene, 3)} ${chosen ? "onb-orb-rest" : ""}`}
        ref={orbRef}
      >
        <Orb size={scene === 1 ? 150 : 96} state={orb} />
        {mood && scene === 1 && <span key={mood} className="onb-ripple" />}
      </div>

      <main className={`onb-scene ${leaving ? "onb-leave" : ""}`} key={scene}>
        {scene === 1 && (
          <section className="onb-s1">
            <h2 className="onb-title onb-in" style={ms(120)}>
              {o.s1Title}
            </h2>
            <p className="onb-hint onb-in" style={ms(320)}>
              {o.s1Hint}
            </p>
            <div className="onb-chips">
              {o.s1Chips.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  className={`onb-chip onb-in home-press ${mood === c ? "onb-chip-sent" : ""} ${mood && mood !== c ? "onb-chip-off" : ""} ${!mood ? "onb-chip-wait" : ""}`}
                  style={
                    {
                      ...ms(460 + i * 80),
                      "--w": `${i * 0.6}s`,
                    } as CSSProperties
                  }
                  onClick={(e) => {
                    if (!mood)
                      track("onboarding_chip", { step: 1, chip_index: i });
                    pickMood(c, e.currentTarget);
                  }}
                >
                  {c}
                </button>
              ))}
            </div>
          </section>
        )}

        {scene === 2 && (
          <section className="onb-s2">
            <p className="onb-read onb-in" style={ms(60)}>
              {o.s2Read(mood ?? o.s1Chips[0])}
            </p>
            <h2 className="onb-title onb-in" style={ms(200)}>
              {o.s2Title}
            </h2>
            <div className="onb-arc">
              {o.s2Chips.map((c, i) => {
                const n = o.s2Chips.length;
                const a = -36 + (72 / (n - 1)) * i; // 부채꼴 각도
                return (
                  <button
                    key={c}
                    type="button"
                    className={`onb-wish home-press ${wish === c ? "onb-wish-on" : ""} ${wish && wish !== c ? "onb-wish-off" : ""}`}
                    style={
                      {
                        ...ms(380 + i * 90),
                        "--a": `${a}deg`,
                        "--i": i,
                      } as CSSProperties
                    }
                    onClick={() => {
                      if (!wish)
                        track("onboarding_chip", { step: 2, chip_index: i });
                      pickWish(c);
                    }}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {scene === 3 && (
          <section
            className="onb-s3"
            onPointerMove={tilt}
            onPointerLeave={untilt}
          >
            <h2 className="onb-title onb-in" style={ms(80)}>
              {o.s3Title}
            </h2>
            <div className="onb-stage">
              <div
                ref={fanRef}
                className={`onb-fan ${dealt ? "onb-dealt" : ""} ${chosen ? "onb-chosen" : ""}`}
              >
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
                          <span className="onb-card-tag">{o.s3Pick}</span>
                          <span className="onb-card-wish">{wish}</span>
                        </>
                      )}
                    </div>
                    <div className="onb-card-back" />
                  </div>
                ))}
              </div>
            </div>
            <p
              className={`onb-hint ${dealt && !chosen ? "onb-show" : "onb-hide"}`}
            >
              {o.s3Tilt}
            </p>
            <button
              type="button"
              className={`onb-start home-press ${chosen ? "onb-show" : "onb-hide"}`}
              onClick={() => go(4)}
              tabIndex={chosen ? 0 : -1}
            >
              {o.s3Next}
            </button>
          </section>
        )}

        {scene === 4 && (
          <section className="onb-s4">
            <h2 className="onb-title onb-in" style={ms(80)}>
              {o.s4Title}
            </h2>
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

      {fly && (
        <span
          aria-hidden
          className={`onb-fly ${fly.go ? "go" : ""}`}
          style={
            {
              left: fly.x,
              top: fly.y,
              width: fly.w,
              height: fly.h,
              "--dx": `${fly.dx}px`,
              "--dy": `${fly.dy}px`,
            } as CSSProperties
          }
        >
          {fly.text}
        </span>
      )}
    </div>,
    host,
  );
}
