// X capture runtime. tools/capture.mjs imports this into the app page once the island is ready, then drives it frame
// by frame. It changes nothing in the scene: it only calls the app's own hooks (__isle.hold / tick / render), the
// controls' public calls (setMode, debugWalk, jump, teleport) and env (setHour, setWeather, setSeason).
//
// Per video frame k (time t = k / fps from the start of the shot), the CLI calls:
//   __cap.plan(k)   the input this frame needs (cursor moves, presses, keys); the CLI sends it as real CDP input
//   __cap.frame(k)  advance the world exactly to t in fixed 1/60 s steps (virtual clock, timeline, app tick), move
//                   the drawn cursor, step the page's CSS animations to the same clock, draw; on the canvas path it
//                   also hands the frame to the encoder
//   __cap.addPng()  on the screen path (HUD or cursor in frame) the CLI's screenshot comes back here for encoding
// and at the end __cap.finish() + __cap.chunk(i) return the MP4 (WebCodecs H.264 into a pinned mp4-muxer).

const MUXER_URL = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.mjs';
const STEP = 1 / 60; // app.js's fixed step
const CHUNK = 4 * 1024 * 1024; // MP4 bytes per transfer to the CLI
const DEG = Math.PI / 180;
const SEASON = { spring: 0, summer: 1, autumn: 2, fall: 2, winter: 3 };
const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];

export const EASE = {
  linear: (u) => u,
  inSine: (u) => 1 - Math.cos((u * Math.PI) / 2),
  outSine: (u) => Math.sin((u * Math.PI) / 2),
  inOutSine: (u) => -(Math.cos(Math.PI * u) - 1) / 2,
  inQuad: (u) => u * u,
  outQuad: (u) => 1 - (1 - u) * (1 - u),
  inOutQuad: (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2),
  inCubic: (u) => u * u * u,
  outCubic: (u) => 1 - (1 - u) ** 3,
  inOutCubic: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  inOutQuint: (u) => (u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2),
  smooth: (u) => u * u * (3 - 2 * u),
  smoother: (u) => u * u * u * (u * (u * 6 - 15) + 10),
};

// HUD controls by name (ui/hud.js markup), so shots read like what they click
export const HUD = {
  'hud:modes': '.hud-bar [data-open="modes"]',
  'hud:sky': '.hud-bar [data-open="sky"]',
  'hud:season': '.hud-bar [data-open="season"]',
  'hud:sound': '.hud-bar [data-act="sound"]',
  'hud:more': '.hud-bar [data-open="more"]',
  'hud:time+': '.hud-panel-sky [data-pick="time"] [data-step="1"]',
  'hud:time-': '.hud-panel-sky [data-pick="time"] [data-step="-1"]',
  'hud:weather+': '.hud-panel-sky [data-pick="weather"] [data-step="1"]',
  'hud:weather-': '.hud-panel-sky [data-pick="weather"] [data-step="-1"]',
  'hud:season+': '.hud-panel-season [data-pick="season"] [data-step="1"]',
  'hud:season-': '.hud-panel-season [data-pick="season"] [data-step="-1"]',
  'hud:run': '.hud-panel-sky [data-switch="run"]',
  'hud:drift': '.hud-panel-sky [data-switch="drift"]',
  'hud:close': '.hud-panel.is-open [data-act="close"]',
  'hud:farmer': '.hud-panel-modes [data-mode="farmer"]',
  'hud:cat': '.hud-panel-modes [data-mode="cat"]',
  'hud:camera': '.hud-panel-modes [data-mode="camera"]',
  'hud:eggs': '.hud-eggs',
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const app = () => window.__app;
const isle = () => window.__isle;
const clock = () => window.__isleClock;

// ---- shot functions travel as source text ({ __fn }) and come back to life here ---------------------
function fnFrom(src) {
  let s = String(src).trim();
  if (!/^(async\s+)?(function\b|\(|[A-Za-z_$][\w$]*\s*=>)/.test(s)) s = `function ${s}`; // method shorthand
  return (0, eval)(`(${s})`);
}
function revive(v) {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    if (typeof v.__fn === 'string' && Object.keys(v).length === 1) return fnFrom(v.__fn);
    const o = {};
    for (const k of Object.keys(v)) o[k] = revive(v[k]);
    return o;
  }
  return v;
}

const S = {
  shot: null,
  fps: 30,
  steps: 0,
  tracks: [],
  inputs: [],
  pending: [],
  cam: { x: 0, y: 0, z: 0, ppu: 12, az: 45, pos: false, zoom: false, turn: false },
  cursor: null,
  enc: null,
  mux: null,
  gop: 60,
  encoded: 0,
  mp4: null,
  errors: [],
  api: null,
  anims: new WeakMap(),
};

function note(where, e) {
  const msg = `${where}: ${e?.message || e}`;
  if (S.errors.length < 50) S.errors.push(msg);
  console.error('[capture]', msg);
}

// ---- what shot functions get ------------------------------------------------------------------------
function makeApi() {
  const a = app();
  const mod = {};
  for (const m of a.sceneApi?.modules || []) if (m?.name) mod[m.name] = m;
  const ctl = a.controls;
  return {
    app: a,
    isle: isle(),
    rig: a.rig,
    env: a.env,
    world: a.world,
    engine: a.engine,
    hud: a.hud,
    controls: ctl,
    mod,
    layout: a.sceneApi?.layout || null,
    anchors: { ...(mod.props?.anchors || {}), ...(mod.buildings?.anchors || {}) },
    cat: ctl?._dbg?.cat || null,
    farmer: ctl?._dbg?.farmer || null,
    heightAt: (x, z) => a.world.heightAt(x, z),
    /** scratch space for a shot's own functions (cleared at setup) */
    state: {},
    /** end the walk a character is on (all walks without who) */
    stop(who) {
      for (const o of S.tracks) if (o.type === 'walk' && o.state === 'active' && (!who || o.kind === who)) endWalk(o);
    },
    /** screen-aligned ground axes at azimuth az (default the camera's): right and forward (up the screen) */
    axes(az = a.rig.azimuth) {
      const r = az * DEG;
      return { right: [Math.cos(r), -Math.sin(r)], fwd: [-Math.sin(r), -Math.cos(r)] };
    },
  };
}

// ---- camera ---------------------------------------------------------------------------------------
function applyCam() {
  const rig = app().rig;
  const c = S.cam;
  if (c.pos) {
    rig.goal.target.set(c.x, c.y, c.z);
    rig.target.set(c.x, c.y, c.z);
  }
  if (c.zoom) {
    rig.goal.ppu = c.ppu;
    rig.ppu = c.ppu;
  }
  if (c.turn) {
    rig.goal.azimuth = c.az;
    rig.azimuth = c.az;
  }
}
/** move the camera target onto the art pixel grid, so a still's art pixels line up with the image's own grid */
function snapCam() {
  const c = S.cam;
  const rig = app().rig;
  const a = c.az * DEG;
  const e = rig.elevation * DEG;
  const right = [Math.cos(a), 0, -Math.sin(a)];
  const up = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)];
  const tx = (c.x * right[0] + c.z * right[2]) * c.ppu;
  const ty = (c.x * up[0] + c.y * up[1] + c.z * up[2]) * c.ppu;
  const fx = (Math.round(tx) - tx) / c.ppu;
  const fy = (Math.round(ty) - ty) / c.ppu;
  c.x += right[0] * fx + up[0] * fy;
  c.y += up[1] * fy;
  c.z += right[2] * fx + up[2] * fy;
}
function camFromRig() {
  const rig = app().rig;
  const c = S.cam;
  if (!c.pos) {
    c.x = rig.target.x;
    c.y = rig.target.y;
    c.z = rig.target.z;
  }
  if (!c.zoom) c.ppu = rig.ppu;
  if (!c.turn) c.az = rig.azimuth;
}

