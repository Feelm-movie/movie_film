// 윈도우에서 .ait를 묶을 때만 쓰는 미리 불러오기 파일 (scripts/build-toss.mjs가 ait build에 끼워 넣는다).
// 왜: 묶는 도구(@apps-in-toss/cli 3.13.0)가 번들 안 파일 이름을 path.relative() 결과 그대로 쓴다.
//     윈도우에서는 그 결과가 `_next\static\...`처럼 역슬래시라서, 번들 안 이름이 `sources/_next\static\...`이 된다.
//     번들을 푸는 쪽(리눅스)에서는 역슬래시가 폴더 구분이 아니라 이름의 한 글자라 `/_next/static/...` 주소로 파일을 못 찾는다.
// 방법: path.relative()가 돌려주는 값의 구분자만 `/`로 바꾼다. 윈도우의 파일 함수는 `/`도 그대로 받으므로 다른 동작은 같다.
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";

if (path.sep === "\\") {
  const relative = path.relative;
  path.relative = (...args) => relative(...args).replaceAll("\\", "/");
  syncBuiltinESMExports(); // `import { relative } from "node:path"`로 가져다 쓰는 코드에도 반영
}
