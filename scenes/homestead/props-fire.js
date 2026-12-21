import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { Particles } from '../../engine/particles.js';
import { Rng, smoothstep } from '../../engine/noise.js';
import { lin, proto, placeProto } from './props-mat.js';
import { groundFor } from '../../engine/ground.js';
import { addLog } from './props-yard.js';
import { A, at, box, boxC, cyl, cone, blob, rock, vary, pole, lathe, stump, lanternTop, lanternHook, lanternHead } from './props-shapes.js';

// The fire pit (stone ring, charred teepee of logs, log seats) with a real fire from early evening
// to dawn: flame and ember particles, a flickering warm light, glowing coals and a 'fire' sound zone.
// By day the ashes smoulder with a thin wisp of smoke. Rain damps the fire.
// Also: all lanterns (instanced posts and heads, one night light each, hanging ones sway a little).

const TAU = Math.PI * 2;

export function buildFirePit(ctx, M, R) {
  const { scene, world, engine, layout: L, env } = ctx;
  const { x: fx, z: fz } = L.SITES.firepit;
  const fy = L.height(fx, fz);
  const rng = new Rng(23);
  const b = R.get('farm');

  // ---- ring, ash, charred logs, coals --------------------------------------------------------------
  const ringR = 0.62;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + rng.float(-0.06, 0.06);
    const r = rng.float(0.15, 0.2) * (i % 2 ? 0.9 : 1.05);
    b.add(rock(r, 300 + i, 0.62), M.ringStone, at(fx + Math.cos(a) * ringR, fy + r * 0.12, fz + Math.sin(a) * ringR, a + rng.float(0, 1)));
  }
  b.add(cyl(0.5, 0.52, 0.05, 12), M.ash, at(fx, fy - 0.03, fz));
  for (let i = 0; i < 9; i++) {
    const a = rng.float(0, TAU), r = rng.float(0.1, 0.42);
    b.add(box(0.07, 0.035, 0.05), M.char, at(fx + Math.cos(a) * r, fy + 0.01, fz + Math.sin(a) * r, rng.float(0, 3)));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    const rr = i % 2 ? 0.38 : 0.33;
    const foot = [fx + Math.cos(a) * rr, fy + 0.01, fz + Math.sin(a) * rr];
    const top = [fx + Math.cos(a + 0.5) * 0.07, fy + 0.34 + (i % 3) * 0.03, fz + Math.sin(a + 0.5) * 0.07];
    b.add(pole(foot, top, 0.048, 6), M.char);
  }
  // coals glow with the fire (their own material, driven below)
  const coals = b;
  for (let i = 0; i < 9; i++) {
    const a = rng.float(0, TAU), r = rng.float(0.0, 0.24);
    coals.add(blob(rng.float(0.045, 0.07), { detail: 0, seed: 310 + i }), M.ember, at(fx + Math.cos(a) * r, fy + 0.02, fz + Math.sin(a) * r, 0, [1, 0.6, 1]));
  }

  // ---- seats: three logs and a stump ---------------------------------------------------------------
  const seats = [
    { dx: 0.1, dz: -1.75, ry: 0.08, len: 1.3, r: 0.19 },
    { dx: -1.78, dz: 0.05, ry: Math.PI / 2 + 0.1, len: 1.2, r: 0.18 },
    { dx: 1.5, dz: 1.0, ry: -0.95, len: 1.15, r: 0.18 },
  ];
  const seatAnchors = [];
  {
    for (const s of seats) {
      const x = fx + s.dx, z = fz + s.dz;
      const y = L.height(x, z) + s.r * 0.82;
      addLog(b, M, at(x, y, z, s.ry, 1, 0, Math.PI / 2), s.r, s.len, rng.float(-0.06, 0.06), 8);
      const c = Math.cos(s.ry), sn = Math.sin(s.ry);
      world.addCollider({ x, z, hw: s.len / 2, hd: s.r + 0.05, ry: -s.ry });
      // two places to sit on each log, facing the fire
      for (const o of [-0.3, 0.3]) {
        const sx = x + c * o, sz = z - sn * o;
        seatAnchors.push({ x: sx, y: y + s.r * 0.95, z: sz, face: Math.atan2(fx - sx, fz - sz) });
      }
      // a sawn branch stub on top of each log
      b.add(cyl(0.035, 0.045, 0.08, 5), M.bark, at(x + c * 0.4, y + s.r * 0.85, z - sn * 0.4, 0, 1, 0.3, 0));
    }
    const sx = fx - 1.15, sz = fz + 1.3;
    stump(b, M, at(sx, L.height(sx, sz) - 0.03, sz, 1.1), 0.22, 0.4);
    world.addCollider({ x: sx, z: sz, r: 0.26 });
    seatAnchors.push({ x: sx, y: L.height(sx, sz) + 0.38, z: sz, face: Math.atan2(fx - sx, fz - sz) });
  }
  // a kettle warming on a flat stone at the ring's edge, and spare logs by the west seat
  {
    const kx = fx + 0.86, kz = fz - 0.28, ky = L.height(kx, kz);
    b.add(rock(0.16, 340, 0.4), M.stone, at(kx, ky, kz));
    const K = at(kx, ky + 0.06, kz, 0.6);
    b.add(lathe([[0.0, 0], [0.09, 0], [0.11, 0.05], [0.1, 0.11], [0.06, 0.15], [0.03, 0.16], [0.0, 0.16]], 9), M.metal, K);
    b.add(pole([0.08, 0.06, 0], [0.17, 0.14, 0], 0.016, 4), M.metal, K);
    b.add(new THREE.TorusGeometry(0.075, 0.012, 3, 8, Math.PI), M.metal, A(K, 0, 0.15, 0, Math.PI / 2));
    for (let i = 0; i < 3; i++) b.add(vary(boxC(0.42, 0.1, 0.12), rng.float(-0.08, 0.05)), M.endGrain, at(fx - 1.75 + i * 0.04, L.height(fx - 1.75, fz + 0.75) + 0.05 + i * 0.1, fz + 0.75 - (i % 2) * 0.13, Math.PI / 2 + i * 0.15));
  }
  world.addCollider({ x: fx, z: fz, r: ringR + 0.15 });
  {
    const pools = groundFor(ctx);
    for (const s0 of seats) pools.add({ x: fx + s0.dx, z: fz + s0.dz, rx: s0.len / 2 + 0.1, rz: s0.r + 0.12, ry: s0.ry, box: true, lean: 0.12, strength: 0.75 });
  }

  // ---- the fire ---------------------------------------------------------------------------------------
  const flames = new Particles({ capacity: 520, lit: 0, name: 'props:fire:flames' });
  const smoke = new Particles({ capacity: 160, lit: 1, name: 'props:fire:smoke' });
  scene.add(flames.points, smoke.points);
  const light = engine.addLight({ pos: [fx, fy + 0.6, fz], radius: 7.5, color: '#ff9a4c', intensity: 0, flicker: 0.3, night: false });
  const zone = world.addZone({ kind: 'fire', pos: new THREE.Vector3(fx, fy + 0.3, fz), r: 7, gain: 0 });
  const C = {
    core: lin('#fff2b0'), yellow: lin('#ffc64e'), orange: lin('#f7862c'), deep: lin('#d6501c'), red: lin('#8c2a14'),
    spark: lin('#ffd27a'), spark2: lin('#ff8a34'), smoke0: lin('#6e6862'), smoke1: lin('#a29c95'), wisp0: lin('#a39d95'), wisp1: lin('#cdc7be'),
  };
  const emberMat = M.ember;
  let strength = -1;
  let lastHour = null;
  let manual = null; // { on, until } when someone lit or put out the fire by hand
  let acc = { f: 0, e: 0, s: 0 };
  const targetAt = (e) => {
    const h = e.hour;
    let k = h >= 12 ? smoothstep(17.2, 18.2, h) : 1 - smoothstep(4.9, 5.9, h);
    if (manual && e.time < manual.until) k = manual.on ? 1 : 0;
    else manual = null;
    const w = e.weights;
    k *= 1 - 0.55 * (w.rain || 0) - 0.7 * (w.storm || 0) - 0.15 * (w.snow || 0);
    return Math.max(0, k);
  };
  const pxSize = (m) => Math.max(1, Math.round(m * U.uPPU.value));
  const emitFlame = () => {
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.15 * (0.6 + 0.4 * strength);
    flames.emit({
      x: fx + Math.cos(a) * r, y: fy + 0.06 + Math.random() * 0.05, z: fz + Math.sin(a) * r,
      vx: (Math.random() - 0.5) * 0.12, vy: 0.55 + Math.random() * 0.55 * strength, vz: (Math.random() - 0.5) * 0.12,
      life: 0.38 + Math.random() * 0.5 * (0.5 + strength), size: pxSize(0.085 + Math.random() * 0.07), color: C.core, glow: 2.2, gravity: -0.55, drag: 1.2,
      data: 0,
    });
  };
  const emitSpark = () => {
    flames.emit({
      x: fx + (Math.random() - 0.5) * 0.2, y: fy + 0.25, z: fz + (Math.random() - 0.5) * 0.2,
      vx: (Math.random() - 0.5) * 0.4, vy: 0.9 + Math.random() * 1.0, vz: (Math.random() - 0.5) * 0.4,
      life: 0.9 + Math.random() * 1.2, size: 1, color: C.spark, glow: 2.6, gravity: -0.15, drag: 0.7, data: 1,
    });
  };
  const emitSmoke = (thin) => {
    smoke.emit({
      x: fx + (Math.random() - 0.5) * (thin ? 0.12 : 0.2), y: fy + (thin ? 0.12 : 0.65), z: fz + (Math.random() - 0.5) * (thin ? 0.12 : 0.2),
      vx: 0, vy: thin ? 0.32 + Math.random() * 0.14 : 0.3 + Math.random() * 0.2, vz: 0,
      life: thin ? 3.4 + Math.random() * 1.4 : 2.4 + Math.random() * 1.6, size: pxSize(thin ? 0.07 + Math.random() * 0.03 : 0.1 + Math.random() * 0.06),
      color: thin ? C.wisp0 : C.smoke0, glow: 0, gravity: -0.03, drag: thin ? 0.12 : 0.25, data: thin ? 1 : 0,
    });
  };
  const flameStep = (p) => {
    const a = p.age / p.life;
    if (p.data === 1) {
      // sparks drift and wiggle, cooling from gold to orange
      p.vx += Math.sin(p.age * 7 + p.y * 3) * 0.02;
      if (a > 0.5) p.color(C.spark2);
      return;
    }
    // flames lean in towards the axis as they rise (a teardrop), colour cools with age
    p.vx += (fx - p.x) * 0.06;
    p.vz += (fz - p.z) * 0.06;
    p.color(a < 0.14 ? C.core : a < 0.38 ? C.yellow : a < 0.62 ? C.orange : a < 0.84 ? C.deep : C.red);
    p.glow = 2.4 - a * 1.6;
    if (a > 0.6 && p.size > 1) p.size = Math.max(1, p.size - 1);
  };
  const smokeStep = (p) => {
    const a = p.age / p.life;
    // drift with the wind, curling gently as it rises
    p.vx += env.wind.x * env.windStrength * 0.008 + Math.sin(p.age * 2.1 + p.y * 1.7) * 0.004;
    p.vz += env.wind.y * env.windStrength * 0.008 + Math.cos(p.age * 1.7 + p.y * 1.3) * 0.004;
    if (a > 0.4) p.color(p.data === 1 ? C.wisp1 : C.smoke1);
    if (a > 0.78 && p.size > 1) p.size = p.size - 1;
  };
  const simulate = (dt, e) => {
    const s = strength;
    acc.f += dt * 110 * s;
    acc.e += dt * 5 * s;
    const wet = (e.weights.rain || 0) + (e.weights.storm || 0);
    acc.s += dt * (s > 0.05 ? 4.5 * s + wet * 3 : wet > 0.5 ? 0 : 2.2);
    while (acc.f >= 1) { emitFlame(); acc.f -= 1; }
    while (acc.e >= 1) { emitSpark(); acc.e -= 1; }
    while (acc.s >= 1) { emitSmoke(s < 0.05); acc.s -= 1; }
    flames.update(dt, flameStep);
    smoke.update(dt, smokeStep);
  };

  const it = world.addInteractable({
    id: 'props.fire', pos: [fx, fy + 0.3, fz], r: ringR + 0.35, label: 'Light the fire', icon: 'hand',
    onInteract(actor, w) {
      const on = strength < 0.5;
      manual = { on, until: env.time + 300 };
      w.emit('props', { id: 'fire', lit: on, actor });
    },
  });

  return {
    position: { x: fx, y: fy, z: fz },
    interactable: it,
    seats: seatAnchors,
    light,
    zone,
    get strength() {
      return Math.max(0, strength);
    },
    update(dt, e) {
      const goal = targetAt(e);
      const dh = lastHour === null ? 0 : ((e.hour - lastHour + 36) % 24) - 12;
      const jump = lastHour === null || Math.abs(dh) > 0.25;
      lastHour = e.hour;
      if (strength < 0 || jump) {
        // time jumped (or first frame): settle the fire straight away and let it fill in
        strength = goal;
        flames.clear();
        smoke.clear();
        for (let i = 0; i < 45; i++) simulate(1 / 30, e);
      } else {
        strength += (goal - strength) * (1 - Math.exp(-dt / 2.5));
        simulate(dt, e);
      }
      it.label = strength < 0.5 ? 'Light the fire' : 'Put out the fire';
      light.intensity = 1.55 * strength;
      light.on = strength > 0.02;
      zone.gain = 0.9 * strength;
      const k = strength * (0.85 + 0.15 * Math.sin(e.time * 9.3) * Math.sin(e.time * 5.1 + 1));
      emberMat.uniforms.uEmissiveDay.value = 0.04 + 1.1 * k;
    },
  };
}

