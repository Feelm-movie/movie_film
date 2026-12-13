import type { EmotionId, OttId, Provider } from "@/types/api";

// 만든 사람이 아끼는 영화 (12/13 태오): 감정 추천과는 별개로, 결과를 본 사람에게 가끔 아래에서 올라오는 작은 시트로 권한다.
// - 서버를 부르지 않는다. 여기 적힌 고정 정보만 보여 주므로 하루 추천 횟수와 AI 비용에 영향이 없다
// - 추천 목록(본 영화·지나간 영화)에도 넣지 않는다. 감정 추천과 섞이지 않게 하려는 것이다
// - 한 번 뜨면 7일 동안 다시 뜨지 않는다(브라우저에만 기억)
// - 마음이 무거울 때(슬픔·외로움·불안)는 띄우지 않는다

export const MAKER_SEEN_KEY = "feelm:maker_pick_seen"; // 마지막으로 뜬 시각(ms)
export const MAKER_REST_MS = 7 * 24 * 60 * 60 * 1000;
export const MAKER_DELAY_MS = 6000; // 결과가 뜬 뒤 이만큼 지나서 올라온다. 추천 1편을 먼저 읽게 둔다

const QUIET: EmotionId[] = ["sad", "lonely", "anxious"];

export type MakerMovie = {
  id: number;
  key: "jerryMaguire" | "forrestGump"; // content/copy.ts maker.movies의 키 (제목·한 줄 이유)
  year: number;
  runtime: number;
  posterPath: string;
  /** 볼 수 있는 곳. 2026-12-13 feelm 데이터(JustWatch·쿠팡플레이 대조) 기준. until이 지나면 그 OTT는 빼고 보여 준다 */
  watch: { id: OttId; url: string; link_type: Provider["link_type"]; until?: string }[];
};

export const MAKER_MOVIES: MakerMovie[] = [
  {
    id: 9390,
    key: "jerryMaguire",
    year: 1996,
    runtime: 139,
    posterPath: "/cCDyVPcCDChgZHXdRU1Xm8kqkZf.jpg",
    watch: [
      { id: "watcha", url: `https://watcha.com/search?query=${encodeURIComponent("제리 맥과이어")}`, link_type: "search" },
      { id: "coupang", url: "https://www.coupangplay.com/content/276959a2-89ba-421c-bce9-552a64304000", link_type: "detail", until: "2027-01-23T14:58:00.000Z" },
    ],
  },
  {
    id: 13,
    key: "forrestGump",
    year: 1994,
    runtime: 142,
    posterPath: "/l8wvbQQIBV8LBHmx3Wx9xbE2kzt.jpg",
    watch: [{ id: "watcha", url: `https://watcha.com/search?query=${encodeURIComponent("포레스트 검프")}`, link_type: "search" }],
  },
];

/** 지금 띄워도 되는지: 무거운 감정이 아니고, 마지막으로 뜬 지 7일이 지났을 때 */
export function makerDue(emotion: EmotionId, lastSeen: unknown, now: number) {
  if (QUIET.includes(emotion)) return false;
  return !(typeof lastSeen === "number" && Number.isFinite(lastSeen) && now - lastSeen < MAKER_REST_MS);
}

/** 이번에 권할 1편. 방금 추천받은 영화와 같은 것은 피한다. rand는 0 이상 1 미만 */
export function pickMaker(exceptId: number, rand: number): MakerMovie | null {
  const list = MAKER_MOVIES.filter((m) => m.id !== exceptId);
  return list[Math.floor(rand * list.length)] ?? null;
}

/** 결과 화면의 "보러 가기" 줄(WatchRow)이 받는 모양으로 바꾼다. 기간이 끝난 곳은 뺀다 */
export function makerProviders(movie: MakerMovie, myOtt: OttId[], now: number): Provider[] {
  return movie.watch
    .filter((w) => !w.until || Date.parse(w.until) > now)
    .map((w) => ({ id: w.id, name: w.id, logo_path: "", url: w.url, link_type: w.link_type, is_my_ott: myOtt.includes(w.id) }));
}
