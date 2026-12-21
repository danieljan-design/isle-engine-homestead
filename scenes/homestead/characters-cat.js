import * as THREE from 'three';
import { defineRamp } from '../../engine/palette.js';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { SkinRig, Pose, ellipsoid, capsule, snapToPixels, clamp01, sstep } from './characters-rig.js';
import { Mover, wrapAngle } from './characters-actor.js';
import { CHAR_MAT } from './characters-farmer.js';

// The cat: an orange tabby. Trot and gallop, tail up and swaying, ears that twitch; sits, grooms, loafs,
// yawns and curls up asleep; jumps onto low things.
// Round B (Nov 6): the whole cat is drawn 1.8x (about 1 m nose to rump, 0.6 m tall sitting), in the size family
// of the bigger creatures, so it reads at the play zoom (about 15 art px long and 2 px ears at ppu 15). The model
// is built at the old size and scaled at the root; its mover, stride and jumps grow with it.
export const CAT_SCALE = 1.8;

defineRamp('chars.catFur', ['#3a1a16', '#66301c', '#94481f', '#bc6427', '#da8536', '#eea653']);
defineRamp('chars.catWhite', ['#6c6266', '#988c8a', '#c4b9ab', '#e2d9c8', '#f5f0e2']);
defineRamp('chars.catPink', ['#5a2830', '#8c3e48', '#bc6068', '#dc8a8a']);
defineRamp('chars.catEye', ['#101310', '#1a2014', '#2a3a1a', '#486422']);

const TAU = Math.PI * 2;

function materials() {
  return {
    fur: makeVaryingMaterial({ ramp: 'chars.catFur', ramp2: 'chars.catWhite', ...CHAR_MAT, lift: 0.04 }),
    pink: makeVaryingMaterial({ ramp: 'chars.catPink', ramp2: 'chars.catFur', ...CHAR_MAT }),
    eye: makeMaterial({ ramp: 'chars.catEye', grain: 0, sunK: 0.3, skyK: 0.1, outline: 0, snow: 0, wet: 0, emissive: [0.55, 0.8, 0.25], emissiveNight: 0.75, emissiveDay: 0, glow: 0.7 }),
  };
}

// tail: bind direction (up and back), segment length
const TAIL_DIR = new THREE.Vector3(0, 0, -1); // bind: straight back, so rx curls up/down and ry curls sideways
const TAIL_SEG = 0.082;
const TAIL_N = 5;
const TAIL_BASE = [0, 0.2, -0.2];

