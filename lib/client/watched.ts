// 본 뒤 만족도 카드 (12/3 태오): '보러 가기'를 누른 영화를 기억했다가, 3시간 넘게 지나 다시 오면 첫 화면에서 "보고 나서 기분은 어땠어요?"를 묻는다.
// 로그인이 없어서 브라우저 저장소에 둔다. 저장하는 것은 영화 ID·제목·포스터 경로·누른 시각뿐이고, 사용자가 쓴 문장은 넣지 않는다.
// - 보러 가기를 누른 영화만 묻는다(안 누른 사람은 볼 가능성이 낮아 대부분 "아직 안 봤어요"가 된다)
// - 같은 영화는 한 번만 묻는다. 답하거나 닫으면 ASKED에 넣고 다시 묻지 않는다

export const WATCHED_KEY = "feelm:watched";
export const REVIEW_ASKED_KEY = "feelm:review_asked";
export const REVIEW_AFTER_MS = 3 * 60 * 60 * 1000; // 누른 뒤 이만큼 지나야 묻는다
const MAX_WATCHED = 10;
const MAX_ASKED = 50;

export type Watched = { id: number; title: string; poster: string | null; at: number };

const valid = (w: unknown): w is Watched => {
  if (typeof w !== "object" || w === null) return false;
  const { id, title, poster, at } = w as Record<string, unknown>;
  return (
    typeof id === "number" && Number.isInteger(id) && id > 0 &&
    typeof title === "string" && title.length > 0 && title.length <= 100 &&
    (poster === null || typeof poster === "string") &&
    typeof at === "number" && Number.isFinite(at)
  );
};

/** 저장소 값을 믿을 수 있는 목록으로 고친다(모양이 틀린 항목은 버리고, 같은 영화는 최근 것 하나만) */
export function cleanWatched(raw: unknown): Watched[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<number>();
  const list: Watched[] = [];
  for (const w of raw) {
    if (!valid(w) || ids.has(w.id)) continue;
    ids.add(w.id);
    list.push({ id: w.id, title: w.title, poster: w.poster, at: w.at });
    if (list.length === MAX_WATCHED) break;
  }
  return list;
}

export const addWatched = (list: Watched[], w: Watched) => cleanWatched([w, ...list]);

export function cleanAsked(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is number => typeof x === "number" && Number.isInteger(x)))].slice(0, MAX_ASKED);
}

export const addAsked = (list: number[], id: number) => cleanAsked([id, ...list]);

/** 지금 물을 영화: 아직 묻지 않았고 누른 지 3시간이 지난 것 중 가장 최근에 누른 영화 */
export function dueReview(watched: Watched[], asked: number[], now: number): Watched | null {
  const done = new Set(asked);
  return watched.find((w) => !done.has(w.id) && now - w.at >= REVIEW_AFTER_MS) ?? null;
}
