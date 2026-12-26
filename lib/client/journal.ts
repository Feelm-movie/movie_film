import { todayKey } from "./today";

// 기록 (12/21 태오, Platen 참고): 종이 한 장에 그날 쓴 기분 한 줄, 추천받은 영화, 본 뒤 감상이 찍힌다.
// 12/22 태오: 보기로 한 영화마다 새 장이 생기고 "영화를 본 후 마음" 칸은 비어 있다. 그날 미리 써 둔 글은 영화 없는 장으로 따로 남는다.
// 그래서 하루에 여러 장이 있을 수 있고, 장은 id로 가린다(예전 기록은 날짜가 id다).
// 로그인이 없어서 이 기기의 브라우저 저장소에만 둔다. 사용자가 쓴 문장과 감상은 서버나 GA로 보내지 않는다.
// 포스터는 그림을 저장하지 않고 TMDB 포스터 경로만 둔다(볼 때 불러온다).
// 영화 리뷰(만족도 카드의 표정, 한줄평)와는 별개의 기능이다. 리뷰에서 고른 값은 여기에 넣지 않는다.
// 종이 모양(paper)은 나중에 판매할 기록 모델링으로 바꿔 끼울 자리다. 지금은 기본 종이 하나뿐이다.

export const JOURNAL_KEY = "feelm:journal";
const DRAFTS_KEY = "feelm:journal-drafts"; // 아직 종이에 찍지 않은 글
export const MOOD_MAX = 200;
export const NOTE_MAX = 1500; // 12/23 태오: 300자에서 늘렸다
export const NOTE_COUNT_FROM = 1400; // 여기부터 적은 글자 수를 보여 준다

