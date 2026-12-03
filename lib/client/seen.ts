import { MAX_SEEN, type SeenMovie } from "@/types/api";

// 최근 추천받은 영화 목록 (추천 요청의 seen 칸).
// "추천이 비슷하게 나온다"는 피드백이 있어서, 이 브라우저에서 최근에 추천받은 영화를 기억했다가 서버에 알려 준다.
// 서버는 그 영화들을 빼고 고른다. 로그인이 없어서 브라우저 저장소(localStorage)에 둔다.
// 저장하는 것은 영화 ID와 제목뿐이다. 사용자가 쓴 문장은 저장하지 않는다.

export const SEEN_KEY = "feelm:seen";
// "이 영화 제외하기"(싫어요)를 누른 영화 목록 (추천 요청의 disliked 칸). 서버가 추천 1편과 고민했던 후보 모두에서 뺀다.
// 모양(영화 ID와 제목)과 다루는 방법이 seen과 같아서 아래 함수를 같이 쓰고, 최대 편수만 MAX_DISLIKED로 넘긴다.
// 두 목록은 합치지 않는다: 보관 편수가 다르고(20편·50편), 서버가 싫어요로 뺀 수를 따로 센다.
export const DISLIKED_KEY = "feelm:disliked";
// 본 뒤 만족도 카드에서 '좋아졌어요'라고 답한 영화 (추천 요청의 liked 칸, 12/3). 서버가 결이 비슷한 영화를 조금 앞세우고, 그 영화 자체는 뺀다.
// 모양이 같아서 위 함수를 같이 쓰고, 최대 편수만 MAX_LIKED로 넘긴다
export const LIKED_KEY = "feelm:liked";
const TITLE_MAX = 100; // 서버(lib/server/variety.ts)가 받아 주는 제목 길이와 같다

const valid = (s: unknown): s is SeenMovie => {
  if (typeof s !== "object" || s === null) return false;
  const { id, title } = s as { id?: unknown; title?: unknown };
  return typeof id === "number" && Number.isInteger(id) && id > 0 && typeof title === "string" && title.length > 0 && title.length <= TITLE_MAX;
};

/**
 * 저장소에서 읽은 값을 믿을 수 있는 목록으로 고친다.
 * 사용자가 고쳤거나 깨진 값일 수 있어서 하나씩 확인한다: 모양이 틀린 항목은 버리고, 같은 영화는 앞의 것만 남기고, max편까지만 쓴다.
 */
export function cleanSeen(raw: unknown, max: number = MAX_SEEN): SeenMovie[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<number>();
  const list: SeenMovie[] = [];
  for (const item of raw) {
    if (!valid(item) || ids.has(item.id)) continue;
    ids.add(item.id);
    list.push({ id: item.id, title: item.title }); // 필요한 두 칸만 남긴다
    if (list.length === max) break;
  }
  return list;
}

/** 영화를 맨 앞에 넣는다. 이미 있던 영화면 맨 앞으로 옮기고, max편을 넘으면 오래된 것부터 빠진다. */
export function addSeen(list: SeenMovie[], movie: SeenMovie, max: number = MAX_SEEN): SeenMovie[] {
  return cleanSeen([movie, ...list], max);
}
