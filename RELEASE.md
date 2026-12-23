# Reel Focus v1.2.0

Major reliability, usability, and feature update while preserving the zero-build, vanilla JS, Shadow DOM, `storage`-only architecture.

## Changes in v1.2.0

### Bug Fixes & Reliability
- **Fixed sticky auto-hide and shortcut lockouts:** Mouse clicks on toolbar buttons, sliders, and the speed dropdown no longer trap `shadow.activeElement` or trigger typing guards, so auto-hide and keyboard shortcuts continue working immediately.
- **Fixed rotated video sizing in Focus mode:** Rotating a sideways portrait reel by 90°/270° in Focus mode now swaps the video's layout dimensions to fill the viewport cleanly instead of shrinking to a small box, and normal mode accounts for intrinsic video aspect ratio.
- **Fixed Focus mode getting stuck on Saved photo posts:** Navigating from a reel to a photo inside a Saved dialog now releases Focus mode cleanly after a 650ms async-replacement grace period instead of staying on a black screen.
- **Fixed unmuting from zero volume:** Dragging volume to `0` and clicking Unmute (or pressing `M`) now restores your last audible volume instead of remaining silent.
- **Protected saved playback speed:** Programmatic `ratechange` resets from Instagram no longer overwrite your saved playback speed; speed and loop are re-applied on `loadedmetadata`.
- **Focus mode click-to-toggle:** Clicking the centered `<video>` in Focus mode now toggles play/pause even though Instagram's sibling click overlay is hidden (without double-toggling when a direct video listener exists).
- **Smooth scrubbing & scrollbar-safe Focus sizing:** Stopped animation-frame seek updates from fighting pointer drags, switched seek step to `any`, reset `container-type` on `[data-rc-path]`, and replaced `100vw`/`100vh` with `100%` to avoid classic scrollbar clipping on Windows.
- **Route & performance improvements:** Added support for `/<username>/reel/<id>/` and `/<username>/reels/` profile URLs, excluded upload dialogs containing `input[type="file"]`, and gated scroll/mutation observers when outside reel routes and dialogs.
- **Multi-language native labels:** Expanded next/previous/audio button matching across 15+ languages so Saved navigation and native mute clicks work on non-English Instagram UIs.

### New Features
- **Toolbar popup (`popup.html`):** Click the extension icon for a master live enable/disable toggle, playback & UI preferences (default speed, seek step, auto-hide delay, loop, auto-advance, focus mode, dialog toggle, OSD toggle, debug logging), and a keyboard shortcut cheat sheet — with zero extra permissions and live `chrome.storage.onChanged` sync.
- **On-screen shortcut feedback (OSD):** Subtle translucent status pill confirms shortcut actions (speed, mute, seek, rotation, loop, focus) even while controls are hidden.
- **Auto-advance when loop is off:** Optional setting to automatically advance to the next reel when playback ends.
- **Picture-in-Picture (`P`):** Native PiP button and shortcut synced with browser PiP state.
- **Frame-by-frame stepping (`,` / `.`):** Step backward/forward one frame when inspecting details.
- **Expanded speed presets:** Added `0.25×`, `0.75×`, `1.75×`, and `2.5×` alongside existing speeds.
- **Seek hover timestamp tooltip & larger reveal hit area:** Hovering `#seek` previews the timestamp, and `#reveal` keeps its compact `36×14px` look with a larger clickable target.
- **Non-Latin keyboard layout fallback:** Physical key codes (`KeyK`, `KeyM`, `KeyF`, etc.) work even when typing on non-Latin keyboard layouts.

### Engineering, Testing & Distribution
- Split `content.js` into modular zero-build files (`config.js`, `ui.js`, `content.js`) with grouped state objects.
- Added Firefox Manifest V3 metadata (`browser_specific_settings.gecko`).
- Added MIT `LICENSE`, GitHub Actions CI workflow (`.github/workflows/ci.yml`), cross-platform Playwright test resolution, deterministic tag-based ZIP builds in `.github/workflows/release.yml` (fixing `RELEASE.md` tag lookup), and regenerated `docs/preview.png`.

## Earlier releases

- **v1.1.1:** Sticky hide controls (`H`), bottom reveal handle with dimming, always-visible progress line.
- **v1.1.0:** Video rotation (`[` / `]` / `0`), explicit user vs. tab auto-pause, preference-wins sound & muted autoplay recovery, Saved previous-button navigation, focus continuity.
- **v1.0.0:** Initial Manifest V3 release with playback controls, speed, loop, wrapper fullscreen, and focus mode.
