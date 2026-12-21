import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { defineRamp } from '../../engine/palette.js';
import { Builder, merge, instances } from '../../engine/geo.js';

// Props: colour ramps, materials and small helpers shared by the props-*.js builders.
// Every ramp here is prefixed 'props.'; core ramps (wood, bark, stone, metal...) are reused, never redefined.

let defined = false;
export function defineRamps() {
  if (defined) return;
  defined = true;
  // weathered warm brown wood: fences, rails, signposts, laundry posts (round B: warmer, no near-black)
  defineRamp('props.weathered', ['#2e2420', '#3e2c24', '#55392a', '#6e4c34', '#86603f', '#9a7048']);
  // raised-bed boards: darker chunky planks with a lit rim (the rim is the ramp's top tones)
  defineRamp('props.bedBoard', ['#2e2320', '#3d2a22', '#54382a', '#6c4a33', '#85603f', '#a07450']);
  // crop foliage (vines, tomatoes, beans, carrot tops): browns in autumn, dull in winter
  defineRamp('props.leaf', {
    spring: ['#18301f', '#22462a', '#2f6233', '#45803a', '#649f43', '#8dbf58'],
    summer: ['#132820', '#1b3b28', '#27522e', '#366b34', '#4d863c', '#6fa24a'],
    autumn: ['#2c2318', '#45351c', '#614f24', '#7d692d', '#9a8337', '#b59d4a'],
    winter: ['#1d2526', '#293530', '#38483e', '#4a5c4c', '#61725d', '#7b8a72'],
  });
  // young leaves: lettuce, seedlings, herbs
  defineRamp('props.leafLight', {
    spring: ['#203c1d', '#305626', '#47752d', '#629535', '#85b545', '#aed264'],
    summer: ['#1e361c', '#2d4f24', '#426c2b', '#5b8a33', '#7ba941', '#a1c75a'],
    autumn: ['#2a361c', '#3e4e24', '#58692c', '#738535', '#91a043', '#b0ba5e'],
    winter: ['#263628', '#364c34', '#4a6640', '#61804e', '#7d9a62', '#9db27e'],
  });
  // blue-green brassicas: cabbage, kale, onion tops (kale purples a little in winter)
  defineRamp('props.cabbage', {
    spring: ['#162530', '#1e393f', '#2a514e', '#3b6a5c', '#54866b', '#77a27d'],
    summer: ['#152430', '#1d383e', '#29504d', '#3a695b', '#53856a', '#76a17c'],
    autumn: ['#18252c', '#21383a', '#2e4f48', '#406755', '#5a8264', '#7c9c74'],
    winter: ['#1d2134', '#2a2f46', '#3c4356', '#525c66', '#6c787a', '#8c968e'],
  });
  defineRamp('props.orange', ['#3b190f', '#652b14', '#91421a', '#ba5e22', '#da812e', '#eca448']);
  defineRamp('props.red', ['#32111a', '#541a20', '#7c2626', '#a6352c', '#c74e36', '#dc7048']);
  defineRamp('props.squash', ['#47381b', '#6b5625', '#91762e', '#b5973d', '#d1b556', '#e6cf7c']);
  defineRamp('props.straw', ['#3a2e1b', '#5a4a26', '#7d6a35', '#9f8845', '#bba45c', '#d2bf80']);
  defineRamp('props.burlap', ['#332820', '#4f3f2e', '#6e583f', '#8c7351', '#a98d65', '#c2a77b']);
  defineRamp('props.indigo', ['#161b29', '#212a3f', '#2e3c57', '#41526f', '#596b87', '#7788a1']);
  defineRamp('props.brass', ['#2d1f0e', '#503914', '#78561d', '#a07829', '#c69d3f', '#e6c669']);
  // lantern glass: a dim warm pane by day, the emissive lights it at night
  defineRamp('props.glass', ['#29211f', '#493929', '#785e33', '#ad8843', '#d6b05e', '#ecd38a']);
  defineRamp('props.ember', ['#29120e', '#5a1c10', '#9b3314', '#dd5f1c', '#ff9f40']);
  defineRamp('props.char', ['#121012', '#1b1718', '#28201f', '#372c27', '#483b32']);
  defineRamp('props.terracotta', ['#37190f', '#592a1e', '#7c3b28', '#a05132', '#bc6b42', '#d38a5b']);
  defineRamp('props.linen', ['#5c584e', '#807a6a', '#a69e88', '#c9c1a6', '#e2dac0', '#f3eedb']);
  defineRamp('props.sage', ['#1b2521', '#27362d', '#374b3b', '#4b624b', '#63785d', '#7f8e71']);
  defineRamp('props.bloom', {
    spring: ['#561f3e', '#863360', '#b85286', '#de84ac'],
    summer: ['#58171f', '#922739', '#cc4347', '#ec7b61'],
    autumn: ['#582911', '#8c4314', '#be651e', '#de9339'],
    winter: ['#3c2f2f', '#54433d', '#6c594d', '#84715d'],
  });
  defineRamp('props.bloom2', {
    spring: ['#78798b', '#aaadbd', '#d8dae4', '#f8f9fe'],
    summer: ['#78591e', '#b6882a', '#e6bc3e', '#f9e079'],
    autumn: ['#683914', '#98591c', '#c6812a', '#e4a747'],
    winter: ['#484443', '#605a54', '#7a746a', '#948e80'],
  });
  defineRamp('props.bloom3', {
    spring: ['#2d2958', '#454288', '#6967b6', '#9b9bde'],
    summer: ['#2d2958', '#454288', '#6967b6', '#9b9bde'],
    autumn: ['#39233f', '#59335f', '#7f4f89', '#a777af'],
    winter: ['#39353f', '#4d4953', '#656169', '#7d797f'],
  });
  defineRamp('props.rope', ['#32281e', '#4e402f', '#6d5b43', '#8d795b', '#aa9775']);
  defineRamp('props.zinc', ['#22272f', '#353c46', '#4e5761', '#6b757f', '#8d969d', '#b1b8bb']);
  defineRamp('props.ceramic', ['#253349', '#394d69', '#556f8d', '#7f97b1', '#b3c3d3', '#e1e7ed']);
}

