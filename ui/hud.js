import { Vector3 } from 'three';
import { icon, kbd } from './hud-icons.js';
import { DotArt } from './hud-art.js';
import { makePlaces } from './hud-places.js';

// The on-screen interface: a place card (top left), the Easter egg pill (top right), a small bar of
// round buttons (bottom centre) that opens soft frosted panels, the E prompt, toasts, the help overlay
// and PNG save. It reads app.env, app.controls and app.world and never touches the 3D scene.
// ?shot=1 hides all of it (index.html).
//
// Panels: 'modes' (who you play), 'sky' (time and weather), 'season', 'more' (picture, keys, hide),
// 'secrets' (the Easter egg list, from the pill). One is open at a time; Esc or the X closes it.
//
// Keys the HUD owns (the shared map is in docs/ARCHITECTURE.md):
//   T / Shift+T  next / previous time of day     , .  an hour back / forward     L  let the day run
//   F / Shift+F  next / previous weather         Y / Shift+Y  next / previous season
//   H help   M sound on / off   P save a PNG   U hide the interface   Esc close a panel, the help, or show the interface
//
// Hooks for other modules:
//   app.muted (boolean) and world event 'mute' { muted }   the sound module reads these (the HUD owns M)
//   world event 'chime' { kind: 'egg', id, name }          when an Easter egg is found
//   world event 'ui' { id }                                 when a HUD control is pressed (for soft clicks)
//   interactable.promptH (metres above pos, default 1.15) or .promptY (absolute) to place the E prompt

const MODES = [
  { id: 'farmer', label: 'Farmer', icon: 'farmer', key: '1', line: 'Walk the farm' },
  { id: 'cat', label: 'Cat', icon: 'cat', key: '2', line: 'Small, quick, jumps' },
  { id: 'camera', label: 'Free camera', icon: 'camera', key: '3', line: 'Fly anywhere' },
];
const TIMES = [
  { id: 'dawn', label: 'Dawn', icon: 'dawn', hour: 6.5 },
  { id: 'day', label: 'Day', icon: 'sun', hour: 15.5 },
  { id: 'dusk', label: 'Dusk', icon: 'dusk', hour: 19.0 },
  { id: 'night', label: 'Night', icon: 'moon', hour: 22.0 },
];
const WEATHERS = [
  { id: 'clear', label: 'Clear', icon: 'sun' },
  { id: 'cloudy', label: 'Cloudy', icon: 'cloud' },
  { id: 'rain', label: 'Rain', icon: 'rain' },
  { id: 'storm', label: 'Storm', icon: 'storm' },
  { id: 'fog', label: 'Fog', icon: 'fog' },
  { id: 'snow', label: 'Snow', icon: 'snow' },
];
const SEASONS = [
  { id: '0', label: 'Spring', icon: 'spring' },
  { id: '1', label: 'Summer', icon: 'summer' },
  { id: '2', label: 'Autumn', icon: 'autumn' },
  { id: '3', label: 'Winter', icon: 'winter' },
];
// what the weather may turn into when it drifts on its own (rain becomes snow in winter by itself)
const DRIFT = {
  clear: [['clear', 2], ['cloudy', 3], ['fog', 1]],
  cloudy: [['clear', 3], ['rain', 3], ['fog', 1], ['cloudy', 1]],
  rain: [['cloudy', 3], ['storm', 1], ['clear', 1], ['rain', 1]],
  storm: [['rain', 3], ['cloudy', 1]],
  fog: [['clear', 2], ['cloudy', 2]],
  snow: [['cloudy', 2], ['clear', 1], ['snow', 2]],
};

// keys that should not wake the bar (walking around with the bar tucked away is the calm default)
const QUIET = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE']);
const AWAY_MS = 4200; // the bar tucks away after this long without the mouse moving
const FIRST_MS = 6500; // ...but stays a little longer right after loading
const PROMPT_LIFT = 1.15; // metres above an interactable where the E prompt points
const GAP = 12; // between the bar and an open panel

