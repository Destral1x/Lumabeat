import { settings } from './config';
import type { Hsl } from './palette';

export interface Frame {
  w: number;
  h: number;
  now: number;
  dt: number;
  level: number;
  bass: number;
  mid: number;
  treble: number;
  pulse: number;
  bands: number[];
  colors: Hsl[]; // top, right, bottom, left
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const hsla = (c: Hsl, a: number, lAdd = 0) =>
  `hsla(${c.h.toFixed(1)}, ${clamp(c.s, 0, 100).toFixed(1)}%, ${clamp(c.l + lAdd, 0, 92).toFixed(1)}%, ${clamp(a, 0, 1).toFixed(3)})`;

function fadePoly(
  ctx: CanvasRenderingContext2D,
  poly: [number, number][],
  gx0: number, gy0: number, gx1: number, gy1: number,
  c: Hsl, alpha: number, lAdd: number,
) {
  const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    g.addColorStop(t, hsla(c, alpha * Math.pow(1 - t, settings.falloff), lAdd));
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
  ctx.closePath();
  ctx.fill();
}

// Theme 1: mitered glow frame, edges react to different parts of the spectrum
export function drawBorder(ctx: CanvasRenderingContext2D, f: Frame, alphaScale = 1) {
  const s = settings;
  const unified = f.level * 0.6 + f.bass * 0.4;
  const energy =
    s.mode === 'split' ? [f.treble, f.mid, f.bass, f.mid] : [unified, unified, unified, unified];

  const minT = 18;
  const maxT = s.thickness;
  const t = energy.map((e) =>
    clamp(minT + (maxT - minT) * e * 0.7 + f.pulse * s.beatFlash * maxT * 0.25, 0, maxT * 1.3),
  );
  const a = energy.map((e) =>
    clamp((0.12 + e * 0.6 + f.pulse * 0.3 * s.beatFlash) * s.intensity * alphaScale, 0, 1),
  );
  const lAdd = f.pulse * 15 * s.beatFlash;

  const { w, h, colors } = f;
  const [tt, tr, tb, tl] = t;

  fadePoly(ctx, [[0, 0], [w, 0], [w - tr, tt], [tl, tt]], 0, 0, 0, tt, colors[0], a[0], lAdd);
  fadePoly(ctx, [[w, 0], [w, h], [w - tr, h - tb], [w - tr, tt]], w, 0, w - tr, 0, colors[1], a[1], lAdd);
  fadePoly(ctx, [[0, h], [w, h], [w - tr, h - tb], [tl, h - tb]], 0, h, 0, h - tb, colors[2], a[2], lAdd);
  fadePoly(ctx, [[0, 0], [tl, tt], [tl, h - tb], [0, h]], 0, 0, tl, 0, colors[3], a[3], lAdd);
}

// Pre-rendered soft glow dots, cached by quantized color (much cheaper than shadowBlur)
const sprites = new Map<string, HTMLCanvasElement>();

function glowSprite(c: Hsl, lAdd: number): HTMLCanvasElement {
  const hue = (Math.round(c.h / 6) * 6) % 360;
  const sat = Math.round(clamp(c.s, 0, 100) / 10) * 10;
  const lig = Math.round(clamp(c.l + lAdd, 0, 92) / 6) * 6;
  const key = `${hue}|${sat}|${lig}`;
  let sp = sprites.get(key);
  if (!sp) {
    if (sprites.size > 300) sprites.clear();
    sp = document.createElement('canvas');
    sp.width = 64;
    sp.height = 64;
    const g = sp.getContext('2d')!;
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, `hsla(${hue}, ${sat}%, ${lig}%, 1)`);
    rg.addColorStop(0.35, `hsla(${hue}, ${sat}%, ${lig}%, 0.55)`);
    rg.addColorStop(1, `hsla(${hue}, ${sat}%, ${lig}%, 0)`);
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    sprites.set(key, sp);
  }
  return sp;
}

// Theme 2: soft border plus light comets travelling around the screen perimeter
let phase = 0;
export function drawFlow(ctx: CanvasRenderingContext2D, f: Frame) {
  const s = settings;
  drawBorder(ctx, f, 0.45);

  phase = (phase + f.dt * (0.00004 + f.level * 0.00022 * s.sensitivity)) % 1;
  const m = 6;
  const W = f.w - 2 * m;
  const H = f.h - 2 * m;
  const P = 2 * (W + H);
  const at = (d: number): [number, number] => {
    d = ((d % P) + P) % P;
    if (d < W) return [m + d, m];
    d -= W;
    if (d < H) return [m + W, m + d];
    d -= H;
    if (d < W) return [m + W - d, m + H];
    d -= W;
    return [m, m + H - d];
  };

  const heads = 3;
  const trail = P * 0.16;
  const steps = 24;
  ctx.globalCompositeOperation = 'lighter';
  for (let hd = 0; hd < heads; hd++) {
    const sp = glowSprite(f.colors[hd % 4], 8);
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      const [x, y] = at(phase * P + (hd * P) / heads - u * trail);
      const alpha = (1 - u) * (0.3 + f.level * 0.5 + f.pulse * 0.3) * s.intensity;
      const r = (10 + f.bass * 18 + f.pulse * 10) * (1 - u * 0.6);
      const d = r * 3.6;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.drawImage(sp, x - d / 2, y - d / 2, d, d);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// Theme 3: spectrum bars on the left, right and bottom edges
export function drawBars(ctx: CanvasRenderingContext2D, f: Frame) {
  const s = settings;
  const n = f.bands.length || 1;
  const maxLen = s.thickness * 1.6;
  const { w, h } = f;
  ctx.globalCompositeOperation = 'lighter';

  // left and right: low frequencies at the bottom
  const slot = h / n;
  const bh = slot * 0.62;
  for (let i = 0; i < n; i++) {
    const v = clamp(f.bands[i] * s.sensitivity + f.pulse * 0.08 * s.beatFlash, 0, 1);
    const len = 6 + v * maxLen;
    const y = h - (i + 0.5) * slot - bh / 2;
    const a = clamp((0.25 + v * 0.7) * s.intensity, 0, 1);

    const gl = ctx.createLinearGradient(0, 0, len, 0);
    gl.addColorStop(0, hsla(f.colors[3], a));
    gl.addColorStop(1, hsla(f.colors[3], 0));
    ctx.fillStyle = gl;
    ctx.fillRect(0, y, len, bh);

    const gr = ctx.createLinearGradient(w, 0, w - len, 0);
    gr.addColorStop(0, hsla(f.colors[1], a));
    gr.addColorStop(1, hsla(f.colors[1], 0));
    ctx.fillStyle = gr;
    ctx.fillRect(w - len, y, len, bh);
  }

  // bottom: mirrored from the centre, low frequencies in the middle
  const slotX = w / (n * 2);
  const bw = slotX * 0.62;
  for (let i = 0; i < n; i++) {
    const v = clamp(f.bands[i] * s.sensitivity + f.pulse * 0.08 * s.beatFlash, 0, 1);
    const len = 4 + v * maxLen * 0.8;
    const a = clamp((0.25 + v * 0.7) * s.intensity, 0, 1);
    const c = f.colors[2];
    const xr = w / 2 + (i + 0.19) * slotX;
    const xl = w / 2 - (i + 0.81) * slotX;

    const g = ctx.createLinearGradient(0, h, 0, h - len);
    g.addColorStop(0, hsla(c, a));
    g.addColorStop(1, hsla(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(xr, h - len, bw, len);
    ctx.fillRect(xl, h - len, bw, len);
  }
  ctx.globalCompositeOperation = 'source-over';
}
