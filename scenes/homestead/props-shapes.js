import * as THREE from 'three';
import { at, box, boxC, cyl, cone, blob, rock, tube, vary, flat } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';

// Reusable prop shapes. Each adder takes a Builder, the materials and a parent matrix P (prop space:
// +y up, front = +z unless noted) and adds its parts. Sizes in metres; thin parts are >= 0.05 m
// (one art pixel at 20 px/m) so they never vanish.

/**
 * A box (or any geometry) whose upward faces read one tone lighter: a vertex colour x of 0.5 + top on faces whose
 * normal points up, 0.5 + side elsewhere. The paired (virtual) prop materials keep it (PBuilder adds their own
 * light on top), so rails and post caps get a lit top line in the surface's own ramp.
 */
export function litTop(g, top = 0.15, side = 0) {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  const nor = n.attributes.normal;
  const c = new Float32Array(nor.count * 3);
  for (let i = 0; i < nor.count; i++) {
    c[i * 3] = 0.5 + (nor.getY(i) > 0.7 ? top : side);
    c[i * 3 + 1] = 0;
  }
  n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return n;
}

/** P * at(...) (P may be null) */
export function A(P, x = 0, y = 0, z = 0, ry = 0, s = 1, rx = 0, rz = 0) {
  const m = at(x, y, z, ry, s, rx, rz);
  return P ? P.clone().multiply(m) : m;
}

export function lathe(pts, seg = 10) {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

/** a cylinder lying along local x, centred */
export function logX(r, len, seg = 7) {
  return new THREE.CylinderGeometry(r, r, len, seg, 1).rotateZ(Math.PI / 2);
}

/** a box from point a to point b ([x, y, z]), cross-section w x h (h is the up-ish size) */
export function beam(a, b, w, h) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const lh = Math.hypot(dx, dz);
  const len = Math.hypot(lh, dy);
  const g = boxC(len, h, w);
  return g.applyMatrix4(at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.atan2(-dz, dx), 1, 0, Math.atan2(dy, lh)));
}

/** a round pole from a to b */
export function pole(a, b, r, seg = 5) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  g.applyQuaternion(q);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

// ---- furniture ------------------------------------------------------------------------------------

/** wooden bench, seat at 0.45 m, facing +z, 1.3 m long */
export function bench(b, M, P, len = 1.3) {
  const hl = len / 2 - 0.07;
  for (const sx of [-1, 1]) {
    b.add(box(0.07, 0.45, 0.07), M.post, A(P, sx * hl, -0.02, 0.15));
    b.add(box(0.07, 0.92, 0.07), M.post, A(P, sx * hl, -0.02, -0.17, 0, 1, -0.06));
    b.add(boxC(0.08, 0.05, 0.44), M.post, A(P, sx * (hl + 0.01), 0.66, -0.01));
    b.add(box(0.06, 0.22, 0.06), M.post, A(P, sx * (hl + 0.01), 0.43, 0.16));
    b.add(boxC(0.06, 0.06, 0.38), M.post, A(P, sx * hl, 0.39, -0.01));
  }
  b.add(boxC(len - 0.1, 0.06, 0.05), M.post, A(P, 0, 0.39, 0.17));
  const sl = [-0.14, 0, 0.14];
  sl.forEach((z, i) => b.add(vary(boxC(len, 0.045, 0.125), (i - 1) * 0.05), M.plank, A(P, 0, 0.455, z)));
  b.add(vary(boxC(len - 0.12, 0.11, 0.04), 0.04), M.plank, A(P, 0, 0.64, -0.215, 0, 1, -0.08));
  b.add(vary(boxC(len - 0.12, 0.11, 0.04), -0.02), M.plank, A(P, 0, 0.82, -0.23, 0, 1, -0.08));
}

