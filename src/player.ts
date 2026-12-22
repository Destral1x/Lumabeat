import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { onSettings, settings, update } from './config';
import { extractPalette } from './palette';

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

interface PlaybackPayload {
  pos: number;
  duration: number;
  playing: boolean;
}

interface LyricLine {
  t: number;
  text: string;
}

interface LyricsPayload {
  key: string;
  loading: boolean;
  found: boolean;
  instrumental: boolean;
  synced: LyricLine[];
  plain: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const card = $('card');
const bg = $('bg');
const cover = $<HTMLImageElement>('cover');
const titleEl = $('title');
const artistEl = $('artist');
const appEl = $('app');
const lyricsEl = $('lyrics');
const seek = $<HTMLInputElement>('seek');
const t0 = $('t0');
const t1 = $('t1');
const playBtn = $('play');
const lines = Array.from(lyricsEl.querySelectorAll<HTMLElement>('.ln'));

let track: TrackPayload | null = null;
let lyrics: LyricsPayload | null = null;
let pos = 0;
let duration = 0;
let playing = false;
let stamp = performance.now();
let seeking = false;
let lastSig = '';
let shownPlayer: boolean | null = null;
let shownLyrics: boolean | null = null;

const fmt = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const prettyApp = (app: string) => app.replace(/^.*!/, '').replace(/\.exe$/i, '');

function setProgress(pct: number) {
  seek.style.setProperty('--p', `${Math.min(100, Math.max(0, pct))}%`);
}

function setPlaying(v: boolean) {
  playing = v;
  playBtn.classList.toggle('is-playing', v);
}

function setCover(url: string | null) {
  if (!url) {
    cover.removeAttribute('src');
    cover.style.visibility = 'hidden';
    bg.style.backgroundImage = 'none';
    return;
  }
  cover.src = url;
  cover.style.visibility = 'visible';
  bg.style.backgroundImage = `url("${url}")`;
  extractPalette(url)
    .then((p) => {
      const c = p[0];
      const s = Math.max(50, c.s).toFixed(0);
      const l = Math.min(65, Math.max(45, c.l)).toFixed(0);
      card.style.setProperty('--accent', `hsl(${c.h.toFixed(0)} ${s}% ${l}%)`);
    })
    .catch(() => {});
}

function layout() {
  if (shownLyrics !== settings.showLyrics) {
    shownLyrics = settings.showLyrics;
    lyricsEl.style.display = settings.showLyrics ? '' : 'none';
    void getCurrentWindow().setSize(new LogicalSize(440, settings.showLyrics ? 270 : 178));
  }
  if (shownPlayer !== settings.showPlayer) {
    shownPlayer = settings.showPlayer;
    if (settings.showPlayer) void getCurrentWindow().show();
    else void getCurrentWindow().hide();
  }
}

function setLines(arr: string[]) {
  const sig = arr.join('\u0001');
  if (sig === lastSig) return;
  lastSig = sig;
  lines.forEach((el, i) => {
    el.textContent = arr[i] ?? '';
  });
  lyricsEl.classList.remove('rise');
  void lyricsEl.offsetWidth;
  lyricsEl.classList.add('rise');
}

function renderLyrics(p: number) {
  if (!settings.showLyrics) return;
  if (!track || !track.active) {
    setLines(['', '', 'Nothing playing', '', '']);
    return;
  }
  if (!lyrics || lyrics.key !== track.key || lyrics.loading) {
    setLines(['', '', 'Loading lyrics\u2026', '', '']);
    return;
  }
  if (lyrics.instrumental) {
    setLines(['', '', '\u266a Instrumental \u266a', '', '']);
    return;
  }
  if (lyrics.synced.length === 0) {
    setLines(['', '', lyrics.found ? 'Lyrics are not time-synced' : 'No lyrics found', '', '']);
    return;
  }
  let idx = -1;
  for (let i = 0; i < lyrics.synced.length; i++) {
    if (lyrics.synced[i].t <= p) idx = i;
    else break;
  }
  const at = (o: number) => lyrics!.synced[idx + o]?.text ?? '';
  const mid = at(0);
  setLines([at(-2), at(-1), idx >= 0 ? mid || '\u266a' : '', at(1), at(2)]);
}

function tick() {
  const now = performance.now();
  let p = pos + (playing ? (now - stamp) / 1000 : 0);
  if (duration > 0) p = Math.min(p, duration);
  if (!seeking) {
    seek.value = String(duration > 0 ? Math.round((p / duration) * 1000) : 0);
    setProgress(duration > 0 ? (p / duration) * 100 : 0);
    t0.textContent = fmt(p);
  }
  t1.textContent = fmt(duration);
  renderLyrics(p + settings.lyricsOffsetMs / 1000);
  requestAnimationFrame(tick);
}

listen<TrackPayload>('track-changed', (e) => {
  const p = e.payload;
  const prevCover = track?.cover ?? null;
  track = p;
  titleEl.textContent = p.active ? p.title || 'Unknown title' : 'Nothing playing';
  artistEl.textContent = p.active ? p.artist : 'Start a song in Spotify, YouTube Music or Apple Music';
  appEl.textContent = prettyApp(p.app);
  setPlaying(p.playing);
  if (p.cover !== prevCover) setCover(p.cover);
});

listen<PlaybackPayload>('playback-position', (e) => {
  pos = e.payload.pos;
  duration = e.payload.duration;
  stamp = performance.now();
  setPlaying(e.payload.playing);
});

listen<LyricsPayload>('lyrics', (e) => {
  lyrics = e.payload;
  lastSig = '';
});

const control = (action: string) => void invoke('media_control', { action });
$('prev').addEventListener('click', () => control('prev'));
$('next').addEventListener('click', () => control('next'));
playBtn.addEventListener('click', () => control('toggle'));
$('close').addEventListener('click', () => update({ showPlayer: false }));

seek.addEventListener('pointerdown', () => {
  seeking = true;
});
seek.addEventListener('input', () => {
  const v = Number(seek.value);
  t0.textContent = fmt((v / 1000) * duration);
  setProgress(v / 10);
});
seek.addEventListener('change', () => {
  const s = (Number(seek.value) / 1000) * duration;
  control(`seek:${s.toFixed(2)}`);
  pos = s;
  stamp = performance.now();
  seeking = false;
});

card.addEventListener('mousedown', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('button,input')) return;
  void getCurrentWindow().startDragging();
});

onSettings(() => layout());
layout();
requestAnimationFrame(tick);
