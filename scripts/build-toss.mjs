// 토스 앱인토스용 빌드: `npm run build:toss`
//   1) next build → out/ 폴더에 화면 파일만 만든다 (정적 내보내기)
//   2) ait build  → out/을 묶어 저장소 맨 위에 <appName>.ait를 만든다 (콘솔에 올리는 파일)
// 화면은 서버 API를 NEXT_PUBLIC_API_BASE 주소로 부른다. 따로 주지 않으면 운영 주소를 쓴다.
//   다른 서버로 시험할 때: NEXT_PUBLIC_API_BASE=http://127.0.0.1:3300 npm run build:toss
//   .ait 묶기를 빼고 화면 파일만 만들 때: npm run build:toss -- --no-bundle
// 업로드(ait deploy)는 하지 않는다. 키가 필요한 일이라 사람이 직접 한다.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
const bundle = !process.argv.includes("--no-bundle");
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "https://moviefilm-kappa.vercel.app";

// 1) 정적 빌드. 내 컴퓨터에서 빌드하면 사이트 주소 기본값이 localhost가 되어 공유 정보(meta)에 남으므로 운영 주소를 넣어 준다
const env = {
  ...process.env,
  FEELM_TARGET: "toss",
  NEXT_PUBLIC_API_BASE: API_BASE,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL || new URL(API_BASE).host,
};
const next = require.resolve("next/dist/bin/next");
const built = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env });
if (built.status !== 0) process.exit(built.status ?? 1);
if (!existsSync(join(ROOT, "out", "index.html"))) {
  console.error("\nout/index.html이 없어요. 화면 빌드가 끝나지 않았어요.");
  process.exit(1);
}
if (!bundle) process.exit(0);

// 2) .ait 묶기. 설정 파일(apps-in-toss.config.ts)의 appName이 파일 이름이 된다
const appName = readFileSync(join(ROOT, "apps-in-toss.config.ts"), "utf8").match(/appName:\s*["']([^"']+)["']/)?.[1];
if (!appName) {
  console.error("\napps-in-toss.config.ts에서 appName을 못 찾았어요.");
  process.exit(1);
}
const aitPath = join(ROOT, `${appName}.ait`);
rmSync(aitPath, { force: true }); // 예전 묶음이 남아 새것으로 착각하지 않게
// bin 경로는 패키지가 밖으로 열어 둔 주소가 아니라서, 열어 둔 package.json 옆에서 찾는다
const ait = join(dirname(require.resolve("@apps-in-toss/web-framework/package.json")), "bin", "ait.js");
const bundled = spawnSync(process.execPath, [ait, "build"], { stdio: "inherit", env: process.env });
if (bundled.status !== 0 || !existsSync(aitPath)) {
  console.error(`\n.ait 묶기에 실패했어요 (종료 코드 ${bundled.status ?? "없음"}).`);
  process.exit(bundled.status || 1);
}
console.log(`\n${appName}.ait 만들었어요 (${(statSync(aitPath).size / 1024 / 1024).toFixed(1)}MB)`);

// 윈도우에서 묶으면 번들 안 파일 이름에 역슬래시(\)가 들어간다(SDK 3.13.0 도구가 윈도우 경로를 그대로 씀).
// 토스가 이를 고쳐 주는지는 문서에 없다. QR 테스트에서 화면이 하얗게 뜨면 이것부터 의심하고, 리눅스에서 묶는다
if (readFileSync(aitPath).includes(Buffer.from("sources/_next\\"))) {
  console.warn("주의: 번들 안 파일 이름에 역슬래시가 있어요(윈도우에서 묶음). 토스 앱에서 흰 화면이 뜨면 리눅스나 맥에서 다시 묶어 주세요.");
}
