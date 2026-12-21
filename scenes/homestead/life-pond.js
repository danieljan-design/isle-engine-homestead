import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { hasRamp, rampLinear } from '../../engine/palette.js';
import { U } from '../../engine/material.js';
import { RigDef, Pose, TAU, clamp, lerp, smooth, turnTo, headingTo, dig, asPoint, lin, wob } from './life-kit.js';

// Pond life: a mother duck with four ducklings in a line, a drake, fish that jump now and then, and
// frogs that sit on lily pads at night, puff their throats and croak. Ducks paddle along smooth loops,
// leave small V-shaped ripples, dabble tail-up, rest by the reeds at night and waddle on the bank
// when the pond is frozen.

// Round B (Nov 6): ducks about 1.6x (10-11 art px at ppu 12, like the reference's duck), ducklings 1.45x,
// frogs and fish to match. Root scales:
const DUCK = 1.9, DUCKLING = 1.6, FROG = 2.0, FISH = 1.5;

function duckRig(bank, kind) {
  const def = new RigDef();
  const drake = kind === 'drake';
  const body = bank.ref('pond', drake ? 'life.duckGrey' : 'life.duckBrown');
  const head = drake ? bank.ref('pond', 'life.duckGreen') : body;
  const chest = drake ? bank.ref('pond', 'life.henBrown') : body;
  const wing = drake ? bank.ref('pond', 'life.duckBrown') : body;
  const bill = bank.ref('pond', 'life.beak');
  const dark = bank.ref('pond', 'life.featherDark');
  const white = bank.ref('pond', 'life.henWhite');
  def.bone('legL', null, [0.05, 0.075, 0.01]);
  def.bone('legR', null, [-0.05, 0.075, 0.01]);
  def.bone('body', null, [0, 0.12, 0]);
  def.bone('head', 'body', [0, 0.2, 0.14]);
  def.bone('tail', 'body', [0, 0.16, -0.16]);
  for (const [bn, sx] of [['legL', 1], ['legR', -1]]) {
    def.part(bn, bill, [sx * 0.05, 0.042, 0.01], [0.026, 0.04, 0.026], [0, 0, 0], 'legs');
    def.part(bn, bill, [sx * 0.05, 0.01, 0.045], [0.04, 0.012, 0.046], [0, 0, 0], 'legs');
  }
  def.part('body', body, [0, 0.14, -0.015], [0.112, 0.085, 0.19]);
  def.part('body', chest, [0, 0.152, 0.12], [0.092, 0.082, 0.085]);
  // a darker wing over the flank, a lighter head (the reference's duck)
  def.part('body', wing, [0.083, 0.17, -0.035], [0.042, 0.054, 0.138], [0.06, 0, 0], null, drake ? 0 : -0.14);
  def.part('body', wing, [-0.083, 0.17, -0.035], [0.042, 0.054, 0.138], [0.06, 0, 0], null, drake ? 0 : -0.14);
  def.part('tail', drake ? dark : body, [0, 0.175, -0.2], [0.05, 0.042, 0.07], [-0.4, 0, 0]);
  if (drake) def.part('tail', dark, [0, 0.215, -0.215], [0.018, 0.03, 0.022]);
  def.part('head', drake ? head : body, [0, 0.236, 0.158], [0.046, 0.062, 0.046], [0, 0, 0], null, drake ? 0 : 0.06);
  def.part('head', head, [0, 0.288, 0.176], [0.053, 0.05, 0.066], [0, 0, 0], null, drake ? 0 : 0.1);
  if (drake) def.part('head', white, [0, 0.215, 0.152], [0.05, 0.012, 0.05]);
  def.part('head', bill, [0, 0.277, 0.25], [0.024, 0.014, 0.045], [0.14, 0, 0]);
  return def;
}

function ducklingRig(bank) {
  const def = new RigDef();
  const body = bank.ref('pond', 'life.duckling');
  const bill = bank.ref('pond', 'life.beak');
  def.bone('legL', null, [0.03, 0.04, 0]);
  def.bone('legR', null, [-0.03, 0.04, 0]);
  def.bone('body', null, [0, 0.07, 0]);
  def.bone('head', 'body', [0, 0.11, 0.06]);
  for (const [bn, sx] of [['legL', 1], ['legR', -1]]) def.part(bn, bill, [sx * 0.03, 0.02, 0.015], [0.022, 0.022, 0.028], [0, 0, 0], 'legs');
  def.part('body', body, [0, 0.08, -0.005], [0.068, 0.058, 0.088]);
  def.part('head', body, [0, 0.142, 0.07], [0.046, 0.044, 0.046]);
  def.part('head', bill, [0, 0.135, 0.114], [0.018, 0.011, 0.024]);
  return def;
}

