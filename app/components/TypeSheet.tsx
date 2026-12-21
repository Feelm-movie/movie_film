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
  shiftRef.current = shift;
  peekRef.current = peek;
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
      setPeek(0);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [value, at]);

  useEffect(() => {
    const el = form.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const { lh, max } = room.current;
      if (max <= 0) return; // 한 줄뿐이면 종이가 굴러간다
      const step = (e.deltaY > 0 ? -1 : 1) * lh; // 아래로 굴리면 뒷줄, 위로 굴리면 앞줄
      const base = shiftRef.current;
      const p = peekRef.current;
      const next = Math.min(max, Math.max(0, base + p + step)) - base;
      if (next === p) return; // 더 볼 줄이 없으면 종이가 굴러간다
      e.preventDefault();
      peekRef.current = next;
      setPeek(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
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
        <div className="ts-lines" aria-hidden>
          <p
            className="ts-text"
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
