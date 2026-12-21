import * as THREE from 'three';
import { flat } from '../../engine/geo.js';
import { Rng, smoothstep, lerp } from '../../engine/noise.js';
import { frame, PBuilder } from './props-mat.js';
import { A, at, box, boxC, cyl, cone, blob, rock, vary, tube, beam, pole, bucket } from './props-shapes.js';

// By the water: the dock on the pond (planks, posts, a ladder, a lantern, a bucket, a rope coil and a
// fishing rod) with the red canoe tied alongside, stepping stones across the stream (with a little foam),
// and the arched footbridge over the river. The dock, the stones and the bridge are walkable surfaces.

const TAU = Math.PI * 2;

// ---- dock and canoe -----------------------------------------------------------------------------------

export function buildDock(ctx, M, R, lanterns) {
  const { scene, world, layout: L } = ctx;
  const D = L.SITES.dock;
  const level = L.POND.level;
  const F = frame(D.x, D.z, D.ry); // local +z runs along the dock, local -x is the south (camera) side
  const g = F.group('props:dock');
  scene.add(g);
  const rng = new Rng(61);
  const b = R.framed('farm', F.matrix());
  const len = D.len, hw = 0.85;
  const ground = (lx, s) => {
    const [x, z] = F.w(lx, s);
    return L.height(x, z);
  };
  const flatY = level + 0.5;
  const startY = Math.max(flatY, ground(0, 0) + 0.05);
  const RAMP = 1.2;
  const deckY = (s) => (s < RAMP ? lerp(startY, flatY, smoothstep(0, RAMP, s)) : flatY);
  const slope = (s) => (deckY(s + 0.01) - deckY(s - 0.01)) / 0.02;

  // planks across the dock, each a slightly different tone, ragged ends
  const PW = 0.2;
  for (let s = 0.1; s < len; s += PW) {
    const w = hw * 2 + rng.float(-0.06, 0.08);
    const y = deckY(s);
    b.add(vary(boxC(w, 0.055, PW - 0.028), rng.float(-0.09, 0.07)), M.plank, at(rng.float(-0.03, 0.03), y - 0.0275, s, 0, 1, -Math.atan(slope(s)), 0));
  }
  // stringers
  for (const x of [-0.55, 0.55]) {
    b.add(beam([x, deckY(0) - 0.14, 0], [x, flatY - 0.14, RAMP], 0.1, 0.16), M.post);
    b.add(beam([x, flatY - 0.14, RAMP], [x, flatY - 0.14, len - 0.05], 0.1, 0.16), M.post);
  }
  // posts, braces
  const postS = [0.2, 2.25, 4.3, 6.35, len - 0.12];
  const postTops = [];
  for (const s of postS) {
    for (const x of [-hw + 0.02, hw - 0.02]) {
      const bed = ground(x, s) - 0.2;
      const end = s > len - 0.5;
      const top = deckY(s) + (end ? 0.62 : 0.03);
      b.add(new THREE.CylinderGeometry(0.085, 0.095, top - bed, 7).translate(0, (top - bed) / 2, 0), M.staves, at(x, bed, s, rng.float(0, 3)));
      if (end) {
        b.add(cyl(0.1, 0.1, 0.1, 7), M.rope, at(x, top - 0.28, s));
        b.add(cone(0.09, 0.07, 7), M.staves, at(x, top, s));
      }
      postTops.push([x, top, s]);
    }
    if (s > 1.5) b.add(boxC(hw * 2 - 0.1, 0.08, 0.06), M.post, at(0, deckY(s) - 0.3, s + 0.1));
  }
  // ladder at the far end, on the camera side
  {
    const lx = -hw - 0.06, s0 = len - 0.95, s1 = len - 0.52;
    for (const s of [s0, s1]) b.add(box(0.05, flatY + 0.42 - (level - 0.6), 0.05), M.handle, at(lx, level - 0.6, s));
    for (let y = level - 0.35; y < flatY - 0.05; y += 0.24) b.add(boxC(0.05, 0.04, s1 - s0), M.handle, at(lx, y, (s0 + s1) / 2));
    b.add(tube([new THREE.Vector3(lx, flatY + 0.42, s0), new THREE.Vector3(lx + 0.05, flatY + 0.55, (s0 + s1) / 2), new THREE.Vector3(lx, flatY + 0.42, s1)], 0.025, 4), M.handle);
  }
  // bucket, rope coil, fishing rod
  {
    const top = flatY + 0.0;
    bucket(b, M, at(0.42, top, len - 0.55, 0.4), 0.9);
    b.add(new THREE.TorusGeometry(0.13, 0.032, 4, 10).rotateX(Math.PI / 2), M.rope, at(-0.42, top + 0.03, len - 0.35));
    b.add(new THREE.TorusGeometry(0.08, 0.03, 4, 9).rotateX(Math.PI / 2), M.rope, at(-0.42, top + 0.075, len - 0.35));
    b.add(pole([0.55, top + 0.02, len - 1.6], [0.95, top + 1.55, len + 0.9], 0.022, 4), M.handle);
    b.add(cyl(0.04, 0.04, 0.06, 6).rotateX(Math.PI / 2), M.metal, at(0.6, top + 0.24, len - 1.38));
  }

  // the dock lantern: on the north end corner, the arm reaching out over the water (world east)
  {
    const [x, z] = F.w(hw - 0.05, len - 0.4);
    // a small, soft pool: the light over the pond stays a few rings, not a big pale disc on the water (round E: it keeps
    // round C's snow easing; the path lamps' wider field eases further on snow)
    lanterns.push({ kind: 'hook', x, z, y: flatY, ry: 0, collide: false, light: { radius: 2.4, intensity: 3.0, boost: 1.0, snowI: 0.6, snowR: 0.12 } });
    const [sx, sz] = F.w(-0.1, -0.6);
    lanterns.push({ kind: 'hook', x: sx - 0.1, z: sz + 1.35, ry: 0, collide: true });
  }

  // ---- canoe ------------------------------------------------------------------------------------------
  const canoe = new THREE.Group();
  canoe.name = 'props:canoe';
  const cs = 5.3, cx = -hw - 0.62;
  const cy = level - 0.11;
  canoe.position.set(cx, cy, cs);
  canoe.rotation.y = 0.04;
  g.add(canoe);
  const cb = new PBuilder();
  addCanoe(cb, M);
  canoe.add(cb.build({ name: 'props:canoe:hull' }));
  // painter rope from the bow to a dock post
  {
    const bow = new THREE.Vector3(cx + 0.02, cy + 0.42, cs + 1.72);
    const post = new THREE.Vector3(-hw + 0.02, flatY - 0.05, 6.35);
    const mid = bow.clone().lerp(post, 0.5);
    mid.y -= 0.16;
    const rb = new PBuilder();
    rb.add(tube([bow, mid, post], 0.02, 4), M.rope);
    g.add(rb.build({ name: 'props:canoe:rope' }));
  }

  // walkable deck
  world.addSurface((x, z) => {
    const [lx, s] = F.l(x, z);
    if (s < -0.05 || s > len + 0.05 || Math.abs(lx) > hw) return null;
    return deckY(Math.max(0, Math.min(len, s)));
  });

  const endW = F.w(0, len - 0.3);
  const canoeW = F.w(cx, cs);
  let t0 = 0;
  return {
    deckY: flatY,
    end: { x: endW[0], y: flatY, z: endW[1], dir: F.dir(0, 1) },
    start: (() => {
      const p = F.w(0, 0.3);
      return { x: p[0], y: deckY(0.3), z: p[1] };
    })(),
    canoe: { x: canoeW[0], y: level, z: canoeW[1], dir: F.dir(0, 1), group: canoe },
    update(dt, e) {
      t0 = e.time;
      canoe.position.y = cy + Math.sin(t0 * 1.1) * 0.012 + Math.sin(t0 * 0.43 + 1) * 0.008;
      canoe.rotation.z = Math.sin(t0 * 0.8 + 0.5) * 0.025 * (0.5 + e.windStrength);
      canoe.rotation.x = Math.sin(t0 * 0.6) * 0.008;
      canoe.rotation.y = 0.04 + Math.sin(t0 * 0.21) * 0.02;
    },
  };
}

