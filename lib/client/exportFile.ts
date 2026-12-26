// 기록 파일 내보내기 (12/23 태오): 휴대폰에서는 공유 창을 띄워 어디에 둘지 직접 고르게 한다(메신저, 메일, "파일에 저장").
// 아이폰의 다운로드 폴더는 기기 안일 수 있어서, 그냥 내려받으면 휴대폰을 초기화할 때 파일도 함께 지워진다.
// PC와, 파일 공유를 못 하는 브라우저에서는 내려받는다.
export type ExportResult = "shared" | "saved" | "cancelled";

export const download = (file: File) => {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export async function exportTextFile(
  text: string,
  name: string,
): Promise<ExportResult> {
  const json = new File([text], `${name}.json`, { type: "application/json" });
  if (window.matchMedia("(pointer: coarse)").matches) {
    // json을 공유 창에 올리지 못하는 브라우저에는 같은 내용을 글 파일로 준다(가져오기는 둘 다 받는다)
    const plain = new File([text], `${name}.txt`, { type: "text/plain" });
    const file = [json, plain].find((f) =>
      navigator.canShare?.({ files: [f] }),
    );
    if (file) {
      try {
        await navigator.share({ files: [file] });
        return "shared";
      } catch (e) {
        // 공유 창을 그냥 닫은 것은 실패가 아니다. 그 밖에는 내려받기로 넘어간다
        if (e instanceof DOMException && e.name === "AbortError")
          return "cancelled";
      }
    }
  }
  download(json);
  return "saved";
}
