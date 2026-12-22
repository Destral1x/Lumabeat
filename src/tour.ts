import { settings, update } from './config';

interface Step {
  icon: string;
  title: string;
  body: string[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const kbd = (s: string) => `<kbd>${s ? esc(s) : 'not set'}</kbd>`;

function steps(): Step[] {
  return [
    {
      icon: '✨',
      title: 'Welcome to lumabeat',
      body: [
        'The edges of your screen glow and move with the music you play, and a glass player shows the current track with synced lyrics.',
        'This quick guide takes about a minute. You can open it again any time from the bottom of Settings.',
      ],
    },
    {
      icon: '🎵',
      title: 'Play something',
      body: [
        'lumabeat listens to whatever your PC is playing and reads the track from Windows media controls.',
        'It works with Spotify, YouTube Music or any site in your browser, Apple Music, VLC and more.',
        'The glass player sits in the bottom-right corner of your main screen.',
      ],
    },
    {
      icon: '🪟',
      title: 'The glass player',
      body: [
        'Drag it by any empty spot. Use the buttons for previous, play or pause and next, and drag the progress bar to seek.',
        'Lyrics scroll in time and light up word by word. Click any line to jump to it.',
        `The × hides the player until the next launch and the gear opens Settings.`,
        'Leave it alone for a few seconds and it slides to the nearest screen edge and glows in the colors of the cover. Move the cursor to that edge to bring it back.',
      ],
    },
    {
      icon: '⌨️',
      title: 'Hotkeys',
      body: [
        `${kbd(settings.hotkey)} shows or hides the player, and brings it back when it sits at the edge.`,
        `${kbd(settings.settingsHotkey)} opens these settings from anywhere.`,
        'You can change both in Settings, section App: click the field and press the keys you want.',
      ],
    },
    {
      icon: '📌',
      title: 'Find lumabeat in the tray',
      body: [
        'lumabeat lives in the system tray next to the clock. Left click opens Settings, right click shows the menu.',
        'Cannot see the icon? Click the ^ arrow next to the clock. To keep it always visible, open Windows Settings, then Personalization, Taskbar, Other system tray icons, and switch lumabeat on.',
        'No tray at all? The settings hotkey and the gear on the player work without it.',
      ],
    },
    {
      icon: '🎛️',
      title: 'Make it yours',
      body: [
        'Pick an edge-light theme, brightness and thickness, or let the colors follow the album art.',
        'Switch the light on or off per monitor, start lumabeat with Windows and check for updates.',
        'Everything is saved automatically. To remove the app use the Uninstall button in Settings or Windows Settings, Apps.',
      ],
    },
  ];
}

const CSS = `
.tour{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(10,10,16,.62);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);animation:tfade .25s}
.tour-card{width:min(480px,calc(100vw - 40px));padding:28px 28px 22px;border-radius:26px;background:linear-gradient(160deg,rgba(60,50,95,.94),rgba(24,22,36,.97));border:1px solid rgba(255,255,255,.14);box-shadow:0 30px 80px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.2);color:#fff;font-family:inherit}
.tour-icon{font-size:40px;line-height:1;margin-bottom:12px}
.tour-card h2{font-size:22px;margin:0 0 12px;font-weight:700;color:#fff}
.tour-body p{font-size:14px;line-height:1.5;opacity:.88;margin:0 0 10px;color:#fff}
.tour kbd{padding:2px 8px;border-radius:7px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22);font:inherit;font-size:13px;font-weight:600}
.tour-dots{display:flex;gap:6px;margin:16px 0 18px}
.tour-dots i{width:7px;height:7px;border-radius:50%;background:rgba(255,255,255,.25);transition:all .25s}
.tour-dots i.on{width:22px;border-radius:4px;background:#fff}
.tour-nav{display:flex;align-items:center;gap:10px}
.tour-nav .sp{flex:1}
.tour-btn{padding:9px 20px;border-radius:12px;border:none;background:#fff;color:#16141f;font-weight:700;font-size:14px;cursor:pointer}
.tour-btn.ghost{background:rgba(255,255,255,.12);color:#fff}
.tour-link{background:none;border:none;color:rgba(255,255,255,.6);font-size:13px;cursor:pointer;padding:0}
@keyframes tfade{from{opacity:0}to{opacity:1}}
`;

function ensureStyle() {
  if (document.getElementById('tour-style')) return;
  const s = document.createElement('style');
  s.id = 'tour-style';
  s.textContent = CSS;
  document.head.append(s);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

export function showTour() {
  if (document.getElementById('tour')) return;
  ensureStyle();
  const list = steps();
  let i = 0;

  const root = el('div', 'tour');
  root.id = 'tour';
  const card = el('div', 'tour-card');
  const icon = el('div', 'tour-icon');
  const title = el('h2');
  const body = el('div', 'tour-body');
  const dots = el('div', 'tour-dots');
  const nav = el('div', 'tour-nav');
  const skip = el('button', 'tour-link');
  skip.textContent = 'Skip';
  const sp = el('div', 'sp');
  const back = el('button', 'tour-btn ghost');
  back.textContent = 'Back';
  const next = el('button', 'tour-btn');
  nav.append(skip, sp, back, next);
  card.append(icon, title, body, dots, nav);
  root.append(card);

  const close = () => {
    root.remove();
    update({ onboarded: true });
  };

  const render = () => {
    const s = list[i];
    icon.textContent = s.icon;
    title.textContent = s.title;
    body.innerHTML = s.body.map((p) => `<p>${p}</p>`).join('');
    dots.innerHTML = list.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    back.style.display = i === 0 ? 'none' : '';
    next.textContent = i === list.length - 1 ? 'Get started' : 'Next';
  };

  skip.onclick = close;
  back.onclick = () => {
    i = Math.max(0, i - 1);
    render();
  };
  next.onclick = () => {
    if (i === list.length - 1) close();
    else {
      i += 1;
      render();
    }
  };

  render();
  document.body.append(root);
}