/** barrel with iron hoops and a lid, 0.76 m */
export function barrel(b, M, P, s = 1) {
  const prof = [[0.2, 0], [0.235, 0.02], [0.262, 0.14], [0.282, 0.3], [0.288, 0.38], [0.282, 0.46], [0.262, 0.62], [0.235, 0.74], [0.215, 0.76]];
  b.add(lathe(prof.map(([r, y]) => [r * s, y * s]), 11), M.staves, P);
  b.add(cyl(0.222 * s, 0.222 * s, 0.03 * s, 11), M.board, A(P, 0, 0.72 * s, 0));
  for (const y of [0.1, 0.33, 0.62]) {
    const r = (y === 0.33 ? 0.293 : 0.27) * s;
    b.add(new THREE.CylinderGeometry(r, r, 0.045 * s, 11, 1, true).translate(0, y * s, 0), M.metal, P);
  }
}

/** crate (0.5 m), front planks, corner battens */
export function crate(b, M, P, w = 0.52, h = 0.42, d = 0.48, open = false) {
  b.add(box(w, h, d), M.crate, P);
  const t = 0.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(box(t, h + 0.01, t), M.board, A(P, sx * (w / 2 - t / 2 + 0.01), 0, sz * (d / 2 - t / 2 + 0.01)));
  for (const sz of [-1, 1]) b.add(boxC(w + 0.02, t, t), M.board, A(P, 0, h - t / 2 + 0.005, sz * (d / 2 - t / 2 + 0.01)));
  for (const sx of [-1, 1]) b.add(boxC(t, t, d), M.board, A(P, sx * (w / 2 - t / 2 + 0.01), h - t / 2 + 0.005, 0));
  if (open) b.add(box(w - 0.08, 0.02, d - 0.08), M.post, A(P, 0, h - 0.06, 0));
}

/** square hay bale with twine */
export function hayBale(b, M, P) {
  b.add(box(0.92, 0.44, 0.46), M.straw, P);
  b.add(box(0.94, 0.04, 0.48), M.strawFlat, A(P, 0, 0.4, 0));
  for (const x of [-0.24, 0.24]) b.add(box(0.035, 0.455, 0.475), M.rope, A(P, x, -0.005, 0));
}

/** burlap sack, tied at the neck */
export function sack(b, M, P, s = 1) {
  const prof = [[0.0, 0], [0.17, 0.01], [0.205, 0.1], [0.2, 0.28], [0.16, 0.4], [0.075, 0.47], [0.06, 0.5], [0.085, 0.56], [0.06, 0.6], [0.0, 0.6]];
  b.add(lathe(prof.map(([r, y]) => [r * s, y * s]), 8), M.burlap, P);
  b.add(cyl(0.07 * s, 0.07 * s, 0.035 * s, 8), M.rope, A(P, 0, 0.47 * s, 0));
}

/** terracotta pot with a little plant; kind picks the flower colour */
export function flowerPot(b, M, P, kind = 0, s = 1, seed = 1) {
  const rng = new Rng(seed);
  const prof = [[0.0, 0.0], [0.105, 0.0], [0.13, 0.17], [0.158, 0.18], [0.158, 0.235], [0.135, 0.235], [0.13, 0.2]];
  b.add(lathe(prof.map(([r, y]) => [r * s, y * s]), 10), M.terracotta, P);
  b.add(cyl(0.13 * s, 0.13 * s, 0.02, 10), M.soil, A(P, 0, 0.2 * s, 0));
  const fm = [M.bloom, M.bloom2, M.bloom3][kind % 3];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + rng.float(0, 0.6);
    b.add(vary(blob(0.075 * s, { detail: 0, seed: seed + i }), rng.float(-0.12, 0.05)), M.leaf, A(P, Math.cos(a) * 0.07 * s, 0.25 * s, Math.sin(a) * 0.07 * s, 0, [1, 0.7, 1]));
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + rng.float(0, 0.5);
    const r = i === 4 ? 0 : 0.075 * s;
    b.add(blob(0.05 * s, { detail: 0, seed: seed * 3 + i }), fm, A(P, Math.cos(a) * r, (0.33 + rng.float(0, 0.06)) * s, Math.sin(a) * r));
  }
}

