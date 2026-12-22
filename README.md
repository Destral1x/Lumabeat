# lumabeat

Ambient screen-edge lighting, desktop mini-player, and synced lyrics that react to your music. Built with **Tauri v2 (Rust + TypeScript)** for Windows.

## Roadmap

- [x] **Stage 1 - Transparent Click-Through Overlay:** Borderless Tauri v2 window with click-through (`set_ignore_cursor_events`) and Canvas edge glow.
- [x] **Stage 2 - System Audio Reactivity:** WASAPI loopback via `cpal`, FFT via `rustfft`, bass/mid/treble bands with auto-gain and beat detection.
- [ ] **Stage 3 - Windows SMTC Integration:** Read currently playing track, play/pause state, and album artwork, and extract dominant colors.
- [ ] **Stage 4 - Tray, Mini-Player & Lyrics:** System tray controls, glass desktop player, and synced lyrics via LRCLIB.

## Prerequisites (Windows)

1. [Node.js (LTS)](https://nodejs.org/)
2. [Rust (rustup)](https://rustup.rs/)
3. [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)

## Getting Started

```powershell
git clone https://github.com/Destral1x/lumabeat.git
cd lumabeat
npm install
npm run tauri icon app-icon.png   # generate icons from any 512x512 PNG
npm run tauri dev
```
