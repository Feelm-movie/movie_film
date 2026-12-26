import { DEVICE_PATTERN } from "@/types/api";

// 토스 앱인토스(미니앱) 안에서만 동작하는 것을 모아 둔 파일. 화면 코드는 토스 SDK를 직접 부르지 않고 여기 함수만 쓴다.
// - SDK(@apps-in-toss/web-framework)는 토스용 빌드(npm run build:toss)에서만 불러온다.
//   웹(Vercel) 빌드에서는 loadSdk의 조건이 false로 굳어서 import() 줄이 번들에서 통째로 빠진다.
// - SDK를 못 불러오거나(토스 밖 브라우저, 오래된 토스 앱) 호출이 실패해도 화면은 웹과 똑같이 동작한다. 여기서는 오류를 밖으로 던지지 않는다.
// - 쓰는 함수는 SDK 3.13.0 타입 정의 기준이다: graniteEvent, Screen.close, Device.openURL, User.getAnonymousKey, Analytics.log, Share, File.saveBase64

/** 토스용 정적 빌드인지. next.config.ts가 빌드할 때 "toss" 또는 "web"으로 박아 넣는다 */
export const isToss = process.env.NEXT_PUBLIC_FEELM_TARGET === "toss";

/** GA4에 platform 값으로 붙이는 이름. 토스에서 온 이벤트와 웹에서 온 이벤트를 나눠 보려는 것 */
export const platform: "toss" | "web" = isToss ? "toss" : "web";

type Sdk = typeof import("@apps-in-toss/web-framework");

let sdkLoading: Promise<Sdk | null> | null = null;

/** 토스 SDK. 토스용 빌드가 아니거나 불러오지 못하면 null */
function loadSdk(): Promise<Sdk | null> {
  // ⚠️ 이 조건은 isToss 변수가 아니라 process.env를 직접 적어야 한다. 그래야 웹 빌드에서 import()가 번들에서 빠진다
  if (process.env.NEXT_PUBLIC_FEELM_TARGET !== "toss") return Promise.resolve(null);
  sdkLoading ??= import("@apps-in-toss/web-framework").catch(() => null);
  return sdkLoading;
}

// ── 사용자 키 ──
// 서버가 감정·추천 호출을 "기기당" 셀 때 쓰는 기기 키(lib/client/device.ts)를, 토스에서는 토스가 주는 익명 키로 만든다.
// 토스 앱을 지웠다 깔거나 저장 공간이 지워져도 같은 사용자는 같은 키가 나온다(출시 체크리스트 "사용자 식별자 값을 확인하여 저장").
// 토스가 준 값(hash)을 그대로 보내지 않고, SHA-256으로 줄인 64자 16진수만 우리 서버로 보낸다. 서버의 DEVICE_PATTERN에도 맞는다.
// 키를 못 받으면(토스 앱 5.232.0 미만, 오류, 2초 초과) 지금처럼 브라우저가 만든 무작위 값을 쓴다.
const KEY_WAIT_MS = 2000;
let tossKey: string | null = null;
let starting: Promise<void> | null = null;

async function sha256Hex(text: string): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null; // 보안 연결이 아니거나 오래된 WebView
  }
}

async function fetchKey() {
  const sdk = await loadSdk();
  if (!sdk) return;
  const res = await sdk.User.getAnonymousKey();
  if (res?.type !== "HASH" || !res.hash) return;
  const hex = await sha256Hex(`feelm:toss:${res.hash}`);
  if (hex && DEVICE_PATTERN.test(hex)) tossKey = hex;
}

/**
 * 앱이 열릴 때 한 번 부른다. SDK를 미리 불러오고 익명 키를 받아 둔다. 토스가 아니면 바로 끝난다.
 * 여러 번 불러도 같은 Promise를 돌려주고, 최대 2초까지만 기다린다.
 */
export function initToss(): Promise<void> {
  if (!isToss) return Promise.resolve();
  starting ??= new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, KEY_WAIT_MS);
    fetchKey()
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
  return starting;
}

/** 받아 둔 기기 키. 토스가 아니거나 아직 못 받았으면 null (lib/client/device.ts가 먼저 본다) */
export function tossDeviceKey(): string | null {
  return tossKey;
}

// ── 뒤로 가기 ──
// 토스 내비게이션 바의 뒤로 가기 버튼과 안드로이드 기기 뒤로 가기는 둘 다 backEvent로 들어온다.
// backEvent를 구독하면 토스의 기본 뒤로 가기가 막힌다(공식 문서 "이벤트 제어하기"). 그래서 앱이 직접 처리하고,
// 처리할 것이 없는 첫 화면에서는 미니앱을 닫는다(출시 체크리스트 "최초 화면에서 뒤로가기를 누르면 미니앱이 종료돼요").

/** 미니앱을 닫는다. 토스 밖이면 아무 일도 하지 않는다 */
export async function closeToss() {
  try {
    await (await loadSdk())?.Screen.close();
  } catch {
    // 닫기에 실패해도 화면은 그대로 둔다. 토스 막대의 X 버튼으로 닫을 수 있다
  }
}

/**
 * 뒤로 가기 신호를 받는다. handler가 true를 돌려주면 앱이 처리한 것이고, false면 미니앱을 닫는다.
 * 돌려주는 함수를 부르면 구독이 풀린다. 토스가 아니면 아무 일도 하지 않는다.
 */
