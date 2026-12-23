import Link from "next/link";
import type { Metadata } from "next";
import { moodPages, moodUi } from "@/content/mood";
import { tmdbImage } from "@/lib/client/tmdb";
import MoodShell, { solidLink } from "./MoodShell";

// 상황별 영화 페이지 목록(/mood). 상황마다 그 영화의 한 장면을 카드로 보여 준다. 문구와 목록은 content/mood.ts

export const metadata: Metadata = {
  title: moodUi.indexMetaTitle,
  description: moodUi.indexDescription,
  alternates: { canonical: "/mood" },
  openGraph: { type: "website", url: "/mood", siteName: "Feelm", locale: "ko_KR", title: moodUi.indexMetaTitle, description: moodUi.indexDescription },
};

export default function MoodIndexPage() {
  return (
    <MoodShell back={{ href: "/", label: moodUi.home }}>
      <header className="mt-2">
        <h1 className="font-serif text-[28px] leading-10">{moodUi.indexTitle}</h1>
        <p className="mt-2 text-ink-muted">{moodUi.indexLead}</p>
      </header>
      <ul className="mt-6 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3">
        {moodPages.map((page, i) => (
          <li key={page.slug} className="min-w-0">
            <Link href={`/mood/${page.slug}`} className="group relative block overflow-hidden rounded-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={tmdbImage(page.movies[0].poster, "w342")}
                alt=""
                width={342}
                height={513}
                loading={i < 4 ? "eager" : "lazy"}
                className="aspect-[2/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
              />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pb-3 pt-12">
                <span className="block break-keep font-serif text-[17px] leading-6 text-white">{page.short}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8">
        <Link href="/" className={solidLink}>
          {moodUi.cta}
        </Link>
      </p>
    </MoodShell>
  );
}