/** tree stump / chopping block */
export function stump(b, M, P, r = 0.24, h = 0.42) {
  b.add(new THREE.CylinderGeometry(r * 0.96, r * 1.05, h, 9, 1, true).translate(0, h / 2, 0), M.bark, P);
  b.add(vary(cyl(r * 0.92, r * 0.92, 0.02, 9), 0.05), M.endGrain, A(P, 0, h - 0.01, 0));
  // root flares
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.4;
    b.add(cone(r * 0.35, 0.22, 4).rotateX(Math.PI).translate(0, 0.22, 0).rotateZ(0.95), M.bark, A(P, Math.cos(a) * r * 0.7, -0.04, Math.sin(a) * r * 0.7, -a));
  }
}

/** an axe: handle along local +y, head at the top (chopping into something below when flipped) */
export function axe(b, M, P) {
  b.add(boxC(0.045, 0.62, 0.045), M.handle, A(P, 0, 0.31, 0));
  b.add(boxC(0.06, 0.1, 0.05), M.metal, A(P, 0, 0.0, 0));
  b.add(boxC(0.05, 0.16, 0.03), M.zinc, A(P, 0.07, 0.0, 0, 0, 1, 0, 0));
  b.add(boxC(0.05, 0.05, 0.06), M.metal, A(P, 0, 0.64, 0));
}

/** watering can (zinc), spout towards +x */
export function wateringCan(b, M, P) {
  b.add(lathe([[0.0, 0], [0.12, 0], [0.125, 0.02], [0.125, 0.2], [0.11, 0.24], [0.06, 0.255], [0.0, 0.255]], 10), M.zinc, P);
  b.add(pole([0.08, 0.06, 0], [0.34, 0.27, 0], 0.025, 5), M.zinc, P);
  b.add(cone(0.05, 0.05, 6).rotateZ(-Math.PI / 2 + 0.7), M.zinc, A(P, 0.35, 0.28, 0));
  b.add(tube([new THREE.Vector3(-0.1, 0.2, 0), new THREE.Vector3(-0.06, 0.36, 0), new THREE.Vector3(0.05, 0.37, 0), new THREE.Vector3(0.08, 0.24, 0)], 0.022, 4), M.zinc, P);
}

/** zinc bucket with a handle */
export function bucket(b, M, P, s = 1) {
  b.add(lathe([[0.0, 0.0], [0.11, 0.0], [0.14, 0.24], [0.15, 0.25], [0.13, 0.25], [0.105, 0.02], [0.0, 0.02]].map(([r, y]) => [r * s, y * s]), 10), M.zinc, P);
  b.add(tube([new THREE.Vector3(-0.145 * s, 0.24 * s, 0), new THREE.Vector3(-0.09 * s, 0.38 * s, 0), new THREE.Vector3(0.09 * s, 0.38 * s, 0), new THREE.Vector3(0.145 * s, 0.24 * s, 0)], 0.018, 4), M.metal, P);
}

/** wheelbarrow, wheel at +z, handles towards -z */
export function wheelbarrow(b, M, P, fill = 'soil') {
  // tray: a tapered box made from planks
  const tray = new THREE.BoxGeometry(0.62, 0.3, 0.86, 1, 1, 1);
  const p = tray.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < 0) {
      p.setX(i, p.getX(i) * 0.72);
      p.setZ(i, p.getZ(i) * 0.78 + 0.04);
    }
  }
  tray.computeVertexNormals();
  b.add(tray, M.board, A(P, 0, 0.5, -0.05));
  if (fill === 'soil') b.add(blob(0.3, { detail: 1, lump: 0.25, seed: 4, squash: 0.35 }).scale(1, 1, 1.35), M.soil, A(P, 0, 0.62, -0.06));
  // wheel
  b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10).rotateZ(Math.PI / 2), M.post, A(P, 0, 0.2, 0.52));
  b.add(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 6).rotateZ(Math.PI / 2), M.metal, A(P, 0, 0.2, 0.52));
  // frame, handles, legs
  for (const sx of [-1, 1]) {
    b.add(beam([sx * 0.06, 0.2, 0.52], [sx * 0.3, 0.42, -0.4], 0.05, 0.05), M.post, P);
    b.add(beam([sx * 0.3, 0.42, -0.4], [sx * 0.31, 0.5, -0.98], 0.045, 0.05), M.handle, P);
    b.add(beam([sx * 0.25, 0.4, -0.36], [sx * 0.26, 0.0, -0.4], 0.045, 0.05), M.post, P);
  }
}

