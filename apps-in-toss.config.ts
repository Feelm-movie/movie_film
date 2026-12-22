import { defineConfig } from "@apps-in-toss/web-framework/config";

// 토스 앱인토스(미니앱) 설정. npm run build:toss가 마지막에 읽어서 <appName>.ait 묶음을 만든다.
// 필드는 @apps-in-toss/web-framework 3.13.0의 타입 정의(dist/config.d.ts)에 맞췄다.
export default defineConfig({
  // 앱 이름이 바뀔 때 고치는 곳은 여기 한 줄이다(scripts/build-toss.mjs가 이 값을 읽는다).
  // 콘솔에 등록한 appName과 글자까지 같아야 하고, 다르면 업로드가 실패한다. 등록한 뒤에는 바꿀 수 없다.
  // 지금 값은 임시다. 바꾸면 서버의 CORS_ORIGINS(.env.example)에 적는 주소 두 개도 같은 이름으로 바꾼다.
  appName: "feelm",

  permissions: [], // 카메라, 위치, 사진, 연락처, 마이크, 클립보드를 쓰지 않는다

  // 맨 위 막대는 토스가 그려 주는 것을 그대로 쓴다. 뒤로 가기는 이 막대 것만 보이게 하고 화면에는 따로 만들지 않는다.
  // 막대의 뒤로 가기 버튼과 안드로이드 기기 뒤로 가기는 backEvent로 들어온다(lib/client/toss.ts, HomeShell.tsx).
  // 지금 화면은 어두운 테마라 막대도 토스 기본(밝은 바탕)을 그대로 둔다.
  // 토스가 어두운 테마를 허락하면 theme: "dark"와 transparentBackground: true를 검토한다
  navigationBar: {
    withBackButton: true,
    withHomeButton: false,
    theme: "light",
  },

  webView: {
    bounces: false, // iOS 끝에서 튕기는 효과 끄기
    overScrollMode: "never", // 안드로이드 끝 번짐 효과 끄기
    // iOS에서 화면 옆을 밀어 뒤로 가는 동작은 끈다. 뒤로 가기는 토스 막대의 버튼(backEvent)으로만 받는다
    allowsBackForwardNavigationGestures: false,
  },

  // Next.js 정적 내보내기(output: "export") 결과 폴더. next.config.ts가 FEELM_TARGET=toss일 때 만든다
  webBundleDir: "out",
});
