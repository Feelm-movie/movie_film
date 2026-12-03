import type { NextConfig } from "next";

// 토스 앱인토스용 빌드(FEELM_TARGET=toss): 화면만 정적 파일(out/)로 만든다.
// - 서버 API(app/api)·robots·sitemap은 .ts 파일이라 pageExtensions를 tsx로 좁혀 빼고, 화면은 Vercel API를 부른다(NEXT_PUBLIC_API_BASE)
// - 영화 데이터는 서버 함수에만 있고 화면 묶음에는 들어가지 않는다
const toss = process.env.FEELM_TARGET === "toss";

const nextConfig: NextConfig = {
  ...(toss ? { output: "export", pageExtensions: ["tsx"], images: { unoptimized: true } } : {}),
  // 미리 그리기(PPR)는 정적 내보내기와 같이 못 써서 토스용 빌드에서는 끈다
  cacheComponents: !toss,
  // 예전 엔진(lib/server/localEngine.ts)이 실행 중에 읽는 영화 데이터. 배포 묶음에 넣어 둔다
  outputFileTracingIncludes: {
    "/api/recommend": ["./data/local/movies.rag.json", "./data/local/movies.vec.bin","./data/local/otts.json", "./data/local/coupang-matched.json"],
  },
  partialPrefetching: !toss,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