// ---- the timeline ----------------------------------------------------------------------------------
const INPUT_KEYS = ['cursor', 'move', 'click', 'key'];
function compile(timeline) {
  const tracks = [];
  const inputs = [];
  for (const e of timeline || []) {
    const at = Number(e.at) || 0;
    const dur = Math.max(0, Number(e.dur) || 0);
    const ease = typeof e.ease === 'function' ? e.ease : EASE[e.ease] || EASE.inOutSine;
    const base = { at, dur, ease, state: 'pending' };
    if (e.camera) tracks.push({ ...base, type: 'camera', to: e.camera });
    if (e.hour !== undefined) tracks.push({ ...base, type: 'hour', to: Number(e.hour), back: !!e.back });
    if (e.weather !== undefined) tracks.push({ ...base, dur: 0, type: 'weather', value: e.weather, instant: !!e.instant });
    if (e.season !== undefined) tracks.push({ ...base, dur: 0, type: 'season', value: e.season, instant: !!e.instant });
    if (e.clock !== undefined) tracks.push({ ...base, dur: 0, type: 'clock', value: e.clock });
    if (e.mode !== undefined) tracks.push({ ...base, dur: 0, type: 'mode', value: e.mode, keepCam: !!e.camera });
    if (e.teleport) tracks.push({ ...base, dur: 0, type: 'teleport', value: e.teleport });
    if (e.walk) tracks.push({ ...base, dur: 0, type: 'walk', path: e.walk, run: !!e.run, who: e.who, look: e.look, arrive: e.arrive, maxT: e.maxT });
    if (e.stop) tracks.push({ ...base, dur: 0, type: 'stop', who: e.who });
    if (e.jump) tracks.push({ ...base, dur: 0, type: 'jump', value: e.jump, who: e.who });
    if (e.use) tracks.push({ ...base, dur: 0, type: 'use' });
    if (e.hud && typeof e.hud === 'string') tracks.push({ ...base, dur: 0, type: 'hud', value: e.hud });
    if (typeof e.call === 'function') tracks.push({ ...base, dur, type: 'call', fn: e.call });
    if (e.cursor !== undefined) inputs.push({ at, type: 'cursor', value: e.cursor, fired: false });
    if (e.move !== undefined) inputs.push({ at, type: 'move', target: e.move, dur: e.dur, ease: EASE[e.ease] || EASE.inOutCubic, fired: false });
    if (e.click !== undefined) inputs.push({ at, type: 'click', target: e.click, dur: e.dur, ease: EASE[e.ease] || EASE.inOutCubic, hold: e.hold, fired: false });
    if (e.key) inputs.push({ at, type: 'key', code: e.key, shift: !!e.shift, fired: false });
  }
  tracks.sort((a, b) => a.at - b.at);
  inputs.sort((a, b) => a.at - b.at);
  return { tracks, inputs };
}

