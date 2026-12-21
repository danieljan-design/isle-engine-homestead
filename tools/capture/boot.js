// Capture boot: tools/capture.mjs injects this into the page before any of the page's own scripts run
// (Page.addScriptToEvaluateOnNewDocument). Classic script, no imports. It sets up three things:
//
//   1. window.__isleCapture = true, which app.js reads at boot: the live loop idles from the first frame, so the
//      world only moves through __isle.tick() (no real-time steps sneak in while the page loads).
//   2. A seeded Math.random (mulberry32), so a shot renders the same every time (flicker, lightning, flocks).
//   3. A virtual clock. Until the runtime calls __isleClock.start(), time is real (the app needs its real
//      setTimeout to boot). After that, performance.now(), Date.now(), setTimeout and setInterval only move
//      when the runtime advances the clock, exactly one frame at a time, so the HUD's own timers (tooltips,
//      toasts, the bar tucking away, the place card) run at video speed however slow the capture is.
//
// The CLI replaces the CFG line below with the shot's settings ({ seed }).
(() => {
  const CFG = {}; /*CFG*/
  window.__isleCapture = true;

  if (CFG.seed !== null && CFG.seed !== undefined) {
    let a = CFG.seed >>> 0 || 1;
    Math.random = function random() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const realNow = performance.now.bind(performance);
  const realDateNow = Date.now.bind(Date);
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);
  const realClearInterval = window.clearInterval.bind(window);
  const FIRST_ID = 1e9; // virtual timer ids never collide with the browser's own
  const V = { on: false, now: 0, epoch: 0, timers: new Map(), nextId: FIRST_ID, seq: 0 };

  performance.now = function now() {
    return V.on ? V.now : realNow();
  };
  Date.now = function now() {
    return V.on ? Math.round(V.epoch + V.now) : realDateNow();
  };
  const addTimer = (fn, ms, args, every) => {
    const id = V.nextId++;
    const d = Math.max(0, Number(ms) || 0);
    V.timers.set(id, { fn, at: V.now + d, args, every: every ? Math.max(1, d) : 0, seq: V.seq++ });
    return id;
  };
  window.setTimeout = function setTimeout(fn, ms, ...args) {
    return V.on ? addTimer(fn, ms, args, false) : realSetTimeout(fn, ms, ...args);
  };
  window.setInterval = function setInterval(fn, ms, ...args) {
    return V.on ? addTimer(fn, ms, args, true) : realSetInterval(fn, ms, ...args);
  };
  window.clearTimeout = function clearTimeout(id) {
    if (typeof id === 'number' && id >= FIRST_ID) V.timers.delete(id);
    else realClearTimeout(id);
  };
  window.clearInterval = function clearInterval(id) {
    if (typeof id === 'number' && id >= FIRST_ID) V.timers.delete(id);
    else realClearInterval(id);
  };

  window.__isleClock = {
    /** switch to virtual time, starting at t0 ms (well past any real time the page has seen while loading) */
    start(t0 = 1e6, epoch = Date.UTC(2026, 10, 8, 9, 0, 0) - 1e6) {
      if (V.on) return V.now;
      V.on = true;
      V.now = t0;
      V.epoch = epoch;
      return V.now;
    },
    get on() {
      return V.on;
    },
    get now() {
      return V.now;
    },
    get pending() {
      return V.timers.size;
    },
    /** move the clock forward by ms, running every timer that falls due on the way, in order */
    advance(ms) {
      const end = V.now + Math.max(0, ms);
      for (let guard = 0; guard < 10000; guard++) {
        let id = -1;
        let t = null;
        for (const [k, v] of V.timers) {
          if (v.at > end) continue;
          if (!t || v.at < t.at || (v.at === t.at && v.seq < t.seq)) {
            id = k;
            t = v;
          }
        }
        if (!t) break;
        V.now = Math.max(V.now, t.at);
        if (t.every) {
          t.at += t.every;
          t.seq = V.seq++;
        } else V.timers.delete(id);
        try {
          if (typeof t.fn === 'function') t.fn(...(t.args || []));
          else (0, eval)(String(t.fn));
        } catch (e) {
          console.error('[capture] timer failed', e);
        }
      }
      V.now = end;
      return V.now;
    },
    realNow,
    realSetTimeout,
    realClearTimeout,
  };
})();
