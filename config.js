(() => {
  'use strict';

  // INSTAGRAM ADAPTER & SHARED DEFAULTS: all page selectors, route rules, labels, and heuristics live here.
  const CONFIG = {
    selectors: {
      videos: 'video',
      dialogs: '[role="dialog"], dialog[open]',
      main: 'main, [role="main"]',
      hidden: '[hidden], [aria-hidden="true"]',
      typing: 'input:not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
      labeled: '[aria-label], svg title',
      title: 'svg title',
      clickable: 'button, [role="button"], a[href]',
      fileInput: 'input[type="file"]'
    },
    // Matches /reels/, /reels/<id>/, /reel/<id>/, /<username>/reels/, and /<username>/reel/<id>/
    reelRoute: /^(?:\/[^/]+)?\/reels?(?:\/|$)/,
    nextLabels: [
      'next', 'next reel', 'next video', 'next post', 'go forward',
      'siguiente', 'suivant', 'weiter', 'próximo', 'proximo', 'avanti', 'volgende',
      'sonraki', 'berikutnya', 'अगला', '次へ', '次の投稿', '다음', '下一个', '下一頁', 'далее', 'التالي'
    ],
    previousLabels: [
      'previous', 'prev', 'previous reel', 'previous video', 'previous post', 'go back', 'back',
      'anterior', 'atrás', 'précédent', 'precedent', 'retour', 'zurück', 'zurueck', 'indietro',
      'vorige', 'önceki', 'sebelumnya', 'पिछला', '前へ', '前の投稿', '戻る', '이전', '上一个', '上一頁', 'назад', 'السابق'
    ],
    ambiguousBack: ['back', 'go back', 'atrás', 'retour', 'indietro', '戻る', 'назад'],
    audioLabels: [
      'mute', 'unmute', 'sound', 'audio', 'volume',
      'silenciar', 'sonido', 'couper le son', 'activer le son', 'son',
      'stumm', 'ton', 'lautstärke', 'mudo', 'som', 'áudio', 'disattiva audio', 'attiva audio',
      'ses', 'sessiz', 'suara', 'bisu', 'आवाज़', 'म्यूट', 'ミュート', '音声', '음소거', '소리', '静音', '聲音', 'звук', 'كتم', 'الصوت'
    ],
    source: video => video.getAttribute('src') || video.currentSrc || '',
    debug: false,
    frame: video => video.parentElement || video,
    scope(video) {
      return video.closest(this.selectors.dialogs) || video.closest(this.selectors.main) || document.body;
    },
    navigationRegion(scope) {
      if (!scope.matches(this.selectors.dialogs)) return scope;
      for (let i = 0; i < 3 && scope.parentElement && scope.parentElement !== document.body; i++) {
        scope = scope.parentElement;
      }
      return scope;
    },
    scrollable: node => node.scrollHeight > node.clientHeight + 8 && /auto|scroll/.test(getComputedStyle(node).overflowY),
    isPlaybackDialog(dialog) {
      return !!dialog && !dialog.querySelector(this.selectors.fileInput);
    },
    // Video dialogs include Saved overlays, even when Instagram keeps the Saved or /p/ URL.
    eligible(video, allowDialogs = true) {
      if (this.reelRoute.test(location.pathname)) return true;
      if (!allowDialogs) return false;
      const dialog = video.closest(this.selectors.dialogs);
      return this.isPlaybackDialog(dialog);
    },
    speeds: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5],
    seekSteps: [3, 5, 10],
    idleDelays: [1500, 2500, 4000, 0],
    discoveryDelay: 90,
    idleDelay: 2500,
    navigationDelay: 300,
    minArea: 400,
    minVisibleRatio: 0.08,
    activeBias: 1.03,
    maxBarWidth: 640,
    compactWidth: 480,
    barHeight: 128,
    compactBarHeight: 162,
    revealZone: 80,
    gestureDelay: 750,
    ownChangeDelay: 250,
    focusGraceDelay: 650,
    osdDelay: 900,
    frameStep: 1 / 30,
    navigationVerticalTolerance: 0.4,
    storageKey: 'reelFocusPreferences'
  };

  const DEFAULT_PREFS = Object.freeze({
    enabled: true,
    volume: 1,
    muted: false,
    speed: 1,
    loop: true,
    autoAdvance: false,
    focus: false,
    dialogs: true,
    seekStep: 5,
    idleDelay: 2500,
    osd: true,
    debug: false
  });

  const ICON_PATHS = {
    play: '<path d="m9 5 11 7-11 7z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    volume: '<path d="m11 4-6 5H2v6h3l6 5zM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
    muted: '<path d="m11 4-6 5H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
    loop: '<path d="m17 2 4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3"/>',
    focus: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
    pip: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="11" y="11" width="8" height="6" rx="1" fill="currentColor" stroke="none"/>',
    expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    collapse: '<path d="M3 8h5V3m13 5h-5V3M8 21v-5H3m13 5v-5h5"/>',
    rotateLeft: '<path d="M3 9V3m0 6h6M3 9a9 9 0 1 1 1 9"/>',
    rotateRight: '<path d="M21 9V3m0 6h-6m6 0a9 9 0 1 0-1 9"/>',
    hide: '<path d="m6 5 6 6 6-6M6 13l6 6 6-6"/>',
    reveal: '<path d="m6 15 6-6 6 6"/>'
  };

  const CODE_KEY_MAP = {
    KeyK: 'k',
    KeyM: 'm',
    KeyF: 'f',
    KeyC: 'c',
    KeyH: 'h',
    KeyL: 'l',
    KeyP: 'p',
    BracketLeft: '[',
    BracketRight: ']',
    Digit0: '0',
    Comma: ',',
    Period: '.'
  };

  const LATIN_WORD = /^[\p{Script=Latin}\p{N}\s]+$/u;

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function formatTime(n) {
    return Number.isFinite(n) ? `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}` : '—:—';
  }

  function matchesLabel(label, words) {
    if (!label) return false;
    const normalized = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!normalized) return false;
    const padded = ` ${normalized} `;
    return words.some(word => {
      const target = word.toLowerCase().trim();
      if (!target) return false;
      if (LATIN_WORD.test(target)) return padded.includes(` ${target} `);
      return normalized.includes(target);
    });
  }

  function sanitizePrefs(saved, base = DEFAULT_PREFS) {
    const next = { ...base };
    if (!saved || typeof saved !== 'object') return next;
    if (Number.isFinite(saved.volume) && saved.volume >= 0 && saved.volume <= 1) next.volume = saved.volume;
    if (CONFIG.speeds.includes(saved.speed)) next.speed = saved.speed;
    if (CONFIG.seekSteps.includes(saved.seekStep)) next.seekStep = saved.seekStep;
    if (CONFIG.idleDelays.includes(saved.idleDelay)) next.idleDelay = saved.idleDelay;
    for (const key of ['enabled', 'muted', 'loop', 'autoAdvance', 'focus', 'dialogs', 'osd', 'debug']) {
      if (typeof saved[key] === 'boolean') next[key] = saved[key];
    }
    return next;
  }

  function computeNormalRotationScale(boundsWidth, boundsHeight, boxWidth, boxHeight, videoWidth, videoHeight) {
    let renderedWidth = Math.max(1, boxWidth);
    let renderedHeight = Math.max(1, boxHeight);
    if (videoWidth > 0 && videoHeight > 0 && boxWidth > 0 && boxHeight > 0) {
      const ratio = videoWidth / videoHeight;
      renderedWidth = Math.min(boxWidth, boxHeight * ratio);
      renderedHeight = Math.min(boxHeight, boxWidth / ratio);
    }
    return Math.min(boundsWidth / Math.max(1, renderedHeight), boundsHeight / Math.max(1, renderedWidth));
  }

  function resolveShortcutKey(event) {
    const raw = event.key;
    if (raw === ' ' || raw === '<' || raw === '>') return raw;
    const lower = raw.toLowerCase();
    if (['k', 'm', 'f', 'escape', 'c', 'h', 'l', 'p', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', '[', ']', '0', ',', '.'].includes(lower)) {
      return lower;
    }
    const mapped = CODE_KEY_MAP[event.code];
    if (!mapped) return '';
    if (event.shiftKey && mapped === ',') return '<';
    if (event.shiftKey && mapped === '.') return '>';
    return mapped;
  }

  globalThis.__REEL_FOCUS__ = {
    CONFIG,
    DEFAULT_PREFS,
    ICON_PATHS,
    clamp,
    formatTime,
    matchesLabel,
    sanitizePrefs,
    computeNormalRotationScale,
    resolveShortcutKey
  };
})();
