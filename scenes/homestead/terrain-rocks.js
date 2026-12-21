import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { instances, merge } from '../../engine/geo.js';
import { Rng, fbm, vnoise, hash2, scatter, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';

// Rocks: big crags on the mountain slopes (rounded, layered masses like the reference cliffs),
// boulders and scree at their feet, field stones, mossy rocks in the woods, stones along the river,
// the pond and the pools, and little pebble clusters. Everything is instanced from a few shapes.

const TAU = Math.PI * 2;
const S = L.SITES;

// ---- shapes ---------------------------------------------------------------------------------------

/** a lumpy rounded block (unit radius), flat shaded, with terraces on its flanks */
function blockShape(seed, { detail = 1, q = 3.0, lump = 0.32, terrace = 0.45, steps = 2.6, taper = 0.14, bottom = -0.62, squash = 1 } = {}) {
  const base = mergeVertices(new THREE.IcosahedronGeometry(1, detail));
  const p = base.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const r = Math.pow(Math.abs(v.x) ** q + Math.abs(v.y) ** q + Math.abs(v.z) ** q, -1 / q);
    const k = 1 + (vnoise(v.x * 2.2 + seed * 3.1, v.z * 2.2 + v.y * 1.6 + seed, 7) - 0.5) * 2 * lump;
    v.multiplyScalar(r * k);
    v.y *= squash;
    if (terrace > 0) v.y = lerp(v.y, Math.round(v.y * steps) / steps, terrace);
    const tp = 1 - taper * v.y;
    v.x *= tp;
    v.z *= tp;
    if (v.y < bottom) v.y = bottom;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const g = base.toNonIndexed();
  g.computeVertexNormals();
  return g;
}

/**
 * A slate monolith or slab: an irregular low prism with a rounded shoulder and one slanted top facet (the
 * reference crags are big leaning slabs with two or three broad facets, no horizontal grooves). Plan: a
 * superellipse (q) with a low-frequency wobble and jittered corners (jag), unit half-sizes. The sides are split
 * into a few runs (groups), each shaded smooth (rounded) with a crisp crease to the next, and the top facet is
 * flat with a crisp rim. Highest point at y 0, the foot at y -1. prof: [y, radius scale] rings under the cap,
 * monotonic (no notches).
 */
function slabShape(seed, { sides = 8, q = 1.75, wobble = 0.5, jag = 0.06, slant = 0.22, cap = 0.58, prof = null, groups = 3 } = {}) {
  const rng = new Rng(seed);
  const ph = rng.float(0, TAU);
  const plan = [];
  for (let i = 0; i < sides; i++) {
    const a = ((i + rng.float(-0.3, 0.3)) / sides) * TAU;
    const c = Math.cos(a), sn = Math.sin(a);
    const r = Math.pow(Math.abs(c) ** q + Math.abs(sn) ** q, -1 / q);
    const w = 1 + (vnoise(Math.cos(a + ph) * 1.1 + seed * 0.37, Math.sin(a + ph) * 1.1, 81) - 0.5) * wobble + rng.float(-jag, jag);
    plan.push([c * r * w, sn * r * w]);
  }
  // the top facet tilts towards a random side; the tilt fades out down the body
  const ta = rng.float(0, TAU), tx = Math.cos(ta), tz = Math.sin(ta);
  const tilt = (x, z) => slant * (x * tx + z * tz - 1) * 0.5;
  const R = [[0, cap], ...(prof || [[-0.07, 0.8], [-0.2, 0.95], [-0.5, 1.02], [-1.0, 1.08]])];
  const ring = R.map(([y, k], j) => {
    const fade = Math.max(0, 1 - j / (R.length - 1));
    return plan.map(([x, z], i) => {
      const kk = j === 0 ? k : k * (1 + (hash2(i, j + 3, seed) - 0.5) * 0.06);
      return [x * kk, y + tilt(x * kk, z * kk) * (j === 0 ? 1 : fade), z * kk];
    });
  });
  const parts = [];
  // the sides: runs of faces shaded smooth, a crease between runs
  const start = rng.int(0, sides - 1);
  const cuts = [0];
  for (let g = 1; g < groups; g++) cuts.push(Math.round((g / groups) * sides + rng.float(-0.5, 0.5)));
  cuts.push(sides);
  for (let g = 0; g < cuts.length - 1; g++) {
    const a = cuts[g], b = cuts[g + 1];
    if (b <= a) continue;
    const cols = b - a + 1, rows = R.length;
    const pos = [];
    for (let c = 0; c < cols; c++) for (let j = 0; j < rows; j++) pos.push(...ring[j][(start + a + c) % sides]);
    const idx = [];
    for (let c = 0; c < cols - 1; c++) {
      for (let j = 0; j < rows - 1; j++) {
        const ai = c * rows + j, aj = (c + 1) * rows + j, bi = c * rows + j + 1, bj = (c + 1) * rows + j + 1;
        idx.push(ai, aj, bi, aj, bj, bi);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    parts.push(geo);
  }
  // the top: one flat fan on the slanted plane (a single broad facet)
  {
    let cx = 0, cz = 0;
    for (const v of ring[0]) { cx += v[0] / sides; cz += v[2] / sides; }
    const top = [cx, tilt(cx, cz), cz];
    const p = [];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      p.push(...top, ...ring[0][j], ...ring[0][i]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.computeVertexNormals();
    parts.push(geo);
  }
  return merge(parts);
}

/** colour attribute for varying materials: x = light shift per face, y = ramp2 blend (snow / moss on top faces) */
function paintFaces(g, { topBlend = 0, topAt = 0.55, topMinY = -9, faceLight = 0.1, seed = 1, ragged = 0, dust = 0.14 } = {}) {
  const n = g.attributes.normal;
  const pp = g.attributes.position;
  const count = pp.count;
  const c = new Float32Array(count * 3);
  for (let f = 0; f < count / 3; f++) {
    const ny = (n.getY(f * 3) + n.getY(f * 3 + 1) + n.getY(f * 3 + 2)) / 3;
    const cy = (pp.getY(f * 3) + pp.getY(f * 3 + 1) + pp.getY(f * 3 + 2)) / 3;
    const lt = (hash2(f, seed, 77) - 0.5) * faceLight;
    let b = topBlend > 0 && ny > topAt && cy > topMinY ? topBlend : 0;
    if (b > 0 && ragged > 0) {
      // ragged cap: drop snow on faces where the noise says so, more towards the cap's rim
      const cx = (pp.getX(f * 3) + pp.getX(f * 3 + 1) + pp.getX(f * 3 + 2)) / 3;
      const cz = (pp.getZ(f * 3) + pp.getZ(f * 3 + 1) + pp.getZ(f * 3 + 2)) / 3;
      const rim = Math.hypot(cx, cz);
      if (vnoise(cx * 3.1 + seed, cz * 3.1, 91) + (rim - 0.45) * 0.9 > 0.62 + (1 - ragged) * 0.5) b = 0;
    }
    // light snow dusting on the steep faces of capped rocks
    if (topBlend > 0 && b === 0 && ny > 0.2 && cy > topMinY - 0.25 && hash2(f, seed, 93) > 1 - dust) b = topBlend;
    for (let k = 0; k < 3; k++) {
      c[(f * 3 + k) * 3] = 0.5 + lt;
      c[(f * 3 + k) * 3 + 1] = b;
    }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

/**
 * Round F: split a painted crag shape into its rock faces and the faces that take the snow (the cap and the odd
 * dusted face), so the caps get their own material (terrain.js M.cragCap: lilac and cream with a soft random
 * speckle) while the rock keeps a calm one. Returns [body, cap], both with the ramp2 blend cleared (the cap material
 * draws the cap ramp as its own); a part without faces comes back empty and is skipped by buildRocks.
 */
function splitCap(g) {
  const col = g.attributes.color;
  const nf = col.count / 3;
  const part = (cap) => {
    const faces = [];
    for (let f = 0; f < nf; f++) if ((col.getY(f * 3) > 0) === cap) faces.push(f);
    const out = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) {
      const n = a.itemSize;
      const arr = new Float32Array(faces.length * 3 * n);
      faces.forEach((f, i) => arr.set(a.array.subarray(f * 3 * n, (f + 1) * 3 * n), i * 3 * n));
      out.setAttribute(k, new THREE.Float32BufferAttribute(arr, n));
    }
    const c = out.attributes.color;
    for (let i = 0; i < c.count; i++) c.setY(i, 0);
    return out;
  };
  return [part(false), part(true)];
}

/** crag shape indices: monoliths 0..CRAG_MONO-1, then the ledge slabs (cliff bands, the wall) */
export const CRAG_MONO = 5;
export const CRAG_LEDGES = 4;

export function rockShapes() {
  const crag = [], cragSnow = [], boulder = [], mossy = [], pebble = [], flatStone = [];
  // monoliths: tall faceted slabs, each its own outline and top tilt (grouped and leaning in planRocks)
  for (let i = 0; i < CRAG_MONO; i++) {
    const g = slabShape(11 + i * 7, { sides: 8 + (i % 3), q: 1.6 + (i % 4) * 0.1, wobble: 0.5, jag: 0.07, slant: 0.26 + (i % 3) * 0.08, cap: 0.56 + (i % 2) * 0.1, groups: 2 + (i % 2), prof: [[-0.05, 0.82], [-0.16, 0.95], [-0.48, 1.02], [-1.0, 1.1]] });
    crag.push(paintFaces(g.clone(), { seed: i, faceLight: 0.05 }));
    cragSnow.push(paintFaces(g.clone(), { seed: i, topBlend: 1, topAt: 0.6, topMinY: -0.22, faceLight: 0.05, ragged: 0.7, dust: 0 }));
  }
  // ledge slabs: long along the contour (x), jagged in plan, a broad tilted top over a short face
  for (let i = 0; i < CRAG_LEDGES; i++) {
    const g = slabShape(101 + i * 17, { sides: 9 + (i % 2), q: 2.2 + i * 0.25, wobble: 0.45, jag: 0.12, slant: 0.12 + (i % 2) * 0.08, cap: 0.74, groups: 3, prof: [[-0.08, 0.9], [-0.22, 0.98], [-1.0, 1.06]] });
    crag.push(paintFaces(g.clone(), { seed: 50 + i, faceLight: 0.05 }));
    cragSnow.push(paintFaces(g.clone(), { seed: 50 + i, topBlend: 1, topAt: 0.62, topMinY: -0.2, faceLight: 0.05, ragged: 0.8, dust: 0.04 }));
  }
  // boulders and field stones: squat faceted blocks of the same slate (y from -0.35 to 0.72, as placed below)
  for (let i = 0; i < 6; i++) {
    const g = slabShape(41 + i * 5, { sides: 7 + (i % 3), q: 1.7 + (i % 3) * 0.2, wobble: 0.4, jag: 0.08, slant: 0.2 + (i % 2) * 0.14, cap: 0.55, groups: 2 + (i % 2), prof: [[-0.12, 0.84], [-0.32, 0.98], [-0.7, 1.0], [-1.0, 0.92]] });
    g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1.07, 1).setPosition(0, 0.72, 0));
    boulder.push(paintFaces(g.clone(), { seed: 10 + i, faceLight: 0.08 }));
    mossy.push(paintFaces(g.clone(), { seed: 20 + i, topBlend: 1, topAt: 0.32, faceLight: 0.08 }));
  }
  // pebbles are 1-3 art px: an octahedron (8 faces) reads the same as an icosahedron at a third of the cost
  for (let i = 0; i < 3; i++) {
    const g = new THREE.OctahedronGeometry(1, 0);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const j = 1 + (hash2(Math.round(p.getX(k) * 100), Math.round(p.getZ(k) * 100 + p.getY(k) * 37), i) - 0.5) * 0.3;
      p.setXYZ(k, p.getX(k) * j, Math.max(-0.3, p.getY(k) * 0.55), p.getZ(k) * j * 0.85);
    }
    g.computeVertexNormals();
    pebble.push(paintFaces(g, { seed: 30 + i, faceLight: 0.16 }));
  }
  for (let i = 0; i < 3; i++) {
    const g = blockShape(71 + i * 3, { q: 2.2, lump: 0.25, terrace: 0, taper: 0, bottom: -0.25, squash: 0.32 });
    flatStone.push(paintFaces(g, { seed: 40 + i, faceLight: 0.1 }));
  }
  // the high crags' rock faces and snow caps as separate parts (round F; cragSnow itself stays whole for the moss tops)
  const cragSnowBody = [], cragCap = [];
  for (const g of cragSnow) {
    const [b, c] = splitCap(g);
    cragSnowBody.push(b);
    cragCap.push(c);
  }
  return { crag, cragSnow, cragSnowBody, cragCap, boulder, mossy, pebble, flatStone };
}

// ---- occupancy (rocks, stones, stairs: anything others should not plant into) ---------------------

export class Occupancy {
  constructor(cell = 2) {
    this.cell = cell;
    this.map = new Map();
    this.items = [];
  }
  key(i, j) {
    return i * 73856093 ^ j * 19349663;
  }
  add(o) {
    this.items.push(o);
    const c = this.cell;
    const i0 = Math.floor((o.x - o.r) / c), i1 = Math.floor((o.x + o.r) / c);
    const j0 = Math.floor((o.z - o.r) / c), j1 = Math.floor((o.z + o.r) / c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = this.key(i, j);
      if (!this.map.has(k)) this.map.set(k, []);
      this.map.get(k).push(o);
    }
    return o;
  }
  /** items within r of (x, z) (their own radius included) */
  near(x, z, r = 0, out = []) {
    out.length = 0;
    const c = this.cell;
    const i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c);
    const j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const list = this.map.get(this.key(i, j));
      if (!list) continue;
      for (const o of list) if (Math.hypot(o.x - x, o.z - z) < o.r + r && !out.includes(o)) out.push(o);
    }
    return out;
  }
  hit(x, z, r = 0) {
    const c = this.cell;
    const i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c);
    const j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const list = this.map.get(this.key(i, j));
      if (list) for (const o of list) if (Math.hypot(o.x - x, o.z - z) < o.r + r) return true;
    }
    return false;
  }
}

