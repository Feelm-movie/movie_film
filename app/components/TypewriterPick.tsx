"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { copy } from "@/content/copy";
import TypewriterCta from "./TypewriterCta";
import { track } from "@/lib/client/analytics";
import { haptic } from "@/lib/client/haptic";
import { loadTypeSoundOn, playTypeSound } from "@/lib/client/typeSound";
import TypewriterModel from "./TypewriterModel";
import {
  FIRST_TYPEWRITER,
  SHELF,
  SHELF_WIDE,
  TURN,
  SHELF_ONE,
  typewriterModel,
  typewriterPlate,
  typewriterSound,
  typewriterTurn,
  isTypewriterLocked,
  type TypewriterId,
} from "@/lib/client/typewriter";
import { ChevronLeft, Lock } from "lucide-react";

// 타자기 고르기 (12/21 태오). 가게 진열장에서 물건을 고르는 흐름을 따른다:
// ① 들어서면 멀리서 책장이 보이고 카메라가 다가간다(버튼 없이 바로. 처음 들어올 때만, 누르면 바로 끝난다)
// ② 마음에 드는 타자기를 누르면 카메라가 그 칸 정면으로 돌아 들어간다(비스듬한 책장에서 정면 그림으로 넘어가고, 타자기도 정면으로 돈다).
//    타자기는 3D 모델이라 위아래, 양옆으로 끌어 돌려 볼 수 있고, 누르면 그 타자기의 소리가 난다
// ③ 정했으면 "이 타자기로 쓰기" 하나만 누른다. 다른 걸 보려면 타자기 밖을 누르면 책장으로 물러난다(Esc도 같다)
// 버튼은 고르는 순간의 하나뿐이다. 나갈 때는 나가는 모션(0.18초)을 먼저 한다(닫힘은 열림보다 짧게).
const j = copy.journal;
const LEAVE = 180;
const WIDE = "(min-width: 768px)";
const watchWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

