import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MOOD_DATE, moodPages, moodUi } from "@/content/mood";
import { tmdbImage } from "@/lib/client/tmdb";
import { siteUrl } from "@/lib/client/site";
import MoodShell, { solidLink } from "../MoodShell";

// 상황별 영화 페이지(/mood/after-work-tired 등). 검색으로 들어온 사람이 처음 보는 화면이다.
// 글로 설명하지 않고 이미지로 읽히게 한다: 맨 위에 첫 번째 영화의 한 장면, 그 아래 포스터 다섯 장.
// 문구와 영화 목록은 content/mood.ts. 목록에 없는 주소는 404

export function generateStaticParams() {
  return moodPages.map((page) => ({ slug: page.slug }));
}

const find = (slug: string) => moodPages.find((page) => page.slug === slug);

export async function generateMetadata({ params }: PageProps<"/mood/[slug]">): Promise<Metadata> {
  const page = find((await params).slug);
  if (!page) return {};
  const title = `${page.metaTitle} | Feelm`;
  const path = `/mood/${page.slug}`;
  const description = `${page.lead} ${page.movies.map((movie) => movie.title).join(", ")}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, siteName: "Feelm", locale: "ko_KR", title, description },
  };
}

export default async function MoodPage({ params }: PageProps<"/mood/[slug]">) {
  const page = find((await params).slug);
  if (!page) notFound();

  // 검색엔진이 이 페이지를 "영화 목록"으로 읽어 가게 하는 정보. 화면에 보이는 영화와 순서가 같다
  const listData = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: page.title,
    url: `${siteUrl}/mood/${page.slug}`,
    itemListElement: page.movies.map((movie, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: { "@type": "Movie", name: movie.title, url: `https://www.themoviedb.org/movie/${movie.id}` },
    })),
  };

  const hero = (
    <div className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={tmdbImage(page.still, "w780")}
        alt={`${page.stillTitle}의 한 장면`}
        width={780}
        height={439}
        className="aspect-[4/5] w-full object-cover sm:aspect-[16/10]"
      />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#121212] via-[#121212]/70 to-transparent px-6 pb-5 pt-24">
        <h1 className="break-keep font-serif text-[30px] leading-[1.3] text-white">{page.title}</h1>
      </div>
    </div>
  );

  return (
    <MoodShell back={{ href: "/mood", label: moodUi.all }} hero={hero}>
      {/* 값은 content/mood.ts의 고정 문구뿐이라(사용자 입력 없음) 그대로 넣어도 안전하다 */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(listData) }} />

      <p className="mt-1 font-serif text-[17px] leading-7 text-amber-soft">“{page.sentence}”</p>

      <h2 className="mt-8 text-xs text-amber-soft">{moodUi.pickLabel}</h2>
      <ul className="mt-3 space-y-6">
        {page.movies.map((movie, i) => (
          <li key={movie.id} className="flex gap-4">
            {/* 포스터는 TMDB 주소를 그대로 쓴다(앱의 다른 화면과 같은 방식) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={tmdbImage(movie.poster, "w342")}
              alt={`${movie.title} 포스터`}
              width={342}
              height={513}
              loading={i === 0 ? "eager" : "lazy"}
              className="aspect-[2/3] w-[44%] shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0 self-center">
              <h3 className="break-keep font-serif text-[20px] leading-7">{movie.title}</h3>
              <p className="text-sm text-ink-muted">{movie.year}</p>
              <p className="mt-2 break-keep text-sm leading-6">{movie.line}</p>
              {movie.ott.length > 0 && <p className="mt-2 text-xs text-ink-muted">{movie.ott.join(", ")}</p>}
            </div>
          </li>
        ))}
      </ul>

      <section className="mt-10">
        <p className="break-keep text-center font-serif text-[19px] leading-8">{moodUi.ctaBody}</p>
        <p className="mt-4">
          <Link href="/" className={solidLink}>
            {moodUi.cta}
          </Link>
        </p>
      </section>

      <p className="mt-6 text-center text-xs text-ink-muted">{moodUi.dated(MOOD_DATE)}</p>
    </MoodShell>
  );
}