let mats = null;
/** All prop materials (cached; identical option objects share one material). */
export function propMats() {
  if (mats) return mats;
  defineRamps();
  const em = (ramp, emissive, extra = {}) => makeMaterial({ ramp, grain: 0.15, emissive, snow: 0, wet: 0, ...extra });
  mats = {
    // ---- wood ----
    // separate planks with a per-vertex tone each (dock, bridge, bench slats)
    plank: makeVaryingMaterial({ ramp: 'wood', grain: 0.4, sunK: 0.5, skyK: 0.22 }),
    // boards drawn by the planks pattern (bed sides, crates, trough); object space
    board: makeMaterial({ ramp: 'wood', grain: 0.35, pattern: 'planks', patternSize: [2.6, 0.14] }),
    crate: makeMaterial({ ramp: 'woodLight', grain: 0.35, pattern: 'planks', patternSize: [1.6, 0.11] }),
    staves: makeMaterial({ ramp: 'wood', grain: 0.4, pattern: 'streaks', patternSize: [0.2, 1.2], patternAmt: 0.55 }),
    weathered: makeMaterial({ ramp: 'props.weathered', grain: 0.45, pattern: 'streaks', patternSize: [0.3, 1.0], patternAmt: 0.3 }),
    post: makeMaterial({ ramp: 'woodDark', grain: 0.3 }),
    lightWood: makeMaterial({ ramp: 'woodLight', grain: 0.4 }),
    bark: makeMaterial({ ramp: 'bark', grain: 0.5, pattern: 'streaks', patternSize: [0.2, 0.8], patternAmt: 0.6 }),
    endGrain: makeVaryingMaterial({ ramp: 'woodLight', grain: 0.55, mottle: 0.4, mottleScale: 9 }),
    char: makeMaterial({ ramp: 'props.char', grain: 0.6, snow: 0.6 }),
    ash: makeMaterial({ ramp: 'rock', grain: 0.8, lift: -0.32, outline: 0.3, snow: 0.5, lampK: 0.45 }),
    // ---- garden ----
    soil: makeMaterial({ ramp: 'soil', grain: 0.85, mottle: 0.35, mottleScale: 2.4, outline: 0.35, sunK: 0.42, skyK: 0.24, lift: -0.02 }),
    leaf: makeVaryingMaterial({ ramp: 'props.leaf', grain: 0.55, wrap: 0.25, sunK: 0.55, skyK: 0.2, wind: 0.05, windHeight: 0.9, ditherW: 0.16 }),
    leafLight: makeVaryingMaterial({ ramp: 'props.leafLight', grain: 0.5, wrap: 0.25, sunK: 0.55, skyK: 0.2, wind: 0.03, windHeight: 0.5, ditherW: 0.16 }),
    cabbage: makeVaryingMaterial({ ramp: 'props.cabbage', grain: 0.5, wrap: 0.2, sunK: 0.55, skyK: 0.22, ditherW: 0.16 }),
    orange: makeMaterial({ ramp: 'props.orange', grain: 0.35, sunK: 0.55, skyK: 0.2 }),
    red: makeMaterial({ ramp: 'props.red', grain: 0.3, sunK: 0.55, skyK: 0.2, wrap: 0.15, doubleSide: true }),
    squash: makeMaterial({ ramp: 'props.squash', grain: 0.35, sunK: 0.55, skyK: 0.2 }),
    straw: makeMaterial({ ramp: 'props.straw', grain: 0.6, pattern: 'streaks', patternSize: [0.16, 0.5], patternAmt: 0.6 }),
    wicker: makeMaterial({ ramp: 'props.straw', grain: 0.4, lift: -0.1, pattern: 'planks', patternSize: [0.09, 0.045], patternAmt: 0.8 }),
    burlap: makeMaterial({ ramp: 'props.burlap', grain: 0.75, mottle: 0.3, mottleScale: 4 }),
    indigo: makeMaterial({ ramp: 'props.indigo', grain: 0.5, mottle: 0.3, mottleScale: 5, wrap: 0.15, doubleSide: true }),
    rope: makeMaterial({ ramp: 'props.rope', grain: 0.3 }),
    // ---- metal, stone, clay ----
    metal: makeMaterial({ ramp: 'metal', grain: 0.2 }),
    zinc: makeMaterial({ ramp: 'props.zinc', grain: 0.3, mottle: 0.3, mottleScale: 6 }),
    brass: makeMaterial({ ramp: 'props.brass', grain: 0.25, sunK: 0.6 }),
    stone: makeMaterial({ ramp: 'stone', grain: 0.5, mottle: 0.4, mottleScale: 3, flat: true }),
    rock: makeMaterial({ ramp: 'rock', grain: 0.55, mottle: 0.45, mottleScale: 2.5, flat: true }),
    ringStone: makeMaterial({ ramp: 'rock', grain: 0.55, mottle: 0.45, mottleScale: 2.5, flat: true, lampK: 0.6, lift: -0.04 }),
    riverStone: makeMaterial({ ramp: 'rockWarm', grain: 0.5, mottle: 0.4, mottleScale: 3, flat: true, sunK: 0.55, skyK: 0.26, wet: 1.5 }),
    stoneWall: makeMaterial({ ramp: 'stone', grain: 0.45, pattern: 'stones', patternSize: [0.24, 0.24] }),
    terracotta: makeMaterial({ ramp: 'props.terracotta', grain: 0.4 }),
    ceramic: makeMaterial({ ramp: 'props.ceramic', grain: 0.2, sunK: 0.6 }),
    sage: makeMaterial({ ramp: 'props.sage', grain: 0.35, mottle: 0.25, mottleScale: 5, wrap: 0.15, doubleSide: true }),
    // ---- cloth (double sided) ----
    linen: makeMaterial({ ramp: 'props.linen', grain: 0.3, doubleSide: true, wrap: 0.2 }),
    // ---- flowers in pots ----
    bloom: makeMaterial({ ramp: 'props.bloom', grain: 0.2, outline: 0.5, wind: 0.05, windHeight: 0.5, doubleSide: true }),
    bloom2: makeMaterial({ ramp: 'props.bloom2', grain: 0.2, outline: 0.5, wind: 0.05, windHeight: 0.5, doubleSide: true, lift: 0.06 }),
    bloom3: makeMaterial({ ramp: 'props.bloom3', grain: 0.2, outline: 0.5, wind: 0.05, windHeight: 0.5, doubleSide: true }),
    // ---- light and fire ----
    glass: em('props.glass', [1.7, 1.12, 0.5], { emissiveNight: 1, emissiveDay: 0.03, glow: 0.85, outline: 0.6, lift: 0.08, sunK: 0.3, speckle: 0 }),
    ember: em('props.ember', [1.3, 0.36, 0.08], { emissiveDay: 0, glow: 1.4, outline: 0.3, lift: 0.2, sunK: 0.2, lampK: 0.3 }),
    // the trough's water carries the water flag (outline -1): no outline, the composite's water fog rules
    water: makeMaterial({ ramp: 'water', water: true, grain: 0.4, outline: -1, deepAt: 0.5, shadowRecv: 0.6, snow: 0 }),
    // raised-bed boards: horizontal planks with half-strength seams
    bedBoard: makeMaterial({ ramp: 'props.bedBoard', grain: 0.35, mottle: 0.3, mottleScale: 2.0, pattern: 'planks', patternSize: [2.6, 0.19], patternAmt: 0.45, lift: 0.02 }),
  };
  // the washing on the line: two dynamic meshes, each a pair of cloth colours (blend in vertex colour y)
  mats.clothA = makeVaryingMaterial({ ramp: 'props.linen', ramp2: 'props.sage', grain: 0.3, doubleSide: true, wrap: 0.2 });
  mats.clothB = makeVaryingMaterial({ ramp: 'props.indigo', ramp2: 'props.red', grain: 0.35, doubleSide: true, wrap: 0.2, mottle: 0.2, mottleScale: 5 });

  // Paired materials: two ramps that share their light rules live in one varying material (ramp +
  // ramp2), and the keys below become "virtual" materials that PBuilder resolves by writing the blend
  // into the vertex colours. Same look, about half the draw calls for the merged props.
  const P2 = (o) => makeVaryingMaterial(o);
  const pairs = {
    wWood: P2({ ramp: 'props.weathered', ramp2: 'bark', grain: 0.4, pattern: 'streaks', patternSize: [0.26, 0.9], patternAmt: 0.3, lift: 0.03 }),
    boards: P2({ ramp: 'wood', ramp2: 'woodLight', grain: 0.35, pattern: 'planks', patternSize: [2.2, 0.13] }),
    stavesStraw: P2({ ramp: 'wood', ramp2: 'props.straw', grain: 0.5, pattern: 'streaks', patternSize: [0.18, 0.9], patternAmt: 0.55 }),
    darkIron: P2({ ramp: 'woodDark', ramp2: 'metal', grain: 0.25 }),
    // lantern posts and heads: the lamp right above them barely lifts them (lampK), so the post never glows
    lanternPost: P2({ ramp: 'woodDark', ramp2: 'metal', grain: 0.25, lampK: 0.25 }),
    lightZinc: P2({ ramp: 'woodLight', ramp2: 'props.zinc', grain: 0.35, mottle: 0.15, mottleScale: 6 }),
    sackRope: P2({ ramp: 'props.burlap', ramp2: 'props.rope', grain: 0.6, mottle: 0.2, mottleScale: 4 }),
    clay: P2({ ramp: 'props.terracotta', ramp2: 'props.ceramic', grain: 0.3, sunK: 0.55 }),
    redGold: P2({ ramp: 'props.red', ramp2: 'props.squash', grain: 0.3, sunK: 0.55, skyK: 0.2, wrap: 0.15, doubleSide: true }),
    sageIndigo: P2({ ramp: 'props.sage', ramp2: 'props.indigo', grain: 0.45, mottle: 0.3, mottleScale: 5, wrap: 0.15, doubleSide: true }),
    blooms: P2({ ramp: 'props.bloom', ramp2: 'props.bloom2', grain: 0.2, outline: 0.5, wind: 0.05, windHeight: 0.5, doubleSide: true }),
    stones: P2({ ramp: 'stone', ramp2: 'rockWarm', grain: 0.5, mottle: 0.4, mottleScale: 3, flat: true, skyK: 0.24 }),
    planks: P2({ ramp: 'wood', ramp2: 'woodLight', grain: 0.45, sunK: 0.5, skyK: 0.22, mottle: 0.2, mottleScale: 9 }),
    charAsh: P2({ ramp: 'props.char', ramp2: 'rock', grain: 0.7, outline: 0.6, snow: 0.6 }),
    leafBloom: P2({ ramp: 'props.leaf', ramp2: 'props.bloom3', grain: 0.55, wrap: 0.25, sunK: 0.55, skyK: 0.2, wind: 0.05, windHeight: 0.9, ditherW: 0.16 }),
  };
  const V = (real, blend, light = 0) => ({ isVirtual: true, real, blend, light, userData: real.userData });
  Object.assign(mats, {
    weathered: V(pairs.wWood, 0), bark: V(pairs.wWood, 1),
    board: V(pairs.boards, 0), crate: V(pairs.boards, 1),
    staves: V(pairs.stavesStraw, 0), straw: V(pairs.stavesStraw, 1),
    post: V(pairs.darkIron, 0), metal: V(pairs.darkIron, 1),
    lanternPost: V(pairs.lanternPost, 0), lanternMetal: V(pairs.lanternPost, 1),
    lightWood: V(pairs.lightZinc, 0), zinc: V(pairs.lightZinc, 1),
    burlap: V(pairs.sackRope, 0), rope: V(pairs.sackRope, 1),
    terracotta: V(pairs.clay, 0), ceramic: V(pairs.clay, 1),
    red: V(pairs.redGold, 0), squash: V(pairs.redGold, 1),
    sage: V(pairs.sageIndigo, 0), indigo: V(pairs.sageIndigo, 1),
    bloom: V(pairs.blooms, 0), bloom2: V(pairs.blooms, 1, 0.06),
    stone: V(pairs.stones, 0), riverStone: V(pairs.stones, 1),
    plank: V(pairs.planks, 0), endGrain: V(pairs.planks, 1),
    char: V(pairs.charAsh, 0), ash: V(pairs.charAsh, 1, -0.3),
    leaf: V(pairs.leafBloom, 0), bloom3: V(pairs.leafBloom, 1),
    ringStone: mats.rock,
  });
  Object.assign(mats, {
    handle: mats.lightWood,
    strawFlat: mats.straw,
    weatheredFlat: mats.weathered,
    cabbageWind: mats.cabbage,
    checkRed: mats.red,
    checkCream: mats.linen,
  });
  return mats;
}

