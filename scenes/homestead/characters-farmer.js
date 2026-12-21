import * as THREE from 'three';
import { defineRamp } from '../../engine/palette.js';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { SkinRig, Pose, ellipsoid, capsule, cylinder, cube, tubeThrough, flatBottom, snapToPixels, clamp01, sstep } from './characters-rig.js';
import { Mover, wrapAngle } from './characters-actor.js';

// The farmer: a small chibi (1.5 m with the hat) in a straw hat, brick-red shirt with rolled
// sleeves, denim overalls and boots. Procedural walk / run / idle / gestures; carries a lantern
// at night; a knitted scarf in winter.

defineRamp('chars.skin', ['#3b2322', '#6a3c31', '#985e47', '#c0835c', '#dca57a', '#eec497']);
defineRamp('chars.hair', ['#1a1013', '#2f1d1a', '#4a2e22', '#68432c', '#865a38']);
defineRamp('chars.shirt', {
  summer: ['#2e1420', '#521d26', '#7a2b2c', '#9e3c33', '#bb5840', '#d27a54'],
  winter: ['#2a1420', '#4a1b26', '#6e282d', '#8e3833', '#aa5240', '#c27050'],
});
defineRamp('chars.denim', ['#141a2b', '#202b45', '#2f4061', '#43597e', '#5e7698', '#7e96b2']);
defineRamp('chars.straw', ['#3a2c22', '#654f31', '#8f733e', '#b89a50', '#d6ba67', '#ebd78c']);
defineRamp('chars.band', ['#22121a', '#3b1a1f', '#592624', '#78352c']);
defineRamp('chars.boot', ['#150e12', '#251719', '#3a2621', '#53392b', '#6c4c37']);
defineRamp('chars.scarf', ['#122421', '#1b382e', '#2a5038', '#3c6842', '#558252']);
defineRamp('chars.blush', ['#6e3436', '#a4524e', '#c86c5e', '#de8a72']);
defineRamp('chars.iron', ['#121319', '#1e2028', '#2e3039', '#454753', '#5e606b']);
defineRamp('chars.lamp', ['#7a5a1e', '#b8892a', '#e8bd3e', '#fbe27a']);

const TAU = Math.PI * 2;
// the model is built at 1.5 m (hat included) and shown a touch larger so he reads at 18-20 ppu
const SCALE = 1.08;

// light rules shared by the character materials: crisp bands, little grain, no snow
export const CHAR_MAT = { grain: 0.1, mottle: 0, ditherW: 0.12, sunK: 0.5, skyK: 0.24, wrap: 0.25, lift: 0.03, snow: 0, wet: 0.5, outline: 1 };

function materials() {
  return {
    cloth: makeVaryingMaterial({ ramp: 'chars.denim', ramp2: 'chars.shirt', ...CHAR_MAT }),
    body: makeVaryingMaterial({ ramp: 'chars.skin', ramp2: 'chars.hair', ...CHAR_MAT, lift: 0.05, shadowRecv: 0.35 }),
    hat: makeVaryingMaterial({ ramp: 'chars.straw', ramp2: 'chars.band', ...CHAR_MAT }),
    boot: makeVaryingMaterial({ ramp: 'chars.boot', ramp2: 'chars.scarf', ...CHAR_MAT }),
    dark: makeVaryingMaterial({ ramp: 'chars.iron', ramp2: 'chars.blush', ...CHAR_MAT }),
    lamp: makeMaterial({ ramp: 'chars.lamp', grain: 0.1, emissive: [2.2, 1.3, 0.55], emissiveNight: 1, emissiveDay: 0.08, glow: 1.6, outline: 0.4, snow: 0, wet: 0 }),
  };
}

// torso profile (radius, height) for the lathe; depth is scaled by TZ
const TORSO = [[0.0, 0.53], [0.118, 0.534], [0.162, 0.558], [0.175, 0.615], [0.176, 0.7], [0.168, 0.79], [0.151, 0.853], [0.121, 0.902], [0.074, 0.938], [0.0, 0.951]];
const TZ = 0.8;
function torsoR(y) {
  for (let i = 0; i < TORSO.length - 1; i++) {
    const [r0, y0] = TORSO[i], [r1, y1] = TORSO[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}
/** z of the torso surface at (x, y), front (+1) or back (-1), pushed out by `off` */
function torsoZ(x, y, side, off = 0) {
  const r = torsoR(y) + off;
  return side * TZ * Math.sqrt(Math.max(0, r * r - x * x));
}
function lathe(points, seg, phiStart = 0, phiLen = TAU, zs = TZ) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg, phiStart, phiLen);
  g.scale(1, 1, zs);
  return g;
}