/** water trough (wooden, banded), along x, water inside */
export function trough(b, M, P, len = 1.4) {
  const w = 0.5, h = 0.38, t = 0.06;
  b.add(box(len, 0.06, w), M.board, A(P, 0, 0.04, 0));
  for (const sz of [-1, 1]) b.add(box(len, h, t), M.board, A(P, 0, 0, sz * (w / 2 - t / 2)));
  for (const sx of [-1, 1]) b.add(box(t, h, w - 2 * t), M.board, A(P, sx * (len / 2 - t / 2), 0, 0));
  for (const x of [-len / 2 + 0.15, len / 2 - 0.15]) {
    b.add(box(0.1, 0.12, w + 0.12), M.post, A(P, x, -0.06, 0));
    b.add(box(0.05, h + 0.01, w + 0.02), M.metal, A(P, x * 0.55, 0, 0));
  }
  // water: a flat quad with depth and flow attributes for the water material
  const g = new THREE.PlaneGeometry(len - 2 * t, w - 2 * t).rotateX(-Math.PI / 2);
  const n = g.attributes.position.count;
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(new Float32Array(n).fill(0.25), 1));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return { water: g, waterY: h - 0.07 };
}

// ---- small decor ------------------------------------------------------------------------------------

export function teapot(b, M, P) {
  b.add(lathe([[0.0, 0], [0.06, 0], [0.09, 0.04], [0.095, 0.07], [0.08, 0.11], [0.05, 0.13], [0.0, 0.13]], 10), M.ceramic, P);
  b.add(cyl(0.05, 0.055, 0.025, 8), M.ceramic, A(P, 0, 0.125, 0));
  b.add(blob(0.022, { detail: 0 }), M.ceramic, A(P, 0, 0.16, 0));
  b.add(pole([0.07, 0.05, 0], [0.15, 0.12, 0], 0.017, 5), M.ceramic, P);
  b.add(tube([new THREE.Vector3(-0.08, 0.1, 0), new THREE.Vector3(-0.14, 0.1, 0), new THREE.Vector3(-0.13, 0.04, 0), new THREE.Vector3(-0.08, 0.035, 0)], 0.016, 4), M.ceramic, P);
}

export function cup(b, M, P) {
  b.add(cyl(0.06, 0.06, 0.012, 8), M.ceramic, P);
  b.add(cyl(0.04, 0.032, 0.05, 8), M.ceramic, A(P, 0, 0.012, 0));
}

/** wicker picnic basket with a half-open lid and a handle, along x */
export function basket(b, M, P) {
  b.add(box(0.44, 0.22, 0.3), M.wicker, P);
  b.add(box(0.46, 0.035, 0.32), M.strawFlat, A(P, 0, 0.21, 0));
  b.add(boxC(0.46, 0.03, 0.17), M.wicker, A(P, 0, 0.26, -0.13, 0, 1, -0.75));
  b.add(tube([new THREE.Vector3(-0.17, 0.24, 0.02), new THREE.Vector3(-0.12, 0.4, 0.02), new THREE.Vector3(0.12, 0.4, 0.02), new THREE.Vector3(0.17, 0.24, 0.02)], 0.022, 4), M.straw, P);
  // a cloth peeking out
  b.add(boxC(0.3, 0.03, 0.12), M.checkRed, A(P, 0.02, 0.235, 0.06, 0.1, 1, 0.2));
}

/** stacked stones (cairn) */
export function cairn(b, M, P, seed = 3) {
  const rng = new Rng(seed);
  let y = 0;
  const sizes = [0.44, 0.37, 0.32, 0.26, 0.21, 0.15];
  sizes.forEach((r, i) => {
    b.add(rock(r, seed * 7 + i, 0.48), M.stone, A(P, rng.float(-0.04, 0.04), y + 0.3 * r, rng.float(-0.04, 0.04), rng.float(0, 6)));
    y += 0.7 * r;
  });
  for (let i = 0; i < 5; i++) {
    const a = rng.float(0, 6.28);
    b.add(rock(rng.float(0.08, 0.14), seed + 40 + i, 0.6), M.stone, A(P, Math.cos(a) * 0.55, 0.02, Math.sin(a) * 0.5, a));
  }
}

