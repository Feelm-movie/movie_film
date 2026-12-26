// 가로로 든 아이패드 (12/26 태오 시안): 손으로 누르는, 폭 1024px 이상의 가로 화면.
// 폰, 세로 아이패드, 마우스를 쓰는 PC는 해당하지 않는다. home.css와 journal.css의 @media와 같은 조건이다(바꿀 때 함께 바꾼다)
export const PAD_LANDSCAPE =
  "(min-width: 1024px) and (orientation: landscape) and (pointer: coarse)";

export const isPadLandscape = () =>
  typeof window !== "undefined" && window.matchMedia(PAD_LANDSCAPE).matches;
