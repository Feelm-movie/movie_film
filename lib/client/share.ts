import { isToss, tossShare } from "./toss";

// 추천받은 영화 공유하기 (12/23 태오). 보내는 글에는 영화 제목과 Feelm 주소만 넣는다.
// ⚠️ 사용자가 쓴 문장과 읽어 낸 감정은 넣지 않는다. 받는 사람에게 그대로 보이기 때문이다.
// - 토스 미니앱: 토스 공유 링크를 만들어 토스 공유창을 연다. 이 링크로 들어온 사람은 토스 콘솔의 "자연 유입 방문자"로 센다
// - 웹: 휴대폰 공유창(navigator.share)을 열고, 없으면(주로 PC) 글과 주소를 복사한다

/** sent: 공유창을 열었음, copied: 복사했음, cancelled: 사용자가 공유창을 닫음, failed: 둘 다 안 됨 */
export type ShareResult = "sent" | "copied" | "cancelled" | "failed";

export async function shareMovie(text: string): Promise<ShareResult> {
  if (isToss) return (await tossShare(text)) ? "sent" : "failed";
  const url = window.location.origin;
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text, url });
      return "sent";
    } catch (e) {
      // 공유창을 그냥 닫은 것은 실패가 아니다. 그 밖의 오류면 아래에서 복사로 대신한다
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return "copied";
  } catch {
    return "failed"; // 복사 권한이 없는 브라우저
  }
}