/** a Builder that understands the virtual (paired) materials above */
export class PBuilder extends Builder {
  add(geom, material, matrix = null) {
    if (material && material.isVirtual) {
      const g = geom.index ? geom.toNonIndexed() : geom.clone();
      const n = g.attributes.position.count;
      const src = g.attributes.color;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        c[i * 3] = (src ? src.getX(i) : 0.5) + material.light;
        c[i * 3 + 1] = material.blend;
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      return super.add(g, material.real, matrix);
    }
    return super.add(geom, material, matrix);
  }
}

/**
 * Static props are merged per material into a few big meshes per region of the island (farm, east,
 * south, north), so the whole module costs a few dozen draw calls. Patterns run in world space.
 */
export class Regions {
  constructor() {
    this.map = new Map();
  }
  get(name) {
    if (!this.map.has(name)) this.map.set(name, new PBuilder());
    return this.map.get(name);
  }
  /** region name for a world position */
  at(x, z) {
    if (z < -22) return 'north';
    if (x > 10) return 'east';
    if (z > 32) return 'south';
    return 'farm';
  }
  /** a Builder-like that puts parts made in a local frame (Matrix4) into a region */
  framed(name, F4) {
    const target = this.get(name);
    return {
      parts: target.parts,
      add(g, m, mat) {
        target.add(g, m, mat ? F4.clone().multiply(mat) : F4);
        return this;
      },
    };
  }
  build(scene) {
    const out = {};
    for (const [name, b] of this.map) {
      const g = b.build({ name: `props:${name}` });
      scene.add(g);
      out[name] = g;
    }
    return out;
  }
}

