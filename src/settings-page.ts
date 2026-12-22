import { invoke } from '@tauri-apps/api/core';
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';
import { DEFAULTS, PRESETS, settings, update } from './config';
import type { Settings } from './config';
import { showTour } from './tour';
import { updatesSection } from './updates';

type Opt = [string, string];

interface Field {
  key: keyof Settings;
  label: string;
  kind: 'select' | 'range' | 'check';
  options?: Opt[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

interface Section {
  title: string;
  fields: Field[];
}

const presetOptions: Opt[] = Object.keys(PRESETS).map((k) => [k, k[0].toUpperCase() + k.slice(1)]);

const sections: Section[] = [
  {
    title: 'Edge light',
    fields: [
      {
        key: 'theme',
        label: 'Theme',
        kind: 'select',
        options: [
          ['border', 'Reactive border'],
          ['flow', 'Flow border'],
          ['bars', 'Side bars (spectrum)'],
        ],
      },
      {
        key: 'mode',
        label: 'Reaction',
        kind: 'select',
        options: [
          ['split', 'Split: bass bottom, mids sides, treble top'],
          ['unified', 'Unified: whole spectrum on every edge'],
        ],
      },
      { key: 'useCoverColors', label: 'Colors from album art', kind: 'check' },
      { key: 'preset', label: 'Color preset (no cover art)', kind: 'select', options: presetOptions },
      { key: 'thickness', label: 'Max thickness', kind: 'range', min: 60, max: 320, step: 5, unit: ' px' },
      { key: 'intensity', label: 'Brightness', kind: 'range', min: 0.2, max: 2, step: 0.05 },
      { key: 'sensitivity', label: 'Sensitivity', kind: 'range', min: 0.5, max: 2.5, step: 0.05 },
      { key: 'falloff', label: 'Glow falloff', kind: 'range', min: 1, max: 3, step: 0.1 },
      { key: 'beatFlash', label: 'Beat flash', kind: 'range', min: 0, max: 2, step: 0.05 },
      { key: 'hueDrift', label: 'Rainbow drift speed', kind: 'range', min: 0, max: 1, step: 0.05 },
    ],
  },
  {
    title: 'Player and lyrics',
    fields: [
      { key: 'showPlayer', label: 'Show glass player', kind: 'check' },
      { key: 'showLyrics', label: 'Show synced lyrics', kind: 'check' },
      { key: 'lyricsOffsetMs', label: 'Lyrics offset', kind: 'range', min: -2000, max: 2000, step: 50, unit: ' ms' },
      { key: 'autoDock', label: 'Slide to the screen edge when idle', kind: 'check' },
      { key: 'dockDelaySec', label: 'Idle time before sliding away', kind: 'range', min: 5, max: 60, step: 1, unit: ' s' },
    ],
  },
  {
    title: 'Power',
    fields: [{ key: 'lowPowerFps', label: 'Limit to 30 FPS on battery', kind: 'check' }],
  },
];

function set(key: keyof Settings, value: unknown) {
  update({ [key]: value } as unknown as Partial<Settings>);
}

function fmt(n: number, f: Field) {
  const digits = Number.isInteger(f.step ?? 1) ? 0 : 2;
  return n.toFixed(digits) + (f.unit ?? '');
}

function row(f: Field): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = 'row';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = f.label;
  wrap.append(name);

  const val = (settings as unknown as Record<string, unknown>)[f.key];

  if (f.kind === 'select') {
    const sel = document.createElement('select');
    for (const [v, l] of f.options ?? []) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = l;
      sel.append(o);
    }
    sel.value = String(val);
    sel.onchange = () => set(f.key, sel.value);
    wrap.append(sel);
  } else if (f.kind === 'check') {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(val);
    cb.onchange = () => set(f.key, cb.checked);
    wrap.append(cb);
  } else {
    const box = document.createElement('div');
    box.className = 'rng';
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(f.min);
    r.max = String(f.max);
    r.step = String(f.step);
    r.value = String(val);
    const out = document.createElement('output');
    out.textContent = fmt(Number(val), f);
    r.oninput = () => {
      const n = parseFloat(r.value);
      out.textContent = fmt(n, f);
      set(f.key, n);
    };
    box.append(r, out);
    wrap.append(box);
  }
  return wrap;
}

function renderSection(s: Section): HTMLElement {
  const sec = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = s.title;
  sec.append(h);
  for (const f of s.fields) sec.append(row(f));
  return sec;
}

