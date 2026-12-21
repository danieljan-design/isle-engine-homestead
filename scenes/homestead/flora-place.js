import * as THREE from 'three';
import { instances } from '../../engine/geo.js';
import { Rng, smoothstep, clamp } from '../../engine/noise.js';
export { GroundMask } from './flora-mask.js';

// Placement helpers for the flora module: a ground mask sampled once on a grid (so scattering
// tens of thousands of tufts never calls the slow layout queries per point), jittered-grid
// scattering, and an instancing batch that splits big sets into regions so off-screen parts cull.

/**
 * Even scatter with a minimum distance, covering every accepted region (unlike a grown Poisson disk,
 * which can miss small separate patches): a jittered grid of candidates in random order, each kept
 * if accept(x, z) and nothing kept is closer than r. Returns [[x, z], ...].
 */
export function spread({ x0, z0, x1, z1, r, rng, accept, cell = r * 0.7 }) {
  const cand = [];
  for (let z = z0; z < z1; z += cell) for (let x = x0; x < x1; x += cell) cand.push([x + rng.float(0, cell), z + rng.float(0, cell)]);
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const t = cand[i]; cand[i] = cand[j]; cand[j] = t;
  }
  const g = r;
  const gw = Math.ceil((x1 - x0) / g) + 1;
  const grid = new Map();
  const out = [];
  for (const [x, z] of cand) {
    const gx = Math.floor((x - x0) / g), gz = Math.floor((z - z0) / g);
    let near = false;
    for (let j = gz - 1; j <= gz + 1 && !near; j++) for (let i = gx - 1; i <= gx + 1 && !near; i++) {
      const list = grid.get(j * gw + i);
      if (list) for (const [px, pz] of list) if ((px - x) ** 2 + (pz - z) ** 2 < r * r) { near = true; break; }
    }
    if (near || !accept(x, z)) continue;
    const k = gz * gw + gx;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push([x, z]);
    out.push([x, z]);
  }
  return out;
}

/** Jittered grid scatter over the bounds: calls fn(x, z, rng) for each candidate. */
export function jitterGrid(B, cell, seed, fn) {
  const rng = new Rng(seed);
  for (let z = B.z0; z < B.z1; z += cell) {
    for (let x = B.x0; x < B.x1; x += cell) fn(x + rng.float(0, cell), z + rng.float(0, cell), rng);
  }
}

/**
 * Collects instances per (geometry, material) and region, then builds InstancedMeshes.
 * add(geom, material, item, { castShadow, region }).
 */
export class Batch {
  constructor(name, regionSize = 40) {
    this.name = name;
    this.regionSize = regionSize;
    this.sets = new Map();
    this.meshes = [];
  }
  add(geom, mat, item, opts = {}) {
    const rs = opts.regionSize ?? this.regionSize;
    const rk = rs > 0 ? `${Math.floor((item.x + 200) / rs)},${Math.floor((item.z + 200) / rs)}` : 'all';
    const key = `${geom.uuid}|${mat.uuid}|${rk}|${opts.castShadow === false ? 0 : 1}|${opts.tag || ''}`;
    let s = this.sets.get(key);
    if (!s) {
      s = { geom, mat, items: [], castShadow: opts.castShadow !== false, tag: opts.tag || '' };
      this.sets.set(key, s);
    }
    s.items.push(item);
  }
  /** before build: leave out the items with one of these tags whose (x, z) passes test, except those in keep */
  drop(tags, test, keep = null) {
    let n = 0;
    for (const s of this.sets.values()) {
      if (!tags.includes(s.tag)) continue;
      const before = s.items.length;
      s.items = s.items.filter((it) => keep?.has(it) || !test(it.x, it.z));
      n += before - s.items.length;
    }
    return n;
  }
  build(scene) {
    for (const s of this.sets.values()) {
      if (!s.items.length) continue;
      const m = instances(s.geom, s.mat, s.items, { castShadow: s.castShadow, name: `flora:${this.name}${s.tag ? ':' + s.tag : ''}` });
      m.userData.floraTag = s.tag;
      scene.add(m);
      this.meshes.push(m);
    }
    return this.meshes;
  }
  byTag(tag) {
    return this.meshes.filter((m) => m.userData.floraTag === tag);
  }
  get count() {
    let n = 0;
    for (const s of this.sets.values()) n += s.items.length;
    return n;
  }
}

/** lowest ground under a disc (so trunks on slopes sink in on the downhill side) */
export function baseHeight(H, x, z, r) {
  let h = H(x, z);
  for (let a = 0; a < 6; a++) h = Math.min(h, H(x + Math.cos(a) * r, z + Math.sin(a) * r));
  return h;
}

export { smoothstep, clamp, THREE };
