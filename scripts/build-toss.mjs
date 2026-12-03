// 토스 앱인토스용 정적 빌드: `npm run build:toss` → out/ 폴더에 화면 파일만 만든다.
// 화면은 서버 API를 NEXT_PUBLIC_API_BASE 주소로 부른다. 따로 주지 않으면 운영 주소를 쓴다.
//   다른 서버로 시험할 때: NEXT_PUBLIC_API_BASE=http://127.0.0.1:3300 npm run build:toss
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const env = {
  ...process.env,
  FEELM_TARGET: "toss",
  NEXT_PUBLIC_API_BASE: process.env.NEXT_PUBLIC_API_BASE || "https://moviefilm-kappa.vercel.app",
};
const next = require.resolve("next/dist/bin/next");
const r = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env });
process.exit(r.status ?? 1);
