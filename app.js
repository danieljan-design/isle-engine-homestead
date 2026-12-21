import * as THREE from 'three';
import { IsleEngine } from './engine/core.js';
import { CameraRig } from './engine/camera.js';
import { Env } from './engine/env.js';
import { World } from './engine/world.js';
import { U } from './engine/material.js';

// Boot: engine, camera, time/weather/season, the scene, and the frame loop.
// Debug and automation hooks live on window.__isle (used by tools/shot.mjs).

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const engine = new IsleEngine(canvas);
const rig = new CameraRig();
const env = new Env();
const world = new World();
const scene = new THREE.Scene();
scene.matrixWorldAutoUpdate = true;

if (params.has('shot')) document.body.classList.add('shot');

const app = {
  engine, rig, env, world, scene, U,
  sceneName: params.get('scene') || 'homestead',
  paused: false,
  time: 0, // simulation time (seconds)
  sceneApi: null,
  ready: false,
  keys: new Set(),
  // capture mode (tools/capture.mjs sets window.__isleCapture before this file runs): the live loop idles and
  // only __isle.tick() and __isle.render() move and draw the world, one exact step at a time
  capturing: window.__isleCapture === true,
};
window.__app = app;

function resize() {
  const r = canvas.getBoundingClientRect();
  engine.fitCanvas(Math.max(2, r.width), Math.max(2, r.height));
}
window.addEventListener('resize', resize);
resize();

// ---- URL state ---------------------------------------------------------------------------------
function applyParams() {
  if (params.has('hour')) env.setHour(parseFloat(params.get('hour')));
  if (params.has('season')) env.setSeason(parseInt(params.get('season'), 10), true);
  if (params.has('weather')) env.setWeather(params.get('weather'));
  if (params.has('px')) engine.look.pixelSize = parseFloat(params.get('px'));
  const g = rig.goal;
  if (params.has('x')) g.target.x = parseFloat(params.get('x'));
  if (params.has('z')) g.target.z = parseFloat(params.get('z'));
  if (params.has('y')) g.target.y = parseFloat(params.get('y'));
  if (params.has('ppu')) g.ppu = parseFloat(params.get('ppu'));
  if (params.has('az')) g.azimuth = parseFloat(params.get('az'));
  env.settle();
  rig.cut();
}

// ---- the frame loop ----------------------------------------------------------------------------
const FIXED = 1 / 60;
function step(dt) {
  app.time += dt;
  env.update(dt);
  world.update(dt, app.time, env);
  app.sceneApi?.update?.(dt, app.time);
  app.controls?.update?.(dt);
  rig.update(dt);
}
function draw() {
  const post = env.apply({});
  if (app.sceneApi?.post) app.sceneApi.post(post, env);
  engine.render(scene, rig, post, app.time);
}

let last = performance.now();
let acc = 0;
function frame(now) {
  if (app.capturing) {
    // capture mode: nothing steps, draws or calls app.onFrame on its own (see __isle.hold / tick)
    last = now;
    acc = 0;
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!app.paused) {
    acc += dt;
    let n = 0;
    while (acc >= FIXED && n < 4) {
      step(FIXED);
      acc -= FIXED;
      n++;
    }
    if (n === 4) acc = 0;
  }
  draw();
  app.onFrame?.(dt);
  requestAnimationFrame(frame);
}

// ---- basic free camera (the controls module replaces this) -------------------------------------
function basicControls() {
  const keys = app.keys;
  window.addEventListener('keydown', (e) => keys.add(e.code));
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    rig.goal.ppu *= Math.exp(-e.deltaY * 0.0015);
  }, { passive: false });
  let drag = null;
  // pointer capture can throw (the pointer is already gone, synthetic events): dragging works without it
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
  });
  const endDrag = (e) => {
    drag = null;
    try {
      if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {}
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY };
    const k = 1 / (rig.ppu / engine.look.pixelSize);
    const { fwd, right } = rig.groundAxes();
    const s = Math.sin((rig.elevation * Math.PI) / 180);
    rig.goal.target.addScaledVector(right, -dx * k).addScaledVector(fwd, (dy * k) / s);
    rig.target.copy(rig.goal.target);
  });
  // [ and ] turn the camera 90 degrees (the shared key map); the HUD owns the time keys
  window.addEventListener('keydown', (e) => {
    if (e.code === 'BracketLeft') rig.goal.azimuth = (((rig.goal.azimuth - 90) % 360) + 360) % 360;
    if (e.code === 'BracketRight') rig.goal.azimuth = (rig.goal.azimuth + 90) % 360;
  });
  app.controls = {
    update(dt) {
      const { fwd, right } = rig.groundAxes();
      const sp = (60 / rig.ppu) * dt * (keys.has('ShiftLeft') ? 2.5 : 1);
      if (keys.has('KeyW') || keys.has('ArrowUp')) rig.goal.target.addScaledVector(fwd, sp);
      if (keys.has('KeyS') || keys.has('ArrowDown')) rig.goal.target.addScaledVector(fwd, -sp);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) rig.goal.target.addScaledVector(right, -sp);
      if (keys.has('KeyD') || keys.has('ArrowRight')) rig.goal.target.addScaledVector(right, sp);
    },
  };
}

