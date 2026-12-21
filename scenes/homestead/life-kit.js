import * as THREE from 'three';
import { makeMaterial, U } from '../../engine/material.js';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { Particles } from '../../engine/particles.js';
import { blob } from '../../engine/geo.js';
import { groundFor } from '../../engine/ground.js';

// Shared kit for the life module: colour ramps, creature part sets (instanced meshes refilled every
// frame), a tiny bone rig, pixel dots, and the time / weather / season gates every creature follows.
//
// Every creature is assembled from scaled primitives (ellipsoids, boxes, a lumpy wool blob). All the
// parts that share a colour ramp and a primitive go into one InstancedMesh per group (farm, pond,
// meadow...), so the whole menagerie costs a couple of dozen draw calls and no per-frame allocations.

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
/** shortest signed angle from a to b */
export const angDiff = (a, b) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
/** turn angle a towards b by at most step */
export const turnTo = (a, b, step) => {
  const d = angDiff(a, b);
  return a + (Math.abs(d) <= step ? d : Math.sign(d) * step);
};
export const headingTo = (dx, dz) => Math.atan2(dx, dz);

// ---------------------------------------------------------------------------------------------
// colour ramps (dark + cool to light + warm). Only life.* names: the core ramps belong to everyone.

let rampsDone = false;
export function defineLifeRamps() {
  if (rampsDone) return;
  rampsDone = true;
  // round B (Nov 6): creatures are volumes, cream and tan on top falling to a blue-slate underside like the
  // references, with ramp tops set under the composite's tone curve (white lands at about lum 0.75)
  defineRamp('life.henWhite', ['#4c5764', '#69747e', '#8f9594', '#bcb8a3', '#dcd2b6', '#f0e7cc']);
  defineRamp('life.henBrown', ['#45291f', '#6b3d26', '#91572f', '#b5763f', '#cf975c', '#e2b67f']);
  defineRamp('life.gold', ['#4a2a12', '#7a4416', '#ad671e', '#d48e2c', '#ecb648', '#f8d472']);
  defineRamp('life.featherDark', ['#0e1214', '#142020', '#1a302c', '#244638', '#2f5c44', '#3e7252']);
  defineRamp('life.comb', ['#430e18', '#701820', '#a0242a', '#c93630', '#e45a44']);
  defineRamp('life.beak', ['#5e3a12', '#8f5c16', '#c08620', '#e2ae36', '#f6d266']);
  // fleece: one volume from a blue-slate underside through grey-teal sides to a cream top (the lit top lands
  // near #c8bd9c after the tone curve; the reference's is #d4c8a5)
  defineRamp('life.wool', ['#3a4c4c', '#44595a', '#4e6466', '#5d7170', '#86907f', '#b9b599', '#d8cfb0', '#f0e8c9']);
  defineRamp('life.sheepFace', ['#262e34', '#313b41', '#404b51', '#525e63', '#677372']);
  defineRamp('life.duckBrown', ['#2a1d16', '#45301f', '#684a2e', '#8c673f', '#ad8656', '#c9a673']);
  defineRamp('life.duckGreen', ['#0a1a18', '#0f2b24', '#164232', '#215c40', '#30784e', '#46925c']);
  defineRamp('life.duckGrey', ['#363844', '#53555e', '#747476', '#96938c', '#b5b0a2', '#cfc9b8']);
  defineRamp('life.duckling', ['#4c4226', '#6b5e36', '#8b7b46', '#a99558', '#c1ac6c', '#d4c184']); // muted straw
  defineRamp('life.fox', ['#2c150f', '#55220f', '#893714', '#b9561f', '#da7a32', '#eea052']);
  defineRamp('life.owl', ['#3b2e28', '#5a4535', '#7d6249', '#a0835f', '#c2a67c', '#dcc59c']);
  defineRamp('life.owlEye', ['#7a5410', '#c48c1c', '#f0c234', '#fff294']);
  defineRamp('life.frog', ['#1a3420', '#28502a', '#3b6e30', '#55903a', '#76ae46', '#9ec85c']);
  defineRamp('life.frogSac', ['#55663a', '#83955a', '#b2c07e', '#dbe4ac']);
  defineRamp('life.fish', ['#28333a', '#435659', '#667b79', '#8fa29a', '#b9c6ba', '#e2eadb']);
  defineRamp('life.crow', ['#0f1018', '#1a1d29', '#272c3c', '#363e55', '#4d5a78']);
  defineRamp('life.sparrow', ['#2b1f18', '#493323', '#6c4f33', '#8f6f48', '#b08f63', '#cdb084']);
  defineRamp('life.robin', ['#56200f', '#883616', '#bd5522', '#dc7731', '#f09a4c']);
  defineRamp('life.swallow', ['#10131d', '#1a1f2d', '#262d40', '#343d54', '#465170']);
  // round C: the flock over the mountain was the brightest thing in the summit frames; the top tones are cooler
  // and lower, so the lit wings stay at or under the snow (about lum 0.7, under the tone curve's white #cfd6c8)
  defineRamp('life.dove', ['#4a5262', '#6a7381', '#8c949d', '#aab2b3', '#c3cac4', '#d3d9cf']);
  // additive light: dim speck, two olive-lime halo adds (on the night ground they land near the reference's
  // #677646 / #798359), and a pale cool core
  defineRamp('life.firefly', ['#2c4018', '#535c2e', '#68723c', '#dceaec']);
  // the dark teal shadow a bird on the water sits in (the reference's duck: #1b4446 / #234246 under it)
  defineRamp('life.waterShadow', ['#1f3f41', '#24484a', '#2b5153']);
  defineRamp('life.lily', {
    spring: ['#1a3420', '#25492a', '#336433', '#46803b', '#5f9a45', '#80b455'],
    summer: ['#1a3420', '#25492a', '#336433', '#46803b', '#5f9a45', '#7eb253'],
    autumn: ['#2e2a18', '#4a4020', '#6a5a26', '#8a742e', '#a88c3a', '#c4a64c'],
    winter: ['#2e2a18', '#4a4020', '#6a5a26', '#8a742e', '#a88c3a', '#c4a64c'],
  });
}