function seasonOf(v) {
  if (typeof v === 'string' && v in SEASON) return SEASON[v];
  return ((Math.round(Number(v)) % 4) + 4) % 4;
}

function beginTrack(tr, t) {
  const a = app();
  const { env, rig, world } = a;
  const ctl = a.controls;
  const c = S.cam;
  switch (tr.type) {
    case 'camera': {
      const to = typeof tr.to === 'function' ? tr.to(S.api, t) || {} : tr.to;
      camFromRig();
      if (to.follow) c.pos = false;
      for (const r of [].concat(to.release || [])) {
        if (r === 'pos') c.pos = false;
        if (r === 'ppu' || r === 'zoom') c.zoom = false;
        if (r === 'az' || r === 'turn') c.turn = false;
      }
      const from = { x: c.x, y: c.y, z: c.z, ppu: c.ppu, az: c.az };
      const end = {};
      let x = to.x;
      let z = to.z;
      if (to.pan) {
        // [right, up the screen] in metres, along the ground axes of the azimuth at the start of the move
        const r = from.az * DEG;
        x = from.x + Math.cos(r) * to.pan[0] - Math.sin(r) * to.pan[1];
        z = from.z - Math.sin(r) * to.pan[0] - Math.cos(r) * to.pan[1];
      }
      if (to.dx !== undefined || to.dz !== undefined) {
        x = from.x + (to.dx || 0);
        z = from.z + (to.dz || 0);
      }
      if (to.on) {
        // centre on a character (or anything with .x/.z) as it stands when the move starts
        const p = typeof to.on === 'string' ? ctl?._dbg?.[to.on]?.mover?.pos : to.on;
        if (p) {
          x = p.x;
          z = p.z;
          end.y = (p.y ?? world.heightAt(p.x, p.z)) + (to.lift ?? 0.4);
        }
      }
      if (!to.follow && (x !== undefined || z !== undefined || to.y !== undefined)) {
        end.x = x ?? from.x;
        end.z = z ?? from.z;
        // without a y the camera keeps its height above the ground (a pan over a hill stays level with it)
        end.y = to.y ?? end.y ?? world.heightAt(end.x, end.z) + (from.y - world.heightAt(from.x, from.z));
        c.pos = true;
      }
      if (to.ppu !== undefined) {
        end.ppu = Number(to.ppu);
        c.zoom = true;
      }
      if (to.az !== undefined) {
        end.az = Number(to.az);
        c.turn = true;
      }
      if (to.daz !== undefined) {
        end.az = from.az + Number(to.daz);
        c.turn = true;
      }
      tr.from = from;
      tr.end = end;
      break;
    }
    case 'hour':
      // a time-lapse runs forward like a day (22 to 6 passes midnight), or backward with back: true
      tr.from = env.hour;
      tr.d = (((tr.to - tr.from) % 24) + 24) % 24;
      if (tr.back && tr.d > 0) tr.d -= 24;
      break;
    case 'weather':
      if (!WEATHERS.includes(tr.value)) throw new Error(`no weather "${tr.value}"`);
      env.setWeather(tr.value);
      if (tr.instant) for (const w of WEATHERS) env.weights[w] = w === env.weather ? 1 : 0;
      break;
    case 'season':
      env.setSeason(seasonOf(tr.value), tr.instant);
      break;
    case 'clock':
      env.running = tr.value === true || tr.value === 'run';
      break;
    case 'mode':
      ctl?.setMode?.(tr.value);
      if (tr.value !== 'camera' && !tr.keepCam) {
        // a character's own follow camera and play zoom take over (like pressing 1 or 2)
        c.pos = false;
        c.zoom = false;
      }
      break;
    case 'teleport': {
      const v = tr.value;
      ctl?.teleport?.(v.x, v.z, v.who || v.kind || ctl.mode, v.yaw);
      break;
    }
    case 'walk': {
      const pts = typeof tr.path === 'function' ? tr.path(S.api, t) : tr.path;
      tr.kind = tr.who || ctl?.mode;
      tr.pts = (pts || []).map((p) => (Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p.x, z: p.z }));
      if (!tr.pts.length || !ctl?._dbg?.[tr.kind]) throw new Error('walk: no path or no character');
      tr.len = [0];
      for (let i = 1; i < tr.pts.length; i++) tr.len.push(tr.len[i - 1] + Math.hypot(tr.pts[i].x - tr.pts[i - 1].x, tr.pts[i].z - tr.pts[i - 1].z));
      tr.seg = 0;
      tr.t0 = t;
      tr.look = tr.look ?? (tr.kind === 'cat' ? 0.4 : 0.55);
      tr.arrive = tr.arrive ?? 0.1;
      tr.maxT = tr.maxT ?? tr.len[tr.len.length - 1] / 0.5 + 4;
      for (const o of S.tracks) if (o !== tr && o.type === 'walk' && o.state === 'active' && o.kind === tr.kind) o.state = 'done';
      tr.state = 'active';
      return;
    }
    case 'stop':
      for (const o of S.tracks) if (o.type === 'walk' && o.state === 'active' && (!tr.who || o.kind === tr.who)) endWalk(o);
      break;
    case 'jump': {
      const who = tr.who || ctl?.mode;
      const ch = ctl?._dbg?.[who];
      if (tr.value && typeof tr.value === 'object' && ch) {
        const tx = tr.value.toward?.[0] ?? tr.value.x;
        const tz = tr.value.toward?.[1] ?? tr.value.z;
        if (tx !== undefined && tz !== undefined) ch.actor.face(tx, tz);
      }
      if (who === ctl?.mode) ctl.jump?.();
      else ch?.jump?.();
      break;
    }
    case 'use':
      ctl?.use?.();
      break;
    case 'hud': {
      const h = a.hud;
      if (!h) break;
      const [cmd, arg] = tr.value.split(':');
      if (cmd === 'wake') h.wake();
      else if (cmd === 'away') h.away();
      else if (cmd === 'open') h.open(arg);
      else if (cmd === 'close') h.open(null);
      else if (cmd === 'hide') h.setHidden(true);
      else if (cmd === 'show') h.setHidden(false);
      break;
    }
    case 'call':
      if (!(tr.dur > 0)) tr.fn(S.api, t, 1); // a call with a dur runs every step instead (applyTrack)
      break;
  }
  // tweens (camera, hour) apply their end at once when they have no dur
  tr.state = tr.dur > 0 || tr.type === 'camera' || tr.type === 'hour' ? 'active' : 'done';
}

