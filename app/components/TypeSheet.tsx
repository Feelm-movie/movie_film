"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ArrowRight } from "lucide-react";
import { haptic } from "@/lib/client/haptic";
import { paperDate } from "@/lib/client/journal";
import { todayKey } from "@/lib/client/today";
import "./typesheet.css";

// 기록 탭의 타자 줄 (12/21 태오, Platen 참고): 기록 종이 위에서 감상을 타자로 친다. 첫 화면의 입력창은 그대로다.
// 종이를 가로지르는 레일 위에서 캡슐이 글자 위치를 따라 움직이고, 줄이 바뀌면 앞줄이 위로 올라간다. 캡슐이 커서 노릇을 한다.
// 글 중간을 고칠 때도 같다: 커서를 옮기면(글자를 누르거나 방향키) 캡슐이 그 자리로 가고, 그 줄이 레일 위로 내려온다.
// 캡슐 모양은 태오가 준 타자기 사진(크림색 몸통, 앰버 키, 검은 노브, 크롬 레일)을 따랐다. 모델링을 받으면 .ts-capsule 안쪽만 바꿔 끼운다.
// 글자는 진짜 input에 들어간다(한글 조합, 붙여넣기, 화면 낭독이 그대로 된다). input은 종이 전체를 덮은 채 보이지 않고, 종이 위 글자는 그 값을 따라 그린다.
type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onFocusChange: (focused: boolean) => void;
  label: string;
  submitLabel: string;
  maxLength: number;
  tooLong: boolean;
  /** 아직 아무것도 안 썼을 때 타자 줄에 보이는 예시 문장 */
  hint: ReactNode;
  /** 이미 종이 위에 있을 때: 자기 종이와 날짜를 그리지 않고 타자 줄과 레일만 그린다 */
  bare?: boolean;
  autoFocus?: boolean;
  /** 고른 타자기의 플래튼 그림. 주면 그려 넣은 레일 대신 이 그림이 종이를 문다 */
  platen?: { src: string; width: number; height: number };
  /** 고른 타자기의 활자 가이드 그림. 주면 그려 넣은 캡슐 대신 이 부품이 커서 노릇을 한다 */
  guide?: string;
  /** 여러 줄 글(기록): Enter는 줄을 바꾸고, Ctrl+Enter(맥은 Cmd+Enter)가 남기기다 */
  multiline?: boolean;
};

