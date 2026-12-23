import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { moodUi } from "@/content/mood";

// 상황별 영화 페이지들이 같이 쓰는 틀. 글보다 이미지가 먼저 읽히게, 맨 위 이미지는 좌우 여백 없이 꽉 채운다.
// body가 화면 밖 스크롤을 막아 두었으므로(globals.css) 이 틀 안에서 스크롤한다. 폭은 약관, 소개와 같은 640px.

export const pillLink =
  "inline-flex min-h-11 items-center rounded-full border border-white/15 px-5 text-sm text-ink transition-[color,border-color,scale] duration-150 hover:border-amber/50 hover:text-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";

export const solidLink =
  "inline-flex min-h-12 w-full items-center justify-center rounded-full bg-amber px-6 text-[15px] font-semibold text-black transition-[scale,opacity] duration-150 hover:opacity-90 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";

export default function MoodShell({
  back,
  hero,
  children,
}: {
  back: { href: "/" | "/mood"; label: string };
  hero?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main data-testid="mood-page" tabIndex={0} className="h-dvh overflow-y-auto overscroll-contain">
      <div className="mx-auto w-full max-w-[640px] pb-20 text-[15px] leading-[1.7] text-ink">
        <div className="relative">
          {hero}
          <nav aria-label={back.label} className={hero ? "absolute left-3 top-3" : "px-3 pt-4"}>
            <Link
              href={back.href}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm transition-colors duration-150 ${
                hero ? "bg-black/45 text-white hover:bg-black/60" : "text-ink-muted hover:text-ink"
              }`}
            >
              <ArrowLeft size={16} aria-hidden />
              {back.label}
            </Link>
          </nav>
        </div>
        <div className="px-6">
          {children}
          <footer className="mt-12 border-t border-line pt-6 text-xs text-ink-muted">
            <p>{moodUi.tmdb}</p>
            <p className="mt-1">{moodUi.ottSource}</p>
            <p className="mt-1">{moodUi.tmdbNotice}</p>
          </footer>
        </div>
      </div>
    </main>
  );
}
