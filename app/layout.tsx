import type { Metadata, Viewport } from "next";
// 글꼴은 빌드 중 외부 네트워크에 의존하지 않도록 패키지로 넣는다. 이름은 app/globals.css의 --font-* 값과 맞춘다
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"; // 본문 (조각으로 나뉘어 있어, 화면에 나온 글자가 든 조각만 내려받는다)
import "@fontsource/noto-serif-kr/400.css"; // 인사말, 영화 제목
import "@fontsource/noto-serif-kr/600.css";
import "./globals.css";
import { share } from "@/content/copy";
import { siteUrl } from "@/lib/client/site";
import { isToss } from "@/lib/client/toss";
import GoogleAnalytics from "./components/GoogleAnalytics";

// 모든 화면이 공통으로 쓰는 틀.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  // 검색 결과에 보이는 제목과 설명. 이름만 쓰면 "feelm"을 아는 사람만 찾을 수 있어서,
  // 한글 이름(필름)과 사람들이 실제로 찾는 말(기분에 맞는 영화 추천)을 같이 적는다
  title: "Feelm 필름: 오늘 기분에 맞는 영화 한 편 추천",
  description:
    "오늘 기분을 한 줄 적으면 넷플릭스, 티빙, 쿠팡플레이, 디즈니+, 웨이브, 왓챠에서 바로 볼 영화를 골라 드려요. 가입 없이 무료로 써요.",
  // 검색엔진에 이 페이지의 대표 주소를 알려 준다 (주소 뒤에 ?team=1 같은 값이 붙어도 같은 페이지로 본다)
  alternates: { canonical: "/" },
  // 검색엔진 사이트 소유 확인 (서영님 계정, 2026-11-27). 비밀 값이 아니다(누구나 페이지 소스에서 볼 수 있다).
  // 지우면 소유 확인이 풀리므로 등록 뒤에도 그대로 둔다
  verification: {
    google: "dZpx8TsZvRTza4lNO814B_PUFvtdcKiI-S6eLdwTX3s", // 구글 서치 콘솔
    other: { "naver-site-verification": "dcae53e54f0cd0159a224bc2625cdad15b43cd3b" }, // 네이버 서치어드바이저
  },
  // 카카오톡·슬랙 등에 링크를 붙였을 때 보이는 카드. 문구는 content/copy.ts(서영님 구역)에서 가져온다.
  // 이미지는 app/opengraph-image.png(1200×630)를 Next.js가 알아서 카드 이미지로 붙인다 (탭 아이콘 app/icon.svg와 같은 방식)
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Feelm",
    locale: "ko_KR",
    title: share.title,
    description: share.description,
  },
  // X(트위터)용 카드. 큰 이미지 카드로 보여 준다
  twitter: {
    card: "summary_large_image",
    title: share.title,
    description: share.description,
  },
};

export const viewport: Viewport = {
  themeColor: "#121212",
  width: "device-width",
  initialScale: 1,
  // 토스 미니앱은 두 손가락 확대·축소를 꺼야 한다(출시 체크리스트, 공식 문서 "WebView의 속성 제어하기": maximum-scale=1, user-scalable=no).
  // 웹에서는 접근성을 위해 확대를 막지 않는다
  ...(isToss ? { maximumScale: 1, userScalable: false } : {}),
};

// 글꼴(Pretendard, Noto Serif KR)은 위의 import로 패키지에서 가져온다. 외부 CDN 링크는 두지 않는다
// (토스 미니앱은 외부 주소에 기대지 않아야 하고, 같은 CSS를 패키지와 CDN에서 두 번 받을 이유가 없다)
// 검색엔진과 AI 검색이 "이 사이트가 무엇인지" 읽어 가는 정보(구조화 데이터). 화면에는 보이지 않는다.
// 문구는 화면과 같은 사실만 적는다: 무료, 한국어, 기분을 적으면 영화를 골라 주는 웹 앱
const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Feelm",
  alternateName: "필름",
  url: siteUrl,
  description: share.description,
  applicationCategory: "EntertainmentApplication",
  operatingSystem: "Web",
  inLanguage: "ko",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
  sameAs: ["https://www.instagram.com/feelm.movie", "https://www.youtube.com/@feelm.movie"],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {/* 값은 위에서 우리가 직접 적은 고정 문구뿐이라(사용자 입력 없음) 그대로 넣어도 안전하다 */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
        {children}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
