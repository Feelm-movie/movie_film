import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { CONTACT_EMAIL, LEGAL_OPERATOR, legalUi, type LegalBlock, type LegalDoc } from "@/content/legal";

// 개인정보 처리방침(app/privacy)과 이용약관(app/terms)이 같이 쓰는 화면 틀. 문구는 content/legal.ts에서 가져온다.
// 앞에 밑줄(_)이 붙은 폴더라서 주소로는 열리지 않는다.
// body가 화면 밖 스크롤을 막아 두었으므로(globals.css), 긴 글은 이 틀 안에서 스크롤한다.
// 본문 폭 640px, 좌우 여백 24px, 글자 15px에 줄간 1.7. 색은 globals.css 토큰만 쓴다.

/** 문서마다 제목, 설명, 대표 주소를 알려 준다. 첫 화면의 대표 주소(/)를 그대로 물려받지 않게 따로 정한다 */
export function legalMetadata(doc: LegalDoc): Metadata {
  const title = `${doc.title} | Feelm`;
  const path = `/${doc.slug}`;
  return {
    title,
    description: doc.description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, siteName: "Feelm", locale: "ko_KR", title, description: doc.description },
  };
}

const pillLink =
  "inline-flex min-h-11 items-center rounded-full border border-white/15 px-5 text-sm text-ink transition-[color,border-color,scale] duration-150 hover:border-amber/50 hover:text-amber-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";

function Block({ block }: { block: LegalBlock }) {
  switch (block.kind) {
    case "p":
      return <p className="mt-3">{block.text}</p>;

    case "list":
      return (
        <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-ink-muted">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );

    case "facts":
      // 표 대신 카드. 폰 360px에서도 "이름: 내용"이 위아래로 쌓여 옆으로 밀리지 않는다
      return (
        <ul className="mt-4 space-y-3">
          {block.cards.map((card) => (
            <li key={card.title} className="min-w-0 rounded-2xl border border-line bg-surface p-4">
              <h3 className="break-words font-semibold text-ink">{card.title}</h3>
              <dl className="mt-3 space-y-3">
                {card.rows.map((row) => (
                  <div key={row.label}>
                    <dt className="text-xs text-ink-muted">{row.label}</dt>
                    <dd className="mt-0.5 break-words">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      );

    case "link":
      return (
        <p className="mt-3">
          <Link href={block.href} className={pillLink}>
            {block.label}
          </Link>
        </p>
      );

    case "contact":
      // 이메일은 content/legal.ts의 CONTACT_EMAIL. 비어 있으면 자리만 알려 준다
      return (
        <div data-testid="legal-contact" className="mt-3 rounded-2xl border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">{block.role}</p>
          <p className="mt-1">
            {legalUi.contactName}: {LEGAL_OPERATOR}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2">
            <span>{legalUi.contactMail}:</span>
            {CONTACT_EMAIL ? (
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                data-testid="legal-contact-mail"
                className="inline-flex min-h-11 items-center break-all underline underline-offset-4 hover:text-amber-soft"
              >
                {CONTACT_EMAIL}
              </a>
            ) : (
              <span data-testid="legal-contact-pending" className="text-ink-muted">
                {legalUi.contactPending}
              </span>
            )}
          </p>
        </div>
      );
  }
}

export default function LegalDocument({ doc }: { doc: LegalDoc }) {
  const other =
    doc.slug === "privacy"
      ? { label: legalUi.termsLabel, href: "/terms" as const }
      : { label: legalUi.privacyLabel, href: "/privacy" as const };

  return (
    <main data-testid="legal-page" data-doc={doc.slug} tabIndex={0} className="h-dvh overflow-y-auto overscroll-contain">
      <div className="mx-auto w-full max-w-[640px] px-6 pb-20 pt-4 text-[15px] leading-[1.7] text-ink">
        <nav aria-label={legalUi.home}>
          <Link
            href="/"
            data-testid="legal-home"
            className="-ml-3 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-ink-muted transition-colors duration-150 hover:text-ink"
          >
            <ArrowLeft size={16} aria-hidden />
            {legalUi.home}
          </Link>
        </nav>

        <header className="mt-4">
          <h1 data-testid="legal-title" className="font-serif text-2xl leading-9">
            {doc.title}
          </h1>
          <p data-testid="legal-effective" className="mt-2 text-sm text-ink-muted">
            {legalUi.effective}
          </p>
          <p className="mt-4">{doc.lead}</p>
        </header>

        {doc.sections.map((section) => (
          <section key={section.id} id={section.id} data-testid={`legal-section-${section.id}`} className="mt-10 scroll-mt-6">
            <h2 className="font-serif text-lg leading-7">{section.title}</h2>
            {section.blocks.map((block, i) => (
              <Block key={i} block={block} />
            ))}
          </section>
        ))}

        <footer className="mt-12 border-t border-line pt-6">
          <p className="text-xs text-ink-muted">{legalUi.otherDocs}</p>
          <p className="mt-2 flex flex-wrap gap-3">
            <Link href={other.href} data-testid="legal-other" className={pillLink}>
              {other.label}
            </Link>
            <Link href="/" className={pillLink}>
              {legalUi.home}
            </Link>
          </p>
        </footer>
      </div>
    </main>
  );
}