export default function TypeSheet({
  value,
  onChange,
  onSubmit,
  onFocusChange,
  label,
  submitLabel,
  maxLength,
  tooLong,
  hint,
  bare = false,
  autoFocus = false,
  platen,
  guide,
  multiline = false,
}: Props) {
  const mark = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [x, setX] = useState(0);
  const [shift, setShift] = useState(0); // 커서가 앞줄에 있으면 종이를 그만큼 되감아 내린다
  // 웹에서 휠을 굴려 앞뒤 줄을 본다(12/21 태오). 0이면 커서 줄이 레일 위에 있다. 글을 치거나 커서가 움직이면 다시 0
  const [peek, setPeek] = useState(0);
  const shiftRef = useRef(0);
  const peekRef = useRef(0);
  useLayoutEffect(() => {
    shiftRef.current = shift;
    peekRef.current = peek;
  }, [shift, peek]);
  // 손으로 감는 동안(free)은 손을 그대로 따라오고, 놓으면(settle) 줄에 맞춰 부드럽게 선다
  const [glide, setGlide] = useState<"" | "free" | "settle">("");
  const halt = useRef(() => {});
  const room = useRef({ lh: 28, max: 0 }); // 한 줄 높이, 되감을 수 있는 가장 큰 거리
  const form = useRef<HTMLFormElement>(null);
  // 커서 자리. 입력창 밖에 있을 때는 글 끝에 선다
  const [caret, setCaret] = useState<number | null>(null);
  const at = Math.min(caret ?? value.length, value.length);
  const track = (el: HTMLInputElement | HTMLTextAreaElement) =>
    setCaret(
      (el.selectionDirection === "backward"
        ? el.selectionStart
        : el.selectionEnd) ?? el.value.length,
    );
  const [date] = useState(() => paperDate(todayKey())); // 기록 화면 안에서만 그려진다(브라우저)
  const [focused, setFocused] = useState(false);
  // 글이 타자 줄 영역보다 길어졌는가. 길어진 뒤에만 위쪽을 흐리게 한다(짧을 때 흐리면 첫 줄이 지워져 보인다)
  const [over, setOver] = useState(false);

  // 캡슐은 커서 자리에 선다. 커서가 있는 줄이 레일 바로 위에 오게 종이를 맞춘다
  useLayoutEffect(() => {
    const place = () => {
      const m = mark.current;
      const p = m?.parentElement;
      if (!m || !p) return;
      setX(m.getBoundingClientRect().left - p.getBoundingClientRect().left);
      const LH = parseFloat(getComputedStyle(p).lineHeight) || 28;
      // 종이와 표시가 함께 움직이므로 둘의 차이로 줄을 센다
      const line = Math.floor(
        (m.getBoundingClientRect().top - p.getBoundingClientRect().top) / LH +
          0.25,
      );
      const lines = Math.max(1, Math.round(p.offsetHeight / LH));
      setShift(Math.max(0, lines - 1 - line) * LH);
      room.current = { lh: LH, max: (lines - 1) * LH };
      setOver(p.offsetHeight > (p.parentElement?.clientHeight ?? 0) + 1);
      halt.current(); // 글을 치거나 커서를 옮기면 감던 종이가 멈추고 커서 줄로 돌아온다
      peekRef.current = 0;
      setPeek(0);
      setGlide("");
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [value, at]);

  // 종이 감기 (12/22 태오): 폰에서는 손가락으로 끌어 앞뒤 줄을 보고, 손을 떼면 그 속도로 미끄러지다 서서히 멈춘다.
  // 끝에 닿으면 고무줄처럼 조금 늘어났다 돌아오고, 멈출 때는 줄에 맞춰 선다(플래튼이 줄 단위로 감기는 느낌).
  // 휠과 트랙패드는 굴린 만큼 움직인다. 더 볼 줄이 없는 쪽으로 밀면 기록 종이가 대신 굴러간다
  useEffect(() => {
    const el = form.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let idle = 0;
    let lastLine = 0;
    const total = () => shiftRef.current + peekRef.current;
    const put = (t: number) => {
      peekRef.current = t - shiftRef.current;
      setPeek(peekRef.current);
      const line = Math.round(t / room.current.lh);
      if (line !== lastLine) {
        lastLine = line;
        haptic("tick", { typing: true }); // 줄이 넘어갈 때마다 노브가 딸깍
      }
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(idle);
      raf = 0;
    };
    const settle = () => {
      stop();
      const { lh, max } = room.current;
      setGlide("settle");
      put(Math.min(max, Math.max(0, Math.round(total() / lh) * lh)));
    };
    const fling = (v0: number) => {
      let v = v0; // px/ms
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(32, now - last);
        last = now;
        const { max } = room.current;
        const t = total() + v * dt;
        const out = t < 0 || t > max;
        v *= Math.exp(-dt / (out ? 60 : 325)); // 끝을 넘으면 금방 힘이 빠진다
        put(t);
        if (Math.abs(v) < 0.02) return settle();
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const { lh, max } = room.current;
      if (max <= 0) return; // 한 줄뿐이면 종이가 굴러간다
      const d = e.deltaMode === 1 ? e.deltaY * lh : e.deltaY;
      const next = Math.min(max, Math.max(0, total() - d)); // 아래로 굴리면 뒷줄, 위로 굴리면 앞줄
      if (next === total()) return; // 더 볼 줄이 없으면 종이가 굴러간다
      e.preventDefault();
      stop();
      setGlide("free");
      put(next);
      idle = window.setTimeout(settle, 140);
    };

    let touch: {
      y: number;
      x: number;
      t0: number;
      on: boolean | null;
      marks: [number, number][];
    } | null = null;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const moving = raf !== 0;
      stop();
      touch = {
        y: e.touches[0].clientY,
        x: e.touches[0].clientX,
        t0: total(),
        on: moving ? true : null, // 미끄러지던 종이를 잡으면 바로 붙든다
        marks: [],
      };
    };
    const onMove = (e: TouchEvent) => {
      if (!touch) return;
      const dy = e.touches[0].clientY - touch.y;
      const dx = e.touches[0].clientX - touch.x;
      const { max } = room.current;
      if (touch.on === null) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        // 옆으로 미는 손짓, 한 줄뿐인 글, 더 볼 줄이 없는 쪽은 기록 종이에 맡긴다
        const room2 = dy > 0 ? touch.t0 < max : touch.t0 > 0;
        touch.on = Math.abs(dy) > Math.abs(dx) && max > 0 && room2;
        if (touch.on) setGlide("free");
      }
      if (!touch.on) return;
      if (e.cancelable) e.preventDefault();
      let t = touch.t0 + dy;
      if (t < 0)
        t *= 0.35; // 끝을 넘으면 고무줄처럼 덜 따라온다
      else if (t > max) t = max + (t - max) * 0.35;
      put(t);
      touch.marks.push([performance.now(), t]);
      if (touch.marks.length > 6) touch.marks.shift();
    };
    const onEnd = () => {
      const g = touch;
      touch = null;
      if (!g?.on) return;
      const m = g.marks;
      const now = performance.now();
      const first = m.find(([at]) => now - at < 100);
      const lastM = m[m.length - 1];
      const v =
        first && lastM && lastM[0] > first[0]
          ? (lastM[1] - first[1]) / (lastM[0] - first[0])
          : 0;
      const { max } = room.current;
      const out = total() < 0 || total() > max;
      if (calm || out || Math.abs(v) < 0.05) settle();
      else fling(Math.max(-4, Math.min(4, v)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    halt.current = stop;
    return () => {
      stop();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  // 보이지 않는 입력창을 눌렀을 때: 종이에 보이는 글자 가운데 누른 자리를 찾아 커서를 거기로 옮긴다
  const pointAt = (cx: number, cy: number) => {
    const el = input.current;
    const p = mark.current?.parentElement;
    if (!el || !p || !value) return;
    type Doc = Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offsetNode: Node; offset: number } | null;
    };
    const doc = document as Doc;
    el.style.pointerEvents = "none";
    let node: Node | null = null;
    let off = 0;
    const pos = doc.caretPositionFromPoint?.(cx, cy);
    if (pos) {
      node = pos.offsetNode;
      off = pos.offset;
    } else {
      const r = document.caretRangeFromPoint?.(cx, cy);
      if (r) {
        node = r.startContainer;
        off = r.startOffset;
      }
    }
    el.style.pointerEvents = "";
    if (!node || node.nodeType !== Node.TEXT_NODE || node.parentNode !== p)
      return;
    let n = 0;
    for (const c of p.childNodes) {
      if (c === node) break;
      n += c.textContent?.length ?? 0;
    }
    el.setSelectionRange(n + off, n + off);
    setCaret(n + off);
  };

  return (
    <form
      ref={form}
      className={`ts ${bare ? "ts-bare" : ""} ${platen ? "ts-platen" : ""} ${focused ? "ts-focused" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="ts-paper">
        <p className="ts-date" aria-hidden>
          {date}
        </p>
        {/* 타자 줄: 마지막 줄이 레일 바로 위에 오고, 앞줄은 위로 밀려 올라가며 흐려진다 */}
        <div className={`ts-lines ${over ? "ts-over" : ""}`} aria-hidden>
          <p
            className={`ts-text ${glide ? `ts-${glide}` : ""}`}
            style={{ transform: `translateY(${shift + peek}px)` }}
          >
            {value.slice(0, at)}
            <span
              ref={mark}
              key={`${value.length}-${at}`}
              className="ts-mark"
            />
            {value.slice(at)}
          </p>
          {!value && <span className="ts-hint">{hint}</span>}
        </div>
        <div
          className="ts-rail"
          aria-hidden
          style={
            platen &&
            ({
              "--platen-ratio": platen.width / platen.height,
            } as CSSProperties)
          }
        >
          {platen && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={platen.src}
              className="ts-platen-img"
              src={platen.src}
              alt=""
              width={platen.width}
              height={platen.height}
              draggable={false}
            />
          )}
          <i className="ts-knob ts-knob-l" />
          <i className="ts-knob ts-knob-r" />
          <i className="ts-bar" />
          <i className="ts-clip ts-clip-l" />
          <i className="ts-clip ts-clip-r" />
          <span className="ts-track">
            <span
              className="ts-capsule"
              style={{ "--x": `${x}px` } as CSSProperties}
            >
              {/* 글자를 칠 때마다 살짝 눌렸다 올라온다 */}
              {guide ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={value.length}
                  className={`ts-guide ${value ? "ts-strike" : ""}`}
                  src={guide}
                  alt=""
                  width={220}
                  height={150}
                  draggable={false}
                />
              ) : (
                <span
                  key={value.length}
                  className={`ts-body ${value ? "ts-strike" : ""}`}
                >
                  <i className="ts-pin" />
                  <i className="ts-slot" />
                  <i className="ts-dot" />
                </span>
              )}
            </span>
          </span>
        </div>
        <div className="ts-blank" aria-hidden />
        <label>
          <span className="sr-only">{label}</span>
          {(() => {
            const Field = multiline ? "textarea" : "input";
            return (
              <Field
                ref={input}
                // 보이지 않는 칸이 제멋대로 줄을 접으면 Home, End가 종이의 줄과 어긋난다. 접지 않고 문단 단위로 움직이게 둔다
                {...(multiline ? { wrap: "off" } : {})}
                autoFocus={autoFocus}
                value={value}
                onChange={(e) => {
                  track(e.target);
                  onChange(e.target.value);
                }}
                onSelect={(e) => track(e.currentTarget)}
                onClick={(e) => {
                  const el = e.currentTarget;
                  if (el.selectionStart === el.selectionEnd)
                    pointAt(e.clientX, e.clientY);
                }}
                onKeyDown={
                  multiline
                    ? (e) => {
                        // Enter는 줄바꿈으로 두고, Ctrl+Enter나 Cmd+Enter일 때만 남긴다(한글 조합 중에는 넘긴다)
                        if (
                          e.key === "Enter" &&
                          (e.ctrlKey || e.metaKey) &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          onSubmit();
                        }
                      }
                    : undefined
                }
                maxLength={maxLength}
                aria-invalid={tooLong ? true : undefined}
                aria-describedby={tooLong ? "input-limit" : undefined}
                onFocus={(e) => {
                  track(e.currentTarget);
                  setFocused(true);
                  onFocusChange(true);
                }}
                onBlur={() => {
                  setCaret(null);
                  setFocused(false);
                  onFocusChange(false);
                }}
                enterKeyHint={multiline ? "enter" : "send"}
                autoComplete="off"
                className="ts-input"
              />
            );
          })()}
        </label>
        <button
          type="submit"
          aria-label={submitLabel}
          aria-keyshortcuts={multiline ? "Control+Enter Meta+Enter" : undefined}
          disabled={!value.trim()}
          className="ts-key home-press"
        >
          <ArrowRight size={18} aria-hidden />
        </button>
      </div>
    </form>
  );
}
