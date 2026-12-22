# lumabeat

**Light that keeps time.** Ambient screen-edge light, a glass desktop player and synced lyrics for Windows, built with Tauri v2 (Rust + TypeScript).

## Features

- **Edge light on every monitor.** A transparent, click-through overlay per display. Three themes: reactive border, flow border and spectrum side bars. Each edge reacts to a different part of the spectrum.
- **Colors from the album art.** A palette is extracted from the cover of the current track and blended smoothly between songs. Presets are used when there is no cover.
- **Real system audio.** WASAPI loopback (via `cpal`), FFT (`rustfft`), bass / mid / treble bands, 32 spectrum bands, auto gain and beat detection. Nothing is recorded and the microphone is never used.
- **Works with any player** that publishes to Windows media controls (Spotify, YouTube Music in a browser, Apple Music, VLC and more).
- **Glass player.** Cover, progress with seek, previous / play / next sent to the current media session.
- **Synced lyrics.** Fetched from [LRCLIB](https://lrclib.net) by artist, title, album and duration, cached in memory, with an adjustable offset.
- **Rests in silence.** When the music stops the light fades out and the overlay stops drawing. On battery it is limited to 30 FPS.
- **Settings window and tray.** Everything applies instantly and is saved.

## Requirements (Windows 10 / 11)

1. [Node.js LTS](https://nodejs.org/)
2. [Rust (rustup)](https://rustup.rs/)
3. Visual Studio C++ Build Tools (Desktop development with C++)

## Run

```powershell
git clone https://github.com/Destral1x/lumabeat.git
cd lumabeat
npm.cmd install
npm.cmd run tauri icon app-icon.png   # once, from any 512x512 PNG
npm.cmd run tauri dev
```

The tray icon opens the settings (left click) and the menu (right click): toggle edge light, toggle player, quit.

## Project layout

| Path | Purpose |
| --- | --- |
| `src-tauri/src/audio.rs` | Loopback capture, FFT, bands, beat detection |
| `src-tauri/src/media.rs` | Windows media session: track, cover, timeline, controls |
| `src-tauri/src/lyrics.rs` | LRCLIB client and LRC parser |
| `src-tauri/src/overlay.rs` | One overlay window per monitor |
| `src-tauri/src/tray.rs` | Tray icon and menu |
| `src/main.ts`, `src/themes.ts` | Overlay renderer and themes |
| `src/player.ts` | Glass player and lyrics view |
| `src/settings-page.ts`, `src/config.ts` | Settings window and persisted settings |
| `src/palette.ts` | Dominant colors from cover art |

## Roadmap

- [x] Edge light, themes, multi-monitor
- [x] System audio reactivity
- [x] Track info, cover colors, controls
- [x] Synced lyrics, glass player
- [x] Tray and settings
- [ ] Step aside for fullscreen apps
- [ ] Disk cache for lyrics and covers
- [ ] Installer build

## Inspiration

The idea of light that follows the music comes from commercial and open-source ambient players such as iBaila, Lmen for Windows and Paraline. lumabeat is an independent implementation with its own code and design.