// ---------------------------------------------------------------------------------------------
// materials (cached by options inside makeMaterial)

// Creatures are soft shapes: outline weight under 0.8, so the composite drops the line on their sunlit rims and
// keeps it on the shaded side. A little wrap rounds the light over each body (lit top, darker underside).
const MAT = {
  base: { grain: 0.32, sunK: 0.56, skyK: 0.2, wrap: 0.2, snow: 0, wet: 0.35, outline: 0.74, ditherW: 0.2 },
  'life.henWhite': { grain: 0.26, lift: 0.0, wrap: 0.34, skyK: 0.22, speckle: 0.7 },
  'life.henBrown': { grain: 0.36, mottle: 0.3, mottleScale: 9, wrap: 0.3 },
  'life.gold': { grain: 0.35 },
  'life.featherDark': { grain: 0.3, lift: 0.02 },
  'life.comb': { grain: 0.2, lift: 0.04 },
  'life.beak': { grain: 0.2, lift: 0.02 },
  // one big lit volume: a wide wrap so the cream spreads over the top and the upper left, the blue-slate under
  // the sky term carries most of it (lit top, slate underside, like the reference's sheep), the sun adds the
  // upper-left highlight
  'life.wool': { grain: 0.3, mottle: 0.5, mottleScale: 4.2, lift: 0.0, sunK: 0.42, skyK: 0.48, wrap: 0.3, speckle: 0.6, ditherW: 0.26 },
  'life.sheepFace': { grain: 0.2, wrap: 0.25, skyK: 0.3, speckle: 0.5 },
  'life.duckBrown': { grain: 0.45, mottle: 0.4, mottleScale: 11 },
  'life.duckGreen': { grain: 0.3, lift: 0.02 },
  'life.duckGrey': { grain: 0.35 },
  'life.duckling': { grain: 0.34, lift: 0.0, wrap: 0.3 },
  'life.fox': { grain: 0.35 },
  'life.owl': { grain: 0.5, mottle: 0.45, mottleScale: 10 },
  'life.owlEye': { grain: 0, lift: 0.3, emissive: [2.4, 1.7, 0.42], emissiveDay: 0.0, emissiveNight: 1, glow: 0.3, outline: 0, shadowRecv: 0, sunK: 0.2 },
  'life.frog': { grain: 0.35, lift: 0.02 },
  'life.frogSac': { grain: 0.2, lift: 0.08 },
  'life.fish': { grain: 0.3, lift: 0.06, sunK: 0.65 },
  'life.crow': { grain: 0.3, lift: 0.03 },
  'life.sparrow': { grain: 0.4 },
  'life.robin': { grain: 0.25, lift: 0.03 },
  'life.swallow': { grain: 0.2, lift: 0.04 },
  'life.dove': { grain: 0.25, lift: 0.02, sunK: 0.6, skyK: 0.3, speckle: 0.6 },
  'life.lily': { grain: 0.45, mottle: 0.35, mottleScale: 6, outline: 0, sunK: 0.5, skyK: 0.3, lift: 0.04 },
  // flat and unlit, flagged as water (outline -1) so the composite treats it like the pond around it
  'life.waterShadow': { grain: 0, mottle: 0, sunK: 0, skyK: 0, wrap: 0, lift: 0.5, outline: -1, speckle: 0, shadowRecv: 0, wet: 0, ditherW: 0 },
};
export function lifeMaterial(ramp) {
  return makeMaterial({ ramp, ...MAT.base, ...(MAT[ramp] || {}) });
}