// ---- helpers ------------------------------------------------------------------------------------

/**
 * A local building frame at (cx, cz) turned by theta (three.js rotation.y).
 * w(lx, lz) -> world [x, z]; l(x, z) -> local [lx, lz]; group(name) makes a Group placed on it.
 * Colliders for boxes aligned with this frame use ry = -theta (world.move's convention).
 */
export function frame(cx, cz, theta = 0) {
  const c = Math.cos(theta), s = Math.sin(theta);
  return {
    cx, cz, theta,
    w(lx, lz) {
      return [cx + lx * c + lz * s, cz - lx * s + lz * c];
    },
    l(x, z) {
      const dx = x - cx, dz = z - cz;
      return [dx * c - dz * s, dx * s + dz * c];
    },
    /** local direction -> world direction */
    dir(lx, lz) {
      return [lx * c + lz * s, -lx * s + lz * c];
    },
    /** the frame as a Matrix4 (for Regions.framed) */
    matrix() {
      return new THREE.Matrix4().makeRotationY(theta).setPosition(cx, 0, cz);
    },
    group(name) {
      const g = new THREE.Group();
      g.name = name;
      g.position.set(cx, 0, cz);
      g.rotation.y = theta;
      return g;
    },
  };
}

/** Collect parts with a Builder, then merge per material into a Map(material -> geometry) for instancing. */
export function proto(fn) {
  const b = new PBuilder();
  fn(b);
  const out = new Map();
  for (const [mat, list] of b.parts) out.set(mat, merge(list, mat.vertexColors));
  return out;
}