// ---- placement --------------------------------------------------------------------------------------

const ringMin = (x, z, r, n = 8) => {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU;
    const h = L.height(x + Math.cos(a) * r, z + Math.sin(a) * r);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return [lo, hi];
};
const nearSite = (s, x, z, r) => Math.hypot(x - s.x, z - s.z) < r;
const keepClear = (x, z, m) =>
  nearSite(S.summit, x, z, 4.6 + m) || nearSite(S.springCave, x, z, 3.2 + m) || nearSite(S.windmill, x, z, 6 + m) || nearSite(S.oak, x, z, 4 + m) || nearSite(S.swing, x, z, 3 + m);

function trailDist(x, z) {
  const t = L.PATHS.find((p) => p.name === 'trail');
  return L.nearestOnPolyline(t.pts, x, z).d - t.w;
}

/**
 * Decide where every rock goes. Returns lists of instance items plus the occupancy map.
 * Item: { x, y, z, ry, s, light, r (footprint radius), shape }
 */
export function planRocks(seed = 1234, { calmKnoll = false } = {}) {
  const rng = new Rng(seed);
  const occ = new Occupancy(2);
  const out = { crag: [], cragSnow: [], cragMoss: [], boulder: [], mossy: [], pebble: [], flatStone: [] };
  const B = L.BOUNDS;
  const inIsland = (x, z, m) => L.edgeDist(x, z) > m;
  const dry = (x, z) => L.waterDepthAt(x, z) < 0.01 && L.waterLevelAt(x, z) === null;

  // -- crags: cliff bands of ledge blocks along the contours, plus a few big rounded masses
  const cragOk = (x, z, rr, minSlope) => {
    if (!inIsland(x, z, rr + 1.6)) return false;
    if (L.reserved(x, z, rr * 0.7 + 0.5) || keepClear(x, z, rr * 0.6)) return false;
    if (trailDist(x, z) < rr * 0.85 + 0.6) return false;
    if (!dry(x, z)) return false;
    const rv = L.riverInfo(x, z);
    if (rv.d < rv.w + rr * 0.8 + 0.7) return false;
    for (const p of [L.SPRING, L.PLUNGE]) if (Math.hypot(x - p.x, z - p.z) < p.r + rr + 0.6) return false;
    const sl = L.slopeAt(x, z) + (vnoise(x * 0.3, z * 0.3, 9) - 0.5) * 10;
    if (sl < minSlope) return false;
    return !occ.hit(x, z, rr * 0.55);
  };
  const isHigh = (x, z, y) => y > 23.2 + vnoise(x * 0.2, z * 0.2, 5) * 2.4;
  // a tilted slab pivots on its ground point, so its foot stays where it stands
  const eu = new THREE.Euler(), pv = new THREE.Vector3();
  const pivot = (it, gx, gy, gz) => {
    eu.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
    pv.set(0, gy - it.y, 0).applyEuler(eu);
    it.x = gx - pv.x;
    it.y = gy - pv.y;
    it.z = gz - pv.z;
    it.cx = gx;
    it.cz = gz;
  };
  // lean a slab by angle k towards the world direction la (radians, atan2(z, x))
  const leanTo = (it, la, k) => {
    it.rz = -k * Math.cos(la + it.ry);
    it.rx = k * Math.sin(la + it.ry);
  };
  const downhill = (x, z) => {
    const n = L.normalAt(x, z, 1.0);
    const hl = Math.hypot(n[0], n[2]);
    return hl < 1e-3 ? [0, 1, 0] : [n[0] / hl, n[2] / hl, hl / n[1]];
  };
  // one monolith: a tall faceted slab, broad face downhill, standing tall:wide about 1.6-2.6 above its ground
  const slabAt = (x, z, rr, tall, la, lean) => {
    const hc = L.height(x, z);
    const [lo] = ringMin(x, z, rr * 0.95);
    const [gx, gz] = downhill(x, z);
    const vis = rr * 2 * tall;
    const top = hc + vis;
    const sy = Math.max(vis / 0.8, top - Math.min(lo, hc) + 0.45);
    const sx = rr * rng.float(1.0, 1.3), sz = rr * rng.float(0.55, 0.78);
    const it = { x, y: top, z, ry: Math.atan2(gx, gz) + rng.float(-0.35, 0.35), s: [sx, sy, sz], light: rng.float(-0.05, 0.05), r: Math.max(sx, sz) * 0.9, shape: rng.int(0, CRAG_MONO - 1), kind: 'crag', top };
    leanTo(it, la, lean);
    pivot(it, x, hc, z);
    const high = isHigh(x, z, top - vis * 0.3);
    const rust = rng.chance(0.55);
    if (rust && !high) it.blend = 0.42; // rust patches (terrain.rust) on about half of them (ramp2 is snow on high ones)
    (high ? out.cragSnow : out.crag).push(it);
    occ.add({ x, z, r: it.r, kind: 'crag', y: top });
    return it;
  };
  // a group of 2-4 slabs of different heights leaning the same way, along the contour like a broken wall
  const massAt = (x, z, rr, tall, nMax = 4) => {
    const [gx, gz] = downhill(x, z);
    const la = Math.atan2(gz, gx) + rng.float(-0.7, 0.7);
    const lean = rng.float(0.14, 0.36);
    const main = slabAt(x, z, rr * rng.float(0.6, 0.72), tall, la, lean);
    const n = rng.int(1, nMax - 1);
    for (let k = 0; k < n; k++) {
      const side = k % 2 ? -1 : 1;
      const r2 = rr * rng.float(0.34, 0.55);
      const d = (main.r + r2) * rng.float(0.62, 0.85) * (1 + (k >> 1) * 0.9);
      const along = side * d, out_ = rng.float(-0.5, 0.9) * r2;
      const x2 = x - gz * along + gx * out_, z2 = z + gx * along + gz * out_;
      if (!inIsland(x2, z2, r2 + 1.6) || L.reserved(x2, z2, r2 * 0.7 + 0.4) || keepClear(x2, z2, r2 * 0.6)) continue;
      if (trailDist(x2, z2) < r2 * 0.85 + 0.6 || !dry(x2, z2)) continue;
      const rv = L.riverInfo(x2, z2);
      if (rv.d < rv.w + r2 * 0.8 + 0.7) continue;
      slabAt(x2, z2, r2, tall * rng.float(0.55, 0.95), la + rng.float(-0.25, 0.25), lean * rng.float(0.7, 1.4));
    }
    return main;
  };
  for (const [x, z] of scatter({ x0: B.x0, z0: B.z0, x1: B.x1, z1: 10, r: 5.8, rng })) {
    const rr = rng.float(2.3, 3.9);
    if (cragOk(x, z, rr, 36)) massAt(x, z, rr, rng.float(1.2, 2.0));
  }
  // ledges: long jagged slabs along the contour, top near the slope behind, a short face in front, leaning out;
  // tops lean towards strata levels so some neighbours line up, without stacking into drums
  const ledgeAt = (x, z, half, depth, strata, R = rng) => {
    const n = L.normalAt(x, z, 0.6);
    const hl = Math.hypot(n[0], n[2]);
    if (hl < 0.2) return null;
    const gx = n[0] / hl, gz = n[2] / hl; // downhill
    const tan = hl / n[1];
    const hc = L.height(x, z);
    const hb = L.height(x - gx * depth, z - gz * depth); // ground behind (uphill edge)
    const hf = L.height(x + gx * depth, z + gz * depth); // ground in front
    const snap = Math.round(hb / strata) * strata;
    let top = lerp(hb + 0.1, snap, 0.3);
    top = clamp(top, hc + 0.35, hb + 0.7);
    const bottom = Math.min(hf, hc - depth * tan) - 0.45;
    const sy = Math.max(0.9, top - bottom);
    const it = { x, y: top, z, ry: Math.atan2(gx, gz) + R.float(-0.25, 0.25), s: [half, sy, depth], light: R.float(-0.06, 0.05), r: Math.max(half, depth) * 0.85, shape: CRAG_MONO + R.int(0, CRAG_LEDGES - 1), kind: 'crag', top };
    it.rx = R.float(0.04, 0.16);
    it.rz = R.float(-0.1, 0.1);
    pivot(it, x, hc, z);
    const high = isHigh(x, z, top);
    if (R.chance(0.4) && !high) it.blend = 0.42;
    (high ? out.cragSnow : out.crag).push(it);
    occ.add({ x, z, r: Math.min(half, depth) * 1.1, kind: 'crag', y: top });
    return it;
  };
  for (const [x, z] of scatter({ x0: B.x0, z0: B.z0, x1: B.x1, z1: 24, r: 5.6, rng })) {
    if (vnoise(x * 0.12 + 4, z * 0.12, 15) < 0.42) continue;
    const half = rng.chance(0.45) ? rng.float(2.8, 4.4) : rng.float(1.6, 2.8), depth = rng.float(0.8, 1.6);
    if (!cragOk(x, z, Math.max(depth, half * 0.6), 34)) continue;
    ledgeAt(x, z, half, depth, 2.1 + vnoise(x * 0.04, z * 0.04, 19) * 1.2);
  }
  // frame the mountain falls and the cascade with leaning slabs on both banks
  for (const f of L.RIVER_FALLS) {
    const dx = f.to[0] - f.from[0], dz = f.to[1] - f.from[1];
    const len = Math.hypot(dx, dz);
    const nx = -dz / len, nz = dx / len;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const along = -0.6 + k * 1.3;
        const off = f.width * 0.5 + 1.9 + k * 0.5 + rng.float(0, 0.6);
        const x = f.from[0] + (dx / len) * along + nx * off * side;
        const z = f.from[1] + (dz / len) * along + nz * off * side;
        const rr = rng.float(1.3, 1.9) * (f.name === 'mountain' ? 1.2 : 0.8);
        if (!inIsland(x, z, 4) || trailDist(x, z) < rr + 0.4 || occ.hit(x, z, rr * 0.4)) continue;
        const rv = L.riverInfo(x, z);
        if (rv.d < rv.w + rr * 0.75) continue;
        slabAt(x, z, rr * 0.8, rng.float(1.0, 1.4), Math.atan2(nz * side, nx * side), rng.float(0.05, 0.16));
      }
    }
  }
  // the mill knoll (round C): its steep flanks were one smooth slate face that read as a dark pond (the crags keep
  // 6 m clear of the windmill). Ring them with big ledges along the contour, slate with mossy tops, their tops near
  // the knoll's rim; the bank between them is grass (terrain-surface.js). Own random stream, so nothing else moves.
  {
    const kr = new Rng(seed + 9);
    const W = S.windmill;
    const N = 26;
    for (let k = 0; k < N; k++) {
      const a = ((k + kr.float(-0.25, 0.25)) / N) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      // the steepest point of the flank along this ray
      let best = null;
      for (let r = 4.8; r <= 8.8; r += 0.2) {
        const x = W.x + ca * r, z = W.z + sa * r;
        const sl = L.slopeAt(x, z);
        if (!best || sl > best.sl) best = { sl, x, z };
      }
      if (!best || best.sl < 38 || L.height(best.x, best.z) > 13.5) continue;
      const { x, z } = best;
      const n = L.normalAt(x, z, 0.6);
      const hl = Math.hypot(n[0], n[2]);
      if (hl < 0.2) continue;
      const tx = -n[2] / hl, tz = n[0] / hl; // along the contour
      const half = kr.float(0.85, 1.3), depth = kr.float(0.9, 1.2);
      let ok = inIsland(x, z, half + 1.6) && dry(x, z) && trailDist(x, z) > half + 0.6 && !occ.hit(x, z, 0.3);
      for (let j = -2; j <= 2 && ok; j++) {
        const px = x + tx * half * j * 0.5, pz = z + tz * half * j * 0.5;
        const p = L.pathAt(px, pz);
        if (p.d < p.w + 0.4 + half * 0.25 || L.waterDepthAt(px, pz) > 0) ok = false;
        const rv = L.riverInfo(px, pz);
        if (rv.d < rv.w + 0.8) ok = false;
      }
      if (!ok) continue;
      const it = ledgeAt(x, z, half, depth, 2.1, kr);
      if (!it) continue;
      for (const l of [out.crag, out.cragSnow]) if (l.includes(it)) l.splice(l.indexOf(it), 1);
      it.blend = kr.chance(0.45) ? 0.36 : 0; // a few moss patches down the face as well
      out.cragMoss.push(it);
    }
    // Daniel's option (round D, off by default; ?knoll=calm in the URL turns it on): calm the knoll's west stack. The
    // big slab at the south-west foot of the flank becomes a low ledge (its foot stays put) and the knoll ledges right
    // above it go, so the side reads as one low step instead of a tall stack. Placement and random streams are
    // unchanged, so nothing else on the island moves (their spots stay clear of other rocks).
    if (calmKnoll) {
      for (const list of [out.crag, out.cragSnow]) {
        for (const it of list) {
          const gx = it.cx ?? it.x, gz = it.cz ?? it.z;
          if (it.shape < CRAG_MONO || it.s[0] < 2.0 || Math.hypot(gx - W.x, gz - W.z) > 9.5) continue;
          const side = (Math.atan2(gz - W.z, gx - W.x) * 180) / Math.PI; // only the west / south-west flank (70-150)
          if (side < 70 || side > 150) continue;
          const hc = L.height(gx, gz);
          const top = Math.min(it.top ?? it.y, hc + 0.55);
          it.s[1] = Math.max(0.9, it.s[1] - ((it.top ?? it.y) - top));
          it.y = top;
          it.top = top;
          pivot(it, gx, hc, gz);
          for (let k = out.cragMoss.length - 1; k >= 0; k--) {
            const m = out.cragMoss[k];
            if (Math.hypot((m.cx ?? m.x) - gx, (m.cz ?? m.z) - gz) < 2.7) out.cragMoss.splice(k, 1);
          }
        }
      }
    }
  }

  // -- boulders: at the foot of the crags and scattered over the mountain slopes
  const boulderAt = (x, z, rr, list = out.boulder, kind = 'boulder', bury = 0.08) => {
    const hc = L.height(x, z);
    const [lo] = ringMin(x, z, rr * 0.8, 6);
    const sy = rr * rng.float(0.75, 1.05);
    const y = Math.min(hc - sy * bury, lo + 0.3 * sy - 0.05);
    const it = { x, y, z, ry: rng.float(0, TAU), s: [rr * rng.float(0.9, 1.15), sy, rr * rng.float(0.85, 1.1)], light: rng.float(-0.07, 0.06), r: rr * 0.95, shape: rng.int(0, 5), kind };
    if (list === out.boulder && rng.chance(0.4)) it.blend = 0.42; // rust patches on the slate
    list.push(it);
    occ.add(it);
    return it;
  };
  const groundOk = (x, z, rr, m = 0.6) => inIsland(x, z, rr + 1.2) && !L.reserved(x, z, rr + m) && !keepClear(x, z, rr) && dry(x, z) && !occ.hit(x, z, rr * 0.8) && trailDist(x, z) > rr + 0.35;
  for (const [x, z] of scatter({ x0: B.x0, z0: B.z0, x1: B.x1, z1: 12, r: 2.3, rng })) {
    const h = L.height(x, z);
    const sl = L.slopeAt(x, z);
    if (h < 6.5 || sl < 14 || sl > 40) continue;
    if (vnoise(x * 0.18, z * 0.18, 13) < 0.42) continue;
    const rr = rng.float(0.35, 1.15) * (sl > 30 ? 0.8 : 1);
    if (groundOk(x, z, rr)) boulderAt(x, z, rr);
  }
  // a few boulders right at the crag feet (downhill side)
  for (const c of [...out.crag, ...out.cragSnow]) {
    if (!rng.chance(0.55)) continue;
    const cx = c.cx ?? c.x, cz = c.cz ?? c.z;
    const n = L.normalAt(cx, cz);
    const hl = Math.hypot(n[0], n[2]) || 1;
    const d = c.r * rng.float(1.0, 1.35);
    const x = cx + (n[0] / hl) * d + rng.float(-0.8, 0.8), z = cz + (n[2] / hl) * d + rng.float(-0.8, 0.8);
    const rr = rng.float(0.3, 0.75);
    if (groundOk(x, z, rr, 0.4)) boulderAt(x, z, rr);
  }

  // -- field stones in the grass, grouped
  for (const [x, z] of scatter({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 5.5, rng })) {
    if (L.slopeAt(x, z) > 16 || L.height(x, z) > 12) continue;
    if (fbm(x * 0.07 + 3, z * 0.07, 2, 17) < 0.56) continue;
    const n = rng.int(1, 3);
    for (let k = 0; k < n; k++) {
      const xx = x + rng.float(-1.2, 1.2), zz = z + rng.float(-1.2, 1.2);
      const rr = k === 0 ? rng.float(0.26, 0.6) : rng.float(0.14, 0.3);
      if (groundOk(xx, zz, rr, 0.5)) boulderAt(xx, zz, rr, out.boulder, 'stone', 0.25);
    }
  }
  // -- mossy rocks under the woods and pines
  for (const [x, z] of scatter({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 4.2, rng })) {
    const f = Math.max(L.zones.woods(x, z), L.zones.pine(x, z) * 0.8);
    if (f < 0.35 || L.slopeAt(x, z) > 30) continue;
    if (vnoise(x * 0.25, z * 0.25, 23) < 0.35) continue;
    const rr = rng.float(0.3, 1.0);
    if (groundOk(x, z, rr, 0.5)) boulderAt(x, z, rr, out.mossy, 'mossy', 0.12);
  }

  // -- stones along the river (both banks, some in the shallows), bigger near the falls
  const walk = (pts, fn, step = 0.45) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az, aw] = pts[i], [bx, bz, bw] = pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < len; s += step) {
        const t = s / len;
        fn(ax + (bx - ax) * t, az + (bz - az) * t, lerp(aw, bw, t), (bx - ax) / len, (bz - az) / len);
      }
    }
  };
  const avoidCrossings = (x, z) =>
    Math.hypot(x - S.bridge.x, z - S.bridge.z) < 4.2 || Math.hypot(x - S.stepping.x, z - S.stepping.z) < 2.2 || Math.hypot(x - S.dock.x - 4, z - S.dock.z) < 5.5;
  const bankStone = (x, z, rr, list = out.boulder, kind = 'bank') => {
    if (!inIsland(x, z, rr + 1.5) || avoidCrossings(x, z) || occ.hit(x, z, rr * 0.85)) return;
    const p = L.pathAt(x, z);
    if (p.d < p.w + rr + 0.2) return;
    if (trailDist(x, z) < rr + 0.3) return;
    boulderAt(x, z, rr, list, kind, 0.3);
  };
  for (const pts of [L.RIVER, L.RIVER_OUT]) {
    walk(pts, (x, z, w, dx, dz) => {
      const fall = L.RIVER_FALLS.some((f) => Math.hypot(x - f.from[0], z - f.from[1]) < 3.2);
      for (const side of [-1, 1]) {
        if (!rng.chance(fall ? 0.6 : 0.24)) continue;
        const off = w + rng.float(-0.3, 0.75);
        const x2 = x - dz * off * side + rng.float(-0.15, 0.15), z2 = z + dx * off * side + rng.float(-0.15, 0.15);
        const rr = fall ? rng.float(0.3, 0.8) : rng.float(0.12, 0.42);
        bankStone(x2, z2, rr, rng.chance(0.25) ? out.mossy : out.boulder);
      }
    });
  }
  // pond shore: a few stones in the bank (fewer than before, so it reads as a grassy bank, not a pebble beach),
  // and a handful of bigger mossy slate boulders
  {
    const P = L.POND;
    for (let k = 0; k < 160; k++) {
      const a = (k / 160) * TAU + rng.float(-0.01, 0.01);
      const big = k % 29 === 7;
      if (!rng.chance(big ? 1 : 0.2)) continue;
      // march out from the centre to the shore
      let lo = 0.2, hi = 3;
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let it = 0; it < 18; it++) {
        const m = (lo + hi) / 2;
        const r = m * Math.max(P.rx, P.rz);
        if (L.pondDist(P.x + ca * r, P.z + sa * r) < 1) lo = m;
        else hi = m;
      }
      const r0 = lo * Math.max(P.rx, P.rz) + rng.float(-0.25, 0.55) + (big ? 0.45 : 0);
      const x = P.x + ca * r0, z = P.z + sa * r0;
      if (big) bankStone(x, z, rng.float(0.32, 0.58), out.mossy, 'shore');
      else bankStone(x, z, rng.float(0.13, 0.36), rng.chance(0.3) ? out.mossy : out.boulder, 'shore');
    }
  }
  // spring and plunge pool rims
  for (const p of [L.SPRING, L.PLUNGE]) {
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * TAU + rng.float(-0.08, 0.08);
      const r0 = p.r * rng.float(0.98, 1.18);
      const x = p.x + Math.cos(a) * r0, z = p.z + Math.sin(a) * r0;
      const rv = L.riverInfo(x, z);
      if (rv.d < rv.w + 0.2) continue;
      bankStone(x, z, rng.float(0.2, 0.55));
    }
  }

  // -- pebble clusters: path edges, shores, meadows, crag feet
  const pebbleCluster = (x, z, n, spread, size = [0.04, 0.1]) => {
    for (let k = 0; k < n; k++) {
      const xx = x + rng.float(-spread, spread), zz = z + rng.float(-spread, spread);
      if (!inIsland(xx, zz, 0.8) || !dry(xx, zz)) continue;
      const rr = rng.float(size[0], size[1]);
      if (occ.hit(xx, zz, rr)) continue;
      const it = { x: xx, y: L.height(xx, zz) - rr * 0.12, z: zz, ry: rng.float(0, TAU), s: [rr, rr, rr], light: rng.float(-0.12, 0.1), blend: rng.chance(0.35) ? 1 : 0, r: rr, shape: rng.int(0, 2) };
      // the well's stone ring (buildings, outer radius 0.8) is not in occ: skip pebbles inside it, after the rng
      // draws so every other pebble keeps its place
      if (Math.hypot(xx - L.SITES.well.x, zz - L.SITES.well.z) < 0.95 + rr) continue;
      out.pebble.push(it);
    }
  };
  for (const p of L.PATHS) {
    const len = L.polylineLength(p.pts);
    let acc = 0;
    for (let i = 0; i < p.pts.length - 1; i++) {
      const [ax, az] = p.pts[i], [bx, bz] = p.pts[i + 1];
      const sl = Math.hypot(bx - ax, bz - az);
      for (let s = rng.float(0, 1.5); s < sl; s += rng.float(1.1, 2.6)) {
        const t = s / sl;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const side = rng.chance(0.5) ? 1 : -1;
        const nx = -(bz - az) / sl, nz = (bx - ax) / sl;
        const off = p.w + rng.float(-0.15, 0.3);
        pebbleCluster(x + nx * off * side, z + nz * off * side, rng.int(2, 5), 0.22);
      }
      acc += sl;
    }
    void len;
  }
  for (const [x, z] of scatter({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 3.2, rng })) {
    if (L.reserved(x, z, 0.2) || L.slopeAt(x, z) > 34) continue;
    const pond = L.pondDist(x, z) < 1.3;
    const shore = pond || L.riverInfo(x, z).d < L.riverInfo(x, z).w + 1.6;
    if (!shore && vnoise(x * 0.3, z * 0.3, 31) < 0.6) continue;
    pebbleCluster(x, z, pond ? rng.int(1, 3) : rng.int(3, 7), shore ? 0.5 : 0.3);
  }
  for (const b of out.boulder) if (b.r > 0.35 && rng.chance(0.5)) pebbleCluster(b.x + rng.float(-b.r, b.r) * 1.3, b.z + rng.float(-b.r, b.r) * 1.3, rng.int(2, 4), 0.3);

  return { ...out, occ };
}

