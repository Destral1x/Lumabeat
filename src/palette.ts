export interface Hsl {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s, l];
}

const hueDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

// Returns exactly 3 vivid colors taken from the cover art
export async function extractPalette(src: string): Promise<Hsl[]> {
  const img = new Image();
  img.src = src;
  await img.decode();

  const size = 48;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, size, size);
  const data = x.getImageData(0, 0, size, size).data;

  const BINS = 24;
  const weight = new Array(BINS).fill(0);
  const sumX = new Array(BINS).fill(0);
  const sumY = new Array(BINS).fill(0);
  const sumS = new Array(BINS).fill(0);
  const sumL = new Array(BINS).fill(0);
  let avgL = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    avgL += l;
    count++;
    if (l < 0.12 || l > 0.93 || s < 0.25) continue;
    const w = s * (1 - Math.abs(2 * l - 1)) + 0.01;
    const bin = Math.floor((h / 360) * BINS) % BINS;
    const rad = (h * Math.PI) / 180;
    weight[bin] += w;
    sumX[bin] += Math.cos(rad) * w;
    sumY[bin] += Math.sin(rad) * w;
    sumS[bin] += s * w;
    sumL[bin] += l * w;
  }

  const order = [...Array(BINS).keys()]
    .filter((b) => weight[b] > 0)
    .sort((a, b) => weight[b] - weight[a]);

  const picked: Hsl[] = [];
  for (const b of order) {
    let h = (Math.atan2(sumY[b], sumX[b]) * 180) / Math.PI;
    if (h < 0) h += 360;
    if (picked.some((p) => hueDist(p.h, h) < 40)) continue;
    picked.push({
      h,
      s: (sumS[b] / weight[b]) * 100,
      l: (sumL[b] / weight[b]) * 100,
    });
    if (picked.length === 3) break;
  }

  // Grayscale / very dark or bright covers: fall back to soft white
  if (picked.length === 0) {
    const l = count ? (avgL / count) * 100 : 80;
    picked.push({ h: 0, s: 0, l: Math.min(90, Math.max(60, l)) });
  }

  // Fill up to 3 colors with hue-shifted variants of the first one
  while (picked.length < 3) {
    const base = picked[0];
    picked.push({
      h: (base.h + 40 * picked.length) % 360,
      s: base.s,
      l: base.l,
    });
  }
  return picked;
}