function buildModel(M) {
  const R = new SkinRig('cat');
  R.bone('rear', null, 0, 0.16, -0.13);
  R.bone('front', 'rear', 0, 0.172, -0.02);
  R.bone('head', 'front', 0, 0.235, 0.15);
  R.bone('earL', 'head', 0.046, 0.326, 0.19);
  R.bone('earR', 'head', -0.046, 0.326, 0.19);
  let prev = 'rear';
  for (let i = 0; i < TAIL_N; i++) {
    const p = new THREE.Vector3(...TAIL_BASE).addScaledVector(TAIL_DIR, i * TAIL_SEG);
    R.bone('tail' + i, prev, p.x, p.y, p.z, 'XYZ');
    prev = 'tail' + i;
  }
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.bone('legF' + s, 'front', side * 0.042, 0.16, 0.1);
    R.bone('pawF' + s, 'legF' + s, side * 0.042, 0.048, 0.106);
    R.bone('legB' + s, 'rear', side * 0.055, 0.165, -0.12);
    R.bone('shinB' + s, 'legB' + s, side * 0.055, 0.1, -0.158);
  }

  const stripes = (period, amt, phase = 0) => (v) => -amt * sstep(0.25, 0.75, Math.sin((v + phase) * TAU / period));

  // body: one long ellipsoid, rear half on 'rear', front half on 'front' (the spine bends smoothly)
  const body = ellipsoid(0.088, 0.086, 0.215, 0, 0.168, -0.015, 18, 24, 'z');
  {
    // deeper chest, slimmer waist, rounder rump
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const zz = (z + 0.015) / 0.215;
      const chest = Math.exp(-((zz - 0.45) ** 2) / 0.08);
      const waist = Math.exp(-((zz + 0.05) ** 2) / 0.05);
      const sy = y < 0.168 ? 1 + 0.16 * chest - 0.1 * waist : 1 - 0.05 * waist;
      const sx = 1 - 0.1 * waist + 0.04 * chest;
      p.setXYZ(i, x * sx, 0.168 + (y - 0.168) * sy, z);
    }
    body.computeVertexNormals();
  }
  R.add(body, M.fur, 'rear', {
    bone2: 'front',
    weight: (x, y, z) => sstep(0.06, -0.1, z),
    light: (x, y, z) => {
      const up = sstep(0.17, 0.215, y);
      return stripes(0.074, 0.3, 0.01)(z) * up * (Math.abs(x) < 0.07 ? 1 : 0.6) - 0.12 * sstep(0.235, 0.25, y);
    },
    blend: (x, y, z) => Math.max(sstep(0.118, 0.102, y), z > 0.1 && y < 0.205 ? sstep(0.1, 0.16, z) : 0),
  });

  // head, cheeks, muzzle, chin, nose
  R.add(ellipsoid(0.086, 0.076, 0.079, 0, 0.27, 0.205, 14, 10), M.fur, 'head', {
    light: (x, y, z) => (y > 0.31 && Math.abs(x) < 0.04 && z < 0.27 ? -0.26 * sstep(0.2, 0.8, Math.sin(x * TAU / 0.03 + 1.6)) : 0) + (y > 0.33 ? -0.05 : 0),
    blend: (x, y, z) => (z > 0.25 && y < 0.255 ? 1 : 0),
  });
  for (const side of [1, -1]) {
    R.add(ellipsoid(0.044, 0.035, 0.042, side * 0.054, 0.246, 0.222, 8, 6), M.fur, 'head', { light: 0.04, blend: (x, y) => (y < 0.243 ? 1 : 0) });
  }
  R.add(ellipsoid(0.039, 0.027, 0.03, 0, 0.243, 0.27, 8, 6), M.fur, 'head', { blend: 1 });
  R.add(ellipsoid(0.026, 0.018, 0.022, 0, 0.226, 0.254, 6, 4), M.fur, 'head', { blend: 1, light: -0.05 });
  R.add(ellipsoid(0.014, 0.01, 0.011, 0, 0.262, 0.296, 6, 4), M.pink, 'head', { light: 0.05 });
  R.add(ellipsoid(0.017, 0.012, 0.012, 0, 0.226, 0.279, 6, 4), M.pink, 'head', { tag: 'mouth', light: -0.25 });
  for (const side of [1, -1]) {
    R.add(ellipsoid(0.0155, 0.019, 0.009, side * 0.036, 0.284, 0.269, 6, 5), M.eye, 'head', { tag: 'eyes' });
    // ears: outer fur and pink inside
    const ear = new THREE.ConeGeometry(0.037, 0.08, 4).translate(0, 0.04, 0).rotateY(Math.PI / 4);
    ear.scale(1, 1, 0.55).rotateX(-0.12).rotateZ(-side * 0.32).translate(side * 0.046, 0.322, 0.19);
    R.add(ear, M.fur, side > 0 ? 'earL' : 'earR', { light: (x, y) => (y > 0.38 ? -0.15 : 0) });
    const inner = new THREE.ConeGeometry(0.022, 0.052, 3).translate(0, 0.026, 0).rotateY(Math.PI);
    inner.scale(1, 1, 0.4).rotateX(-0.12).rotateZ(-side * 0.32).translate(side * 0.046, 0.326, 0.2);
    R.add(inner, M.pink, side > 0 ? 'earL' : 'earR', { light: 0.05 });
  }

  // legs: orange with white socks
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    const x = side * 0.042;
    R.add(capsule([x, 0.19, 0.1], [x, 0.05, 0.106], 0.028, 7), M.fur, 'legF' + s, { light: (px, y) => stripes(0.05, 0.2)(y) * (y > 0.08 ? 1 : 0), blend: (px, y) => sstep(0.052, 0.04, y) });
    R.add(ellipsoid(0.03, 0.021, 0.04, x, 0.02, 0.12, 8, 5), M.fur, 'pawF' + s, { blend: 1 });
    const xb = side * 0.058;
    R.add(ellipsoid(0.044, 0.066, 0.064, xb, 0.145, -0.125, 9, 7), M.fur, 'legB' + s, { light: (px, y, z) => stripes(0.06, 0.22)(y + z * 0.5) });
    R.add(capsule([side * 0.055, 0.105, -0.162], [side * 0.053, 0.04, -0.148], 0.026, 7), M.fur, 'shinB' + s, { blend: (px, y) => sstep(0.05, 0.038, y) });
    R.add(ellipsoid(0.028, 0.02, 0.037, side * 0.053, 0.019, -0.132, 8, 5), M.fur, 'shinB' + s, { blend: 1 });
  }

  // tail: rigid segments with ball joints, ringed, dark tip
  for (let i = 0; i < TAIL_N; i++) {
    const a = new THREE.Vector3(...TAIL_BASE).addScaledVector(TAIL_DIR, i * TAIL_SEG);
    const b = a.clone().addScaledVector(TAIL_DIR, TAIL_SEG);
    const r0 = 0.034 - i * 0.0022, r1 = 0.034 - (i + 1) * 0.0022;
    const seg = capsule(a.toArray(), b.toArray(), (r0 + r1) / 2, 7, 2);
    R.add(seg, M.fur, 'tail' + i, {
      light: (x, y, z) => {
        const along = TAIL_BASE[2] - z;
        return -0.3 * sstep(0.2, 0.7, Math.sin((along * TAU) / 0.07 + 0.8)) - (i === TAIL_N - 1 ? 0.12 : 0);
      },
    });
  }

  R.build({ center: [0, 0.22, -0.05], radius: 0.7 });
  return R;
}

