(() => {
  'use strict';

  const { CONFIG, DEFAULT_PREFS, sanitizePrefs } = globalThis.__REEL_FOCUS__;

  const els = {
    version: document.getElementById('version'),
    body: document.getElementById('body'),
    enabled: document.getElementById('enabled'),
    speed: document.getElementById('speed'),
    seekStep: document.getElementById('seekStep'),
    idleDelay: document.getElementById('idleDelay'),
    loop: document.getElementById('loop'),
    autoAdvance: document.getElementById('autoAdvance'),
    focus: document.getElementById('focus'),
    dialogs: document.getElementById('dialogs'),
    osd: document.getElementById('osd'),
    debug: document.getElementById('debug')
  };

  els.speed.innerHTML = CONFIG.speeds.map(n => `<option value="${n}">${n}×</option>`).join('');
  try {
    els.version.textContent = `v${chrome.runtime.getManifest().version}`;
  } catch {
    els.version.textContent = '';
  }

  let prefs = { ...DEFAULT_PREFS };

  function render() {
    els.enabled.checked = prefs.enabled;
    els.body.classList.toggle('disabled', !prefs.enabled);
    els.speed.value = String(prefs.speed);
    els.seekStep.value = String(prefs.seekStep);
    els.idleDelay.value = String(prefs.idleDelay);
    els.loop.checked = prefs.loop;
    els.autoAdvance.checked = prefs.autoAdvance;
    els.focus.checked = prefs.focus;
    els.dialogs.checked = prefs.dialogs;
    els.osd.checked = prefs.osd;
    els.debug.checked = prefs.debug;
  }

  function persist(patch) {
    prefs = sanitizePrefs({ ...prefs, ...patch }, DEFAULT_PREFS);
    render();
    try {
      chrome.storage.local.set({ [CONFIG.storageKey]: prefs }, () => { void chrome.runtime.lastError; });
    } catch { /* Ignore storage errors. */ }
  }

  els.enabled.addEventListener('change', () => persist({ enabled: els.enabled.checked }));
  els.speed.addEventListener('change', () => persist({ speed: Number(els.speed.value) }));
  els.seekStep.addEventListener('change', () => persist({ seekStep: Number(els.seekStep.value) }));
  els.idleDelay.addEventListener('change', () => persist({ idleDelay: Number(els.idleDelay.value) }));
  els.loop.addEventListener('change', () => persist({ loop: els.loop.checked }));
  els.autoAdvance.addEventListener('change', () => persist({ autoAdvance: els.autoAdvance.checked }));
  els.focus.addEventListener('change', () => persist({ focus: els.focus.checked }));
  els.dialogs.addEventListener('change', () => persist({ dialogs: els.dialogs.checked }));
  els.osd.addEventListener('change', () => persist({ osd: els.osd.checked }));
  els.debug.addEventListener('change', () => persist({ debug: els.debug.checked }));

  try {
    chrome.storage.local.get(CONFIG.storageKey, result => {
      void chrome.runtime.lastError;
      prefs = sanitizePrefs(result?.[CONFIG.storageKey], DEFAULT_PREFS);
      render();
    });
    chrome.storage.onChanged?.addListener?.((changes, areaName) => {
      if (areaName !== 'local' || !changes[CONFIG.storageKey]) return;
      prefs = sanitizePrefs(changes[CONFIG.storageKey].newValue, DEFAULT_PREFS);
      render();
    });
  } catch {
    render();
  }
})();
