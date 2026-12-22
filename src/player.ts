import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { onSettings, settings } from './config';
import { liquid } from './glass';
import { extractPalette } from './palette';
import { wordTimes } from './wordtiming';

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

interface DockPayload {
  docked: boolean;
  edge: string;
}

interface BuiltLine {
  el: HTMLElement;
  words: HTMLElement[];
  starts: number[];
  ends: number[];
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const card = $('card');
const cover = $<HTMLImageElement>('cover');
const titleEl = $('title');
const artistEl = $('artist');
const appEl = $('app');
const lyricsEl = $('lyrics');
const inner = $('lyricsInner');
const msgEl = $('lyricsMsg');
const seek = $<HTMLInputElement>('seek');
const t0 = $('t0');
const t1 = $('t1');
const playBtn = $('play');

let track: TrackPayload | null = null;
let lyrics: LyricsPayload | null = null;
let pos = 0;
let duration = 0;
let playing = false;
let stamp = performance.now();
let seeking = false;

let built: BuiltLine[] = [];
let builtKey = '';
let activeIdx = -2;
let msgText = '';
let shownPlayer: boolean | null = null;
let shownLyrics: boolean | null = null;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const fmt = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const prettyApp = (app: string) => app.replace(/^.*!/, '').replace(/\.exe$/i, '');

const control = (action: string) => void invoke('media_control', { action });

function setProgress(pct: number) {
  seek.style.setProperty('--p', `${clamp(pct, 0, 100)}%`);
}

function setPlaying(v: boolean) {
  playing = v;
  playBtn.classList.toggle('is-playing', v);
  card.classList.toggle('playing', v);
}

function setCover(url: string | null) {
  if (!url) {
    cover.removeAttribute('src');
    cover.style.visibility = 'hidden';
    card.style.setProperty('--cover', 'none');
    return;
  }
  cover.src = url;
  cover.style.visibility = 'visible';
  card.style.setProperty('--cover', `url("${url}")`);
  extractPalette(url)
    .then((p) => {
      const c = p[0];
      const s = Math.max(55, c.s);
      const l = clamp(c.l, 50, 68);
      card.style.setProperty('--accent', `hsl(${c.h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`);
      card.style.setProperty(
        '--glow',
        `hsl(${c.h.toFixed(0)} ${s.toFixed(0)}% ${Math.min(80, l + 12).toFixed(0)}% / 0.6)`,
      );
    })
    .catch(() => {});
}

function syncDock() {
  void invoke('dock_config', { enabled: settings.autoDock, delaySec: settings.dockDelaySec });
}

function layout() {
  if (shownLyrics !== settings.showLyrics) {
    shownLyrics = settings.showLyrics;
    lyricsEl.style.display = settings.showLyrics ? '' : 'none';
    activeIdx = -2;
    void getCurrentWindow().setSize(new LogicalSize(460, settings.showLyrics ? 420 : 236));
  }
  if (shownPlayer !== settings.showPlayer) {
    shownPlayer = settings.showPlayer;
    if (settings.showPlayer) void getCurrentWindow().show();
    else void getCurrentWindow().hide();
  }
}

function showMsg(text: string) {
  if (msgText === text) return;
  msgText = text;
  msgEl.textContent = text;
  msgEl.style.display = 'grid';
  inner.style.display = 'none';
}

function showLines() {
  if (msgText !== '') {
    msgText = '';
    msgEl.style.display = 'none';
    inner.style.display = '';
    activeIdx = -2;
  }
}

function buildLines(l: LyricsPayload) {
  inner.textContent = '';
  built = l.synced.map((ln, i) => {
    const el = document.createElement('div');
    el.className = 'ln';
    const text = ln.text.trim() || '\u266a';
    const parts = text.split(/\s+/);
    const words = parts.map((part, k) => {
      const w = document.createElement('span');
      w.className = 'w';
      w.textContent = part;
      el.append(w);
      if (k < parts.length - 1) el.append(document.createTextNode(' '));
      return w;
    });

    const next = l.synced[i + 1];
    const gap = next ? next.t - ln.t : 5;
    const { starts, ends } = wordTimes(parts, ln.t, gap);

    el.addEventListener('click', () => control(`seek:${ln.t.toFixed(2)}`));
    inner.append(el);
    return { el, words, starts, ends };
  });
}

function centerOn(i: number) {
  const b = built[i];
  if (!b) return;
  const ty = lyricsEl.clientHeight * 0.36 - (b.el.offsetTop + b.el.offsetHeight / 2);
  inner.style.transform = `translateY(${ty.toFixed(1)}px)`;
}

function highlight(l: LyricsPayload, p: number) {
  let idx = -1;
  for (let i = 0; i < l.synced.length; i++) {
    if (l.synced[i].t <= p) idx = i;
    else break;
  }

  if (idx !== activeIdx) {
    activeIdx = idx;
    const focus = Math.max(idx, 0);
    built.forEach((b, i) => {
      b.el.style.setProperty('--d', String(Math.min(4, Math.abs(i - focus))));
      b.el.classList.toggle('active', i === idx);
    });
    centerOn(focus);
  }

  if (idx >= 0) {
    const b = built[idx];
    b.words.forEach((w, k) => {
      const pr = clamp((p - b.starts[k]) / (b.ends[k] - b.starts[k]), 0, 1);
      const pct = `${(-12 + pr * 124).toFixed(1)}%`;
      if (w.dataset.p !== pct) {
        w.style.setProperty('--p', pct);
        w.dataset.p = pct;
      }
    });
  }
}

function renderLyrics(p: number) {
  if (!settings.showLyrics) return;
  if (!track || !track.active) return showMsg('Nothing playing');
  if (!lyrics || lyrics.key !== track.key || lyrics.loading) return showMsg('Loading lyrics\u2026');
  if (lyrics.instrumental) return showMsg('\u266a Instrumental \u266a');
  if (lyrics.synced.length === 0) {
    return showMsg(lyrics.found ? 'Lyrics are not time-synced' : 'No lyrics found');
  }

  const key = `${lyrics.key}:${lyrics.synced.length}`;
  if (key !== builtKey) {
    builtKey = key;
    buildLines(lyrics);
    activeIdx = -2;
  }
  showLines();
  highlight(lyrics, p);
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
});