// ---------------------------------------------------------------------------------------------
// primitives (unit sized: ellipsoids are radius 1, boxes 1 x 1 x 1, centred on the origin)

const PRIM = {};
export function prim(name) {
  if (PRIM[name]) return PRIM[name];
  let g;
  if (name === 'ell') g = new THREE.IcosahedronGeometry(1, 1);
  else if (name === 'ball') g = new THREE.IcosahedronGeometry(1, 2);
  else if (name === 'box') g = new THREE.BoxGeometry(1, 1, 1);
  else if (name === 'wool') g = blob(1, { detail: 2, lump: 0.11, seed: 5 });
  else if (name === 'tuft') g = blob(1, { detail: 1, lump: 0.2, seed: 11 });
  else if (name === 'pad') g = new THREE.CircleGeometry(1, 16, 0.45, TAU * 0.87).rotateX(-Math.PI / 2); // lily pad with a notch
  else if (name === 'disc') g = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
  else if (name === 'wing') {
    // a flat tapered wing plate, root at x = 0, tip at x = 1, chord along z
    const s = new THREE.Shape();
    s.moveTo(0, -0.45);
    s.lineTo(0.55, -0.42);
    s.lineTo(1.0, -0.05);
    s.lineTo(0.62, 0.3);
    s.lineTo(0, 0.5);
    s.lineTo(0, -0.45);
    g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false });
    g.translate(0, 0, -0.06);
    g.rotateX(-Math.PI / 2); // plate lies in the xz plane
  } else throw new Error(`life: unknown primitive ${name}`);
  g.computeBoundingSphere();
  PRIM[name] = g;
  return g;
}

// ---------------------------------------------------------------------------------------------
// PartSet: one InstancedMesh, refilled every frame (begin / push / end)

const _v = new THREE.Vector3();

