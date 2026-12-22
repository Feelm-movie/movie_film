"use client";

import "./globals.css";
import { system } from "@/content/system";

// 서비스 전체가 못 뜰 때(위쪽 틀 layout이 깨졌을 때) 마지막으로 보이는 화면. layout을 대신하므로 html과 body를 직접 그린다.
// layout의 글꼴, 구글 애널리틱스는 여기서 불리지 않는다. 글꼴은 globals.css 변수의 뒤쪽 시스템 글꼴로 보인다.
// 틀이 깨진 상태이므로 처음으로는 링크 이동이 아니라 새로 불러오는 이동(a 태그)으로 한다.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>{system.globalError.documentTitle}</title>
        <main
          data-testid="global-error-page"
          className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center"
        >
          <div className="w-full max-w-[640px]">
            <h1 data-testid="global-error-title" className="font-serif text-xl leading-8">
              {system.globalError.title}
            </h1>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-[1.7] text-ink-muted">{system.globalError.body}</p>
            <div className="mt-8 flex flex-col items-center gap-3">
              <button
                type="button"
                data-testid="global-error-retry"
                onClick={() => retry()}
                className="inline-flex min-h-12 min-w-[168px] cursor-pointer items-center justify-center rounded-full bg-amber px-6 text-base font-semibold text-black transition-[background-color,scale] duration-150 hover:bg-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                {system.globalError.retry}
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- layout이 깨진 상태라 Link(화면 안 이동) 대신 새로 불러온다 */}
              <a
                href="/"
                data-testid="global-error-home"
                className="inline-flex min-h-12 min-w-[168px] items-center justify-center rounded-full border border-white/15 px-6 text-base text-ink transition-[color,border-color,scale] duration-150 hover:border-amber/50 hover:text-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                {system.home}
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