function applyTrack(tr, t) {
  const u = tr.dur > 0 ? clamp((t - tr.at) / tr.dur, 0, 1) : 1;
  const k = tr.ease(u);
  const c = S.cam;
  switch (tr.type) {
    case 'camera': {
      const f = tr.from;
      const e = tr.end;
      if (e.x !== undefined) {
        c.x = lerp(f.x, e.x, k);
        c.y = lerp(f.y, e.y, k);
        c.z = lerp(f.z, e.z, k);
      }
      if (e.ppu !== undefined) c.ppu = Math.exp(lerp(Math.log(f.ppu), Math.log(e.ppu), k)); // zoom evenly, like the rig
      if (e.az !== undefined) c.az = lerp(f.az, e.az, k);
      break;
    }
    case 'hour':
      app().env.setHour(tr.from + tr.d * k);
      break;
    case 'call':
      tr.fn(S.api, t, k);
      break;
  }
  if (u >= 1) tr.state = 'done';
}

// ---- walking a path: a gentle pure-pursuit follower over the controls' debug walk ----------------------
function endWalk(tr) {
  const ctl = app().controls;
  const ch = ctl?._dbg?.[tr.kind];
  if (tr.kind === ctl?.mode) ctl.debugWalk(0, 0, 0);
  else if (ch) {
    ch.mover.input.set(0, 0);
    ch.mover.running = false;
  }
  tr.state = 'done';
}
function walkStep(tr, t) {
  const ctl = app().controls;
  const ch = ctl?._dbg?.[tr.kind];
  if (!ch) return endWalk(tr);
  const p = ch.mover.pos;
  const P = tr.pts;
  const n = P.length;
  const total = tr.len[n - 1];
  // closest point on the path, never going back more than a segment
  let best = { d: Infinity, s: 0, seg: tr.seg };
  for (let i = Math.max(0, tr.seg - 1); i < Math.min(n - 1, tr.seg + 4); i++) {
    const a = P[i];
    const b = P[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const l2 = vx * vx + vz * vz || 1e-9;
    const u = clamp(((p.x - a.x) * vx + (p.z - a.z) * vz) / l2, 0, 1);
    const d = Math.hypot(a.x + vx * u - p.x, a.z + vz * u - p.z);
    if (d < best.d) best = { d, s: tr.len[i] + Math.sqrt(l2) * u, seg: i };
  }
  if (n === 1) best = { d: Math.hypot(P[0].x - p.x, P[0].z - p.z), s: 0, seg: 0 };
  tr.seg = best.seg;
  const last = P[n - 1];
  const dl = Math.hypot(last.x - p.x, last.z - p.z);
  if (dl <= tr.arrive || (best.s >= total - 1e-3 && dl < 0.3) || t - tr.t0 > tr.maxT) return endWalk(tr);
  // aim a little ahead along the path
  let s = Math.min(total, best.s + tr.look);
  let aim = last;
  for (let i = 0; i < n - 1; i++) {
    if (s <= tr.len[i + 1] + 1e-9) {
      const seg = tr.len[i + 1] - tr.len[i] || 1e-9;
      const u = (s - tr.len[i]) / seg;
      aim = { x: lerp(P[i].x, P[i + 1].x, u), z: lerp(P[i].z, P[i + 1].z, u) };
      break;
    }
  }
  if (n === 1) aim = last;
  const dx = aim.x - p.x;
  const dz = aim.z - p.z;
  if (Math.hypot(dx, dz) < 1e-4) return;
  if (tr.kind === ctl.mode) ctl.debugWalk(dx, dz, 0.25, tr.run);
  else {
    const l = Math.hypot(dx, dz);
    ch.mover.input.set(dx / l, dz / l);
    ch.mover.running = tr.run;
  }
}

function beforeStep(t) {
  for (const tr of S.tracks) {
    if (tr.state === 'done') continue;
    try {
      if (tr.state === 'pending') {
        if (tr.at > t + 1e-9) continue;
        beginTrack(tr, t);
        if (tr.state !== 'active') continue;
      }
      if (tr.type === 'walk') walkStep(tr, t);
      else applyTrack(tr, t);
    } catch (e) {
      tr.state = 'done';
      note(`${tr.type} at ${tr.at}s`, e);
    }
  }
}

// ---- the drawn cursor (a DOM arrow above the HUD) and the input it stands for -------------------------
const ARROW =
  '<svg xmlns="http://www.w3.org/2000/svg" width="19" height="28" viewBox="-1.5 -1.5 15.5 22.5" style="display:block;overflow:visible">' +
  '<path d="M0 0 L0 16.6 L3.9 12.9 L6.6 19.2 L9.4 18 L6.8 11.8 L12.2 11.8 Z" fill="#ffffff" stroke="#141823" stroke-width="1.25" stroke-linejoin="round"/>' +
  '</svg>';
function makeCursor(scale = 1) {
  const root = document.createElement('div');
  root.id = 'cap-cursor';
  root.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;opacity:0;will-change:transform,opacity;';
  const ring = document.createElement('div');
  ring.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;border-radius:50%;border:2px solid rgba(255,255,255,0.9);box-shadow:0 0 0 1px rgba(20,24,35,0.35);opacity:0;transform:translate(-50%,-50%);';
  const arrow = document.createElement('div');
  arrow.style.cssText = `position:absolute;left:-1px;top:-1px;transform-origin:1px 1px;filter:drop-shadow(0 1px 1.4px rgba(20,24,35,0.45));transform:scale(${scale});`;
  arrow.innerHTML = ARROW;
  root.append(ring, arrow);
  document.body.appendChild(root);
  return { root, ring, arrow, scale, x: -100, y: -100, vis: 0, visGoal: 0, visT: 0, visFrom: 0, glide: null, presses: [], sentX: null, sentY: null };
}

function resolveTarget(tg) {
  const W = innerWidth;
  const H = innerHeight;
  if (Array.isArray(tg)) return { x: tg[0] * W, y: tg[1] * H };
  if (typeof tg === 'string') return elementPoint(HUD[tg] || tg, 0.5, 0.5, 0, 0);
  if (tg && typeof tg === 'object') {
    if (tg.sel) return elementPoint(HUD[tg.sel] || tg.sel, tg.fx ?? 0.5, tg.fy ?? 0.5, tg.dx || 0, tg.dy || 0);
    if (tg.world) {
      const a = app();
      const p = a.engine.project({ x: tg.world[0], y: tg.world[1], z: tg.world[2] }, a.rig);
      return { x: p.x + (tg.dx || 0), y: p.y + (tg.dy || 0) };
    }
    if (tg.x !== undefined) return { x: tg.x, y: tg.y };
  }
  return null;
}
function elementPoint(sel, fx, fy, dx, dy) {
  const el = document.querySelector(sel);
  if (!el) {
    note('cursor', new Error(`nothing matches ${sel}`));
    return null;
  }
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width * fx + dx, y: r.top + r.height * fy + dy };
}

