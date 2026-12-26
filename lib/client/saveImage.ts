import { download } from "./exportFile";
import { isToss, tossSaveImage } from "./toss";

// 기록 이미지를 기기에 두거나 다른 앱으로 보낸다 (12/26 태오). 어디로 보낼지는 휴대폰의 공유 창에서 사용자가 고른다.
// - 휴대폰 웹: 공유 창(카카오톡, 인스타그램, 아이폰은 "이미지 저장"까지 그 안에 있다)
// - PC, 파일 공유를 못 하는 브라우저: 내려받기
// - 토스 미니앱: 토스의 파일 저장 기능

export const canShareImages = (files: File[]) =>
  !isToss &&
  window.matchMedia("(pointer: coarse)").matches &&
  navigator.canShare?.({ files }) === true;

/** 아이폰과 아이패드에서는 내려받은 그림이 사진 앱이 아니라 파일 앱에 들어간다. 그래서 공유 창 하나만 둔다 */
export const isApple = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export async function shareImages(
  files: File[],
): Promise<"shared" | "cancelled" | "failed"> {
  try {
    await navigator.share({ files });
    return "shared";
  } catch (e) {
    // 공유 창을 그냥 닫은 것은 실패가 아니다
    return e instanceof DOMException && e.name === "AbortError"
      ? "cancelled"
      : "failed";
  }
}

export async function saveImages(files: File[]): Promise<"saved" | "failed"> {
  for (const [i, file] of files.entries()) {
    if (isToss) {
      if (!(await tossSaveImage(file))) return "failed";
      continue;
    }
    if (i) await new Promise((r) => window.setTimeout(r, 300)); // 잇달아 누르면 앞의 것을 버리는 브라우저가 있다
    download(file);
  }
  return "saved";
}