const wrap24 = (h) => ((h % 24) + 24) % 24;
const periodOf = (h) => (h >= 4.5 && h < 9 ? 0 : h >= 9 && h < 17.5 ? 1 : h >= 17.5 && h < 20.5 ? 2 : 3);
const timeWord = (h) => (h < 4.5 ? 'Night' : h < 7 ? 'Dawn' : h < 11.5 ? 'Morning' : h < 14 ? 'Midday' : h < 17.5 ? 'Afternoon' : h < 20 ? 'Dusk' : h < 22 ? 'Evening' : 'Night');
const circ = (a, b) => {
  const d = Math.abs(wrap24(a) - wrap24(b));
  return Math.min(d, 24 - d);
};
const clockText = (h) => {
  const m = Math.floor(wrap24(h) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cap1 = (s) => String(s || '').replace(/^\w/, (c) => c.toUpperCase());
const typing = (e) => {
  const t = e.target;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
};
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

function loadCss(href) {
  if (document.querySelector('link[data-hud-css]')) return Promise.resolve();
  return new Promise((res) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.dataset.hudCss = '1';
    l.onload = () => res();
    l.onerror = () => {
      console.warn('[hud] stylesheet did not load');
      res();
    };
    document.head.appendChild(l);
    setTimeout(res, 2500);
  });
}

// ---- markup ---------------------------------------------------------------------------------------
const closeBtn = (label = 'Close') => `<button type="button" class="hud-close" data-act="close" aria-label="${label}">${icon('close', 20, 1.4)}</button>`;
const head = (title) => `<div class="hud-panel-head"><h2 class="hud-panel-title">${title}</h2>${closeBtn()}</div>`;
const picker = (id, label) => `
  <div class="hud-picker" data-pick="${id}" role="group" aria-label="${label}">
    <button type="button" class="hud-arrow" data-step="-1" aria-label="Previous">${icon('prev', 20, 1.4)}</button>
    <div class="hud-picker-value" aria-live="polite"><span></span></div>
    <button type="button" class="hud-arrow" data-step="1" aria-label="Next">${icon('next', 20, 1.4)}</button>
  </div>`;
const toggle = (id, label) => `
  <div class="hud-toggle-row" data-switch-row="${id}">
    <span class="hud-toggle-label" id="hud-sw-${id}">${label}</span>
    <button type="button" class="hud-switch" role="switch" data-switch="${id}" aria-checked="false" aria-labelledby="hud-sw-${id}"><span class="hud-switch-knob"></span></button>
  </div>`;

function skyPanel() {
  return `
    ${head('Weather and time')}
    <div class="hud-cols">
      <section class="hud-col">
        <div class="hud-col-label"><span>Time</span><span class="hud-clock" aria-label="Clock">00:00</span></div>
        <canvas class="hud-art" data-art="time" aria-hidden="true"></canvas>
        ${picker('time', 'Time of day')}
        ${toggle('run', 'Run the day')}
      </section>
      <div class="hud-col-rule" aria-hidden="true"></div>
      <section class="hud-col">
        <div class="hud-col-label"><span>Sky</span></div>
        <canvas class="hud-art" data-art="sky" aria-hidden="true"></canvas>
        ${picker('weather', 'Weather')}
        ${toggle('drift', 'Drift on its own')}
      </section>
    </div>
    <div class="hud-panel-foot">${kbd('T')} and ${kbd('F')} step through these, ${kbd('Shift')} goes back. ${kbd(',')} ${kbd('.')} move the clock an hour.</div>`;
}
function seasonPanel() {
  return `
    ${head('Time of year')}
    <canvas class="hud-art" data-art="season" aria-hidden="true"></canvas>
    ${picker('season', 'Season')}
    <div class="hud-panel-foot">${kbd('Y')} steps the season, ${kbd('Shift')} goes back.</div>`;
}
function modesPanel() {
  const tile = (m) => `
    <button type="button" class="hud-tile" data-mode="${m.id}" aria-pressed="false">
      <span class="hud-tile-ico">${icon(m.icon, 30, 1.4)}</span>
      <span class="hud-tile-name">${m.label}</span>
      <span class="hud-tile-line">${m.line}</span>
      ${kbd(m.key, 'hud-tile-key')}
    </button>`;
  return `
    ${head('Explore as')}
    <div class="hud-tiles">${MODES.map(tile).join('')}</div>
    <div class="hud-panel-foot">${kbd('Tab')} switches. ${kbd('W')}${kbd('A')}${kbd('S')}${kbd('D')} to move, ${kbd('Shift')} to run, ${kbd('E')} to use things.</div>`;
}
function morePanel() {
  const row = (act, ic, label, key) => `<button type="button" class="hud-menu-row" data-act="${act}">${icon(ic, 20)}<span>${label}</span>${kbd(key)}</button>`;
  return row('save', 'picture', 'Save a picture', 'P') + row('help', 'keys', 'Keys and controls', 'H') + row('hide', 'hide', 'Hide the interface', 'U');
}
function secretsPanel() {
  return `
    ${head('Easter eggs')}
    <div class="hud-panel-sub"></div>
    <div class="hud-secret-list"></div>
    <div class="hud-clue">
      <div class="hud-clue-head"><span>A clue</span><button type="button" class="hud-clue-next" data-act="clue" aria-label="Another clue">${icon('next', 18)}</button></div>
      <p class="hud-clue-text"></p>
    </div>`;
}
function helpHtml(hasModes) {
  const row = (keys, text) => `<div class="hud-help-row"><div class="hud-help-keys">${keys}</div><div class="hud-help-text">${text}</div></div>`;
  const or = '<em>or</em>';
  const explore = [
    row(kbd('W') + kbd('A') + kbd('S') + kbd('D'), 'Move or pan, arrows too'),
    row(kbd('Shift'), 'Run'),
    hasModes ? row(kbd('E'), 'Use what is next to you') : '',
    hasModes ? row(kbd('Space'), 'Jump, as the cat') : '',
    hasModes ? row(kbd('1') + kbd('2') + kbd('3'), 'Farmer, cat, free camera') : '',
    hasModes ? row(kbd('Tab'), 'Next mode') : '',
    row(kbd('[') + kbd(']'), 'Turn the view'),
    row(kbd('+') + kbd('&minus;'), 'Zoom, or the mouse wheel'),
    hasModes ? row('<em>drag</em>' + or + '<em>click</em>', 'Pan the camera, use things') : '',
  ];
  const world = [
    row(kbd('T'), 'Next time of day'),
    row(kbd('F'), 'Next weather'),
    row(kbd('Y'), 'Next season'),
    row(kbd('Shift'), 'Back with T, F or Y'),
    row(kbd(',') + kbd('.'), 'An hour back or forward'),
    row(kbd('L'), 'Let the day run'),
  ];
  const ui = [row(kbd('H'), 'This help'), row(kbd('M'), 'Sound on or off'), row(kbd('P'), 'Save a PNG'), row(kbd('U'), 'Hide the interface'), row(kbd('Esc'), 'Close')];
  return `
    <div class="hud-help-card hud-glass">
      <div class="hud-panel-head"><h2 class="hud-panel-title">Keys</h2>${closeBtn()}</div>
      <div class="hud-help-cols">
        <section class="hud-help-col"><h3>Explore</h3>${explore.join('')}</section>
        <section class="hud-help-col"><h3>World</h3>${world.join('')}</section>
        <section class="hud-help-col"><h3>Interface</h3>${ui.join('')}</section>
      </div>
      <div class="hud-panel-foot hud-help-foot"><span>Press ${kbd('H')} or ${kbd('Esc')} to close</span><span class="hud-help-eggs"></span></div>
    </div>`;
}

export async function mountHud(app) {
  const root = document.getElementById('ui');
  if (!root) return null;
  await loadCss(new URL('./hud.css', import.meta.url).href);
  const { env, world, engine, rig } = app;
  const hasModes = () => typeof app.controls?.setMode === 'function';
  if (app.muted === undefined) app.muted = store.get('isle.muted') === '1';
  const places = await makePlaces(app).catch(() => ({ island: 'Isle', at: () => 'Isle' }));

  const el = (cls, html = '', tag = 'div') => {
    const e = document.createElement(tag);
    e.className = cls;
    e.innerHTML = html;
    root.appendChild(e);
    return e;
  };

  // ---- build ------------------------------------------------------------------------------------
  const place = el('hud-place', '<div class="hud-place-name"><span></span></div><div class="hud-place-line"><span></span></div>');
  const placeName = place.querySelector('.hud-place-name span');
  const placeLine = place.querySelector('.hud-place-line span');

  const eggs = el('hud-eggs hud-glass', `${icon('egg', 20)}<span class="hud-eggs-n"></span><span class="hud-eggs-of"></span><span class="hud-eggs-chev">${icon('down', 16)}</span>`, 'button');
  eggs.type = 'button';
  eggs.dataset.open = 'secrets';
  eggs.hidden = true;

  const toastsEl = el('hud-toasts');
  const prompt = el('hud-prompt hud-glass', `${kbd('E', 'hud-prompt-key')}<span class="hud-prompt-label"></span>`);
  const promptText = prompt.querySelector('.hud-prompt-label');
  const promptKey = prompt.querySelector('.hud-prompt-key');

  const panels = {
    modes: el('hud-panel hud-glass hud-panel-modes', modesPanel()),
    sky: el('hud-panel hud-glass hud-panel-sky', skyPanel()),
    season: el('hud-panel hud-glass hud-panel-season', seasonPanel()),
    more: el('hud-panel hud-glass hud-panel-more', morePanel()),
    secrets: el('hud-panel hud-glass hud-panel-secrets', secretsPanel()),
  };
  for (const [id, p] of Object.entries(panels)) {
    p.dataset.panel = id;
    p.setAttribute('role', id === 'more' ? 'menu' : 'dialog');
    p.setAttribute('aria-label', { modes: 'Explore as', sky: 'Weather and time', season: 'Time of year', more: 'More', secrets: 'Easter eggs' }[id]);
    p.inert = true;
  }

  const bar = el(
    'hud-bar hud-glass',
    `<button type="button" class="hud-btn" data-open="modes" aria-label="Explore as" aria-expanded="false"></button>` +
      `<button type="button" class="hud-btn" data-open="sky" aria-label="Weather and time" aria-expanded="false"></button>` +
      `<button type="button" class="hud-btn" data-open="season" aria-label="Time of year" aria-expanded="false"></button>` +
      `<button type="button" class="hud-btn" data-act="sound" aria-pressed="true" aria-label="Sound"></button>` +
      `<button type="button" class="hud-btn" data-open="more" aria-label="More" aria-expanded="false">${icon('more', 22)}</button>`,
  );
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Scene controls');
  const B = {
    modes: bar.querySelector('[data-open="modes"]'),
    sky: bar.querySelector('[data-open="sky"]'),
    season: bar.querySelector('[data-open="season"]'),
    sound: bar.querySelector('[data-act="sound"]'),
    more: bar.querySelector('[data-open="more"]'),
  };
  const tip = el('hud-tip hud-glass');

  const help = el('hud-help', helpHtml(hasModes()));
  help.setAttribute('role', 'dialog');
  help.setAttribute('aria-modal', 'true');
  help.setAttribute('aria-label', 'Keys');
  help.inert = true;
  const helpEggs = help.querySelector('.hud-help-eggs');
  const flash = el('hud-flash');
  const peek = el('hud-peek hud-glass', `${icon('show', 20)}<span>Show the interface</span>${kbd('U')}`, 'button');
  peek.type = 'button';
  peek.setAttribute('aria-label', 'Show the interface');

  const sky = panels.sky;
  const Q = (p, s) => p.querySelector(s);
  const ui = {
    clock: Q(sky, '.hud-clock'),
    time: Q(sky, '[data-pick="time"] .hud-picker-value'),
    weather: Q(sky, '[data-pick="weather"] .hud-picker-value'),
    season: Q(panels.season, '[data-pick="season"] .hud-picker-value'),
    run: Q(sky, '[data-switch="run"]'),
    drift: Q(sky, '[data-switch="drift"]'),
    tiles: [...panels.modes.querySelectorAll('.hud-tile')],
    secretsSub: Q(panels.secrets, '.hud-panel-sub'),
    secretsList: Q(panels.secrets, '.hud-secret-list'),
    clue: Q(panels.secrets, '.hud-clue'),
    clueText: Q(panels.secrets, '.hud-clue-text'),
  };
  const arts = [...root.querySelectorAll('canvas.hud-art')].map((cv) => ({ art: new DotArt(cv, cv.dataset.art), panel: cv.closest('.hud-panel').dataset.panel }));

  // ---- state ------------------------------------------------------------------------------------
  const S = {
    away: false,
    hidden: false,
    help: false,
    over: false,
    open: null,
    lastActive: performance.now() + (FIRST_MS - AWAY_MS),
    drift: false,
    driftAt: 0,
    day: 1,
    lastHour: env.hour,
    clue: 0,
  };
  const cur = { glass: -1, modes: null, mode: null, period: -1, minute: -1, running: null, drift: null, weather: null, season: -1, muted: null, eggF: -1, eggN: -1, skyIcon: '', place: '', line: '' };
  let uiMode = false; // a mode change the HUD itself asked for (no status toast for those)

  // ---- layout -----------------------------------------------------------------------------------
  const W = () => root.clientWidth;
  const H = () => root.clientHeight;
  const edgeBottom = () => parseFloat(getComputedStyle(root).getPropertyValue('--hud-bottom')) || 32;
  function layoutBar() {
    bar.style.left = `${Math.round((W() - bar.offsetWidth) / 2)}px`;
    peek.style.left = `${Math.round((W() - peek.offsetWidth) / 2)}px`;
  }
  function layoutPanel(id) {
    const p = panels[id];
    if (!p) return;
    const w = p.offsetWidth;
    if (id === 'secrets') {
      const r = eggs.getBoundingClientRect();
      p.style.left = `${Math.round(Math.min(W() - w - 16, r.right - w))}px`;
      p.style.top = `${Math.round(r.bottom + 10)}px`;
      return;
    }
    let x = (W() - w) / 2;
    if (id === 'more') {
      // a small menu: its right edge lines up with the bar's
      const r = bar.getBoundingClientRect();
      x = Math.min(r.right - w, W() - w - 16);
    }
    p.style.left = `${Math.round(Math.max(12, x))}px`;
    p.style.bottom = `${Math.round(edgeBottom() + bar.offsetHeight + GAP)}px`;
  }
  function layoutAll() {
    layoutBar();
    if (S.open) layoutPanel(S.open);
    layoutToasts();
  }

  // ---- waking and tucking away ------------------------------------------------------------------
  function wake() {
    S.lastActive = Math.max(S.lastActive, performance.now());
    if (S.away) {
      S.away = false;
      bar.classList.remove('is-away');
    }
  }

  // ---- panels -----------------------------------------------------------------------------------
  function openPanel(id) {
    if (S.open === id) return;
    if (S.open) closePanel(true);
    const p = panels[id];
    if (!p) return;
    if (S.hidden) setHidden(false);
    if (S.help) setHelp(false);
    S.open = id;
    hideTip();
    if (id === 'secrets') fillSecrets();
    p.inert = false;
    layoutPanel(id);
    p.classList.add('is-open');
    root.classList.add('hud-has-panel');
    const opener = id === 'secrets' ? eggs : B[id];
    opener?.setAttribute('aria-expanded', 'true');
    opener?.classList.add('is-open');
    wake();
    sync();
    drawArts(true);
  }
  function closePanel(quick = false) {
    const id = S.open;
    if (!id) return;
    const p = panels[id];
    S.open = null;
    p.classList.remove('is-open');
    p.inert = true;
    root.classList.remove('hud-has-panel');
    const opener = id === 'secrets' ? eggs : B[id];
    opener?.setAttribute('aria-expanded', 'false');
    opener?.classList.remove('is-open');
    if (!quick && p.contains(document.activeElement)) engine.canvas.focus?.({ preventScroll: true });
  }
  function togglePanel(id) {
    if (S.open === id) closePanel();
    else openPanel(id);
  }

  // ---- tooltips on the bar buttons --------------------------------------------------------------
  let tipTimer = 0;
  let tipFor = null;
  function tipText(b) {
    if (b === B.modes) return `Explore as ${kbd('1')}${kbd('2')}${kbd('3')}`;
    if (b === B.sky) return `Weather and time ${kbd('T')}${kbd('F')}`;
    if (b === B.season) return `Time of year ${kbd('Y')}`;
    if (b === B.sound) return `${app.muted ? 'Sound off' : 'Sound on'} ${kbd('M')}`;
    if (b === B.more) return 'More';
    return '';
  }
  function showTip(b) {
    if (S.open || !b) return;
    tipFor = b;
    tip.innerHTML = tipText(b);
    const r = b.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.round(Math.max(8, Math.min(W() - w - 8, r.left + r.width / 2 - w / 2)))}px`;
    tip.style.bottom = `${Math.round(H() - r.top + 10)}px`;
    tip.classList.add('is-on');
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tipFor = null;
    tip.classList.remove('is-on');
  }

  // ---- time -------------------------------------------------------------------------------------
  // env.goHour eases the clock (a short, calm time-lapse, the short way round; a script or key that
  // sets the hour directly cancels it). Default length 1.2 s + 0.2 s per hour, at most 3.2 s.
  function goHour(h, dur) {
    if (circ(h, env.hour) < 1e-3) return;
    env.goHour(h, dur);
  }
  const hourGoal = () => env.hourGoal;
  function stepTime(dir) {
    const p = periodOf(hourGoal());
    goHour(TIMES[(p + dir + 4) % 4].hour);
  }
  function nudgeHour(dir) {
    goHour(hourGoal() + dir, 0.7);
  }
  function toggleRun() {
    env.running = !env.running;
  }

  // ---- weather and season -----------------------------------------------------------------------
  let wantWeather = env.weather;
  function setWeather(id, quiet = false) {
    wantWeather = id;
    env.setWeather(id);
    if (!quiet && id === 'rain' && env.weather === 'snow') toast('In winter the rain falls as <b>snow</b>', { icon: 'snow' });
  }
  function stepWeather(dir) {
    const now = env.weather === 'snow' && wantWeather === 'rain' ? 'rain' : env.weather;
    const i = Math.max(0, WEATHERS.findIndex((w) => w.id === now));
    setWeather(WEATHERS[(i + dir + WEATHERS.length) % WEATHERS.length].id);
    S.driftAt = performance.now() + driftWait();
  }
  function stepSeason(dir) {
    env.setSeason((((env.season + dir) % 4) + 4) % 4);
  }
  const driftWait = () => 120000 + Math.random() * 120000; // two to four minutes between changes
  function setDrift(v) {
    S.drift = !!v;
    S.driftAt = performance.now() + driftWait() * 0.5;
  }
  function driftStep() {
    const opts = DRIFT[env.weather] || DRIFT.clear;
    let sum = 0;
    for (const [, w] of opts) sum += w;
    let r = Math.random() * sum;
    for (const [id, w] of opts) {
      r -= w;
      if (r <= 0) {
        if (id !== env.weather) setWeather(id, true);
        break;
      }
    }
    S.driftAt = performance.now() + driftWait();
  }

  // ---- sound, PNG, help, hide -------------------------------------------------------------------
  function setMuted(v) {
    app.muted = !!v;
    store.set('isle.muted', app.muted ? '1' : '0');
    world.emit('mute', { muted: app.muted });
    sync();
  }
  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }
  function savePng() {
    const canvas = engine.canvas;
    const name = `noxe-isle-${app.sceneName || 'scene'}-${stamp()}.png`;
    // draw a fresh frame and read it in the same task (the WebGL buffer is not preserved)
    try {
      window.__isle?.render?.();
    } catch (e) {
      console.warn('[hud] redraw before saving failed', e);
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('The picture could not be saved', { icon: 'picture' });
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Picture saved', { icon: 'picture', tag: esc(name) });
      api.lastSave = { name, size: blob.size };
    }, 'image/png');
    flash.classList.remove('is-on');
    void flash.offsetWidth;
    flash.classList.add('is-on');
  }
  function setHelp(open) {
    S.help = !!open;
    help.classList.toggle('is-open', S.help);
    help.inert = !S.help;
    if (S.help) {
      if (S.hidden) setHidden(false);
      if (S.open) closePanel(true);
      hideTip();
      wake();
      const [f, n] = eggCounts();
      helpEggs.textContent = n ? `Easter eggs found: ${f} of ${n}` : '';
    }
  }
  let hiddenHint = null;
  function setHidden(v) {
    S.hidden = !!v;
    root.classList.toggle('hud-is-hidden', S.hidden);
    if (S.hidden) {
      if (S.help) setHelp(false);
      if (S.open) closePanel(true);
      hideTip();
      hiddenHint = toast(`Interface hidden. Press ${kbd('U')} to bring it back`, { ms: 2800, icon: 'hide' });
    } else {
      if (hiddenHint) dropToast(hiddenHint);
      hiddenHint = null;
      peek.classList.remove('is-on');
      wake();
    }
  }

  // ---- toasts (top centre): events stack, quick status notes replace each other ------------------
  const toasts = [];
  let statusToast = null;
  function layoutToasts() {
    const w = W();
    let y = 0;
    for (const t of toasts) {
      t.style.left = `${Math.round((w - t.offsetWidth) / 2)}px`;
      t.style.top = `${y}px`;
      y += t.offsetHeight + 8;
    }
  }
  function dropToast(t) {
    const i = toasts.indexOf(t);
    if (i < 0) return;
    toasts.splice(i, 1);
    clearTimeout(t._timer);
    if (t === statusToast) statusToast = null;
    t.classList.remove('is-on');
    setTimeout(() => t.remove(), 450);
    layoutToasts();
  }
  function toastHtml(html, ic, tag) {
    return (ic ? icon(ic, 18) : '') + `<span class="hud-toast-text">${html}</span>` + (tag ? `<span class="hud-toast-tag">${tag}</span>` : '');
  }
  function toast(html, { ms = 3200, icon: ic, tag = '' } = {}) {
    const t = document.createElement('div');
    t.className = 'hud-toast hud-glass';
    t.setAttribute('role', 'status');
    t.innerHTML = toastHtml(html, ic, tag);
    toastsEl.appendChild(t);
    toasts.unshift(t);
    while (toasts.length > 3) dropToast(toasts[toasts.length - 1]);
    layoutToasts();
    void t.offsetWidth;
    t.classList.add('is-on');
    t._timer = setTimeout(() => dropToast(t), ms);
    return t;
  }
  /** a short note for a key press (time, weather, season, mode, sound); a newer one replaces it */
  function status(html, ic, tag = '') {
    if (S.hidden) return;
    if (statusToast && toasts.includes(statusToast)) {
      statusToast.innerHTML = toastHtml(html, ic, tag);
      clearTimeout(statusToast._timer);
      statusToast._timer = setTimeout(() => dropToast(statusToast), 1700);
      layoutToasts();
      return;
    }
    statusToast = toast(html, { ms: 1700, icon: ic, tag });
    statusToast.classList.add('is-status');
  }

  // ---- Easter eggs ------------------------------------------------------------------------------
  function eggCounts() {
    let f = 0;
    let n = 0;
    for (const e of world.eggs.values()) {
      n++;
      if (e.found) f++;
    }
    return [f, n];
  }
  function layoutEggs() {
    if (eggs.hidden) return;
    const edge = parseFloat(getComputedStyle(root).getPropertyValue('--hud-edge')) || 18;
    eggs.style.left = `${Math.round(W() - edge - eggs.offsetWidth)}px`;
    if (S.open === 'secrets') layoutPanel('secrets');
  }
  function syncEggs() {
    const [f, n] = eggCounts();
    if (f === cur.eggF && n === cur.eggN) return;
    cur.eggF = f;
    cur.eggN = n;
    eggs.hidden = n === 0;
    eggs.querySelector('.hud-eggs-n').textContent = f;
    eggs.querySelector('.hud-eggs-of').textContent = `of ${n}`;
    eggs.setAttribute('aria-label', `Easter eggs found: ${f} of ${n}`);
    layoutEggs();
    if (S.open === 'secrets') fillSecrets();
  }
  function fillSecrets() {
    const all = [...world.eggs.values()];
    const found = all.filter((e) => e.found);
    const left = all.filter((e) => !e.found);
    ui.secretsSub.textContent = !all.length ? '' : left.length ? `${found.length} of ${all.length} found on the island` : `All ${all.length} found. Well done.`;
    ui.secretsList.innerHTML = found.length
      ? found.map((e) => `<div class="hud-secret">${icon('check', 18)}<span>${esc(cap1(e.name || e.id))}</span></div>`).join('')
      : '<div class="hud-secret is-empty"><span>None yet. Keep your eyes open.</span></div>';
    ui.clue.hidden = !left.length;
    if (left.length) ui.clueText.textContent = left[S.clue % left.length].hint || 'Look around at different hours and in different weather.';
  }
  eggs.addEventListener('animationend', () => eggs.classList.remove('is-pop'));
  world.on((type, e) => {
    if (type !== 'egg' || !e) return;
    syncEggs();
    eggs.classList.remove('is-pop');
    void eggs.offsetWidth;
    eggs.classList.add('is-pop');
    const [f, n] = eggCounts();
    toast(`You found <b>${esc(e.name || e.id)}</b>`, { icon: 'egg', ms: 4200, tag: `${f} of ${n}` });
    world.emit('chime', { kind: 'egg', id: e.id, name: e.name });
  });

  // ---- the place card -----------------------------------------------------------------------------
  let placeTimer = 0;
  let placeWant = '';
  let placeSince = 0;
  function trackDay() {
    // a new day each time the clock passes midnight going forward (and back again going backward)
    const h = env.hour;
    const fwd = wrap24(h - S.lastHour);
    if (fwd > 0 && fwd < 12 && h < S.lastHour) S.day++;
    else if (fwd >= 12 && h > S.lastHour && S.day > 1) S.day--;
    S.lastHour = h;
  }
  function placeNow() {
    if (rig.ppu < 6.5) return `${places.island} Isle`;
    const p = app.controls?.player?.pos || rig.target;
    return places.at(p.x, p.z);
  }
  function setPlaceText(name, line) {
    if (name !== cur.place) {
      cur.place = name;
      place.classList.add('is-swap');
      clearTimeout(placeTimer);
      placeTimer = setTimeout(() => {
        placeName.textContent = name;
        place.classList.remove('is-swap');
      }, 260);
    }
    if (line !== cur.line) {
      cur.line = line;
      placeLine.textContent = line;
    }
  }
  function syncPlace(force = false) {
    const name = placeNow();
    const now = performance.now();
    if (name !== placeWant) {
      placeWant = name;
      placeSince = now;
    }
    const line = `${SEASONS[env.season]?.label || ''} · Day ${S.day} · ${timeWord(wrap24(env.hour))}`;
    if (force) {
      cur.place = name;
      placeName.textContent = name;
    }
    setPlaceText(force || now - placeSince > 650 ? name : cur.place || name, line);
  }

  // ---- keep everything in step with the world ----------------------------------------------------
  function swapValue(elv, text, dir) {
    const span = elv.firstElementChild;
    if (span.textContent === text) return;
    if (!span.textContent || !dir) {
      span.textContent = text;
      return;
    }
    elv.classList.remove('is-next', 'is-prev');
    void elv.offsetWidth;
    span.textContent = text;
    elv.classList.add(dir > 0 ? 'is-next' : 'is-prev');
  }
  const lastDir = { time: 0, weather: 0, season: 0 };
  function sync() {
    const modes = hasModes();
    if (modes !== cur.modes) {
      cur.modes = modes;
      B.modes.hidden = !modes;
      layoutBar();
    }
    if (modes) {
      const m = app.controls.mode;
      if (m !== cur.mode) {
        const first = cur.mode === null;
        cur.mode = m;
        const M = MODES.find((x) => x.id === m) || MODES[0];
        B.modes.innerHTML = icon(M.icon, 22);
        B.modes.setAttribute('aria-label', `Explore as: ${M.label}`);
        for (const t of ui.tiles) t.setAttribute('aria-pressed', String(t.dataset.mode === m));
        if (!first && !uiMode) status(`Playing as the <b>${M.id === 'camera' ? 'free camera' : M.label.toLowerCase()}</b>`, M.icon);
        uiMode = false;
      }
    }
    const per = periodOf(hourGoal());
    if (per !== cur.period) {
      cur.period = per;
      swapValue(ui.time, TIMES[per].label, lastDir.time);
    }
    const skyIcon = TIMES[periodOf(wrap24(env.hour))].icon;
    if (skyIcon !== cur.skyIcon) {
      cur.skyIcon = skyIcon;
      B.sky.innerHTML = icon(skyIcon, 22);
    }
    const minute = Math.floor(wrap24(env.hour) * 60) % 1440;
    if (minute !== cur.minute) {
      cur.minute = minute;
      ui.clock.textContent = clockText(env.hour);
    }
    if (env.running !== cur.running) {
      cur.running = env.running;
      ui.run.setAttribute('aria-checked', String(!!env.running));
    }
    if (S.drift !== cur.drift) {
      cur.drift = S.drift;
      ui.drift.setAttribute('aria-checked', String(S.drift));
    }
    if (env.weather !== cur.weather) {
      cur.weather = env.weather;
      swapValue(ui.weather, WEATHERS.find((x) => x.id === env.weather)?.label || '', lastDir.weather);
    }
    if (env.season !== cur.season) {
      cur.season = env.season;
      const se = SEASONS[env.season] || SEASONS[0];
      swapValue(ui.season, se.label, lastDir.season);
      B.season.innerHTML = icon(se.icon, 22);
    }
    if (!!app.muted !== cur.muted) {
      cur.muted = !!app.muted;
      B.sound.innerHTML = icon(cur.muted ? 'soundOff' : 'soundOn', 22);
      B.sound.setAttribute('aria-pressed', String(!cur.muted));
      B.sound.setAttribute('aria-label', cur.muted ? 'Sound off' : 'Sound on');
      if (tipFor === B.sound) tip.innerHTML = tipText(B.sound);
    }
    // how bright the world behind the glass is: snow and fog by day, or the open sky when zoomed out
    const h = wrap24(env.hour);
    const day = Math.min(1, Math.max(0, (h - 5.5) / 2)) * Math.min(1, Math.max(0, (20.5 - h) / 2));
    const far = Math.min(1, Math.max(0, (9 - rig.ppu) / 4));
    const k = Math.round(Math.min(1, day * Math.max(env.snowCover || 0, (env.weights?.fog || 0) * 0.9, far * 0.7)) * 10) / 10;
    if (k !== cur.glass) {
      cur.glass = k;
      root.style.setProperty('--hud-k', String(k));
    }
    for (const k in lastDir) lastDir[k] = 0;
  }

  // ---- panel pictures -----------------------------------------------------------------------------
  let artTick = 0;
  const artState = { hour: 12, weather: 'clear', season: 1 };
  function drawArts(now = false) {
    if (!S.open || (!now && ++artTick % 2)) return;
    artState.hour = env.hour;
    artState.weather = env.weather;
    artState.season = env.season;
    const t = performance.now() / 1000;
    for (const a of arts) if (a.panel === S.open) a.art.draw(artState, t);
  }

  // ---- the E prompt -----------------------------------------------------------------------------
  const anchor = new Vector3();
  const P = { it: null, label: '', w: 0, h: 0, on: false, x: -1, y: -1 };
  function promptOff() {
    if (P.on) {
      prompt.classList.remove('is-on');
      P.on = false;
    }
    P.it = null;
  }
  function updatePrompt() {
    const ctl = app.controls;
    const player = ctl?.player;
    if (!player || S.hidden || S.help) return promptOff();
    const it = ctl.nearest !== undefined ? ctl.nearest : world.nearestInteractable(player.pos, player.kind === 'cat' ? 1.05 : 1.45);
    if (!it || !it.pos) return promptOff();
    const label = it.label || 'Use';
    if (it !== P.it || label !== P.label) {
      P.it = it;
      P.label = label;
      promptText.textContent = label;
      P.w = prompt.offsetWidth;
      P.h = prompt.offsetHeight;
    }
    const base = it.promptY ?? Math.max(it.pos.y, world.heightAt(it.pos.x, it.pos.z));
    anchor.set(it.pos.x, base + (it.promptH ?? PROMPT_LIFT), it.pos.z);
    const p = engine.project(anchor, rig);
    if (!(p.z > -1 && p.z < 1)) return promptOff();
    const x = Math.round(Math.min(W() - P.w - 12, Math.max(12, p.x - P.w / 2)));
    const y = Math.round(Math.min(H() - P.h - 12, Math.max(12, p.y - P.h - 6)));
    if (x !== P.x || y !== P.y) {
      P.x = x;
      P.y = y;
      prompt.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    if (!P.on) {
      prompt.classList.add('is-on');
      P.on = true;
    }
  }
  function pressCap() {
    if (!P.on) return;
    promptKey.classList.add('is-down');
    setTimeout(() => promptKey.classList.remove('is-down'), 160);
  }

  // ---- input: the bar and the panels --------------------------------------------------------------
  const ping = (id) => world.emit('ui', { id });
  function backToWorld(e) {
    // mouse clicks hand the keyboard straight back to the world (Space must not re-press a button)
    if (e.detail > 0) engine.canvas.focus?.({ preventScroll: true });
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.hud-btn');
    if (!b) return;
    hideTip();
    if (b.dataset.open) {
      togglePanel(b.dataset.open);
      ping(`panel:${b.dataset.open}`);
    } else if (b.dataset.act === 'sound') {
      setMuted(!app.muted);
      ping('tools:sound');
    }
    backToWorld(e);
  });
  bar.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.hud-btn');
    if (!b || b === tipFor) return;
    clearTimeout(tipTimer);
    if (tip.classList.contains('is-on')) showTip(b);
    else tipTimer = setTimeout(() => showTip(b), 420);
  });
  bar.addEventListener('pointerleave', hideTip);
  for (const p of Object.values(panels)) {
    p.addEventListener('click', (e) => {
      const t = e.target;
      const close = t.closest('[data-act="close"]');
      if (close) {
        closePanel();
        ping('panel:close');
        return backToWorld(e);
      }
      const arrow = t.closest('.hud-arrow');
      if (arrow) {
        const dir = +arrow.dataset.step;
        const pick = arrow.closest('.hud-picker').dataset.pick;
        lastDir[pick] = dir;
        if (pick === 'time') stepTime(dir);
        else if (pick === 'weather') stepWeather(dir);
        else if (pick === 'season') stepSeason(dir);
        sync();
        drawArts(true);
        ping(`${pick}:${pick === 'time' ? TIMES[periodOf(hourGoal())].id : pick === 'weather' ? env.weather : env.season}`);
        return backToWorld(e);
      }
      const row = t.closest('[data-switch-row]');
      if (row) {
        const id = row.dataset.switchRow;
        if (id === 'run') toggleRun();
        else setDrift(!S.drift);
        sync();
        ping(id === 'run' ? 'time:run' : 'weather:drift');
        return backToWorld(e);
      }
      const tile = t.closest('.hud-tile');
      if (tile && hasModes()) {
        uiMode = true;
        app.controls.setMode(tile.dataset.mode);
        sync();
        ping(`mode:${tile.dataset.mode}`);
        return backToWorld(e);
      }
      const act = t.closest('[data-act]')?.dataset.act;
      if (act === 'save') {
        closePanel(true);
        // let the panel fade before the picture is taken (the picture is the canvas only, but calm is calm)
        setTimeout(savePng, 60);
        ping('tools:save');
      } else if (act === 'help') {
        setHelp(true);
        ping('tools:help');
      } else if (act === 'hide') {
        setHidden(true);
        ping('tools:hide');
      } else if (act === 'clue') {
        S.clue++;
        fillSecrets();
        ping('tools:clue');
      }
      if (act) backToWorld(e);
    });
  }
  eggs.addEventListener('click', (e) => {
    togglePanel('secrets');
    ping('panel:secrets');
    backToWorld(e);
  });
  for (const x of [bar, eggs, ...Object.values(panels)]) {
    x.addEventListener('pointerenter', () => (S.over = true));
    x.addEventListener('pointerleave', () => (S.over = false));
  }
  help.addEventListener('click', (e) => {
    if (e.target === help || e.target.closest('[data-act="close"]')) setHelp(false);
  });
  // a click out in the world closes an open panel (the world still gets the click)
  window.addEventListener(
    'pointerdown',
    (e) => {
      wake();
      if (!S.open) return;
      const t = e.target;
      if (t.closest?.('.hud-panel, .hud-bar, .hud-eggs')) return;
      closePanel(true);
    },
    { passive: true },
  );

  // ---- input: keys --------------------------------------------------------------------------------
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
    if (!QUIET.has(e.code)) wake();
    if (e.code === 'KeyE') return pressCap();
    if (e.repeat && e.code !== 'Comma' && e.code !== 'Period') return;
    const dir = e.shiftKey ? -1 : 1;
    const skyOpen = S.open === 'sky';
    switch (e.code) {
      case 'KeyT':
        lastDir.time = dir;
        stepTime(dir);
        if (!skyOpen) {
          const T = TIMES[periodOf(hourGoal())];
          status(`<b>${T.label}</b>`, T.icon, clockText(T.hour));
        }
        break;
      case 'Comma':
      case 'Period':
        nudgeHour(e.code === 'Comma' ? -1 : 1);
        if (!skyOpen) status(`<b>${clockText(hourGoal())}</b>`, TIMES[periodOf(hourGoal())].icon);
        break;
      case 'KeyL':
        toggleRun();
        if (!skyOpen) status(env.running ? 'The day is <b>running</b>' : 'The day is <b>paused</b>', env.running ? 'play' : 'pause');
        break;
      case 'KeyF': {
        lastDir.weather = dir;
        stepWeather(dir);
        const Wt = WEATHERS.find((x) => x.id === env.weather);
        if (!skyOpen && Wt) status(`<b>${Wt.label}</b>`, Wt.icon);
        break;
      }
      case 'KeyY': {
        lastDir.season = dir;
        stepSeason(dir);
        const Se = SEASONS[env.season];
        if (S.open !== 'season' && Se) status(`<b>${Se.label}</b>`, Se.icon);
        break;
      }
      case 'KeyH':
        setHelp(!S.help);
        break;
      case 'KeyM':
        setMuted(!app.muted);
        status(app.muted ? 'Sound <b>off</b>' : 'Sound <b>on</b>', app.muted ? 'soundOff' : 'soundOn');
        break;
      case 'KeyP':
        savePng();
        break;
      case 'KeyU':
        setHidden(!S.hidden);
        break;
      case 'Escape':
        if (S.open) closePanel();
        else if (S.help) setHelp(false);
        else if (S.hidden) setHidden(false);
        break;
      default:
        return;
    }
    ping(`key:${e.code}`);
    sync();
    drawArts(true);
  }
  window.addEventListener('keydown', onKey);
  window.addEventListener(
    'pointermove',
    (e) => {
      wake();
      if (S.hidden) peek.classList.toggle('is-on', e.clientY > H() - 120);
    },
    { passive: true },
  );
  peek.addEventListener('click', (e) => {
    setHidden(false);
    backToWorld(e);
  });
  window.addEventListener('resize', () => {
    layoutAll();
    layoutEggs();
  });
  document.fonts?.ready?.then(() => {
    layoutAll();
    layoutEggs();
  });

  // ---- every frame ------------------------------------------------------------------------------
  let tick = 0;
  function frame() {
    if (document.body.classList.contains('shot')) return;
    trackDay();
    sync();
    updatePrompt();
    drawArts();
    if (++tick % 12 === 0) syncPlace();
    if (tick % 30 === 0) syncEggs();
    if (S.drift && performance.now() > S.driftAt) driftStep();
    if (!S.away && !S.help && !S.over && !S.open && performance.now() - S.lastActive > AWAY_MS) {
      S.away = true;
      bar.classList.add('is-away');
      hideTip();
    }
  }
  const prevFrame = app.onFrame;
  app.onFrame = prevFrame
    ? (dt) => {
        prevFrame(dt);
        frame(dt);
      }
    : frame;

  sync();
  syncEggs();
  syncPlace(true);
  layoutAll();

  const api = {
    el: { place, bar, eggs, prompt, help, toasts: toastsEl, panels },
    toast,
    savePng,
    setMuted,
    setHelp,
    setHidden,
    wake,
    /** open a panel by id ('modes' | 'sky' | 'season' | 'more' | 'secrets'), or close with null */
    open(id) {
      if (id) openPanel(id);
      else closePanel(true);
    },
    /** tuck the bar away now (tests) */
    away() {
      S.lastActive = -Infinity;
    },
    goHour,
    /** let the weather drift on its own (the Sky panel's second switch) */
    setDrift(v) {
      setDrift(v);
      sync();
    },
    get state() {
      return {
        away: S.away,
        hidden: S.hidden,
        help: S.help,
        open: S.open,
        tween: !!env.hourTween,
        prompt: P.on ? P.label : null,
        muted: !!app.muted,
        place: cur.place,
        line: cur.line,
        day: S.day,
        drift: S.drift,
      };
    },
    lastSave: null,
  };
  return api;
}
