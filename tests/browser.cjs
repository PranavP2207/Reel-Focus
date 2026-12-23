/* Development check only. The extension itself has no dependencies or build step.
   Requires Node, Playwright, and Chromium; no Instagram account or network access. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const extension = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-focus-check-'));
const fixture = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;background:#15151c;color:white;font:16px system-ui}
  nav{position:fixed;inset:0 auto 0 0;width:120px;padding:24px;background:#24232e}
  main{margin-left:120px;height:100vh;overflow:auto;scroll-snap-type:y mandatory}
  article{height:100vh;display:flex;justify-content:center;align-items:center;gap:24px;scroll-snap-align:start}
  .media{width:360px;height:640px;position:relative;transform:translateZ(0)}video{display:block;width:100%;height:100%;object-fit:contain}
  aside{width:220px}.backdrop{position:fixed;inset:0;background:#000c;display:grid;place-items:center}
  [role=dialog]{display:flex;gap:24px;background:#24232e;padding:24px}button,input{font:inherit}
  .next{position:absolute;right:16px;top:50%}.previous{position:absolute;left:140px;top:50%}
</style></head><body><nav>Instagram<br><input id="typing" aria-label="Search"></nav><main id="feed">
${[1, 2, 3].map(n => `<article><div class="media"><video id="reel${n}" src="/fixture.webm" muted playsinline preload="auto"></video></div><aside><h2>Reel ${n}</h2><p>Comments and native controls</p><button aria-label="Like">♡ Like</button><div id="editor${n}" contenteditable="true"><span>Write a comment</span></div></aside></article>`).join('')}
</main><script>window.siteClicks=0;window.siteKeys=0;document.querySelector('main').addEventListener('click',()=>siteClicks++);document.addEventListener('keydown',()=>siteKeys++);</script></body></html>`;

(async () => {
  const media = fs.readFileSync(path.join(__dirname, 'fixture.webm'));
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const launchOptions = {
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, '--enable-unsafe-extension-debugging', '--no-sandbox']
  };
  if (executablePath) launchOptions.executablePath = executablePath;
  else launchOptions.channel = 'chromium';

  const context = await chromium.launchPersistentContext(path.join(temporary, 'profile'), launchOptions);
  try {
    const scripts = manifest.content_scripts[0].js.map(file => fs.readFileSync(path.join(extension, file), 'utf8'));
    const styles = manifest.content_scripts[0].css.map(file => fs.readFileSync(path.join(extension, file), 'utf8'));

    // Recent Chromium versions load unpacked extensions through the debugging protocol.
    const browserSession = await context.browser().newBrowserCDPSession();
    let nativeExtension = true;
    let extensionId = '';
    try {
      const loaded = await browserSession.send('Extensions.loadUnpacked', { path: extension });
      extensionId = loaded?.id || '';
    } catch (error) {
      if (!error.message.includes('disabled by the administrator') && !error.message.includes('wasn\'t found')) throw error;
      nativeExtension = false;
      console.log('NOTE Chromium could not load unpacked extension via CDP; using a local chrome.storage adapter for content-script checks.');
      await context.addInitScript(({ scripts: jsList, styles: cssList }) => {
        if (location.origin !== 'https://www.instagram.com') return;
        const listeners = [];
        window.chrome = window.chrome || {};
        chrome.runtime = { lastError: undefined, getManifest: () => ({ version: '1.2.0' }) };
        chrome.storage = {
          onChanged: { addListener(fn) { listeners.push(fn); } },
          local: {
            get(key, callback) { queueMicrotask(() => callback(JSON.parse(localStorage.getItem('fixturePreferences') || '{}'))); },
            set(value, callback) {
              const prev = JSON.parse(localStorage.getItem('fixturePreferences') || '{}');
              localStorage.setItem('fixturePreferences', JSON.stringify(value));
              queueMicrotask(() => {
                callback?.();
                const changes = {};
                for (const k of Object.keys(value)) changes[k] = { oldValue: prev[k], newValue: value[k] };
                for (const fn of listeners) fn(changes, 'local');
              });
            }
          }
        };
        document.addEventListener('DOMContentLoaded', () => {
          for (const css of cssList) {
            const style = document.createElement('style');
            style.textContent = css;
            document.head.append(style);
          }
          for (const js of jsList) (0, eval)(js);
        }, { once: true });
      }, { scripts, styles });
    }
    await browserSession.detach();

    // Intercept the origin locally so the real manifest and isolated-world scripts are exercised.
    await context.route('https://www.instagram.com/**', route => {
      if (new URL(route.request().url()).pathname === '/fixture.webm') {
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '');
        if (range) {
          const start = Number(range[1]);
          const end = range[2] ? Math.min(Number(range[2]), media.length - 1) : media.length - 1;
          return route.fulfill({
            status: 206,
            contentType: 'video/webm',
            headers: {
              'Accept-Ranges': 'bytes',
              'Content-Range': `bytes ${start}-${end}/${media.length}`
            },
            body: media.subarray(start, end + 1)
          });
        }
        return route.fulfill({ contentType: 'video/webm', headers: { 'Accept-Ranges': 'bytes' }, body: media });
      }
      return route.fulfill({ contentType: 'text/html', body: fixture });
    });

    const page = await context.newPage();
    const pageCdp = await context.newCDPSession(page);
    const contextIds = new Set();
    pageCdp.on('Runtime.executionContextCreated', ({ context: ctx }) => contextIds.add(ctx.id));
    pageCdp.on('Runtime.executionContextDestroyed', ({ executionContextId }) => contextIds.delete(executionContextId));
    pageCdp.on('Runtime.executionContextsCleared', () => contextIds.clear());
    await pageCdp.send('Runtime.enable');
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const controls = page.locator('[data-rc-host]');
    const ready = () => controls.locator('#seek').waitFor({ state: 'visible', timeout: 8000 });
    const wait = fn => page.waitForFunction(fn, null, { timeout: 8000 }).catch(async error => {
      console.error('Failure state:', await page.evaluate(() => ({
        videos: [...document.querySelectorAll('video')].map(v => ({
          id: v.id, time: v.currentTime, duration: v.duration, paused: v.paused,
          speed: v.playbackRate, volume: v.volume, muted: v.muted, loop: v.loop,
          ready: v.readyState, angle: v.style.getPropertyValue('--rc-angle')
        })),
        focused: document.activeElement?.outerHTML.slice(0, 120),
        full: document.fullscreenElement?.tagName,
        focus: document.documentElement.classList.contains('rc-focus'),
        nativeKeys: window.siteKeys,
        uiTime: document.querySelector('[data-rc-host]')?.shadowRoot.getElementById('time').textContent
      })));
      console.error('Page errors:', errors);
      throw error;
    });

    await page.goto('https://www.instagram.com/reels/');
    await ready().catch(async error => {
      console.error('Fixture state:', await page.evaluate(() => ({
        url: location.href,
        videos: document.querySelectorAll('video').length,
        hosts: document.querySelectorAll('[data-rc-host]').length
      })));
      console.error('Page errors:', errors);
      throw error;
    });
    await wait(() => document.getElementById('reel1').duration === 12);
    assert.equal(await controls.count(), 1);
    assert.equal(await controls.evaluate(host => host.parentElement.id), 'feed');
    assert.equal(await controls.locator('#seek').isEnabled(), true);
    assert.equal(await controls.locator('#volume').isVisible(), true, 'Portrait reels must retain the volume slider');
    await wait(() => !document.getElementById('reel1').muted && document.getElementById('reel1').volume === 1);
    if (process.env.SCREENSHOT_PATH) await page.screenshot({ path: process.env.SCREENSHOT_PATH });

    await controls.locator('#play').click();
    await wait(() => !document.getElementById('reel1').paused);
    await controls.locator('#play').click();
    await wait(() => document.getElementById('reel1').paused);
    assert.equal(await page.evaluate(() => siteClicks), 0, 'Overlay clicks must not reach Instagram');

    // Clicking a button on the control bar must NOT trap focus and block auto-hide.
    await page.mouse.move(1250, 880);
    await wait(() => document.querySelector('[data-rc-host]').shadowRoot.getElementById('bar').classList.contains('idle'));
    await page.mouse.move(580, 250);
    await wait(() => !document.querySelector('[data-rc-host]').shadowRoot.getElementById('bar').classList.contains('idle'));
    console.log('PASS auto-hide works immediately after clicking toolbar buttons');

    // Exercise hidden/visible logic reliably across headless and headed Chromium.
    let backgroundPage;
    const visibility = async hidden => {
      if (nativeExtension) {
        backgroundPage ||= await context.newPage();
        await (hidden ? backgroundPage : page).bringToFront();
        const changed = await page.waitForFunction(expected => document.hidden === expected, hidden, { timeout: 300 }).then(() => true, () => false);
        if (changed) return;
        const expr = `(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: ${hidden} });
          Object.defineProperty(document, 'visibilityState', { configurable: true, value: ${hidden ? "'hidden'" : "'visible'"} });
        })()`;
        for (const contextId of [...contextIds]) {
          await pageCdp.send('Runtime.evaluate', { contextId, expression: expr }).catch(() => {});
        }
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      } else {
        await page.evaluate(hidden => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
          Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' });
          document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);
      }
    };
    const forcePlay = () => page.evaluate(async () => { try { await document.getElementById('reel1').play(); } catch {} });
    await visibility(true);
    await forcePlay();
    await wait(() => document.getElementById('reel1').paused);
    await visibility(false);
    await forcePlay();
    await wait(() => document.getElementById('reel1').paused);
    await controls.locator('#play').click();
    await wait(() => !document.getElementById('reel1').paused);
    await visibility(true);
    await wait(() => document.getElementById('reel1').paused);
    await forcePlay();
    await wait(() => document.getElementById('reel1').paused);
    await visibility(false);
    await wait(() => !document.getElementById('reel1').paused);
    await page.evaluate(() => {
      const video = document.getElementById('reel1');
      window.nativeVideoClick = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
      video.addEventListener('click', nativeVideoClick);
    });
    await page.locator('#reel1').click({ position: { x: 20, y: 20 } });
    await wait(() => document.getElementById('reel1').paused);
    await forcePlay();
    await wait(() => document.getElementById('reel1').paused);
    await visibility(true); await visibility(false); await forcePlay();
    await wait(() => document.getElementById('reel1').paused);
    await page.evaluate(() => document.getElementById('reel1').removeEventListener('click', nativeVideoClick));
    console.log('PASS user pause, native-click pause, blocked site auto-resume, hidden pause, conditional visible resume');

    // Programmatic site changes must not overwrite the user's sound or speed preferences.
    await page.evaluate(() => { const v = document.getElementById('reel1'); v.muted = true; v.volume = 0.1; });
    await wait(() => !document.getElementById('reel1').muted && document.getElementById('reel1').volume === 1);
    await controls.locator('#mute').click();
    await wait(() => document.getElementById('reel1').muted);
    await page.evaluate(() => { document.getElementById('reel1').muted = false; });
    await wait(() => document.getElementById('reel1').muted);
    await controls.locator('#mute').click();
    await wait(() => !document.getElementById('reel1').muted);

    // Dragging volume to 0 then unmuting must restore an audible volume.
    await controls.locator('#volume').evaluate(input => { input.value = 0.42; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(() => Math.abs(document.getElementById('reel1').volume - 0.42) < 0.01);
    await controls.locator('#volume').evaluate(input => { input.value = 0; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(() => document.getElementById('reel1').muted && document.getElementById('reel1').volume === 0);
    await controls.locator('#mute').click();
    await wait(() => !document.getElementById('reel1').muted && Math.abs(document.getElementById('reel1').volume - 0.42) < 0.01);
    await controls.locator('#volume').evaluate(input => { input.value = 1; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(() => document.getElementById('reel1').volume === 1);

    // Native mute intent works for English and localized labels (e.g., Spanish).
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.id = 'nativeMute'; button.setAttribute('aria-label', 'Silenciar audio'); button.textContent = 'Mute';
      button.onclick = () => { const v = document.getElementById('reel1'); v.muted = !v.muted; };
      document.querySelector('aside').append(button);
    });
    await page.locator('#nativeMute').click();
    await wait(() => document.getElementById('reel1').muted);
    await page.locator('#nativeMute').click();
    await wait(() => !document.getElementById('reel1').muted);
    await page.evaluate(() => document.getElementById('nativeMute').remove());

    // Programmatic playbackRate reset must revert to saved speed.
    await controls.locator('#speed').selectOption('1.5');
    await wait(() => document.getElementById('reel1').playbackRate === 1.5);
    await page.evaluate(() => { document.getElementById('reel1').playbackRate = 1; });
    await wait(() => document.getElementById('reel1').playbackRate === 1.5);
    await controls.locator('#speed').selectOption('1');
    console.log('PASS sound/rate preference-wins, unmute-from-zero restore, localized native mute intent');

    // Reject audible playback once to verify temporary mute and first-gesture recovery.
    const evalAllContexts = async expr => {
      if (nativeExtension) {
        for (const contextId of [...contextIds]) {
          await pageCdp.send('Runtime.evaluate', { contextId, expression: expr }).catch(() => {});
        }
      } else {
        await page.evaluate(expr);
      }
    };
    await evalAllContexts(`(() => {
      const v = document.getElementById('reel1');
      if (!v) return;
      globalThis.fixtureAllowSound = false;
      globalThis.fixtureOriginalPlay = v.play;
      v.play = function () {
        if (!this.muted && !globalThis.fixtureAllowSound) return Promise.reject(new DOMException('Test autoplay policy', 'NotAllowedError'));
        return globalThis.fixtureOriginalPlay.call(this);
      };
    })()`);
    await controls.locator('#play').click();
    await wait(() => !document.getElementById('reel1').paused && document.getElementById('reel1').muted);
    await controls.locator('#speed').evaluate(select => { select.value = '1.25'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await evalAllContexts(`globalThis.fixtureAllowSound = true;`);
    await page.keyboard.press('Shift');
    await wait(() => !document.getElementById('reel1').muted && !document.getElementById('reel1').paused);
    await evalAllContexts(`(() => { const v = document.getElementById('reel1'); if (v && globalThis.fixtureOriginalPlay) v.play = globalThis.fixtureOriginalPlay; })()`);
    await controls.locator('#play').click();
    await controls.locator('#speed').selectOption('1');
    console.log('PASS muted autoplay fallback, sound preference preserved, first real gesture unmutes');

    // Rotation in normal view.
    await controls.locator('#rotateRight').click();
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-angle') === '90deg');
    assert.equal(await controls.evaluate(host => getComputedStyle(host).transform), 'none');
    await controls.locator('#rotateLeft').click();
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-angle') === '0deg');
    await page.keyboard.press('[');
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-angle') === '270deg');
    await page.keyboard.press('0');
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-angle') === '0deg');
    await page.keyboard.press(']');
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-angle') === '90deg');
    await page.evaluate(() => { document.getElementById('reel1').src = '/fixture.webm?new-reel'; });
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-angle') === '0deg' && document.getElementById('reel1').duration === 12);
    await page.evaluate(() => document.getElementById('reel1').play());
    await wait(() => !document.getElementById('reel1').paused);
    await controls.locator('#play').click();
    console.log('PASS both rotation buttons, [ ] 0, fit scale, stationary control bar');

    // Seeking, hover tooltip, frame stepping, OSD, and shortcuts after slider/select interaction.
    await controls.locator('#seek').hover();
    await wait(() => document.querySelector('[data-rc-host]').shadowRoot.getElementById('seekTip').classList.contains('show'));
    await controls.locator('#seek').click();
    // Shortcuts must work right after clicking #seek (no typing-guard trap!).
    await page.keyboard.press('m');
    await wait(() => document.getElementById('reel1').muted);
    await wait(() => document.querySelector('[data-rc-host]').shadowRoot.getElementById('osd').textContent === 'Muted');
    await page.keyboard.press('m');
    await wait(() => !document.getElementById('reel1').muted);

    await page.evaluate(() => { document.getElementById('reel1').currentTime = 0; });
    await page.keyboard.press('ArrowRight');
    await wait(() => document.getElementById('reel1').currentTime >= 5);
    await page.keyboard.press('ArrowLeft');
    await wait(() => document.getElementById('reel1').currentTime < 1);
    const beforeFrame = await page.evaluate(() => document.getElementById('reel1').currentTime);
    await page.keyboard.press('.');
    await page.waitForFunction(prev => document.getElementById('reel1').currentTime > prev, beforeFrame, { timeout: 8000 });
    await page.keyboard.press(',');
    await controls.locator('#seek').evaluate(input => { input.value = 7; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(() => document.getElementById('reel1').currentTime === 7);
    await controls.locator('#speed').selectOption('1.5');
    // Shortcuts must work right after changing #speed too!
    await page.keyboard.press('>');
    await wait(() => document.getElementById('reel1').playbackRate === 1.75);
    await page.keyboard.press('<');
    await wait(() => document.getElementById('reel1').playbackRate === 1.5);
    await controls.locator('#volume').evaluate(input => { input.value = 0.35; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await controls.locator('#loop').click();
    await wait(() => {
      const v = document.getElementById('reel1');
      return v.playbackRate === 1.5 && v.volume === 0.35 && !v.muted && !v.loop;
    });
    console.log('PASS seeking, seek tooltip, frame stepping, OSD, shortcuts work after slider/select interaction');

    // Typing guards + non-Latin layout fallback.
    await page.locator('#typing').focus();
    await page.keyboard.type('kfmcl<>[]0,.p');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('rc-focus')), false);
    assert.equal(await page.evaluate(() => document.getElementById('reel1').paused), true);
    assert.equal(await page.locator('#reel1').evaluate(v => v.style.getPropertyValue('--rc-angle')), '0deg');
    await page.locator('#editor1').focus();
    await page.keyboard.type('fc');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('rc-focus')), false);
    await page.locator('#reel1').click({ position: { x: 20, y: 20 } });
    // Non-Latin layout key (e.g., Cyrillic 'ь' on KeyM) still toggles mute via event.code fallback.
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ь', code: 'KeyM', bubbles: true, cancelable: true }));
    });
    await wait(() => document.getElementById('reel1').muted);
    await page.keyboard.press('m');
    await wait(() => !document.getElementById('reel1').muted);
    console.log('PASS typing guards and non-Latin layout shortcut fallback');

    // Focus mode, Focus video click-to-toggle, rotated Focus full-viewport fit, wrapper fullscreen.
    await controls.locator('#focus').click();
    await wait(() => document.documentElement.classList.contains('rc-focus'));
    assert.equal(await page.locator('nav').evaluate(el => getComputedStyle(el).visibility), 'hidden');
    assert.equal(await page.locator('#reel1').evaluate(el => getComputedStyle(el).position), 'fixed');

    // Clicking the focused video toggles playback even when Instagram's sibling overlay is hidden.
    assert.equal(await page.evaluate(() => document.getElementById('reel1').paused), true);
    await page.locator('#reel1').click({ position: { x: 640, y: 300 } });
    await wait(() => !document.getElementById('reel1').paused);
    await page.locator('#reel1').click({ position: { x: 640, y: 300 } });
    await wait(() => document.getElementById('reel1').paused);

    await page.evaluate(() => {
      window.focusBreaks = [];
      window.focusMonitor = new MutationObserver(records => {
        for (const r of records) if (!(r.oldValue || '').split(' ').includes('rc-focus')) focusBreaks.push(r.oldValue);
      });
      focusMonitor.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    });
    await page.keyboard.press(']');
    await wait(() => document.getElementById('reel1').hasAttribute('data-rc-quarter-turn'));
    await page.setViewportSize({ width: 1000, height: 700 });
    await wait(() => document.getElementById('reel1').style.getPropertyValue('--rc-vw') === '1000px');
    // Rotated focus video must fill the 1000x700 viewport (not shrink down by 0.7).
    const rotatedRect = await page.locator('#reel1').evaluate(v => {
      const r = v.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, vw: document.documentElement.clientWidth, vh: document.documentElement.clientHeight };
    });
    assert.ok(rotatedRect.left >= -1 && rotatedRect.top >= -1, 'Rotated focus video must not clip top/left');
    assert.ok(Math.abs(rotatedRect.width - rotatedRect.vw) <= 2, `Rotated focus video width (${rotatedRect.width}) must fill viewport (${rotatedRect.vw})`);
    assert.ok(Math.abs(rotatedRect.height - rotatedRect.vh) <= 2, `Rotated focus video height (${rotatedRect.height}) must fill viewport (${rotatedRect.vh})`);

    await page.setViewportSize({ width: 1280, height: 900 });
    await controls.locator('#fullscreen').click();
    await wait(() => document.fullscreenElement?.id === 'feed');
    assert.equal(await controls.evaluate(host => document.fullscreenElement.contains(host)), true);
    assert.equal(await page.locator('#reel1').evaluate(v => v.parentElement.className), 'media');
    await page.keyboard.press('f');
    await wait(() => !document.fullscreenElement);
    await page.keyboard.press('f');
    await wait(() => !!document.fullscreenElement);
    await page.keyboard.press('ArrowDown');
    await wait(() => document.querySelector('video[data-rc-video]')?.id === 'reel2');
    await wait(() => document.getElementById('reel2').style.getPropertyValue('--rc-angle') === '0deg');
    await page.evaluate(() => document.getElementById('reel2').play());
    await wait(() => !document.getElementById('reel2').paused);
    assert.equal(await page.locator('#reel2').evaluate(v => v.playbackRate), 1.5);
    await page.waitForTimeout(350);
    await page.keyboard.press('ArrowUp');
    await wait(() => document.querySelector('video[data-rc-video]')?.id === 'reel1');
    assert.equal(await page.locator('#reel1').evaluate(v => v.style.getPropertyValue('--rc-angle')), '0deg', 'Rotation resets per reel');
    assert.deepEqual(await page.evaluate(() => focusBreaks), [], 'Navigation must never clear/re-add focus mode');
    await page.evaluate(() => focusMonitor.disconnect());
    await page.keyboard.press('Escape');
    await wait(() => !document.fullscreenElement);
    console.log('PASS focus click-to-toggle, full-viewport rotated focus, wrapper fullscreen, F/Esc, navigation');

    await page.waitForTimeout(250);
    await page.reload();
    await ready();
    await wait(() => document.documentElement.classList.contains('rc-focus'));
    await wait(() => {
      const v = document.getElementById('reel1');
      return v.volume === 0.35 && !v.muted && v.playbackRate === 1.5 && !v.loop;
    });
    await controls.locator('#focus').click();
    await wait(() => !document.documentElement.classList.contains('rc-focus'));
    assert.equal(await page.locator('nav').evaluate(el => getComputedStyle(el).visibility), 'visible');
    assert.equal(await page.locator('#reel1').evaluate(el => getComputedStyle(el).position), 'static');
    await page.mouse.move(1250, 880);
    await wait(() => document.querySelector('[data-rc-host]').shadowRoot.getElementById('bar').classList.contains('idle'));
    await page.mouse.move(580, 250);
    await wait(() => !document.querySelector('[data-rc-host]').shadowRoot.getElementById('bar').classList.contains('idle'));
    console.log(`PASS ${nativeExtension ? 'chrome.storage' : 'storage-adapter'} persistence, focus restoration, auto-hide`);

    // Helper to update preferences via the real extension popup (native) or storage shim (fallback).
    let popupPage = null;
    async function setPrefViaPopup(patch) {
      if (nativeExtension && extensionId) {
        if (!popupPage) {
          popupPage = await context.newPage();
          popupPage.on('pageerror', error => errors.push(`popup: ${error.message}`));
          await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
          await popupPage.waitForSelector('#speed');
          assert.equal(await popupPage.locator('#speed option').count(), 9);
        }
        await popupPage.evaluate(p => {
          for (const [key, val] of Object.entries(p)) {
            const el = document.getElementById(key);
            if (!el) continue;
            if (el.type === 'checkbox') el.checked = val;
            else el.value = String(val);
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }, patch);
        await page.bringToFront();
      } else {
        await page.evaluate(p => {
          chrome.storage.local.get('reelFocusPreferences', res => {
            const next = { ...(res?.reelFocusPreferences || {}), ...p };
            chrome.storage.local.set({ reelFocusPreferences: next });
          });
        }, patch);
      }
    }

    // Auto-advance when loop is off and video ends (driven via live popup/storage sync).
    await setPrefViaPopup({ autoAdvance: true, loop: false });
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      const v = document.getElementById('reel1');
      v.dispatchEvent(new Event('ended'));
    });
    await wait(() => document.getElementById('reel2').getBoundingClientRect().top >= -50 && document.getElementById('reel2').getBoundingClientRect().top < 300);
    await page.waitForTimeout(350);
    await page.keyboard.press('ArrowUp');
    await wait(() => document.getElementById('reel1').getBoundingClientRect().top >= -50 && document.getElementById('reel1').getBoundingClientRect().top < 300);
    await setPrefViaPopup({ autoAdvance: false });
    await page.waitForTimeout(150);
    console.log('PASS auto-advance when loop is off + live popup/storage sync');

    // Sticky manual hide checks.
    async function checkManualHide() {
      const hidden = () => controls.locator('#bar').evaluate(bar => bar.classList.contains('manual-hidden') && bar.inert && getComputedStyle(bar).pointerEvents === 'none');
      const assertHidden = async () => {
        assert.equal(await hidden(), true, 'Manual hiding must survive automatic show requests');
        assert.equal(await controls.locator('#reveal').isVisible(), true);
      };
      assert.equal(await controls.locator('#hide').getAttribute('aria-label'), 'Hide controls (H)');
      await controls.locator('#hide').click();
      await assertHidden();
      await page.mouse.move(580, 250);
      await controls.locator('#mute').evaluate(button => button.focus());
      assert.equal(await controls.locator('#mute').evaluate(button => button.getRootNode().activeElement === button), false, 'Hidden panel must be inert');
      await controls.locator('#bar').dispatchEvent('focusin');
      await controls.locator('#reveal').focus();
      await assertHidden();
      await page.locator('#typing').focus();
      await page.keyboard.press('h');
      await assertHidden();
      await page.locator('#editor1').focus();
      await page.keyboard.press('h');
      await assertHidden();
      await page.mouse.move(640, 889);
      await visibility(true); await visibility(false);
      await wait(() => document.querySelector('[data-rc-host]').shadowRoot.getElementById('reveal').classList.contains('dim'));
      await wait(() => Number(getComputedStyle(document.querySelector('[data-rc-host]').shadowRoot.getElementById('reveal')).opacity) <= 0.21);
      await assertHidden();
      await page.mouse.move(640, 821);
      await wait(() => getComputedStyle(document.querySelector('[data-rc-host]').shadowRoot.getElementById('reveal')).opacity === '1');
      await assertHidden();
      assert.deepEqual(await controls.locator('#reveal').evaluate(button => {
        const r = button.getBoundingClientRect(); return [r.width, r.height, r.left + r.width / 2, innerHeight - r.bottom];
      }), [36, 14, 640, 4]);

      const frozenSeek = await controls.locator('#seek').inputValue();
      const frozenTime = await controls.locator('#time').textContent();
      await page.evaluate(() => {
        const video = document.getElementById('reel1');
        window.hiddenVideoClick = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
        video.addEventListener('click', hiddenVideoClick);
      });
      await page.locator('#reel1').click({ position: { x: 20, y: 20 } });
      await wait(() => !document.getElementById('reel1').paused && document.getElementById('reel1').currentTime > 0.3);
      await assertHidden();
      assert.equal(await controls.locator('#seek').inputValue(), frozenSeek, 'Hidden seek slider must stop updating');
      assert.equal(await controls.locator('#time').textContent(), frozenTime, 'Hidden time label must stop updating');
      assert.equal(await controls.locator('#progress').evaluate(line => Number(line.style.transform.match(/scaleX\(([^)]+)\)/)[1]) > 0), true);
      assert.equal(await page.evaluate(() => document.elementFromPoint(500, innerHeight - 1)?.hasAttribute('data-rc-host')), false, 'Progress line must not intercept clicks');
      await page.locator('#reel1').click({ position: { x: 20, y: 20 } });
      await wait(() => document.getElementById('reel1').paused);
      await page.evaluate(() => document.getElementById('reel1').removeEventListener('click', hiddenVideoClick));

      await controls.locator('#reveal').click();
      assert.equal(await hidden(), false);
      assert.equal(await controls.locator('#reveal').isVisible(), false);
      await page.keyboard.press('h');
      await assertHidden();
      await page.keyboard.press('H');
      assert.equal(await hidden(), false, 'H must reveal as well as hide');
      await page.keyboard.press('h');

      await page.keyboard.press('k');
      await wait(() => !document.getElementById('reel1').paused);
      await page.keyboard.press('Space');
      await wait(() => document.getElementById('reel1').paused);
      await page.keyboard.press('c');
      await wait(() => document.documentElement.classList.contains('rc-focus'));
      await page.keyboard.press('f');
      await wait(() => document.fullscreenElement?.id === 'feed');
      assert.equal(await controls.locator('#reveal').evaluate(button => document.fullscreenElement.contains(button.getRootNode().host)), true);
      await assertHidden();
      await page.keyboard.press('f');
      await wait(() => !document.fullscreenElement);
      await page.keyboard.press('c');
      await wait(() => !document.documentElement.classList.contains('rc-focus'));
      await assertHidden();

      await page.reload();
      await ready();
      assert.equal(await hidden(), false, 'Reload must reset manualHidden');
      console.log('PASS sticky hide, handle fade/placement, progress-only updates, hidden shortcuts, reload reset');
    }
    await checkManualHide();

    // Saved dialog: playback, focus, SVG-title/localized navigation, keyboard fallback, photo-post grace release, upload-dialog ignore.
    await page.evaluate(() => {
      history.pushState({}, '', '/tester/saved/all-posts/');
      const backdrop = document.createElement('div');
      backdrop.className = 'backdrop';
      backdrop.innerHTML = '<div role="dialog" aria-modal="true"><div class="media"><video id="savedReel" src="/fixture.webm" muted playsinline></video></div><aside>Saved reel comments</aside></div><button class="previous" disabled><svg width="24" height="24"><title>Anterior</title></svg></button><button class="next" aria-label="Siguiente">Next</button>';
      window.savedIndex = 0;
      window.moveSaved = direction => {
        if (savedIndex + direction < 0) return;
        savedIndex += direction;
        const frame = backdrop.querySelector('.media'); frame.querySelector('video')?.remove();
        setTimeout(() => {
          const video = document.createElement('video'); video.id = savedIndex ? 'nextSavedReel' : 'savedReel'; video.src = '/fixture.webm'; video.muted = true;
          frame.append(video); backdrop.querySelector('.previous')?.toggleAttribute('disabled', savedIndex === 0);
        }, 120);
      };
      backdrop.querySelector('.next').onclick = () => moveSaved(1);
      window.savedNativeBackCalls = 0; window.savedKeyboardBackCalls = 0;
      backdrop.querySelector('.previous').onclick = () => { savedNativeBackCalls++; moveSaved(-1); };
      document.addEventListener('keydown', event => { if (document.querySelector('.backdrop') && event.key === 'ArrowLeft' && !event.isTrusted) { savedKeyboardBackCalls++; moveSaved(-1); } });
      document.body.append(backdrop);
    });
    await wait(() => document.querySelector('[role=dialog] [data-rc-host]'));
    await wait(() => document.getElementById('savedReel').duration === 12);
    await controls.locator('#focus').click();
    await wait(() => document.documentElement.classList.contains('rc-focus'));
    await page.keyboard.press('ArrowDown');
    await wait(() => document.getElementById('nextSavedReel'));
    await wait(() => document.querySelector('video[data-rc-video]')?.id === 'nextSavedReel');
    await page.keyboard.press('ArrowUp');
    await wait(() => document.querySelector('video[data-rc-video]')?.id === 'savedReel');
    assert.equal(await page.evaluate(() => savedNativeBackCalls), 1, 'Localized SVG-title previous button must be used');

    // Navigating to a photo post (no video) inside the same Saved dialog must release Focus after the grace timeout!
    await page.evaluate(() => {
      const frame = document.querySelector('.backdrop .media');
      frame.innerHTML = '<img id="savedPhoto" alt="Photo post" width="360" height="360">';
    });
    await wait(() => !document.documentElement.classList.contains('rc-focus'));
    await wait(() => !document.querySelector('[data-rc-host]'));
    await page.evaluate(() => document.querySelector('.backdrop').remove());

    // Upload dialog with input[type="file"] must not attach controls.
    await page.evaluate(() => {
      const uploadDialog = document.createElement('div');
      uploadDialog.id = 'uploadDialog';
      uploadDialog.setAttribute('role', 'dialog');
      uploadDialog.innerHTML = '<input type="file"><div class="media"><video id="previewUpload" src="/fixture.webm" muted></video></div>';
      document.body.append(uploadDialog);
    });
    await page.waitForTimeout(250);
    assert.equal(await controls.count(), 0, 'Upload dialog with file input must not attach controls');
    await page.evaluate(() => document.getElementById('uploadDialog').remove());
    console.log('PASS Saved localized navigation, photo-post focus release, upload-dialog exclusion');

    // SPA routes: direct reel, profile reel /<user>/reel/<id>/, pagehide/bfcache, home detach, live enable/disable.
    await page.evaluate(() => { history.pushState({}, '', '/creator_name/reel/example123/'); document.body.append(document.createElement('span')); });
    await ready();
    await setPrefViaPopup({ enabled: false });
    await wait(() => !document.querySelector('[data-rc-host]'));
    await setPrefViaPopup({ enabled: true });
    await ready();

    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    assert.equal(await controls.count(), 0);
    assert.equal(await page.locator('[data-rc-path]').count(), 0);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await ready();
    await page.evaluate(() => { history.pushState({}, '', '/'); document.body.append(document.createElement('span')); });
    await wait(() => !document.querySelector('[data-rc-host]'));

    // Verify popup.html renders cleanly in fallback mode as well.
    if (!popupPage) {
      popupPage = await context.newPage();
      popupPage.on('pageerror', error => errors.push(`popup: ${error.message}`));
      await popupPage.goto('file://' + path.join(extension, 'popup.html').replace(/\\/g, '/'));
      await popupPage.waitForSelector('#speed');
      assert.equal(await popupPage.locator('#speed option').count(), 9);
    }
    await popupPage.close();

    assert.deepEqual(errors, [], 'No uncaught errors');
    console.log('PASS profile reel URL, live enable/disable toggle, bfcache restart, popup render, no page errors');
  } finally {
    await context.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => fs.rmSync(temporary, { recursive: true, force: true }));
