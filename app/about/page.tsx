import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { about } from "@/content/about";

// Feelm 소개(/about). 첫 화면은 입력창 하나뿐이라 검색엔진과 AI 검색이 읽어 갈 글이 거의 없다.
// 그래서 "무엇인지, 어떻게 쓰는지, 자주 묻는 것"을 글로 적은 페이지를 따로 둔다. 문구는 content/about.ts.
// 화면 틀은 약관 페이지(app/_legal/LegalDocument.tsx)와 같은 폭과 글자 크기를 쓴다.

const path = `/${about.slug}`;

export const metadata: Metadata = {
  title: about.metaTitle,
  description: about.description,
  // 첫 화면의 대표 주소(/)를 물려받지 않게 따로 정한다
  alternates: { canonical: path },
  openGraph: { type: "website", url: path, siteName: "Feelm", locale: "ko_KR", title: about.metaTitle, description: about.description },
};

// 자주 묻는 것을 검색엔진이 질문과 답으로 읽어 가게 하는 정보. 화면에 보이는 글자와 똑같은 내용만 넣는다
const faqData = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: about.faq.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
};

const pillLink =
  "inline-flex min-h-11 items-center rounded-full border border-white/15 px-5 text-sm text-ink transition-[color,border-color,scale] duration-150 hover:border-amber/50 hover:text-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";

export default function AboutPage() {
  return (
    <main data-testid="about-page" tabIndex={0} className="h-dvh overflow-y-auto overscroll-contain">
      {/* 값은 content/about.ts의 고정 문구뿐이라(사용자 입력 없음) 그대로 넣어도 안전하다 */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqData) }} />
      <div className="mx-auto w-full max-w-[640px] px-6 pb-20 pt-4 text-[15px] leading-[1.7] text-ink">
        <nav aria-label={about.home}>
          <Link
            href="/"
            className="-ml-3 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-ink-muted transition-colors duration-150 hover:text-ink"
          >
            <ArrowLeft size={16} aria-hidden />
            {about.home}
          </Link>
        </nav>

        <header className="mt-4">
          <h1 className="font-serif text-2xl leading-9">{about.title}</h1>
          <p className="mt-4">{about.lead}</p>
          <p className="mt-5">
            <Link href="/" className={pillLink}>
              {about.start}
            </Link>
          </p>
        </header>

        {about.sections.map((section) => (
          <section key={section.id} id={section.id} className="mt-10 scroll-mt-6">
            <h2 className="font-serif text-lg leading-7">{section.title}</h2>
            {"steps" in section ? (
              <ol className="mt-3 list-decimal space-y-2 pl-5 marker:text-ink-muted">
                {section.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : (
              section.paragraphs.map((text) => (
                <p key={text} className="mt-3">
                  {text}
                </p>
              ))
            )}
          </section>
        ))}

        <section id="faq" className="mt-10 scroll-mt-6">
          <h2 className="font-serif text-lg leading-7">{about.faqTitle}</h2>
          {about.faq.map((item) => (
            <div key={item.q} className="mt-5">
              <h3 className="font-semibold">{item.q}</h3>
              <p className="mt-1">{item.a}</p>
            </div>
          ))}
        </section>

        <footer className="mt-12 border-t border-line pt-6">
          <p className="flex flex-wrap gap-3">
            <Link href="/" className={pillLink}>
              {about.start}
            </Link>
            <Link href="/mood" className={pillLink}>
              {about.moodLink}
            </Link>
          </p>
        </footer>
      </div>
    </main>
  );
}
