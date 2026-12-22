export type Mode = "unified" | "split";

export interface Preset {
  // hue per edge in order: top, right, bottom, left (or "rainbow")
  hues: number[] | "rainbow";
  saturation: number; // 0..100
  lightness: number; // 0..100
}

export const PRESETS: Record<string, Preset> = {
  rainbow: { hues: "rainbow", saturation: 95, lightness: 55 },
  neon: { hues: [280, 190, 320, 200], saturation: 100, lightness: 58 },
  fire: { hues: [10, 30, 0, 40], saturation: 100, lightness: 52 },
  ocean: { hues: [200, 185, 220, 170], saturation: 90, lightness: 55 },
  toxic: { hues: [120, 90, 150, 100], saturation: 100, lightness: 50 },
  sunset: { hues: [340, 20, 280, 40], saturation: 95, lightness: 58 },
  mono: { hues: [0, 0, 0, 0], saturation: 0, lightness: 90 },
};

export const CONFIG = {
  preset: "neon" as keyof typeof PRESETS | string, // used when no cover art is available
  mode: "split" as Mode,

  useCoverColors: true, // take colors from the album art of the current track
  colorSmoothing: 0.05, // how fast colors blend when the track changes (0..1)

  minThickness: 20, // px at silence
  maxThickness: 150, // px at full bass
  intensity: 1.0, // overall brightness multiplier (0..2)
  beatFlash: 1.0, // strength of the flash on each beat (0..2)
  falloff: 1.8, // glow fade curve (1 = linear, higher = tighter glow)

  attack: 0.55, // how fast the glow rises (0..1)
  release: 0.08, // how slowly it fades (0..1)

  idleBreathing: true, // gentle pulse when no audio is playing
  idleAfterMs: 1500,
  hueDrift: 0.15, // rainbow rotation speed
};