function cursorShow(on, t) {
  const c = S.cursor;
  if (!c) return;
  const goal = on ? 1 : 0;
  if (c.visGoal === goal) return;
  c.visFrom = c.vis;
  c.visGoal = goal;
  c.visT = t;
}
function startGlide(target, t, dur, ease) {
  const c = S.cursor;
  const p = resolveTarget(target);
  if (!c || !p) return null;
  const dist = Math.hypot(p.x - c.x, p.y - c.y);
  if (dist < 2) {
    c.glide = null;
    return null;
  }
  const d = dur ?? clamp(0.32 + dist / 1200, 0.4, 1.15);
  c.glide = { t0: t, dur: d, x0: c.x, y0: c.y, target, last: p, ease: ease || EASE.inOutCubic };
  return c.glide;
}
function cursorAt(t) {
  const c = S.cursor;
  if (!c) return;
  if (c.visGoal !== c.vis) c.vis = lerp(c.visFrom, c.visGoal, clamp((t - c.visT) / 0.22, 0, 1));
  const g = c.glide;
  if (!g) return;
  const u = clamp((t - g.t0) / g.dur, 0, 1);
  const e = g.ease(u);
  const p1 = resolveTarget(g.target) || g.last;
  g.last = p1;
  // a gentle arc, like a hand moving a mouse: the control point sits off the straight line, bowing upwards
  const dx = p1.x - g.x0;
  const dy = p1.y - g.y0;
  const dist = Math.hypot(dx, dy) || 1;
  let nx = dy / dist;
  let ny = -dx / dist;
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  const bend = Math.min(60, dist * 0.09);
  const cx = (g.x0 + p1.x) / 2 + nx * bend;
  const cy = (g.y0 + p1.y) / 2 + ny * bend;
  const m = 1 - e;
  c.x = m * m * g.x0 + 2 * m * e * cx + e * e * p1.x;
  c.y = m * m * g.y0 + 2 * m * e * cy + e * e * p1.y;
  if (u >= 1) c.glide = null;
}
function cursorDraw(t) {
  const c = S.cursor;
  if (!c) return;
  const x = Math.round(c.x * 4) / 4;
  const y = Math.round(c.y * 4) / 4;
  c.root.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  c.root.style.opacity = String(Math.round(c.vis * 1000) / 1000);
  // a press: the arrow dips a little at its tip, and a soft ring opens from the tip and fades
  let dip = 0;
  let ringU = -1;
  for (const p of c.presses) {
    const dt = t - p;
    if (dt < 0) continue;
    if (dt < 0.06) dip = Math.max(dip, dt / 0.06);
    else if (dt < 0.26) dip = Math.max(dip, 1 - EASE.inOutSine((dt - 0.06) / 0.2));
    if (dt < 0.42) ringU = dt / 0.42;
  }
  c.arrow.style.transform = `scale(${(c.scale * (1 - 0.13 * dip)).toFixed(4)})`;
  if (ringU >= 0) {
    const r = (5 + 15 * EASE.outCubic(ringU)) * c.scale;
    c.ring.style.width = c.ring.style.height = `${(r * 2).toFixed(2)}px`;
    c.ring.style.opacity = String((0.85 * (1 - ringU) ** 1.5).toFixed(3));
  } else c.ring.style.opacity = '0';
}