// ---- lanterns ---------------------------------------------------------------------------------------------

/**
 * list: [{ kind: 'top' | 'hook', x, z, y?, ry, collide?, light? }]. Round B: 1.5 m posts with a 0.35 m head (1.9 m
 * for the hook kind), and bright, tight lamp pools: the light sits at the glass with a short radius and a strong
 * intensity, so the lawn under it steps up in banded lime-yellow rings to the brightest warm spot of the night
 * (core about lum 0.6) instead of a wide dim smudge. light: { radius, intensity } overrides one (the dock's is small,
 * so its pool on the pond stays small). Every post stands in a small ground pool.
 */
export function buildLanterns(ctx, M, R, list) {
  const { scene, world, engine, layout: L } = ctx;
  const HOOK_H = 1.9, TOP_H = 1.5, HEAD = 1.6;
  // boost: the light's linear colour is scaled past 1 (the engine takes it as given), so the warm tint on the
  // lawn under the lamp lands on lime-yellow at about lum 0.65 like the reference's pools, not a dim olive.
  // Round C: radius 3.6 -> 2.9 with more intensity, so the pool is about a quarter smaller and the core as bright.
  // Round E: radius 3.7 with intensity 5.8 (was 11), so the pool spreads like the reference's broad lime field: a
  // solid pale core to about 1 m (the old one, clamped), then wide, evenly spaced rings out to about 2.6 m instead of
  // three thin ones at 1-1.9 m. The engine stretches ground pools along the view's depth (uLampStretch), so the field
  // reads round on screen.
  // snowI / snowR: how much of the intensity and radius go on full snow (round E: the wide field shrinks back to round
  // D's snow pool, about 1 m with a 0.4-0.5 centre, instead of a big pale disc; round C's 0.6 / 0.12 stay for the dock)
  const LAMP = { radius: 3.7, color: '#ffd98a', intensity: 5.8, flicker: 0.06, boost: 1.38, snowI: 0.2, snowR: 0.36 };
  // on snow the same light reads as a big pale disc: the boost and intensity ease off as snow covers the ground
  const lamps = [];
  const addLamp = (pos, lo) => {
    const l = engine.addLight({ pos, radius: lo.radius, color: lo.color, intensity: lo.intensity, flicker: lo.flicker });
    const base = l.color.slice();
    l.color = l.color.map((c) => c * (lo.boost ?? 1));
    lamps.push({ l, base, boost: lo.boost ?? 1, I: lo.intensity, R: lo.radius, sI: lo.snowI ?? 0.6, sR: lo.snowR ?? 0.12 });
    return l;
  };
  let lastSnow = -1;
  const easeSnow = (snow) => {
    if (Math.abs(snow - lastSnow) < 0.01) return;
    lastSnow = snow;
    for (const m of lamps) {
      const b = 1 + (m.boost - 1) * (1 - snow);
      m.l.intensity = m.I * (1 - m.sI * snow);
      m.l.radius = m.R * (1 - m.sR * snow);
      for (let j = 0; j < 3; j++) m.l.color[j] = m.base[j] * b;
    }
  };
  const headP = proto((b) => lanternHead(b, M, null));
  const DROP = 0.53 * HEAD + 0.03; // hook to the head's base
  const pools = groundFor(ctx);
  const heads = [];
  const lights = [];
  for (const l of list) {
    const y = l.y ?? L.height(l.x, l.z);
    const c = Math.cos(l.ry || 0), s = Math.sin(l.ry || 0);
    const rb = R.get(R.at(l.x, l.z));
    const lo = { ...LAMP, ...(l.light || {}) };
    if (l.kind === 'top') {
      const lp = lanternTop(rb, M, at(l.x, y, l.z, l.ry || 0), TOP_H);
      lights.push(addLamp([l.x, y + lp[1], l.z], lo));
    } else {
      lanternHook(rb, M, at(l.x, y, l.z, l.ry || 0), HOOK_H);
      // the arm points along the lantern's local +x; the head hangs from the hook
      const hx = l.x + 0.5 * c, hz = l.z - 0.5 * s, hy = y + HOOK_H - 0.32;
      heads.push({ x: hx, y: hy, z: hz, ry: l.ry || 0, phase: Math.random() * TAU, ax: c, az: -s });
      lights.push(addLamp([hx, hy - DROP + 0.14 * HEAD, hz], lo));
    }
    if (l.collide !== false) {
      world.addCollider({ x: l.x, z: l.z, r: 0.16 });
      if (l.y === undefined) pools.add({ x: l.x, z: l.z, rx: 0.22, rz: 0.2, lean: 0.12, strength: 0.6 });
    }
  }
  const headMeshes = placeProto(scene, headP, heads.map((h) => ({ x: h.x, y: h.y - DROP, z: h.z, ry: h.ry, s: HEAD })), { name: 'props:lantern:head' });

  // hanging heads sway gently about their hook
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), axis = new THREE.Vector3(), off = new THREE.Vector3(), p = new THREE.Vector3();
  const sc = new THREE.Vector3(HEAD, HEAD, HEAD), up = new THREE.Vector3(0, 1, 0);
  return {
    lights,
    positions: list.map((l, i) => ({ kind: l.kind, x: l.x, z: l.z, light: lights[i].pos })),
    update(dt, e) {
      easeSnow(Math.min(1, e.snowCover || 0));
      if (!heads.length) return;
      const str = e.windStrength;
      heads.forEach((h, i) => {
        const ang = Math.sin(e.time * 1.4 + h.phase) * (0.04 + 0.1 * str) + Math.sin(e.time * 2.3 + h.phase * 2) * 0.02 * str;
        axis.set(h.ax, 0, h.az);
        q.setFromAxisAngle(axis, ang);
        qy.setFromAxisAngle(up, h.ry);
        off.set(0, -DROP, 0).applyQuaternion(q);
        p.set(h.x + off.x, h.y + off.y, h.z + off.z);
        m4.compose(p, q.multiply(qy), sc);
        for (const m of headMeshes) m.setMatrixAt(i, m4);
      });
      for (const m of headMeshes) m.instanceMatrix.needsUpdate = true;
    },
  };
}
