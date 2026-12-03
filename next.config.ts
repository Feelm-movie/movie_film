import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // 예전 엔진(lib/server/localEngine.ts)이 실행 중에 읽는 영화 데이터. 배포 묶음에 넣어 둔다
  outputFileTracingIncludes: {
    "/api/recommend": ["./data/local/movies.rag.json", "./data/local/movies.vec.bin","./data/local/otts.json", "./data/local/coupang-matched.json"],
  },
  partialPrefetching: true,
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