// ---- automation hooks --------------------------------------------------------------------------
let readyResolve;
const readyPromise = new Promise((r) => (readyResolve = r));
window.__isle = {
  app,
  ready: () => readyPromise,
  /** set({ hour, season, weather, x, z, y, ppu, az, settle }) */
  set(o = {}) {
    if (o.hour !== undefined) env.setHour(o.hour);
    if (o.season !== undefined) env.setSeason(o.season, true);
    if (o.weather !== undefined) env.setWeather(o.weather);
    const g = rig.goal;
    // moving the camera by hand means free camera (pass keepMode: true to stay with the character)
    if ((o.x !== undefined || o.z !== undefined) && !o.keepMode) app.controls?.setMode?.('camera');
    if (o.mode !== undefined) app.controls?.setMode?.(o.mode);
    if (o.x !== undefined) g.target.x = o.x;
    if (o.z !== undefined) g.target.z = o.z;
    if (o.y !== undefined) g.target.y = o.y;
    if (o.ppu !== undefined) g.ppu = o.ppu;
    if (o.az !== undefined) g.azimuth = o.az;
    if (o.y === undefined && (o.x !== undefined || o.z !== undefined)) g.target.y = world.heightAt(g.target.x, g.target.z);
    if (o.settle !== false) {
      env.settle();
      rig.cut();
    }
    draw();
    return true;
  },
  /** run the simulation forward (seconds) without waiting for real time */
  advance(seconds = 1) {
    const n = Math.round(seconds / FIXED);
    for (let i = 0; i < n; i++) step(FIXED);
    draw();
    return app.time;
  },
  render() {
    draw();
  },
  /** capture mode on or off (tools/capture.mjs): while on, the live loop idles; tick() and render() drive the world */
  hold(on = true) {
    app.capturing = !!on;
    return app.capturing;
  },
  /** one simulation step of dt seconds plus the per-frame interface work (app.onFrame), without drawing (capture) */
  tick(dt = FIXED) {
    step(dt);
    app.onFrame?.(dt);
    return app.time;
  },
  /** PNG data URL of exactly what the canvas shows */
  png() {
    draw();
    return canvas.toDataURL('image/png');
  },
  stats() {
    return { ...engine.stats, low: engine.low, out: engine.out, ppu: rig.ppu, target: rig.target.toArray(), hour: env.hour, season: env.seasonValue, weather: env.weather };
  },
};

// ---- start -------------------------------------------------------------------------------------
async function start() {
  const mod = await import(`./scenes/${app.sceneName}/index.js`);
  app.sceneApi = (await mod.build({ engine, rig, env, world, scene, app, params })) || {};
  applyParams();
  // a scene can bring its own controls (player characters, follow camera); otherwise a plain free camera
  if (app.sceneApi.controls) {
    app.controls = app.sceneApi.controls;
    app.controls.init?.(app);
  } else basicControls();
  // the HUD is optional and never allowed to break the world
  try {
    const hud = await import('./ui/hud.js');
    app.hud = (await hud.mountHud?.(app)) || null;
  } catch (e) {
    console.error('[hud] failed to mount', e);
  }
  requestAnimationFrame(frame);
  // let shaders compile and a couple of frames land before reporting ready
  draw();
  await new Promise((r) => setTimeout(r, 50));
  draw();
  app.ready = true;
  readyResolve(true);
}
start().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;left:12px;top:12px;color:#ff8a8a;font:12px monospace;white-space:pre-wrap;z-index:9">${String(e.stack || e)}</pre>`);
});
