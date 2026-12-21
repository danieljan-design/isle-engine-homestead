import * as THREE from 'three';
import { at, boxC, rock, blob, tube } from '../../engine/geo.js';
import { EBuilder, Glows, lin, ease, easeOut, clamp, TAU, setShadow } from './eggs-kit.js';
import { eggGeo } from './eggs-farm.js';

// Easter eggs out on the island: the fairy ring, the crystal in the cat-sized cave by the spring, the
// garden gnome who stands somewhere new each day, and the robin's nest in the roots under an islet.

const V3 = THREE.Vector3;
const ell = (rx, ry, rz, seg = 10) => new THREE.SphereGeometry(1, seg, Math.max(5, seg - 3)).scale(rx, ry, rz);

/** per-vertex tone + moss on the upward faces of a (flat) rock geometry */
function mossy(g, seed, up = 0.55, light = 0) {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  const p = n.attributes.position, nr = n.attributes.normal;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(p.getX(i) * 7.1 + seed) * Math.sin(p.getZ(i) * 6.3 - seed) * 0.5 + 0.5;
    c[i * 3] = 0.5 + light + (h - 0.5) * 0.12;
    c[i * 3 + 1] = nr.getY(i) > up && h > 0.3 ? 1 : 0;
  }
  n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return n;
}

// ======================================================================================================
// 6. the fairy ring: stand inside the ring of mushrooms at night and it wakes up

