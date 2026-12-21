import { todayKey } from "./today";

// 기록 (12/21 태오, Platen 참고): 날짜마다 종이 한 장. 그날 쓴 기분 한 줄, 그날 추천받은 영화, 본 뒤 감상이 한 장에 찍힌다.
// 로그인이 없어서 이 기기의 브라우저 저장소에만 둔다. 사용자가 쓴 문장과 감상은 서버나 GA로 보내지 않는다.
// 포스터는 그림을 저장하지 않고 TMDB 포스터 경로만 둔다(볼 때 불러온다).
// 영화 리뷰(만족도 카드의 표정, 한줄평)와는 별개의 기능이다. 리뷰에서 고른 값은 여기에 넣지 않는다.
// 종이 모양(paper)은 나중에 판매할 기록 모델링으로 바꿔 끼울 자리다. 지금은 기본 종이 하나뿐이다.

export const JOURNAL_KEY = "feelm:journal";
const MAX_PAGES = 400; // 1년 넘게 매일 써도 남는다
export const MOOD_MAX = 200;
export const NOTE_MAX = 300;

export type JournalAfter = "bad" | "okay" | "good";
export type JournalMovie = { id: number; title: string; poster: string | null };
export type JournalPage = {
  day: string;
  mood: string;
  movie: JournalMovie | null;
  after: JournalAfter | null;
  note: string;
  at: number;
};

const AFTER: JournalAfter[] = ["bad", "okay", "good"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const validMovie = (m: unknown): m is JournalMovie => {
  if (typeof m !== "object" || m === null) return false;
  const { id, title, poster } = m as Record<string, unknown>;
  return (
    typeof id === "number" &&
    Number.isInteger(id) &&
    id > 0 &&
    typeof title === "string" &&
    title.length > 0 &&
    title.length <= 100 &&
    (poster === null || (typeof poster === "string" && poster.startsWith("/")))
  );
};

/** 저장소 값을 믿을 수 있는 목록으로 고친다. 날짜 오름차순, 같은 날짜는 하나만 */
export function cleanJournal(raw: unknown): JournalPage[] {
  if (!Array.isArray(raw)) return [];
  const byDay = new Map<string, JournalPage>();
  for (const p of raw) {
    if (typeof p !== "object" || p === null) continue;
    const { day, mood, movie, after, note, at } = p as Record<string, unknown>;
    if (
      typeof day !== "string" ||
      !DAY.test(day) ||
      typeof mood !== "string" ||
      typeof at !== "number"
    )
      continue;
    byDay.set(day, {
      day,
      mood: mood.slice(0, MOOD_MAX),
      movie: validMovie(movie)
        ? { id: movie.id, title: movie.title, poster: movie.poster }
        : null,
      after: AFTER.includes(after as JournalAfter)
        ? (after as JournalAfter)
        : null,
      note: typeof note === "string" ? note.slice(0, NOTE_MAX) : "",
      at,
    });
  }
  return [...byDay.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-MAX_PAGES);
}

export function loadJournal(): JournalPage[] {
  try {
    return cleanJournal(
      JSON.parse(window.localStorage.getItem(JOURNAL_KEY) ?? "[]"),
    );
  } catch {
    return [];
  }
}

function save(pages: JournalPage[]) {
  try {
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(pages));
  } catch {
    // 저장소를 쓸 수 없으면 기록하지 않는다(추천은 그대로 된다)
  }
}

/** 추천 결과가 뜰 때: 오늘 장에 기분 한 줄과 영화를 적는다. 같은 날 여러 번 추천받으면 마지막 것이 남는다(감상은 같은 영화일 때만 남긴다) */
/** 추천을 받은 순간: 오늘 장에 기분 한 줄만 적는다. 영화는 "보러 가기"를 눌러 보기로 했을 때 찍힌다(writeResult).
 *  오늘 이미 보기로 한 영화가 찍혀 있으면 그 장은 건드리지 않는다(기분과 영화가 어긋나지 않게) */
export function writeMood(mood: string, now = new Date()) {
  const day = todayKey(now);
  const pages = loadJournal();
  const old = pages.find((p) => p.day === day);
  if (old?.movie) return;
  const page: JournalPage = {
    day,
    mood: mood.trim().slice(0, MOOD_MAX),
    movie: null,
    after: null,
    note: old?.note ?? "",
    at: now.getTime(),
  };
  save(cleanJournal([...pages.filter((p) => p.day !== day), page]));
}

