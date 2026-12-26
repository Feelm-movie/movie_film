"use client";

import { useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { OttId, Provider } from "@/types/api";
import { copy } from "@/content/copy";
import { tmdbImage } from "@/lib/client/tmdb";
import { openExternal } from "@/lib/client/toss";
import { OTT_LOGO } from "./ottLogos";

type Props = {
  providers: Provider[];
  title: string;
  /** 보러 가기를 눌러 실제로 넘어갈 때 부른다 (GA ott_click) */
  onGo: (provider: Provider) => void;
  /** bar: 폰에서 화면 아래에 붙는 막대(12/10 Figma 수정안). 기본은 카드 아래에 흘러가는 줄(웹) */
  variant?: "row" | "bar";
};

// 볼 수 있는 곳 (v1 시안): OTT마다 "보러 가기" 버튼이 하나씩 있고, 폰에서는 옆으로 밀어서 고른다.
// 밀 수 있다는 단서 넷: 개수 표기("3곳"), 오른쪽에 걸쳐 보이는 다음 버튼, 아래의 점, 처음 한 번의 살짝 움직임.
// 한 곳뿐이면 꽉 찬 버튼 하나다. 1024px부터는 화면이 넓으니 밀지 않고 한꺼번에 다 보여 준다.
// 내 OTT를 앞에 둔다.
export default function WatchRow({ providers, title, onGo, variant = "row" }: Props) {
  const rail = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  const list = [...providers].sort((a, b) => Number(b.is_my_ott) - Number(a.is_my_ott));
  const many = list.length > 1;

  // 가장 왼쪽에 붙은 버튼을 지금 고른 것으로 본다
  const onScroll = () => {
    const el = rail.current;
    if (!el) return;
    let nearest = 0;
    let best = Infinity;
    Array.from(el.children).forEach((child, i) => {
      const d = Math.abs((child as HTMLElement).offsetLeft - el.scrollLeft - 16);
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    setActive(nearest);
  };

  const go = (i: number) => {
    const el = rail.current;
    const child = el?.children[i] as HTMLElement | undefined;
    if (el && child) el.scrollTo({ left: child.offsetLeft - 16, behavior: "smooth" });
  };

  if (list.length === 0) return null;
  if (variant === "bar") return <WatchBar list={list} title={title} onGo={onGo} />;

  return (
    <section aria-label={copy.result.watch.label}>
      <p className="px-4 text-xs text-ink-muted">
        {copy.result.watch.label}
        {many && (
          <span className="text-ink">
            {" "}
            · {list.length}
            {copy.result.watch.count}
          </span>
        )}
      </p>

      <div
        ref={rail}
        onScroll={onScroll}
        className="no-scrollbar mt-2 flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto px-4 lg:grid lg:snap-none lg:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] lg:overflow-visible"
      >
        {list.map((p, i) => {
          // 버튼 안 흰 알약에 넣는 글자 로고 (ottLogos.ts). 거기 없는 OTT가 생기면 서버가 준 TMDB 로고를 대신 쓴다
          const local = (OTT_LOGO as Partial<Record<OttId, { src: string; w: number }>>)[p.id];
          return (
            <a
              key={p.id}
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                // 폰에서 걸쳐 보이는 버튼을 누르면 먼저 그 버튼으로 넘어온다. 미는 동작을 못 하는 사람도 고를 수 있다.
                // 넓은 화면에서는 모든 버튼이 다 보이니 바로 넘어간다
                const allVisible = window.matchMedia("(min-width: 1024px)").matches;
                if (i !== active && !allVisible) {
                  e.preventDefault();
                  go(i);
                  return;
                }
                onGo(p);
                openExternal(e, p.url); // 토스에서는 openURL로 연다. 웹에서는 링크의 새 탭 동작 그대로
              }}
              className={`home-press flex min-h-14 shrink-0 snap-start cursor-pointer items-center gap-3 rounded-full bg-amber pl-2 pr-5 text-black hover:bg-amber-soft lg:w-auto lg:opacity-100 ${
                many ? "home-nudge w-[82%]" : "w-full"
              } ${i === active ? "" : "opacity-70"}`}
            >
              <span className="grid h-10 w-[76px] shrink-0 place-items-center rounded-full bg-white px-2.5">
                {/* 하-5(QA 11/27 "로고 크기 세부 조정"): 로고마다 태오가 맞춘 폭을 쓴다(ottLogos.ts). 높이는 그림 비율대로 따라온다.
                    전에는 모든 로고를 높이 18px에 맞춰서, 가로로 긴 로고는 작고 짧은 로고는 크게 보였다 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={local?.src ?? tmdbImage(p.logo_path, "w92")}
                  alt=""
                  draggable={false}
                  style={local ? { width: local.w } : undefined}
                  className={local ? "h-auto max-w-none shrink-0" : "size-7 rounded-md object-cover"}
                />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {/* 결제 문구는 길어서 이름까지 쓰면 잘린다. 이름은 로고로 보이고 화면 낭독기에는 읽힌다 */}
                <span className={p.paid ? "sr-only" : undefined}>{copy.ott.names[p.id]}</span>
                {p.paid ? copy.result.watch.goPaidShort : copy.result.watch.go}
              </span>
              <ExternalLink size={16} aria-hidden className="shrink-0" />
              <span className="sr-only">
                ({title}, {copy.result.watch.newTab}
                {p.is_my_ott ? `, ${copy.ott.mine}` : ""})
              </span>
            </a>
          );
        })}
      </div>

      {many && (
        <div className="mt-1 flex justify-center lg:hidden">
          {list.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-label={copy.ott.names[p.id]}
              aria-current={i === active ? "true" : undefined}
              onClick={() => go(i)}
              className="grid h-6 w-8 cursor-pointer place-items-center"
            >
              <span className={`h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none ${i === active ? "w-4 bg-amber" : "w-1.5 bg-white/30"}`} />
            </button>
          ))}
        </div>
      )}

      {/* 볼 수 있는 곳 정보의 출처 표시 (필수) */}
      <p className={`min-h-4 px-4 text-center text-[11px] text-ink-muted lg:mt-2 ${many ? "mt-0.5" : "mt-2"}`}>{copy.result.watch.source}</p>
    </section>
  );
}

