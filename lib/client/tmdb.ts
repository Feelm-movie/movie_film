// 서버는 TMDB 이미지 경로(`/abc.jpg`)만 보낸다. 화면이 쓰는 크기에 맞춰 주소 앞부분을 붙인다 (types/api.ts C7).
// 크기 이름은 TMDB가 정해 둔 것만 쓸 수 있다: 포스터 w342·w500, 스틸컷 w780, 로고 w92
type Size = "w92" | "w342" | "w500" | "w780";

export function tmdbImage(path: string, size: Size) {
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

/** 그림의 픽셀을 읽는 곳(3D 포스터, 색 뽑기)이 쓰는 주소. crossOrigin으로 부를 때는 꼭 이 주소를 쓴다.
 *  TMDB는 그냥 부른 그림에는 다른 사이트 허용 표시를 붙이지 않고, 브라우저는 그 응답을 그대로 간직한다.
 *  같은 주소를 화면에서 먼저 보여 주면 픽셀을 읽으려 할 때 간직해 둔 응답이 막혀 그림이 안 나온다(12/23). 그래서 주소를 나눈다 */
export function pixelImage(url: string) {
  return `${url}?pixels`;
}
