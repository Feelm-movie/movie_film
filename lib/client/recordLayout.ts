// 기록 이미지(recordImage.ts)의 자리 계산. 그림을 그리지 않고 숫자만 정해서 테스트할 수 있게 따로 둔다.
// 인스타 스토리 크기이고, 위 230px와 아래 바닥글 밑은 스토리 화면의 이름과 답장 칸에 가려지는 자리라 비운다.
export const IMAGE_W = 1080;
export const IMAGE_H = 1920;
export const SIDE = 112;
export const NOTE_LINE = 68;
export const TITLE_LINE = 70;
export const POSTER_TOP = 330;
export const SHEETS_MAX = 10; // 스토리와 공유 창이 한 번에 받는 장 수에 맞춘다
const NOTE_BOTTOM = 1640; // 글이 내려올 수 있는 끝. 그 아래는 바닥글
const NEXT_TOP = 372; // 둘째 장부터, 그리고 영화 없는 기록에서 글이 시작하는 자리
const TITLE_MAX = 3;
// 글이 한 장에 들어가면 포스터를 그만큼만 줄인다. 어떻게 해도 한 장에 안 들어가면 포스터는 크게 두고 장을 나눈다
const POSTERS = [560, 460, 360];

type Measure = (text: string) => number;

/** 띄어쓰기에서만 줄을 바꾼다. 한 어절이 한 줄보다 길 때만 글자 사이를 끊는다 */
export function wrapText(text: string, width: number, measure: Measure) {
  const lines: string[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    let now = "";
    for (const word of raw.split(/\s+/).filter(Boolean)) {
      const joined = now ? `${now} ${word}` : word;
      if (measure(joined) <= width) {
        now = joined;
        continue;
      }
      if (now) lines.push(now);
      now = "";
      for (const ch of Array.from(word)) {
        if (now && measure(now + ch) > width) {
          lines.push(now);
          now = "";
        }
        now += ch;
      }
    }
    lines.push(now);
  }
  return lines;
}

export type RecordSheet = { noteTop: number; lines: string[] };
export type RecordLayout = {
  /** 포스터 폭. 포스터가 없으면 0 */
  poster: number;
  title: string[];
  titleTop: number;
  sheets: RecordSheet[];
  /** 정해 둔 장 수를 넘어 뒤가 빠졌는지 */
  cut: boolean;
};

export function layoutRecord({
  note,
  title,
  hasPoster,
  measureNote,
  measureTitle,
}: {
  note: string;
  title: string;
  hasPoster: boolean;
  measureNote: Measure;
  measureTitle: Measure;
}): RecordLayout {
  const width = IMAGE_W - SIDE * 2;
  const wrapped = title ? wrapText(title, width, measureTitle) : [];
  const head = wrapped.slice(0, TITLE_MAX);
  if (wrapped.length > TITLE_MAX) head[TITLE_MAX - 1] += "…";
  // 빈 줄은 이어서 하나까지만 둔다
  const lines = wrapText(
    note.trim().replace(/\n\s*\n\s*/g, "\n\n"),
    width,
    measureNote,
  );

  const at = (poster: number) => {
    const titleTop = poster ? POSTER_TOP + poster * 1.5 + 52 : POSTER_TOP;
    const noteTop = head.length
      ? titleTop + head.length * TITLE_LINE + 44
      : NEXT_TOP;
    return {
      titleTop,
      noteTop,
      room: Math.floor((NOTE_BOTTOM - noteTop) / NOTE_LINE),
    };
  };
  const sizes = hasPoster ? POSTERS : [0];
  const poster = sizes.find((w) => lines.length <= at(w).room) ?? sizes[0];
  const first = at(poster);

  const sheets: RecordSheet[] = [];
  let rest = lines;
  while (rest.length && sheets.length < SHEETS_MAX) {
    const noteTop = sheets.length ? NEXT_TOP : first.noteTop;
    const room = Math.max(1, Math.floor((NOTE_BOTTOM - noteTop) / NOTE_LINE));
    const now = rest.slice(0, room);
    rest = rest.slice(room);
    while (now.length && !now[now.length - 1]) now.pop();
    while (rest.length && !rest[0]) rest = rest.slice(1); // 새 장이 빈 줄로 시작하지 않게
    sheets.push({ noteTop, lines: now });
  }
  return {
    poster,
    title: head,
    titleTop: first.titleTop,
    sheets,
    cut: rest.length > 0,
  };
}
