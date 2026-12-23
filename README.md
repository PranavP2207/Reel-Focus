<img src="icons/icon128.png" width="72" height="72" alt="Reel Focus icon">

# Reel Focus

**Better playback controls and distraction-free viewing for Instagram Reels.**

[![Latest release](https://img.shields.io/github/v/release/PranavP2207/Reel-Focus)](https://github.com/PranavP2207/Reel-Focus/releases/latest)
[![CI](https://github.com/PranavP2207/Reel-Focus/actions/workflows/ci.yml/badge.svg)](https://github.com/PranavP2207/Reel-Focus/actions/workflows/ci.yml)
[![Release workflow](https://github.com/PranavP2207/Reel-Focus/actions/workflows/release.yml/badge.svg)](https://github.com/PranavP2207/Reel-Focus/actions/workflows/release.yml)
![Manifest V3](https://img.shields.io/badge/manifest-v3-8b5cf6)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Reel Focus adds seeking with hover timestamps, volume, playback speed, looping, auto-advance, Picture-in-Picture, frame stepping, video rotation, wrapper fullscreen, and a distraction-free focus mode to Instagram's Reels feed, direct/profile reel pages, and video dialogs opened from Saved. Everything runs locally in the browser with vanilla JavaScript and CSS.

**[Download latest release](https://github.com/PranavP2207/Reel-Focus/releases/latest)** · [Release notes](RELEASE.md) · [Report a bug](https://github.com/PranavP2207/Reel-Focus/issues/new) · [Request a feature](https://github.com/PranavP2207/Reel-Focus/issues/new)

No build step, runtime dependencies, background service worker, tracking, or video downloading. Targets desktop Chrome, Edge, Brave, Opera, Vivaldi, and Firefox (Manifest V3).

## Contents

- [Preview](#preview)
- [Features](#features)
- [Getting started](#getting-started)
- [Usage](#usage)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Compatibility and limitations](#compatibility-and-limitations)
- [Privacy and permissions](#privacy-and-permissions)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Contributing](#contributing)
- [Support and maintainer](#support-and-maintainer)
- [License](#license)

## Preview

![Reel Focus playback controls on a portrait test video](docs/preview.png)

*Preview from the offline browser test fixture using a generated video.*

## Features

| Feature | What it does |
| --- | --- |
| Playback controls | Play/pause, smooth seek bar with hover timestamp preview, elapsed time/duration, volume slider, and mute (restores prior volume when unmuting from 0). |
| Playback speed | Choose `0.25×`, `0.5×`, `0.75×`, `1×`, `1.25×`, `1.5×`, `1.75×`, `2×`, or `2.5×`, protected against programmatic player resets. |
| Loop & auto-advance | Repeat reels or turn looping off and optionally auto-advance to the next reel when playback ends. |
| Frame stepping | Step backward/forward one frame (`,` / `.`) when inspecting details. |
| Picture-in-Picture | Pop the active reel into a floating PiP window (`P` or toolbar button). |
| Rotation | Rotate only the video left/right in 90° steps (`[` / `]`) or reset (`0`). Rotated reels in Focus mode fill the viewport cleanly without shrinking; rotation resets per reel. |
| Wrapper fullscreen | Keep the video and custom controls together in fullscreen; use Up/Down to navigate reels. |
| Focus mode | Hide comments and surrounding UI, center the reel, click the video to play/pause, and restore the layout with one toggle. Releases automatically if you navigate to a photo post in Saved. |
| Hide controls & OSD | Hide the panel instantly with the double-down button or `H`; restore it with `H` or the small bottom handle. Subtle on-screen feedback confirms shortcut actions even while hidden. |
| Toolbar popup | Click the extension icon to toggle Reel Focus on/off live, configure defaults (speed, seek step, auto-hide delay, auto-advance, OSD, dialogs, debug), and view shortcuts. |
| Active reel detection | Follow the visible reel on `/reels/`, `/reel/<id>/`, `/<username>/reel/<id>/`, and Saved video dialogs (excluding upload dialogs), with low idle overhead on non-reel pages. |
| Local preferences | Remember all settings locally in your browser profile with instant cross-tab sync. |

The overlay adapts to portrait reels with a two-row layout that keeps every control available.

## Getting started

No Node.js, npm, or build tools are needed to use the extension.

1. [Download the installable ZIP](https://github.com/PranavP2207/Reel-Focus/releases/latest) from the latest release's **Assets** and extract it. Alternatively, clone the repository:

   ```sh
   git clone https://github.com/PranavP2207/Reel-Focus.git
   cd Reel-Focus
   ```

2. Open your browser's extensions manager:

   | Browser | Address |
   | --- | --- |
   | Chrome | `chrome://extensions` |
   | Edge | `edge://extensions` |
   | Brave | `brave://extensions` |
   | Opera | `opera://extensions` |
   | Vivaldi | `vivaldi://extensions` |
   | Firefox | `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** (`manifest.json`) |

3. On Chromium browsers, enable **Developer mode**, choose **Load unpacked**, and select the extracted or cloned folder containing `manifest.json`.
4. Refresh any Instagram tabs that were already open. Open the [Reels feed](https://www.instagram.com/reels/), a `/reel/<id>/` or `/<username>/reel/<id>/` page, or a reel from Saved.

**Updating:** Download or pull the latest source, click **Reload** on the extension's card in the extensions manager, then refresh Instagram.

## Usage

Move the pointer over the reel to reveal the controls. They fade after the configured idle delay (2.5 seconds by default) and remain visible while hovered, scrubbing, or navigated via keyboard Tab focus. Clicking a button or slider with the mouse no longer traps focus or blocks shortcuts. Hover over the seek bar to preview timestamps.

Click the **Reel Focus toolbar icon** to adjust defaults (speed, seek step, auto-hide timeout, loop, auto-advance, focus mode, dialog support, OSD notifications, and debug logging) or toggle the extension on/off live without reloading Instagram.

Click **Hide controls (H)** next to the rotate buttons or press **H** for sticky hiding. Mouse movement, focus, playback events, and reel changes keep the panel hidden in normal view, focus mode, fullscreen, and rotated viewing. Press **H** again or click the small up-chevron handle centered at the viewport's bottom edge to show it. A thin, non-interactive progress line, subtle OSD shortcut pills, and all playback shortcuts remain available while hidden.

Click fullscreen or press **F**. The extension fullscreens the existing main/dialog container, which contains both Instagram's video and the extension's controls. It never moves or clones the video. Click fullscreen again, press **F**, or press **Esc** to leave.

Click the split-panel icon or press **C** for focus mode. The video fills the viewport with its aspect ratio preserved; comments and surrounding UI are hidden. Clicking the focused video toggles play/pause. Toggle again to restore Instagram's UI. Navigating to a non-video item (such as a photo in Saved) automatically releases focus mode after a brief grace period.

Switching to another tab pauses playback. Returning resumes only a reel that was automatically paused; a reel you paused stays paused even if Instagram calls `play()`.

Use the rotate buttons or **[ / ]** to turn a sideways reel in 90° steps, and **0** to reset. Only the video rotates; rotated reels in Focus mode swap dimensions to fill the viewport cleanly. Rotation resets when the active reel changes.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space / K | Play or pause |
| M | Mute or unmute |
| F | Enter or exit fullscreen |
| Esc | Exit fullscreen |
| P | Toggle Picture-in-Picture |
| C | Toggle focus / restore comments |
| H | Hide / show controls (sticky until revealed or page reloads) |
| L | Toggle looping |
| Left / Right | Seek backward / forward (default 5s, configurable in popup) |
| `,` / `.` | Step backward / forward one frame |
| Up / Down | Previous / next reel, including in fullscreen |
| `<` / `>` | Slower / faster: `0.25×` through `2.5×` |
| `[` / `]` | Rotate video left / right by 90° |
| `0` | Reset rotation |

Physical key codes (`KeyK`, `KeyM`, `KeyF`, etc.) act as a fallback for non-Latin keyboard layouts. Shortcuts are ignored in text inputs, textareas, selects, contenteditable regions, and ARIA textboxes, while mouse-interacting with the seek or volume sliders keeps playback shortcuts active. Ctrl, Alt, and Meta combinations pass through.

## Compatibility and limitations

- Instagram changes its markup frequently and runs layout experiments. All selectors and layout heuristics live in `CONFIG` inside [config.js](config.js); the extension safely detaches when no suitable video is visible.
- Native next/previous and audio button matching includes common localized labels across 15+ languages; additional labels can be added to `CONFIG` in [config.js](config.js).
- Saved video dialogs are treated as reels even when Instagram keeps a Saved or `/p/` URL (can be disabled in the popup). Dialogs containing file upload inputs are ignored.
- Live streams or media with no finite duration cannot be sought. Fullscreen, Picture-in-Picture, and audible autoplay remain subject to browser policy.
- Targets desktop Chromium browsers and Firefox (Manifest V3). Safari, Instagram's native apps, and mobile browsers without desktop extension support are outside scope.

## Privacy and permissions

- The only extension permission is `storage`; injection is limited to `https://www.instagram.com/*`.
- No analytics, tracking, remote code, or network requests from the extension.
- No downloading, scraping, saving, or transmitting Instagram content.
- No background service worker, broad host permissions, tabs permission, or web-request access.

Preferences are stored locally in `chrome.storage.local` under `reelFocusPreferences` and synced live between the popup and open Instagram tabs. A fresh install defaults to **unmuted, volume 1.0**. Rotation and pause intent are not persisted.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Controls do not appear | Check that Reel Focus is enabled in the toolbar popup, refresh Instagram, and open a supported reel view on `www.instagram.com`. |
| Comments or native action buttons disappeared | Press **C** or toggle focus off in the controls or popup to restore Instagram's UI. |
| Seek bar is disabled | Wait for video metadata. Media without a finite duration cannot be sought. |
| Fullscreen or PiP does not open | Use a real button click or keypress (`F` / `P`). Browser or organization policy may restrict fullscreen/PiP. |
| A downloaded ZIP will not install directly | Extract the named extension ZIP first, then use **Developer mode → Load unpacked** on the extracted folder. |

## Development

Editing any `.js`, `.css`, or `.html` file requires no compilation. Reload the extension in your extensions manager, then refresh Instagram.

Syntax checks require Node.js:

```sh
node --check config.js
node --check ui.js
node --check content.js
node --check popup.js
node --check tests/browser.cjs
```

`node tests/browser.cjs` runs the offline Chromium regression suite against intercepted Instagram-shaped fixtures (no Instagram account or network traffic). It uses Playwright's bundled Chromium automatically across Windows, macOS, and Linux (or `CHROMIUM_PATH` if set):

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/browser.cjs
```

To regenerate `docs/preview.png`, run with `SCREENSHOT_PATH=docs/preview.png`.

<details>
<summary>Project structure</summary>

```text
Reel-Focus/
├── .github/workflows/
│   ├── ci.yml              # Syntax, manifest, and Playwright regression checks on push/PR
│   └── release.yml         # Builds deterministic ZIP + SHA-256 from git tags and publishes releases
├── manifest.json           # MV3 manifest (Chromium + Firefox gecko settings)
├── config.js               # Instagram adapter, i18n labels, defaults, pure helpers
├── ui.js                   # Isolated Shadow DOM controls, OSD pill, hover seek tooltip
├── content.js              # Playback guards, discovery, focus mode, fullscreen, PiP, shortcuts
├── content.css             # Reversible focus, viewport-fit rotation, and fullscreen rules
├── popup.html              # Toolbar popup markup
├── popup.css               # Toolbar popup styles
├── popup.js                # Live chrome.storage.local preference controls
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── docs/
│   └── preview.png         # Screenshot from the offline fixture
├── tests/                  # Development only
│   ├── browser.cjs
│   └── fixture.webm        # Generated solid-color test video
├── LICENSE                 # MIT License
├── README.md
└── RELEASE.md              # Complete versioned release notes
```

</details>

<details>
<summary>Publishing releases</summary>

`.github/workflows/release.yml` publishes a GitHub release for an existing `vX.Y.Z` tag (on tag push or via **Actions → Publish extension release → Run workflow**).

For `v1.2.0` and newer, the workflow builds a deterministic installable ZIP and `.sha256` checksum directly from the immutable Git tag (no binary ZIPs need to be committed to Git), verifies `manifest.json` and `RELEASE.md` from that tag, and attaches the ZIP, checksum, and `RELEASE.md` to the GitHub Release. Legacy tags (`v1.0.0`–`v1.1.1`) that committed archives under `packages/` remain fully verifiable.

</details>

## Contributing

Bug reports, documentation improvements, layout fixes, localized navigation labels, and browser verification are welcome.

1. Check [existing issues](https://github.com/PranavP2207/Reel-Focus/issues) before reporting a problem or proposing a change.
2. Keep changes focused and place Instagram selectors/heuristics in `CONFIG` inside [config.js](config.js).
3. Run the syntax checks and `node tests/browser.cjs`, and verify live Instagram layouts when changing playback or focus behavior.
4. Preserve the project's scope: playback controls and reversible UI changes, storage-only permissions, local settings, and no downloading, scraping, tracking, or extension network traffic.

## Support and maintainer

Maintained in the [Reel Focus](https://github.com/PranavP2207/Reel-Focus) repository by [@PranavP2207](https://github.com/PranavP2207).

For help, [open an issue](https://github.com/PranavP2207/Reel-Focus/issues/new) with your browser/version, OS, extension version, affected view, and reproduction steps.

## License

Licensed under the [MIT License](LICENSE).
