import { listen } from "@tauri-apps/api/event";
import { CONFIG, PRESETS } from "./config";
import type { Preset } from "./config";
import { extractPalette } from "./palette";
import type { Hsl } from "./palette";

interface AudioPayload {
  level: number;
  bass: number;
  mid: number;
  treble: number;
  beat: boolean;
}

interface TrackPayload {
  active: boolean;
  playing: boolean;
  title: string;
  artist: string;
  album: string;
  app: string;
  cover: string | null;
}

const canvas = document.getElementById("glow-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

type Key = "level" | "bass" | "mid" | "treble";
const target = { level: 0, bass: 0, mid: 0, treble: 0 };
const cur = { level: 0, bass: 0, mid: 0, treble: 0 };
let pulse = 0;
let hueBase = 220;
let lastEvent = 0;

let coverPalette: Hsl[] | null = null;
let lastCover: string | null = null;
let lastTrackKey = "";
const edgeCur: Hsl[] = [0, 1, 2, 3].map(() => ({ h: 220, s: 90, l: 55 }));

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);
resize();

listen<AudioPayload>("audio-level", (e) => {
  const p = e.payload;
  target.level = p.level;
  target.bass = p.bass;
  target.mid = p.mid;
  target.treble = p.treble;
  if (p.beat) pulse = 1;
  lastEvent = performance.now();
});

listen<TrackPayload>("track-changed", async (e) => {
  const p = e.payload;
  const key = `${p.app}|${p.title}|${p.artist}`;
  if (key !== lastTrackKey) {
    lastTrackKey = key;
    console.log(`[lumabeat] ${p.active ? (p.playing ? "playing" : "paused") : "no session"}: ${p.artist} - ${p.title} (${p.app})`);
  }
  if (!CONFIG.useCoverColors || !p.active || !p.cover) {
    coverPalette = null;
    lastCover = null;
    return;
  }
  if (p.cover === lastCover) return;
  lastCover = p.cover;
  try {
    coverPalette = await extractPalette(p.cover);
  } catch (err) {
    console.warn("[lumabeat] palette extraction failed", err);
    coverPalette = null;
  }
});

function smooth(key: Key) {
  const t = target[key];
  const c = cur[key];
  cur[key] = c + (t - c) * (t > c ? CONFIG.attack : CONFIG.release);
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function targetColor(i: number, preset: Preset): Hsl {
  if (coverPalette) {
    const c = coverPalette[[0, 1, 2, 1][i]];
    return { h: c.h, s: clamp(c.s, 60, 100), l: clamp(c.l, 50, 64) };
  }
  if (preset.hues === "rainbow") {
    return { h: (hueBase + i * 70) % 360, s: preset.saturation, l: preset.lightness };
  }
  return { h: preset.hues[i], s: preset.saturation, l: preset.lightness };
}

function blendColor(c: Hsl, t: Hsl) {
  const k = CONFIG.colorSmoothing;
  const dh = ((t.h - c.h + 540) % 360) - 180;
  c.h = (c.h + dh * k + 360) % 360;
  c.s += (t.s - c.s) * k;
  c.l += (t.l - c.l) * k;
}

function drawEdge(
  poly: [number, number][],
  gx0: number, gy0: number, gx1: number, gy1: number,
  hue: number, sat: number, light: number, alpha: number,
) {
  const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = alpha * Math.pow(1 - t, CONFIG.falloff);
    g.addColorStop(t, `hsla(${hue}, ${sat}%, ${light}%, ${a})`);
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
  ctx.closePath();
  ctx.fill();
}

function frame(now: number) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const preset = PRESETS[CONFIG.preset] ?? PRESETS.rainbow;

  if (CONFIG.idleBreathing && now - lastEvent > CONFIG.idleAfterMs) {
    const breath = (Math.sin(now / 1200) * 0.5 + 0.5) * 0.15;
    target.level = target.bass = breath;
    target.mid = target.treble = 0.1;
  } else if (now - lastEvent > CONFIG.idleAfterMs) {
    target.level = target.bass = target.mid = target.treble = 0;
  }

  smooth("level");
  smooth("bass");
  smooth("mid");
  smooth("treble");
  pulse *= 0.9;
  hueBase = (hueBase + CONFIG.hueDrift + cur.treble * 0.8) % 360;

  for (let i = 0; i < 4; i++) blendColor(edgeCur[i], targetColor(i, preset));

  // edge order: top, right, bottom, left
  const unified = cur.level * 0.6 + cur.bass * 0.4;
  const energy =
    CONFIG.mode === "split"
      ? [cur.treble, cur.mid, cur.bass, cur.mid]
      : [unified, unified, unified, unified];

  const maxT = CONFIG.maxThickness * 1.3;
  const t = energy.map((e) =>
    clamp(
      CONFIG.minThickness +
        (CONFIG.maxThickness - CONFIG.minThickness) * e * 0.7 +
        pulse * CONFIG.beatFlash * 35,
      0,
      maxT,
    ),
  );
  const alpha = energy.map((e) =>
    clamp((0.15 + e * 0.6 + pulse * 0.3 * CONFIG.beatFlash) * CONFIG.intensity, 0, 1),
  );
  const hue = edgeCur.map(
    (c, i) => (c.h + (cur.mid - 0.5) * 20 + Math.sin(now / 3000 + i) * 8 + 360) % 360,
  );
  const sat = edgeCur.map((c) => clamp(c.s, 0, 100));
  const light = edgeCur.map((c) => clamp(c.l + pulse * 15 * CONFIG.beatFlash, 0, 92));

  const [tt, tr, tb, tl] = t;
  ctx.clearRect(0, 0, w, h);

  // Mitered frame: four trapezoids that tile the border with no overlap
  drawEdge(
    [[0, 0], [w, 0], [w - tr, tt], [tl, tt]],
    0, 0, 0, tt, hue[0], sat[0], light[0], alpha[0],
  );
  drawEdge(
    [[w, 0], [w, h], [w - tr, h - tb], [w - tr, tt]],
    w, 0, w - tr, 0, hue[1], sat[1], light[1], alpha[1],
  );
  drawEdge(
    [[0, h], [w, h], [w - tr, h - tb], [tl, h - tb]],
    0, h, 0, h - tb, hue[2], sat[2], light[2], alpha[2],
  );
  drawEdge(
    [[0, 0], [tl, tt], [tl, h - tb], [0, h]],
    0, 0, tl, 0, hue[3], sat[3], light[3], alpha[3],
  );

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
