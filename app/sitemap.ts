import type { MetadataRoute } from "next";
import { moodPages } from "@/content/mood";
import { siteUrl } from "@/lib/client/site";

// 사이트맵(/sitemap.xml): 검색엔진에 이 사이트의 페이지 목록을 알려 준다.
// 첫 화면, 소개(글로 읽을 수 있는 설명), 처리방침과 약관
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: siteUrl, changeFrequency: "weekly", priority: 1 },
    { url: `${siteUrl}/about`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/mood`, changeFrequency: "weekly", priority: 0.7 },
    ...moodPages.map((page) => ({ url: `${siteUrl}/mood/${page.slug}`, changeFrequency: "monthly" as const, priority: 0.7 })),
    { url: `${siteUrl}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${siteUrl}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ];
}