async function monitorsSection(): Promise<HTMLElement> {
  const sec = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = 'Monitors';
  sec.append(h);

  let count = 1;
  try {
    count = await invoke<number>('monitor_count');
  } catch {
    /* keep a single monitor */
  }
  for (let i = 0; i < count; i++) {
    const wrap = document.createElement('label');
    wrap.className = 'row';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = `Light on monitor ${i + 1}`;
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !settings.monitorsOff.includes(i);
    cb.onchange = () => {
      const off = settings.monitorsOff.filter((n) => n !== i);
      if (!cb.checked) off.push(i);
      update({ monitorsOff: off });
    };
    wrap.append(name, cb);
    sec.append(wrap);
  }
  return sec;
}

// Turns a key press into a shortcut string such as Ctrl+Alt+L, or null if it is not usable
function comboFrom(e: KeyboardEvent): string | null {
  const code = e.code;
  let key = '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
  else if (code === 'Space') key = 'Space';
  else if (/^Arrow(Up|Down|Left|Right)$/.test(code)) key = code.slice(5);
  else return null;

  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  if (mods.length === 0 && !/^F\d+$/.test(key)) return null;
  return [...mods, key].join('+');
}

function hotkeyRow(
  sec: HTMLElement,
  label: string,
  action: 'player' | 'settings',
  key: 'hotkey' | 'settingsHotkey',
) {
  const r = document.createElement('div');
  r.className = 'row';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = label;
  const box = document.createElement('input');
  box.type = 'text';
  box.readOnly = true;
  box.value = settings[key] || 'Off';
  const note = document.createElement('p');
  note.className = 'note';

  box.onkeydown = async (e) => {
    e.preventDefault();
    if (e.key === 'Escape') {
      box.blur();
      return;
    }
    const combo = e.key === 'Backspace' || e.key === 'Delete' ? '' : comboFrom(e);
    if (combo === null) return;
    try {
      await invoke('set_hotkey', { action, combo });
      set(key, combo);
      box.value = combo || 'Off';
      note.textContent = combo ? '' : 'Hotkey is off.';
    } catch (err) {
      note.textContent = String(err);
    }
  };

  r.append(name, box);
  sec.append(r, note);
}

async function appSection(): Promise<HTMLElement> {
  const sec = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = 'App';
  sec.append(h);

  const wrap = document.createElement('label');
  wrap.className = 'row';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = 'Launch at Windows login';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  try {
    cb.checked = await isEnabled();
  } catch {
    cb.disabled = true;
  }
  cb.onchange = async () => {
    try {
      if (cb.checked) await enable();
      else await disable();
    } catch {
      cb.checked = !cb.checked;
    }
  };
  wrap.append(name, cb);
  sec.append(wrap);

  hotkeyRow(sec, 'Show / hide player hotkey (click, press keys)', 'player', 'hotkey');
  hotkeyRow(sec, 'Open settings hotkey (click, press keys)', 'settings', 'settingsHotkey');
  return sec;
}

function actions(): HTMLElement {
  const sec = document.createElement('section');
  sec.className = 'actions';
  const note = document.createElement('p');
  note.className = 'note';

  const mk = (label: string, fn: () => void, danger = false) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (danger) b.className = 'danger';
    b.onclick = fn;
    sec.append(b);
  };
  mk('Show guide', () => showTour());
  mk('Toggle edge light', () => void invoke('app_command', { cmd: 'toggle-light' }));
  mk('Toggle player', () => void invoke('app_command', { cmd: 'toggle-player' }));
  mk('Reset to defaults', () => {
    update({ ...DEFAULTS, onboarded: true });
    void invoke('set_hotkey', { action: 'player', combo: DEFAULTS.hotkey }).catch(() => {});
    void invoke('set_hotkey', { action: 'settings', combo: DEFAULTS.settingsHotkey }).catch(() => {});
    location.reload();
  });
  mk('Uninstall lumabeat', () => {
    invoke('uninstall').catch((e) => {
      note.textContent = String(e);
    });
  }, true);
  mk('Quit lumabeat', () => void invoke('app_command', { cmd: 'quit' }), true);
  sec.append(note);
  return sec;
}

async function main() {
  const app = document.getElementById('app')!;
  const head = document.createElement('header');
  head.innerHTML = '<h1>lumabeat</h1><p>Light that keeps time. Changes apply instantly and are saved.</p>';
  app.append(head);
  for (const s of sections) app.append(renderSection(s));
  app.append(await monitorsSection());
  app.append(await appSection());
  app.append(await updatesSection());
  app.append(actions());
  if (!settings.onboarded) showTour();
}

void main();