// ---- CSS animations follow the virtual clock ------------------------------------------------------
// Every CSS transition and animation in the page (the HUD's panels, toasts, value swaps, the bar tucking away) is
// paused and moved by hand to the capture clock, so it plays at video speed however long a frame takes to capture.
function stepAnims(now, finishAll = false) {
  let list = [];
  try {
    list = document.getAnimations();
  } catch {
    return;
  }
  for (const an of list) {
    let rec = S.anims.get(an);
    if (!rec) {
      rec = { start: now };
      S.anims.set(an, rec);
      try {
        an.pause();
      } catch {}
    }
    if (rec.done) continue;
    let end = Infinity;
    try {
      end = an.effect?.getComputedTiming?.().endTime ?? Infinity;
    } catch {}
    const local = (now - rec.start) * (an.playbackRate || 1);
    try {
      if (Number.isFinite(end) && (finishAll || local >= end)) {
        an.finish();
        rec.done = true;
      } else an.currentTime = finishAll && !Number.isFinite(end) ? 0 : local;
    } catch {}
  }
}

// ---- the encoder (WebCodecs H.264 into mp4-muxer, all in memory) ----------------------------------------
async function startEncoder(o) {
  const { Muxer, ArrayBufferTarget } = await import(MUXER_URL);
  const config = { codec: o.codec, width: o.w, height: o.h, bitrate: o.bitrate, framerate: o.fps, latencyMode: 'quality', avc: { format: 'avc' } };
  if (o.hw) config.hardwareAcceleration = o.hw; // 'prefer-hardware' | 'prefer-software' (default: Chrome picks)
  if (o.qp) {
    // constant quality: every frame at this quantizer (lower = finer, bigger files)
    config.bitrateMode = 'quantizer';
    delete config.bitrate;
  }
  S.qp = o.qp || 0;
  const sup = await VideoEncoder.isConfigSupported(config);
  if (!sup.supported) throw new Error(`this Chrome cannot encode ${JSON.stringify(config)}`);
  S.mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: o.w, height: o.h, frameRate: o.fps }, fastStart: 'in-memory' });
  S.enc = new VideoEncoder({
    output: (chunk, meta) => S.mux.addVideoChunk(chunk, meta),
    error: (e) => note('encoder', e),
  });
  S.enc.configure(config);
  S.gop = Math.max(1, Math.round(o.fps * (o.keyEvery ?? 2)));
  S.encoded = 0;
  S.mp4 = null;
  return config;
}
async function encodeFrame(source, k) {
  const enc = S.enc;
  if (!enc) return;
  const frame = source instanceof VideoFrame ? source : new VideoFrame(source, { timestamp: Math.round((k * 1e6) / S.fps), duration: Math.round(1e6 / S.fps) });
  const dead = () => {
    if (enc.state !== 'closed') return false;
    frame.close();
    throw new Error(`the encoder stopped (${S.errors[S.errors.length - 1] || 'no reason given'})`);
  };
  dead();
  while (enc.encodeQueueSize > 6) {
    // wait for the encoder to catch up (real time: the page's own timers are on the capture clock)
    await new Promise((r) => {
      enc.addEventListener('dequeue', r, { once: true });
      clock().realSetTimeout(r, 200);
    });
    dead();
  }
  enc.encode(frame, S.qp ? { keyFrame: k % S.gop === 0, avc: { quantizer: S.qp } } : { keyFrame: k % S.gop === 0 });
  frame.close();
  S.encoded++;
}