function fishRig(bank) {
  const def = new RigDef();
  const s = bank.ref('pond', 'life.fish');
  const fin = s;
  def.bone('body', null, [0, 0, 0]);
  def.bone('tail', 'body', [0, 0, -0.11]);
  def.part('body', s, [0, 0, 0], [0.034, 0.052, 0.125]);
  def.part('tail', fin, [0, 0, -0.15], [0.012, 0.05, 0.03]);
  def.part('body', fin, [0, 0.05, -0.01], [0.01, 0.02, 0.04]);
  return def;
}

function frogRig(bank) {
  const def = new RigDef();
  const g = bank.ref('pond', 'life.frog');
  const sac = bank.ref('pond', 'life.frogSac');
  const eye = bank.ref('pond', 'life.featherDark');
  def.bone('body', null, [0, 0.03, 0]);
  def.bone('sac', 'body', [0, 0.04, 0.085]);
  def.part('body', g, [0, 0.05, -0.01], [0.075, 0.048, 0.088], [-0.3, 0, 0]);
  def.part('body', g, [0, 0.074, 0.065], [0.064, 0.036, 0.056]);
  def.part('body', g, [0.05, 0.1, 0.07], [0.03, 0.03, 0.03]);
  def.part('body', g, [-0.05, 0.1, 0.07], [0.03, 0.03, 0.03]);
  def.part('body', eye, [0.056, 0.108, 0.088], [0.017, 0.017, 0.014]);
  def.part('body', eye, [-0.056, 0.108, 0.088], [0.017, 0.017, 0.014]);
  def.part('body', g, [0.07, 0.03, -0.04], [0.03, 0.03, 0.075], [0.2, 0.3, 0]);
  def.part('body', g, [-0.07, 0.03, -0.04], [0.03, 0.03, 0.075], [0.2, -0.3, 0]);
  def.part('sac', sac, [0, 0.042, 0.11], [0.04, 0.03, 0.03]);
  return def;
}

function padRig(bank) {
  const def = new RigDef();
  const p = bank.ref('pond', 'life.lily', 'pad');
  def.bone('pad', null, [0, 0, 0]);
  def.part('pad', p, [0, 0, 0], [0.3, 1, 0.3]);
  def.part('pad', p, [0.42, -0.004, 0.2], [0.17, 1, 0.17], [0, 2.1, 0]);
  return def;
}

/** closed smooth loop through pond-local points, sampled by arc length */
function makeLoop(pts, toWorld, n = 360) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([u, v]) => { const [x, z] = toWorld(u, v); return new THREE.Vector3(x, 0, z); }), true, 'centripetal');
  const sp = curve.getSpacedPoints(n);
  sp.pop();
  const len = curve.getLength();
  return { pts: sp, len, n: sp.length };
}
function loopAt(loop, s, out) {
  const n = loop.n;
  let f = ((s / loop.len) % 1 + 1) % 1 * n;
  const i = Math.floor(f);
  f -= i;
  const a = loop.pts[i % n], b = loop.pts[(i + 1) % n];
  out.x = a.x + (b.x - a.x) * f;
  out.z = a.z + (b.z - a.z) * f;
  out.h = headingTo(b.x - a.x, b.z - a.z);
  return out;
}

