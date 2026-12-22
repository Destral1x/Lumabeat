import { listen } from "@tauri-apps/api/event";

interface AudioPayload {
  level: number;
}

const canvas = document.getElementById("glow-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

let targetLevel = 0.25;
let currentLevel = 0.25;
let hueShift = 0;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener("resize", resize);
resize();

listen<AudioPayload>("audio-level", (event) => {
  targetLevel = Math.max(0, Math.min(1, event.payload.level));
});

function drawEdgeGlow() {
  const w = window.innerWidth;
  const h = window.innerHeight;

  currentLevel += (targetLevel - currentLevel) * 0.12;
  hueShift = (hueShift + 0.25) % 360;

  ctx.clearRect(0, 0, w, h);

  const thickness = 28 + currentLevel * 65;
  const alpha = 0.18 + currentLevel * 0.45;
  const colorA = `hsla(${hueShift}, 90%, 60%, ${alpha})`;
  const colorB = `hsla(${(hueShift + 70) % 360}, 90%, 55%, ${alpha})`;
  const clear = "rgba(0, 0, 0, 0)";

  // Top edge
  const topGrad = ctx.createLinearGradient(0, 0, 0, thickness);
  topGrad.addColorStop(0, colorA);
  topGrad.addColorStop(1, clear);
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, w, thickness);

  // Bottom edge
  const bottomGrad = ctx.createLinearGradient(0, h, 0, h - thickness);
  bottomGrad.addColorStop(0, colorB);
  bottomGrad.addColorStop(1, clear);
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, h - thickness, w, thickness);

  // Left edge
  const leftGrad = ctx.createLinearGradient(0, 0, thickness, 0);
  leftGrad.addColorStop(0, colorA);
  leftGrad.addColorStop(1, clear);
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, thickness, h);

  // Right edge
  const rightGrad = ctx.createLinearGradient(w, 0, w - thickness, 0);
  rightGrad.addColorStop(0, colorB);
  rightGrad.addColorStop(1, clear);
  ctx.fillStyle = rightGrad;
  ctx.fillRect(w - thickness, 0, thickness, h);

  requestAnimationFrame(drawEdgeGlow);
}

requestAnimationFrame(drawEdgeGlow);