/** a red canoe along local z (bow at +z), keel at y = 0 */
function addCanoe(b, M) {
  const Lh = 1.78, B = 0.38, D = 0.36;
  const N = 16, K = 8;
  const sec = (u, inner) => {
    const au = Math.abs(u);
    const w = B * Math.pow(Math.max(0, 1 - Math.pow(au, 2.3)), 0.62) * (inner ? 0.86 : 1);
    const keel = 0.2 * Math.pow(au, 4) + (inner ? 0.05 : 0);
    const sheer = D + 0.14 * Math.pow(au, 3);
    return { w, keel, sheer };
  };
  const surf = (inner) => {
    const pos = [];
    const P = (i, k) => {
      const u = (i / N) * 2 - 1;
      const { w, keel, sheer } = sec(u, inner);
      const ph = (k / K) * Math.PI - Math.PI / 2;
      const top = inner ? sheer - 0.005 : sheer;
      return [w * Math.sin(ph), keel + (top - keel) * (1 - Math.cos(ph)), u * Lh * (inner ? 0.97 : 1)];
    };
    for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
      const a = P(i, k), c = P(i + 1, k), d = P(i + 1, k + 1), e = P(i, k + 1);
      if (inner) pos.push(...a, ...c, ...d, ...a, ...d, ...e);
      else pos.push(...a, ...d, ...c, ...a, ...e, ...d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  b.add(surf(false), M.red);
  b.add(surf(true), M.crate);
  // rim: closes the gap between the outer skin and the inner lining along both gunwales
  {
    const pos = [];
    for (const kk of [0, 1]) {
      for (let i = 0; i < N; i++) {
        const pt = (ii, inner) => {
          const u = (ii / N) * 2 - 1;
          const { w, sheer } = sec(u, inner);
          const sx = kk ? 1 : -1;
          return [sx * w, inner ? sheer - 0.005 : sheer, u * Lh * (inner ? 0.97 : 1)];
        };
        const a = pt(i, false), c = pt(i + 1, false), d = pt(i + 1, true), e = pt(i, true);
        if (kk) pos.push(...a, ...d, ...c, ...a, ...e, ...d);
        else pos.push(...a, ...c, ...d, ...a, ...d, ...e);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.add(g, M.lightWood);
  }
  // gunwales: a light rim along both sides
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let i = 1; i < N; i++) {
      const u = (i / N) * 2 - 1;
      const { w, sheer } = sec(u, false);
      pts.push(new THREE.Vector3(sx * w * 0.94, sheer + 0.005, u * Lh));
    }
    b.add(tube(pts, 0.03, 4), M.lightWood);
  }
  // thwarts (seats) and a paddle
  for (const u of [-0.48, 0.42]) {
    const { w, sheer } = sec(u, true);
    b.add(boxC(w * 2, 0.035, 0.16), M.lightWood, at(0, sheer - 0.07, u * Lh));
  }
  b.add(boxC(w0(), 0.03, 0.06), M.lightWood, at(0, D - 0.02, 0));
  const pad = at(0.05, D - 0.02, -0.15, 0.08);
  b.add(boxC(0.045, 0.035, 1.2), M.lightWood, pad);
  b.add(boxC(0.15, 0.025, 0.4), M.lightWood, pad.clone().multiply(at(0, 0, 0.75)));
  // a white stripe near each end (painted)
  for (const u of [-0.8, 0.8]) {
    const { w, sheer } = sec(u, false);
    b.add(boxC(w * 2.06, 0.05, 0.05), M.linen, at(0, sheer - 0.08, u * Lh));
  }
  function w0() {
    return sec(0, true).w * 2;
  }
}

// ---- stepping stones across the stream ---------------------------------------------------------------

export function buildSteppingStones(ctx, M, R) {
  const { scene, world, layout: L } = ctx;
  const st = L.SITES.stepping;
  const rng = new Rng(71);
  // the crossing runs along the north path through the site, across the flow
  const ri = L.riverInfo(st.x, st.z);
  let ax = ri.dz, az = -ri.dx; // perpendicular to the flow
  const pth = L.PATHS.find((p) => p.name === 'north');
  if (pth) {
    const n = L.nearestOnPolyline(pth.pts, st.x, st.z);
    if (n.d < 2) {
      ax = n.dx;
      az = n.dz;
    }
  }
  const al = Math.hypot(ax, az);
  ax /= al;
  az /= al;
  const b = R.get('farm');
  const stones = [];
  const N = 5, T0 = 1.22;
  for (let i = 0; i < N; i++) {
    const t = -T0 + (i / (N - 1)) * T0 * 2;
    const x = st.x + ax * t + rng.float(-0.06, 0.06) * az, z = st.z + az * t - rng.float(-0.06, 0.06) * ax;
    const lev = L.waterLevelAt(x, z);
    const gy = L.height(x, z);
    const top = (lev !== null ? Math.max(lev + 0.11, gy + 0.08) : gy + 0.1) + rng.float(-0.015, 0.02);
    const bottom = Math.min(gy, top) - 0.25;
    const r = rng.float(0.29, 0.35);
    b.add(stoneGeo(r, top - bottom, 700 + i), M.riverStone, at(x, bottom, z, rng.float(0, TAU)));
    stones.push({ x, z, top, r, wet: lev !== null });
  }
  // walk across on a strip that follows the stone tops
  const t0 = -T0 - 0.45, t1 = T0 + 0.45;
  const topAt = (t) => {
    const k = ((t + T0) / (T0 * 2)) * (N - 1);
    const i = Math.max(0, Math.min(N - 2, Math.floor(k)));
    const f = Math.max(0, Math.min(1, k - i));
    return lerp(stones[i].top, stones[i + 1].top, f);
  };
  world.addSurface((x, z) => {
    const dx = x - st.x, dz = z - st.z;
    const t = dx * ax + dz * az;
    const w = -dx * az + dz * ax;
    if (t < t0 || t > t1 || Math.abs(w) > 0.42) return null;
    // past the end stones the walk meets the bank, so never dip below the ground there
    const tt = Math.max(-T0, Math.min(T0, t));
    return Math.max(topAt(tt), Math.abs(t) > T0 ? L.height(x, z) : -Infinity);
  });
  // (the water module rings the stones with foam: it finds geometry standing in the water)
  return { stones: stones.map((s) => ({ x: s.x, y: s.top, z: s.z })) };
}

/** a chunky river stone: flat-ish top, faceted sides, base at y = 0 */
function stoneGeo(r, h, seed) {
  const rng = new Rng(seed);
  const g = new THREE.CylinderGeometry(r * 0.86, r * 1.06, h, 7, 2);
  const p = g.attributes.position;
  const jit = new Map();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (!jit.has(key)) jit.set(key, [rng.float(0.86, 1.12), rng.float(-0.03, 0.02)]);
    const [k, dy] = jit.get(key);
    const top = y > h / 2 - 1e-4;
    const rr = Math.hypot(x, z);
    const dome = top && rr < 1e-4 ? 0.04 : 0;
    p.setXYZ(i, x * k, y + h / 2 + (top ? dy + dome : 0), z * k);
  }
  return flat(g);
}

// ---- the footbridge -----------------------------------------------------------------------------------

export function buildBridge(ctx, M, R) {
  const { scene, world, layout: L } = ctx;
  const B = L.SITES.bridge;
  const F = frame(B.x, B.z, B.ry || 0); // spans along local z
  const g = F.group('props:bridge');
  scene.add(g);
  const rng = new Rng(81);
  const b = R.framed('east', F.matrix());
  const half = B.len / 2, hw = 0.78;
  const gnd = (lx, lz) => {
    const [x, z] = F.w(lx, lz);
    return L.height(x, z);
  };
  const y0 = gnd(0, -half) + 0.06, y1 = gnd(0, half) + 0.06;
  const ARCH = 0.45;
  const deckY = (z) => {
    const t = (z + half) / B.len;
    return lerp(y0, y1, t) + ARCH * Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
  };
  const slope = (z) => (deckY(z + 0.01) - deckY(z - 0.01)) / 0.02;
  // planks
  const PW = 0.2;
  for (let z = -half + PW / 2; z < half; z += PW) {
    const w = hw * 2 + rng.float(-0.05, 0.1);
    b.add(vary(boxC(w, 0.06, PW - 0.03), rng.float(-0.09, 0.07)), M.plank, at(rng.float(-0.03, 0.03), deckY(z) - 0.03, z, 0, 1, -Math.atan(slope(z)), 0));
  }
  // curved stringers (segments)
  const segN = 14;
  for (const x of [-0.6, 0.6]) {
    for (let i = 0; i < segN; i++) {
      const za = -half + (i / segN) * B.len, zb = -half + ((i + 1) / segN) * B.len;
      b.add(beam([x, deckY(za) - 0.15, za], [x, deckY(zb) - 0.15, zb], 0.12, 0.2), M.post);
    }
  }
  // railings: posts, a top rail and a middle rail following the arch
  const posts = 7;
  const pz = [];
  for (let i = 0; i < posts; i++) pz.push(-half + 0.12 + (i / (posts - 1)) * (B.len - 0.24));
  for (const sx of [-1, 1]) {
    const x = sx * (hw - 0.02);
    for (const z of pz) {
      const y = deckY(z);
      b.add(box(0.1, 1.2, 0.1), M.post, at(x, y - 0.3, z, 0, 1, 0, sx * 0.02));
      b.add(cone(0.08, 0.07, 4), M.post, at(x, y + 0.9, z, Math.PI / 4));
    }
    for (let i = 0; i < posts - 1; i++) {
      const za = pz[i], zb = pz[i + 1];
      for (const [h, th] of [[0.84, 0.09], [0.45, 0.07]]) b.add(beam([x, deckY(za) + h, za], [x, deckY(zb) + h, zb], 0.07, th), M.staves);
    }
    // ends flare out a little
    for (const [zA, zB] of [[pz[0], -half - 0.55], [pz[posts - 1], half + 0.55]]) {
      b.add(beam([x, deckY(zA) + 0.84, zA], [x * 1.08, gnd(x, zB) + 0.5, zB], 0.07, 0.085), M.staves);
      b.add(box(0.11, 0.75, 0.11), M.post, at(x * 1.08, gnd(x, zB) - 0.2, zB));
    }
  }
  // stone abutments under each end, a few rocks
  for (const sz of [-1, 1]) {
    const z = sz * (half - 0.15);
    const top = deckY(z) - 0.22;
    const bot = gnd(0, z) - 0.45;
    b.add(box(1.9, Math.max(0.3, top - bot), 0.75), M.stoneWall, at(0, bot, z));
    for (let i = 0; i < 3; i++) b.add(rock(rng.float(0.18, 0.3), 800 + i + sz * 5, 0.6), M.rock, at(rng.float(-1.1, 1.1), gnd(0, z + sz * 0.4) - 0.05, z + sz * rng.float(0.3, 0.6)));
  }

  world.addSurface((x, z) => {
    const [lx, lz] = F.l(x, z);
    if (Math.abs(lx) > hw - 0.05 || lz < -half - 0.05 || lz > half + 0.05) return null;
    return deckY(Math.max(-half, Math.min(half, lz)));
  });
  for (const sx of [-1, 1]) {
    const [cx, cz] = F.w(sx * (hw + 0.02), 0);
    world.addCollider({ x: cx, z: cz, hw: 0.06, hd: half + 0.3, ry: -F.theta });
  }
  const top = F.w(0, 0);
  return { top: { x: top[0], y: deckY(0), z: top[1] }, deckY, ends: [F.w(0, -half), F.w(0, half)] };
}
