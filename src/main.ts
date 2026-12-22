import { listen } from "@tauri-apps/api/event";

interface AudioPayload {
  level: number;
  bass: number;
  mid: number;
  treble: number;
  beat: boolean;
}

const canvas = document.getElementById("glow-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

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

function smooth(key: "level" | "bass" | "mid" | "treble") {
  const t = target[key];
  const c = cur[key];
  // fast attack, slow release
  cur[key] = c + (t - c) * (t > c ? 0.55 : 0.08);
}

function edge(
  x0: number, y0: number, x1: number, y1: number,
  rx: number, ry: number, rw: number, rh: number,
  color: string,
) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(rx, ry, rw, rh);
}

function frame(now: number) {
  const w = window.innerWidth;
  const h = window.innerHeight;

  // no audio events for a while -> idle breathing
  const idle = now - lastEvent > 1500;
  if (idle) {
    const breath = (Math.sin(now / 1200) * 0.5 + 0.5) * 0.15;
    target.level = target.bass = breath;
    target.mid = target.treble = 0.1;
  }

  smooth("level");
  smooth("bass");
  smooth("mid");
  smooth("treble");
  pulse *= 0.9;
  hueBase = (hueBase + 0.15 + cur.treble * 0.8) % 360;

  const thickness = 24 + cur.bass * 95 + pulse * 55;
  const alpha = Math.min(1, 0.12 + cur.level * 0.55 + pulse * 0.3);
  const hueA = (hueBase + cur.mid * 70) % 360;
  const hueB = (hueA + 50 + cur.treble * 80) % 360;
  const light = 52 + pulse * 18;
  const colA = `hsla(${hueA}, 95%, ${light}%, ${alpha})`;
  const colB = `hsla(${hueB}, 95%, ${light}%, ${alpha})`;

  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";

  edge(0, 0, 0, thickness, 0, 0, w, thickness, colA);
  edge(0, h, 0, h - thickness, 0, h - thickness, w, thickness, colB);
  edge(0, 0, thickness, 0, 0, 0, thickness, h, colA);
  edge(w, 0, w - thickness, 0, w - thickness, 0, thickness, h, colB);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
