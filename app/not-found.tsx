import type { Metadata } from "next";
import Link from "next/link";
import { system } from "@/content/system";

// 없는 주소(404). 서버에서 그려지는 화면이라 가볍다(이 파일은 모든 화면에 같이 실려 가므로 클라이언트 코드를 넣지 않는다).
// 문구는 content/system.ts. 색은 globals.css 토큰만 쓴다.
export const metadata: Metadata = { title: system.notFound.documentTitle };

export default function NotFound() {
  return (
    <main data-testid="not-found-page" className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      <div className="w-full max-w-[640px]">
        <h1 data-testid="not-found-title" className="font-serif text-xl leading-8">
          {system.notFound.title}
        </h1>
        <p className="mt-3 whitespace-pre-line text-[15px] leading-[1.7] text-ink-muted">{system.notFound.body}</p>
        <Link
          href="/"
          data-testid="not-found-home"
          className="mt-8 inline-flex min-h-12 min-w-[168px] items-center justify-center rounded-full bg-amber px-6 text-base font-semibold text-black transition-[background-color,scale] duration-150 hover:bg-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {system.home}
        </Link>
      </div>
    </main>
  );
}
