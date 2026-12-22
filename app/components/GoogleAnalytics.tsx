import Script from "next/script";
import {
  APP_VERSION,
  GA_ID,
  MY_OTT_KEY,
  OTT_TOTAL,
  TEAM_KEY,
  PROFILE_KEY,
  AGE_GROUPS,
  GENDERS,
} from "@/lib/client/analytics";
import { isToss, platform } from "@/lib/client/toss";

// GA4 설치 (측정 계획서 1번). 측정 ID는 브라우저에 그대로 보이는 공개 값이다.
// 실제 서비스 주소에서만 붙인다. 내 컴퓨터와 PR 미리보기 주소의 테스트 클릭이 실제 데이터에 섞이지 않게 하려는 것.
// 토스 미니앱용 정적 빌드(npm run build:toss)는 Vercel 밖에서 만들어서 VERCEL_ENV가 없다. 이 빌드는 만들 때부터 출시용이므로 따로 붙인다.
// GA4는 앱인토스 운영자가 분석 목적 사용이 무방하다고 답했다(2026-12-09 개발자 커뮤니티). 개인정보·민감 정보는 보내지 않는다.
//
// 첫 화면 조회(page_view)는 GA가 알아서 보내게 두지 않고 직접 보낸다.
// 이유: 이 GA 속성에서는 config에 넣은 값(app_version, traffic_type, send_page_view)이 적용되지 않아서,
//       알아서 나가는 page_view에는 버전도 팀원 표시도 붙지 않는다 (2026-11-26, 실제 전송 내용으로 확인).
// 방법: ① 잠깐 전송을 막아 두고(ga-disable) ② 팀원이면 set으로 traffic_type을 정하고 ③ 설정이 끝난 뒤 막은 것을 풀고
//       ④ page_view를 직접 보낸다. set으로 정한 traffic_type은 스크롤 같은 자동 이벤트에도 붙는다.
// - app_version: 서비스 버전 (계획서 2-1)
// - traffic_type=internal: 팀원 접속 표시. ?team=1로 한 번 들어오면 브라우저에 기억한다 (계획서 2-3). ?team=0이면 지운다
// - platform: toss(토스 미니앱) 또는 web. set으로 정해서 모든 이벤트에 붙는다. GA에서 이벤트 매개변수 platform을 맞춤 측정기준으로 등록해야 보고서에 나온다
// - 토스 QR 테스트 주소(*.private-apps.tossmini.com)에서 연 것은 팀원 접속과 같이 traffic_type=internal로 표시한다(실제 이용자 수에 섞이지 않게)
// - 사용자 속성 my_ott: 전에 고른 OTT가 브라우저에 남아 있으면 page_view부터 붙인다 (계획서 7번). 고르는 순간에는 화면 코드가 다시 정한다.
//   이것도 config가 아니라 set으로 정한다 (config에 넣으면 적용되지 않는다)
const init = `
window.dataLayer = window.dataLayer || [];
window.gtag = function () { window.dataLayer.push(arguments); };
(function () {
  var id = ${JSON.stringify(GA_ID)};
  var off = "ga-disable-" + id;
  var internal = false;
  try {
    var team = new URLSearchParams(location.search).get("team");
    if (team === "1") localStorage.setItem(${JSON.stringify(TEAM_KEY)}, "1");
    if (team === "0") localStorage.removeItem(${JSON.stringify(TEAM_KEY)});
    internal = localStorage.getItem(${JSON.stringify(TEAM_KEY)}) === "1";
  } catch (e) {}
  ${isToss ? 'if (location.hostname.indexOf(".private-apps.tossmini.com") > 0) internal = true;' : ""}
  var myOtt = null;
  try {
    var saved = JSON.parse(localStorage.getItem(${JSON.stringify(MY_OTT_KEY)}) || "null");
    if (Array.isArray(saved)) {
      // lib/client/analytics.ts의 ottValue와 같은 규칙: 알파벳순, 다 고르면 all, 상관없어요는 any
      var picked = saved.filter(function (v, i) { return saved.indexOf(v) === i; }).sort();
      myOtt = picked.length === 0 ? "any" : picked.length >= ${OTT_TOTAL} ? "all" : picked.join(",");
    }
  } catch (e) {}
  window[off] = true;
  window.gtag("js", new Date());
  window.gtag("set", { platform: ${JSON.stringify(platform)} });
  if (internal) window.gtag("set", { traffic_type: "internal" });
  if (myOtt) window.gtag("set", "user_properties", { my_ott: myOtt });
  // 온보딩에서 고른 나이대와 성별: 정해 둔 값일 때만 붙인다
  try {
    var prof = JSON.parse(localStorage.getItem(${JSON.stringify(PROFILE_KEY)}) || "null");
    if (prof && ${JSON.stringify(AGE_GROUPS)}.indexOf(prof.age_group) >= 0 && ${JSON.stringify(GENDERS)}.indexOf(prof.gender) >= 0)
      window.gtag("set", "user_properties", { age_group: prof.age_group, gender: prof.gender });
  } catch (e) {}
  window.gtag("config", id);
  window.dataLayer.push(function () { window[off] = false; });
  window.gtag("event", "page_view", { app_version: ${JSON.stringify(APP_VERSION)} });
})();
`;

export default function GoogleAnalytics() {
  // VERCEL_ENV는 Vercel이 배포마다 넣어 주는 값이다: production(실제 서비스 주소) / preview(PR 미리보기 주소).
  // 내 컴퓨터에는 이 값이 없으므로, 개발 서버와 미리보기 주소에서는 GA가 붙지 않는다.
  // 토스용 빌드(isToss)만 예외로 붙는다. npm run build:toss는 개발 서버가 아니라 출시용 빌드를 만드는 명령이다
  if (!isToss && process.env.VERCEL_ENV !== "production") return null;
  return (
    <>
      <Script id="ga-init" strategy="afterInteractive">
        {init}
      </Script>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
        strategy="afterInteractive"
      />
    </>
  );
}
