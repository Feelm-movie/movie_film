// 기록에 쓰는 타자기 (12/21 태오): 기록 탭에 처음 들어오면 책장에서 타자기를 하나 고르고, 그 타자기로 기록한다.
// 타자기 제공이 Feelm의 수익 모델이다(광고 없음). 지금은 열두 종류(책장 둘)다.
// 잠금(12/21 태오): 기본 타자기와 첫 책장 맨 윗줄 두 대만 무료이고, 나머지는 잠겨 있다(살펴보기는 되지만 그걸로 쓰지는 못한다).
// 고른 타자기도 기록처럼 이 기기의 저장소에만 둔다.
// 그림과 소리는 id와 같은 이름으로 둔다: public/images/typewriters/<id>.webp, <id>_platen.webp, public/sounds/typewriters/<id>/
export const TYPEWRITER_KEY = "feelm:typewriter";

// 책장 장면(public/images/typewriters/shelf.webp, Blender 렌더)과 그 안에서 타자기가 놓인 칸.
// spot은 그림 기준 %(왼쪽, 위, 너비, 높이)다. 장면을 다시 그리면 feelm_shelf/export_web.py가 찍어 주는 값으로 바꾼다.
export const SHELF = {
  src: "/images/typewriters/shelf.webp",
  width: 1416,
  height: 1800,
  // 여섯 번째 칸(오른쪽 가운데): 본 영화 포스터가 기대어 서는 자리. 포스터는 사람마다 달라 렌더에 굽지 않고 화면이 얹는다
  posters: { x: 66.92, y: 49.16, w: 20.81, h: 18.6 },
} as const;

// 데스크톱용 가로 장면(16:9): 벽과 바닥이 화면 전체를 채운다. 책장은 가운데에 있고 자리는 spotWide다(feelm_shelf/build.py --wide)
export const SHELF_WIDE = {
  src: "/images/typewriters/shelf_wide.webp",
  width: 2880,
  height: 1620,
  posters: { x: 55.33, y: 51.87, w: 6.91, h: 13.95 },
} as const;

// 순서는 책장을 위에서 아래로, 왼쪽에서 오른쪽으로 읽는 순서다(키보드로 넘길 때 그 순서로 간다)
export const TYPEWRITERS = [
  // 책장 위: 맨 처음 만든 Feelm 타자기(크림 몸통, 앰버 키). 누구에게나 기본으로 주는 타자기다.
  // 자기 플래튼 그림이 없어 쓰기 화면에서는 이 타자기를 본떠 그려 둔 레일을 쓴다(platenH 0). 소리는 아직 자기 세트가 없어 곡선형 세트를 빌린다
  {
    id: "feelm_original",
    platenH: 0,
    body: "#e9dfc8",
    spot: { x: 47.17, y: 7.65, w: 26.97, h: 15.51 },
    spotWide: { x: 48.78, y: 20.74, w: 8.95, h: 11.63 },
  },
  {
    id: "type02_streamlined",
    platenH: 283,
    body: "#4a4b4e",
    spot: { x: 36.15, y: 23.95, w: 24.69, h: 22.05 },
    spotWide: { x: 45.12, y: 32.96, w: 8.19, h: 16.54 },
  },
  {
    id: "type04_curved",
    platenH: 271,
    body: "#a9c9b0",
    spot: { x: 62.46, y: 23.8, w: 25.53, h: 22.41 },
    spotWide: { x: 53.85, y: 32.85, w: 8.47, h: 16.81 },
  },
  {
    id: "type03_compact_retro",
    platenH: 239,
    body: "#e0834a",
    spot: { x: 10.73, y: 46.87, w: 23.9, h: 21.84 },
    spotWide: { x: 36.69, y: 50.15, w: 7.93, h: 16.38 },
  },
  {
    id: "type06_office_traveler",
    platenH: 283,
    body: "#3a4658",
    spot: { x: 36.19, y: 47.08, w: 24.64, h: 22.2 },
    spotWide: { x: 45.13, y: 50.31, w: 8.18, h: 16.65 },
  },
  {
    id: "type05_antique",
    platenH: 313,
    body: "#19191a",
    spot: { x: 36.2, y: 70.01, w: 24.61, h: 22.47 },
    spotWide: { x: 45.14, y: 67.51, w: 8.17, h: 16.85 },
  },
  {
    id: "type01_heavy_desktop",
    platenH: 298,
    body: "#222224",
    spot: { x: 62.42, y: 70.61, w: 25.44, h: 22.84 },
    spotWide: { x: 53.84, y: 67.96, w: 8.44, h: 17.13 },
  },
  // 두 번째 책장(오른쪽). 3D 장면에만 있다: 그림으로 된 책장(3D를 못 그리는 기기)에는 자리(spot)가 없어 나오지 않는다
  { id: "type07_art_deco", platenH: 283, body: "#1f4d3a" },
  { id: "type08_luxury_compact", platenH: 270, body: "#6a1820" },
  { id: "type09_retro_pop", platenH: 239, body: "#d9aa3c" },
  { id: "type10_workhorse", platenH: 258, body: "#77818b" },
  { id: "type11_index_dial", platenH: 334, body: "#1b1b1c" },
] as const;
/** 그림으로 된 책장에 자리가 있는 타자기(첫 책장) */
export const SHELF_ONE = TYPEWRITERS.filter(
  (t): t is Extract<(typeof TYPEWRITERS)[number], { spot: unknown }> =>
    "spot" in t,
);
export type TypewriterId = (typeof TYPEWRITERS)[number]["id"];
/** 아직 고르지 않았을 때 보여 주는 타자기(처음 등장 화면) */
export const FIRST_TYPEWRITER: TypewriterId = "feelm_original";

