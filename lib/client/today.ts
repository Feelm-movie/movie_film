import type { OttId, Provider } from "@/types/api";

// 오늘 추천받은 영화 (12/3 태오). 하루 추천 한도(기기당 10번)를 다 쓰면 "오늘은 여기까지예요" 화면에서
// 막다른 길 대신 오늘 만난 영화를 다시 보여 주고, 바로 보러 갈 수 있게 한다.
// 로그인이 없어서 브라우저 저장소에 둔다. 영화 ID·제목·포스터 경로·보러 갈 곳 하나만 저장하고, 사용자가 쓴 문장은 넣지 않는다.
// 날짜가 바뀌면 비운다. 날짜는 서버가 한도를 세는 것과 같은 한국 날짜로 본다(기기 시계의 시간대가 달라도 한도와 같이 바뀌게).

export const TODAY_KEY = "feelm:today";
const MAX_TODAY = 20; // 하루 10번 추천 + 후보로 바꾼 영화까지 넉넉히

type Go = Pick<Provider, "id" | "name" | "url" | "link_type" | "is_my_ott">;
export type TodayMovie = { id: number; title: string; poster: string; go: Go | null };
export type Today = { day: string; movies: TodayMovie[] };

const OTT: OttId[] = ["netflix", "tving", "coupang", "disney", "wavve", "watcha"];
const LINK = ["play", "search", "detail", "tmdb"];

/** 오늘 날짜 (한국 날짜, YYYY-MM-DD). 서버의 kstDate(lib/server/counters.ts)와 같은 계산 */
export function todayKey(now = new Date()) {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const validGo = (g: unknown): g is Go => {
  if (typeof g !== "object" || g === null) return false;
  const { id, name, url, link_type, is_my_ott } = g as Record<string, unknown>;
  return (
    OTT.includes(id as OttId) && typeof name === "string" && name.length > 0 &&
    typeof url === "string" && /^https:\/\//.test(url) &&
    LINK.includes(link_type as string) && typeof is_my_ott === "boolean"
  );
};

const valid = (m: unknown): m is TodayMovie => {
  if (typeof m !== "object" || m === null) return false;
  const { id, title, poster, go } = m as Record<string, unknown>;
  return (
    typeof id === "number" && Number.isInteger(id) && id > 0 &&
    typeof title === "string" && title.length > 0 && title.length <= 100 &&
    typeof poster === "string" && poster.startsWith("/") &&
    (go === null || validGo(go))
  );
};

/** 저장소 값을 믿을 수 있는 목록으로 고친다. 다른 날짜의 목록이면 빈 목록. 같은 영화는 최근 것 하나만 */
export function cleanToday(raw: unknown, day = todayKey()): TodayMovie[] {
  if (typeof raw !== "object" || raw === null || (raw as Today).day !== day) return [];
  const list = (raw as Today).movies;
  if (!Array.isArray(list)) return [];
  const ids = new Set<number>();
  const out: TodayMovie[] = [];
  for (const m of list) {
    if (!valid(m) || ids.has(m.id)) continue;
    ids.add(m.id);
    out.push({ id: m.id, title: m.title, poster: m.poster, go: m.go ? pickGo([m.go]) : null });
    if (out.length === MAX_TODAY) break;
  }
  return out;
}

/** 보러 갈 곳 하나: 내 OTT가 있으면 그것, 없으면 첫 번째 */
function pickGo(providers: Go[]): Go | null {
  const p = providers.find((x) => x.is_my_ott) ?? providers[0];
  return p ? { id: p.id, name: p.name, url: p.url, link_type: p.link_type, is_my_ott: p.is_my_ott } : null;
}

/** 영화를 맨 앞에 넣은 오늘 목록. 날짜가 바뀌었으면 새 목록으로 시작한다 */
export function addToday(raw: unknown, movie: { id: number; title: string; poster_path: string; providers: Provider[] }, day = todayKey()): Today {
  const item: TodayMovie = { id: movie.id, title: movie.title, poster: movie.poster_path, go: pickGo(movie.providers) };
  return { day, movies: cleanToday({ day, movies: [item, ...cleanToday(raw, day)] }, day) };
}