export default function TypewriterPick({
  start,
  current,
  posters = [],
  onArchive,
  onPick,
}: {
  /** 처음이면 카메라가 멀리서 다가오고, 타자기를 바꾸러 왔으면 바로 책장이다 */
  start: "intro" | "shelf";
  current: TypewriterId | null;
  /** 본 영화 포스터 주소(최근 것부터). 책장의 포스터 칸에 최근 석 장이 기대어 선다 */
  posters?: string[];
  /** 포스터 칸을 누르면 보관함을 연다. 남긴 기록이 없으면 주지 않는다 */
  onArchive?: () => void;
  onPick: (id: TypewriterId) => void;
}) {
  // 데스크톱은 벽과 바닥이 화면 전체를 채우는 가로 장면, 전화기는 책장만 담은 세로 장면
  const wide = useSyncExternalStore(
    watchWide,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
  const shelf = wide ? SHELF_WIDE : SHELF;
  const [leaving, setLeaving] = useState(false);
  const [chosen, setChosen] = useState<TypewriterId>(
    current ?? FIRST_TYPEWRITER,
  );
  // 장면 그림이 준비된 뒤에 움직인다(그림 없이 빈 화면이 움직이지 않게)
  const [loaded, setLoaded] = useState<string | null>(null);
  const ready = loaded === shelf.src;
  // 카메라가 다가오는 중. 끝나야 타자기를 누를 수 있다
  const [panning, setPanning] = useState(start === "intro");
  // 고른 타자기 앞으로 다가간 상태. 장면 전체를 그 칸 중심으로 키우고 화면 가운데로 옮긴다
  const [zoom, setZoom] = useState<{
    ox: number;
    oy: number;
    dx: number;
    dy: number;
    s: number;
  } | null>(null);
  const [taps, setTaps] = useState(0);
  // 책장으로 물러나는 중(살펴보기가 먼저 짧게 사라진다)
  const [backing, setBacking] = useState(false);
  // 3D를 그릴 수 없는 기기: 미리 찍어 둔 스물네 각도 그림으로 바꾼다
  const [flat, setFlat] = useState(false);
  // 살펴보는 타자기의 각도(0~23)와, 돌려 보기 그림이 준비됐는지
  const [frame, setFrame] = useState<number>(TURN.first);
  const [turnReady, setTurnReady] = useState<string | null>(null);
  const drag = useRef<{ x: number; frame: number; moved: boolean } | null>(
    null,
  );
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);

  // 측정: 어떤 타자기를 꺼내 살펴보는지(그림 책장)
  useEffect(() => {
    if (zoom)
      track("typewriter_view", {
        typewriter: chosen,
        locked: isTypewriterLocked(chosen),
      });
  }, [zoom, chosen]);

  useEffect(() => {
    // 이미 받아 둔 그림은 load가 다시 오지 않는다
    if (img.current?.complete) setLoaded(shelf.src);
  }, [shelf.src]);

  const leave = (then: () => void) => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(() => {
      setLeaving(false);
      then();
    }, LEAVE);
  };

  const back = () => {
    if (!zoom || backing) return;
    setBacking(true);
    window.setTimeout(() => {
      setBacking(false);
      setZoom(null);
    }, 160);
  };
  // 다가가 있을 때 Esc는 기록을 닫지 않고 책장으로 물러난다
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      back();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // 돌려 보기 그림을 받는다(3D를 못 그릴 때만). 다 받으면 비스듬한 각도에서 정면으로 돌아오며 나타난다
  const loadTurn = (id: TypewriterId) => {
    const src = typewriterTurn(id);
    const pic = new Image();
    pic.onload = () => {
      setTurnReady(src);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setFrame(TURN.first);
        return;
      }
      let n = -3;
      const tick = () => {
        setFrame((n + TURN.frames) % TURN.frames);
        if (n++ < 0) window.setTimeout(tick, 90 + (3 + n) * 30);
      };
      tick();
    };
    pic.src = src;
  };
  const zoomTo = (id: TypewriterId, el: HTMLElement) => {
    const st = stage.current?.getBoundingClientRect();
    const sc = scene.current?.getBoundingClientRect();
    if (!st || !sc) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    setChosen(id);
    setTaps(0);
    if (flat) loadTurn(id);
    setZoom({
      ox: cx - sc.left,
      oy: cy - sc.top,
      dx: st.left + st.width / 2 - cx,
      dy: st.top + st.height * 0.42 - cy,
      s: Math.min(
        (st.width * 0.9) / r.width,
        (st.height * (wide ? 0.46 : 0.56)) / r.height,
      ),
    });
  };
  // 다가간 타자기를 눌러 본다: 살짝 눌리고 그 타자기의 소리가 난다
  const turn = (by: number) =>
    setFrame((f) => (((f + by) % TURN.frames) + TURN.frames) % TURN.frames);
  const tryIt = (id: TypewriterId) => {
    setTaps((n) => n + 1);
    if (loadTypeSoundOn()) playTypeSound(typewriterSound(id), "key");
    haptic("tick");
  };

  return (
    <div
      className={`tp tp-shelf ${wide ? "tp-wide" : ""} ${zoom ? "tp-zoomed" : ""} ${panning ? "tp-panning" : ""} ${leaving ? "tp-leaving" : ""}`}
      onPointerDown={() => panning && ready && setPanning(false)}
    >
      {/* 카메라가 다가오는 동안에는 여는 말, 멈추면 고르라는 말 */}
      <h3
        key={panning ? "intro" : "shelf"}
        className={`tp-title tp-shelf-title ${start === "intro" ? "tp-typed" : ""}`}
      >
        {panning ? j.introTitle : j.shelfTitle}
        {panning && <span className="tp-sub">{j.introNote}</span>}
      </h3>
      {/* 타자기 밖을 누르면 책장으로 물러난다 */}
      <div
        className="tp-stage"
        ref={stage}
        onClick={(e) => zoom && e.target === e.currentTarget && back()}
      >
        <div
          key={shelf.src}
          className={`tp-scene ${ready ? "tp-scene-ready" : ""} ${panning ? "tp-scene-pan" : ""}`}
          ref={scene}
          role="group"
          aria-label={j.shelfLabel}
          // 움직임 줄이기 설정에서는 카메라 대신 짧게 나타나기만 한다. 어느 쪽이든 끝나면 누를 수 있다
          onAnimationEnd={(e) =>
            e.target === e.currentTarget && setPanning(false)
          }
          style={
            {
              "--ratio": shelf.width / shelf.height,
              ...(zoom && {
                transformOrigin: `${zoom.ox}px ${zoom.oy}px`,
                transform: `translate(${zoom.dx}px, ${zoom.dy}px) scale(${zoom.s})`,
              }),
            } as CSSProperties
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="tp-scene-img"
            ref={img}
            src={shelf.src}
            alt=""
            width={shelf.width}
            height={shelf.height}
            draggable={false}
            onLoad={() => setLoaded(shelf.src)}
            onClick={() => zoom && back()}
          />
          {/* 포스터 칸: 최근에 본 석 장. 맨 앞이 가장 최근이다. 그림은 장식이고, 남긴 기록이 있으면 그 위의 버튼이 보관함을 연다 */}
          {posters.length > 0 && (
            <div
              className="tp-posters"
              aria-hidden
              style={{
                left: `${shelf.posters.x}%`,
                top: `${shelf.posters.y}%`,
                width: `${shelf.posters.w}%`,
                height: `${shelf.posters.h}%`,
              }}
            >
              {posters
                .slice(0, 3)
                .reverse()
                .map((src) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={src} src={src} alt="" draggable={false} />
                ))}
            </div>
          )}
          {onArchive && (
            <button
              type="button"
              className="tp-spot tp-spot-posters"
              aria-label={j.posters}
              tabIndex={panning || zoom ? -1 : 0}
              style={{
                left: `${shelf.posters.x}%`,
                top: `${shelf.posters.y}%`,
                width: `${shelf.posters.w}%`,
                height: `${shelf.posters.h}%`,
              }}
              onClick={() => {
                if (panning) return;
                if (zoom) back();
                else {
                  haptic("tap");
                  leave(onArchive);
                }
              }}
            >
              <span className="tp-drawer-label" aria-hidden>
                {j.posters}
              </span>
            </button>
          )}
          {SHELF_ONE.map((t) => {
            const spot = wide ? t.spotWide : t.spot;
            return (
              <button
                key={t.id}
                type="button"
                className="tp-spot"
                aria-label={j.typewriters[t.id]}
                data-current={current === t.id || undefined}
                tabIndex={panning || zoom ? -1 : 0}
                style={{
                  left: `${spot.x}%`,
                  top: `${spot.y}%`,
                  width: `${spot.w}%`,
                  height: `${spot.h}%`,
                }}
                onClick={(e) => {
                  if (panning) return;
                  if (zoom) back();
                  else zoomTo(t.id, e.currentTarget);
                }}
              >
                {isTypewriterLocked(t.id) && (
                  <span className="tp-spot-lock" aria-hidden>
                    <Lock size={12} strokeWidth={2.4} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {/* 살펴보기: 다가간 타자기를 손에 든 것처럼 돌려 본다. 옆으로 끌면 돌아가고, 누르면 눌린다. 타자기 밖을 누르면 책장으로 물러난다 */}
      {zoom && (
        <div
          className={`tp-inspect ${backing ? "tp-inspect-out" : ""}`}
          onClick={(e) => e.target === e.currentTarget && back()}
        >
          {/* 도착 화면: 그 칸을 정면에서 본 그림. 비스듬한 책장 위로 겹쳐 나타나 카메라가 정면으로 돈 것처럼 보인다 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="tp-plate"
            key={`plate-${chosen}`}
            src={typewriterPlate(chosen)}
            alt=""
            draggable={false}
            onClick={back}
          />
          {!flat && (
            <TypewriterModel
              key={chosen}
              src={typewriterModel(chosen)}
              label={j.tryIt(j.typewriters[chosen])}
              onTap={() => tryIt(chosen)}
              onFail={() => {
                setFlat(true);
                loadTurn(chosen);
              }}
            />
          )}
          {flat && turnReady === typewriterTurn(chosen) && (
            <button
              type="button"
              // 누를 때마다 눌리는 모션이 처음부터 다시 돈다(이름이 다른 같은 모션 둘을 번갈아 건다. 버튼을 새로 만들면 초점과 끌기가 끊긴다)
              className={`tp-turn ${taps ? (taps % 2 ? "tp-turn-tap-a" : "tp-turn-tap-b") : ""}`}
              aria-label={j.tryIt(j.typewriters[chosen])}
              data-frame={frame}
              style={{
                backgroundImage: `url(${typewriterTurn(chosen)})`,
                backgroundSize: `${TURN.cols * 100}% ${TURN.rows * 100}%`,
                backgroundPosition: `${((frame % TURN.cols) / (TURN.cols - 1)) * 100}% ${(Math.floor(frame / TURN.cols) / (TURN.rows - 1)) * 100}%`,
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, frame, moved: false };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                const steps = Math.round((e.clientX - d.x) / 14);
                if (steps) d.moved = true;
                // 오른쪽으로 끌면 타자기의 앞면이 오른쪽으로 돈다
                setFrame(
                  (((d.frame + steps) % TURN.frames) + TURN.frames) %
                    TURN.frames,
                );
              }}
              onPointerUp={() => {
                const d = drag.current;
                drag.current = null;
                if (d && !d.moved) tryIt(chosen);
              }}
              onPointerCancel={() => (drag.current = null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") turn(-1);
                else if (e.key === "ArrowRight") turn(1);
                else if (e.key === "Enter" || e.key === " ") tryIt(chosen);
                else return;
                e.preventDefault();
              }}
            />
          )}
        </div>
      )}
      <button
        type="button"
        className="tp-toshelf home-press"
        data-on={(zoom !== null && !backing) || undefined}
        onClick={() => {
          haptic("tap");
          back();
        }}
      >
        <ChevronLeft size={18} aria-hidden />
        {j.toShelf}
      </button>
      {zoom && (
        <div className="tp-detail">
          <p className="tp-chosen" aria-live="polite">
            {j.typewriters[chosen]}
          </p>
          <TypewriterCta
            key={chosen}
            id={chosen}
            onPick={() => leave(() => onPick(chosen))}
          />
        </div>
      )}
    </div>
  );
}