// ---- the API the CLI drives ------------------------------------------------------------------------
const cap = {
  EASE,
  HUD,
  get errors() {
    return S.errors;
  },

  /** set the island up for a shot: size check, start state, warm-up, the cursor and the encoder */
  async setup(raw) {
    const shot = revive(raw);
    const a = app();
    const I = isle();
    S.shot = shot;
    S.errors = [];
    S.fps = shot.fps || 30;
    clock().start();
    I.hold(true);
    const eng = a.engine;
    if (shot.dpr > 2) eng.fitCanvas(innerWidth, innerHeight, shot.dpr); // app.js caps the device scale at 2
    const out = eng.out;
    if (out.w !== shot.w || out.h !== shot.h || out.ps !== shot.px)
      throw new Error(`the canvas is ${out.w}x${out.h} at ${out.ps} px per art pixel, the shot wants ${shot.w}x${shot.h} at ${shot.px}`);
    try {
      await document.fonts?.ready;
    } catch {}
    S.api = makeApi();
    const { env, rig, world } = a;
    const ctl = a.controls;
    const hud = a.hud;
    const s = shot.start || {};

    // the HUD as a player would first see it: no panel open, the bar awake (or tucked away if asked)
    if (hud) {
      hud.open(null);
      hud.setHelp(false);
      if (hud.state.hidden) hud.setHidden(false);
      if (s.drift !== undefined) hud.setDrift(!!s.drift);
    }
    if (s.hour !== undefined) env.setHour(Number(s.hour));
    if (s.season !== undefined) env.setSeason(seasonOf(s.season), true);
    if (s.weather !== undefined) env.setWeather(s.weather);
    if (s.clock !== undefined) env.running = s.clock === true || s.clock === 'run';
    if (s.mode) ctl?.setMode?.(s.mode);
    for (const who of ['farmer', 'cat']) {
      const p = s[who];
      if (!p || !ctl?._dbg?.[who]) continue;
      let pt = p;
      if (typeof p === 'function') pt = p(S.api, 0);
      if (pt && pt.x !== undefined) ctl.teleport(pt.x, pt.z, who, pt.yaw);
      if (pt?.posture) ctl._dbg[who].setPosture?.(pt.posture);
    }
    if (typeof s.call === 'function') s.call(S.api, 0);
    const c = (typeof s.camera === 'function' ? s.camera(S.api, 0) : s.camera) || {};
    const placed = c.x !== undefined || c.z !== undefined;
    if (!s.mode && placed) ctl?.setMode?.('camera'); // a placed camera with no character named: the free camera

    // camera: what the start names is held by the capture; the rest is the game's own (the follow camera)
    const cam = S.cam;
    cam.x = rig.goal.target.x;
    cam.y = rig.goal.target.y;
    cam.z = rig.goal.target.z;
    cam.ppu = rig.goal.ppu;
    cam.az = rig.goal.azimuth;
    cam.pos = cam.zoom = cam.turn = false;
    if (placed && !c.follow) {
      cam.x = c.x ?? cam.x;
      cam.z = c.z ?? cam.z;
      cam.y = c.y ?? world.heightAt(cam.x, cam.z);
      cam.pos = true;
    }
    if (c.ppu !== undefined) {
      cam.ppu = Number(c.ppu);
      cam.zoom = true;
    }
    if (c.az !== undefined) {
      cam.az = Number(c.az);
      cam.turn = true;
    }
    if (cam.pos && shot.snap !== false) snapCam();
    env.settle();
    applyCam();
    rig.cut();

    // warm-up: the world runs a moment before frame 0 (rain fills the air, animals move, the follow camera settles)
    const hudOn = !!(hud && shot.hud);
    const nWarm = Math.round((shot.warmup ?? 2) / STEP);
    for (let i = 0; i < nWarm; i++) {
      clock().advance(1000 * STEP);
      if (hudOn) s.hudAway ? hud.away() : hud.wake();
      I.tick(STEP);
      applyCam();
      if (i % 4 === 3) stepAnims(clock().now);
    }
    stepAnims(clock().now, true);
    if (hudOn && !s.hudAway) hud.wake();

    // the timeline starts now
    const { tracks, inputs } = compile(shot.timeline);
    S.tracks = tracks;
    S.inputs = inputs;
    S.pending = [];
    S.steps = 0;
    S.cursor?.root?.remove();
    S.cursor = null;
    if (inputs.some((x) => x.type !== 'key') || s.cursor) {
      S.cursor = makeCursor(shot.cursorScale ?? 1);
      const p = s.cursor ? resolveTarget(s.cursor) : { x: innerWidth * 0.5, y: innerHeight * 0.62 };
      if (p) {
        S.cursor.x = p.x;
        S.cursor.y = p.y;
      }
      if (s.cursor) S.cursor.vis = S.cursor.visGoal = 1;
    }
    beforeStep(0);
    applyCam();

    let encoder = null;
    if (shot.encode) encoder = await startEncoder({ w: shot.w, h: shot.h, fps: S.fps, bitrate: shot.bitrate, codec: shot.codec, keyEvery: shot.keyEvery, hw: shot.hw, qp: shot.qp });
    return { w: out.w, h: out.h, ps: out.ps, low: eng.low, css: [innerWidth, innerHeight], dpr: devicePixelRatio, encoder, tracks: tracks.length, inputs: inputs.length, errors: S.errors };
  },

  /** the input frame k needs, in order: { type: 'move' | 'down' | 'up', x, y } and { type: 'key', code, shift } */
  plan(k) {
    const t = k / S.fps;
    const out = [];
    const c = S.cursor;
    for (const tr of S.inputs) {
      if (tr.fired || tr.at > t + 1e-9) continue;
      tr.fired = true;
      try {
        if (tr.type === 'key') out.push({ type: 'key', code: tr.code, shift: tr.shift });
        else if (tr.type === 'cursor') {
          if (tr.value === 'hide') cursorShow(false, t);
          else if (tr.value === 'show') cursorShow(true, t);
          else {
            const p = resolveTarget(tr.value);
            if (p && c) {
              c.x = p.x;
              c.y = p.y;
              c.glide = null;
            }
            cursorShow(true, t);
          }
        } else if (tr.type === 'move') {
          cursorShow(true, t);
          startGlide(tr.target, t, tr.dur, tr.ease);
        } else if (tr.type === 'click') {
          cursorShow(true, t);
          const g = startGlide(tr.target, t, tr.dur, tr.ease);
          S.pending.push({ t: g ? g.t0 + g.dur + 0.06 : t, kind: 'down', hold: tr.hold ?? 0.1 });
        }
      } catch (e) {
        note(`${tr.type} at ${tr.at}s`, e);
      }
    }
    if (c) {
      cursorAt(t);
      const inside = c.x >= 0 && c.y >= 0 && c.x < innerWidth && c.y < innerHeight;
      const x = Math.round(c.x * 100) / 100;
      const y = Math.round(c.y * 100) / 100;
      if (inside && c.visGoal > 0 && (x !== c.sentX || y !== c.sentY)) {
        out.push({ type: 'move', x, y });
        c.sentX = x;
        c.sentY = y;
      }
    }
    for (const p of S.pending) {
      if (p.done || p.t > t + 1e-9) continue;
      p.done = true;
      const x = c ? Math.round(c.x * 100) / 100 : innerWidth / 2;
      const y = c ? Math.round(c.y * 100) / 100 : innerHeight / 2;
      if (p.kind === 'down') {
        out.push({ type: 'down', x, y });
        c?.presses.push(p.t);
        S.pending.push({ t: p.t + p.hold, kind: 'up' });
      } else out.push({ type: 'up', x, y });
    }
    return out;
  },

  /** advance to frame k's time, draw it, and (canvas path) encode it */
  async frame(k, opts = {}) {
    const a = app();
    const I = isle();
    const target = Math.floor((k * 60) / S.fps + 1e-6);
    while (S.steps < target) {
      S.steps++;
      const t = S.steps * STEP;
      clock().advance(1000 * STEP);
      beforeStep(t);
      I.tick(STEP);
      applyCam();
    }
    const t = k / S.fps;
    cursorDraw(t);
    stepAnims(clock().now);
    I.render();
    let png = null;
    if (opts.keep) png = a.engine.canvas.toDataURL('image/png'); // the exact frame, for a side by side with the decoded video
    if (S.shot.path === 'canvas' && S.enc && opts.encode !== false) {
      // read the canvas in the same task as the draw (the WebGL buffer is not preserved)
      const vf = new VideoFrame(a.engine.canvas, { timestamp: Math.round((k * 1e6) / S.fps), duration: Math.round(1e6 / S.fps) });
      await encodeFrame(vf, k);
    }
    return { t, steps: S.steps, png, errors: S.errors.length };
  },

  /** screen path: the CLI's screenshot of frame k, decoded and encoded */
  async addPng(b64, k) {
    const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
    const bmp = await createImageBitmap(blob);
    const vf = new VideoFrame(bmp, { timestamp: Math.round((k * 1e6) / S.fps), duration: Math.round(1e6 / S.fps) });
    bmp.close();
    await encodeFrame(vf, k);
    return S.encoded;
  },

  /** flush the encoder and close the MP4; returns its size and how many chunks chunk(i) hands out */
  async finish() {
    if (!S.enc) return { bytes: 0, chunks: 0, errors: S.errors };
    await S.enc.flush();
    S.enc.close();
    S.enc = null;
    S.mux.finalize();
    S.mp4 = new Uint8Array(S.mux.target.buffer);
    S.mux = null;
    return { bytes: S.mp4.byteLength, chunks: Math.ceil(S.mp4.byteLength / CHUNK), frames: S.encoded, errors: S.errors };
  },
  /** base64 of the MP4's i-th chunk */
  chunk(i) {
    const part = S.mp4.subarray(i * CHUNK, (i + 1) * CHUNK);
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1] || '');
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(new Blob([part]));
    });
  },

  /** where things are (debugging shots) */
  state() {
    const a = app();
    const ctl = a.controls;
    const pos = (w) => {
      const m = ctl?._dbg?.[w]?.mover;
      return m ? { x: +m.pos.x.toFixed(3), y: +m.y.toFixed(3), z: +m.pos.z.toFixed(3), air: !!m.air } : null;
    };
    return {
      time: a.time,
      hour: a.env.hour,
      weather: a.env.weather,
      season: a.env.season,
      mode: ctl?.mode,
      cam: { x: a.rig.target.x, y: a.rig.target.y, z: a.rig.target.z, ppu: a.rig.ppu, az: a.rig.azimuth },
      cat: pos('cat'),
      farmer: pos('farmer'),
      cursor: S.cursor ? { x: S.cursor.x, y: S.cursor.y, vis: S.cursor.vis } : null,
      hud: a.hud?.state || null,
      panel: (() => {
        const el = document.querySelector('.hud-panel.is-open');
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { opacity: +cs.opacity, transform: cs.transform };
      })(),
      clock: clock().now,
    };
  },
};

export function install() {
  window.__cap = cap;
  return true;
}
