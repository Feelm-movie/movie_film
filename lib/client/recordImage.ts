import inkImage from "@/app/components/ink.webp";
import paperImage from "@/app/components/paper.webp";
import { copy } from "@/content/copy";
import { inkSpot, paperDate, type JournalPage } from "@/lib/client/journal";
import {
  IMAGE_H,
  IMAGE_W,
  NOTE_LINE,
  POSTER_TOP,
  SIDE,
  TITLE_LINE,
  layoutRecord,
} from "@/lib/client/recordLayout";
import { pixelImage, tmdbImage } from "@/lib/client/tmdb";

// 기록 한 장을 이미지로 만든다 (12/26 태오, 2안: 포스터 크게). 화면을 찍는 것이 아니라 종이, 글, 포스터만 따로 그려서 버튼과 안내가 들어가지 않는다.
// 그리는 일은 모두 이 기기 안에서 한다. 쓴 글을 서버로 보내지 않는다.
// 종이 색, 잉크 색, 눌린 그림자는 journal.css의 값과 같다. 거기를 바꾸면 여기도 바꾼다.
const PAPER = "#d2c6b4";
const INK = "#16120d";
const INK_SOFT = "#4c4338";
const RULE = "rgb(40 35 29 / 0.38)";
const TAPE = "rgb(245 166 35 / 0.45)";
const FONT = '"Feelm Record", "Pretendard Variable", monospace';
const NOTE_FONT = `40px ${FONT}`;
const TITLE_FONT = `50px ${FONT}`;
const DATE_FONT = `34px ${FONT}`;
const FOOT_FONT = `29px ${FONT}`;
const LOAD_MS = 8000;

/** 못 불러오거나 너무 오래 걸리면 null */
function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), LOAD_MS);
    const done = (v: HTMLImageElement | null) => {
      window.clearTimeout(timer);
      resolve(v);
    };
    img.crossOrigin = "anonymous";
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
}