export class PartSet {
  constructor(scene, geom, material, cap, { shadow = true, name = 'life', color = false } = {}) {
    const m = new THREE.InstancedMesh(geom, material, cap);
    m.name = name;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (color) {
      const a = new Float32Array(cap * 3);
      for (let i = 0; i < cap; i++) a[i * 3] = 0.5;
      m.instanceColor = new THREE.InstancedBufferAttribute(a, 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    m.count = 0;
    m.visible = false;
    m.frustumCulled = true;
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    if (shadow) m.layers.enable(LAYER_SHADOW);
    scene.add(m);
    this.mesh = m;
    this.cap = cap;
    this.n = 0;
    this.color = color;
    this.gr = geom.boundingSphere ? geom.boundingSphere.radius : 1;
    this.min = new THREE.Vector3();
    this.max = new THREE.Vector3();
    this.maxS = 0;
    this.overflow = false;
  }
  begin() {
    this.n = 0;
    this.min.set(1e9, 1e9, 1e9);
    this.max.set(-1e9, -1e9, -1e9);
    this.maxS = 0;
  }
  push(mat, light = 0, blend = 0) {
    if (this.n >= this.cap) {
      this.overflow = true;
      return;
    }
    const e = mat.elements;
    const a = this.mesh.instanceMatrix.array;
    const o = this.n * 16;
    for (let k = 0; k < 16; k++) a[o + k] = e[k];
    const x = e[12], y = e[13], z = e[14];
    if (x < this.min.x) this.min.x = x;
    if (y < this.min.y) this.min.y = y;
    if (z < this.min.z) this.min.z = z;
    if (x > this.max.x) this.max.x = x;
    if (y > this.max.y) this.max.y = y;
    if (z > this.max.z) this.max.z = z;
    const s = Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
    if (s > this.maxS) this.maxS = s;
    if (this.color) {
      const c = this.mesh.instanceColor.array;
      c[this.n * 3] = 0.5 + light;
      c[this.n * 3 + 1] = blend;
    }
    this.n++;
  }
  end() {
    const m = this.mesh;
    m.count = this.n;
    m.visible = this.n > 0;
    if (!this.n) return;
    const im = m.instanceMatrix;
    im.clearUpdateRanges();
    im.addUpdateRange(0, this.n * 16);
    im.needsUpdate = true;
    if (this.color) {
      const ic = m.instanceColor;
      ic.clearUpdateRanges();
      ic.addUpdateRange(0, this.n * 3);
      ic.needsUpdate = true;
    }
    const bs = m.boundingSphere;
    bs.center.addVectors(this.min, this.max).multiplyScalar(0.5);
    bs.radius = _v.subVectors(this.max, this.min).length() * 0.5 + Math.sqrt(this.maxS) * this.gr + 0.05;
  }
}

/**
 * Part sets per (group, material, primitive), created on first use. One group = one place on the
 * island (so off-screen groups are culled). Two ramps can share one material (ramp + ramp2, picked per
 * instance), which halves the draw calls: PAIRS lists which ramps travel together in each group.
 * Small creatures do not cast shadow-map shadows (the engine's depth bias skips anything under
 * ~0.6 m anyway); they get contact shadows instead.
 */
const PAIRS = {
  farm: [['life.henWhite', 'life.henBrown'], ['life.gold', 'life.featherDark'], ['life.comb', 'life.beak']],
  birds: [['life.sparrow', 'life.robin']],
  pond: [['life.duckBrown', 'life.henBrown'], ['life.duckGrey', 'life.duckling'], ['life.duckGreen', 'life.featherDark'], ['life.beak', 'life.henWhite'], ['life.frog', 'life.frogSac'], ['life.fish', 'life.fish'], ['life.waterShadow', 'life.waterShadow']],
  meadow: [['life.wool', 'life.wool'], ['life.sheepFace', 'life.sheepFace']],
  woods: [['life.fox', 'life.henWhite'], ['life.sheepFace', 'life.fox']],
  oak: [['life.owl', 'life.henWhite'], ['life.beak', 'life.owl']],
  garden: [['life.crow', 'life.featherDark']],
  sky: [['life.dove', 'life.swallow']],
};
const GROUP_SHADOW = { meadow: true, woods: true };

export class SetBank {
  constructor(scene) {
    this.scene = scene;
    this.sets = new Map();
    this.list = [];
  }
  /** { set, blend } for a ramp in a group: blend 1 picks the pair's second ramp */
  ref(group, ramp, primName = 'ell', { cap = 192 } = {}) {
    const pair = (PAIRS[group] || []).find((p) => p[0] === ramp || p[1] === ramp) || [ramp, ramp];
    const blend = pair[0] !== pair[1] && pair[1] === ramp ? 1 : 0;
    const key = `${group}|${pair[0]}|${pair[1]}|${primName}`;
    let s = this.sets.get(key);
    if (!s) {
      const mat = makeMaterial({ ramp: pair[0], ramp2: pair[1], ...MAT.base, ...(MAT[pair[0]] || {}) });
      s = new PartSet(this.scene, prim(primName), mat, cap, { shadow: !!GROUP_SHADOW[group], name: `life:${group}:${pair[0].replace('life.', '')}+${pair[1].replace('life.', '')}:${primName}`, color: true });
      this.sets.set(key, s);
      this.list.push(s);
    }
    return { set: s, blend, group, ramp };
  }
  /** a set with its own material (emissive eyes etc.) */
  own(group, name, material, primName = 'ell', { cap = 16 } = {}) {
    const key = `${group}|own:${name}|${primName}`;
    let s = this.sets.get(key);
    if (!s) {
      s = new PartSet(this.scene, prim(primName), material, cap, { shadow: false, name: `life:${group}:${name}:${primName}`, color: true });
      this.sets.set(key, s);
      this.list.push(s);
    }
    return { set: s, blend: 0, group, ramp: name };
  }
  begin() {
    for (const s of this.list) s.begin();
  }
  end() {
    for (const s of this.list) s.end();
  }
}

// ---------------------------------------------------------------------------------------------
// a tiny bone rig: bones rotate about pivots (rest-space points), parts hang off bones

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();

export class RigDef {
  constructor() {
    this.bones = [];
    this.parts = [];
    this.names = {};
    this.tags = {};
  }
  bone(name, parent, pivot = [0, 0, 0]) {
    const i = this.bones.length;
    this.bones.push({ name, parent: parent ? this.names[parent] : -1, px: pivot[0], py: pivot[1], pz: pivot[2] });
    this.names[name] = i;
    return i;
  }
  /**
   * part on a bone: ref ({ set, blend } from SetBank.ref, or a PartSet), centre p, size s (half extents
   * for ellipsoids, full size for boxes), rotation r (YXZ), optional tag, light (tone shift)
   */
  part(bone, ref, p, s, r = [0, 0, 0], tag = null, light = 0) {
    if (this.names[bone] === undefined) throw new Error(`life rig: no bone ${bone}`);
    _e.set(r[0], r[1], r[2]);
    _q.setFromEuler(_e);
    const local = new THREE.Matrix4().compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
    const k = this.parts.length;
    const set = ref.set || ref;
    this.parts.push({ bone: this.names[bone], set, local, blend: ref.blend || 0, light });
    if (tag) (this.tags[tag] ||= []).push(k);
    return k;
  }
}

export class Pose {
  constructor(def) {
    this.def = def;
    const n = def.bones.length;
    this.rx = new Float32Array(n);
    this.ry = new Float32Array(n);
    this.rz = new Float32Array(n);
    this.ox = new Float32Array(n);
    this.oy = new Float32Array(n);
    this.oz = new Float32Array(n);
    this.sx = new Float32Array(n).fill(1);
    this.sy = new Float32Array(n).fill(1);
    this.sz = new Float32Array(n).fill(1);
    this.mats = Array.from({ length: n }, () => new THREE.Matrix4());
    this.hide = new Uint8Array(def.parts.length);
    this.root = new THREE.Matrix4();
  }
  reset() {
    this.rx.fill(0);
    this.ry.fill(0);
    this.rz.fill(0);
    this.ox.fill(0);
    this.oy.fill(0);
    this.oz.fill(0);
    this.sx.fill(1);
    this.sy.fill(1);
    this.sz.fill(1);
  }
  b(name) {
    return this.def.names[name];
  }
  /** hide or show every part with a tag */
  show(tag, on) {
    const list = this.def.tags[tag];
    if (list) for (const k of list) this.hide[k] = on ? 0 : 1;
  }
  /** root transform: position, heading (about y, 0 = facing +z), pitch (+ nose down), roll, scale */
  setRoot(x, y, z, heading = 0, pitch = 0, roll = 0, scale = 1) {
    _e.set(pitch, heading, roll);
    _q.setFromEuler(_e);
    this.root.compose(_p.set(x, y, z), _q, _s.set(scale, scale, scale));
  }
  emit(light = 0, blend = 0) {
    const def = this.def;
    const B = def.bones;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      _e.set(this.rx[i], this.ry[i], this.rz[i]);
      _q.setFromEuler(_e);
      _m.compose(_p.set(0, 0, 0), _q, _s.set(this.sx[i], this.sy[i], this.sz[i]));
      const e = _m.elements;
      const px = b.px, py = b.py, pz = b.pz;
      e[12] = px + this.ox[i] - (e[0] * px + e[4] * py + e[8] * pz);
      e[13] = py + this.oy[i] - (e[1] * px + e[5] * py + e[9] * pz);
      e[14] = pz + this.oz[i] - (e[2] * px + e[6] * py + e[10] * pz);
      this.mats[i].multiplyMatrices(b.parent >= 0 ? this.mats[b.parent] : this.root, _m);
    }
    const P = def.parts;
    for (let k = 0; k < P.length; k++) {
      if (this.hide[k]) continue;
      const p = P[k];
      _m2.multiplyMatrices(this.mats[p.bone], p.local);
      p.set.push(_m2, light + p.light, Math.max(blend, p.blend));
    }
  }
}

// ---------------------------------------------------------------------------------------------
// pixel dots drawn fresh every frame (bees, butterflies, dragonflies): wraps the engine particles

export class Dots {
  constructor(scene, cap, { lit = 1, name = 'life:dots' } = {}) {
    this.p = new Particles({ capacity: cap, lit, name });
    scene.add(this.p.points);
    this.cap = cap;
    this.n = 0;
  }
  begin() {
    this.n = 0;
  }
  /** add one dot. c = linear [r, g, b]; shape 0 square, 1 streak, 2 sparkle, 3 dot */
  add(x, y, z, size, shape, c, glow = 0) {
    if (this.n >= this.cap) return;
    const p = this.p;
    const i = this.n++;
    p.x[i] = x;
    p.y[i] = y;
    p.z[i] = z;
    p.size[i] = size;
    p.shape[i] = shape;
    p.glow[i] = glow;
    p.r[i] = c[0];
    p.g[i] = c[1];
    p.b[i] = c[2];
  }
  /**
   * a tiny screen-aligned pixel sprite at a world point: pts = [dx, dy, colourIndex, ...] in art pixels
   * (x right, y up on screen), cols = linear colours. rig gives the camera axes and the zoom.
   */
  sprite(x, y, z, pts, cols, rig) {
    const k = 1 / Math.max(1, rig.ppu);
    const r = rig.right, u = rig.up;
    for (let i = 0; i < pts.length; i += 3) {
      const dx = pts[i] * k, dy = pts[i + 1] * k;
      this.add(x + r.x * dx + u.x * dy, y + r.y * dx + u.y * dy, z + r.z * dx + u.z * dy, 1, 0, cols[pts[i + 2]]);
    }
  }
  end() {
    this.p.count = this.n;
    this.p.flush();
  }
}

export const lin = (hex) => hexToLinear(hex);

// ---------------------------------------------------------------------------------------------
// creature pools: soft dithered pool shadows on the ground (or water) under every creature, drawn by the
// engine's ground pools (engine/ground.js: one instanced multiply for the whole scene, the water flag and glow
// kept). Same per-frame API as life's old ContactShadows: begin(), add() per creature, end(). The engine's depth
// is 0.32 + 0.3 * sunAmt (life's own was 0.26 + 0.24), so each pool runs at 0.8 of full strength to match.
// Pools are made on first use, reused frame to frame, and the ones not used this frame collapse to nothing.
// solid and depth pick the engine pool's profile (see engine/ground.js; DeepPools below uses them).

export class PoolShadows {
  constructor(ctx, cap = 96, { strength = 0.8, lean = 0.1, solid = 0, depth = 1 } = {}) {
    this.ground = groundFor(ctx);
    this.world = ctx.world;
    this.cap = cap;
    this.k = strength;
    this.lean = lean;
    this.solid = solid;
    this.depth = depth;
    this.pools = [];
    this.n = 0;
    this.shown = 0;
    this.far = false; // set by life.js: zoomed far out, pools smaller than half a metre are skipped
  }
  begin() {
    this.n = 0;
  }
  /**
   * a pool of half size (rx across, rz along the heading h) metres under a creature standing at height y,
   * strength k (0..1); lean slides it away from the key light (metres, to the screen's lower right by day)
   */
  add(x, y, z, rx, rz, h = 0, k = 1, lean = this.lean) {
    if (k <= 0.01 || this.n >= this.cap || (this.far && rx < 0.5)) return;
    // k up to 1.25 reaches the engine's full depth (the sheep's deep pools)
    let p = this.pools[this.n];
    if (!p) {
      p = this.ground.add({ x, z, y, rx, rz, ry: h, strength: 0, lean, solid: this.solid, depth: this.depth });
      if (!p.alive) {
        this.cap = this.n; // the scene's pool budget is spent: stop asking
        return;
      }
      this.pools.push(p);
    }
    this.n++;
    p.rx = rx;
    p.rz = rz;
    p.lean = lean;
    // on open ground let the engine lift the pool to the highest of its extents (no sinking into slopes);
    // on a ramp, the water or a floor keep the creature's own height
    const g = this.world.heightAt(x, z);
    p.move(x, z, h, Math.abs(y - g) < 0.06 ? undefined : y, Math.min(1, clamp(k, 0, 1.25) * this.k));
  }
  end() {
    for (let i = this.n; i < this.shown; i++) {
      const p = this.pools[i];
      p.rx = 0;
      p.rz = 0;
      p.move(p.x, p.z, p.ry, p.y, 0);
    }
    this.shown = this.n;
  }
}

// ---------------------------------------------------------------------------------------------
// deep pools: the sheep's shadows (round C, judge Nov 7). The references put a solid dark pool under each sheep
// with a narrow dithered rim, darkest to the lower right. Since round D these are engine ground pools with the
// solid profile (engine/ground.js, in its single draw call): a flat cool-dark core out to 0.8 of the radius, then a
// 50 % and a 25 % ring, at depth 1.16 (a linear multiply of about 0.28 by day: the reference pool sits at about
// 0.42x the lit grass after the grade). Depth follows the light like every engine pool, never gone. Same API as
// PoolShadows: begin(), add(x, y, z, rx, rz, h, k, lean) per sheep, end().

export class DeepPools extends PoolShadows {
  constructor(ctx, cap = 16) {
    super(ctx, cap, { strength: 1, lean: 0, solid: 0.8, depth: 1.16 });
  }
}

// ---------------------------------------------------------------------------------------------
// conditions: what time of day / weather / season it is, eased the same way for every creature

export class Conditions {
  constructor(env) {
    this.env = env;
    this.hour = env.hour;
    this.lastHour = env.hour;
    this.jump = true; // first frame: place everything where it belongs
    this.lastWeather = env.weather;
    this.lastSeason = env.season;
    this.wet = 0;
    this.season = 1;
    this.update(0);
    this.jump = true;
  }
  update(dt) {
    const env = this.env;
    const h = env.hour;
    let dh = Math.abs(h - this.lastHour);
    if (dh > 12) dh = 24 - dh;
    // a normal day moves ~0.0003 h per step; anything big is a jump (HUD, URL, shots)
    this.jump = dh > 0.08 || (env.weather !== this.lastWeather && env.weights[env.weather] > 0.98) || (env.season !== this.lastSeason && Math.abs(env.seasonValue - env.season) < 1e-3);
    this.lastHour = h;
    this.lastWeather = env.weather;
    this.lastSeason = env.season;
    this.hour = h;
    const w = env.weights;
    this.rain = clamp(w.rain + w.storm);
    this.storm = w.storm;
    this.snowing = w.snow;
    this.fog = w.fog;
    this.cloudy = w.cloudy;
    /** shelter-worthy weather (rain, storm, snowfall), 0..1 eased */
    this.wet = clamp(this.rain + w.snow * 0.8);
    this.season = env.seasonIndex; // 0 spring .. 3 winter
    this.winter = env.seasonWeight(3) > 0.5;
    this.spring = this.season === 0;
    this.summer = this.season === 1;
    this.autumn = this.season === 2;
    this.night = h < 5.6 || h > 20.1;
    /** sunlight-ish 0..1 (0 at night, 1 by day) */
    this.day = smooth((h - 5.4) / 1.4) * (1 - smooth((h - 19.2) / 1.2));
    /** 0..1 how nice it is out for insects */
    this.fair = clamp(1 - this.rain * 1.3 - w.snow * 1.5 - w.fog * 0.6 - w.cloudy * 0.25);
  }
  /** hour inside [a, b) (wrapping past midnight) */
  between(a, b) {
    const h = this.hour;
    return a <= b ? h >= a && h < b : h >= a || h < b;
  }
}

// ---------------------------------------------------------------------------------------------
// helpers

/** find the first defined value along several possible paths in an object */
export function dig(obj, paths) {
  for (const p of paths) {
    let o = obj;
    for (const k of p.split('.')) {
      if (o == null) break;
      o = o[k];
    }
    if (o != null) return o;
  }
  return null;
}
/** [x, y, z] | {x, y, z} | Vector3 -> {x, y, z} or null */
export function asPoint(v) {
  if (!v) return null;
  if (Array.isArray(v)) return v.length >= 3 ? { x: v[0], y: v[1], z: v[2] } : { x: v[0], y: undefined, z: v[1] };
  if (typeof v.x === 'number' && typeof v.z === 'number') return { x: v.x, y: v.y, z: v.z };
  return null;
}

/** point in an oriented rectangle (site with x, z, w, d, ry), with margin m */
export function inRect(s, x, z, m = 0) {
  const c = Math.cos(-(s.ry || 0)), sn = Math.sin(-(s.ry || 0));
  const lx = (x - s.x) * c - (z - s.z) * sn;
  const lz = (x - s.x) * sn + (z - s.z) * c;
  return Math.abs(lx) < s.w / 2 + m && Math.abs(lz) < s.d / 2 + m;
}
/** random point inside an oriented rectangle, inset by m */
export function randInRect(rng, s, m = 0) {
  const lx = rng.float(-s.w / 2 + m, s.w / 2 - m);
  const lz = rng.float(-s.d / 2 + m, s.d / 2 - m);
  const c = Math.cos(s.ry || 0), sn = Math.sin(s.ry || 0);
  return [s.x + lx * c - lz * sn, s.z + lx * sn + lz * c];
}
/** local (lx, lz) of an oriented site -> world [x, z] */
export function siteToWorld(s, lx, lz) {
  const c = Math.cos(s.ry || 0), sn = Math.sin(s.ry || 0);
  return [s.x + lx * c - lz * sn, s.z + lx * sn + lz * c];
}

/** a cheap smooth 1-D noise (sum of sines) in -1..1, per seed */
export function wob(t, seed) {
  return Math.sin(t * 1.13 + seed * 1.7) * 0.5 + Math.sin(t * 2.31 + seed * 3.1) * 0.3 + Math.sin(t * 4.7 + seed * 5.3) * 0.2;
}

/** is a creature near the camera's view (cheap test so far-off things can idle) */
export function nearView(rig, x, z, margin = 10) {
  const r = (60 / Math.max(2, rig.ppu)) * 20 + margin; // rough view radius in metres
  return Math.abs(x - rig.target.x) < r && Math.abs(z - rig.target.z) < r * 1.6;
}

/**
 * Is a spot hidden behind a tree canopy from the usual camera (azimuth 45, 30 degrees up)?
 * Uses the flora module's tree list when present. Creatures prefer spots where they can be seen.
 */
export function makeViewTest(K) {
  const trees = Array.isArray(K.modules.flora?.trees) ? K.modules.flora.trees.filter((t) => typeof t.x === 'number' && typeof t.top === 'number') : [];
  const bushes = Array.isArray(K.modules.flora?.berryBushes) ? K.modules.flora.berryBushes : [];
  const v = [Math.sin(Math.PI / 4) * Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), Math.cos(Math.PI / 4) * Math.cos(Math.PI / 6)];
  // buildings as solid boxes { x, z, hw, hd, ry (layout convention), y0, y1 }
  const S = K.L.SITES;
  const B = K.modules.buildings?.anchors || {};
  const gy = (x, z) => K.L.height(x, z);
  const boxes = [];
  const cab = B.cabin || S.cabin;
  boxes.push({ x: cab.x, z: cab.z, hw: (cab.w || 7.6) / 2 + 0.4, hd: (cab.d || 5.6) / 2 + 0.4, ry: 0, y0: gy(cab.x, cab.z), y1: cab.ridgeY || gy(cab.x, cab.z) + 6.5 });
  // the coop: its size from its collider and its floor from the ramp top, when the buildings module gives them
  // (it grew 1.5x in round B), else the old sizes
  {
    let cw = 1.25, cd = 1.0, bd = 1.6;
    for (const c of K.world.colliders || []) {
      if (c.hw === undefined || c.hw * c.hd < 0.5) continue;
      const d = Math.hypot(c.x - S.coop.x, c.z - S.coop.z);
      if (d < bd) {
        bd = d;
        cw = c.hw + 0.1;
        cd = c.hd + 0.1;
      }
    }
    const g0 = gy(S.coop.x, S.coop.z);
    const top = B.coopDoor?.top?.y;
    const floor = typeof top === 'number' && top > g0 ? top : g0 + 0.55;
    boxes.push({ x: S.coop.x, z: S.coop.z, hw: cw, hd: cd, ry: S.coop.ry, y0: floor - 0.05, y1: floor + 2.2 });
  }
  // the shelter: its size from the buildings module when it gives one (judge, Nov 7: round C made it a 6.4 x 3.3 m
  // shed with bales at the east end, a 0.45 m roof overhang and a top about 3.7 m up; the old 5 x 3.4 x 2.8 m box let
  // night beds sit hidden behind it), else the old box
  {
    const sa = B.shelter, g0 = gy(S.shelter.x, S.shelter.z);
    if (sa?.size && Number.isFinite(sa.size.w) && Number.isFinite(sa.size.d)) {
      boxes.push({ x: sa.x ?? S.shelter.x, z: sa.z ?? S.shelter.z, hw: sa.size.w / 2 + 0.7, hd: sa.size.d / 2 + 0.45, ry: S.shelter.ry, y0: g0 + 0.1, y1: Number.isFinite(sa.size.top) ? sa.size.top : g0 + 3.7 });
    } else boxes.push({ x: S.shelter.x, z: S.shelter.z, hw: 2.5, hd: 1.7, ry: S.shelter.ry, y0: g0 + 0.1, y1: g0 + 2.8 });
  }
  boxes.push({ x: S.windmill.x, z: S.windmill.z, hw: 2.6, hd: 2.6, ry: S.windmill.ry, y0: gy(S.windmill.x, S.windmill.z), y1: gy(S.windmill.x, S.windmill.z) + 9 });
  const rayBox = (qx, qy, qz, b) => {
    const c = Math.cos(-(b.ry || 0)), sn = Math.sin(-(b.ry || 0));
    const ox = (qx - b.x) * c - (qz - b.z) * sn, oz = (qx - b.x) * sn + (qz - b.z) * c;
    const dx = v[0] * c - v[2] * sn, dz = v[0] * sn + v[2] * c;
    let t0 = 0, t1 = 400;
    for (const [o, d, lo, hi] of [[ox, dx, -b.hw, b.hw], [qy, v[1], b.y0, b.y1], [oz, dz, -b.hd, b.hd]]) {
      if (Math.abs(d) < 1e-6) {
        if (o < lo || o > hi) return false;
        continue;
      }
      let a = (lo - o) / d, e = (hi - o) / d;
      if (a > e) [a, e] = [e, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, e);
      if (t0 > t1) return false;
    }
    return true;
  };
  return {
    trees,
    boxes,
    /** true if (x, z) at height y (+ h) is behind a canopy, seen from the default camera */
    hidden(x, y, z, h = 0.4) {
      const qy = y + h * 0.6;
      for (const b of boxes) if (Math.abs(b.x - x) < 30 && Math.abs(b.z - z) < 30 && rayBox(x, qy, z, b)) return true;
      for (const t of trees) {
        const r = (t.r || 3) * 0.92;
        const cy = t.top - r * 0.95; // canopy centre
        // quick reject: the canopy only hides ground on the far side (north-west) of it
        const dx = t.x - x, dz = t.z - z;
        if (dx * dx + dz * dz > (r + (cy - y) * 2.2) ** 2 + 4) continue;
        // closest approach of the ray q + s v to the canopy centre
        const wx = t.x - x, wy = cy - qy, wz = t.z - z;
        const s = wx * v[0] + wy * v[1] + wz * v[2];
        if (s <= 0) continue;
        const px = wx - v[0] * s, py = wy - v[1] * s, pz = wz - v[2] * s;
        if (px * px + py * py + pz * pz < r * r) return true;
        // the trunk too (a dark column that would cut through a sheep)
        const tr = 0.45;
        const sx = x + v[0] * ((t.y + 1.2 - qy) / v[1]), sz = z + v[2] * ((t.y + 1.2 - qy) / v[1]);
        if ((t.y + 1.2 - qy) > 0 && Math.hypot(sx - t.x, sz - t.z) < tr) return true;
      }
      return false;
    },
    /** inside (or touching) a bush */
    inBush(x, z, m = 0.5) {
      for (const b of bushes) if (Math.hypot(b.x - x, b.z - z) < (b.r || 0.7) + m) return true;
      return false;
    },
  };
}