export function fairyRing(K) {
  const { scene, world, fx, L } = K;
  const S = L.SITES.fairyRing;
  const fr = K.modules.flora?.fairyRing || { x: S.x, y: L.height(S.x, S.z), z: S.z, r: 1.7 };
  const c = new V3(fr.x, fr.y, fr.z);
  // the ring's mushroom clusters (flora's instanced mushrooms in the ring's band)
  const spots = [];
  const m4 = new THREE.Matrix4(), p = new V3(), sc = new V3(), q = new THREE.Quaternion();
  scene.traverse((o) => {
    if (!o.isInstancedMesh || !/^flora:.*mush/.test(o.name || '')) return;
    o.updateMatrixWorld(true);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      m4.decompose(p, q, sc);
      p.applyMatrix4(o.matrixWorld);
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d > fr.r * 0.72 && d < fr.r * 1.28) spots.push({ x: p.x, y: p.y, z: p.z, s: sc.x });
    }
  });
  if (spots.length < 6) {
    spots.length = 0;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      const x = c.x + Math.cos(a) * fr.r, z = c.z + Math.sin(a) * fr.r;
      spots.push({ x, y: L.height(x, z), z, s: 1 });
    }
  }
  // two or three glowing caps per cluster
  const caps = [];
  spots.forEach((s, i) => {
    const n = 2 + (i % 2);
    for (let k = 0; k < n; k++) {
      const a = i * 2.3 + k * 2.1;
      caps.push({ x: s.x + Math.cos(a) * 0.09 * s.s, y: s.y + (0.13 + 0.05 * ((i + k) % 3)) * s.s, z: s.z + Math.sin(a) * 0.09 * s.s, ph: i * 1.7 + k });
    }
  });
  const glows = new Glows(scene, caps.length + 40, 'eggs:fairy');
  const cCap = lin('#a6ffd8'), cCapHi = lin('#e8fff4'), cFly = lin('#e8ffa8'), cFly2 = lin('#c8ff80');
  const flies = Array.from({ length: 24 }, (_, i) => ({ ang: (i / 24) * TAU * 3.1, r0: 4 + (i % 5) * 0.8, r1: 0.7 + (i % 6) * 0.26, h: 0.35 + (i % 7) * 0.28, sp: (0.35 + (i % 4) * 0.12) * (i % 2 ? 1 : -1), ph: i * 1.31, lift: (i % 3) * 1.6 }));
  const light = K.light({ pos: new V3(c.x, c.y + 0.7, c.z), radius: 4.6, color: '#86ffcf', intensity: 0 });
  const st = { level: 0, inT: 0, wake: 0, found: false, hint: 0 };

  return {
    id: 'fairy-ring',
    name: 'the fairy ring',
    hint: 'A ring of mushrooms in the south-west woods keeps a secret for the night.',
    where: 'the ring of mushrooms in the south-west woods, near the island edge',
    how: 'At night (20:00 to 04:54) stand inside the ring as the farmer or the cat. The caps light up and fireflies gather round you.',
    anchor: c,
    update(dt, t) {
      const night = K.isNight();
      const a = K.actor;
      const inside = !!a && Math.hypot(a.pos.x - c.x, a.pos.z - c.z) < fr.r * 0.86;
      st.inT = inside ? st.inT + dt : 0;
      const awake = night && st.inT > 0.6;
      const goal = night ? (awake ? 1 : 0.16) : 0;
      st.level += (goal - st.level) * (1 - Math.exp(-dt * (goal > st.level ? 0.9 : 0.35)));
      st.wake = awake ? st.wake + dt : Math.max(0, st.wake - dt * 0.5);
      if (awake && st.wake > 2.6 && !st.found) {
        st.found = true;
        K.found('fairy-ring');
        K.emit('fairy-ring', 'chime', c);
        fx.burst(c.x, c.y + 0.4, c.z, 16, { speed: 1.4, up: 0.9, life: 1.2, size: 1, glow: 1.3, colors: ['#a6ffd8', '#e8fff4', '#e8ffa8'], flat: true });
      }
      // by day: a few faint green twinkles when someone steps inside (come back at night)
      if (!night && inside && (st.hint -= dt) <= 0) {
        st.hint = 0.6 + Math.random() * 0.9;
        const s = spots[Math.floor(Math.random() * spots.length)];
        fx.spark(s.x, s.y + 0.18, s.z, { size: 1, glow: 0.7, life: 0.6, vy: 0.25, color: '#b8ffd8' });
      }
      light.on = st.level > 0.03;
      light.intensity = 1.25 * Math.max(0, st.level - 0.12) * (0.92 + 0.08 * Math.sin(t * 2.3));
      glows.begin();
      if (st.level > 0.01) {
        const L1 = st.level;
        for (const cp of caps) {
          const tw = 0.6 + 0.4 * Math.sin(t * 1.7 + cp.ph);
          const g = L1 * tw;
          if (g < 0.05) continue;
          glows.add(cp.x, cp.y, cp.z, g > 0.55 ? 2 : 1, 1.5 * g, g > 0.7 ? cCapHi : cCap, 0);
        }
        // fireflies: a few drift nearby at night; awake, they gather round the ring, then spiral up in a
        // narrowing column that climbs out over the treetops (so it shows from afar), and drift back down
        const k = clamp(st.wake / 3);
        const up = ease(clamp((st.wake - 3.2) / 3.5)) * (1 - ease(clamp((st.wake - 9) / 4)));
        const n = awake || st.wake > 0 ? flies.length : 5;
        for (let i = 0; i < n; i++) {
          const f = flies[i];
          f.ang += dt * f.sp * (1 + 1.6 * up);
          const r = (f.r0 + (f.r1 - f.r0) * ease(k)) * (1 - 0.5 * up);
          const x = c.x + Math.cos(f.ang) * r, z = c.z + Math.sin(f.ang) * r;
          const y = L.height(x, z) + f.h + Math.sin(t * 1.1 + f.ph) * 0.15 + up * (4 + f.lift * 1.6 + i * 0.3);
          const b = clamp(0.35 + 0.65 * Math.sin(t * 2.6 + f.ph)) * Math.min(1, L1 * 1.5);
          if (b < 0.06) continue;
          glows.add(x, y, z, b > 0.6 ? 2 : 1, 1.6 * b, i % 3 ? cFly : cFly2, 0);
        }
      }
      glows.end();
    },
  };
}

// ======================================================================================================
// 7. the cave crystal: a crevice by the mountain spring, too narrow for the farmer, just right for the cat

