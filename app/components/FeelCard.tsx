"use client";

import { useEffect, useState, type ReactNode } from "react";
import { copy } from "@/content/copy";
import { pixelImage, tmdbImage } from "@/lib/client/tmdb";

type Props = {
  title: string;
  /** TMDB 포스터 경로 (서버가 준 영화) */
  posterPath?: string;
  /** 포스터 이미지 주소를 직접 줄 때 (posterPath 대신) */
  image?: string;
  /** 바탕색을 직접 줄 때 (r g b). 없으면 포스터에서 읽어 온다 */
  tint?: string;
  /** 제목 아래의 근거 한 줄 (평점·상영시간·장르) 또는 소개 두 줄 */
  meta?: ReactNode;
  /** 한국 등급이 청소년관람불가면 제목 옆에 "19" 배지를 붙인다 (설계 문서 1.10) */
  adultOnly?: boolean;
  className?: string;
};

const BASE_TINT = "18 18 18"; // 색을 못 구했을 때 쓰는 페이지 배경색 (--color-bg)
// 한 번 구한 색은 기억해 둔다. 고르는 과정의 카드와 결과 화면의 카드가 같은 색으로 바로 이어진다
const tints = new Map<string, string>();

// 포스터 아래쪽의 평균 색을 어둡게 눌러서 카드 바탕색으로 쓴다 (시안은 영화마다 정해 둔 색을 썼지만, 서버 응답에는 그 값이 없다).
// 작은 포스터(w92)를 따로 받아 계산하고, 실패하면 기본색을 그대로 둔다.
function usePosterTint(posterPath: string | undefined) {
  const [found, setFound] = useState<{ path: string; tint: string } | null>(null);

  useEffect(() => {
    if (!posterPath || tints.has(posterPath)) return;
    let alive = true;
    const img = new Image();
    img.crossOrigin = "anonymous"; // 다른 사이트의 이미지에서 색을 읽으려면 필요하다
    img.onload = () => {
      try {
        const w = 12;
        const h = 18;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const top = Math.floor(h * 0.55); // 글이 올라가는 아래쪽만 본다
        const { data } = ctx.getImageData(0, top, w, h - top);
        let r = 0;
        let g = 0;
        let b = 0;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
        const n = data.length / 4;
        // 흰 글자가 읽히도록 가장 밝은 채널을 80 아래로 누른다
        const scale = Math.min(1, 80 / Math.max(r / n, g / n, b / n, 1));
        const tint = [r, g, b].map((v) => Math.round((v / n) * scale)).join(" ");
        tints.set(posterPath, tint);
        if (alive) setFound({ path: posterPath, tint });
      } catch {
        // 색을 읽지 못하면 기본색 그대로
      }
    };
    img.src = pixelImage(tmdbImage(posterPath, "w92"));
    return () => {
      alive = false;
    };
  }, [posterPath]);

  if (!posterPath) return BASE_TINT;
  return tints.get(posterPath) ?? (found?.path === posterPath ? found.tint : BASE_TINT);
}

// 추천 카드 (v1 시안 기준 크기 240×336). 포스터가 카드 전체를 덮고, 아래쪽이 영화마다 다른 바탕색으로 번지며 글이 올라간다.
// 카드 안에는 버튼을 넣지 않는다. 보러 가기는 카드 아래의 "볼 수 있는 곳" 줄이 맡는다.
export default function FeelCard({ title, posterPath, image, tint, meta, adultOnly = false, className = "" }: Props) {
  const read = usePosterTint(tint ? undefined : posterPath);
  const t = tint ?? read;
  const src = image ?? (posterPath ? tmdbImage(posterPath, "w500") : undefined);
  return (
    <article className={`relative h-[336px] w-[240px] shrink-0 overflow-hidden rounded-2xl bg-surface ${className}`}>
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={`${title} ${copy.result.poster}`} width={240} height={336} draggable={false} className="absolute inset-0 size-full object-cover" />
      )}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ backgroundImage: `linear-gradient(180deg, rgb(${t} / 0) 0%, rgb(${t} / 0) 42%, rgb(${t} / 0.86) 66%, rgb(${t} / 0.99) 84%, rgb(${t}) 100%)` }}
      />
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-3">
        <div className="flex items-center gap-1.5">
          <h1 className="min-w-0 truncate font-serif text-base font-semibold leading-6">{title}</h1>
          {adultOnly && (
            <span className="shrink-0 rounded bg-adult px-1 text-[11px] font-bold leading-[18px] text-white">
              <span aria-hidden>{copy.result.adultBadge}</span>
              <span className="sr-only">{copy.result.adultLabel}</span>
            </span>
          )}
        </div>
        {meta}
      </div>
    </article>
  );
}
