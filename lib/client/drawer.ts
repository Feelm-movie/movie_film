// 서랍("내가 본 영화", 12/21 태오): 사용자가 봤다고 알려 준 영화만 포스터로 꽂힌다.
// 추천만 받고 보지 않은 영화는 들어가지 않는다. 봤다고 알려 주는 길은 넷이다:
// 본 뒤 만족도 카드에 답했을 때(아직 안 봤어요 제외), 기록 종이의 영화 옆 "봤어요"를 눌렀을 때,
// 그 영화가 찍힌 장에 기록을 남겼을 때(12/22 태오), 관람평을 올렸을 때.
// 로그인이 없어서 이 기기의 브라우저 저장소에만 둔다. 저장하는 것은 영화 ID, 제목, TMDB 포스터 경로, 넣은 시각뿐이다.

export const DRAWER_KEY = "feelm:drawer";
export const DRAWER_SHOWN = 10; // 서랍을 펼쳤을 때 보이는 장 수(두 줄, 다섯 장씩)
const MAX_DRAWER = 200;

export type DrawerMovie = {
  id: number;
  title: string;
  poster: string | null;
  at: number;
};

const valid = (m: unknown): m is DrawerMovie => {
  if (typeof m !== "object" || m === null) return false;
  const { id, title, poster, at } = m as Record<string, unknown>;
  return (
    typeof id === "number" &&
    Number.isInteger(id) &&
    id > 0 &&
    typeof title === "string" &&
    title.length > 0 &&
    title.length <= 100 &&
    (poster === null ||
      (typeof poster === "string" && poster.startsWith("/"))) &&
    typeof at === "number" &&
    Number.isFinite(at)
  );
};

/** 저장소 값을 믿을 수 있는 목록으로 고친다. 최근에 넣은 것부터, 같은 영화는 하나만 */
export function cleanDrawer(raw: unknown): DrawerMovie[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<number, DrawerMovie>();
  for (const m of raw) {
    if (!valid(m)) continue;
    const old = byId.get(m.id);
    if (!old || m.at > old.at)
      byId.set(m.id, { id: m.id, title: m.title, poster: m.poster, at: m.at });
  }
  return [...byId.values()].sort((a, b) => b.at - a.at).slice(0, MAX_DRAWER);
}

export function loadDrawer(): DrawerMovie[] {
  try {
    return cleanDrawer(
      JSON.parse(window.localStorage.getItem(DRAWER_KEY) ?? "[]"),
    );
  } catch {
    return [];
  }
}

function save(list: DrawerMovie[]) {
  try {
    window.localStorage.setItem(DRAWER_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 넣지 않는다
  }
  return list;
}

/** 봤다고 알려 준 영화를 서랍에 넣는다(이미 있으면 맨 앞으로 온다) */
export function addToDrawer(
  movie: { id: number; title: string; poster: string | null },
  now = Date.now(),
) {
  return save(cleanDrawer([{ ...movie, at: now }, ...loadDrawer()]));
}

/** 잘못 눌렀을 때 서랍에서 뺀다 */
export function removeFromDrawer(id: number) {
  return save(loadDrawer().filter((m) => m.id !== id));
}

// 관람평 공개 (12/21 태오): 기록에 쓴 글 가운데 사용자가 고른 한 줄만, 사용자가 누를 때만 그 영화의 한줄평으로 올린다.
// 기록 전체와 기분 한 줄은 올리지 않는다. 어떤 영화에 올렸는지만 이 기기에 적어 둔다(같은 영화에 또 묻지 않게)
export const SHARED_KEY = "feelm:shared_reviews";
export function loadShared(): number[] {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(SHARED_KEY) ?? "[]",
    );
    return Array.isArray(raw)
      ? raw.filter((x): x is number => Number.isInteger(x)).slice(0, 400)
      : [];
  } catch {
    return [];
  }
}
export function addShared(id: number) {
  const list = [...new Set([id, ...loadShared()])];
  try {
    window.localStorage.setItem(SHARED_KEY, JSON.stringify(list));
  } catch {
    // 적어 두지 못해도 올린 글은 그대로다
  }
  return list;
}

/** 다른 기기에서 가져온 목록을 합친다 */
export function mergeDrawer(raw: unknown) {
  return save(cleanDrawer([...cleanDrawer(raw), ...loadDrawer()]));
}

// 기본으로 꽂아 둔 영화 가운데 사용자가 서랍에서 뺀 것(포스터 경로). 다시 채우지 않는다
export const HIDDEN_KEY = "feelm:drawer_hidden";
export function loadHidden(): string[] {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(HIDDEN_KEY) ?? "[]",
    );
    return Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === "string").slice(0, 50)
      : [];
  } catch {
    return [];
  }
}
export function hidePoster(src: string) {
  const list = [...new Set([src, ...loadHidden()])];
  try {
    window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(list));
  } catch {
    // 적어 두지 못하면 다음에 다시 꽂혀 있을 뿐이다
  }
  return list;
}
