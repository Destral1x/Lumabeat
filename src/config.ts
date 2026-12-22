import { emit, listen } from '@tauri-apps/api/event';

export type Theme = 'border' | 'flow' | 'bars';
export type Mode = 'unified' | 'split';

export interface Preset {
  // hue per edge in order: top, right, bottom, left (or 'rainbow')
  hues: number[] | 'rainbow';
  saturation: number; // 0..100
  lightness: number; // 0..100
}

export const PRESETS: Record<string, Preset> = {
  rainbow: { hues: 'rainbow', saturation: 95, lightness: 55 },
  neon: { hues: [280, 190, 320, 200], saturation: 100, lightness: 58 },
  fire: { hues: [10, 30, 0, 40], saturation: 100, lightness: 52 },
  ocean: { hues: [200, 185, 220, 170], saturation: 90, lightness: 55 },
  toxic: { hues: [120, 90, 150, 100], saturation: 100, lightness: 50 },
  sunset: { hues: [340, 20, 280, 40], saturation: 95, lightness: 58 },
  mono: { hues: [0, 0, 0, 0], saturation: 0, lightness: 90 },
};

export interface Settings {
  theme: Theme;
  mode: Mode;
  preset: string; // used when there is no cover art
  useCoverColors: boolean;
  thickness: number; // max glow thickness in px
  intensity: number; // overall brightness
  sensitivity: number; // audio gain
  falloff: number; // glow fade curve
  beatFlash: number; // flash strength on beats
  hueDrift: number; // rainbow rotation speed
  monitorsOff: number[]; // overlay indexes that are switched off
  showPlayer: boolean;
  showLyrics: boolean;
  lyricsOffsetMs: number;
  autoDock: boolean; // player slides to the screen edge when idle
  dockDelaySec: number; // idle time before it slides away
  hotkey: string; // global shortcut that shows or hides the player, empty = off
  settingsHotkey: string; // global shortcut that opens the settings, empty = off
  onboarded: boolean; // the welcome guide has been seen
  lowPowerFps: boolean; // 30 FPS cap on battery
}

export const DEFAULTS: Settings = {
  theme: 'border',
  mode: 'split',
  preset: 'neon',
  useCoverColors: true,
  thickness: 150,
  intensity: 1,
  sensitivity: 1,
  falloff: 1.8,
  beatFlash: 1,
  hueDrift: 0.15,
  monitorsOff: [],
  showPlayer: true,
  showLyrics: true,
  lyricsOffsetMs: 0,
  autoDock: true,
  dockDelaySec: 12,
  hotkey: 'Ctrl+Alt+L',
  settingsHotkey: 'Ctrl+Alt+S',
  onboarded: false,
  lowPowerFps: true,
};

const STORAGE_KEY = 'lumabeat.settings.v2';

function load(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

// Shared live object: every window keeps its own copy in sync through events
export const settings: Settings = { ...DEFAULTS, ...load() };

export function update(patch: Partial<Settings>) {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable */
  }
  void emit('lumabeat-settings', settings);
}

export function onSettings(cb: (s: Settings) => void) {
  void listen<Settings>('lumabeat-settings', (e) => {
    Object.assign(settings, e.payload);
    cb(settings);
  });
}
