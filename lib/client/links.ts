// 화면이 사이트 밖으로 내보내는 주소를 모아 두는 곳.

// "서비스 의견 남기기" 구글폼 (2026-12-22 태오 계정에 새로 만듦, 이름 "Feelm 서비스 의견"). 응답은 폼에 연결된 구글 시트에 쌓인다.
// 사이트 안 팝업에서 받은 값을 이 폼의 제출 주소로 보낸다. 폼의 질문을 바꾸면 아래 칸 이름도 같이 바꿔야 한다.
const OPINION_FORM = "https://docs.google.com/forms/d/e/1FAIpQLSduaIDpS9Sc3smNRGQFMPxufMD95oXLTot33R7H5p3TPz5vWg";

/** 폼을 직접 여는 주소. 팝업에서 보내기에 실패했을 때 대신 안내한다 */
export const OPINION_FORM_URL = `${OPINION_FORM}/viewform`;
/** 폼의 제출 주소 */
export const OPINION_FORM_ACTION = `${OPINION_FORM}/formResponse`;
/** 폼 질문의 칸 이름 (2026-12-22 폼에서 읽어 옴) */
export const OPINION_FORM_FIELDS = {
  score: "entry.759959123", // "만족도" 1~5 (필수)
  text: "entry.770489892", // "의견" (선택)
  platform: "entry.305689800", // "보낸 곳" web 또는 toss. 앱이 채운다
  version: "entry.1116174126", // "앱 버전". 앱이 채운다
} as const;