/** "보러 가기"를 누른 순간: 오늘 장에 그 영화를 찍는다. 기분 한 줄을 모르면(새로고침 뒤) 적혀 있던 것을 둔다 */
export function writeResult(
  mood: string,
  movie: { id: number; title: string; poster_path: string | null },
  now = new Date(),
) {
  const day = todayKey(now);
  const pages = loadJournal();
  const old = pages.find((p) => p.day === day);
  const same = old?.movie?.id === movie.id;
  const page: JournalPage = {
    day,
    mood: mood.trim().slice(0, MOOD_MAX) || (old?.mood ?? ""),
    movie: { id: movie.id, title: movie.title, poster: movie.poster_path },
    after: same ? old!.after : null,
    note: same || !old?.movie ? (old?.note ?? "") : "",
    at: now.getTime(),
  };
  save(cleanJournal([...pages.filter((p) => p.day !== day), page]));
}

/** 본 뒤 감상: 그 영화가 적힌 가장 최근 장에 남긴다. 그런 장이 없으면 아무것도 하지 않는다 */
export function writeAfter(
  movieId: number,
  after: JournalAfter | null,
  note?: string,
) {
  const pages = loadJournal();
  const i = pages.map((p) => p.movie?.id).lastIndexOf(movieId);
  if (i < 0) return pages;
  pages[i] = {
    ...pages[i],
    ...(after ? { after } : {}),
    ...(note !== undefined ? { note: note.trim().slice(0, NOTE_MAX) } : {}),
  };
  save(pages);
  return pages;
}

/** 기록 쓰기: 그 날짜 장에 내 글을 남긴다. 오늘 장은 추천을 받지 않았어도 쓸 수 있어서, 없으면 빈 장을 만든다 */
export function writeNote(day: string, note: string, now = new Date()) {
  const pages = loadJournal();
  const text = note.trim().slice(0, NOTE_MAX);
  const i = pages.findIndex((p) => p.day === day);
  if (i >= 0) pages[i] = { ...pages[i], note: text };
  else if (day === todayKey(now))
    pages.push({
      day,
      mood: "",
      movie: null,
      after: null,
      note: text,
      at: now.getTime(),
    });
  else return pages;
  const next = cleanJournal(pages);
  save(next);
  return next;
}

/** 종이 위에 보일 날짜: 2026. 12. 21. 월요일 */
export function paperDate(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const w = "일월화수목금토"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}. ${m}. ${d}. ${w}요일`;
}

// 기록 보관 (12/21): 기록은 이 기기에만 있어서 기기를 바꾸거나 브라우저 자료를 지우면 사라진다.
// 서버에 올리지 않고도 옮길 수 있게, 파일로 내보내고 다른 기기에서 가져온다. 파일은 사용자의 기기에만 생긴다.

/** 내보낼 파일의 내용. 기록이 없으면 null */
export function exportJournal(
  drawer: unknown[] = [],
  now = new Date(),
): string | null {
  const pages = loadJournal();
  if (pages.length === 0 && drawer.length === 0) return null;
  return JSON.stringify(
    {
      app: "feelm",
      kind: "journal",
      version: 1,
      exported: now.toISOString(),
      pages,
      drawer, // 봤다고 알려 준 영화(서랍의 포스터)
    },
    null,
    2,
  );
}

/** 내보낸 파일을 읽어 지금 기록에 합친다. 같은 날짜는 더 나중에 쓴 장이 남는다. 기록 파일이 아니면 null */
export function importJournal(
  text: string,
): { added: number; pages: JournalPage[]; drawer: unknown } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if (file.app !== "feelm" || file.kind !== "journal") return null;
  const incoming = cleanJournal(file.pages);
  // 서랍(본 영화 목록)만 든 파일도 받는다
  if (incoming.length === 0 && !Array.isArray(file.drawer)) return null;
  const byDay = new Map(loadJournal().map((p) => [p.day, p]));
  let added = 0;
  for (const p of incoming) {
    const mine = byDay.get(p.day);
    if (!mine) added += 1;
    if (!mine || p.at > mine.at) byDay.set(p.day, p);
  }
  const pages = cleanJournal([...byDay.values()]);
  save(pages);
  return { added, pages, drawer: file.drawer };
}

/** 브라우저에 이 사이트의 저장소를 스스로 지우지 말아 달라고 부탁한다(들어주지 않는 브라우저도 있다) */
export function keepJournal() {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // 부탁할 수 없는 브라우저에서는 넘어간다
  }
}