export function caveCrystal(K) {
  const { scene, world, M, fx, L } = K;
  const mx = -15.25, mz = -41.9;
  const ox = 0.3, oz = 0.954; // the mouth faces south-south-east, to the trail and the camera
  const yaw = Math.atan2(ox, oz);
  const y0 = L.height(mx, mz);
  const root = new THREE.Group();
  root.name = 'eggs:cave';
  root.position.set(mx, y0, mz);
  root.rotation.y = yaw;
  scene.add(root);
  root.updateMatrixWorld(true);
  const toW = (lx, lz) => {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    return [mx + lx * cs + lz * sn, mz - lx * sn + lz * cs];
  };
  const gy = (lx, lz) => {
    const [x, z] = toW(lx, lz);
    return L.height(x, z) - y0;
  };

  // ---- the outcrop: a big boulder with a low stone arch at its foot (jambs and a lintel) ----
  const R = (b, r, seed, sq, lx, ly, lz, sx, sy, sz, ry = 0, light = 0) => {
    const g = mossy(rock(r, seed, sq), seed, 0.5, light);
    g.scale(sx, sy, sz);
    b.add(g, M.rock, at(lx, gy(lx, lz) + ly, lz, ry));
  };
  {
    const b = new EBuilder();
    R(b, 1.0, 21, 0.72, 0.0, 0.2, -1.32, 1.5, 1.45, 1.15, 0.15, -0.02);
    R(b, 0.62, 22, 0.75, -0.98, 0.08, -0.52, 1.15, 1.25, 1.05, 0.5, -0.04);
    R(b, 0.64, 23, 0.75, 1.0, 0.08, -0.58, 1.15, 1.2, 1.05, -0.4, -0.06);
    // the arch: two jambs and a lintel framing a dark opening a cat could walk into
    R(b, 0.26, 24, 0.9, -0.52, 0.12, 0.0, 0.9, 1.7, 0.95, 0.25, 0.02);
    R(b, 0.27, 25, 0.9, 0.53, 0.12, -0.02, 0.9, 1.65, 0.95, -0.3, 0.0);
    R(b, 0.34, 26, 0.68, 0.0, 0.68, -0.02, 1.95, 0.8, 1.0, 0.05, 0.04);
    // rubble and pebbles at the foot
    R(b, 0.14, 27, 0.7, -0.78, 0.02, 0.3, 1, 1, 1, 0.5, 0.06);
    R(b, 0.11, 28, 0.7, 0.72, 0.02, 0.28, 1, 1, 1, 1.1, 0.04);
    R(b, 0.09, 29, 0.7, 0.28, 0.01, 0.42, 1, 1, 1, 2.0, 0.08);
    R(b, 0.2, 30, 0.7, -1.45, 0.04, -0.05, 1, 1, 1, 0.3, 0.0);
    R(b, 0.16, 31, 0.7, 1.5, 0.03, -0.12, 1, 1, 1, 0.9, -0.02);
    const g = b.make('eggs:cave:rocks');
    root.add(g);
  }
  // ---- the dark inside: back, sides, ceiling and a floor that follows the ground ----
  {
    const b = new EBuilder();
    const W = 0.3, D = 0.8, H = 0.6;
    b.add(boxC(0.05, H, D), M.cave, at(-W - 0.025, gy(-W, -0.4) + H / 2 - 0.05, -D / 2 + 0.05));
    b.add(boxC(0.05, H, D), M.cave, at(W + 0.025, gy(W, -0.4) + H / 2 - 0.05, -D / 2 + 0.05));
    b.add(boxC(W * 2 + 0.1, H, 0.05), M.cave, at(0, gy(0, -D) + H / 2 - 0.05, -D + 0.05));
    b.add(boxC(W * 2 + 0.1, 0.05, D), M.cave, at(0, gy(0, -0.4) + H - 0.02, -D / 2 + 0.05));
    const fl = new THREE.BufferGeometry();
    const pos = [];
    const N = 4;
    for (let i = 0; i < N; i++) {
      const z0 = 0.04 - (i / N) * D, z1 = 0.04 - ((i + 1) / N) * D;
      const q = [[-W, z0], [W, z0], [W, z1], [-W, z1]].map(([x, z]) => [x, gy(x, z) + 0.012, z]);
      pos.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]);
    }
    fl.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fl.computeVertexNormals();
    b.add(fl, M.cave);
    const g = b.make('eggs:cave:inside', { castShadow: false });
    root.add(g);
  }
  // ---- the crystal: a cluster of violet points just inside (to one side, where it shows under the lintel
  //      from outside and leaves the cat room), and two chips by the mouth ----
  const crystalAt = [0.15, gy(0.15, -0.26) + 0.0, -0.26];
  const cryst = new THREE.Group();
  {
    const b = new EBuilder();
    const point = (r, h, x, y, z, rx, rz, light) => {
      const g = new THREE.CylinderGeometry(r * 0.92, r, h * 0.72, 6).translate(0, h * 0.36, 0);
      const tip = new THREE.ConeGeometry(r * 0.92, h * 0.3, 6).translate(0, h * 0.72 + h * 0.15, 0);
      for (const q of [g, tip]) b.add(q, M.crystal, at(x, y, z, 0.3, 1, rx, rz), light, 0);
    };
    point(0.062, 0.36, 0, 0, 0, -0.1, 0.05, 0.08);
    point(0.045, 0.26, 0.085, 0, 0.02, -0.05, -0.45, 0.0);
    point(0.042, 0.22, -0.08, 0, 0.03, 0.05, 0.5, -0.04);
    point(0.032, 0.16, 0.02, 0, 0.09, 0.5, -0.1, 0.06);
    point(0.03, 0.14, -0.035, 0, -0.08, -0.55, 0.2, -0.06);
    const g = b.make('eggs:cave:crystal', { castShadow: false });
    cryst.add(g);
    cryst.position.set(...crystalAt);
    root.add(cryst);
    const b2 = new EBuilder();
    for (const [x, z, h, rz] of [[0.2, 0.16, 0.12, -0.5], [-0.25, 0.2, 0.1, 0.6]]) {
      const g2 = new THREE.CylinderGeometry(0.022, 0.028, h * 0.7, 6).translate(0, h * 0.35, 0);
      const tip = new THREE.ConeGeometry(0.022, h * 0.3, 6).translate(0, h * 0.85, 0);
      for (const q of [g2, tip]) b2.add(q, M.crystal, at(x, gy(x, z) - 0.01, z, 0.4, 1, 0.2, rz), -0.04);
    }
    root.add(b2.make('eggs:cave:chips', { castShadow: false }));
  }
  root.updateMatrixWorld(true);
  const cw = new V3(...crystalAt).applyMatrix4(root.matrixWorld);
  const mouthW = new V3(0, 0.25, 0.25).applyMatrix4(root.matrixWorld);
  const light = K.light({ pos: new V3(0.08, crystalAt[1] + 0.26, -0.06).applyMatrix4(root.matrixWorld), radius: 2.2, color: '#9c8cff', intensity: 0.4, on: true });

  // ---- colliders: the walls leave a 0.56 m way in, roomy for the cat (0.28 m); a gate across the mouth
  //      keeps everyone else out (it is switched off only while the cat is the one being played) ----
  const box = (lx, lz, hw, hd) => {
    const [x, z] = toW(lx, lz);
    return world.addCollider({ x, z, hw, hd, ry: -yaw });
  };
  box(-0.88, -0.3, 0.6, 0.5);
  box(0.89, -0.32, 0.61, 0.5);
  box(0, -1.25, 1.6, 0.45);
  box(-1.45, -0.05, 0.22, 0.22);
  box(1.5, -0.12, 0.2, 0.2);
  const gate = box(0, 0.02, 0.3, 0.16);
  const st = { inT: 0, found: false, flare: 0, shimmer: 0 };

  // the farmer can only peek in
  K.interact({
    id: 'eggs.crevice', pos: [mouthW.x, y0, mouthW.z], r: 0.35, label: 'Peek into the crevice', who: ['farmer', 'camera'], promptH: 0.9, selfGesture: true,
    onUse(actor) {
      if (actor?.kind === 'farmer') actor.gesture?.('pet');
      st.flare = Math.max(st.flare, 0.6);
      fx.spark(cw.x, cw.y + 0.25, cw.z, { size: 3, glow: 1.4, life: 0.6, color: '#d8deff' });
      K.emit('cave-crystal', 'glint', cw);
    },
  });

  const shimmer = new Glows(scene, 6, 'eggs:crystal');
  const cS = lin('#dfe4ff'), cS2 = lin('#a9a4ff');
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const lp = new V3();

  return {
    id: 'cave-crystal',
    name: 'the cave crystal',
    hint: 'By the mountain spring, a crack in the rocks glitters. Too narrow for boots.',
    where: 'a rocky crevice just north of the trail beside the mountain spring pool',
    how: 'Play as the cat and walk into the crevice: the farmer does not fit through the gap. The crystal at the back lights up.',
    anchor: cw,
    update(dt, t) {
      const a = K.actor;
      gate.enabled = K.mode !== 'cat';
      let inside = false;
      if (a?.kind === 'cat') {
        lp.copy(a.pos).applyMatrix4(inv);
        inside = lp.z < -0.12 && lp.z > -0.9 && Math.abs(lp.x) < 0.3;
      }
      st.inT = inside ? st.inT + dt : 0;
      if (st.inT > 0.35) {
        st.flare = Math.max(st.flare, 1);
        if (!st.found) {
          st.found = true;
          K.found('cave-crystal');
          K.emit('cave-crystal', 'chime', cw);
          fx.burst(cw.x, cw.y + 0.2, cw.z, 14, { speed: 0.7, up: 0.35, life: 1.0, size: 1, glow: 1.4, colors: ['#dfe4ff', '#a9a4ff', '#ffffff'] });
        }
        if (Math.random() < dt * 6) {
          const [x, z] = [mouthW.x + (Math.random() - 0.5) * 0.3, mouthW.z + (Math.random() - 0.5) * 0.3];
          fx.spark(x, mouthW.y + Math.random() * 0.2, z, { size: 1, glow: 1.1, life: 1.2, vy: 0.25, vx: ox * 0.3, vz: oz * 0.3, color: Math.random() < 0.5 ? '#dfe4ff' : '#a9a4ff' });
        }
      }
      st.flare = Math.max(0, st.flare - dt * 0.35);
      const night = K.isNight() ? 1 : 0;
      light.intensity = 0.32 + 0.35 * night + 1.3 * st.flare * (0.85 + 0.15 * Math.sin(t * 7));
      cryst.scale.setScalar(1 + 0.06 * st.flare * Math.sin(t * 5));
      // slow twinkles on the facets
      shimmer.begin();
      const n = 2 + Math.round(st.flare * 4);
      for (let i = 0; i < n; i++) {
        const ph = t * (1.3 + i * 0.37) + i * 2.1;
        const b = Math.max(0, Math.sin(ph)) ** 6;
        if (b < 0.1) continue;
        shimmer.add(cw.x + Math.cos(i * 2.4) * 0.05, cw.y + 0.08 + ((i * 0.07) % 0.25), cw.z + Math.sin(i * 2.4) * 0.05, b > 0.6 ? 2 : 1, 1.6 * b, i % 2 ? cS2 : cS, 2);
      }
      shimmer.end();
    },
  };
}

