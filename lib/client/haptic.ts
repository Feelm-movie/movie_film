// 모바일 햅틱(12/21 태오: 모바일은 반드시, 특히 기록에서).
// - 안드로이드 크롬: 진동 API(navigator.vibrate)로 세기와 길이를 나눠 준다.
// - 아이폰 사파리(iOS 18 이상): 웹에는 진동 API가 없다. 대신 시스템 스위치(<input type="checkbox" switch>)를 누르면
//   iOS가 스위치 햅틱을 낸다. 화면 밖에 숨긴 스위치의 label을 눌러 그 햅틱을 빌린다. 사람이 누른 직후에만 된다.
//   글자를 칠 때는 빌리지 않는다: 스위치로 포커스가 옮겨 가 키보드가 닫히고, 아이폰 키보드는 자기 햅틱을 이미 낸다.
// - 마우스로 쓰는 기기에서는 아무것도 하지 않는다.
// 실제 손맛은 테스트 브라우저로 확인할 수 없다. 실기기(아이폰, 갤럭시)에서 확인한다
export type HapticKind =
  | "tick" // 글자 하나
  | "tap" // 가볍게 누름(봤어요, 타자기 꺼내기)
  | "confirm" // 고르기, 줄바꿈
  | "success" // 남기기
  | "warn" // 잠긴 타자기
  | "heavy"; // 포스터 빼기

const PATTERN: Record<HapticKind, number | number[]> = {
  tick: 6,
  tap: 12,
  confirm: 18,
  success: [14, 70, 22],
  warn: [10, 60, 10],
  heavy: 32,
};

let iosLabel: HTMLLabelElement | null = null;
function iosSwitch() {
  if (iosLabel?.isConnected) return iosLabel;
  const id = "feelm-haptic-switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = id;
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  const label = document.createElement("label");
  label.htmlFor = id;
  label.setAttribute("aria-hidden", "true");
  label.append(input);
  label.style.cssText =
    "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
  document.body.append(label);
  iosLabel = label;
  return label;
}

export function haptic(kind: HapticKind, opts: { typing?: boolean } = {}) {
  if (typeof window === "undefined") return;
  try {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate(PATTERN[kind]);
      return;
    }
    if (opts.typing) return; // 아이폰: 글자 햅틱은 키보드가 낸다
    const keep = document.activeElement as HTMLElement | null;
    iosSwitch().click();
    // 스위치로 옮겨 간 포커스를 돌려놓는다(누르던 버튼이나 칸이 그대로 이어지게)
    if (keep && keep !== document.activeElement)
      keep.focus({ preventScroll: true });
  } catch {
    // 햅틱이 없어도 화면 동작은 막지 않는다
  }
}
