import "server-only";
import type { SeenMovie } from "@/types/api";

// types/api.ts의 MAX_SEEN·MAX_DISLIKED와 같은 값. 서버 단위 테스트(node)가 "@/" 경로의 값을 못 읽어 여기 따로 둔다
const MAX_SEEN = 20;
export const MAX_DISLIKED = 50;
export const MAX_LIKED = 10; // types/api.ts의 MAX_LIKED와 같은 값

// 추천이 매번 같은 영화로 몰리지 않게 하는 장치 (임시 로직 보강, 11/27).
// AI는 같은 입력에 거의 같은 순서로 후보를 낸다. 1등을 그대로 쓰면 같은 문장에 3번 모두 '패딩턴 2'가 나왔다.
// 그래서 확인을 통과한 후보 중 위쪽 몇 편 안에서 무작위로 고른다. 너무 넓히면 기분에 덜 맞는 영화가 나오므로 3편으로 둔다.
export const TOP_PICKS = 3;

/**
 * 조건(ok)에 맞는 후보 중 위쪽 TOP_PICKS편에서 하나를 무작위로 고른다.
 * 맞는 후보가 없으면 넓힌 조건(fallback)으로 같은 방식으로 고른다. 둘 다 없으면 undefined.
 */
export function pickOne<T>(list: T[], ok: (x: T) => boolean, fallback: (x: T) => boolean, rnd: () => number = Math.random): T | undefined {
  const primary = list.filter(ok);
  const pool = primary.length ? primary : list.filter(fallback);
  if (!pool.length) return undefined;
  return pool[Math.floor(rnd() * Math.min(TOP_PICKS, pool.length))];
}

/**
 * 화면이 보낸 "최근 추천받은 영화"(seen)나 "싫어요 목록"(disliked, max에 MAX_DISLIKED)을 읽는다. 브라우저가 보낸 값이라 하나씩 확인하고,
 * 틀린 항목은 버린다(선택 칸이라 요청 전체를 거절하지 않음). 앞에서부터 max편만 쓴다.
 * 제목은 AI 지시문에 들어가므로 길이를 제한한다.
 */
export function parseSeen(raw: unknown, max = MAX_SEEN): SeenMovie[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (s): s is SeenMovie =>
        typeof s === "object" && s !== null &&
        Number.isInteger(s.id) && s.id > 0 &&
        typeof s.title === "string" && s.title.length > 0 && s.title.length <= 100,
    )
    .slice(0, max)
    .map((s) => ({ id: s.id, title: s.title }));
}

/**
 * 같은 영화(key가 같은 것)는 앞에 나온 것만 남긴다. 앞쪽이 AI 순위가 높다.
 * AI가 낸 제목 두 개가 같은 TMDB 영화로 이어지면 연출·고민했던 후보에 같은 영화가 두 번 나오거나 추천작과 겹칠 수 있었다.
 */
export function uniqueById<T>(list: T[], key: (x: T) => number): T[] {
  const seen = new Set<number>();
  return list.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}