// ======================================================================================================
// 8. the wandering gnome: a garden gnome who stands somewhere new each day

export function gnome(K) {
  const { scene, world, M, fx, L } = K;
  const root = new THREE.Group();
  root.name = 'eggs:gnome';
  const hop = new THREE.Group();
  root.add(hop);
  const hat = new THREE.Group();
  {
    const b = new EBuilder();
    for (const s of [-1, 1]) b.add(ell(0.046, 0.032, 0.07), M.gnomeC, at(s * 0.046, 0.03, 0.018, s * 0.1), 0.02, 0);
    b.add(new THREE.CylinderGeometry(0.078, 0.112, 0.21, 9).translate(0, 0.165, 0), M.gnomeA, null, 0.02, 0);
    b.add(new THREE.CylinderGeometry(0.104, 0.104, 0.036, 9).translate(0, 0.17, 0), M.gnomeC, null, -0.04, 0);
    b.add(boxC(0.05, 0.044, 0.02), M.gnomeC, at(0, 0.17, 0.103), 0.06, 1);
    for (const s of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.03, 0.034, 0.14, 6).translate(0, -0.07, 0), M.gnomeA, at(s * 0.088, 0.27, 0.01, 0, 1, -0.75, s * 0.25), -0.02, 0);
      b.add(ell(0.03, 0.028, 0.03), M.gnomeB, at(s * 0.045, 0.2, 0.1), 0.05, 1);
    }
    b.add(ell(0.072, 0.07, 0.07), M.gnomeB, at(0, 0.335, 0), 0.04, 1);
    b.add(new THREE.ConeGeometry(0.083, 0.17, 8).rotateX(Math.PI).translate(0, -0.085, 0), M.gnomeA, at(0, 0.32, 0.045, 0, 1, 0.22, 0), 0.08, 1);
    b.add(ell(0.072, 0.03, 0.06), M.gnomeA, at(0, 0.335, 0.03), 0.06, 1);
    b.add(ell(0.026, 0.024, 0.024), M.gnomeB, at(0, 0.335, 0.075), 0.12, 1);
    hop.add(b.make('eggs:gnome:body'));
    const h = new EBuilder();
    h.add(new THREE.ConeGeometry(0.088, 0.27, 9).translate(0, 0.135, 0), M.gnomeB, at(0, 0, 0, 0, 1, -0.18, 0), 0.02, 0);
    h.add(new THREE.TorusGeometry(0.078, 0.018, 4, 10).rotateX(Math.PI / 2), M.gnomeB, at(0, 0.01, 0), -0.08, 0);
    hat.add(h.make('eggs:gnome:hat'));
    hat.position.set(0, 0.385, -0.01);
    hop.add(hat);
  }
  scene.add(root);

  // places he likes: tucked away, but in plain sight from somewhere
  const cand = [
    { x: -22.6, z: -9.7, ry: Math.PI * 0.9, where: 'behind the cabin' },
    { x: -44.2, z: 5.6, ry: 0.6, where: 'in the orchard' },
    { x: 13.4, z: 13.6, ry: 0.4, where: 'on the pond shore by the reeds' },
    { x: 24.7, z: -14.6, ry: 0.9, where: 'at the edge of the lavender' },
    { x: 45.2, z: -6.4, ry: 0.5, where: 'among the birches' },
    { x: -8.0, z: 48.6, ry: 0.3, where: 'beside the south lookout bench' },
    { x: 33.4, z: -7.6, ry: 0.7, where: 'between the roots of the big oak' },
    { x: -11.4, z: 15.9, ry: 0.8, where: 'by the garden fence' },
    { x: 3.0, z: -17.0, ry: 0.2, where: 'by the mountain trail near the bees' },
    { x: 33.6, z: 38.6, ry: 0.9, where: 'by the sheep shelter' },
  ];
  const trees = (K.modules.flora?.trees || []).filter((t) => Number.isFinite(t.x));
  const blocked = (x, z) => {
    for (const c of world.colliders) {
      if (c.enabled === false) continue;
      if (c.r !== undefined) {
        if (Math.hypot(x - c.x, z - c.z) < c.r + 0.22) return true;
      } else {
        const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
        const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
        if (Math.abs(lx) < c.hw + 0.22 && Math.abs(lz) < c.hd + 0.22) return true;
      }
    }
    for (const t of trees) if (Math.hypot(t.x - x, t.z - z) < 0.55) return true;
    const p = L.pathAt(x, z);
    return p.d < p.w + 0.15 || L.waterDepthAt(x, z) > 0.01 || L.slopeAt(x, z) > 30 || L.edgeDist(x, z) < 2;
  };
  const spots = cand.filter((s) => !blocked(s.x, s.z));
  if (!spots.length) return null;
  const d0 = new Date();
  const doy = Math.floor((d0 - new Date(d0.getFullYear(), 0, 0)) / 86400000);
  const st = { idx: -1, want: 0, hop: -1, found: false, lastDay: K.day };
  const place = (i) => {
    st.idx = i;
    const s = spots[i];
    root.position.set(s.x, L.height(s.x, s.z) - 0.01, s.z);
    root.rotation.y = s.ry;
    it.pos.set(s.x, root.position.y, s.z);
  };
  const it = K.interact({
    id: 'eggs.gnome', pos: [0, 0, 0], r: 0.3, label: 'Say hello to the gnome', labels: { cat: 'Sniff the gnome' }, promptH: 0.85, selfGesture: true,
    onUse(actor) {
      if (actor?.kind === 'farmer') actor.gesture?.('wave');
      else if (actor?.kind === 'cat') actor.gesture?.('headbutt');
      st.hop = 0;
      const p = root.position;
      fx.burst(p.x, p.y + 0.62, p.z, 7, { speed: 0.5, up: 0.4, life: 0.6, size: 1, glow: 1.1, colors: ['#fff2b0', '#ffffff'] });
      K.emit('gnome', 'pop', p);
      if (!st.found) {
        st.found = true;
        K.found('gnome');
      }
    },
  });
  place((doy + 0) % spots.length);
  st.want = st.idx;

  return {
    id: 'gnome',
    name: 'the wandering gnome',
    hint: 'A little fellow in a red hat never stands in the same place two days running.',
    where: `a new spot each day, one of ${spots.length}: ${spots.map((s) => s.where).join(', ')}`,
    how: 'Find him and say hello (E as the farmer or the cat, or click him in the free camera). He moves on each in-game day (every time dawn breaks), and starts each real day somewhere new.',
    anchor: root.position,
    spots,
    /** test hook: put him at spot i */
    at(i) {
      place(((i % spots.length) + spots.length) % spots.length);
      st.want = st.idx;
      root.updateMatrixWorld(true);
      return spots[st.idx];
    },
    update(dt, t) {
      if (K.day !== st.lastDay) {
        st.want = (st.want + 3) % spots.length;
        st.lastDay = K.day;
      }
      // only move when nobody is looking
      if (st.want !== st.idx && !K.onScreen(root.position, 1.15, 1.2)) place(st.want);
      if (st.hop >= 0) {
        st.hop += dt;
        const u = clamp(st.hop / 0.5);
        hop.position.y = Math.sin(u * Math.PI) * 0.12;
        hat.rotation.x = Math.sin(clamp(st.hop / 0.9) * Math.PI) * 0.55;
        if (st.hop > 0.95) {
          st.hop = -1;
          hop.position.y = 0;
          hat.rotation.x = 0;
        }
      }
      void t;
    },
  };
}

