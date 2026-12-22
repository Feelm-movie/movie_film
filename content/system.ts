// 화면 문구: 없는 주소(404)와 오류 화면. 화면 코드는 문구를 직접 쓰지 않고 여기서 가져온다.
// 오류 화면에는 오류 이름이나 코드를 보이지 않는다. 사용자가 할 수 있는 일(다시 해 보기, 처음으로)만 알려 준다.
// 줄바꿈(\n)은 화면에서 whitespace-pre-line으로 그대로 보인다.

export const system = {
  // 두 화면 모두 처음 화면으로 돌아가는 버튼
  home: "처음으로",

  // 없는 주소 (app/not-found.tsx)
  notFound: {
    documentTitle: "페이지를 찾을 수 없어요 | Feelm",
    title: "찾는 페이지가 없어요",
    body: "주소가 바뀌었거나 없어진 페이지예요.\n처음으로 돌아가서 오늘 마음을 들려주세요.",
  },

  // 화면 일부에서 문제가 났을 때 (app/error.tsx). 위쪽 틀(layout)은 그대로 살아 있다
  error: {
    title: "잠깐 문제가 생겼어요",
    body: "화면을 불러오다가 막혔어요.\n다시 시도하면 대부분 풀려요.",
    retry: "다시 시도",
  },

  // 서비스 전체가 못 뜰 때 (app/global-error.tsx)
  globalError: {
    documentTitle: "문제가 생겼어요 | Feelm",
    title: "Feelm을 불러오지 못했어요",
    body: "잠깐 문제가 생겼어요.\n다시 시도해도 안 되면 조금 뒤에 다시 찾아와 주세요.",
    retry: "다시 시도",
  },
} as const;
