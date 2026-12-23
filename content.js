(() => {
  'use strict';

  const RF = globalThis.__REEL_FOCUS__;
  if (!RF) return;
  const {
    CONFIG, DEFAULT_PREFS, clamp, formatTime, matchesLabel,
    sanitizePrefs, computeNormalRotationScale, resolveShortcutKey, createUI
  } = RF;

  const { host, shadow, elements: ui, setLabel } = createUI();

  let prefs = { ...DEFAULT_PREFS };
  let lastAudibleVolume = 1;

  const state = {
    active: null,
    scope: null,
    activeSource: '',
    mediaEvents: null,
    events: null,
    mutation: null,
    intersection: null,
    started: false,
    visible: false,
    hovering: false,
    scrubbing: false,
    manualHidden: false,
    userPaused: false,
    autoPaused: false,
    temporarilyMuted: false,
    forwardingNavigation: false,
    rotation: 0,
    lastHref: location.href,
    lastNavigation: -Infinity,
    ownFullscreen: null,
    pendingFullscreen: null,
    slot: null,
    bounds: null,
    gesture: null,
    ownSoundChange: null,
    ownRateChange: null,
    ownPlay: null,
    pendingNavigation: null
  };

  const timers = {
    discovery: 0,
    save: 0,
    idle: 0,
    reveal: 0,
    osd: 0,
    focusGrace: 0,
    progressFrame: 0,
    layoutFrame: 0
  };

  const tracked = new Map();
  const intersections = new Map();
  const focusMarks = new Map();

  const ignore = () => {};
  const debug = (...message) => {
    if (CONFIG.debug || prefs.debug) console.log('[Reel Focus]', ...message);
  };

  function hasKeyboardFocus() {
    const focused = shadow.activeElement;
    if (!focused) return false;
    try { return focused.matches(':focus-visible'); } catch { return true; }
  }

  function blurIfMouseClick(event, target) {
    if (event.detail > 0) target?.blur?.();
  }

  function hasPotentialContext() {
    if (CONFIG.reelRoute.test(location.pathname)) return true;
    if (!prefs.dialogs) return false;
    return !!document.querySelector(CONFIG.selectors.dialogs);
  }

  function save() {
    clearTimeout(timers.save);
    timers.save = setTimeout(flushSave, 180);
  }

  function flushSave() {
    try {
      chrome.storage.local.set({ [CONFIG.storageKey]: prefs }, () => { void chrome.runtime.lastError; });
    } catch { /* Extension reloaded. */ }
    timers.save = 0;
  }

  function showOSD(text) {
    if (!prefs.osd || !state.active || !text) return;
    ui.osd.textContent = text;
    ui.osd.classList.add('show');
    clearTimeout(timers.osd);
    timers.osd = setTimeout(() => {
      timers.osd = 0;
      ui.osd.classList.remove('show');
    }, CONFIG.osdDelay);
  }

  function hideOSD() {
    clearTimeout(timers.osd);
    timers.osd = 0;
    ui.osd.classList.remove('show');
  }

  function persistPlayback(sound = false) {
    if (!state.active) return;
    if (sound) {
      state.temporarilyMuted = false;
      if (state.active.volume > 0) lastAudibleVolume = state.active.volume;
      prefs.volume = state.active.volume;
      prefs.muted = state.active.muted;
    }
    if (CONFIG.speeds.includes(state.active.playbackRate)) {
      prefs.speed = state.active.playbackRate;
    }
    prefs.loop = state.active.loop;
    save();
  }

  function recentGesture(video) {
    return state.gesture?.video === video && performance.now() < state.gesture.until;
  }

  function rememberGesture(event) {
    unlockSound(event);
    if (!event.isTrusted || !state.active || event.composedPath().includes(host)) return;
    const path = event.composedPath().filter(node => node instanceof Element);
    const clickable = path.find(node => node.matches(CONFIG.selectors.clickable));
    const metadata = [...path, ...(clickable?.querySelectorAll(CONFIG.selectors.labeled) || [])];
    const audio = metadata.some(node =>
      matchesLabel(
        node.getAttribute('aria-label') || (node.matches(CONFIG.selectors.title) ? node.textContent : '') || '',
        CONFIG.audioLabels
      )
    );
    if (CONFIG.frame(state.active).contains(event.target) || (audio && state.scope?.contains(event.target))) {
      if (event.type === 'click' && recentGesture(state.active)) return;
      if (audio) state.ownSoundChange = null;
      state.gesture = {
        video: state.active,
        audio,
        play: !audio && state.active.paused,
        until: performance.now() + CONFIG.gestureDelay
      };
    }
  }

  function applySound(resume = true) {
    const video = state.active;
    if (!video) return;
    const muted = prefs.muted || state.temporarilyMuted;
    if (video.volume === prefs.volume && video.muted === muted) return;
    state.ownSoundChange = {
      video,
      volume: prefs.volume,
      muted,
      until: performance.now() + CONFIG.ownChangeDelay
    };
    const playing = !video.paused;
    video.volume = prefs.volume;
    video.muted = muted;
    if (resume && playing && video.paused && !state.userPaused && !document.hidden) playVideo();
  }

  function applyRate() {
    const video = state.active;
    if (!video || video.playbackRate === prefs.speed) return;
    state.ownRateChange = {
      video,
      rate: prefs.speed,
      until: performance.now() + CONFIG.ownChangeDelay
    };
    video.playbackRate = prefs.speed;
  }

  function setSpeed(rate, notify = true) {
    if (!state.active || !CONFIG.speeds.includes(rate)) return;
    prefs.speed = rate;
    applyRate();
    persistPlayback();
    if (notify) showOSD(`${rate}×`);
  }

  function toggleMute(notify = true) {
    const video = state.active;
    if (!video) return;
    if (video.muted || video.volume === 0) {
      if (video.volume === 0) video.volume = lastAudibleVolume > 0 ? lastAudibleVolume : 1;
      video.muted = false;
      persistPlayback(true);
      if (notify) showOSD(`Volume ${Math.round(video.volume * 100)}%`);
    } else {
      if (video.volume > 0) lastAudibleVolume = video.volume;
      video.muted = true;
      persistPlayback(true);
      if (notify) showOSD('Muted');
    }
  }

  function toggleLoop(notify = true) {
    if (!state.active) return;
    state.active.loop = !state.active.loop;
    persistPlayback();
    if (notify) {
      showOSD(state.active.loop ? 'Loop on' : (prefs.autoAdvance ? 'Auto-advance' : 'Loop off'));
    }
  }

  function playVideo(userInitiated = false) {
    const video = state.active;
    if (!video?.isConnected || document.hidden || state.userPaused) return;
    if (userInitiated) state.ownPlay = { video, until: performance.now() + CONFIG.gestureDelay };
    applySound(false);
    applyRate();
    video.play().catch(error => {
      if (state.active !== video || document.hidden || state.userPaused || prefs.muted || error.name !== 'NotAllowedError') return;
      state.temporarilyMuted = true;
      applySound();
      video.play().catch(ignore); // Muted autoplay fallback never changes the saved sound preference.
    });
  }

  function unlockSound(event) {
    if (!event.isTrusted || !state.active || !state.temporarilyMuted || prefs.muted) return;
    const path = event.composedPath();
    if (path.includes(ui.mute) || path.includes(ui.volume)) return;
    if (event.key?.toLowerCase() === 'm' && !path.some(node => node instanceof Element && node.matches(CONFIG.selectors.typing))) return;
    state.temporarilyMuted = false;
    const playing = !state.active.paused;
    applySound();
    if (playing && !state.userPaused) playVideo(true);
  }

  function guardPlayback(event) {
    const video = event.target;
    if (!video.matches?.(CONFIG.selectors.videos) || !CONFIG.eligible(video, prefs.dialogs)) return;
    if (
      video === state.active && !document.hidden &&
      ((recentGesture(video) && state.gesture.play) || (state.ownPlay?.video === video && performance.now() < state.ownPlay.until))
    ) {
      state.userPaused = false;
    }
    if (document.hidden || (video === state.active && state.userPaused)) {
      video.pause();
    } else if (video === state.active && event.type === 'playing') {
      applySound();
      applyRate();
    }
  }

  function visibilityChanged() {
    if (document.hidden) {
      cancelAnimationFrame(timers.progressFrame);
      timers.progressFrame = 0;
      if (state.active && !state.active.paused) state.autoPaused = !state.userPaused;
      else if (state.active && !state.autoPaused) state.userPaused = true;
      for (const video of tracked.keys()) video.pause();
    } else {
      if (state.userPaused) state.active?.pause();
      else if (state.autoPaused) playVideo();
      state.autoPaused = false;
      schedule();
      show();
      progress();
    }
  }

  function clearRotation(video) {
    video?.removeAttribute('data-rc-rotation');
    video?.removeAttribute('data-rc-quarter-turn');
    for (const key of ['--rc-angle', '--rc-rotation-scale', '--rc-vw', '--rc-vh']) {
      video?.style.removeProperty(key);
    }
  }

  function rotate(direction) {
    if (!state.active) return;
    state.rotation = direction === 0 ? 0 : (state.rotation + direction * 90 + 360) % 360;
    layout();
    show();
    showOSD(state.rotation === 0 ? 'Rotation 0°' : `Rotated ${state.rotation}°`);
  }

  function sync() {
    const video = state.active;
    if (!video) return;
    if (!state.visible) {
      progress();
      return;
    }
    setLabel('play', video.paused ? 'Play (Space / K)' : 'Pause (Space / K)', video.paused ? 'play' : 'pause');
    setLabel('mute', video.muted || !video.volume ? 'Unmute (M)' : 'Mute (M)', video.muted || !video.volume ? 'muted' : 'volume');
    const full = document.fullscreenElement === state.scope;
    setLabel('fullscreen', full ? 'Exit fullscreen (F / Esc)' : 'Fullscreen (F)', full ? 'collapse' : 'expand');
    const inPip = document.pictureInPictureElement === video;
    ui.pip.setAttribute('aria-pressed', String(inPip));
    setLabel('pip', inPip ? 'Exit Picture-in-Picture (P)' : 'Picture-in-Picture (P)');
    ui.loop.setAttribute('aria-pressed', String(video.loop));
    setLabel('loop', video.loop ? 'Loop: on (L)' : (prefs.autoAdvance ? 'Loop: off — auto-advance (L)' : 'Loop: off (L)'));
    ui.focus.setAttribute('aria-pressed', String(prefs.focus));
    setLabel('focus', prefs.focus ? 'Restore comments (C)' : 'Focus: hide comments (C)');
    ui.volume.value = video.muted ? 0 : video.volume;
    if (CONFIG.speeds.includes(video.playbackRate)) ui.speed.value = String(video.playbackRate);
    progress();
  }

  function progress() {
    cancelAnimationFrame(timers.progressFrame);
    timers.progressFrame = 0;
    const video = state.active;
    if (!video || !video.isConnected || document.hidden) return;
    const duration = video.duration;
    const valid = Number.isFinite(duration) && duration > 0;
    ui.progress.style.transform = `scaleX(${valid ? clamp(video.currentTime / duration, 0, 1) : 0})`;
    if (state.visible && !state.manualHidden) {
      ui.seek.disabled = !valid;
      ui.seek.max = valid ? duration : 100;
      if (!state.scrubbing) {
        ui.seek.value = valid ? clamp(video.currentTime, 0, duration) : 0;
      }
      ui.seek.setAttribute('aria-valuetext', `${formatTime(video.currentTime)} of ${formatTime(duration)}`);
      ui.time.textContent = `${formatTime(video.currentTime)} / ${formatTime(duration)}`;
    }
    if (!video.paused && !video.ended) {
      timers.progressFrame = requestAnimationFrame(progress);
    }
  }

  function show() {
    if (!state.active) return;
    if (state.manualHidden) {
      progress();
      return;
    }
    state.visible = true;
    ui.bar.classList.remove('idle');
    sync();
    clearTimeout(timers.idle);
    if (prefs.idleDelay <= 0) return;
    timers.idle = setTimeout(() => {
      if (state.hovering || state.scrubbing || hasKeyboardFocus()) return;
      state.visible = false;
      ui.bar.classList.add('idle');
      ui.seekTip.classList.remove('show');
      progress();
    }, prefs.idleDelay);
  }

  function wakeReveal() {
    if (!state.active || !state.manualHidden) return;
    ui.reveal.classList.remove('dim');
    clearTimeout(timers.reveal);
    const delay = prefs.idleDelay > 0 ? prefs.idleDelay : CONFIG.idleDelay;
    timers.reveal = setTimeout(() => {
      timers.reveal = 0;
      ui.reveal.classList.add('dim');
    }, delay);
  }

  function toggleControls() {
    state.manualHidden = !state.manualHidden;
    clearTimeout(timers.idle);
    clearTimeout(timers.reveal);
    shadow.activeElement?.blur();
    ui.bar.classList.toggle('manual-hidden', state.manualHidden);
    ui.bar.inert = state.manualHidden;
    ui.bar.setAttribute('aria-hidden', String(state.manualHidden));
    ui.reveal.hidden = !state.manualHidden;
    ui.seekTip.classList.remove('show');
    if (state.manualHidden) {
      state.visible = state.hovering = false;
      wakeReveal();
      progress();
    } else {
      show();
    }
  }

  function place() {
    timers.layoutFrame = 0;
    const video = state.active;
    if (!video || !video.isConnected) return;
    const vw = document.documentElement.clientWidth || innerWidth;
    const vh = document.documentElement.clientHeight || innerHeight;
    const frame = CONFIG.frame(video).getBoundingClientRect();
    state.bounds = prefs.focus
      ? { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh }
      : frame;
    const quarterTurn = state.rotation % 180 !== 0;
    const scale = !quarterTurn
      ? 1
      : prefs.focus
        ? 1
        : computeNormalRotationScale(
            state.bounds.width,
            state.bounds.height,
            video.offsetWidth,
            video.offsetHeight,
            video.videoWidth,
            video.videoHeight
          );
    const width = Math.min(CONFIG.maxBarWidth, vw - 24, Math.max(0, state.bounds.width - 16));
    const compact = width < CONFIG.compactWidth;
    const height = compact ? CONFIG.compactBarHeight : CONFIG.barHeight;
    const left = clamp(state.bounds.left + (state.bounds.width - width) / 2, 12, Math.max(12, vw - width - 12));
    const top = clamp(Math.min(state.bounds.bottom, vh) - height, 12, Math.max(12, vh - height));
    const osdLeft = clamp(state.bounds.left + state.bounds.width / 2, 48, Math.max(48, vw - 48));
    const osdTop = clamp(Math.max(0, state.bounds.top) + 24, 16, Math.max(16, vh - 80));

    video.toggleAttribute('data-rc-rotation', state.rotation !== 0);
    video.toggleAttribute('data-rc-quarter-turn', quarterTurn);
    video.style.setProperty('--rc-angle', `${state.rotation}deg`);
    video.style.setProperty('--rc-rotation-scale', String(scale));
    video.style.setProperty('--rc-vw', `${vw}px`);
    video.style.setProperty('--rc-vh', `${vh}px`);
    // Custom properties survive the Shadow DOM's defensive `all: initial` reset.
    host.style.cssText = `--rc-left:${left}px;--rc-top:${top}px;--rc-width:${width}px;--rc-osd-left:${osdLeft}px;--rc-osd-top:${osdTop}px;`;
    ui.bar.classList.toggle('compact', compact);
  }

  function layout() {
    if (!state.active || timers.layoutFrame) return;
    timers.layoutFrame = requestAnimationFrame(place);
  }

  function clearFocus() {
    clearTimeout(timers.focusGrace);
    timers.focusGrace = 0;
    document.documentElement.classList.remove('rc-focus');
    for (const [element, names] of focusMarks) {
      for (const name of names) element.removeAttribute(name);
    }
    focusMarks.clear();
    if (state.slot) {
      state.slot.style.removeProperty('--rc-slot-height');
      state.slot.style.removeProperty('--rc-slot-width');
      state.slot = null;
    }
  }

  function applyFocus() {
    if (!prefs.focus) {
      clearFocus();
      layout();
      return;
    }
    if (!state.active?.isConnected) return;
    clearTimeout(timers.focusGrace);
    timers.focusGrace = 0;
    const previousSlot = state.slot;
    const nextSlot = CONFIG.frame(state.active);
    const next = new Map();
    const ancestors = [];
    const mark = (node, name) => {
      if (!next.has(node)) next.set(node, new Set());
      next.get(node).add(name);
    };
    if (nextSlot !== state.slot) {
      const rect = nextSlot.getBoundingClientRect();
      nextSlot.style.setProperty('--rc-slot-height', `${rect.height}px`);
      nextSlot.style.setProperty('--rc-slot-width', `${rect.width}px`);
    }
    for (let node = state.active.parentElement; node; node = node.parentElement) {
      ancestors.push(node);
      if (node === document.body) break;
    }
    const path = new Set(ancestors);
    // Preserve the video's original slot so feed scrolling still measures the real reel position.
    mark(nextSlot, 'data-rc-slot');
    mark(state.active, 'data-rc-video');
    for (const node of ancestors) {
      mark(node, 'data-rc-path');
      for (const sibling of node.children) {
        if (path.has(sibling) || sibling === state.active || sibling === host) continue;
        mark(sibling, 'data-rc-hidden');
      }
    }
    // Diff markers in one task; never expose Instagram's normal layout between focused reels.
    for (const [node, names] of next) {
      for (const name of names) if (!node.hasAttribute(name)) node.setAttribute(name, '');
    }
    for (const [node, names] of focusMarks) {
      for (const name of names) if (!next.get(node)?.has(name)) node.removeAttribute(name);
    }
    focusMarks.clear();
    for (const entry of next) focusMarks.set(...entry);
    if (previousSlot && previousSlot !== nextSlot) {
      previousSlot.style.removeProperty('--rc-slot-height');
      previousSlot.style.removeProperty('--rc-slot-width');
    }
    state.slot = nextSlot;
    if (!document.documentElement.classList.contains('rc-focus')) {
      document.documentElement.classList.add('rc-focus');
    }
    layout();
  }

  function detach(keepFocus = false) {
    state.mediaEvents?.abort();
    state.mediaEvents = null;
    if (!keepFocus) clearFocus();
    clearRotation(state.active);
    state.active?.pause();
    clearTimeout(timers.idle);
    clearTimeout(timers.reveal);
    hideOSD();
    cancelAnimationFrame(timers.progressFrame);
    timers.progressFrame = 0;
    state.active = null;
    state.scope = null;
    state.visible = state.hovering = state.scrubbing = false;
    state.bounds = null;
    host.remove();
  }

  function attach(video) {
    if (video === state.active && (!video || CONFIG.source(video) === state.activeSource)) {
      applyFocus();
      layout();
      return;
    }
    detach(!!video && prefs.focus);
    if (!video) return;

    clearTimeout(timers.focusGrace);
    timers.focusGrace = 0;
    state.active = video;
    state.activeSource = CONFIG.source(video);
    state.rotation = 0;
    state.userPaused = state.autoPaused = state.temporarilyMuted = false;
    state.lastNavigation = -Infinity;
    state.ownPlay = state.ownSoundChange = state.ownRateChange = state.gesture = null;
    state.scope = state.ownFullscreen?.contains(video) ? state.ownFullscreen : CONFIG.scope(video);
    state.scope.append(host);
    state.mediaEvents = new AbortController();

    const wasPlaying = !video.paused || video.autoplay;
    applySound(false);
    applyRate();
    video.loop = prefs.loop;

    const signal = state.mediaEvents.signal;
    for (const type of [
      'play', 'pause', 'ended', 'loadedmetadata', 'durationchange',
      'seeking', 'seeked', 'timeupdate', 'volumechange', 'ratechange',
      'enterpictureinpicture', 'leavepictureinpicture'
    ]) {
      video.addEventListener(type, () => {
        if (type === 'volumechange') {
          const ours = state.ownSoundChange?.video === video &&
            performance.now() < state.ownSoundChange.until &&
            video.volume === state.ownSoundChange.volume &&
            video.muted === state.ownSoundChange.muted;
          if (!ours && recentGesture(video) && state.gesture.audio) persistPlayback(true);
          else applySound();
        }
        if (type === 'ratechange') {
          const ours = state.ownRateChange?.video === video &&
            performance.now() < state.ownRateChange.until &&
            video.playbackRate === state.ownRateChange.rate;
          if (!ours) applyRate();
        }
        if (type === 'loadedmetadata') {
          if (CONFIG.source(video) !== state.activeSource) {
            attach(video);
            return;
          }
          applySound();
          applyRate();
          video.loop = prefs.loop;
          layout();
        }
        if (type === 'pause' && !document.hidden && recentGesture(video) && !state.gesture.audio && !state.gesture.play) {
          state.userPaused = true;
          state.autoPaused = false;
          state.ownPlay = null;
        }
        if (type === 'ended' && !video.loop && prefs.autoAdvance && !state.userPaused && !document.hidden) {
          navigate(1);
          return;
        }
        if (type === 'play' || type === 'pause') show();
        else sync();
      }, { signal });
    }

    // In Focus mode Instagram's click overlay sibling is hidden; allow clicking the video itself to toggle playback
    // without double-toggling if Instagram already has a direct click listener on the <video>.
    video.addEventListener('click', event => {
      if (!event.isTrusted || !prefs.focus || state.active !== video) return;
      const wasPaused = video.paused;
      queueMicrotask(() => {
        if (prefs.focus && state.active === video && video.paused === wasPaused) {
          togglePlayback(false);
        }
      });
    }, { signal });

    if (document.hidden) video.pause();
    else if (wasPlaying) playVideo();
    applyFocus();
    layout();
    if (state.manualHidden) {
      wakeReveal();
      progress();
    } else {
      show();
    }
  }

  function selectActive() {
    // Read all candidate geometry before attach() performs any writes. Dialogs outrank the feed.
    const dialogs = [...document.querySelectorAll(CONFIG.selectors.dialogs)].filter(node =>
      !node.closest(CONFIG.selectors.hidden) && node.getBoundingClientRect().width > 0
    );
    const dialog = dialogs.at(-1);
    let best = null;
    let bestScore = 0;

    for (const [video, frame] of tracked) {
      if (!video.isConnected || !CONFIG.eligible(video, prefs.dialogs) || video.closest(CONFIG.selectors.hidden)) continue;
      if (dialog && !dialog.contains(video)) continue;
      if (state.ownFullscreen && !state.ownFullscreen.contains(video)) continue;
      if (!prefs.focus && getComputedStyle(video).visibility === 'hidden') continue;
      const r = frame.getBoundingClientRect();
      const viewportArea = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) *
        Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      // IntersectionObserver also accounts for clipping by Instagram's nested scroll containers.
      const area = Math.min(viewportArea, r.width * r.height * (intersections.get(frame) ?? 1));
      if (area < CONFIG.minArea || area / Math.max(1, r.width * r.height) < CONFIG.minVisibleRatio) continue;
      const score = area * (video === state.active ? CONFIG.activeBias : 1); // Small hysteresis avoids flicker at reel boundaries.
      if (score > bestScore) {
        best = video;
        bestScore = score;
      }
    }

    // Keep the focus backdrop briefly during an asynchronous reel replacement,
    // but release it if no replacement arrives (e.g., navigating to a photo in Saved).
    if (
      !best && prefs.focus && document.documentElement.classList.contains('rc-focus') &&
      ((!dialog && CONFIG.reelRoute.test(location.pathname)) || dialog === state.scope)
    ) {
      if (!state.active?.isConnected) {
        cancelAnimationFrame(timers.progressFrame);
        timers.progressFrame = 0;
      }
      if (!timers.focusGrace) {
        timers.focusGrace = setTimeout(() => {
          timers.focusGrace = 0;
          if (!state.active?.isConnected) {
            detach(false);
            if (state.ownFullscreen) document.exitFullscreen?.().catch(ignore);
          }
        }, CONFIG.focusGraceDelay);
      }
      return;
    }

    clearTimeout(timers.focusGrace);
    timers.focusGrace = 0;
    attach(best);
    if (!best && state.ownFullscreen) document.exitFullscreen?.().catch(ignore);
  }

  function discover() {
    timers.discovery = 0;
    // pushState doesn't emit popstate. Instagram's route render produces a mutation instead.
    if (state.lastHref !== location.href) state.lastHref = location.href;
    for (const [video, frame] of tracked) {
      if (video.isConnected && CONFIG.eligible(video, prefs.dialogs) && CONFIG.frame(video) === frame) continue;
      state.intersection.unobserve(frame);
      intersections.delete(frame);
      tracked.delete(video);
    }
    if (hasPotentialContext()) {
      for (const video of document.querySelectorAll(CONFIG.selectors.videos)) {
        if (tracked.has(video) || !CONFIG.eligible(video, prefs.dialogs)) continue;
        const frame = CONFIG.frame(video);
        tracked.set(video, frame);
        state.intersection.observe(frame);
      }
    }
    selectActive();
    if (state.pendingNavigation) {
      debug(
        'Keyboard navigation check:',
        state.active !== state.pendingNavigation.video ||
          CONFIG.source(state.active || state.pendingNavigation.video) !== state.pendingNavigation.source ||
          location.href !== state.pendingNavigation.href
          ? 'reel changed'
          : 'no change; leaving the dialog alone'
      );
      state.pendingNavigation = null;
    }
  }

  function schedule() {
    if (!state.started || timers.discovery) return;
    timers.discovery = setTimeout(discover, CONFIG.discoveryDelay);
  }

  function togglePlayback(notify = false) {
    if (!state.active) return;
    if (state.active.paused) {
      state.userPaused = state.autoPaused = false;
      playVideo(true);
      if (notify) showOSD('Play');
    } else {
      state.userPaused = true;
      state.autoPaused = false;
      state.ownPlay = state.gesture = null;
      state.active.pause();
      if (notify) showOSD('Paused');
    }
  }

  function seek(delta, labelText) {
    const video = state.active;
    if (!video || !Number.isFinite(video.duration)) return;
    try {
      video.currentTime = clamp(video.currentTime + delta, 0, video.duration);
      if (labelText) showOSD(labelText);
    } catch { /* Not seekable yet. */ }
  }

  function stepFrame(direction) {
    const video = state.active;
    if (!video || !Number.isFinite(video.duration)) return;
    if (!video.paused) {
      state.userPaused = true;
      state.autoPaused = false;
      video.pause();
    }
    seek(direction * CONFIG.frameStep, direction > 0 ? '+1 frame' : '-1 frame');
  }

  function toggleFocus() {
    prefs.focus = !prefs.focus;
    applyFocus();
    save();
    show();
    showOSD(prefs.focus ? 'Focus on' : 'Focus off');
  }

  function togglePiP() {
    const video = state.active;
    if (!video || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement === video) {
      document.exitPictureInPicture?.().catch(ignore);
    } else if (video.requestPictureInPicture) {
      video.requestPictureInPicture().catch(ignore);
    }
  }

  function fullscreen() {
    const target = state.scope;
    if (!target) return;
    // Fullscreen an existing wrapper, never reparent React's video; the shadow controls stay inside.
    // Call synchronously from the click/key handler to retain the browser's user activation.
    if (document.fullscreenElement === target) {
      document.exitFullscreen?.().catch(ignore);
    } else if (!document.fullscreenElement && target.requestFullscreen) {
      target.setAttribute('data-rc-fullscreen', '');
      state.ownFullscreen = state.pendingFullscreen = target;
      target.requestFullscreen().then(() => {
        if (state.pendingFullscreen === target) state.pendingFullscreen = null;
      }).catch(() => {
        if (state.pendingFullscreen === target) state.pendingFullscreen = null;
        target.removeAttribute('data-rc-fullscreen');
        if (state.ownFullscreen === target) state.ownFullscreen = null;
      });
    }
  }

  function navigate(direction) {
    if (!state.active || !state.scope) return;
    if (performance.now() - state.lastNavigation < CONFIG.navigationDelay) return;
    state.lastNavigation = performance.now();
    const region = state.scope;
    const frame = CONFIG.frame(state.active);
    const videos = [...tracked.keys()].filter(video => region.contains(video));
    videos.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const next = videos[videos.indexOf(state.active) + direction];
    const labels = direction > 0 ? CONFIG.nextLabels : CONFIG.previousLabels;
    const rect = frame.getBoundingClientRect();
    const centerX = (rect.left + rect.right) / 2;
    const centerY = (rect.top + rect.bottom) / 2;
    const candidates = [...CONFIG.navigationRegion(region).querySelectorAll(CONFIG.selectors.labeled)].map(node => ({
      label: (node.getAttribute('aria-label') || node.textContent || '').trim(),
      button: node.closest(CONFIG.selectors.clickable)
    }));
    const hasNext = candidates.some(item => matchesLabel(item.label, CONFIG.nextLabels));
    const native = candidates.find(({ label, button }) => {
      if (!matchesLabel(label, labels) || !button || button.disabled || button.getAttribute('aria-disabled') === 'true') return false;
      const r = button.getBoundingClientRect();
      if (!r.width || button.closest(CONFIG.selectors.hidden)) return false;
      const ambiguous = CONFIG.ambiguousBack.includes(label.toLowerCase());
      if (!region.contains(button) || ambiguous) {
        const dx = (r.left + r.right) / 2 - centerX;
        const dy = (r.top + r.bottom) / 2 - centerY;
        const lateral = dx * direction > 0 && Math.abs(dy) <= Math.max(80, rect.height * CONFIG.navigationVerticalTolerance);
        const vertical = !ambiguous && dy * direction > 0 && Math.abs(dx) <= Math.max(80, rect.width * CONFIG.navigationVerticalTolerance);
        if (!lateral && !vertical) return false;
      }
      return !ambiguous || hasNext;
    });

    if (native) {
      debug('Navigation: native button', native.label);
      native.button.click();
    } else if (next) {
      debug('Navigation: loaded reel');
      CONFIG.frame(next).scrollIntoView({ block: 'center', behavior: 'instant' });
    } else if (region.matches(CONFIG.selectors.dialogs)) {
      debug('Navigation: no enabled, positioned dialog button matched', labels, '; trying Instagram keyboard handling');
      state.pendingNavigation = { video: state.active, source: CONFIG.source(state.active), href: location.href };
      const key = direction < 0 ? 'ArrowLeft' : 'ArrowRight';
      state.forwardingNavigation = true;
      try {
        for (const type of ['keydown', 'keyup']) {
          document.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
        }
      } finally {
        state.forwardingNavigation = false;
      }
      schedule();
      return;
    } else {
      let scroller = frame.parentElement;
      while (scroller && !CONFIG.scrollable(scroller)) scroller = scroller.parentElement;
      (scroller || window).scrollBy({ top: direction * (scroller?.clientHeight || innerHeight), behavior: 'instant' });
      debug('Navigation: feed scroll');
    }
    schedule();
    show();
  }

  function keydown(event) {
    unlockSound(event);
    if (state.forwardingNavigation || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const path = event.composedPath();
    if (path.some(node => node instanceof Element && (node.matches(CONFIG.selectors.typing) || node.isContentEditable))) return;

    const key = resolveShortcutKey(event);
    if (!key) return;
    if (key === ' ' && path.some(node => node instanceof Element && node.matches(CONFIG.selectors.clickable))) return;
    // Allow native keyboard arrow scrubbing when a range slider has keyboard focus.
    if (key.startsWith('arrow') && (path.includes(ui.seek) || path.includes(ui.volume)) && hasKeyboardFocus()) return;

    if (!state.active && !(key === 'c' && prefs.focus)) return;
    if (key === 'escape' && document.fullscreenElement !== state.scope) return;

    event.preventDefault();
    event.stopImmediatePropagation(); // Prevent Instagram from also acting on the same playback shortcut.
    if (event.repeat && !key.startsWith('arrow') && key !== ',' && key !== '.') return;

    if (key === ' ' || key === 'k') togglePlayback(state.manualHidden);
    else if (key === 'm') toggleMute(true);
    else if (key === 'f' || key === 'escape') fullscreen();
    else if (key === 'c') toggleFocus();
    else if (key === 'h') toggleControls();
    else if (key === 'l') toggleLoop(true);
    else if (key === 'p') togglePiP();
    else if (key === '[' || key === ']') rotate(key === '[' ? -1 : 1);
    else if (key === '0') rotate(0);
    else if (key === ',' || key === '.') stepFrame(key === ',' ? -1 : 1);
    else if (key === 'arrowleft' || key === 'arrowright') {
      const step = prefs.seekStep;
      seek(key === 'arrowleft' ? -step : step, key === 'arrowleft' ? `-${step}s` : `+${step}s`);
    } else if (key === 'arrowup' || key === 'arrowdown') {
      navigate(key === 'arrowup' ? -1 : 1);
    } else if (key === '<' || key === '>') {
      const i = CONFIG.speeds.indexOf(state.active.playbackRate);
      const nextRate = CONFIG.speeds[clamp((i < 0 ? CONFIG.speeds.indexOf(1) : i) + (key === '>' ? 1 : -1), 0, CONFIG.speeds.length - 1)];
      setSpeed(nextRate, true);
    }
    show();
  }

  // Events originating in our controls must not become Instagram video clicks or shortcuts.
  for (const type of ['click', 'dblclick', 'pointerdown', 'pointerup', 'keydown', 'keyup']) {
    shadow.addEventListener(type, event => event.stopPropagation());
  }

  ui.play.addEventListener('click', event => { togglePlayback(false); blurIfMouseClick(event, ui.play); });
  ui.mute.addEventListener('click', event => { if (state.active) { toggleMute(false); show(); } blurIfMouseClick(event, ui.mute); });
  ui.fullscreen.addEventListener('click', event => { fullscreen(); blurIfMouseClick(event, ui.fullscreen); });
  ui.pip.addEventListener('click', event => { togglePiP(); blurIfMouseClick(event, ui.pip); });
  ui.rotateLeft.addEventListener('click', event => { rotate(-1); blurIfMouseClick(event, ui.rotateLeft); });
  ui.rotateRight.addEventListener('click', event => { rotate(1); blurIfMouseClick(event, ui.rotateRight); });
  ui.hide.addEventListener('click', toggleControls);
  ui.reveal.addEventListener('click', toggleControls);
  ui.focus.addEventListener('click', event => { toggleFocus(); blurIfMouseClick(event, ui.focus); });
  ui.loop.addEventListener('click', event => { if (state.active) { toggleLoop(false); show(); } blurIfMouseClick(event, ui.loop); });
  ui.speed.addEventListener('change', () => {
    if (state.active) {
      setSpeed(Number(ui.speed.value), false);
      show();
    }
    ui.speed.blur();
  });
  ui.volume.addEventListener('input', () => {
    if (!state.active) return;
    const val = Number(ui.volume.value);
    state.active.volume = val;
    state.active.muted = val === 0;
    if (val > 0) lastAudibleVolume = val;
    persistPlayback(true);
    show();
  });
  ui.volume.addEventListener('pointerup', () => ui.volume.blur());
  ui.seek.addEventListener('pointerdown', () => { state.scrubbing = true; });
  ui.seek.addEventListener('input', () => {
    if (!state.active || !Number.isFinite(state.active.duration)) return;
    try { state.active.currentTime = clamp(Number(ui.seek.value), 0, state.active.duration); } catch { /* Media may be replaced during a drag. */ }
    show();
  });
  ui.seek.addEventListener('pointermove', event => {
    const video = state.active;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) {
      ui.seekTip.classList.remove('show');
      return;
    }
    const rect = ui.seek.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    ui.seekTip.textContent = formatTime(ratio * video.duration);
    ui.seekTip.style.left = `${clamp(ratio * rect.width, 18, Math.max(18, rect.width - 18))}px`;
    ui.seekTip.classList.add('show');
  });
  ui.seek.addEventListener('pointerleave', () => ui.seekTip.classList.remove('show'));
  ui.bar.addEventListener('pointerenter', () => { state.hovering = true; show(); });
  ui.bar.addEventListener('pointerleave', () => { state.hovering = false; show(); });
  shadow.addEventListener('focusin', show);
  shadow.addEventListener('focusout', show);

  function applyExternalPrefs(saved) {
    const prev = prefs;
    prefs = sanitizePrefs(saved, DEFAULT_PREFS);
    if (prefs.volume > 0) lastAudibleVolume = prefs.volume;
    if (!prefs.enabled) {
      stop();
      return;
    }
    if (!state.started) {
      start();
      return;
    }
    if (state.active) {
      applySound();
      applyRate();
      state.active.loop = prefs.loop;
      if (prev.focus !== prefs.focus) applyFocus();
      sync();
    }
    if (prev.dialogs !== prefs.dialogs) schedule();
  }

  function start() {
    if (state.started || !prefs.enabled) return;
    state.started = true;
    state.events = new AbortController();
    const on = (target, type, listener, options = {}) =>
      target.addEventListener(type, listener, { ...options, signal: state.events.signal });

    state.intersection = new IntersectionObserver(entries => {
      for (const entry of entries) intersections.set(entry.target, entry.intersectionRatio);
      schedule();
    }, { threshold: [0, 0.08, 0.25, 0.5, 0.75, 1] });

    state.mutation = new MutationObserver(records => {
      if (state.lastHref !== location.href) {
        schedule();
        return;
      }
      if (!state.active && tracked.size === 0 && !hasPotentialContext()) return;
      if (records.some(record => !host.contains(record.target) && record.target !== host)) schedule();
    });
    state.mutation.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'role', 'src']
    });

    on(document, 'keydown', keydown, { capture: true });
    on(document, 'pointerdown', rememberGesture, { capture: true, passive: true });
    on(document, 'click', rememberGesture, { capture: true, passive: true });
    on(window, 'pointerup', () => {
      if (state.scrubbing) {
        state.scrubbing = false;
        ui.seek.blur();
      }
    }, { capture: true, passive: true });
    on(window, 'pointercancel', () => { state.scrubbing = false; }, { capture: true, passive: true });
    on(document, 'play', guardPlayback, { capture: true });
    on(document, 'playing', guardPlayback, { capture: true });
    on(document, 'pointermove', event => {
      if (!state.active) return;
      if (state.manualHidden) {
        if (event.clientY >= innerHeight - CONFIG.revealZone) wakeReveal();
        return;
      }
      const b = state.bounds;
      if (b && event.clientX >= b.left && event.clientX <= b.right && event.clientY >= b.top && event.clientY <= b.bottom) {
        show();
      }
    }, { passive: true });
    on(document, 'scroll', () => {
      if (!state.active && !hasPotentialContext()) return;
      layout();
      schedule();
    }, { capture: true, passive: true });
    on(window, 'resize', () => {
      if (!state.active && !hasPotentialContext()) return;
      layout();
      schedule();
    }, { passive: true });
    on(window, 'popstate', schedule);
    on(window, 'hashchange', schedule);
    on(document, 'visibilitychange', visibilityChanged);
    on(document, 'fullscreenchange', () => {
      // An earlier exit event can arrive while a new gesture's fullscreen request is pending.
      if (state.ownFullscreen && !state.pendingFullscreen && document.fullscreenElement !== state.ownFullscreen) {
        state.ownFullscreen.removeAttribute('data-rc-fullscreen');
        state.ownFullscreen = null;
      }
      layout();
      schedule();
      show();
    });

    discover();
  }

  function stop() {
    state.started = false;
    if (timers.save) {
      clearTimeout(timers.save);
      flushSave();
    }
    state.events?.abort();
    state.mutation?.disconnect();
    state.intersection?.disconnect();
    tracked.clear();
    intersections.clear();
    clearTimeout(timers.discovery);
    timers.discovery = 0;
    clearTimeout(timers.focusGrace);
    timers.focusGrace = 0;
    cancelAnimationFrame(timers.layoutFrame);
    timers.layoutFrame = 0;
    state.ownFullscreen?.removeAttribute('data-rc-fullscreen');
    state.ownFullscreen = null;
    state.pendingFullscreen = null;
    detach();
  }

  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', event => { if (event.persisted && prefs.enabled) start(); });

  try {
    chrome.storage?.onChanged?.addListener?.((changes, areaName) => {
      if (areaName !== 'local' || !changes[CONFIG.storageKey]) return;
      applyExternalPrefs(changes[CONFIG.storageKey].newValue);
    });
  } catch { /* Storage change listener optional in minimal shims. */ }

  try {
    chrome.storage.local.get(CONFIG.storageKey, result => {
      void chrome.runtime.lastError;
      prefs = sanitizePrefs(result?.[CONFIG.storageKey], DEFAULT_PREFS);
      if (prefs.volume > 0) lastAudibleVolume = prefs.volume;
      if (prefs.enabled) start();
    });
  } catch {
    start();
  }
})();
