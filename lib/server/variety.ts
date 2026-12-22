import "server-only";
import type { SeenMovie } from "@/types/api";

// types/api.ts의 MAX_SEEN_SENT, MAX_DISLIKED와 같은 값. 서버 단위 테스트(node)가 "@/" 경로의 값을 못 읽어 여기 따로 둔다
// seen은 화면이 기억해 둔 300편에 기록(종이) 속 영화를 합쳐 보내므로 받는 쪽은 MAX_SEEN_SENT(500편)까지 받는다
export const MAX_SEEN_SENT = 500;
export const MAX_PASSED = 200; // types/api.ts의 MAX_PASSED와 같은 값
// 임시 로직의 AI 지시문에 제목을 넣는 seen 편수(pickMovie.ts). seen을 300편으로 늘리기 전의 편수 그대로 둬서 토큰이 늘지 않게 한다.
// 지시문에 없는 나머지는 AI가 후보로 낼 수 있지만 번호로 걸러진다
export const SEEN_PROMPT_MAX = 20;
export const MAX_DISLIKED = 50;
export const MAX_LIKED = 10; // types/api.ts의 MAX_LIKED와 같은 값
export const MAX_SHOWN = 100; // types/api.ts의 MAX_SHOWN과 같은 값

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
 * 화면이 보낸 "최근 추천받은 영화"(seen, 최대 MAX_SEEN_SENT편)나 "싫어요 목록"(disliked, max에 MAX_DISLIKED)을 읽는다. 브라우저가 보낸 값이라 하나씩 확인하고,
 * 틀린 항목은 버린다(선택 칸이라 요청 전체를 거절하지 않음). 앞에서부터 max편만 쓴다.
 * 제목은 AI 지시문에 들어가므로 길이를 제한한다.
 */
export function parseSeen(raw: unknown, max = MAX_SEEN_SENT): SeenMovie[] {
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
 * 추천 요청에 실려 오는 영화 목록 다섯 칸을 한곳에서 읽는다.
 * - seen: 최근 추천받은 영화, disliked: 싫어요한 영화, liked: 본 뒤 좋아졌다고 한 영화(12/3, 비슷한 영화를 조금 앞세운다)
 * - shown: 이 문장으로 화면에 지나간 영화(추천 1편 + 고민했던 후보). 입구에서 이 칸을 읽지 않아 "다른 영화 추천"에
 *   같은 후보가 다시 나왔다(12/13 태오 QA). 번호로 거르는 데만 쓰고 AI 지시문에는 넣지 않는다(토큰이 늘지 않게).
 * - passed: 5편 목록에 나왔지만 뽑히지 않은 영화(12/22). 빼지 않고 점수만 깎아 뒤로 미룬다(localEngine.ts deferPassed). AI 지시문에는 넣지 않는다.
 * 칸을 새로 만들면 여기에 더한다. 그래야 화면은 보내는데 서버가 버리는 일이 다시 생기지 않는다.
 */
export function parseLists(r: Record<string, unknown>): { seen: SeenMovie[]; disliked: SeenMovie[]; liked: SeenMovie[]; shown?: SeenMovie[]; passed?: SeenMovie[] } {
  const shown = parseSeen(r.shown, MAX_SHOWN);
  const passed = parseSeen(r.passed, MAX_PASSED);
  return {
    seen: parseSeen(r.seen),
    disliked: parseSeen(r.disliked, MAX_DISLIKED),
    liked: parseSeen(r.liked, MAX_LIKED),
    ...(shown.length ? { shown } : {}),
    ...(passed.length ? { passed } : {}),
  };
}

/**
 * 후보 고갈 안전장치 (12/22): seen을 300편까지 빼면서, 빼고 난 후보가 need편에 못 미칠 때 가장 오래된 seen부터 다시 허용한다.
 * - fresh: seen에 걸리지 않은 후보 수
 * - held: seen에만 걸려서 빠진 후보(같은 문장에서 지나간 영화와 싫어요한 영화는 넣지 않는다. 그 영화들은 다시 허용하지 않는다)
 * - seenOrder: 요청의 seen 순서(앞이 최근). 뒤에 있는 것부터 되살린다. 목록에 없는 후보는 가장 오래된 것으로 본다
 * 돌려주는 값: 다시 허용할 후보(오래된 순). 모자라지 않으면 빈 배열이다.
 */
export function reallowOldest<T>(fresh: number, held: T[], key: (x: T) => number, seenOrder: number[], need: number): T[] {
  const lack = need - fresh;
  if (lack <= 0 || !held.length) return [];
  const at = new Map(seenOrder.map((id, i) => [id, i]));
  const age = (x: T) => at.get(key(x)) ?? Number.MAX_SAFE_INTEGER;
  return [...held].sort((a, b) => age(b) - age(a)).slice(0, lack);
}

/**
 * 같은 영화(key가 같은 것)는 앞에 나온 것만 남긴다. 앞쪽이 AI 순위가 높다.
 * AI가 낸 제목 두 개가 같은 TMDB 영화로 이어지면 연출·고민했던 후보에 같은 영화가 두 번 나오거나 추천작과 겹칠 수 있었다.
 */
export function uniqueById<T>(list: T[], key: (x: T) => number): T[] {
  const seen = new Set<number>();
  return list.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}