export function buildPond(K) {
  const { L, world, rng, cond, bank, scene } = K;
  const P = L.POND;
  const cr = Math.cos(P.rot), sr = Math.sin(P.rot);
  const toWorld = (u, v) => [P.x + u * cr - v * sr, P.z + u * sr + v * cr];
  const level = P.level;
  const water = dig(K.modules, ['water.anchors.pond', 'water.pond']);
  const lvl = () => (typeof water?.level === 'number' ? water.level : level);

  // ---- ripples, splashes ----
  const fx = new Particles({ capacity: 600, lit: 1, name: 'life:pondfx' });
  fx.points.frustumCulled = true;
  fx.points.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(P.x, level, P.z), Math.max(P.rx, P.rz) + 2);
  scene.add(fx.points);
  // wakes and dabble rings: a short line one tone under the still water (like the water's own darker rings round
  // the posts; the reference's duck leaves no pale foam), in the water's own light. The particles are lit by the
  // mean of the shade and sun tints, so the colour is set to land where the water would draw that tone.
  const cRipple = [0, 0, 0];
  const hasWater = hasRamp('water.pond') && hasRamp('water.night');
  const wakeDay = hasWater ? [0, 1, 2, 3].map((se) => [1, 2, 3, 4].map((t) => rampLinear('water.pond', t, se))) : null;
  const wakeNight = hasWater ? [0, 1, 2, 3].map((se) => rampLinear('water.night', 1, se)) : null;
  const wakeFallback = lin('#4f6656');
  function wakeColour() {
    const out = cRipple;
    if (!hasWater) {
      out[0] = wakeFallback[0]; out[1] = wakeFallback[1]; out[2] = wakeFallback[2];
      return out;
    }
    const se = Math.round(((U.uSeason.value % 4) + 4) % 4) % 4;
    // open water draws tone 5 (grey weathers move it down whole tones): one under is tone 4
    const shift = Math.round(U.uWeatherShift?.value || 0);
    const day = wakeDay[se][clamp(3 - shift, 0, 3)];
    const nc = wakeNight[se];
    const h = K.env.hour;
    const night = clamp(1 - smooth((h - 4.9) / 1.5) + smooth((h - 19.0) / 1.5));
    const sun = U.uSunTint.value, sh = U.uShadeTint.value, grey = (U.uWeatherGrey?.value || 0) * 0.5;
    const tint = [sun.x, sun.y, sun.z];
    const lit = [(sun.x + sh.x) * 0.5, (sun.y + sh.y) * 0.5, (sun.z + sh.z) * 0.5];
    let l = 0;
    for (let i = 0; i < 3; i++) out[i] = day[i] * tint[i];
    l = out[0] * 0.2126 + out[1] * 0.7152 + out[2] * 0.0722;
    for (let i = 0; i < 3; i++) {
      const c = lerp(lerp(out[i], l, grey), nc[i] * tint[i], night);
      out[i] = c / Math.max(0.05, lit[i]);
    }
    return out;
  }
  const cFoam = lin('#dcebe6');
  const cDrop = lin('#eef6f2');
  // one reusable emit record (no allocations while running)
  const EM = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, color: cRipple, drag: 0, gravity: 0, glow: 0, shape: 0 };
  const put = (x, y, z, vx, vy, vz, life, color, drag, gravity) => {
    EM.x = x; EM.y = y; EM.z = z; EM.vx = vx; EM.vy = vy; EM.vz = vz;
    EM.life = life; EM.color = color; EM.drag = drag; EM.gravity = gravity;
    fx.emit(EM);
  };
  function ring(x, z, r0, n, speed, life) {
    const y = lvl() + 0.015;
    wakeColour();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng.next() * 0.2;
      put(x + Math.cos(a) * r0, y, z + Math.sin(a) * r0, Math.cos(a) * speed, 0, Math.sin(a) * speed, life, cRipple, 0.6, 0);
    }
  }
  function splash(x, z, n = 9, k = 1) {
    const y = lvl() + 0.03;
    for (let i = 0; i < n; i++) {
      const a = rng.next() * TAU, s = rng.float(0.2, 0.7) * k;
      put(x, y, z, Math.cos(a) * s, rng.float(1.1, 1.9) * k, Math.sin(a) * s, rng.float(0.35, 0.6), i % 3 ? cDrop : cFoam, 0, 7);
    }
  }

  // ---- ducks ----
  const defs = { duck: duckRig(bank, 'duck'), drake: duckRig(bank, 'drake'), duckling: ducklingRig(bank) };
  // on the water each bird sits in a small dark teal shadow (a flat disc flagged as water); on land, a ground pool
  const wsh = bank.ref('pond', 'life.waterShadow', 'disc', { cap: 16 });
  const _wm = new THREE.Matrix4();
  const waterShadow = (x, y, z, rx, rz, h) => {
    const c = Math.cos(h), sn = Math.sin(h);
    _wm.set(c * rx, 0, sn * rz, x, 0, 1, 0, y, -sn * rx, 0, c * rz, z, 0, 0, 0, 1);
    wsh.set.push(_wm, 0, 0);
  };
  // keep the loops in open water, off the shallow shelf round the shore (under about 0.25 m deep for
  // the first metre), using the water module when it is there
  const wsample = K.modules.water?.sample;
  const DEEP = 0.45;
  const open = ([u, v]) => {
    let first = null;
    for (let k = 1; k > 0.3; k -= 0.06) {
      const [x, z] = toWorld(u * k, v * k);
      const w = wsample ? wsample(x, z) : null;
      if (L.waterDepthAt(x, z) > DEEP && (wsample ? w && (w.shore ?? 2) > 1.3 && (w.depth ?? 1) > DEEP : L.pondDist(x, z) < 0.8)) {
        first ||= [u * k, v * k];
        if (!K.view.hidden(x, level, z, 0.2)) return [u * k, v * k];
      }
    }
    return first || [u * 0.3, v * 0.3];
  };
  // the loops favour the middle and the north of the pond (the south shore has big trees in front)
  const motherLoop = makeLoop([[-0.5, -2.2], [1.5, -4.4], [4.5, -4.9], [7.2, -3.8], [7.8, -1.8], [6.0, -0.6], [3.0, -0.6], [0.8, -0.8]].map(open), toWorld);
  const drakeLoop = makeLoop([[1.6, -2.0], [3.2, -3.8], [5.6, -3.6], [6.2, -2.0], [4.4, -1.2], [2.6, -1.0]].map(open), toWorld);
  // the smooth curves between those points can still bulge over the shelf: pull any such stretch in
  for (const loop of [motherLoop, drakeLoop]) {
    for (const p of loop.pts) {
      for (let k = 0; k < 16 && L.waterDepthAt(p.x, p.z) < DEEP; k++) {
        p.x += (P.x - p.x) * 0.06;
        p.z += (P.z - p.z) * 0.06;
      }
    }
  }
  // the bank path for winter: the open north-west beach (between the dock and the stream, facing the
  // camera), walked back and forth
  const bankPts = [];
  for (let i = 0; i <= 40; i++) {
    const th = lerp(-3.0, -2.32, i / 40);
    let k = 1.0;
    // step outward until we are on dry ground just past the shore
    let x = 0, z = 0, ok = false;
    for (let t = 0; t < 24; t++) {
      [x, z] = toWorld(Math.cos(th) * P.rx * k, Math.sin(th) * P.rz * k);
      if (L.pondDist(x, z) > 1.08 && L.waterDepthAt(x, z) < 0.01) {
        ok = true;
        break;
      }
      k += 0.02;
    }
    if (ok) bankPts.push(new THREE.Vector3(x, 0, z));
  }
  if (bankPts.length < 2) bankPts.push(new THREE.Vector3(P.x - P.rx * 1.1, 0, P.z), new THREE.Vector3(P.x - P.rx * 1.1, 0, P.z - 3));
  const bankCurve = new THREE.CatmullRomCurve3(bankPts);
  const bankLen = bankCurve.getLength();
  const bankSp = bankCurve.getSpacedPoints(200);
  const bankAt = (s, out) => {
    const f = clamp(s / bankLen) * (bankSp.length - 1);
    const i = Math.min(bankSp.length - 2, Math.floor(f));
    const t = f - i;
    const a = bankSp[i], b = bankSp[i + 1];
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.h = headingTo(b.x - a.x, b.z - a.z);
    return out;
  };
  // where the family sleeps: a quiet corner on the north-east side
  const [restX, restZ] = toWorld(5.6, -3.6);

  const mk = (kind, i) => ({
    kind,
    i,
    x: 0,
    z: 0,
    y: level,
    h: 0,
    pose: new Pose(defs[kind]),
    pos: new THREE.Vector3(),
    dabble: 0,
    tuck: 0,
    walk: 0,
    step: rng.float(0, TAU),
    seed: rng.float(0, 50),
    lastRipple: 0,
    onLand: false,
    look: 0,
  });
  const mother = mk('duck', 0);
  const drake = mk('drake', 1);
  const babies = [0, 1, 2, 3].map((i) => mk('duckling', i + 2));
  const ducks = [mother, drake, ...babies];
  const SWIM = 0.24, DRAKE = 0.21; // paddling speeds (m/s): a little faster for the bigger birds, still calm
  // on load the family paddles past the end of the dock (where a player on the dock, or the pond view, looks);
  // from there on they just keep going round
  const nearestS = (loop, x, z) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < loop.n; i++) {
      const d = Math.hypot(loop.pts[i].x - x, loop.pts[i].z - z);
      if (d < bd) {
        bd = d;
        best = (i / loop.n) * loop.len;
      }
    }
    return best;
  };
  const dockA = L.SITES.dock;
  const dockEnd = dockA ? { x: dockA.x + Math.sin(dockA.ry) * dockA.len, z: dockA.z + Math.cos(dockA.ry) * dockA.len } : { x: P.x, z: P.z };
  const fam = { s: nearestS(motherLoop, dockEnd.x + 1.2, dockEnd.z - 2.2) + 1.0, speed: SWIM, pause: 0, nextPause: rng.float(10, 20), dab: 0, bankS: bankLen * 0.3, bankDir: 1 };
  const dk = { s: nearestS(drakeLoop, dockEnd.x + 3.5, dockEnd.z - 2.5), speed: DRAKE, pause: 0, nextPause: rng.float(6, 14), dab: 0, bankS: bankLen * 0.7 };
  const at = { x: 0, z: 0, h: 0 };

  const duckMode = () => (cond.winter ? 'bank' : cond.night || cond.storm > 0.5 ? 'rest' : 'swim');
  let mode = duckMode();

  function placeRest() {
    ducks.forEach((d, k) => {
      const a = k * 1.9 + 0.4, r = k === 0 ? 0 : k === 1 ? 1.6 : 0.5 + 0.15 * k;
      d.x = restX + Math.cos(a) * r;
      d.z = restZ + Math.sin(a) * r;
      d.h = rng.float(0, TAU);
    });
  }

  // ---- fish ----
  const fishDef = fishRig(bank);
  const fish = { on: false, t: 0, dur: 0.62, x0: 0, z0: 0, x1: 0, z1: 0, next: rng.float(3, 8), pose: new Pose(fishDef), pos: new THREE.Vector3() };
  function launchFish() {
    for (let tries = 0; tries < 20; tries++) {
      const a = rng.next() * TAU, r = Math.sqrt(rng.next()) * 0.62;
      const [x, z] = toWorld(Math.cos(a) * P.rx * r, Math.sin(a) * P.rz * r);
      if (L.waterDepthAt(x, z) < 0.45) continue;
      if (ducks.some((d) => Math.hypot(d.x - x, d.z - z) < 2.0)) continue;
      if (Math.abs(z - 8.8) < 1.6 && x < 4.6) continue; // the dock
      const dir = rng.next() * TAU;
      fish.x0 = x;
      fish.z0 = z;
      fish.x1 = x + Math.cos(dir) * 0.75;
      fish.z1 = z + Math.sin(dir) * 0.75;
      fish.on = true;
      fish.t = 0;
      fish.pos.set(x, lvl(), z);
      splash(x, z, 6, 0.7);
      ring(x, z, 0.08, 12, 0.32, 1.1);
      K.emit('splash', fish.pos);
      return;
    }
  }

  // ---- frogs on lily pads ----
  const frogDef = frogRig(bank);
  let pads = dig(K.modules, ['water.anchors.lilyPads', 'water.lilyPads', 'water.anchors.lilies', 'water.plants.lilyPads', 'water.plants.lilies', 'water.lilies', 'flora.anchors.lilyPads', 'flora.lilyPads']);
  pads = Array.isArray(pads) ? pads.map(asPoint).filter(Boolean) : [];
  if (!pads.length) {
    // the water module's lily pads (an instanced mesh): sit on three big ones on the near side
    const mesh = scene.getObjectByName('water:lilypads');
    if (mesh?.isInstancedMesh) {
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      const all = [];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        m.decompose(p, q, sc);
        all.push({ x: p.x, z: p.z, r: sc.x, score: sc.x * 4 + (p.z - P.z) * 0.08 + (p.x - P.x) * 0.03 });
      }
      for (const c of all) if (K.view.hidden(c.x, level, c.z, 0.15)) c.score -= 10;
      all.sort((a, b) => b.score - a.score);
      for (const c of all) if (pads.length < 3 && pads.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 3)) pads.push(c);
    }
  }
  const ownPads = !pads.length;
  if (ownPads) {
    for (const [u, v] of [[6.4, -3.2], [8.6, 0.9], [-0.6, -3.6]]) {
      const [x, z] = toWorld(u, v);
      pads.push({ x, z });
    }
  }
  const padDef = ownPads ? padRig(bank) : null;
  const frogs = pads.slice(0, 3).map((p, i) => ({
    x: p.x,
    z: p.z,
    y: lvl(),
    h: headingTo(P.x - p.x, P.z - p.z) + rng.float(-0.8, 0.8),
    pose: new Pose(frogDef),
    pad: padDef ? new Pose(padDef) : null,
    pos: new THREE.Vector3(p.x, lvl(), p.z),
    next: rng.float(1, 6) + i * 1.3,
    t: 9,
    seed: rng.float(0, 9),
  }));
  const frogTime = () => !cond.winter && (cond.hour > 20.2 || cond.hour < 4.8);

  function snap() {
    mode = duckMode();
    if (mode === 'rest') placeRest();
    for (const d of ducks) {
      d.tuck = mode === 'rest' ? 1 : 0;
      d.dabble = 0;
    }
  }

  function update(dt, time) {
    if (cond.jump) snap();
    const m = duckMode();
    if (m !== mode) mode = m;
    const L0 = lvl();

    if (mode === 'swim') {
      // the family: mother leads along her loop, ducklings follow her trail
      fam.nextPause -= dt;
      if (fam.pause > 0) {
        fam.pause -= dt;
        fam.speed += (0 - fam.speed) * Math.min(1, dt * 1.5);
      } else {
        fam.speed += (SWIM - fam.speed) * Math.min(1, dt * 0.8);
        if (fam.nextPause < 0) {
          fam.pause = rng.float(4, 9);
          fam.nextPause = rng.float(16, 30);
          fam.dab = rng.next() < 0.6 ? 2.6 : 0;
        }
      }
      fam.s += fam.speed * dt;
      dk.nextPause -= dt;
      if (dk.pause > 0) {
        dk.pause -= dt;
        dk.speed += (0 - dk.speed) * Math.min(1, dt * 1.5);
      } else {
        dk.speed += (DRAKE - dk.speed) * Math.min(1, dt * 0.8);
        if (dk.nextPause < 0) {
          dk.pause = rng.float(3, 8);
          dk.nextPause = rng.float(10, 22);
          dk.dab = rng.next() < 0.75 ? 3.0 : 0;
        }
      }
      dk.s += dk.speed * dt;
      const gather = clamp(1 - fam.speed / SWIM);
      for (const d of ducks) {
        if (d === drake) loopAt(drakeLoop, dk.s, at);
        else if (d === mother) loopAt(motherLoop, fam.s, at);
        else {
          const k = d.i - 2;
          const gap = (0.68 + k * 0.48) * (1 - gather * 0.35);
          loopAt(motherLoop, fam.s - gap, at);
          const side = wob(time * 0.6, d.seed) * 0.1 + gather * Math.sin(d.seed * 3) * 0.36;
          at.x += Math.cos(at.h) * side;
          at.z -= Math.sin(at.h) * side;
        }
        const nx = at.x, nz = at.z;
        const moved = Math.hypot(nx - d.x, nz - d.z);
        if (moved > 3) {
          d.x = nx;
          d.z = nz;
          d.h = at.h;
        } else {
          d.x += (nx - d.x) * Math.min(1, dt * 6);
          d.z += (nz - d.z) * Math.min(1, dt * 6);
          d.h = turnTo(d.h, at.h, dt * 2.5);
        }
        d.speed = moved / Math.max(dt, 1e-4);
        d.onLand = false;
        d.walk = 0;
        // dabbling
        const lead = d === drake ? dk : d === mother ? fam : null;
        if (lead && lead.dab > 0 && lead.pause > 0) {
          if (d.dabble < 0.05) ring(d.x, d.z, 0.12, 8, 0.22, 0.9); // tipping in
          lead.dab -= dt;
          d.dabble += (1 - d.dabble) * Math.min(1, dt * 5);
          if (lead.dab <= 0) ring(d.x, d.z, 0.18, 10, 0.25, 1.0); // bobbing back up
        } else d.dabble += (0 - d.dabble) * Math.min(1, dt * 4);
        d.tuck += (0 - d.tuck) * Math.min(1, dt * 2);
        d.y = L0 - (d.kind === 'duckling' ? 0.095 : 0.19) + Math.sin(time * 2.1 + d.seed) * 0.01;
        // ripple V: two dots peeling off behind each side, close enough to read as a short darker line
        if (d.speed > 0.06 && time - d.lastRipple > (d.kind === 'duckling' ? 0.2 : 0.12)) {
          d.lastRipple = time;
          const bx = d.x - Math.sin(d.h) * (d.kind === 'duckling' ? 0.11 : 0.26);
          const bz = d.z - Math.cos(d.h) * (d.kind === 'duckling' ? 0.11 : 0.26);
          const rx = Math.cos(d.h), rz = -Math.sin(d.h);
          const sp = d.kind === 'duckling' ? 0.13 : 0.2;
          wakeColour();
          for (let s = -1; s <= 1; s += 2) put(bx + rx * s * 0.08, L0 + 0.012, bz + rz * s * 0.08, rx * s * sp - Math.sin(d.h) * 0.03, 0, rz * s * sp - Math.cos(d.h) * 0.03, d.kind === 'duckling' ? 0.9 : 1.4, cRipple, 0.5, 0);
        }
      }
    } else if (mode === 'rest') {
      for (const d of ducks) {
        d.dabble += (0 - d.dabble) * Math.min(1, dt * 3);
        d.tuck += (1 - d.tuck) * Math.min(1, dt * 1.2);
        d.y = L0 - (d.kind === 'duckling' ? 0.095 : 0.19) + Math.sin(time * 1.3 + d.seed) * 0.008;
        d.onLand = false;
        d.walk = 0;
      }
    } else {
      // frozen pond: waddle along the bank in a line, turn round at each end
      fam.bankS += fam.bankDir * 0.13 * dt;
      if (fam.bankS > bankLen - 0.3) fam.bankDir = -1;
      if (fam.bankS < Math.min(2.0, bankLen * 0.45)) fam.bankDir = 1;
      for (const d of ducks) {
        let s;
        if (d === mother) s = fam.bankS;
        else if (d === drake) s = fam.bankS - fam.bankDir * 2.3;
        else s = fam.bankS - fam.bankDir * (0.65 + (d.i - 2) * 0.44);
        bankAt(clamp(s, 0, bankLen), at);
        const h = fam.bankDir > 0 ? at.h : at.h + Math.PI;
        const moved = Math.hypot(at.x - d.x, at.z - d.z);
        if (moved > 3) {
          d.x = at.x;
          d.z = at.z;
          d.h = h;
        } else {
          d.x += (at.x - d.x) * Math.min(1, dt * 5);
          d.z += (at.z - d.z) * Math.min(1, dt * 5);
          d.h = turnTo(d.h, h, dt * 3);
        }
        d.speed = moved / Math.max(dt, 1e-4);
        d.onLand = true;
        d.walk += (clamp(d.speed / 0.08) - d.walk) * Math.min(1, dt * 6);
        d.step += d.speed * dt * (d.kind === 'duckling' ? 42 : 24);
        d.y = world.standHeight(d.x, d.z);
        d.dabble = 0;
        d.tuck += (0 - d.tuck) * Math.min(1, dt * 2);
      }
    }
    for (const d of ducks) d.pos.set(d.x, d.y, d.z);

    // fish
    if (!cond.winter) {
      if (fish.on) {
        fish.t += dt;
        if (fish.t >= fish.dur) {
          fish.on = false;
          fish.next = rng.float(10, 26); // now and then
          splash(fish.x1, fish.z1, 8, 0.85);
          ring(fish.x1, fish.z1, 0.06, 14, 0.36, 1.3);
          K.emit('splash', fish.pos);
        }
      } else if ((fish.next -= dt) <= 0) launchFish();
    } else fish.on = false;

    // frogs
    for (const f of frogs) {
      f.y = lvl();
      f.t += dt;
      if (frogTime() && (f.next -= dt) <= 0) {
        f.t = 0;
        f.next = rng.float(6, 15);
        K.emit('frog', f.pos);
      }
    }
    fx.update(dt);
  }

  function draw(time) {
    const L0 = lvl();
    for (const d of ducks) {
      const Pz = d.pose;
      Pz.reset();
      const B = (n) => Pz.b(n);
      const baby = d.kind === 'duckling';
      // dabble: tip forward until the tail points at the sky
      const db = smooth(d.dabble);
      let pitch = db * 1.75;
      let y = d.y;
      if (!d.onLand) y += db * (baby ? 0.0 : 0.1);
      // resting: head tucked back over the shoulder
      const tk = smooth(d.tuck);
      if (!baby) {
        // head turned back and laid on the shoulders, bill tucked into the feathers
        Pz.ry[B('head')] = tk * 2.5;
        Pz.rx[B('head')] = tk * 0.75;
        Pz.oy[B('head')] = -tk * 0.075;
        Pz.oz[B('head')] = -tk * 0.13;
      } else {
        Pz.rx[B('head')] = tk * 0.4;
        Pz.oy[B('head')] = -tk * 0.02;
      }
      // little head bob while paddling, looking about
      Pz.rx[B('head')] += Math.sin(time * 1.3 + d.seed) * 0.08 * (1 - tk);
      Pz.ry[B('head')] += wob(time * 0.4, d.seed) * 0.35 * (1 - tk) * (1 - db);
      if (!baby) Pz.rx[B('tail')] = Math.sin(time * 5 + d.seed) * 0.12 * db;
      // waddle on land
      let roll = 0;
      if (d.onLand) {
        const ph = d.step;
        Pz.rx[B('legL')] = Math.sin(ph) * 0.65 * d.walk;
        Pz.rx[B('legR')] = -Math.sin(ph) * 0.65 * d.walk;
        roll = Math.sin(ph) * 0.16 * d.walk;
        Pz.show('legs', true);
      } else Pz.show('legs', false);
      Pz.setRoot(d.x, y, d.z, d.h, pitch, roll, baby ? DUCKLING : DUCK);
      Pz.emit(0, 0);
      // the reference's duck sits in a dark teal shadow on the water: a disc a little bigger than the body,
      // slid back and to the lower right of it; on land a ground pool
      if (d.onLand) K.shadows.add(d.x, d.y, d.z, baby ? 0.19 : 0.32, baby ? 0.23 : 0.48, d.h, 1, 0.07);
      else {
        const k = baby ? 0.62 : 1;
        // away from the key light (it is camera-relative: this is always the screen's lower right)
        const sd = K.U.uSunDir.value, sl = Math.hypot(sd.x, sd.z) || 1;
        const bx = d.x - Math.sin(d.h) * 0.06 * k - (sd.x / sl) * 0.07 * k, bz = d.z - Math.cos(d.h) * 0.06 * k - (sd.z / sl) * 0.07 * k;
        waterShadow(bx, L0 + 0.006, bz, 0.25 * k, 0.4 * k, d.h);
      }
    }
    if (fish.on) {
      const u = fish.t / fish.dur;
      const x = lerp(fish.x0, fish.x1, u), z = lerp(fish.z0, fish.z1, u);
      const y = L0 + Math.sin(u * Math.PI) * 0.4 - 0.04;
      const dy = Math.cos(u * Math.PI) * Math.PI * 0.4;
      const h = headingTo(fish.x1 - fish.x0, fish.z1 - fish.z0);
      const F = fish.pose;
      F.reset();
      F.ry[F.b('tail')] = Math.sin(fish.t * 40) * 0.5;
      F.setRoot(x, y, z, h, -Math.atan2(dy, 0.75), 0, FISH);
      F.emit(0, 0);
      fish.pos.set(x, y, z);
    }
    const frogsOut = frogTime();
    for (const f of frogs) {
      if (f.pad && !cond.winter) {
        f.pad.reset();
        f.pad.setRoot(f.x - Math.sin(f.h) * 0.07, L0 + 0.008, f.z - Math.cos(f.h) * 0.07, f.h + 0.9, 0, 0, 1.4);
        f.pad.emit(0, 0);
      }
      if (!frogsOut) continue;
      const F = f.pose;
      F.reset();
      // croak: the throat sac swells twice
      const c = f.t < 1.1 ? Math.sin(clamp(f.t / 0.5) * Math.PI) + (f.t > 0.55 ? Math.sin(clamp((f.t - 0.55) / 0.5) * Math.PI) : 0) : 0;
      const s = F.b('sac');
      F.sx[s] = 1 + c * 1.5;
      F.sy[s] = 1 + c * 1.3;
      F.sz[s] = 1 + c * 1.1;
      F.oy[F.b('body')] = c * 0.006;
      F.setRoot(f.x, L0 + 0.012, f.z, f.h, 0, 0, FROG);
      F.emit(0, 0);
    }
  }

  return {
    update,
    draw,
    snap,
    jumpFish: () => launchFish(),
    anchors: {
      ducks: ducks.map((d) => ({ id: `duck${d.i}`, kind: d.kind, pos: d.pos })),
      frogs: frogs.map((f, i) => ({ id: `frog${i}`, pos: f.pos, get active() { return frogTime(); } })),
      fish: { pos: fish.pos, get jumping() { return fish.on; } },
      lilyPads: ownPads ? pads : null,
    },
  };
}