/** 무료 타자기: 책장 위의 기본 타자기와 첫 책장 맨 윗줄 두 칸(12/21 태오). 나머지는 잠겨 있다 */
export const FREE_TYPEWRITERS: readonly TypewriterId[] = [
  "feelm_original",
  "type02_streamlined",
  "type04_curved",
];
export const isTypewriterLocked = (id: TypewriterId) =>
  !FREE_TYPEWRITERS.includes(id);

export const typewriterImage = (id: TypewriterId) =>
  `/images/typewriters/${id}.webp`;

/** 살펴보기의 3D 모델(feelm-main/export_glb.py). 위아래, 양옆으로 자유롭게 돌려 본다 */
export const typewriterModel = (id: TypewriterId) =>
  `/models/typewriters/${id}.glb`;
/** 살펴보기 배경: 그 타자기가 놓인 칸을 정면에서 본 그림(타자기는 빠져 있고 그 자리에 3D 모델이 선다. feelm_shelf/build.py --plates) */
export const typewriterPlate = (id: TypewriterId) =>
  `/images/typewriters/${id}_front.webp`;

/** 3D를 그릴 수 없는 기기에서 대신 쓰는 돌려 보기 그림: 타자기를 15도씩 돌려 찍은 스물네 장을 한 장에 가로 6, 세로 4로 붙였다(feelm-main/render_hq.py --kind=turntable). 0번이 정면이다 */
export const TURN = { frames: 24, cols: 6, rows: 4, first: 0 } as const;
export const typewriterTurn = (id: TypewriterId) =>
  `/images/typewriters/${id}_turn.webp`;

/** 쓰기 화면에서 종이를 물고 있는 플래튼(롤러) 그림. 타자기마다 자기 플래튼이 있다. 그림은 가로 1400 기준, 정면 렌더(feelm-main/render_hq.py --kind=platen_front) */
export const typewriterPlaten = (id: TypewriterId | null) => {
  const t = TYPEWRITERS.find((x) => x.id === id) ?? TYPEWRITERS[0];
  if (!t.platenH) return undefined;
  return {
    src: `/images/typewriters/${t.id}_platen.webp`,
    width: 1400,
    height: t.platenH,
  };
};

/** 타자 줄에서 커서 노릇을 하는 활자 가이드 그림. 타자기마다 자기 부품 모양이 있다(feelm-main/feelm_platens/guides.py, 가로 220 세로 150, 가운데가 찍는 자리) */
export const typewriterGuide = (id: TypewriterId | null) =>
  `/images/typewriters/guides/${id ?? FIRST_TYPEWRITER}.webp`;

/** 타자 소리 세트 이름. 타자기마다 자기 세트가 있다 */
export const typewriterSound = (id: TypewriterId | null) =>
  !id || id === "feelm_original" ? "type04_curved" : id;

export function loadTypewriter(): TypewriterId | null {
  try {
    const v = window.localStorage.getItem(TYPEWRITER_KEY);
    if (!TYPEWRITERS.some((t) => t.id === v)) return null;
    // 잠기기 전에 고른 타자기가 지금 잠겨 있으면 고르지 않은 것으로 본다(기본 타자기 앞에서 다시 시작)
    return isTypewriterLocked(v as TypewriterId) ? null : (v as TypewriterId);
  } catch {
    return null;
  }
}

export function saveTypewriter(id: TypewriterId) {
  try {
    window.localStorage.setItem(TYPEWRITER_KEY, id);
  } catch {
    // 저장소를 쓸 수 없으면 이번에만 고른 타자기로 쓴다
  }
}

// 서랍("내가 본 영화")에 기본으로 꽂혀 있는 포스터(12/21 태오가 고른 다섯 편). 본 영화가 생기면 그 포스터가 앞에서부터 자리를 차지한다.
// TMDB 포스터 경로다(data/local/movies.rag.json의 posterPath). 화면에서는 tmdbImage로 주소를 만든다
// id는 TMDB 영화 번호다(같은 파일의 id). 뒤집은 포스터에서 "기록하러 가기"로 그 영화의 장을 만들 때 쓴다
export const SHELF_FAVORITES = [
  { poster: "/l8wvbQQIBV8LBHmx3Wx9xbE2kzt.jpg", title: "포레스트 검프", id: 13 },
  { poster: "/cCDyVPcCDChgZHXdRU1Xm8kqkZf.jpg", title: "제리 맥과이어", id: 9390 },
  { poster: "/e8MB1d69fmzyonT6mz9iQs3rhw7.jpg", title: "배트맨 비긴즈", id: 272 },
  { poster: "/xQPgyZOBhaz1GdCQIPf5A5VeFzO.jpg", title: "다크 나이트", id: 155 },
  { poster: "/eq5P71YHwwaacEYKaQ72Wxy6BlT.jpg", title: "다크 나이트 라이즈", id: 49026 },
] as const;