listen<DockPayload>('dock-state', (e) => {
  card.classList.remove('edge-left', 'edge-right', 'edge-top');
  card.classList.toggle('docked', e.payload.docked);
  if (e.payload.docked) card.classList.add(`edge-${e.payload.edge}`);
});

$('prev').addEventListener('click', () => control('prev'));
$('next').addEventListener('click', () => control('next'));
playBtn.addEventListener('click', () => control('toggle'));

$('gear').addEventListener('click', () => void invoke('app_command', { cmd: 'open-settings' }));

// Hides the player until the next launch. "Show glass player" in settings stays as it was.
$('close').addEventListener('click', () => {
  getCurrentWindow()
    .hide()
    .catch((err) => console.error('hide failed', err));
});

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
  if (t.closest('button,input,#lyrics')) return;
  void getCurrentWindow().startDragging();
});

liquid($('dock'), { bezel: 26, strength: 30, blur: 2 });
document.querySelectorAll<HTMLElement>('.cbtn').forEach((b) => {
  const main = b.classList.contains('main');
  liquid(b, { bezel: main ? 24 : 18, strength: main ? 26 : 20, blur: 1 });
});
liquid($('close'), { bezel: 10, strength: 10, blur: 1 });
liquid($('gear'), { bezel: 10, strength: 10, blur: 1 });

onSettings(() => {
  layout();
  syncDock();
});
layout();
syncDock();
void invoke('set_hotkey', { action: 'player', combo: settings.hotkey }).catch((err) => console.error('hotkey', err));
void invoke('set_hotkey', { action: 'settings', combo: settings.settingsHotkey }).catch((err) =>
  console.error('hotkey', err),
);
if (!settings.onboarded) void invoke('app_command', { cmd: 'open-settings' });
requestAnimationFrame(tick);
