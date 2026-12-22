import type { GaEvent } from "@/types/api";

// GA4 이벤트 전송. GA 스크립트(gtag)는 app/components/GoogleAnalytics.tsx가 붙인다.
// 스크립트가 없을 때(개발 중, 광고 차단기)는 아무 일도 하지 않는다.
// ⚠️ 사용자가 쓴 문장은 절대 넣지 않는다. 감정·영화 ID 같은 범주 값만 보낸다.

type Params = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

// GA 측정 ID. 사이트 코드에 들어가는 공개 값이다 (측정 계획서 1번)
export const GA_ID = "G-5313YGF4BB";

// 모든 이벤트에 붙는 버전 값. Vercel 환경변수로 넣는다 (첫 배포부터 v1, 측정 계획서 2-1)
// 환경변수가 빠졌거나 비어 있어도 v1로 나간다. v0는 쓰지 않는 값이라 기본값으로 두지 않는다 (개발 가이드 6절)
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "v1";

// 팀원 접속 표시를 기억하는 브라우저 저장소 이름. ?team=1로 들어오면 "1"이 저장된다
export const TEAM_KEY = "feelm:team";

// 내 OTT를 기억하는 브라우저 저장소 이름. 값은 OTT ID 배열(JSON)이고, 빈 배열은 "상관없어요"다
export const MY_OTT_KEY = "feelm:my_ott";

/** 고를 수 있는 OTT 개수 (types/api.ts의 OttId 6개). 다 고르면 "all"로 보낸다 */
export const OTT_TOTAL = 6;

/**
 * 고른 OTT를 GA로 보내는 글자 모양으로 바꾼다 (서영 확인, 2026-11-26).
 * - 알파벳순으로 정렬한다: 고른 순서가 달라도 같은 조합이면 같은 값이 되게 (예: "netflix,tving")
 * - 다 고르면 "all": GA 사용자 속성은 36자까지라 6개를 다 쓰면(41자) 뒤가 잘린다. 5개까지는 가장 길어도 35자
 * - "상관없어요"는 "any"
 */
export function ottValue(list: readonly string[]) {
  const sorted = [...new Set(list)].sort();
  if (sorted.length === 0) return "any";
  if (sorted.length >= OTT_TOTAL) return "all";
  return sorted.join(",");
}

function isInternal() {
  try {
    return window.localStorage.getItem(TEAM_KEY) === "1";
  } catch {
    return false; // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)
  }
}

export function track(event: GaEvent, params: Params = {}) {
  if (typeof window === "undefined" || !window.gtag) return;
  try {
    const sent: Record<string, string | number> = { app_version: APP_VERSION };
    if (isInternal()) sent.traffic_type = "internal";
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      // 참·거짓 값은 "true"/"false" 글자로 통일한다 (측정 계획서 3번)
      sent[key] = typeof value === "boolean" ? String(value) : value;
    }
    window.gtag("event", event, sent);
  } catch {
    // 광고 차단기 등으로 실패해도 화면 동작은 막지 않는다
  }
}

// 온보딩에서 고른 나이대와 성별 (12/22 태오). 이 기기에만 저장하고, GA에는 사용자 속성으로 붙인다.
// 이름, 연락처, 생년월일처럼 누구인지 알 수 있는 값은 받지 않는다
export const PROFILE_KEY = "feelm:profile";
export const AGE_GROUPS = ["10s", "20s", "30s", "40s", "50plus"] as const;
export const GENDERS = ["female", "male", "none"] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];
export type Gender = (typeof GENDERS)[number];

/** 나이대와 성별을 이 기기에 기억하고 GA 사용자 속성(age_group, gender)으로 붙인다 */
export function setProfileProperty(age: AgeGroup, gender: Gender) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PROFILE_KEY,
      JSON.stringify({ age_group: age, gender }),
    );
  } catch {
    // 저장소를 쓸 수 없어도 화면 동작은 막지 않는다
  }
  try {
    window.gtag?.("set", "user_properties", { age_group: age, gender });
  } catch {
    // 실패해도 화면 동작은 막지 않는다
  }
}

/**
 * GA 사용자 속성 my_ott: 이 사용자가 고른 OTT. OTT별로 지표를 나눠 보는 데 쓴다 (설계 문서 Tracking, 측정 계획서 7번).
 * 이벤트에 붙는 값이 아니라 사용자에게 붙는 값이라, 한 번 정하면 그 뒤의 모든 이벤트에 적용된다.
 */
export function setMyOttProperty(list: readonly string[]) {
  if (typeof window === "undefined" || !window.gtag) return;
  try {
    window.gtag("set", "user_properties", { my_ott: ottValue(list) });
  } catch {
    // 실패해도 화면 동작은 막지 않는다
  }
}
