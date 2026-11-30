# EasyEditor

A desktop motion graphics and video editor with a layer-based timeline, keyframes and effects, in the style of After Effects.

## Features

- Compositions with nested precomps, layers, clips, parenting, blend modes and masks
- Keyframe animation with easing, a graph editor and a speed graph
- Text layers with per-character animations, shape layers, solids, nulls, adjustment layers and cameras
- 3D layers, and OBJ model import with materials, textures, lighting and spin controls
- Effects: blurs, glow, chromatic aberration, glitch, displacement, color correction, keying and more
- Audio waveforms in the timeline and per-layer volume
- Photoshop (PSD) import as editable compositions
- Captions with speech-to-text
- YouTube clip import (requires `yt-dlp` and `ffmpeg`)
- Video export with a render queue, including phone-style metadata presets
- A local automation API over MCP and HTTP (see [`api/README.md`](api/README.md))

## Download

Get the latest build from the [Releases](../../releases) page:

| Platform | File |
| --- | --- |
| Windows | `EasyEditor-Setup-<version>.exe` |
| macOS (Apple Silicon) | `EasyEditor-<version>-mac-arm64.dmg` |
| macOS (Intel) | `EasyEditor-<version>-mac-x64.dmg` |
| Linux | `EasyEditor-<version>-linux-x86_64.AppImage` |

The builds are not code-signed yet:

- **Windows:** if SmartScreen appears, choose *More info*, then *Run anyway*.
- **macOS:** open the app once with right-click, then *Open*. If macOS says the app is damaged, run `xattr -cr /Applications/EasyEditor.app`.
- **Linux:** make the file executable with `chmod +x EasyEditor-*.AppImage`, then run it.

YouTube import needs [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) and [`ffmpeg`](https://ffmpeg.org) installed and on your `PATH`.

## Development

Requires Node.js 20 or newer.

```bash
npm install
npm run build
npm run desktop:dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the editor in the browser with Vite |
| `npm run desktop:dev` | Run the desktop app from the last build, with developer tools |
| `npm run build` | Build the web bundle into `dist/` |
| `npm run lint` | Lint the project |
| `npm test` | Run the API tests |
| `npm run desktop:build` | Build the Windows installer |
| `npm run desktop:build:mac` | Build the macOS app (run on macOS) |
| `npm run desktop:build:linux` | Build the Linux AppImage |

Projects are saved in `Documents/EasyEditor/Projects`.

Releases are built by GitHub Actions for Windows, macOS and Linux when a `v*` tag is pushed.

## License

[MIT](LICENSE)