/**
 * The nearest point where a ray from `from` along `dir` meets any mesh under root, whichever way the
 * triangles face (the Raycaster honours material sides, and the islet walls are not all wound outwards).
 */
function nearestHit(root, from, dir) {
  const ray = new THREE.Ray(from, dir);
  const a = new V3(), b = new V3(), c = new V3(), hit = new V3();
  let best = Infinity, out = null;
  root.updateMatrixWorld(true);
  root.traverse((m) => {
    if (!m.isMesh || m.isInstancedMesh || !m.geometry?.attributes?.position) return;
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
      const d = hit.distanceTo(from);
      if (d < best) {
        best = d;
        out = hit.clone();
      }
    }
  });
  return out;
}

// ======================================================================================================
// 9. the islet nest: a robin nests in the roots hanging under the little island south of the lookout

export function isletNest(K) {
  const { scene, world, M, fx } = K;
  const T = K.modules.terrain;
  const list = T?.islets || [];
  if (!list.length) return null;
  let islet = null, bd = Infinity;
  for (const i of list) {
    const d = Math.hypot(i.x + 24, i.z - 79);
    if (d < bd) {
      bd = d;
      islet = i;
    }
  }
  const g = islet?.group;
  if (!g) return null;
  g.updateMatrixWorld(true);
  // find the wall just under the soil band, on the east side (seen from the default and the north-east view)
  // The wall is jagged (every vertex sits in or out a little), so try a few spots round the east side and
  // keep the first where nothing of the islet stands between the nest and the default camera.
  const wallD = islet.r * 0.35 + 0.8;
  const yL = -(wallD + 0.3);
  const camDir = new V3(Math.sin(Math.PI / 4) * Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), Math.cos(Math.PI / 4) * Math.cos(Math.PI / 6));
  const outw = new V3();
  let hp = null;
  for (const ang of [0.28, 0.12, 0.44, 0.6, -0.04, 0.76, 0.92, -0.2]) {
    for (const dy of [0, 0.35, -0.3]) {
      const from = new V3(Math.cos(ang) * islet.r * 3, yL + dy, Math.sin(ang) * islet.r * 3).add(g.position);
      const h = nearestHit(g, from, new V3(-Math.cos(ang), 0, -Math.sin(ang)));
      if (!h) continue;
      const o = new V3(Math.cos(ang), 0, Math.sin(ang));
      const p = h.clone().addScaledVector(o, 0.17);
      // clear sight lines from the bowl's rim and from the robin's head
      if (nearestHit(g, p.clone().setY(p.y + 0.08), camDir) || nearestHit(g, p.clone().setY(p.y + 0.2), camDir)) continue;
      hp = p;
      outw.copy(o);
      break;
    }
    if (hp) break;
  }
  if (!hp) {
    outw.set(Math.cos(0.28), 0, Math.sin(0.28));
    hp = new V3(outw.x * islet.r, yL, outw.z * islet.r).add(g.position);
  }
  const off = hp.clone().sub(g.position);

  const nest = new THREE.Group();
  nest.name = 'eggs:nest';
  nest.rotation.y = Math.atan2(outw.x, outw.z);
  {
    const b = new EBuilder();
    // roots the nest hangs in (from the soil above)
    for (const [x, z, len, r] of [[-0.2, -0.16, 1.05, 0.03], [0.22, -0.12, 0.95, 0.028], [0.04, -0.2, 1.3, 0.024]]) {
      const pts = [0, 1, 2, 3, 4].map((k) => new V3(x + Math.sin(k * 1.3 + x * 9) * 0.05, 0.62 - (len * k) / 4, z + k * 0.03));
      b.add(tube(pts, r, 4), M.twig, null, -0.05, 0);
    }
    // the bowl: a ring of twigs on a woven bottom, straw tucked in
    b.add(new THREE.TorusGeometry(0.15, 0.06, 5, 12).rotateX(Math.PI / 2), M.twig, at(0, 0.1, 0), 0.0, 0.25);
    b.add(new THREE.CylinderGeometry(0.155, 0.09, 0.09, 10).translate(0, 0.05, 0), M.twig, null, -0.06, 0.1);
    for (let k = 0; k < 9; k++) {
      const a = k * 0.73;
      b.add(boxC(0.2, 0.022, 0.026), M.twig, at(Math.cos(a) * 0.16, 0.08 + (k % 3) * 0.03, Math.sin(a) * 0.16, a + 1.2, 1, 0, (k % 2 ? 0.4 : -0.3)), (k % 3) * 0.05, k % 4 === 0 ? 1 : 0);
    }
    nest.add(b.make('eggs:nest:bowl'));
  }
  const eggs = new THREE.Group();
  {
    const b = new EBuilder();
    for (const [x, z, ry] of [[-0.045, 0.02, 0.4], [0.04, 0.03, -0.3], [0.0, -0.05, 1.2]]) b.add(eggGeo(0.034, 1.25, 8), M.blueEgg, at(x, 0.12, z, ry, 1, 0.5, 0), 0.04, 0);
    eggs.add(b.make('eggs:nest:eggs', { castShadow: false }));
  }
  nest.add(eggs);
  const bird = new THREE.Group();
  {
    const b = new EBuilder();
    b.add(ell(0.058, 0.056, 0.08), M.bird, at(0, 0.06, 0), 0.02, 0);
    b.add(ell(0.048, 0.048, 0.04), M.bird, at(0, 0.055, 0.05), 0.04, 1);
    b.add(ell(0.042, 0.04, 0.042), M.bird, at(0, 0.112, 0.055), 0.04, 0);
    b.add(ell(0.032, 0.03, 0.02), M.bird, at(0, 0.098, 0.082), 0.06, 1);
    b.add(new THREE.ConeGeometry(0.012, 0.04, 4).rotateX(Math.PI / 2), M.gnomeC, at(0, 0.11, 0.105), -0.1, 0);
    b.add(boxC(0.055, 0.016, 0.09), M.bird, at(0, 0.09, -0.1, 0, 1, -0.6, 0), -0.06, 0);
    bird.add(b.make('eggs:nest:robin', { castShadow: false }));
  }
  bird.position.set(0.0, 0.1, -0.06);
  nest.add(bird);
  scene.add(nest);

  const st = { seen: 0, found: false, flap: 3 + Math.random() * 3, hopT: -1 };
  const wp = new V3();
  const it = K.interact({
    id: 'eggs.nest', pos: [0, 0, 0], r: 0.7, label: 'Look at the nest', who: ['camera'],
    onUse() {
      st.hopT = 0;
      find();
    },
  });
  const find = () => {
    if (st.found) return;
    st.found = true;
    K.found('islet-nest');
    K.emit('islet-nest', 'chirp', wp);
    st.hopT = 0;
  };

  return {
    id: 'islet-nest',
    name: 'the hidden nest',
    hint: 'A robin has found a home no farmer can climb to. Look under the little islands.',
    where: 'in the roots under the small tree islet floating south of the south lookout (east side)',
    how: 'Free camera: fly past the south lookout to the small tree islet, zoom in on its east side (the default view or the one from the north-east) and hold the nest in the middle of the screen for a moment, or click it.',
    anchor: wp,
    update(dt, t) {
      nest.position.copy(g.position).add(off);
      wp.copy(nest.position);
      wp.y += 0.1;
      it.pos.copy(wp);
      // spring and summer: eggs in the nest; the robin stays all year
      eggs.visible = K.env.seasonWeight(0) + K.env.seasonWeight(1) > 0.5;
      // she looks about, now and then hops up and settles again
      st.flap -= dt;
      if (st.flap <= 0 && st.hopT < 0) {
        st.hopT = 0;
        st.flap = 4 + Math.random() * 5;
      }
      bird.rotation.y = Math.sin(t * 0.7) * 0.5;
      if (st.hopT >= 0) {
        st.hopT += dt;
        const u = clamp(st.hopT / 0.6);
        bird.position.y = 0.1 + Math.sin(u * Math.PI) * 0.09;
        bird.rotation.z = Math.sin(st.hopT * 40) * 0.12 * (1 - u);
        if (u >= 1) {
          st.hopT = -1;
          bird.rotation.z = 0;
        }
      }
      // spotted: a close look in the middle of the screen, from the side the nest is on
      if (!st.found && K.rig.ppu >= 9) {
        const v = K.view();
        const facing = outw.x * v.off.x + outw.z * v.off.z > 0.08;
        if (facing && K.onScreen(wp, 0.42, 0.5)) st.seen += dt;
        else st.seen = Math.max(0, st.seen - dt * 0.5);
        if (st.seen > 1.0) find();
      }
      void fx;
      void world;
    },
  };
}
