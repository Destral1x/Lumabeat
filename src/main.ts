import { listen } from "@tauri-apps/api/event";
import { CONFIG, PRESETS } from "./config";

interface AudioPayload {
  level: number;
  bass: number;
  mid: number;
  treble: number;
  beat: boolean;
}

const canvas = document.getElementById("glow-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

type Key = "level" | "bass" | "mid" | "treble";
const target = { level: 0, bass: 0, mid: 0, treble: 0 };
const cur = { level: 0, bass: 0, mid: 0, treble: 0 };
let pulse = 0;
let hueBase = 220;
let lastEvent = 0;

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

function smooth(key: Key) {
  const t = target[key];
  const c = cur[key];
  cur[key] = c + (t - c) * (t > c ? CONFIG.attack : CONFIG.release);
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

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
  const hue = [0, 1, 2, 3].map((i) => {
    if (preset.hues === "rainbow") return (hueBase + i * 70 + cur.mid * 40) % 360;
    return (
      (preset.hues[i] + (cur.mid - 0.5) * 20 + Math.sin(now / 3000 + i) * 8 + 360) % 360
    );
  });
  const light = clamp(preset.lightness + pulse * 15 * CONFIG.beatFlash, 0, 92);
  const sat = preset.saturation;

  const [tt, tr, tb, tl] = t;
  ctx.clearRect(0, 0, w, h);

  // Mitered frame: four trapezoids that tile the border with no overlap
  drawEdge(
    [[0, 0], [w, 0], [w - tr, tt], [tl, tt]],
    0, 0, 0, tt, hue[0], sat, light, alpha[0],
  );
  drawEdge(
    [[w, 0], [w, h], [w - tr, h - tb], [w - tr, tt]],
    w, 0, w - tr, 0, hue[1], sat, light, alpha[1],
  );
  drawEdge(
    [[0, h], [w, h], [w - tr, h - tb], [tl, h - tb]],
    0, h, 0, h - tb, hue[2], sat, light, alpha[2],
  );
  drawEdge(
    [[0, 0], [tl, tt], [tl, h - tb], [0, h]],
    0, 0, tl, 0, hue[3], sat, light, alpha[3],
  );

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