export function buildCat(ctx, fx) {
  const { world, rig } = ctx;
  const M = materials();
  const R = buildModel(M);
  R.group.scale.setScalar(CAT_SCALE);
  ctx.scene.add(R.group);
  const B = R.index;
  const mover = new Mover(ctx, { kind: 'cat', radius: 0.21, walk: 1.4, run: 4.0, accel: 12, turnRate: 12, maxStep: 0.38, maxWade: 0.11, wadeSlow: 1.4 });
  const pose = new Pose(R.bones.length);
  const tmp = new THREE.Vector3();
  const snapped = new THREE.Vector3();
  const lookGoal = { yaw: 0, pitch: 0 };
  const AROUND = [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]];

  const st = {
    time: 0, phase: 0, phaseAcc: 0, moveK: 0, runK: 0, idleT: 0,
    posture: 'stand', w: { stand: 1, sit: 0, loaf: 0, sleep: 0 },
    act: null, nextAct: 4, earT: 1.5, ear: 0, earSide: 1, flickT: 3, flick: 0,
    blinkT: 3, blinking: 0,
    crouch: 0, jumpPlan: null, crouchT: 0, landT: 9,
    look: { yaw: 0, pitch: 0 }, lookAt: null,
    active: false, hold: false, breathT: 2,
  };

  const actor = {
    kind: 'cat',
    pos: mover.pos,
    vel: mover.vel,
    get facing() { return mover.facing; },
    get moving() { return mover.speed > 0.2; },
    get running() { return st.runK > 0.5; },
    get grounded() { return mover.grounded; },
    get asleep() { return st.w.sleep > 0.6; },
    /** play a gesture: 'groom' | 'yawn' | 'stretch' | 'meow' | 'headbutt' | 'look' */
    gesture(name, opts = {}) { play(name, opts); },
    face(x, z) { mover.faceGoal = Math.atan2(x - mover.pos.x, z - mover.pos.z); },
  };

  const DUR = { groom: 3.2, yawn: 1.6, stretch: 1.8, meow: 0.8, headbutt: 1.4, look: 2.4, purr: 2.0 };
  function play(name, opts = {}) {
    if (!DUR[name]) return;
    st.act = { name, t: 0, dur: opts.dur || DUR[name], data: { ...opts } };
    if (name === 'look') st.act.data.yaw = opts.yaw ?? (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.5);
    if (name === 'stretch' || name === 'headbutt') mover.frozen = Math.max(mover.frozen, (opts.dur || DUR[name]) * 0.7);
  }
  const env = (a, i = 0.25, o = 0.3) => sstep(0, i, a.t) * (1 - sstep(a.dur - o, a.dur, a.t));

  /** the posture the cat settles into when idle */
  function setPosture(p) {
    st.posture = p;
  }

  /** start a jump (Space): crouch, then the arc */
  function jump() {
    if (mover.air || st.crouchT > 0) return false;
    const moving = Math.hypot(mover.vel.x, mover.vel.z) > 0.3;
    const dir = moving ? Math.atan2(mover.vel.x, mover.vel.z) : mover.facing;
    const reach = moving ? (st.runK > 0.5 ? 2.0 : 1.45) : 1.1;
    const plan = mover.planJump(Math.sin(dir), Math.cos(dir), reach, 1.25);
    if (!plan) return false;
    st.jumpPlan = plan;
    st.crouchT = moving ? 0.07 : 0.16;
    st.idleT = 0;
    setPosture('stand');
    mover.frozen = st.crouchT + 0.02;
    return true;
  }

  function update(dt, envr) {
    st.time += dt;
    // crouch before the jump, then go
    if (st.crouchT > 0) {
      st.crouchT -= dt;
      st.crouch = Math.min(1, st.crouch + dt / 0.08);
      if (st.crouchT <= 0 && st.jumpPlan) {
        mover.jump(st.jumpPlan);
        st.jumpPlan = null;
      }
    } else st.crouch = Math.max(0, st.crouch - dt / 0.1);
    mover.update(dt);
    const sp = mover.speed;
    const moveGoal = mover.air ? 0 : clamp01((sp - 0.05) / 0.3);
    st.moveK += (moveGoal - st.moveK) * (1 - Math.exp(-dt * (moveGoal > st.moveK ? 10 : 7)));
    const runGoal = clamp01((sp - mover.walk * 1.1) / (mover.run - mover.walk * 1.1));
    st.runK += (runGoal - st.runK) * (1 - Math.exp(-dt * 6));
    const cycle = (0.44 + st.runK * 0.5) * 1.6; // metres per stride: a bigger cat takes longer steps
    const before = st.phaseAcc;
    if (st.moveK > 0.02) st.phaseAcc += (sp * dt) / cycle;
    st.phase = st.phaseAcc % 1;
    if (st.moveK > 0.35 && Math.floor(st.phaseAcc * 2) > Math.floor(before * 2)) {
      const x = mover.pos.x, z = mover.pos.z;
      const surface = world.surfaceAt(x, z);
      world.emit('step', { kind: 'cat', surface, x, z, run: st.runK > 0.5 });
      fx.step(surface, x, mover.pos.y, z, st.runK * 0.6, mover.wade, mover.vel, 0.65); // paws in the shallow edge splash a little
    }

    // posture: stand while moving; when idle sit, then loaf, then curl up asleep
    if (st.moveK > 0.1 || mover.air || st.crouchT > 0) {
      st.idleT = 0;
      setPosture('stand');
      if (st.act && !['meow', 'headbutt', 'purr'].includes(st.act.name)) st.act.t = Math.max(st.act.t, st.act.dur - 0.2);
    } else if (!st.hold) {
      st.idleT += dt;
      const narrow = mover.raised && !wideTop();
      const lazy = st.active ? 1 : 0.32; // the cat on its own settles down much sooner
      if (st.posture === 'stand' && st.idleT > 1.4) setPosture('sit');
      if (!narrow && st.posture === 'sit' && st.idleT > 30 * lazy && !st.act) setPosture('loaf');
      if (!narrow && st.posture === 'loaf' && st.idleT > 58 * lazy && !st.act) setPosture('sleep');
    }
    const w = st.w;
    const rate = st.posture === 'stand' ? 7 : st.posture === 'sleep' ? 1.2 : 3.2;
    for (const k of ['stand', 'sit', 'loaf', 'sleep']) w[k] += ((st.posture === k ? 1 : 0) - w[k]) * (1 - Math.exp(-dt * rate));

    // idle actions
    if (st.act) {
      st.act.t += dt;
      if (st.act.t >= st.act.dur) st.act = null;
    }
    if (!st.act && !st.hold && st.idleT > 2.5 && st.posture !== 'sleep') {
      st.nextAct -= dt;
      if (st.nextAct <= 0) {
        const r = Math.random();
        if (st.posture === 'sit') play(r < 0.42 ? 'groom' : r < 0.62 ? 'yawn' : 'look');
        else if (st.posture === 'loaf') play(r < 0.35 ? 'yawn' : 'look');
        st.nextAct = 5 + Math.random() * 7;
      }
    }
    // little twitches
    st.earT -= dt;
    if (st.earT <= 0) {
      st.ear = 1;
      st.earSide = Math.random() < 0.5 ? 1 : -1;
      st.earT = 1.5 + Math.random() * (w.sleep > 0.5 ? 6 : 4);
    }
    st.ear = Math.max(0, st.ear - dt * 5);
    st.flickT -= dt;
    if (st.flickT <= 0) {
      st.flick = 1;
      st.flickT = 2 + Math.random() * 4;
    }
    st.flick = Math.max(0, st.flick - dt * 3);
    st.blinkT -= dt;
    if (st.blinkT <= 0) {
      st.blinking = 0.14;
      st.blinkT = 2.5 + Math.random() * 4;
    }
    st.blinking = Math.max(0, st.blinking - dt);

    // look at the farmer when he's near and the cat is awake
    const g = lookGoal;
    g.yaw = 0;
    g.pitch = 0;
    if (st.act && st.act.name === 'look') {
      g.yaw = st.act.data.yaw * env(st.act, 0.4, 0.5);
    } else if (st.lookAt && w.sleep < 0.3 && st.moveK < 0.5) {
      const dx = st.lookAt.x - mover.pos.x, dz = st.lookAt.z - mover.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3 && d < 5) {
        const yaw = wrapAngle(Math.atan2(dx, dz) - mover.facing);
        if (Math.abs(yaw) < 2.2) {
          g.yaw = Math.max(-1.2, Math.min(1.2, yaw));
          g.pitch = -Math.min(0.5, Math.atan2(1.0, d) * 0.6);
        }
      }
    }
    const kl = 1 - Math.exp(-dt * 4);
    st.look.yaw += (g.yaw - st.look.yaw) * kl;
    st.look.pitch += (g.pitch - st.look.pitch) * kl;

    // jump and land events
    for (const e of mover.events) {
      const surface = world.surfaceAt(e.x, e.z);
      if (e.type === 'jump') world.emit('jump', { kind: 'cat', surface, x: e.x, z: e.z });
      if (e.type === 'land') {
        world.emit('land', { kind: 'cat', surface, x: e.x, z: e.z, speed: e.speed });
        st.landT = 0;
        fx.step(surface, e.x, mover.pos.y, e.z, 0.8, 0, mover.vel, 0.7);
      }
    }
    mover.events.length = 0;
    st.landT += dt;

    // winter breath
    const cold = (envr?.seasonIndex === 3) || (envr?.snowCover ?? 0) > 0.4;
    if (cold && w.sleep < 0.5) {
      st.breathT -= dt;
      if (st.breathT <= 0) {
        st.breathT = 2.6 + Math.random();
        const f = mover.facing;
        fx.breath(mover.pos.x + Math.sin(f) * 0.3 * CAT_SCALE, mover.pos.y + 0.24 * CAT_SCALE, mover.pos.z + Math.cos(f) * 0.3 * CAT_SCALE, Math.sin(f) * 0.15, Math.cos(f) * 0.15, 0.7);
      }
    }
  }

  /** standing on something wide enough to lie down on (porch, bench, dock) rather than a narrow rail */
  function wideTop() {
    const x = mover.pos.x, z = mover.pos.z, y = mover.y;
    let n = 0;
    for (const [dx, dz] of AROUND) {
      const h = world.standHeight(x + dx, z + dz, y);
      if (Math.abs(h - y) < 0.06 && world.onSurface(x + dx, z + dz)) n++;
    }
    return n >= 4;
  }

  // ---- poses ----------------------------------------------------------------------------------
  function tailWave(P, t, amp, speed, k = 1) {
    for (let i = 0; i < TAIL_N; i++) P.r(B['tail' + i], 0, Math.sin(t * speed - i * 0.7) * amp * (0.4 + i * 0.2) * k, 0);
  }

  function standPose(P, w) {
    if (w < 1e-3) return;
    const t = st.time;
    P.r(B.head, 0.06, 0, 0, w);
    // tail up with a curl at the tip, a slow sway
    P.r(B.tail0, 1.38, 0.12, 0, w);
    P.r(B.tail1, 0.1, 0, 0, w);
    P.r(B.tail2, 0.1, 0, 0, w);
    P.r(B.tail3, 0.38, 0, 0, w);
    P.r(B.tail4, 0.55, 0, 0, w);
    tailWave(P, t, 0.08, 1.8, w);
  }

  function sitPose(P, w) {
    if (w < 1e-3) return;
    const t = st.time;
    // haunches on the ground, chest up, a compact body
    P.t(B.rear, 0, -0.03, 0.01, w);
    P.r(B.rear, -0.8, 0, 0, w);
    P.t(B.front, 0, 0, -0.035, w);
    P.r(B.front, -0.12, 0, 0, w);
    P.r(B.head, 0.94, 0, 0, w);
    // front legs straight down to the ground
    for (const s of ['L', 'R']) {
      P.r(B['legF' + s], 0.92, 0, 0, w);
      P.s(B['legF' + s], 1, 1.42, 1, w);
      P.s(B['pawF' + s], 1, 0.7, 1, w);
    }
    // hind legs folded along the ground, paws forward
    P.r(B.legBL, -0.75, 0, 0.16, w);
    P.r(B.legBR, -0.75, 0, -0.16, w);
    P.s(B.legBL, 1.12, 1.05, 1.1, w);
    P.s(B.legBR, 1.12, 1.05, 1.1, w);
    // tail: undo the body's pitch, lie on the ground and curl round the front paws
    P.r(B.tail0, 0.6, 1.15, 0, w);
    P.r(B.tail1, 0.22, 0.62, 0, w);
    P.r(B.tail2, 0.0, 0.62, 0, w);
    P.r(B.tail3, 0.0, 0.58, 0, w);
    P.r(B.tail4, 0.0, 0.5 + 0.18 * Math.sin(t * 2.1) * st.flick, 0, w);
    const br = Math.sin((t * TAU) / 3.0);
    P.s(B.front, 1 + 0.015 * br, 1 + 0.02 * br, 1, w);
  }

  function loafPose(P, w) {
    if (w < 1e-3) return;
    const t = st.time;
    // a tidy loaf: shorter, rounder, paws tucked away
    P.t(B.rear, 0, -0.08, 0.04, w);
    P.t(B.front, 0, -0.002, -0.06, w);
    P.r(B.front, 0.02, 0, 0, w);
    P.r(B.head, -0.04, 0, 0, w);
    P.t(B.head, 0, -0.004, 0, w);
    for (const s of ['L', 'R']) {
      P.s(B['legF' + s], 0.9, 0.3, 0.9, w);
      P.s(B['legB' + s], 1.0, 0.6, 0.95, w);
      P.s(B['shinB' + s], 0.9, 0.3, 0.9, w);
      P.t(B['legB' + s], 0, 0.0, 0.015, w);
    }
    P.r(B.tail0, -0.45, 0.55, 0, w);
    P.r(B.tail1, 0.3, 0.6, 0, w);
    P.r(B.tail2, 0.0, 0.6, 0, w);
    P.r(B.tail3, 0, 0.55, 0, w);
    P.r(B.tail4, 0, 0.45 + 0.2 * Math.sin(t * 1.7) * st.flick, 0, w);
    const br = Math.sin((t * TAU) / 3.4);
    P.s(B.rear, 1 + 0.02 * br, 1 + 0.03 * br, 1, w);
  }

  function sleepPose(P, w) {
    if (w < 1e-3) return;
    const t = st.time;
    // curled into a ball: the body bends round to the left, the tail wraps the same way, the nose tucks down
    // against it. Round C: a little looser and spread out as it relaxes (about 1.18x wider and longer), so
    // the napping cat reads as a cat at the play zoom (it was an 8 x 10 px ball at ppu 15)
    P.t(B.rear, 0, -0.095, 0.035, w);
    P.r(B.rear, 0, -0.55, 0.13, w);
    P.s(B.rear, 1.18, 1.03, 1.18, w);
    P.r(B.front, 0.04, 1.55, 0.05, w);
    P.t(B.front, 0.02, -0.004, -0.03, w);
    P.r(B.head, 0.72, 1.0, 0.33, w);
    P.t(B.head, 0, -0.062, -0.01, w);
    for (const s of ['L', 'R']) {
      P.s(B['legF' + s], 0.8, 0.22, 0.8, w);
      P.s(B['legB' + s], 0.9, 0.5, 0.9, w);
      P.s(B['shinB' + s], 0.8, 0.25, 0.8, w);
    }
    P.r(B.tail0, -0.45, -0.6, 0, w);
    P.r(B.tail1, 0.3, -0.75, 0, w);
    P.r(B.tail2, 0.04, -0.75, 0, w);
    P.r(B.tail3, 0, -0.7, 0, w);
    P.r(B.tail4, 0, -0.6, 0, w);
    P.r(B.earL, -0.35, 0, 0.3, w);
    P.r(B.earR, -0.35, 0, -0.3, w);
    const br = Math.sin((t * TAU) / 3.8);
    P.s(B.rear, 1 + 0.03 * br, 1 + 0.04 * br, 1, w);
    P.s(B.front, 1 + 0.02 * br, 1 + 0.03 * br, 1, w);
  }

  function locomotion(P) {
    const m = st.moveK * st.w.stand;
    if (m < 1e-3) return;
    const rk = st.runK, tk = 1 - rk;
    const ph = st.phase * TAU;
    // trot: diagonal pairs (front-left with back-right)
    if (tk > 0.01) {
      const k = m * tk;
      const legs = [['L', 0], ['R', Math.PI]];
      for (const [s, off] of legs) {
        const f = ph + off;
        const b = ph + off + Math.PI;
        P.r(B['legF' + s], -0.5 * Math.cos(f) * k, 0, 0);
        P.r(B['pawF' + s], 1.0 * Math.max(0, Math.sin(f)) * k, 0, 0);
        P.r(B['legB' + s], -0.42 * Math.cos(b) * k, 0, 0);
        P.r(B['shinB' + s], -0.75 * Math.max(0, Math.sin(b)) * k, 0, 0);
      }
      P.t(B.rear, 0, 0.007 * Math.cos(ph * 2) * k, 0);
      P.r(B.rear, 0, 0, 0.035 * Math.sin(ph) * k);
      P.r(B.front, 0, 0, -0.03 * Math.sin(ph) * k);
      P.r(B.head, 0.04 * k - 0.025 * Math.cos(ph * 2) * k, 0, 0);
      // tail up, gentle sway with the gait
      P.r(B.tail0, 0.1 * k, 0, 0);
      tailWave(P, st.time, 0.1, 3.2, k);
    }
    // gallop: front pair and hind pair, spine flexing
    if (rk > 0.01) {
      const k = m * rk;
      for (const [s, off] of [['L', 0], ['R', 0.45]]) {
        P.r(B['legF' + s], -0.95 * Math.cos(ph + off) * k, 0, 0);
        P.r(B['pawF' + s], 1.2 * Math.max(0, Math.sin(ph + off)) * k, 0, 0);
        P.r(B['legB' + s], 0.95 * Math.cos(ph + off + 0.3) * k, 0, 0);
        P.r(B['shinB' + s], -0.9 * Math.max(0, -Math.sin(ph + off + 0.3)) * k, 0, 0);
      }
      P.r(B.front, 0.22 * Math.sin(ph) * k, 0, 0);
      P.r(B.rear, -0.18 * Math.sin(ph) * k, 0, 0);
      P.t(B.rear, 0, (0.02 * Math.sin(ph * 2 - 0.6) + 0.01) * k, 0);
      P.s(B.front, 1, 1, 1 + 0.06 * Math.cos(ph) * k);
      P.r(B.head, -0.2 * Math.sin(ph) * k + 0.1 * k, 0, 0);
      // tail streams out behind
      P.r(B.tail0, -1.0 * k, 0, 0);
      P.r(B.tail1, -0.05 * k, 0, 0);
      P.r(B.tail3, -0.3 * k, 0, 0);
      P.r(B.tail4, -0.45 * k, 0, 0);
      for (let i = 0; i < TAIL_N; i++) P.r(B['tail' + i], 0.12 * Math.sin(ph - i * 0.8) * k, 0, 0);
      P.r(B.earL, -0.35 * k, 0, 0);
      P.r(B.earR, -0.35 * k, 0, 0);
    }
    // lean into turns
    const lean = Math.max(-0.25, Math.min(0.25, -(mover.turnVel || 0) * mover.speed * 0.05));
    P.r(B.rear, 0, 0, lean * m);
  }

  function airPose(P) {
    const cr = st.crouch;
    if (cr > 0.001) {
      // crouch to spring
      P.t(B.rear, 0, -0.05 * cr, 0);
      P.r(B.rear, 0.1 * cr, 0, 0);
      P.r(B.head, 0.1 * cr, 0, 0);
      P.r(B.legBL, -0.6 * cr, 0, 0);
      P.r(B.legBR, -0.6 * cr, 0, 0);
      P.r(B.shinBL, -0.4 * cr, 0, 0);
      P.r(B.shinBR, -0.4 * cr, 0, 0);
      P.r(B.legFL, -0.3 * cr, 0, 0);
      P.r(B.legFR, -0.3 * cr, 0, 0);
      P.r(B.pawFL, 0.6 * cr, 0, 0);
      P.r(B.pawFR, 0.6 * cr, 0, 0);
      P.r(B.tail0, -0.5 * cr, 0, 0);
    }
    const a = mover.air;
    if (a && a.plan) {
      const s = Math.min(1, mover.airT / a.plan.T);
      const up = Math.sin(s * Math.PI);
      const pitch = (0.5 - s) * 0.9; // nose up rising, nose down landing
      P.r(B.rear, -pitch, 0, 0);
      P.r(B.legFL, -1.1 + s * 0.6, 0, 0);
      P.r(B.legFR, -1.0 + s * 0.6, 0, 0);
      P.r(B.pawFL, 0.3 * up, 0, 0);
      P.r(B.pawFR, 0.3 * up, 0, 0);
      P.r(B.legBL, 0.9 - s * 0.5, 0, 0);
      P.r(B.legBR, 0.85 - s * 0.5, 0, 0);
      P.r(B.shinBL, 0.2 * up, 0, 0);
      P.r(B.shinBR, 0.2 * up, 0, 0);
      P.s(B.front, 1, 1, 1 + 0.08 * up);
      P.r(B.tail0, -0.45, 0, 0);
      P.r(B.tail3, 0.3 * up, 0, 0);
      P.r(B.head, pitch * 0.6, 0, 0);
    } else if (a) {
      P.r(B.legFL, -0.7, 0, 0);
      P.r(B.legFR, -0.7, 0, 0);
      P.r(B.legBL, 0.5, 0, 0);
      P.r(B.legBR, 0.5, 0, 0);
      P.r(B.tail0, -0.3, 0, 0);
    }
    // landing squash
    if (st.landT < 0.22) {
      const k = Math.sin((st.landT / 0.22) * Math.PI);
      P.t(B.rear, 0, -0.035 * k, 0);
      P.s(B.front, 1.06, 1 - 0.1 * k, 1);
      P.r(B.head, 0.15 * k, 0, 0);
    }
  }

  function actions(P) {
    const a = st.act;
    if (!a) return;
    const n = a.name;
    if (n === 'groom') {
      const w = env(a, 0.4, 0.45);
      const lick = Math.sin(a.t * 13) * sstep(0.5, 0.7, a.t) * (1 - sstep(a.dur - 0.6, a.dur - 0.45, a.t));
      const wipe = sstep(a.dur * 0.55, a.dur * 0.65, a.t) * (1 - sstep(a.dur - 0.7, a.dur - 0.45, a.t));
      P.r(B.legFL, (-1.55 + wipe * -0.35) * w, 0, -0.12 * w);
      P.r(B.pawFL, -1.1 * w, 0, 0);
      P.s(B.legFL, 1, 1 - 0.2 * st.w.sit, 1, w);
      P.r(B.head, (0.42 + 0.07 * lick - wipe * 0.35) * w, 0.3 * w, (0.15 + wipe * 0.3) * w);
      P.r(B.earL, -0.25 * w, 0, 0);
    } else if (n === 'yawn') {
      const w = env(a, 0.35, 0.4);
      P.r(B.head, -0.5 * w, 0, 0);
      P.r(B.earL, -0.45 * w, 0, 0.2 * w);
      P.r(B.earR, -0.45 * w, 0, -0.2 * w);
      P.r(B.front, -0.05 * w, 0, 0);
    } else if (n === 'stretch') {
      const w = env(a, 0.45, 0.5);
      P.r(B.front, 0.32 * w, 0, 0);
      P.t(B.front, 0, -0.045 * w, 0.02 * w);
      P.r(B.rear, 0.12 * w, 0, 0);
      P.r(B.legFL, -0.95 * w, 0, 0);
      P.r(B.legFR, -0.85 * w, 0, 0);
      P.r(B.head, -0.25 * w, 0, 0);
      P.r(B.tail0, 0.4 * w, 0, 0);
    } else if (n === 'meow') {
      const w = env(a, 0.12, 0.25);
      P.r(B.head, -0.3 * w, 0, 0);
      P.r(B.earL, 0.15 * w, 0, 0);
      P.r(B.earR, 0.15 * w, 0, 0);
    } else if (n === 'headbutt') {
      const w = env(a, 0.3, 0.4);
      const rub = Math.sin(a.t * 6);
      P.r(B.head, 0.2 * w, (0.35 + 0.1 * rub) * w, 0.35 * w);
      P.r(B.front, 0, 0.25 * w, 0.12 * w);
      P.r(B.rear, 0, 0, 0.1 * w);
      P.r(B.tail0, 0.35 * w, 0, 0);
      for (let i = 1; i < TAIL_N; i++) P.r(B['tail' + i], 0, 0.06 * Math.sin(a.t * 30 + i) * w, 0);
    } else if (n === 'purr') {
      const w = env(a, 0.3, 0.4);
      P.r(B.head, 0.1 * w, 0, 0.15 * Math.sin(a.t * 2) * w);
      P.r(B.earL, -0.1 * w, 0, 0);
    }
  }

  function buildPose() {
    const P = pose.clear();
    const w = st.w;
    standPose(P, w.stand);
    sitPose(P, w.sit);
    loafPose(P, w.loaf);
    sleepPose(P, w.sleep);
    locomotion(P);
    airPose(P);
    actions(P);
    // head look, ears twitch, the tail tip flicks
    const awake = 1 - w.sleep;
    P.r(B.head, st.look.pitch * awake, st.look.yaw * awake, 0);
    P.r(B.front, 0, st.look.yaw * 0.15 * awake, 0);
    const ear = st.ear;
    P.r(st.earSide > 0 ? B.earL : B.earR, -0.35 * ear, 0.25 * ear * st.earSide, 0);
    P.r(B.tail4, 0.35 * st.flick * awake * (1 - st.runK), 0, 0);
  }

  function post() {
    const a = st.act;
    const eyesShut = st.w.sleep > 0.5 || st.blinking > 0 || (a && a.name === 'yawn' && a.t > 0.3 && a.t < a.dur - 0.3) || (a && a.name === 'purr');
    R.show('eyes', !eyesShut);
    R.show('mouth', !!(a && ((a.name === 'yawn' && a.t > 0.35 && a.t < a.dur - 0.35) || (a.name === 'meow' && a.t > 0.1 && a.t < 0.5))));
    buildPose();
    R.apply(pose);
    snapToPixels(rig, mover.pos, snapped);
    R.group.position.copy(snapped);
    R.group.rotation.y = mover.facing;
    R.group.updateMatrixWorld(true);
  }

  return {
    kind: 'cat',
    rig: R,
    mover,
    actor,
    state: st,
    play,
    jump,
    update,
    post,
    setPosture(p, instant = false) {
      setPosture(p);
      if (instant) for (const k of Object.keys(st.w)) st.w[k] = k === p ? 1 : 0;
      st.idleT = p === 'sleep' ? 200 : p === 'loaf' ? 40 : p === 'sit' ? 2 : 0;
    },
    headPos(out = new THREE.Vector3()) {
      return R.pointOn(B.head, 0, 0.27, 0.2, out).applyMatrix4(R.group.matrixWorld);
    },
  };
}