/** Instanced copies of a multi-material proto. items: [{ x, y, z, ry, s, rx, rz, light }] */
export function placeProto(parent, pr, items, { name = 'proto', castShadow = true } = {}) {
  const meshes = [];
  if (!items.length) return meshes;
  for (const [mat, geo] of pr) {
    const m = instances(geo, mat, items, { castShadow, name: `${name}:${mat.userData.isle?.ramp || 'mat'}` });
    parent.add(m);
    meshes.push(m);
  }
  return meshes;
}

/** A box collider for a segment from (x1, z1) to (x2, z2), half thickness hd. */
export function segCollider(world, x1, z1, x2, z2, hd = 0.08) {
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return null;
  return world.addCollider({ x: (x1 + x2) / 2, z: (z1 + z2) / 2, hw: len / 2, hd, ry: Math.atan2(dz, dx) });
}

/**
 * Thin walkable tops of fence rails, gate rails and post tops (the cat jumps up onto them). All of them
 * are one world surface, looked up through a coarse grid so the many standHeight() calls stay cheap.
 * The strips are narrower than the colliders under them, so nothing walking on the ground ever stands
 * in one. seg(): a rail whose top runs from y1 to y2; disc(): a post top.
 */
export class Tops {
  constructor(cell = 2) {
    this.cell = cell;
    this.items = [];
    this.grid = new Map();
  }
  _put(it, x0, z0, x1, z1) {
    const c = this.cell;
    for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) {
      for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) {
        const k = i * 4096 + j;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(it);
      }
    }
    this.items.push(it);
  }
  seg(x1, z1, y1, x2, z2, y2, r = 0.045) {
    const vx = x2 - x1, vz = z2 - z1;
    const l2 = vx * vx + vz * vz;
    if (l2 < 1e-4) return;
    this._put({ x1, z1, y1, vx, vz, dy: y2 - y1, l2, r2: r * r }, Math.min(x1, x2) - r, Math.min(z1, z2) - r, Math.max(x1, x2) + r, Math.max(z1, z2) + r);
  }
  disc(x, z, y, r = 0.06) {
    this._put({ x, z, y, r2: r * r }, x - r, z - r, x + r, z + r);
  }
  /** height of the highest top at (x, z), or null */
  at(x, z) {
    const c = this.cell;
    const list = this.grid.get(Math.floor(x / c) * 4096 + Math.floor(z / c));
    if (!list) return null;
    let h = null;
    for (const it of list) {
      if (it.vx !== undefined) {
        const t = Math.max(0, Math.min(1, ((x - it.x1) * it.vx + (z - it.z1) * it.vz) / it.l2));
        const dx = x - it.x1 - it.vx * t, dz = z - it.z1 - it.vz * t;
        if (dx * dx + dz * dz <= it.r2) {
          const y = it.y1 + it.dy * t;
          if (h === null || y > h) h = y;
        }
      } else if ((x - it.x) ** 2 + (z - it.z) ** 2 <= it.r2 && (h === null || it.y > h)) h = it.y;
    }
    return h;
  }
  /** register as one walkable surface; returns the surface fn (tagged 'fenceTops') */
  register(world) {
    const fn = (x, z) => this.at(x, z);
    fn.tag = 'fenceTops';
    world.addSurface(fn);
    return fn;
  }
}