/** 심볼 파일에는 크기가 적혀 있지 않아 일부 브라우저가 캔버스에 못 그린다. 크기를 적어 넣어 부른다 */
async function loadSymbol() {
  try {
    const svg = await (await fetch("/logo/feelm-symbol.svg")).text();
    return await loadImage(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace("<svg ", '<svg width="180" height="230" '))}`,
    );
  } catch {
    return null;
  }
}

function sheetCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_W;
  canvas.height = IMAGE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.textBaseline = "middle";
  return { canvas, ctx };
}

/** 활자가 눌러 찍은 글자: 위쪽 안벽은 그늘지고 아래쪽 턱은 빛을 받는다 */
function press(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
) {
  for (const [color, dx, dy, blur] of [
    ["rgb(20 14 8 / 0.5)", -1, -1.8, 1.6],
    ["rgb(255 252 244 / 0.85)", 1.3, 2.6, 1],
  ] as const) {
    ctx.shadowColor = color;
    ctx.shadowOffsetX = dx;
    ctx.shadowOffsetY = dy;
    ctx.shadowBlur = blur;
    ctx.fillText(text, x, y);
  }
  ctx.shadowColor = "transparent";
}

function drawPaper(ctx: CanvasRenderingContext2D, paper: HTMLImageElement | null) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, IMAGE_W, IMAGE_H);
  if (paper)
    for (let y = 0; y < IMAGE_H; y += 1100)
      ctx.drawImage(paper, 0, y, 1100, 1100);
  // 가장자리는 살짝 바랜다
  ctx.save();
  ctx.translate(IMAGE_W / 2, IMAGE_H * 0.4);
  ctx.scale(1.3, IMAGE_H / IMAGE_W);
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, IMAGE_W);
  fade.addColorStop(0.62, "rgb(110 86 56 / 0)");
  fade.addColorStop(1, "rgb(110 86 56 / 0.2)");
  ctx.fillStyle = fade;
  ctx.fillRect(-IMAGE_W, -IMAGE_H, IMAGE_W * 2, IMAGE_H * 2);
  ctx.restore();
}

function drawPoster(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
) {
  const h = w * 1.5;
  ctx.save();
  ctx.translate(IMAGE_W / 2, POSTER_TOP + h / 2);
  ctx.rotate((-2 * Math.PI) / 180);
  ctx.shadowColor = "rgb(0 0 0 / 0.4)";
  ctx.shadowOffsetY = 11;
  ctx.shadowBlur = 24;
  // 2:3이 아닌 포스터는 가운데를 맞춰 자른다
  const cut = Math.min(img.naturalWidth / 2, img.naturalHeight / 3);
  ctx.drawImage(
    img,
    (img.naturalWidth - cut * 2) / 2,
    (img.naturalHeight - cut * 3) / 2,
    cut * 2,
    cut * 3,
    -w / 2,
    -h / 2,
    w,
    h,
  );
  ctx.shadowColor = "transparent";
  ctx.fillStyle = TAPE;
  for (const [side, deg] of [
    [-1, -28],
    [1, 24],
  ]) {
    ctx.save();
    ctx.translate(side * (w / 2 - 19), -h / 2);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.fillRect(-46, -19, 92, 38);
    ctx.restore();
  }
  ctx.restore();
}

/** 제목과 글. 잉크가 덜 묻은 자리가 옅어지도록 따로 그려서 잉크 자국으로 걸러 낸 뒤 종이에 얹는다 */
function drawInk(
  onto: CanvasRenderingContext2D,
  ink: HTMLImageElement | null,
  id: string,
  draw: (ctx: CanvasRenderingContext2D) => void,
) {
  const { canvas, ctx } = sheetCanvas();
  ctx.fillStyle = INK;
  draw(ctx);
  const stains = ink && ctx.createPattern(ink, "repeat");
  if (stains) {
    const [x, y] = inkSpot(id);
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = stains;
    ctx.scale(1.3, 1.3);
    ctx.translate(-x, -y);
    ctx.fillRect(0, 0, IMAGE_W + x, IMAGE_H + y);
  }
  onto.drawImage(canvas, 0, 0);
}

const toFile = (canvas: HTMLCanvasElement, name: string) =>
  new Promise<File>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b
          ? resolve(new File([b], name, { type: "image/jpeg" }))
          : reject(new Error("no blob")),
      "image/jpeg",
      0.92,
    ),
  );

export type RecordImages = { files: File[]; cut: boolean };

// 카드에서 보여 준 그림을 미리보기에서 다시 만들지 않게 마지막 것 하나를 기억한다
let last: { key: string; made: Promise<RecordImages> } | null = null;

export function recordImages(p: JournalPage): Promise<RecordImages> {
  const key = JSON.stringify([p.id, p.note, p.movie]);
  if (last?.key === key) return last.made;
  const forget = () => {
    if (last === mine) last = null;
  };
  const mine = {
    key,
    made: makeRecordImages(p).then(({ whole, ...made }) => {
      if (!whole) forget(); // 포스터나 종이를 못 불러왔으면 다음에 새로 만든다
      return made;
    }),
  };
  last = mine;
  mine.made.catch(forget);
  return mine.made;
}

async function makeRecordImages(
  p: JournalPage,
): Promise<RecordImages & { whole: boolean }> {
  const foot = { line: copy.journal.imageFoot, page: copy.journal.page };
  const title = p.movie?.title ?? "";
  const date = paperDate(p.day);
  // 글꼴이 글자 묶음마다 나뉘어 있어, 쓸 글자를 알려 주고 다 올 때까지 기다린다
  const letters = `${date}${title}${p.note}${foot.line}${foot.page(1, 1)}0123456789…`;
  const [paper, ink, symbol, poster] = await Promise.all([
    loadImage(paperImage.src),
    loadImage(inkImage.src),
    loadSymbol(),
    p.movie?.poster
      ? loadImage(pixelImage(tmdbImage(p.movie.poster, "w780")))
      : null,
    Promise.race([
      document.fonts.load(NOTE_FONT, letters).catch(() => []),
      new Promise((r) => window.setTimeout(r, LOAD_MS)),
    ]),
  ]);

  const ruler = sheetCanvas().ctx;
  const measure = (font: string) => (text: string) => {
    ruler.font = font;
    return ruler.measureText(text).width;
  };
  const layout = layoutRecord({
    note: p.note,
    title,
    hasPoster: poster !== null,
    measureNote: measure(NOTE_FONT),
    measureTitle: measure(TITLE_FONT),
  });

  const files: File[] = [];
  const n = layout.sheets.length;
  for (const [i, sheet] of layout.sheets.entries()) {
    const { canvas, ctx } = sheetCanvas();
    drawPaper(ctx, paper);

    const cover = i === 0 && layout.title.length > 0;
    ctx.fillStyle = INK_SOFT;
    ctx.font = DATE_FONT;
    ctx.textAlign = cover ? "center" : "left";
    press(ctx, date, cover ? IMAGE_W / 2 : SIDE, 254);
    if (!cover) {
      ctx.strokeStyle = RULE;
      ctx.lineWidth = 3;
      ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.moveTo(SIDE, 306);
      ctx.lineTo(IMAGE_W - SIDE, 306);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (cover && poster) drawPoster(ctx, poster, layout.poster);

    drawInk(ctx, ink, p.id, (c) => {
      if (cover) {
        c.font = TITLE_FONT;
        c.textAlign = "center";
        layout.title.forEach((t, k) =>
          press(
            c,
            t,
            IMAGE_W / 2,
            layout.titleTop + TITLE_LINE * (k + 0.5),
          ),
        );
      }
      c.font = NOTE_FONT;
      c.textAlign = "left";
      sheet.lines.forEach((t, k) =>
        press(c, t, SIDE, sheet.noteTop + NOTE_LINE * (k + 0.5)),
      );
    });

    ctx.fillStyle = INK_SOFT;
    ctx.font = FOOT_FONT;
    ctx.textAlign = "left";
    press(ctx, n > 1 ? foot.page(i + 1, n) : foot.line, SIDE, 1741);
    if (symbol) ctx.drawImage(symbol, IMAGE_W - SIDE - 45, 1712, 45, 58);

    files.push(
      await toFile(canvas, `Feelm 기록 ${p.day}${n > 1 ? ` ${i + 1}` : ""}.jpg`),
    );
  }
  return {
    files,
    cut: layout.cut,
    whole: !!paper && !!ink && !!symbol && (!!poster || !p.movie?.poster),
  };
}
