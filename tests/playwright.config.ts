import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// 화면 자동 테스트 설정 (개발 가이드 7절). 실행: npm run test:e2e
// - 서버 응답은 모두 테스트가 가짜로 바꿔 끼운다(tests/helpers.ts). 실제 AI·TMDB를 부르지 않아서 비용이 들지 않고, 결과가 매번 같다.
// - 화면은 빌드한 결과물을 3210 포트에 띄워서 본다. 이미 떠 있으면 그대로 쓴다.
// - 브라우저: 기본은 Playwright가 내려받은 크롬(처음 한 번 `npx playwright install chromium`).
//   내 컴퓨터에 깔린 엣지·크롬을 쓰려면 PW_CHANNEL=msedge (또는 chrome)를 붙여 실행한다.
const PORT = 3210;

export default defineConfig({
  testDir: ".",
  // 실패했을 때의 화면 캡처 등은 저장소 밖(임시 폴더)에 둔다. 저장소에 파일이 생기지 않게 하려는 것
  outputDir: path.join(os.tmpdir(), "feelm-e2e"),
  reporter: [["list"]],
  fullyParallel: true,
  timeout: 30_000,
  // 깃허브 자동 검사 컴퓨터는 느려서 시간 초과가 날 수 있다. 거기서만 한 번 더 해 보고, 두 번째에 통과한 것은 "flaky"로 따로 적힌다
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    locale: "ko-KR",
    // 움직임 줄이기 설정으로 돌려서 고르는 과정 연출(약 12초)을 짧게 넘긴다. 연출 자체는 core.spec.ts에서 한 번 따로 본다
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
    { name: "pc", use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    cwd: path.join(__dirname, ".."),
    url: `http://localhost:${PORT}`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
  },
});