// ---- lanterns -----------------------------------------------------------------------------------------

/** post-top lantern: a 1.5 m post with a 0.35 m head; returns the local light point (the glass centre) */
export function lanternTop(b, M, P, h = 1.5) {
  const pm = M.lanternPost || M.post;
  b.add(litTop(box(0.16, h + 0.15, 0.16), 0.1), pm, A(P, 0, -0.15, 0));
  b.add(litTop(box(0.24, 0.06, 0.24), 0.16), pm, A(P, 0, h - 0.06, 0));
  lanternHead(b, M, A(P, 0, h, 0, 0, 1.6));
  return [0, h + 0.22, 0];
}

/** the lantern itself (base at y 0, 0.22 m across at scale 1; 0.53 m tall to the top knob) */
export function lanternHead(b, M, P) {
  const mm = M.lanternMetal || M.metal;
  b.add(box(0.22, 0.04, 0.22), mm, P);
  b.add(box(0.16, 0.2, 0.16), M.glass, A(P, 0, 0.04, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(box(0.045, 0.2, 0.045), mm, A(P, sx * 0.085, 0.04, sz * 0.085));
  b.add(cone(0.22, 0.1, 4), mm, A(P, 0, 0.24, 0, Math.PI / 4));
  b.add(box(0.06, 0.06, 0.06), mm, A(P, 0, 0.33, 0));
}

/** post with an arm and a hanging lantern (arm towards +x); returns the light point and the hang point */
export function lanternHook(b, M, P, h = 1.9) {
  const pm = M.lanternPost || M.post;
  b.add(litTop(box(0.17, h + 0.2, 0.17), 0.1), pm, A(P, 0, -0.2, 0));
  b.add(litTop(box(0.24, 0.06, 0.24), 0.16), pm, A(P, 0, h - 0.01, 0));
  b.add(litTop(boxC(0.62, 0.1, 0.1), 0.16), pm, A(P, 0.3, h - 0.14, 0));
  b.add(beam([0.07, h - 0.5, 0], [0.36, h - 0.18, 0], 0.06, 0.07), pm, P);
  b.add(box(0.05, 0.12, 0.05), M.lanternMetal || M.metal, A(P, 0.5, h - 0.32, 0));
  return { light: [0.5, h - 0.62, 0], hang: [0.5, h - 0.32, 0] };
}

// ---- fences -------------------------------------------------------------------------------------------

/**
 * Post-and-rail fence along pts ([[x, z], ...] in the builder's space) with ground(x, z).
 * opts: { h, rails: [y...], postW, gapAt(i) -> true to leave segment i open, rng, mat, postMat }
 * Returns the list of solid segments [[x1, z1, x2, z2], ...].
 */
/**
 * Posts and rails along pts. Returns the segments [x1, z1, x2, z2] (for colliders). The array also
 * carries what sits on top, for walkable tops and perches: segs.rails[i] = [x1, z1, y1, x2, z2, y2]
 * (top face of segment i's highest rail) and segs.posts = [[x, z, yTop, width], ...] (posts placed here).
 */
export function fenceRun(b, M, pts, ground, opts = {}) {
  const h = opts.h ?? 0.9;
  const rails = opts.rails ?? [0.34, 0.68];
  const pw = opts.postW ?? 0.24;
  const rw = opts.railW ?? 0.1, rh = opts.railH ?? 0.15;
  const rng = opts.rng ?? new Rng(5);
  const mat = opts.mat ?? M.weathered;
  const postMat = opts.postMat ?? mat;
  const segs = [];
  segs.rails = [];
  segs.posts = [];
  const posts = new Set();
  const placed = opts.placed ?? new Set();
  const topRail = Math.max(...rails);
  for (let i = 0; i < pts.length - 1; i++) {
    if (opts.gapAt?.(i)) continue;
    posts.add(i);
    posts.add(i + 1);
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    const y1 = ground(x1, z1), y2 = ground(x2, z2);
    let top = null;
    for (const ry of rails) {
      const j = rng.float(-0.015, 0.015);
      const a = [x1, y1 + ry + j, z1], c = [x2, y2 + ry - j, z2];
      // overshoot a little past the posts so the joint reads
      const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz) || 1;
      const o = 0.07;
      b.add(litTop(beam([a[0] - (dx / l) * o, a[1], a[2] - (dz / l) * o], [c[0] + (dx / l) * o, c[1], c[2] + (dz / l) * o], rw, rh), 0.17, rng.float(-0.04, 0.03)), mat);
      if (ry === topRail) top = [x1, z1, a[1] + rh / 2, x2, z2, c[1] + rh / 2];
    }
    segs.push([x1, z1, x2, z2]);
    segs.rails.push(top);
  }
  for (const i of posts) {
    const [x, z] = pts[i];
    const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    if (placed.has(key)) continue;
    placed.add(key);
    const y = ground(x, z);
    const ph = h + rng.float(-0.03, 0.04);
    const yaw = rng.float(-0.3, 0.3);
    b.add(litTop(box(pw, ph + 0.18, pw), 0.2, rng.float(-0.05, 0.03)), postMat, at(x, y - 0.18, z, yaw, 1, rng.float(-0.02, 0.02), rng.float(-0.02, 0.02)));
    segs.posts.push([x, z, y + ph, pw]);
  }
  return segs;
}

/** a field gate leaf: frame with a diagonal brace, hinge at local x = 0, extends along +x (chunky, lit rails) */
export function gateLeaf(b, M, P, w = 1.0, h = 0.82) {
  const mat = M.weathered;
  b.add(litTop(box(0.1, h, 0.08), 0.18), mat, A(P, 0.05, 0.06, 0));
  b.add(litTop(box(0.1, h, 0.08), 0.18), mat, A(P, w - 0.05, 0.06, 0));
  for (const y of [0.16, 0.5, h - 0.03]) b.add(litTop(boxC(w, 0.12, 0.07), 0.17), mat, A(P, w / 2, y, 0));
  b.add(beam([0.1, 0.2, 0], [w - 0.1, h - 0.06, 0], 0.06, 0.09), mat, P);
}

/** a tall gate post with a lit cap */
export function gatePost(b, M, P, h = 1.08) {
  b.add(litTop(box(0.24, h + 0.2, 0.24), 0.2), M.weathered, A(P, 0, -0.2, 0));
  b.add(litTop(cone(0.2, 0.12, 4), 0.2), M.weathered, A(P, 0, h, 0, Math.PI / 4));
}

/** signpost with blank arrow boards; dirs = [[dx, dz], ...] world directions (builder space) */
export function signpost(b, M, x, y, z, dirs, seed = 1) {
  const rng = new Rng(seed);
  b.add(box(0.1, 1.72, 0.1), M.weatheredFlat, at(x, y - 0.18, z, rng.float(0, 1)));
  b.add(cone(0.085, 0.08, 4), M.weatheredFlat, at(x, y + 1.54, z, Math.PI / 4));
  dirs.forEach(([dx, dz], i) => {
    const ry = Math.atan2(-dz, dx);
    const s = new THREE.Shape();
    const L = 0.56, H = 0.15;
    s.moveTo(0, -H / 2);
    s.lineTo(L - 0.1, -H / 2);
    s.lineTo(L, 0);
    s.lineTo(L - 0.1, H / 2);
    s.lineTo(0, H / 2);
    s.lineTo(0, -H / 2);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: false }).translate(0.02, 0, -0.0175);
    b.add(vary(g, rng.float(-0.06, 0.06)), M.plank, at(x, y + 1.32 - i * 0.22, z, ry, 1, 0, rng.float(-0.06, 0.06)));
  });
}

export { box, boxC, cyl, cone, blob, rock, tube, vary, flat, at };