/** instanced meshes for a plan: returns a Group */
export function buildRocks(plan, shapes, M) {
  const g = new THREE.Group();
  g.name = 'terrain:rocks';
  const add = (list, geos, mat, name, opts = {}) => {
    for (let i = 0; i < geos.length; i++) {
      const items = list.filter((it) => it.shape % geos.length === i);
      if (!items.length || !geos[i].attributes.position.count) continue;
      const m = instances(geos[i], mat, items, { name: `${name}${i}`, ...opts });
      g.add(m);
    }
  };
  add(plan.crag, shapes.crag, M.crag, 'terrain:crag');
  // high crags: calm slate faces, and lilac and cream snow caps on their own material (round F)
  add(plan.cragSnow, shapes.cragSnowBody || shapes.cragSnow, M.cragSnow, 'terrain:cragSnow');
  if (shapes.cragCap && M.cragCap) add(plan.cragSnow, shapes.cragCap, M.cragCap, 'terrain:cragCap');
  add(plan.cragMoss || [], shapes.cragSnow, M.cragMoss, 'terrain:cragMoss'); // mossy tops (the cap faces take ramp2)
  add(plan.boulder, shapes.boulder, M.boulder, 'terrain:boulder');
  add(plan.mossy, shapes.mossy, M.mossy, 'terrain:mossy');
  add(plan.flatStone, shapes.flatStone, M.boulder, 'terrain:flatStone', { castShadow: false });
  const peb = new THREE.Group();
  peb.name = 'terrain:pebbles';
  for (let i = 0; i < shapes.pebble.length; i++) {
    const items = plan.pebble.filter((it) => it.shape % shapes.pebble.length === i);
    if (items.length) peb.add(instances(shapes.pebble[i], M.pebble, items, { name: `terrain:pebble${i}`, castShadow: false }));
  }
  g.add(peb);
  return { group: g, pebbles: peb };
}
