import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { PRESETS, settings, onSettings } from './config';
import type { Preset } from './config';
import { extractPalette } from './palette';
import type { Hsl } from './palette';
import { drawBars, drawBorder, drawFlow } from './themes';
import type { Frame } from './themes';

interface AudioPayload {
  level: number;
  bass: number;
  mid: number;
  treble: number;
  beat: boolean;
  bands: number[];
}

interface TrackPayload {
  key: string;
  active: boolean;
  playing: boolean;
  title: string;
  artist: string;
  album: string;
  app: string;
  duration: number;
  cover: string | null;
}

const canvas = document.getElementById('glow-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const monitorIndex = parseInt(getCurrentWindow().label.replace('overlay-', ''), 10) || 0;

const BANDS = 32;
const target = { level: 0, bass: 0, mid: 0, treble: 0 };
const cur = { level: 0, bass: 0, mid: 0, treble: 0 };
type Key = keyof typeof cur;
const targetBands: number[] = new Array(BANDS).fill(0);
const curBands: number[] = new Array(BANDS).fill(0);
const edgeCur: Hsl[] = [0, 1, 2, 3].map(() => ({ h: 220, s: 90, l: 55 }));

let pulse = 0;
let hueBase = 220;
let lastAudio = 0;
let lastLoud = 0;
let lastFrame = 0;
let asleep = false;
let onBattery = false;
let coverPalette: Hsl[] | null = null;
let lastCover: string | null = null;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// Battery saver: cap at 30 FPS while unplugged
const nav = navigator as Navigator & {
  getBattery?: () => Promise<{ charging: boolean; addEventListener: (t: string, cb: () => void) => void }>;
};
nav.getBattery?.()
  .then((b) => {
    const sync = () => {
      onBattery = !b.charging;
    };
    sync();
    b.addEventListener('chargingchange', sync);
  })
  .catch(() => {});

function wake() {
  if (asleep) {
    asleep = false;
    lastFrame = performance.now();
    requestAnimationFrame(frame);
  }
}

listen<AudioPayload>('audio-level', (e) => {
  const p = e.payload;
  const k = settings.sensitivity;
  target.level = Math.min(1, p.level * k);
  target.bass = Math.min(1, p.bass * k);
  target.mid = Math.min(1, p.mid * k);
  target.treble = Math.min(1, p.treble * k);
  for (let i = 0; i < BANDS; i++) targetBands[i] = Math.min(1, (p.bands[i] ?? 0) * k);
  if (p.beat) pulse = 1;
  const now = performance.now();
  lastAudio = now;
  if (p.level > 0.03) {
    lastLoud = now;
    wake();
  }
});

listen<TrackPayload>('track-changed', async (e) => {
  const p = e.payload;
  if (!settings.useCoverColors || !p.active || !p.cover) {
    coverPalette = null;
    lastCover = null;
    return;
  }
  if (p.cover === lastCover) return;
  lastCover = p.cover;
  try {
    coverPalette = await extractPalette(p.cover);
  } catch (err) {
    console.warn('[lumabeat] palette extraction failed', err);
    coverPalette = null;
  }
});

onSettings((s) => {
  if (!s.useCoverColors) {
    coverPalette = null;
    lastCover = null;
  }
  wake();
});

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function targetColor(i: number, preset: Preset): Hsl {
  if (coverPalette && settings.useCoverColors) {
    const c = coverPalette[[0, 1, 2, 1][i]];
    return { h: c.h, s: clamp(c.s, 60, 100), l: clamp(c.l, 50, 64) };
  }
  if (preset.hues === 'rainbow') {
    return { h: (hueBase + i * 70) % 360, s: preset.saturation, l: preset.lightness };
  }
  return { h: preset.hues[i], s: preset.saturation, l: preset.lightness };
}

function blendColor(c: Hsl, t: Hsl) {
  const k = 0.05;
  const dh = ((t.h - c.h + 540) % 360) - 180;
  c.h = (c.h + dh * k + 360) % 360;
  c.s += (t.s - c.s) * k;
  c.l += (t.l - c.l) * k;
}

function smooth(key: Key) {
  const t = target[key];
  const c = cur[key];
  cur[key] = c + (t - c) * (t > c ? 0.55 : 0.08);
}

function frame(now: number) {
  if (asleep) return;

  const minMs = settings.lowPowerFps && onBattery ? 33 : 0;
  if (minMs && now - lastFrame < minMs) {
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(100, now - lastFrame || 16);
  lastFrame = now;

  const w = window.innerWidth;
  const h = window.innerHeight;

  if (settings.monitorsOff.includes(monitorIndex)) {
    ctx.clearRect(0, 0, w, h);
    setTimeout(() => requestAnimationFrame(frame), 500);
    return;
  }

  // no audio packets for a moment: ease everything to zero
  if (now - lastAudio > 400) {
    target.level = target.bass = target.mid = target.treble = 0;
    targetBands.fill(0);
  }

  smooth('level');
  smooth('bass');
  smooth('mid');
  smooth('treble');
  for (let i = 0; i < BANDS; i++) {
    const t = targetBands[i];
    curBands[i] += (t - curBands[i]) * (t > curBands[i] ? 0.6 : 0.12);
  }
  pulse *= 0.9;
  hueBase = (hueBase + settings.hueDrift + cur.treble * 0.8) % 360;

  // Silence: after the light has faded out, stop drawing completely
  const quiet =
    cur.level < 0.01 && cur.bass < 0.01 && pulse < 0.02 && curBands.every((v) => v < 0.02);
  if (quiet && now - lastAudio > 400 && now - lastLoud > 1500) {
    ctx.clearRect(0, 0, w, h);
    asleep = true;
    return;
  }

  const preset = PRESETS[settings.preset] ?? PRESETS.rainbow;
  for (let i = 0; i < 4; i++) blendColor(edgeCur[i], targetColor(i, preset));
  const colors: Hsl[] = edgeCur.map((c, i) => ({
    h: (c.h + (cur.mid - 0.5) * 20 + Math.sin(now / 3000 + i) * 8 + 360) % 360,
    s: c.s,
    l: c.l,
  }));

  const f: Frame = {
    w,
    h,
    now,
    dt,
    level: cur.level,
    bass: cur.bass,
    mid: cur.mid,
    treble: cur.treble,
    pulse,
    bands: curBands,
    colors,
  };

  ctx.clearRect(0, 0, w, h);
  if (settings.theme === 'flow') drawFlow(ctx, f);
  else if (settings.theme === 'bars') drawBars(ctx, f);
  else drawBorder(ctx, f);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
