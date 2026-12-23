import { pixelImage, tmdbImage } from "@/lib/client/tmdb";

// 포스터에서 눈에 띄는 색 세 개를 뽑는다 (만족도 카드 뒤의 빛, 12/3 태오)
// - 작은 포스터(w92)를 16×24로 줄여 픽셀마다 색상(hue)을 12칸으로 나눠 모으고, 채도가 높은 칸 순서로 세 개를 고른다
// - 너무 어둡거나 회색에 가까운 픽셀은 뺀다(빛으로 쓰면 탁해진다)
// - 고른 색은 밝기·채도를 맞춰 어두운 바탕에서 은은하게 빛나도록 한다
// - 색이 한두 개뿐인 포스터는 가장 강한 색을 색상환에서 살짝 돌려 채운다. 흑백 포스터면 null(기본 호박색 빛을 쓴다)

const cache = new Map<string, string[] | null>();
const BINS = 12;

function toHsl(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h =
    max === r
      ? ((g - b) / d) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

const glow = (h: number, s: number) =>
  `hsl(${Math.round(h)} ${Math.round(Math.min(90, Math.max(55, s * 100)))}% 58%)`;

export function readPalette(posterPath: string): Promise<string[] | null> {
  if (cache.has(posterPath))
    return Promise.resolve(cache.get(posterPath) ?? null);
  return new Promise((resolve) => {
    const done = (v: string[] | null) => {
      cache.set(posterPath, v);
      resolve(v);
    };
    const img = new Image();
    img.crossOrigin = "anonymous"; // 다른 사이트의 이미지에서 색을 읽으려면 필요하다
    img.onerror = () => done(null);
    img.onload = () => {
      try {
        const w = 16;
        const h = 24;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return done(null);
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const bins = Array.from({ length: BINS }, () => ({
          weight: 0,
          x: 0,
          y: 0,
          s: 0,
          n: 0,
        }));
        for (let i = 0; i < data.length; i += 4) {
          const c = toHsl(data[i], data[i + 1], data[i + 2]);
          if (c.l < 0.12 || c.l > 0.92 || c.s < 0.18) continue;
          const bin = bins[Math.floor(c.h / (360 / BINS)) % BINS];
          bin.weight += c.s;
          // 색상은 동그라미 위의 각도라 평균을 낼 때 좌표로 바꿔 더한다
          bin.x += Math.cos((c.h * Math.PI) / 180);
          bin.y += Math.sin((c.h * Math.PI) / 180);
          bin.s += c.s;
          bin.n += 1;
        }
        const ranked = bins
          .filter((b) => b.n > 0)
          .sort((a, b) => b.weight - a.weight);
        if (!ranked.length || ranked[0].weight < 3) return done(null);
        const picked = ranked
          .filter((b) => b.weight >= ranked[0].weight * 0.08)
          .slice(0, 3)
          .map((b) => {
            let hue = (Math.atan2(b.y, b.x) * 180) / Math.PI;
            if (hue < 0) hue += 360;
            return { h: hue, s: b.s / b.n };
          });
        while (picked.length < 3) {
          const base = picked[0];
          picked.push({
            h: (base.h + (picked.length === 1 ? 32 : -32) + 360) % 360,
            s: base.s,
          });
        }
        done(picked.map((c) => glow(c.h, c.s)));
      } catch {
        done(null);
      }
    };
    img.src = pixelImage(tmdbImage(posterPath, "w92"));
  });
}