export function onTossBack(handler: () => boolean): () => void {
  if (!isToss) return () => {};
  let cancelled = false;
  let off: (() => void) | null = null;
  void loadSdk().then((sdk) => {
    if (!sdk || cancelled) return;
    try {
      off = sdk.graniteEvent.addEventListener("backEvent", {
        onEvent: () => {
          let handled = false;
          try {
            handled = handler();
          } catch {
            handled = false;
          }
          if (!handled) void closeToss();
        },
        onError: () => {},
      });
    } catch {
      // 구독에 실패하면 토스의 기본 뒤로 가기가 그대로 동작한다
    }
  });
  return () => {
    cancelled = true;
    off?.();
    off = null;
  };
}

// ── 바깥 링크 ──
// OTT "보러 가기"처럼 사이트 밖으로 나가는 링크는 토스에서 openURL로 연다(공식 방법).
// <a target="_blank">가 토스 WebView에서 열리는지는 문서에 없다. 링크의 href·target은 웹과 같게 두고 onClick에서 이 함수를 부른다:
//   웹에서는 아무 일도 하지 않아서 브라우저가 평소처럼 새 탭으로 연다.

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

async function openInToss(url: string) {
  try {
    const sdk = await loadSdk();
    if (!sdk) throw new Error("no sdk");
    await sdk.Device.openURL(url);
  } catch {
    // SDK가 없거나 열기에 실패하면 새 창으로 대신 연다. 미니앱 화면 자체는 떠나지 않는다
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** 링크의 onClick에서 부른다. 토스에서만 기본 동작(새 탭)을 막고 openURL로 연다. http(s) 주소만 연다 */
export function openExternal(e: { preventDefault: () => void }, url: string) {
  if (!isToss || !isWebUrl(url)) return;
  e.preventDefault();
  void openInToss(url);
}

// ── 공유하기 ──
// 앱 안 공유는 토스 공유 링크로만 한다. 토스 밖에서 이 링크로 들어온 사람은 콘솔의 "자연 유입 방문자"에 들어간다(공식 문서 "인앱 광고 > 자연 유입 방문자 늘리기").
// 링크를 받은 사람은 첫 화면으로 들어온다.

const TOSS_APP_LINK = "intoss://feelm"; // apps-in-toss.config.ts의 appName과 같아야 한다
// 메신저에서 링크와 같이 보이는 그림(1200×600, 원본은 Figma "12/22 앱인토스 스크린샷"). 토스 서버가 가져가야 해서 운영 주소의 https 전체 주소로 넘긴다.
// 메신저가 그림을 오래 기억하므로, 그림을 바꿀 때는 파일 이름도 바꾼다
const SHARE_IMAGE = `${process.env.NEXT_PUBLIC_API_BASE ?? ""}/images/share-toss.jpg`;

/** 글 뒤에 토스 공유 링크를 붙여 공유창을 연다. 공유창을 못 열면 false */
export async function tossShare(text: string): Promise<boolean> {
  try {
    const sdk = await loadSdk();
    if (!sdk) return false;
    // 그림을 붙이지 못하더라도 공유는 되게 한다. 그때는 토스가 만든 기본 카드가 보인다
    const link = await sdk.Share.createLink({ path: TOSS_APP_LINK, ogImageUrl: SHARE_IMAGE }).catch(() => sdk.Share.createLink({ path: TOSS_APP_LINK }));
    await sdk.Share.sendMessage({ message: `${text}\n${link}` });
    return true;
  } catch {
    return false;
  }
}

// ── 이미지 저장 ──
/** 그림 파일 하나를 기기에 저장한다. 토스 앱이 오래됐거나(안드로이드 5.218.0, iOS 5.216.0 미만) 실패하면 false */
export async function tossSaveImage(file: File): Promise<boolean> {
  try {
    const sdk = await loadSdk();
    if (!sdk?.File.saveBase64.isSupported()) return false;
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    await sdk.File.saveBase64({
      data: url.slice(url.indexOf(",") + 1),
      fileName: file.name,
      mimeType: file.type,
    });
    return true;
  } catch {
    return false;
  }
}

// ── 토스 콘솔 이벤트 ──
// 토스 콘솔의 "핵심 지표"(전환 지표)는 토스로 보낸 이벤트만 고를 수 있다. GA로만 보내면 콘솔에는 방문·체류 같은 기본 이벤트밖에 안 보인다.
// 그래서 가장 중요한 행동 몇 가지만 토스로도 보낸다(공식 문서 "로그(이벤트) 가이드": 분석 목적에 필요한 이벤트만 고른다).
// - 무엇을 어떤 이름으로 보낼지는 lib/client/analytics.ts의 TOSS_EVENTS가 정한다. 여기는 보내기만 한다.
// - 값은 감정·OTT 이름 같은 범주 값만 온다(track이 받는 값과 같다). 사용자가 쓴 문장, 기록 내용은 오지 않는다.
// - 토스 QR 테스트(샌드박스)에서는 SDK가 콘솔에만 찍고 보내지 않는다. 오래된 토스 앱에서는 조용히 무시된다.

/** 토스 콘솔로 이벤트 하나를 보낸다. 토스가 아니거나 실패하면 아무 일도 하지 않는다 */
export function tossLog(name: string, params: Record<string, string | number> = {}) {
  if (!isToss) return;
  void loadSdk()
    .then((sdk) => sdk?.Analytics.log({ log_name: name, log_type: "event", params }))
    .catch(() => {});
}
