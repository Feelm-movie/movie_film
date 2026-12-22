import { APP_VERSION } from "./analytics";
import { OPINION_FORM_ACTION, OPINION_FORM_FIELDS } from "./links";
import { platform } from "./toss";

// 서비스 의견을 구글폼으로 보낸다. 우리 서버와 DB는 거치지 않고, 응답은 폼에 연결된 구글 시트에 쌓인다 (설계 문서 1.10.1).
// ⚠️ 의견 글은 GA로 보내지 않는다.

export const OPINION_TEXT_MAX = 1000;

/**
 * 보내기에 성공하면 true. 구글폼은 다른 사이트라 브라우저가 응답 내용을 보여 주지 않는다(no-cors).
 * 그래서 "요청이 나갔는지"만 알 수 있고, 연결이 끊겼을 때만 false가 된다.
 */
export async function sendOpinion(score: number, text: string): Promise<boolean> {
  // 보낸 곳과 앱 버전은 시트에서 의견을 나눠 읽기 위한 값이다. 누구인지 알 수 있는 값은 보내지 않는다
  const body = new URLSearchParams({
    [OPINION_FORM_FIELDS.score]: String(score),
    [OPINION_FORM_FIELDS.platform]: platform,
    [OPINION_FORM_FIELDS.version]: APP_VERSION,
  });
  const trimmed = text.trim().slice(0, OPINION_TEXT_MAX);
  if (trimmed) body.set(OPINION_FORM_FIELDS.text, trimmed);
  try {
    await fetch(OPINION_FORM_ACTION, { method: "POST", mode: "no-cors", body });
    return true;
  } catch {
    return false;
  }
}
