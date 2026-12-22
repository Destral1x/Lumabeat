import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { check } from '@tauri-apps/plugin-updater';
import type { Update } from '@tauri-apps/plugin-updater';

export async function updatesSection(): Promise<HTMLElement> {
  const sec = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = 'Updates';
  sec.append(h);

  let version = '';
  try {
    version = await getVersion();
  } catch {
    /* version stays empty */
  }

  const wrap = document.createElement('div');
  wrap.className = 'row';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = version ? `Version ${version}` : 'Version';
  const btn = document.createElement('button');
  btn.textContent = 'Check for updates';
  wrap.append(name, btn);

  const note = document.createElement('p');
  note.className = 'note';
  sec.append(wrap, note);

  let pending: Update | null = null;

  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (!pending) {
        note.textContent = 'Checking...';
        const u = await check();
        if (!u) {
          note.textContent = 'You have the latest version.';
        } else {
          pending = u;
          note.textContent = `Version ${u.version} is available.`;
          btn.textContent = 'Install and restart';
        }
      } else {
        let done = 0;
        let total = 0;
        note.textContent = 'Downloading...';
        await pending.downloadAndInstall((ev) => {
          if (ev.event === 'Started') {
            total = ev.data.contentLength ?? 0;
          } else if (ev.event === 'Progress') {
            done += ev.data.chunkLength;
            note.textContent = total ? `Downloading... ${Math.round((done / total) * 100)}%` : 'Downloading...';
          } else if (ev.event === 'Finished') {
            note.textContent = 'Installing...';
          }
        });
        await relaunch();
      }
    } catch (e) {
      note.textContent = `Update failed: ${String(e)}`;
    }
    btn.disabled = false;
  };

  return sec;
}