/**
 * Colliders for a fenceRun's segments (each knows its top, so the cat walking along the rails passes
 * over the next one), plus the rail tops and post tops as walkable strips and bird perches.
 * toW maps the run's [x, z] to world (the garden builds in its own frame). Returns the colliders.
 */
export function fenceColliders(world, segs, tops = null, perches = null, toW = null) {
  const W = toW || ((x, z) => [x, z]);
  const out = [];
  segs.forEach((s, i) => {
    const [ax, az] = W(s[0], s[1]), [bx, bz] = W(s[2], s[3]);
    const c = segCollider(world, ax, az, bx, bz, 0.08);
    const r = segs.rails?.[i];
    if (c && r) c.top = Math.min(r[2], r[5]);
    if (tops && r) tops.seg(ax, az, r[2], bx, bz, r[5]);
    if (c) out.push(c);
  });
  for (const [x, z, y, w] of segs.posts || []) {
    const [px, pz] = W(x, z);
    tops?.disc(px, pz, y, w * 0.5);
    perches?.push({ x: px, y, z: pz, kind: 'post' });
  }
  return out;
}

/** Linear colour helpers for particles (no per-frame allocation: precompute). */
export function lin(hex) {
  const h = hex.replace('#', '');
  const v = parseInt(h, 16);
  const f = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [f((v >> 16) & 255), f((v >> 8) & 255), f(v & 255)];
}