function buildModel(M) {
  const R = new SkinRig('farmer');
  R.bone('hips', null, 0, 0.5, 0);
  R.bone('chest', 'hips', 0, 0.62, 0);
  R.bone('head', 'chest', 0, 0.93, 0);
  R.bone('hat', 'head', 0, 1.31, 0);
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.bone('arm' + s, 'chest', side * 0.2, 0.878, 0);
    R.bone('fore' + s, 'arm' + s, side * 0.211, 0.712, 0);
  }
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.bone('thigh' + s, 'hips', side * 0.085, 0.47, 0);
    R.bone('shin' + s, 'thigh' + s, side * 0.085, 0.275, 0);
    R.bone('foot' + s, 'shin' + s, side * 0.085, 0.085, 0);
  }
  R.bone('lantern', 'foreL', 0.217, 0.545, 0.012);
  R.bone('scarf', 'chest', 0.075, 0.905, 0.125);

  const SHIRT = { blend: 1 };
  const DENIM = { blend: 0 };

  // ---- body: overalls, shirt ----
  R.add(ellipsoid(0.168, 0.105, 0.134, 0, 0.5, 0, 12, 8), M.cloth, 'hips', DENIM);
  R.add(lathe(TORSO, 14), M.cloth, 'chest', SHIRT);
  // trouser top all round the waist
  R.add(lathe(TORSO.filter(([, y]) => y <= 0.62).map(([r, y]) => [r + 0.009, y]).concat([[torsoR(0.648) + 0.009, 0.648]]), 14), M.cloth, 'chest', { blend: 0, light: -0.02 });
  // bib on the front of the chest
  const bibPts = [];
  for (let y = 0.6; y <= 0.8401; y += 0.04) bibPts.push([torsoR(y) + 0.011, y]);
  R.add(lathe(bibPts, 6, -0.6, 1.2), M.cloth, 'chest', { blend: 0, light: (x, y) => (y > 0.8 ? 0.06 : 0) });
  // straps over the shoulders (parallel at the back), brass buttons on the bib corners
  for (const side of [1, -1]) {
    const x = side * 0.085;
    const pts = [];
    for (const y of [0.83, 0.87, 0.905]) pts.push([x, y, torsoZ(x, y, 1, 0.013)]);
    pts.push([x * 1.02, 0.938, 0.0]);
    for (const y of [0.905, 0.86, 0.78, 0.7, 0.64]) pts.push([x * (y > 0.8 ? 1 : 0.95), y, torsoZ(x, y, -1, 0.013)]);
    R.add(tubeThrough(pts, 0.024, 4, 26), M.cloth, 'chest', { blend: 0, light: 0.03 });
    R.add(ellipsoid(0.021, 0.021, 0.014, x * 0.95, 0.826, torsoZ(x, 0.826, 1, 0.024), 6, 4), M.hat, 'chest', { light: 0.2 });
  }

  // ---- arms: shirt sleeves rolled to the elbow, bare forearms ----
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.add(ellipsoid(0.062, 0.06, 0.06, side * 0.19, 0.872, 0, 8, 6), M.cloth, 'arm' + s, SHIRT);
    R.add(capsule([side * 0.201, 0.87, 0], [side * 0.211, 0.73, 0], 0.054, 7), M.cloth, 'arm' + s, SHIRT);
    R.add(cylinder([side * 0.211, 0.735, 0], [side * 0.212, 0.69, 0], 0.06, 0.059, 8), M.cloth, 'arm' + s, { blend: 1, light: 0.12 });
    R.add(capsule([side * 0.212, 0.7, 0], [side * 0.215, 0.592, 0.004], 0.042, 6), M.body, 'fore' + s, { blend: 0 });
    R.add(ellipsoid(0.05, 0.054, 0.05, side * 0.217, 0.556, 0.01, 8, 6), M.body, 'fore' + s, { blend: 0, light: 0.02 });
  }

  // ---- legs: denim with rolled cuffs, boots ----
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    const x = side * 0.085;
    R.add(capsule([x, 0.47, 0], [x, 0.3, 0], 0.068, 8), M.cloth, 'thigh' + s, DENIM);
    R.add(capsule([x, 0.285, 0], [x, 0.13, 0.004], 0.06, 8), M.cloth, 'shin' + s, DENIM);
    R.add(cylinder([x, 0.115, 0.005], [x, 0.17, 0.004], 0.07, 0.068, 9), M.cloth, 'shin' + s, { blend: 0, light: 0.16 });
    R.add(flatBottom(ellipsoid(0.07, 0.075, 0.118, x, 0.06, 0.03, 10, 7), 0.018), M.boot, 'foot' + s, { blend: 0 });
    R.add(cube(0.13, 0.03, 0.225, x, 0.016, 0.034), M.boot, 'foot' + s, { blend: 0, light: -0.22 });
  }

  // ---- head: big round face, ears, nose, eyes, rosy cheeks, chestnut hair ----
  R.add(ellipsoid(0.222, 0.205, 0.21, 0, 1.15, 0.004, 16, 11), M.body, 'head', { blend: 0 });
  for (const side of [1, -1]) {
    R.add(ellipsoid(0.034, 0.05, 0.038, side * 0.217, 1.128, -0.01, 6, 5), M.body, 'head', { blend: 0, light: -0.02 });
    R.add(ellipsoid(0.023, 0.037, 0.013, side * 0.08, 1.148, 0.196, 6, 5), M.dark, 'head', { tag: 'eyes', blend: 0, light: -0.4 });
    R.add(ellipsoid(0.034, 0.023, 0.014, side * 0.132, 1.088, 0.161, 6, 4), M.dark, 'head', { blend: 1, light: 0.05 });
  }
  R.add(ellipsoid(0.036, 0.031, 0.033, 0, 1.103, 0.208, 7, 5), M.body, 'head', { blend: 0, light: 0.06 });
  // hair: a shell round the back and sides under the hat, a tuft on the forehead
  const hair = new THREE.SphereGeometry(0.234, 16, 9, Math.PI * 0.86, Math.PI * 1.28, 0, Math.PI * 0.58);
  hair.scale(1.0, 0.95, 0.975).translate(0, 1.156, -0.01);
  R.add(hair, M.body, 'head', { blend: 1 });
  R.add(ellipsoid(0.075, 0.034, 0.042, 0.055, 1.272, 0.158, 8, 5), M.body, 'head', { blend: 1, light: 0.05 });
  for (const side of [1, -1]) R.add(ellipsoid(0.03, 0.045, 0.026, side * 0.2, 1.2, 0.035, 6, 5), M.body, 'head', { blend: 1 });

  // ---- straw hat: wide drooping brim, round crown, dark band ----
  R.add(new THREE.CylinderGeometry(0.176, 0.322, 0.062, 18, 1, false).translate(0, 1.292, 0), M.hat, 'hat', {
    light: (x, y, z) => 0.05 * Math.sin(Math.atan2(z, x) * 9) + (Math.hypot(x, z) > 0.29 ? 0.04 : 0),
  });
  R.add(new THREE.CylinderGeometry(0.136, 0.168, 0.13, 14, 1, true).translate(0, 1.385, 0), M.hat, 'hat', {
    light: (x, y) => 0.03 * Math.sin(y * 90),
  });
  R.add(ellipsoid(0.138, 0.055, 0.138, 0, 1.448, 0, 14, 6), M.hat, 'hat', { light: 0.04 });
  R.add(new THREE.CylinderGeometry(0.171, 0.174, 0.042, 14, 1, true).translate(0, 1.342, 0), M.hat, 'hat', { blend: 1 });

  // ---- lantern (night): hangs from the left hand ----
  const lx = 0.217, lz = 0.012;
  R.add(new THREE.TorusGeometry(0.03, 0.01, 4, 10).translate(lx, 0.522, lz), M.dark, 'lantern', { tag: 'lantern', light: 0.1 });
  R.add(new THREE.ConeGeometry(0.078, 0.055, 4).rotateY(Math.PI / 4).translate(lx, 0.482, lz), M.dark, 'lantern', { tag: 'lantern', light: 0.15 });
  R.add(cube(0.1, 0.1, 0.1, lx, 0.405, lz), M.lamp, 'lantern', { tag: 'lantern' });
  R.add(cube(0.118, 0.026, 0.118, lx, 0.346, lz), M.dark, 'lantern', { tag: 'lantern', light: 0.1 });
  for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) R.add(cube(0.018, 0.1, 0.018, lx + ox * 0.05, 0.405, lz + oz * 0.05), M.dark, 'lantern', { tag: 'lantern' });

  // ---- winter scarf ----
  R.add(new THREE.TorusGeometry(0.128, 0.046, 6, 16).rotateX(Math.PI / 2).scale(1, 1, 0.86).translate(0, 0.918, 0.0), M.boot, 'chest', { tag: 'scarf', blend: 1, light: (x, y, z) => 0.06 * Math.sin(Math.atan2(z, x) * 7) });
  R.add(cube(0.075, 0.2, 0.03, 0.075, 0.81, 0.15, 0.12, 0, 0.08), M.boot, 'scarf', { tag: 'scarf', blend: 1, light: (x, y) => (y < 0.73 ? 0.1 : 0) });

  R.build({ center: [0, 0.78, 0], radius: 1.0 });
  return R;
}

