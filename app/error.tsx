"use client";

import Link from "next/link";
import { system } from "@/content/system";

// 화면 일부에서 문제가 났을 때(app/error.tsx). 위쪽 틀(layout)은 그대로 살아 있다.
// 오류 이름과 내용은 화면에 보이지 않는다. 다시 시도하거나 처음으로 돌아가는 길만 준다.
// retry는 Next.js 16.3부터 정식으로 쓰는 값이다(error는 받기만 하고 쓰지 않는다).
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main data-testid="error-page" className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      <div className="w-full max-w-[640px]">
        <h1 data-testid="error-title" className="font-serif text-xl leading-8">
          {system.error.title}
        </h1>
        <p className="mt-3 whitespace-pre-line text-[15px] leading-[1.7] text-ink-muted">{system.error.body}</p>
        <div className="mt-8 flex flex-col items-center gap-3">
          <button
            type="button"
            data-testid="error-retry"
            onClick={() => retry()}
            className="inline-flex min-h-12 min-w-[168px] cursor-pointer items-center justify-center rounded-full bg-amber px-6 text-base font-semibold text-black transition-[background-color,scale] duration-150 hover:bg-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            {system.error.retry}
          </button>
          <Link
            href="/"
            data-testid="error-home"
            className="inline-flex min-h-12 min-w-[168px] items-center justify-center rounded-full border border-white/15 px-6 text-base text-ink transition-[color,border-color,scale] duration-150 hover:border-amber/50 hover:text-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            {system.home}
          </Link>
        </div>
      </div>
    </main>
  );
}