export type JournalAfter = "bad" | "okay" | "good";
export type JournalMovie = { id: number; title: string; poster: string | null };
export type JournalPage = {
  /** 장을 가리는 값. 그날 첫 장은 날짜, 영화 때문에 새로 생긴 장은 "날짜#영화번호" */
  id: string;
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
  const byId = new Map<string, JournalPage>();
  for (const p of raw) {
    if (typeof p !== "object" || p === null) continue;
    const { id, day, mood, movie, after, note, at } = p as Record<
      string,
      unknown
    >;
    if (
      typeof day !== "string" ||
      !DAY.test(day) ||
      typeof mood !== "string" ||
      typeof at !== "number"
    )
      continue;
    const key =
      typeof id === "string" && id.startsWith(day) && id.length <= 40
        ? id
        : day;
    byId.set(key, {
      id: key,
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
  // 장 수를 제한하지 않는다: 오래된 기록을 말없이 지우지 않고, 저장소가 차면 알린다(writeNote)
  return [...byId.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.at - b.at,
  );
}

/** 기록에 남긴 영화(번호와 제목만), 최근 장부터. 추천 요청의 seen에 합쳐 다시 추천되지 않게 한다(lib/client/seen.ts seenForRequest).
 *  사용자가 쓴 글(기분 한 줄, 감상)은 꺼내지 않는다 */
export function journalMovies(pages: JournalPage[] = loadJournal()): { id: number; title: string }[] {
  const out: { id: number; title: string }[] = [];
  for (let i = pages.length - 1; i >= 0; i--) {
    const m = pages[i].movie;
    if (m) out.push({ id: m.id, title: m.title });
  }
  return out;
}

/** 그 영화가 찍힌 장. 같은 영화를 다시 보기로 하면 빈 장이 새로 생기므로, 글을 남긴 장 가운데 가장 최근 것을 먼저 찾는다 */
export function pageOfMovie(pages: JournalPage[], movieId: number) {
  const mine = pages.filter((p) => p.movie?.id === movieId).reverse();
  return mine.find((p) => p.note) ?? mine[0];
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

/** 저장했으면 true. 저장소가 꽉 찼거나 막혀 있으면 false(추천은 그대로 된다) */
function save(pages: JournalPage[]): boolean {
  try {
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(pages));
    return true;
  } catch {
    return false;
  }
}

// 쓰던 글 (12/26): 종이에 찍기 전에 새로고침되거나 앱이 꺼져도 남도록 칠 때마다 이 기기에 적어 둔다.
// 기록과 마찬가지로 서버나 GA로 보내지 않는다. 찍거나 그만 쓰거나 지우면 함께 지운다
export type JournalDrafts = Record<string, { text: string; at: number }>;

export function loadDrafts(): JournalDrafts {
  const out: JournalDrafts = {};
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(DRAFTS_KEY) ?? "{}",
    );
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      return out;
    for (const [id, d] of Object.entries(raw as Record<string, unknown>)) {
      const { text, at } = (d ?? {}) as Record<string, unknown>;
      if (DAY.test(id.slice(0, 10)) && typeof text === "string" && text.trim())
        out[id] = {
          text: text.slice(0, NOTE_MAX),
          at: typeof at === "number" ? at : 0,
        };
    }
  } catch {
    // 읽을 수 없으면 쓰던 글이 없는 것으로 본다
  }
  return out;
}

/** 쓰던 글을 적어 두고 그 시각을 돌려준다. 빈 글이면 지운다. 다른 탭에서 쓰던 글을 덮지 않게 그때그때 다시 읽는다 */
export function saveDraft(id: string, text: string, now = Date.now()) {
  const drafts = loadDrafts();
  if (text.trim()) drafts[id] = { text: text.slice(0, NOTE_MAX), at: now };
  else delete drafts[id];
  try {
    if (Object.keys(drafts).length)
      window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    else window.localStorage.removeItem(DRAFTS_KEY);
  } catch {
    // 저장소가 꽉 찼으면 화면에 있는 글만 남는다. 종이에 찍을 때 알린다
  }
  return now;
}

/** 쓰던 글이 있지만 아직 저장된 장이 없는 날(밤에 쓰다 꺼지고 다음 날 들어온 경우). 그날의 빈 장을 다시 보여 준다 */
export const draftDays = (drafts: JournalDrafts, pages: JournalPage[]) =>
  Object.keys(drafts).filter(
    (id) => DAY.test(id) && !pages.some((p) => p.id === id),
  );

/** 추천을 받은 순간: 오늘의 빈 장(영화도 글도 없는 장)에 기분 한 줄만 적는다. 오늘 장이 하나도 없으면 새로 만든다.
 *  영화는 "보러 가기"를 눌러 보기로 했을 때 찍힌다(writeResult). 이미 글이나 영화가 있는 장은 건드리지 않는다 */
export function writeMood(mood: string, now = new Date()) {
  const day = todayKey(now);
  const pages = loadJournal();
  const todays = pages.filter((p) => p.day === day);
  const blank = todays.find((p) => !p.movie && !p.note);
  if (!blank && todays.length > 0) return;
  const page: JournalPage = {
    id: blank?.id ?? day,
    day,
    mood: mood.trim().slice(0, MOOD_MAX),
    movie: null,
    after: null,
    note: "",
    at: blank?.at ?? now.getTime(),
  };
  save(cleanJournal([...pages.filter((p) => p.id !== page.id), page]));
}

/** "보러 가기"를 누른 순간: 그 영화의 장을 만든다. "영화를 본 후 마음" 칸은 비어 있다.
 *  오늘 같은 영화의 장이 있으면 그 장을 그대로 두고, 오늘의 빈 장(글 없는 장)이 있으면 거기에 찍는다.
 *  그날 미리 써 둔 글은 영화 없는 장으로 남는다. 기분 한 줄을 모르면(새로고침 뒤) 빈 장에 적혀 있던 것을 쓴다 */
export function writeResult(
  mood: string,
  movie: { id: number; title: string; poster_path: string | null },
  now = new Date(),
) {
  const day = todayKey(now);
  const pages = loadJournal();
  const todays = pages.filter((p) => p.day === day);
  const same = todays.find((p) => p.movie?.id === movie.id);
  // 쓰던 글이 있는 장은 빈 장이 아니다. 거기에 영화를 찍으면 쓰던 글이 엉뚱한 영화의 감상이 된다(12/26)
  const drafts = loadDrafts();
  const blank = todays.find((p) => !p.movie && !p.note && !drafts[p.id]);
  const text = mood.trim().slice(0, MOOD_MAX);
  const base = same ?? blank;
  const taken = new Set([...pages.map((p) => p.id), ...Object.keys(drafts)]);
  const page: JournalPage = {
    id: base?.id ?? (taken.has(day) ? `${day}#${movie.id}` : day),
    day,
    mood: text || (base?.mood ?? ""),
    movie: { id: movie.id, title: movie.title, poster: movie.poster_path },
    after: same?.after ?? null,
    note: same?.note ?? "",
    at: base?.at ?? now.getTime(),
  };
  save(cleanJournal([...pages.filter((p) => p.id !== page.id), page]));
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

/** 기록 쓰기: 그 장에 내 글을 남긴다. 추천을 받지 않은 날도 쓸 수 있어서, 없으면 그날의 장을 만든다
 *  (자정을 넘겨 찍어도 쓰기 시작한 날의 장에 남는다). 이 기기에 저장하지 못했으면 null */
export function writeNote(
  id: string,
  note: string,
  now = new Date(),
): JournalPage[] | null {
  const pages = loadJournal();
  const text = note.trim().slice(0, NOTE_MAX);
  const i = pages.findIndex((p) => p.id === id);
  if (i >= 0) pages[i] = { ...pages[i], note: text };
  else if (DAY.test(id))
    pages.push({
      id,
      day: id,
      mood: "",
      movie: null,
      after: null,
      note: text,
      at: now.getTime(),
    });
  else return pages;
  const next = cleanJournal(pages);
  return save(next) ? next : null;
}

/** 기록 지우기(12/24 태오): 고른 장을 통째로 지운다. 이 기기에만 있는 값이라 되살릴 수 없다 */
export function deletePages(ids: string[]) {
  const next = loadJournal().filter((p) => !ids.includes(p.id));
  save(next);
  return next;
}

/** 종이 위에 보일 날짜: 2026. 12. 21. 월요일 */
/** 잉크 자국(ink.webp)을 어디서부터 댈지. 장마다 달라서 옅은 글자가 늘 같은 자리에 오지 않고, 같은 장은 언제 봐도 같다 */
export function inkSpot(id: string): [number, number] {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return [h % 320, (h >>> 12) % 320];
}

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

/** 내보낸 파일을 읽어 지금 기록에 합친다. 같은 장은 더 나중에 쓴 것이 남는다. 기록 파일이 아니면 null */
export function importJournal(
  text: string,
): {
  added: number;
  pages: JournalPage[];
  drawer: unknown;
  saved: boolean;
} | null {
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
  const byDay = new Map(loadJournal().map((p) => [p.id, p]));
  let added = 0;
  for (const p of incoming) {
    const mine = byDay.get(p.id);
    if (!mine) added += 1;
    if (!mine || p.at > mine.at) byDay.set(p.id, p);
  }
  const pages = cleanJournal([...byDay.values()]);
  return { added, pages, drawer: file.drawer, saved: save(pages) };
}

/** 브라우저에 이 사이트의 저장소를 스스로 지우지 말아 달라고 부탁한다(들어주지 않는 브라우저도 있다) */
export function keepJournal() {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // 부탁할 수 없는 브라우저에서는 넘어간다
  }
}