/** gestures other modules may ask for with world.actor.gesture(name) */
export const FARMER_GESTURES = ['reach', 'pet', 'wave', 'scratch', 'stretch', 'look', 'sky', 'nod'];

export function buildFarmer(ctx, fx) {
  const { engine, world, rig } = ctx;
  const M = materials();
  const R = buildModel(M);
  R.group.scale.setScalar(SCALE);
  ctx.scene.add(R.group);
  const B = R.index;
  const mover = new Mover(ctx, { kind: 'farmer', radius: 0.24, walk: 1.55, run: 3.3, accel: 9, turnRate: 11, maxStep: 0.5, maxWade: 0.4, wadeSlow: 1.5 });
  const pose = new Pose(R.bones.length);
  const lampPos = new THREE.Vector3();
  // round B: the lantern throws a bright warm pool (core about lum 0.6 on the night lawn, like the lamp pools
  // props and buildings use), a little tighter than before so it reads as his own light
  const LANTERN = 2.4;
  const light = engine.addLight({ pos: lampPos, radius: 4.8, color: '#ffbd68', intensity: LANTERN, flicker: 0.1, night: true });
  light.on = false;
  const tmp = new THREE.Vector3();
  const snapped = new THREE.Vector3();

  const st = {
    phase: 0, phaseAcc: 0, moveK: 0, runK: 0, idleT: 0, time: 0,
    blinkT: 2, blinking: 0,
    act: null, // { name, t, dur, data }
    nextIdle: 5,
    lanternK: 0, lantern: false,
    hatY: 0, hatV: 0, hatR: 0, hatRV: 0, prevBob: 0, prevBobV: 0,
    swingX: 0, swingXV: 0, swingZ: 0, swingZV: 0, prevHandZ: 0, prevHandZV: 0, prevSpeed: 0,
    look: { yaw: 0, pitch: 0, tilt: 0 }, lookGoal: { yaw: 0, pitch: 0, tilt: 0 },
    lookAt: null, // world point to look at (another character, an interactable)
    active: false,
    hold: false,
    seat: null, // sitting: { x, z, face, from: [x, z], t, leaving }
    sitK: 0,
    wadeStepT: 0,
    breathT: 1.5,
  };

  const actor = {
    kind: 'farmer',
    pos: mover.pos,
    vel: mover.vel,
    get facing() { return mover.facing; },
    get moving() { return mover.speed > 0.2; },
    get running() { return st.runK > 0.5; },
    get grounded() { return mover.grounded; },
    /** play a gesture: 'reach' | 'pet' | 'wave' | 'scratch' | 'stretch' | 'look' | 'sky' | 'nod' */
    gesture(name, opts = {}) { play(name, opts); },
    /** turn to face a world point */
    face(x, z) { mover.faceGoal = Math.atan2(x - mover.pos.x, z - mover.pos.z); },
  };

  const DUR = { reach: 0.75, pet: 1.7, wave: 1.6, scratch: 1.9, stretch: 2.0, look: 2.6, sky: 2.4, nod: 0.7 };
  function play(name, opts = {}) {
    if (!DUR[name]) return;
    st.act = { name, t: 0, dur: opts.dur || DUR[name], data: opts };
    if (name === 'pet' || name === 'reach' || name === 'wave' || name === 'nod') mover.frozen = Math.max(mover.frozen, (opts.dur || DUR[name]) * (name === 'pet' ? 0.9 : 0.55));
    if (name === 'look') {
      const s = Math.random() < 0.5 ? -1 : 1;
      st.act.data.yaw = opts.yaw ?? s * (0.55 + Math.random() * 0.45);
      st.act.data.pitch = opts.pitch ?? (Math.random() * 0.35 - 0.2);
    }
    if (name === 'sky') st.act.data.yaw = opts.yaw ?? (Math.random() < 0.5 ? -0.45 : 0.45);
  }
  /** envelope of the current action at its time t: eases in and out */
  function env(a, inT = 0.25, outT = 0.3) {
    return sstep(0, inT, a.t) * (1 - sstep(a.dur - outT, a.dur, a.t));
  }

  function update(dt, envr) {
    st.time += dt;
    const seat = st.seat;
    if (seat) {
      // sitting: shuffle back onto the seat, stay put until the player moves
      seat.t += dt;
      if (!seat.leaving && seat.t > 0.6 && mover.input.lengthSq() > 0.01) {
        seat.leaving = true;
        seat.t = 0;
      }
      const k = seat.leaving ? 1 - sstep(0, 0.35, seat.t) : sstep(0.05, 0.5, seat.t);
      mover.pos.x = seat.from[0] + (seat.x - seat.from[0]) * k;
      mover.pos.z = seat.from[1] + (seat.z - seat.from[1]) * k;
      mover.vel.set(0, 0, 0);
      mover.speed = 0;
      const d = wrapAngle(seat.face - mover.facing);
      mover.facing = wrapAngle(mover.facing + d * Math.min(1, dt * 10));
      st.sitK += ((seat.leaving ? 0 : 1) - st.sitK) * (1 - Math.exp(-dt * (seat.leaving ? 12 : 7)));
      if (seat.leaving && seat.t > 0.36) {
        st.seat = null;
        mover.place(mover.pos.x, mover.pos.z, mover.facing);
      }
      mover.y = mover.pos.y = world.standHeight(mover.pos.x, mover.pos.z, mover.y + 0.05);
    } else {
      st.sitK += (0 - st.sitK) * (1 - Math.exp(-dt * 12));
      mover.update(dt);
    }
    const sp = mover.speed;
    // walking / running blends
    const moveGoal = mover.air ? 0 : clamp01((sp - 0.06) / 0.35);
    st.moveK += (moveGoal - st.moveK) * (1 - Math.exp(-dt * (moveGoal > st.moveK ? 9 : 7)));
    const runGoal = clamp01((sp - mover.walk * 1.08) / (mover.run - mover.walk * 1.08));
    st.runK += (runGoal - st.runK) * (1 - Math.exp(-dt * 6));
    const cycle = 1.06 + st.runK * 0.72;
    const before = st.phaseAcc;
    if (st.moveK > 0.02) st.phaseAcc += (sp * dt) / cycle;
    else {
      // settle the feet together when stopping
      const goal = Math.round(st.phaseAcc * 2) / 2;
      st.phaseAcc += (goal - st.phaseAcc) * Math.min(1, dt * 3);
    }
    st.phase = ((st.phaseAcc % 1) + 1) % 1;
    // footsteps at the heel strikes (phase 0: left foot, 0.5: right foot)
    if (st.moveK > 0.35 && Math.floor(st.phaseAcc * 2) > Math.floor(before * 2)) footstep(Math.floor(st.phaseAcc * 2) % 2 === 0 ? 1 : -1);

    // idle life
    if (st.moveK > 0.15 || mover.air) {
      st.idleT = 0;
      // walking off ends an idle action; gestures for interactions play out
      if (st.act && !['wave', 'reach', 'nod', 'pet'].includes(st.act.name)) st.act.t = Math.max(st.act.t, st.act.dur - 0.25);
    } else st.idleT += dt;
    if (st.act) {
      st.act.t += dt;
      if (st.act.t >= st.act.dur) st.act = null;
    }
    if (!st.act && !st.hold && st.idleT > 3.5) {
      st.nextIdle -= dt;
      if (st.nextIdle <= 0) {
        const r = Math.random();
        if (st.seat) play(r < 0.25 && !st.lantern ? 'sky' : 'look');
        else if (st.idleT > 12 && r < 0.3) play('scratch');
        else if (st.idleT > 8 && r < 0.42) play('stretch');
        else if (r < 0.62 && !st.lantern) play('sky');
        else play('look');
        st.nextIdle = 4 + Math.random() * 5;
      }
    } else if (st.idleT < 0.5) st.nextIdle = 2.5 + Math.random() * 2;

    // blink
    st.blinkT -= dt;
    if (st.blinkT <= 0) {
      st.blinking = 0.12;
      st.blinkT = 2.2 + Math.random() * 3.5;
    }
    st.blinking = Math.max(0, st.blinking - dt);

    // the lantern comes out at dusk
    const lamps = U.uLamps.value;
    if (!st.lantern && lamps > 0.42) st.lantern = true;
    if (st.lantern && lamps < 0.3) st.lantern = false;
    st.lanternK += ((st.lantern ? 1 : 0) - st.lanternK) * (1 - Math.exp(-dt * 5));

    // winter: scarf and breath puffs
    const cold = (envr?.seasonIndex === 3) || (envr?.snowCover ?? 0) > 0.4;
    R.show('scarf', cold);
    if (cold || (envr && envr.hour > 5 && envr.hour < 7.6 && envr.seasonIndex === 2)) {
      st.breathT -= dt;
      if (st.breathT <= 0) {
        st.breathT = (st.runK > 0.5 ? 1.0 : 2.4) + Math.random() * 0.8;
        breathPuff();
      }
    }

    // wading splashes between steps
    if (mover.wade > 0.06 && st.moveK > 0.3) {
      st.wadeStepT -= dt;
      if (st.wadeStepT <= 0) {
        st.wadeStepT = 0.35;
        fx.ripple(mover.pos.x, world.heightAt(mover.pos.x, mover.pos.z) + mover.wade, mover.pos.z);
      }
    }

    // hat spring: driven by the body's bob
    const bob = bodyBob();
    const bobV = (bob - st.prevBob) / Math.max(dt, 1e-4);
    const bobA = (bobV - st.prevBobV) / Math.max(dt, 1e-4);
    st.prevBob = bob;
    st.prevBobV = bobV;
    const landKick = mover.lastLand > 0 && world.time - mover.lastLand < dt * 1.5 ? -2.5 : 0;
    st.hatV += (-420 * st.hatY - 16 * st.hatV - Math.max(-30, Math.min(30, bobA)) * 0.9 + landKick * 20) * dt;
    st.hatY += st.hatV * dt;
    st.hatY = Math.max(-0.03, Math.min(0.03, st.hatY));
    st.hatRV += (-260 * st.hatR - 12 * st.hatRV + (mover.turnVel || 0) * sp * 0.6 * dt * 60 * 0.02) * dt;
    st.hatR += st.hatRV * dt;
    st.hatR = Math.max(-0.12, Math.min(0.12, st.hatR));

    // lantern pendulum: driven by the arm swing and by speeding up / slowing down
    const handZ = -Math.sin(armSwing()) * 0.3;
    const handV = (handZ - st.prevHandZ) / Math.max(dt, 1e-4);
    const handA = (handV - st.prevHandZV) / Math.max(dt, 1e-4);
    st.prevHandZ = handZ;
    st.prevHandZV = handV;
    const acc = (sp - st.prevSpeed) / Math.max(dt, 1e-4);
    st.prevSpeed = sp;
    st.swingXV += (-(9.8 / 0.12) * Math.sin(st.swingX) - 5.5 * st.swingXV + (Math.max(-20, Math.min(20, handA)) * 0.5 + Math.max(-12, Math.min(12, acc)) * 0.6) / 0.12 * 0.12) * dt;
    st.swingX = Math.max(-0.6, Math.min(0.6, st.swingX + st.swingXV * dt));
    st.swingZV += (-(9.8 / 0.12) * Math.sin(st.swingZ) - 5.5 * st.swingZV + (mover.turnVel || 0) * sp * 1.2) * dt;
    st.swingZ = Math.max(-0.5, Math.min(0.5, st.swingZ + st.swingZV * dt));

    // looking: at a point of interest when there is one, else at what the idle action says
    updateLook(dt);
    for (const e of mover.events) if (e.type === 'land') world.emit('land', { kind: 'farmer', surface: world.surfaceAt(e.x, e.z), x: e.x, z: e.z });
    mover.events.length = 0;
  }

  function bodyBob() {
    const m = st.moveK, rk = st.runK;
    return (0.016 + 0.03 * rk) * -Math.cos(st.phase * TAU * 2) * m;
  }
  function armSwing() {
    const m = st.moveK, rk = st.runK;
    return (0.38 + 0.42 * rk) * Math.cos(st.phase * TAU) * m;
  }

  function footstep(side) {
    const x = mover.pos.x + Math.cos(mover.facing) * 0.085 * side;
    const z = mover.pos.z - Math.sin(mover.facing) * 0.085 * side;
    const surface = world.surfaceAt(x, z);
    world.emit('step', { kind: 'farmer', surface, x, z, run: st.runK > 0.5 });
    fx.step(surface, x, mover.pos.y, z, st.runK, mover.wade, mover.vel);
  }

  function breathPuff() {
    const f = mover.facing;
    tmp.set(Math.sin(f) * 0.26, 1.15, Math.cos(f) * 0.26).add(mover.pos);
    fx.breath(tmp.x, tmp.y, tmp.z, Math.sin(f) * 0.25 + mover.vel.x * 0.5, Math.cos(f) * 0.25 + mover.vel.z * 0.5);
  }

  function updateLook(dt) {
    const g = st.lookGoal;
    g.yaw = 0;
    g.pitch = 0;
    g.tilt = 0;
    const a = st.act;
    if (a && a.name === 'look') {
      const k = env(a, 0.45, 0.55);
      g.yaw = a.data.yaw * k;
      g.pitch = a.data.pitch * k;
      g.tilt = -a.data.yaw * 0.08 * k;
    } else if (st.lookAt && st.moveK < 0.6) {
      const dx = st.lookAt.x - mover.pos.x, dz = st.lookAt.z - mover.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3 && d < 6) {
        const yaw = wrapAngle(Math.atan2(dx, dz) - mover.facing);
        if (Math.abs(yaw) < 2.0) {
          g.yaw = Math.max(-1.1, Math.min(1.1, yaw));
          g.pitch = Math.max(-0.2, Math.min(0.45, Math.atan2((mover.pos.y + 1.1) - (st.lookAt.y ?? mover.pos.y), d) * 0.8));
        }
      }
    }
    const k = 1 - Math.exp(-dt * 5);
    st.look.yaw += (g.yaw - st.look.yaw) * k;
    st.look.pitch += (g.pitch - st.look.pitch) * k;
    st.look.tilt += (g.tilt - st.look.tilt) * k;
  }

  // ---- the pose ---------------------------------------------------------------------------
  function buildPose() {
    const P = pose.clear();
    const t = st.time;
    const m = st.moveK, rk = st.runK, wk = 1 - rk;
    const ph = st.phase * TAU;
    const s1 = Math.sin(ph), c1 = Math.cos(ph);
    const still = 1 - m;
    const lk = st.lanternK;

    // standing: breathing, weight shifting, relaxed arms
    const br = Math.sin((t * TAU) / 3.6);
    P.s(B.chest, 1 + 0.01 * br * still, 1 + 0.016 * br * still, 1 + 0.012 * br * still);
    P.t(B.hips, 0.006 * Math.sin(t * 0.7) * still, 0.003 * br * still, 0);
    P.r(B.hips, 0, 0, 0.02 * Math.sin(t * 0.7) * still);
    P.r(B.chest, 0, 0, -0.015 * Math.sin(t * 0.7) * still);
    P.r(B.armL, 0, 0, 0.1 + 0.015 * br * still);
    P.r(B.armR, 0, 0, -0.1 - 0.015 * br * still);
    P.r(B.foreL, -0.15, 0, 0);
    P.r(B.foreR, -0.15, 0, 0);
    P.r(B.hat, -0.17, 0, 0);

    // walking and running
    if (m > 0.001) {
      const thA = 0.44 + 0.46 * rk;
      P.r(B.thighL, -thA * c1 * m, 0, 0);
      P.r(B.thighR, thA * c1 * m, 0, 0);
      const kA = 0.85 + 0.85 * rk;
      const kneeL = 0.1 + kA * Math.max(0, -s1);
      const kneeR = 0.1 + kA * Math.max(0, s1);
      P.r(B.shinL, kneeL * m, 0, 0);
      P.r(B.shinR, kneeR * m, 0, 0);
      P.r(B.footL, (thA * c1 - kneeL * 0.75 + 0.25 * Math.max(0, c1 - 0.6)) * m * 0.8, 0, 0);
      P.r(B.footR, (-thA * c1 - kneeR * 0.75 + 0.25 * Math.max(0, -c1 - 0.6)) * m * 0.8, 0, 0);
      P.t(B.hips, 0, bodyBob() - 0.035 * rk * m, 0);
      P.r(B.hips, 0.03 * rk * m, 0.1 * c1 * m, 0.035 * s1 * m * wk);
      P.r(B.chest, (0.04 + 0.17 * rk) * m, -0.16 * c1 * m, -0.02 * s1 * m);
      const arA = 0.36 + 0.46 * rk;
      const armK = 1 - 0.75 * lk;
      P.r(B.armL, arA * c1 * m * armK, 0, 0.05 * rk * m);
      P.r(B.armR, -arA * c1 * m, 0, -0.05 * rk * m);
      P.r(B.foreL, -(0.1 + 1.25 * rk + 0.3 * Math.max(0, -c1) * wk) * m * armK, 0, 0);
      P.r(B.foreR, -(0.1 + 1.25 * rk + 0.3 * Math.max(0, c1) * wk) * m, 0, 0);
      P.r(B.head, (-0.05 - 0.13 * rk) * m - 0.035 * Math.cos(ph * 2) * m, 0.13 * c1 * m, 0);
      // lean into turns
      const lean = Math.max(-0.16, Math.min(0.16, -(mover.turnVel || 0) * mover.speed * 0.025));
      P.r(B.hips, 0, 0, lean * m);
    }

    // sitting on a bench or a log: thighs forward, shins down, hands on the knees
    const sk = st.sitK;
    if (sk > 0.001) {
      // hips on the seat (seat height h above the floor); short legs dangle and swing a little
      const h = st.seatH ?? 0.45;
      P.t(B.hips, 0, ((h + 0.11) / SCALE - 0.5) * sk, -0.2 * sk);
      for (const [s, side, ph] of [['L', 1, 0], ['R', -1, 2.1]]) {
        P.r(B['thigh' + s], -1.5 * sk, 0, side * 0.06 * sk);
        P.r(B['shin' + s], (1.42 + 0.16 * Math.sin(t * 1.4 + ph)) * sk, 0, 0);
        P.r(B['foot' + s], 0.15 * sk, 0, 0);
      }
      P.r(B.chest, 0.06 * sk, 0, 0);
      P.r(B.armR, -0.55 * sk, 0, 0.0);
      P.r(B.foreR, -0.75 * sk, 0, 0);
      P.r(B.armL, -0.55 * sk * (1 - lk), 0, 0);
      P.r(B.foreL, -0.75 * sk * (1 - lk), 0, 0);
    }

    // in the air (fell off something)
    if (mover.air) {
      P.r(B.armL, -0.4, 0, 0.5);
      P.r(B.armR, -0.4, 0, -0.5);
      P.r(B.thighL, -0.4, 0, 0);
      P.r(B.shinL, 0.7, 0, 0);
      P.r(B.thighR, -0.1, 0, 0);
      P.r(B.shinR, 0.3, 0, 0);
    }

    // carrying the lantern: left arm forward, elbow bent, lantern in front at the hip
    if (lk > 0.001) {
      P.r(B.armL, -0.32 * lk, 0.1 * lk, 0.06 * lk);
      P.r(B.foreL, -0.95 * lk, 0, 0);
    }

    // actions
    const a = st.act;
    if (a) {
      const n = a.name;
      if (n === 'scratch') {
        const w = env(a, 0.35, 0.4);
        const sc = Math.sin(a.t * 24) * sstep(0.45, 0.6, a.t) * (1 - sstep(a.dur - 0.5, a.dur - 0.35, a.t));
        P.r(B.armR, -2.55 * w, 0.25 * w, -0.5 * w);
        P.r(B.foreR, (-1.85 + 0.18 * sc) * w, 0, 0);
        P.r(B.head, 0.14 * w, -0.12 * w, -0.2 * w);
        P.r(B.hat, 0.1 * w, 0, 0.14 * w);
        P.r(B.chest, 0, 0, 0.04 * w);
      } else if (n === 'stretch') {
        const w = env(a, 0.5, 0.55);
        P.r(B.armL, -2.85 * w, 0, 0.3 * w);
        P.r(B.armR, -2.85 * w, 0, -0.3 * w);
        P.r(B.foreL, -0.25 * w, 0, 0);
        P.r(B.foreR, -0.25 * w, 0, 0);
        P.r(B.chest, -0.16 * w, 0, 0);
        P.r(B.head, -0.3 * w, 0, 0);
        P.t(B.hips, 0, 0.02 * w, 0);
        P.r(B.footL, 0.25 * w, 0, 0);
        P.r(B.footR, 0.25 * w, 0, 0);
      } else if (n === 'sky') {
        const w = env(a, 0.4, 0.45);
        P.r(B.armR, -2.15 * w, 0.2 * w, -0.32 * w);
        P.r(B.foreR, -2.05 * w, 0, 0);
        P.r(B.head, -0.28 * w, a.data.yaw * w, 0);
        P.r(B.chest, -0.04 * w, a.data.yaw * 0.3 * w, 0);
      } else if (n === 'reach') {
        const w = env(a, 0.2, 0.3);
        P.r(B.armR, -1.3 * w, 0, -0.1 * w);
        P.r(B.foreR, -0.3 * w, 0, 0);
        P.r(B.chest, 0.14 * w, -0.08 * w, 0);
        P.r(B.head, 0.12 * w, 0, 0);
      } else if (n === 'pet') {
        const w = env(a, 0.4, 0.45);
        const pat = Math.sin(a.t * 9) * sstep(0.45, 0.6, a.t) * (1 - sstep(a.dur - 0.55, a.dur - 0.4, a.t));
        P.t(B.hips, 0, -0.2 * w, 0.02 * w);
        P.r(B.thighL, -1.15 * w, 0, 0.12 * w);
        P.r(B.thighR, -1.15 * w, 0, -0.12 * w);
        P.r(B.shinL, 1.95 * w, 0, 0);
        P.r(B.shinR, 1.95 * w, 0, 0);
        P.r(B.footL, -0.8 * w, 0, 0);
        P.r(B.footR, -0.8 * w, 0, 0);
        P.r(B.chest, 0.42 * w, 0, 0);
        P.r(B.head, 0.3 * w, 0, 0);
        P.r(B.armR, (-0.95 + 0.12 * pat) * w, 0, -0.05 * w);
        P.r(B.foreR, -0.35 * w, 0, 0);
      } else if (n === 'wave') {
        const w = env(a, 0.3, 0.35);
        const wv = Math.sin(a.t * 11) * sstep(0.25, 0.4, a.t);
        P.r(B.armR, -0.35 * w, 0.2 * w, -2.55 * w);
        P.r(B.foreR, -0.45 * w, 0, wv * 0.45 * w);
        P.r(B.head, -0.06 * w, -0.15 * w, 0.08 * w);
      } else if (n === 'nod') {
        const w = env(a, 0.15, 0.2);
        P.r(B.head, 0.28 * Math.sin((a.t / a.dur) * Math.PI * 2) * w, 0, 0);
      }
    }

    // head look (idle glances, other characters, interactables)
    P.r(B.head, st.look.pitch, st.look.yaw, st.look.tilt);
    P.r(B.chest, 0, st.look.yaw * 0.18, 0);

    // hat spring
    P.t(B.hat, 0, st.hatY, 0);
    P.r(B.hat, -st.hatY * 2.2, 0, st.hatR);

    // lantern hangs straight down whatever the arm does, plus its swing
    const ai = B.armL * 9, fi = B.foreL * 9, ci = B.chest * 9, hi = B.hips * 9;
    const pitch = P.a[ai] + P.a[fi] + P.a[ci] + P.a[hi];
    const roll = P.a[ai + 2] + P.a[fi + 2] + P.a[ci + 2] + P.a[hi + 2];
    P.r(B.lantern, -pitch + st.swingX, 0, -roll + st.swingZ);

    // scarf tail flutters a little
    P.r(B.scarf, 0.25 * m + 0.05 * Math.sin(t * 3.1) + st.moveK * rk * 0.3, 0, 0.05 * Math.sin(t * 2.3));
  }

  function post() {
    R.show('eyes', st.blinking <= 0);
    R.show('lantern', st.lanternK > 0.5);
    buildPose();
    R.apply(pose);
    snapToPixels(rig, mover.pos, snapped);
    R.group.position.copy(snapped);
    R.group.rotation.y = mover.facing;
    R.group.updateMatrixWorld(true);
    // the lantern's light sits in the glass
    // the light fades in as he takes the lantern out at dusk
    light.on = st.lanternK > 0.04;
    light.intensity = LANTERN * Math.min(1, st.lanternK * 1.4);
    if (light.on) {
      R.pointOn(B.lantern, 0.217, 0.405, 0.012, tmp);
      lampPos.copy(tmp).applyMatrix4(R.group.matrixWorld);
      lampPos.y += 0.15;
    }
  }

  /** sit on a seat { x, y, z, face }: called once he stands right in front of it */
  function sitOn(seat) {
    const f = seat.face ?? 0;
    // feet a thigh's length in front of the seat
    const fx = seat.x + Math.sin(f) * 0.2 * SCALE, fz = seat.z + Math.cos(f) * 0.2 * SCALE;
    st.seatH = Math.max(0.2, Math.min(0.7, seat.y - world.standHeight(fx, fz, seat.y)));
    st.seat = { x: fx, z: fz, face: f, from: [mover.pos.x, mover.pos.z], t: 0, leaving: false };
    st.act = null;
    st.idleT = 0;
  }

  /** get up at once (teleports, scripted moves) */
  function standUp() {
    st.seat = null;
    st.sitK = 0;
  }

  return {
    kind: 'farmer',
    rig: R,
    sitOn,
    standUp,
    get sitting() {
      return !!st.seat && !st.seat.leaving;
    },
    mover,
    actor,
    state: st,
    light,
    play,
    update,
    post,
    /** world position of the head (for camera framing, speech bubbles) */
    headPos(out = new THREE.Vector3()) {
      return out.set(mover.pos.x, mover.pos.y + 1.15, mover.pos.z);
    },
  };
}
