(() => {
  'use strict';

  const RF = globalThis.__REEL_FOCUS__;
  const { CONFIG, ICON_PATHS } = RF;

  function svg(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
  }

  function buttonMarkup(id, label, icon, toggle = false) {
    return `<button id="${id}" type="button" aria-label="${label}" title="${label}" ${toggle ? 'aria-pressed="false"' : ''}>${svg(icon)}</button>`;
  }

  function createUI() {
    const host = document.createElement('div');
    host.setAttribute('data-rc-host', '');
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        :host{all:initial!important;position:fixed!important;z-index:2147483647!important;display:block!important;
          inset:0!important;width:100%!important;height:100%!important;
          pointer-events:none!important;color-scheme:dark!important;contain:layout style!important}
        *{box-sizing:border-box} [hidden]{display:none!important}
        .bar{position:absolute;left:var(--rc-left,0px);top:var(--rc-top,0px);width:var(--rc-width,0px);
          font:12px/1.4 system-ui,sans-serif;color:#f5f4fc;background:linear-gradient(135deg,#22212beb,#111117f5);
          border:1px solid #ffffff26;border-radius:16px;padding:12px;box-shadow:0 8px 32px #0006;
          pointer-events:auto;opacity:1;transition:opacity .15s,transform .15s;backdrop-filter:blur(16px)}
        .bar.idle,.bar.manual-hidden{opacity:0;pointer-events:none}
        .bar.manual-hidden{transform:translateY(12px)}
        .top,.row{display:flex;align-items:center;gap:8px}
        .top{justify-content:space-between;margin-bottom:6px;color:#c7c3d8;font-size:10px;letter-spacing:1.5px}
        .brand{font-weight:700}.dot{color:#b6a0ff;margin-right:5px}.hint{letter-spacing:.2px;color:#b0aabc}
        .tools{display:flex;gap:4px}.tools button{height:28px;width:28px;padding:5px}
        .row{gap:6px}
        button,select{font:inherit;color:inherit;border:0;background:transparent;border-radius:8px;height:32px}
        button{width:32px;padding:7px;cursor:pointer;flex-shrink:0}
        button:hover,select:hover{background:#ffffff18}
        button[aria-pressed=true]{color:#c3b0ff;background:#b6a0ff20}
        svg{display:block;width:18px;height:18px}
        button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #c3b0ff;outline-offset:2px}
        .seek-wrap{position:relative;margin:0 0 6px}
        #seek{display:block;width:100%;margin:0}
        #seekTip{position:absolute;bottom:22px;left:0;transform:translateX(-50%);padding:2px 6px;border-radius:6px;
          background:#111117ee;border:1px solid #ffffff28;color:#f5f4fc;font:600 11px/1.3 system-ui,sans-serif;
          font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .1s}
        #seekTip.show{opacity:1}
        #osd{position:absolute;left:var(--rc-osd-left,50%);top:var(--rc-osd-top,28px);transform:translate(-50%,-4px);
          padding:6px 12px;border-radius:999px;background:#111117e8;border:1px solid #ffffff26;color:#f5f4fc;
          font:600 12px/1.2 system-ui,sans-serif;letter-spacing:.2px;box-shadow:0 6px 20px #0007;
          backdrop-filter:blur(12px);pointer-events:none;opacity:0;transition:opacity .14s,transform .14s;white-space:nowrap}
        #osd.show{opacity:1;transform:translate(-50%,0)}
        #reveal{position:absolute;left:50%;bottom:4px;transform:translateX(-50%);width:36px;height:14px;
          padding:0;display:flex;align-items:center;justify-content:center;border:1px solid #ffffff40;
          border-radius:7px;background:#22212ba6;color:#f5f4fc;pointer-events:auto;opacity:1;transition:opacity .15s}
        #reveal::after{content:'';position:absolute;inset:-14px -16px -4px;pointer-events:auto}
        #reveal svg{width:12px;height:12px}
        #reveal.dim{opacity:.2}
        .progress{position:absolute;inset:auto 0 0;height:2px;background:#ffffff18;pointer-events:none}
        #progress{width:100%;height:100%;background:#b6a0ff;transform:scaleX(0);transform-origin:left;pointer-events:none}
        input[type=range]{accent-color:#b6a0ff;cursor:pointer;min-width:0;margin:0;height:18px}
        #volume{width:64px;flex-shrink:1}
        #time{font-variant-numeric:tabular-nums;white-space:nowrap;color:#d6d2e3;font-size:11px}
        .spacer{flex:1}
        select{padding:0 3px;cursor:pointer;width:62px}
        option{background:#22212b}
        .compact .spacer,.compact .hint{display:none}
        .compact .row{display:grid;grid-template-columns:32px minmax(16px,1fr) 32px 32px minmax(16px,1fr) 32px;gap:2px 4px}
        .compact #play{grid-area:1/1}.compact #time{grid-area:1/2/2/4}
        .compact #mute{grid-area:1/4}.compact #volume{grid-area:1/5/2/7;width:100%}
        .compact #speed{grid-area:2/1/3/3}.compact #loop{grid-area:2/3}
        .compact #pip{grid-area:2/4}.compact #focus{grid-area:2/5;justify-self:center}.compact #fullscreen{grid-area:2/6}
        @media(prefers-reduced-motion:reduce){.bar,#reveal,#osd,#seekTip{transition:none}}
      </style>
      <div id="osd" role="status" aria-live="polite" aria-atomic="true"></div>
      <section id="bar" class="bar" aria-label="Reel playback controls">
        <div class="top">
          <span class="brand"><span class="dot">●</span>REEL FOCUS</span>
          <span class="hint">↑ ↓ reels · C focus · P PiP</span>
          <span class="tools">
            ${buttonMarkup('rotateLeft', 'Rotate left 90° ([)', 'rotateLeft')}
            ${buttonMarkup('rotateRight', 'Rotate right 90° (])', 'rotateRight')}
            ${buttonMarkup('hide', 'Hide controls (H)', 'hide')}
          </span>
        </div>
        <div class="seek-wrap">
          <div id="seekTip" aria-hidden="true">0:00</div>
          <input id="seek" type="range" min="0" max="100" step="any" value="0" aria-label="Seek reel" disabled>
        </div>
        <div class="row">
          ${buttonMarkup('play', 'Play (Space / K)', 'play')}
          <span id="time">0:00 / 0:00</span><span class="spacer"></span>
          ${buttonMarkup('mute', 'Unmute (M)', 'muted')}
          <input id="volume" type="range" min="0" max="1" step="0.01" value="1" aria-label="Volume">
          <select id="speed" aria-label="Playback speed" title="Playback speed (< / >)">${CONFIG.speeds.map(n => `<option value="${n}">${n}×</option>`).join('')}</select>
          ${buttonMarkup('loop', 'Loop (L)', 'loop', true)}
          ${buttonMarkup('pip', 'Picture-in-Picture (P)', 'pip', true)}
          ${buttonMarkup('focus', 'Focus: hide comments (C)', 'focus', true)}
          ${buttonMarkup('fullscreen', 'Fullscreen (F)', 'expand')}
        </div>
      </section>
      <div class="progress" aria-hidden="true"><div id="progress"></div></div>
      <button id="reveal" type="button" aria-label="Show controls (H)" title="Show controls (H)" hidden>${svg('reveal')}</button>`;

    const ids = [
      'osd', 'bar', 'play', 'mute', 'seek', 'seekTip', 'time', 'volume',
      'speed', 'loop', 'pip', 'focus', 'fullscreen', 'rotateLeft',
      'rotateRight', 'hide', 'reveal', 'progress'
    ];
    const elements = Object.fromEntries(ids.map(id => [id, shadow.getElementById(id)]));
    if (!document.pictureInPictureEnabled) elements.pip.hidden = true;

    function setLabel(id, text, icon) {
      const el = elements[id];
      el.setAttribute('aria-label', text);
      el.title = text;
      if (icon && el.dataset.icon !== icon) {
        el.innerHTML = svg(icon);
        el.dataset.icon = icon;
      }
    }

    return { host, shadow, elements, setLabel };
  }

  RF.createUI = createUI;
})();