// 폰의 아래 고정 막대 (12/10 Figma "수정 / G1 추천 결과 (보러 가기 아래 고정)", 멘토 의견 반영).
// 스크롤해도 항상 보인다. 같은 폭의 네모 버튼이고 첫 버튼(내 OTT가 앞)만 앰버, 나머지는 어두운 면이다.
// 두 곳까지는 폭을 나눠 채우고, 세 곳부터는 옆으로 넘기며 세 번째가 오른쪽 끝에 걸쳐 보이고 아래 점이 위치를 알려 준다.
// 결과 화면 맨 끝에 두고 sticky로 붙여서, 마지막까지 내리면 출처 글 아래 제자리에 선다(내용을 가리지 않는다)
function WatchBar({ list, title, onGo }: { list: Provider[]; title: string; onGo: (provider: Provider) => void }) {
  const rail = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const slide = list.length > 2;
  const onScroll = () => {
    const el = rail.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    setActive(Math.min(list.length - 1, Math.round(el.scrollLeft / (first.offsetWidth + 8))));
  };
  return (
    <section aria-label={copy.result.watch.label} className="border-t border-line bg-bg pt-3 pb-[22px]">
      <div ref={rail} onScroll={onScroll} className={`no-scrollbar flex gap-2 px-4 ${slide ? "snap-x snap-mandatory scroll-px-4 overflow-x-auto" : ""}`}>
        {list.map((p, i) => {
          const local = (OTT_LOGO as Partial<Record<OttId, { src: string; w: number }>>)[p.id];
          return (
            <a
              key={p.id}
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                onGo(p);
                openExternal(e, p.url); // 토스에서는 openURL로 연다. 웹에서는 링크의 새 탭 동작 그대로
              }}
              className={`home-press flex h-13 cursor-pointer items-center justify-center gap-1.5 overflow-clip rounded-[10px] px-2 py-1 ${slide ? "w-40 shrink-0 snap-start" : "min-w-0 flex-1"} ${
                i === 0 ? "bg-amber text-black hover:bg-amber-soft" : "bg-surface-2 text-ink"
              }`}
            >
              <span className="grid h-[29px] w-[55px] shrink-0 place-items-center rounded-full bg-white px-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={local?.src ?? tmdbImage(p.logo_path, "w92")}
                  alt=""
                  draggable={false}
                  style={local ? { width: Math.round(local.w * 0.72) } : undefined}
                  className={local ? "h-auto max-w-none shrink-0" : "size-6 rounded-md object-cover"}
                />
              </span>
              <span className="truncate text-[15px] leading-[1.45] font-semibold">
                <span className="sr-only">
                  {copy.ott.names[p.id]}
                  {copy.result.watch.go.replace(copy.result.watch.goShort, "")}
                </span>
                {p.paid ? copy.result.watch.goPaidShort : copy.result.watch.goShort}
              </span>
              <span className="sr-only">
                ({title}, {copy.result.watch.newTab}
                {p.is_my_ott ? `, ${copy.ott.mine}` : ""})
              </span>
            </a>
          );
        })}
      </div>
      {slide && (
        <div aria-hidden className="mt-2.5 flex justify-center gap-2.5">
          {list.map((p, i) => (
            <span key={p.id} className={`h-[5px] rounded-[3px] transition-all duration-300 motion-reduce:transition-none ${i === active ? "w-4 bg-amber-soft" : "w-[5px] bg-ink-muted"}`} />
          ))}
        </div>
      )}
    </section>
  );
}
