import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { defineRamp } from '../../engine/palette.js';
import { instances, merge, vary, blob, at } from '../../engine/geo.js';
import { Rng, fbm, scatter, smoothstep, clamp } from '../../engine/noise.js';

// Water plants and things on the water: lily pads (flowering in summer), reeds and cattails along the
// pond and the slow river edges, water grass at the waterline, autumn leaves drifting on the flow, and
// icicles at the lips of the falls in winter.

// muted olive pads (the reference: #718749 / #78944a tops, a #536b52 rim), not lime
defineRamp('water.lily', {
  spring: ['#3c5130', '#4f6a4d', '#668243', '#76924a', '#8aa158'],
  summer: ['#3e5230', '#536b52', '#6b8445', '#78944a', '#8ca057'],
  autumn: ['#4a4630', '#5f5a3c', '#77703f', '#8a8048', '#9c9152'],
  winter: ['#2a3430', '#3a4740', '#4e5c50', '#667262', '#808a76'],
});
defineRamp('water.lilyB', {
  spring: ['#3a4e32', '#4c654e', '#617d46', '#708c4c', '#839c58'],
  summer: ['#3b4f32', '#4f6650', '#647d47', '#728d4c', '#859b58'],
  autumn: ['#4e4030', '#66543a', '#806a3e', '#937a48', '#a48a52'],
  winter: ['#2a3430', '#3a4740', '#4e5c50', '#667262', '#808a76'],
});
defineRamp('water.lilyFlower', ['#7a4e62', '#b47e92', '#cfa0ae', '#dcbcc4']);
defineRamp('water.lilyHeart', ['#8a6a1c', '#c09a3a', '#d6b85a']);
defineRamp('water.reed', {
  spring: ['#132219', '#1c3020', '#284429', '#395a31', '#4f733a'],
  summer: ['#121f19', '#1b2d20', '#273f27', '#36532d', '#4a6a35'],
  autumn: ['#2a2418', '#3e341e', '#574826', '#735f30', '#8f7840'],
  winter: ['#3a3528', '#544c38', '#706448', '#8c7f5c', '#a89a74'],
});
// single stems out in the water: dark teal navy (the reference's #1b282c), a rust tip
defineRamp('water.stem', {
  spring: ['#121d20', '#18262a', '#1f3133', '#283d3a', '#344b43'],
  summer: ['#121d20', '#18262a', '#1f3133', '#283d3a', '#344b43'],
  autumn: ['#221e19', '#2c2720', '#383126', '#463c2c', '#544632'],
  winter: ['#2c2c27', '#3a3a33', '#4a4a40', '#5c5b4e', '#6e6c5c'],
});
defineRamp('water.cattail', ['#24130f', '#3f2016', '#5f2e1e', '#7f4026', '#9a5532']);
defineRamp('water.reedLine', ['#142224', '#172628']);
defineRamp('water.weed', {
  spring: ['#162a20', '#213c27', '#2f522e', '#416a35', '#57833d'],
  summer: ['#152620', '#1f3626', '#2b4a2c', '#3b6032', '#50783a'],
  autumn: ['#2a2a1c', '#3c3a22', '#55502a', '#706834', '#8a8040'],
  winter: ['#2c3532', '#3c4840', '#505e50', '#687562', '#828d76'],
});
defineRamp('water.leaf', ['#4f2a1c', '#7a3e22', '#9c5a30', '#b6763c', '#c8924c', '#d2aa66']);

// ---------------------------------------------------------------------------------------------
// geometry

function padGeo() {
  // a notched disc: an even top and a darker outer ring (about one art pixel at the play zoom) for the rim
  const seg = 14, notch = 0.62, IN = 0.7;
  const pos = [], col = [];
  const P = (a, r) => [Math.cos(a) * r, 0, Math.sin(a) * r];
  for (let i = 0; i < seg; i++) {
    const a0 = notch / 2 + (i / seg) * (Math.PI * 2 - notch);
    const a1 = notch / 2 + ((i + 1) / seg) * (Math.PI * 2 - notch);
    const r0 = 1 + 0.07 * Math.sin(a0 * 3.3 + 1), r1 = 1 + 0.07 * Math.sin(a1 * 3.3 + 1);
    const c0 = [0, 0.006, 0], i0 = P(a0, r0 * IN), i1 = P(a1, r1 * IN), o0 = P(a0, r0), o1 = P(a1, r1);
    pos.push(...c0, ...i1, ...i0);
    col.push(0.56, 0, 0, 0.54, 0, 0, 0.54, 0, 0);
    pos.push(...i0, ...i1, ...o1, ...i0, ...o1, ...o0);
    col.push(0.54, 0, 0, 0.54, 0, 0, 0.3, 0, 0, 0.54, 0, 0, 0.3, 0, 0, 0.3, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** a tapered three-sided blade from (0,0,0) leaning towards (lx, h, lz) */
function blade(h, w0, w1, lx, lz, rot) {
  const pos = [];
  const ring = (y, w, ox, oz) => [0, 1, 2].map((k) => {
    const a = rot + (k / 3) * Math.PI * 2;
    return [ox + Math.cos(a) * w, y, oz + Math.sin(a) * w];
  });
  const segs = 3;
  const rings = [];
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const bend = t * t;
    rings.push(ring(h * t, w0 + (w1 - w0) * t, lx * bend, lz * bend));
  }
  for (let s = 0; s < segs; s++) {
    for (let k = 0; k < 3; k++) {
      const a = rings[s][k], b = rings[s][(k + 1) % 3], c = rings[s + 1][(k + 1) % 3], d = rings[s + 1][k];
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // lighter towards the tip
  const n = pos.length / 3;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c[i * 3] = 0.5 - 0.14 + (pos[i * 3 + 1] / h) * 0.3;
    c[i * 3 + 1] = 0;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

function reedClump(rng, cattails) {
  const stems = [], heads = [];
  const n = rng.int(1, 4);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2);
    const r = rng.float(0, 0.12);
    const h = rng.float(0.55, 1.25) * (i === 0 ? 1.15 : 1);
    const lean = rng.float(0.04, 0.22);
    const la = a + rng.float(-0.6, 0.6);
    const g = blade(h, 0.042, 0.016, Math.cos(la) * lean, Math.sin(la) * lean, rng.float(0, 2));
    g.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
    stems.push(g);
    if (cattails && i < 2 && rng.chance(i === 0 ? 0.9 : 0.4)) {
      // the brown head sits just under the tip of the stem
      const hy = h * 0.8;
      const bendK = 0.8 * 0.8;
      const hx = Math.cos(a) * r + Math.cos(la) * lean * bendK, hz = Math.sin(a) * r + Math.sin(la) * lean * bendK;
      heads.push(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 5, 1).translate(hx, hy, hz));
    }
  }
  return { stems: merge(stems, true), heads: heads.length ? merge(heads) : null };
}

/** one to two thin stems (about one art pixel wide at the play zoom), optionally a small rust tip */
function stemGeo(rng, tip) {
  const stems = [], heads = [];
  const n = rng.int(1, 2);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2);
    const r = i === 0 ? 0 : rng.float(0.05, 0.1);
    const h = rng.float(0.42, 0.7) * (i === 0 ? 1.1 : 0.85);
    const lean = rng.float(0.02, 0.1);
    const la = a + rng.float(-0.6, 0.6);
    const g = blade(h, 0.04, 0.02, Math.cos(la) * lean, Math.sin(la) * lean, rng.float(0, 2));
    g.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
    stems.push(g);
    if (tip && i === 0) {
      const hx = Math.cos(a) * r + Math.cos(la) * lean * 0.85, hz = Math.sin(a) * r + Math.sin(la) * lean * 0.85;
      heads.push(new THREE.CylinderGeometry(0.036, 0.036, 0.11, 5, 1).translate(hx, h * 0.9, hz));
    }
  }
  return { stems: merge(stems, true), heads: heads.length ? merge(heads) : null };
}

function tuftGeo(rng) {
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const a = rng.float(0, Math.PI * 2);
    const h = rng.float(0.16, 0.34);
    const lean = rng.float(0.03, 0.12);
    const w = 0.03;
    const ox = Math.cos(a) * 0.05, oz = Math.sin(a) * 0.05;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([ox - w, 0, oz, ox + w, 0, oz, ox + Math.cos(a) * lean, h, oz + Math.sin(a) * lean], 3));
    tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    parts.push(tri);
  }
  return merge(parts);
}

// ---------------------------------------------------------------------------------------------

/**
 * plants({ scene, L, sample, shore, spawn, falls, rng })
 *   sample(x, z): water sample or null; shore: [{ x, z, nx, nz, body }] shoreline points;
 *   spawn: [[x, z], ...] open-water points; falls: built falls (for icicles)
 */
export function buildPlants({ scene, L, sample, shore, spawn, falls }) {
  const rng = new Rng(9137);
  const S = L.SITES;
  const avoid = (x, z) => {
    // the dock, the bridge, the stepping stones, paths across the water
    const dk = S.dock;
    if (x > dk.x - 1.2 && x < dk.x + dk.len + 1.2 && Math.abs(z - dk.z) < 2.0) return true;
    if (Math.abs(x - S.bridge.x) < 2.6 && Math.abs(z - S.bridge.z) < 5) return true;
    if (Math.hypot(x - S.stepping.x, z - S.stepping.z) < 2.4) return true;
    const p = L.pathAt(x, z);
    if (p.d < p.w + 0.5) return true;
    return false;
  };
  // outline -1 = the engine's water flag (no height mist, little fog): what lies flat on the water
  // (pads, hearts, the reed lines, floating leaves) stays in step with the water surface in rain and fog
  const M = {
    pad: makeVaryingMaterial({ ramp: 'water.lily', ramp2: 'water.lilyB', grain: 0.3, mottle: 0.3, mottleScale: 3.2, outline: -1, sunK: 0.42, skyK: 0.24, snow: 0, wet: 0, lift: -0.02, speckle: 0.5 }),
    flower: makeMaterial({ ramp: 'water.lilyFlower', grain: 0.25, outline: 0.35, sunK: 0.5, skyK: 0.25, snow: 0, wet: 0 }),
    heart: makeMaterial({ ramp: 'water.lilyHeart', grain: 0.2, outline: -1, sunK: 0.5, skyK: 0.3, snow: 0, wet: 0, lift: 0.1 }),
    reed: makeVaryingMaterial({ ramp: 'water.reed', grain: 0.35, outline: 0, wind: 0.3, windHeight: 1.3, flutter: 0.008, sunK: 0.42, skyK: 0.2, snow: 0.45, wet: 0.5 }),
    head: makeMaterial({ ramp: 'water.cattail', grain: 0.3, outline: 0, wind: 0.3, windHeight: 1.3, flutter: 0.008, sunK: 0.45, skyK: 0.2, snow: 0.6, flat: true }),
    stem: makeVaryingMaterial({ ramp: 'water.stem', grain: 0.2, outline: 0, wind: 0.3, windHeight: 0.9, flutter: 0.006, sunK: 0.4, skyK: 0.2, snow: 0.3, wet: 0.5, speckle: 0.5 }),
    line: makeMaterial({ ramp: 'water.reedLine', grain: 0, outline: -1, sunK: 0, skyK: 0, lift: 0.84, snow: 0, wet: 0, shadowRecv: 0, speckle: 0 }),
    weed: makeMaterial({ ramp: 'water.weed', grain: 0.5, outline: 0, wind: 0.24, windHeight: 0.42, sunK: 0.38, skyK: 0.28, doubleSide: true, snow: 0.6, lift: -0.04 }),
    leaf: makeVaryingMaterial({ ramp: 'water.leaf', grain: 0.25, outline: -1, sunK: 0.45, skyK: 0.25, snow: 0, wet: 0, doubleSide: true }),
    ice: makeMaterial({ ramp: 'water.ice', grain: 0.3, outline: 0.55, sunK: 0.55, skyK: 0.3, snow: 0, wet: 0, flat: true }),
  };
  const group = new THREE.Group();
  group.name = 'water:plants';

  // ---- reeds along the pond and the slow edges (loose clumps, most of the bank stays open), and thin single stems
  // out on the shallow shelf in little groups, each with a dark stroke at its waterline ----
  const clumpKinds = [0, 1, 2, 3, 4, 5].map((k) => reedClump(new Rng(300 + k), k < 2));
  const stemKinds = [0, 1, 2].map((k) => stemGeo(new Rng(500 + k), k === 0));
  const reedItems = clumpKinds.map(() => []);
  const stemItems = stemKinds.map(() => []);
  const lines = [];
  const taken = [];
  const free = (x, z, r) => taken.every(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 > r * r);
  const addLine = (x, z, s, k) => {
    if (s.depth > 0.03) lines.push({ x, z, y: s.level + 0.008, s: rng.float(0.85, 1.15) * k });
  };
  const placeReed = (x, z, s, scale) => {
    const k = rng.int(0, clumpKinds.length - 1);
    reedItems[k].push({ x, y: s.level - Math.min(0.25, Math.max(0, s.depth)) - 0.02, z, ry: rng.float(0, 6.28), s: scale, light: rng.float(-0.06, 0.05) });
    taken.push([x, z]);
    addLine(x, z, s, scale);
  };
  const placeStem = (x, z, s, scale) => {
    const k = rng.int(0, stemKinds.length - 1);
    stemItems[k].push({ x, y: s.level - Math.min(0.2, Math.max(0, s.depth)) - 0.02, z, ry: rng.float(0, 6.28), s: scale, light: rng.float(-0.05, 0.05) });
    taken.push([x, z]);
    addLine(x, z, s, 0.9);
  };
  for (const p of shore) {
    // step a little into the water from the shoreline
    const into = rng.float(0.08, 0.5);
    const x = p.x - p.nx * into + rng.float(-0.1, 0.1), z = p.z - p.nz * into + rng.float(-0.1, 0.1);
    const s = sample(x, z);
    if (!s || s.depth < 0.02 || s.depth > 0.6) continue;
    const slow = Math.hypot(s.fx, s.fz) < 0.5;
    const pond = L.pondDist(x, z) < 1.2;
    if (!slow || avoid(x, z)) continue;
    const n = fbm(x * 0.17 + 9, z * 0.17 - 4, 3, 77);
    const want = pond ? smoothstep(0.5, 0.62, n) * 0.5 : smoothstep(0.52, 0.64, n) * (p.body === 'main' ? 0.7 : 0.42);
    if (rng.next() > want) continue;
    if (!free(x, z, 0.5)) continue;
    placeReed(x, z, s, rng.float(0.8, 1.15));
  }
  // thin stems standing out in the pond's shallows, 0.5-1.4 m from the bank, in groups of 2-4
  let groups = 0;
  for (let i = 0; i < 6000 && groups < 8; i++) {
    const [x, z] = spawn[rng.int(0, spawn.length - 1)];
    const s = sample(x, z);
    if (!s || L.pondDist(x, z) > 0.95 || s.depth > 0.75 || s.shore < 0.5 || s.shore > 1.4 || avoid(x, z)) continue;
    if (!free(x, z, 2.2)) continue;
    const n = rng.int(2, 4);
    for (let k = 0; k < n; k++) {
      const a = rng.float(0, Math.PI * 2), d = k === 0 ? 0 : rng.float(0.16, 0.42);
      const sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d;
      const ss = sample(sx, sz);
      if (!ss || ss.depth < 0.04 || avoid(sx, sz)) continue;
      placeStem(sx, sz, ss, rng.float(0.8, 1.15));
    }
    groups++;
  }
  clumpKinds.forEach((c, k) => {
    if (!reedItems[k].length) return;
    group.add(instances(c.stems, M.reed, reedItems[k], { name: `water:reeds${k}` }));
    if (c.heads) group.add(instances(c.heads, M.head, reedItems[k], { name: `water:cattails${k}` }));
  });
  stemKinds.forEach((c, k) => {
    if (!stemItems[k].length) return;
    group.add(instances(c.stems, M.stem, stemItems[k], { name: `water:stems${k}` }));
    if (c.heads) group.add(instances(c.heads, M.head, stemItems[k], { name: `water:stemtips${k}` }));
  });
  // the dark stroke each stem leaves on the water, to the right on screen (2-3 art px at the play zoom)
  const lineGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0).scale(0.26, 1, 0.13);
  const lineMesh = instances(lineGeo, M.line, lines.map((l) => ({ ...l, ry: 0 })), { castShadow: false, name: 'water:reedlines' });
  group.add(lineMesh);

  // ---- lily pads: in calm pond water, a few small clusters, most of them near the reeds ----
  const pads = [], flowers = [];
  const P = L.POND;
  const nearReed = (x, z, r) => taken.some(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 < r * r);
  const padN = (x, z) => fbm(x * 0.24 + 3, z * 0.24 - 2, 3, 61);
  const padN2 = (x, z) => fbm(x * 0.3 - 5, z * 0.3 + 7, 3, 83);
  const padPts = scatter({
    x0: P.x - P.rx - 2, z0: P.z - P.rx - 2, x1: P.x + P.rx + 2, z1: P.z + P.rx + 2, r: 0.6, rng,
    accept: (x, z) => {
      const s = sample(x, z);
      if (!s || s.body !== 'main' || L.pondDist(x, z) > 0.95) return false;
      if (s.depth < 0.22 || s.shore < 0.55 || Math.hypot(s.fx, s.fz) > 0.13) return false;
      if (avoid(x, z) || !free(x, z, 0.35)) return false;
      const n = padN(x, z);
      // a few small clusters: by the reeds, and two or three loose groups out on the open water
      return (n > 0.62 && (n > 0.71 || nearReed(x, z, 3.2))) || padN2(x, z) > 0.665;
    },
  }).filter(([x, z]) => rng.next() < 0.26 + 0.26 * smoothstep(0.66, 0.74, Math.max(padN(x, z), padN2(x, z))));
  for (const [x, z] of padPts) {
    const s = sample(x, z);
    const r = rng.float(0.2, 0.28) * (rng.chance(0.2) ? 1.15 : 1);
    pads.push({ x, y: s.level + 0.004, z, ry: rng.float(0, Math.PI * 2), s: r, light: rng.float(-0.06, 0.06), blend: rng.chance(0.35) ? 1 : 0, bob: rng.float(0, 6) });
    if (rng.chance(0.2)) {
      const a = rng.float(0, Math.PI * 2), o = r * 0.3;
      flowers.push({ x: x + Math.cos(a) * o, y: s.level + 0.04, z: z + Math.sin(a) * o, s: rng.float(0.85, 1.15), ry: rng.float(0, 6) });
    }
  }
  const padMesh = instances(padGeo(), M.pad, pads, { castShadow: false, name: 'water:lilypads' });
  group.add(padMesh);
  const flowerGeo = merge([
    ...[0, 1, 2, 3, 4].map((k) => blob(0.042, { detail: 0, squash: 0.55, seed: k }).translate(Math.cos(k * 1.257) * 0.036, 0.018, Math.sin(k * 1.257) * 0.036)),
  ]);
  const heartGeo = blob(0.024, { detail: 0, squash: 0.8 }).translate(0, 0.04, 0);
  const flowerMesh = instances(flowerGeo, M.flower, flowers, { castShadow: false, name: 'water:lilyflowers' });
  const heartMesh = instances(heartGeo, M.heart, flowers, { castShadow: false, name: 'water:lilyhearts' });
  group.add(flowerMesh, heartMesh);

  // ---- water grass at the waterline ----
  const tuft = tuftGeo(new Rng(5));
  const weeds = [];
  for (const p of shore) {
    if (rng.next() > 0.55) continue;
    const off = rng.float(-0.35, 0.25);
    const x = p.x - p.nx * off + rng.float(-0.12, 0.12), z = p.z - p.nz * off + rng.float(-0.12, 0.12);
    if (avoid(x, z)) continue;
    const s = sample(x, z);
    const gy = L.height(x, z);
    const y = s ? Math.max(gy, s.level - 0.12) : gy;
    weeds.push({ x, y: y - 0.02, z, ry: rng.float(0, 6.28), s: rng.float(0.8, 1.35), light: rng.float(-0.06, 0.05) });
  }
  group.add(instances(tuft, M.weed, weeds, { castShadow: false, name: 'water:weeds' }));

  // ---- autumn leaves drifting on the flow ----
  const leafGeo = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.08, 0, 0, 0, 0.01, -0.045, 0.08, 0, 0, -0.08, 0, 0, 0.08, 0, 0, 0, 0.01, 0.045], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.5, 0, 0, 0.62, 0, 0, 0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 0, 0.4, 0, 0], 3));
    return g;
  })();
  const NL = 110;
  const leaves = [];
  const leafItems = [];
  for (let i = 0; i < NL; i++) {
    leafItems.push({ x: 0, y: -100, z: 0, light: rng.float(-0.3, 0.3) });
    leaves.push({ x: 0, z: 0, ry: 0, spin: rng.float(-0.6, 0.6), y: 0, ok: false });
  }
  const leafMesh = instances(leafGeo, M.leaf, leafItems, { castShadow: false, name: 'water:leaves' });
  leafMesh.frustumCulled = false;
  leafMesh.count = 0;
  group.add(leafMesh);
  const respawnLeaf = (lf) => {
    for (let k = 0; k < 6; k++) {
      const [x, z] = spawn[rng.int(0, spawn.length - 1)];
      const s = sample(x, z);
      if (s && s.depth > 0.1) {
        lf.x = x + rng.float(-0.2, 0.2);
        lf.z = z + rng.float(-0.2, 0.2);
        lf.y = s.level + 0.01;
        lf.ry = rng.float(0, 6.28);
        lf.ok = true;
        return;
      }
    }
    lf.ok = false;
  };
  leaves.forEach(respawnLeaf);

  // ---- icicles at the lips of the falls ----
  const icicles = [];
  for (const f of falls) {
    const tx = f.tx, tz = f.tz;
    const half = (f.w0 + f.w1) / 2;
    const centre = (f.w1 - f.w0) / 2;
    for (let o = -half - 0.15; o <= half + 0.15; o += rng.float(0.09, 0.17)) {
      const keep = Math.abs(o) > half * 0.32; // the middle keeps running
      if (!keep) continue;
      const len = rng.float(0.12, 0.55) * (f.kind === 1 ? 1.4 : 1) * (1 - 0.4 * Math.abs(o) / (half + 0.2));
      icicles.push({ x: f.lip.x + tx * (o + centre) + f.lip.dx * 0.06, y: f.top - 0.03, z: f.lip.z + tz * (o + centre) + f.lip.dz * 0.06, s: [rng.float(0.8, 1.2), len, rng.float(0.8, 1.2)], ry: rng.float(0, 6) });
    }
  }
  const icicleGeo = new THREE.ConeGeometry(0.035, 1, 5, 1).rotateX(Math.PI).translate(0, -0.5, 0);
  const icicleMesh = instances(icicleGeo, M.ice, icicles, { name: 'water:icicles' });
  icicleMesh.visible = false;
  group.add(icicleMesh);

  scene.add(group);

  // ---- per frame ----
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  let lastAz = null, lastFreeze = -1, lastSummer = -1, lastPad = -1, padT = 0;
  const padLift = M.pad.uniforms.uLift.value;
  const update = (dt, t, env, rig, freeze, night = 0) => {
    // at night the pads sink to the dark end of their ramp (dark olive under the moon, like the reference's night
    // pads), a little under the water's slate sheet instead of catching the moonlight like the lawn and reading
    // lighter than it; eased with the water's own night curve, so dusk has no jump
    M.pad.uniforms.uLift.value = padLift - 0.3 * night;
    // the foot lines follow the camera's right-hand direction
    const az = Math.round(rig.azimuth * 10) / 10;
    const iceK = Math.round(freeze * 20) / 20;
    if (az !== lastAz || iceK !== lastFreeze) {
      const a = (rig.azimuth * Math.PI) / 180;
      lines.forEach((l, i) => {
        q.setFromAxisAngle(Y, a);
        const k = 1 - smoothstep(0.2, 0.6, freeze);
        m4.compose(ps.set(l.x, l.y, l.z), q, sc.set(l.s * k + 1e-4, 1, k + 1e-4));
        lineMesh.setMatrixAt(i, m4);
      });
      lineMesh.instanceMatrix.needsUpdate = true;
      lastAz = az;
    }
    // icicles grow in with the cold
    if (iceK !== lastFreeze) {
      icicleMesh.visible = freeze > 0.25;
      const k = smoothstep(0.25, 0.9, freeze);
      icicles.forEach((it, i) => {
        q.setFromAxisAngle(Y, it.ry);
        m4.compose(ps.set(it.x, it.y, it.z), q, sc.set(it.s[0], it.s[1] * k + 1e-3, it.s[2]));
        icicleMesh.setMatrixAt(i, m4);
      });
      icicleMesh.instanceMatrix.needsUpdate = true;
      // pads sink under the ice, flowers only in summer
      padMesh.visible = freeze < 0.55;
      lastFreeze = iceK;
    }
    const summer = Math.round(env.seasonWeight(1) * 10) / 10;
    if (summer !== lastSummer) {
      const k = smoothstep(0.35, 0.8, summer);
      flowerMesh.visible = heartMesh.visible = k > 0.01 && freeze < 0.3;
      flowers.forEach((f, i) => {
        q.setFromAxisAngle(Y, f.ry);
        m4.compose(ps.set(f.x, f.y, f.z), q, sc.setScalar(f.s * k + 1e-3));
        flowerMesh.setMatrixAt(i, m4);
        heartMesh.setMatrixAt(i, m4);
      });
      flowerMesh.instanceMatrix.needsUpdate = heartMesh.instanceMatrix.needsUpdate = true;
      lastSummer = summer;
    }
    // pads turn very slowly on the water (a few times a second is plenty)
    padT += dt;
    if (padMesh.visible && padT > 0.25) {
      padT = 0;
      pads.forEach((p, i) => {
        const r = p.ry + Math.sin(t * 0.21 + p.bob) * 0.12;
        q.setFromAxisAngle(Y, r);
        m4.compose(ps.set(p.x + Math.sin(t * 0.17 + p.bob) * 0.03, p.y, p.z + Math.cos(t * 0.13 + p.bob) * 0.03), q, sc.setScalar(p.s));
        padMesh.setMatrixAt(i, m4);
      });
      padMesh.instanceMatrix.needsUpdate = true;
    }
    // leaves: only in autumn, carried by the water
    const autumn = env.seasonWeight(2) * (1 - freeze);
    const want = Math.round(NL * smoothstep(0.15, 0.85, autumn));
    if (want > 0 || leafMesh.count > 0) {
      leafMesh.count = want;
      for (let i = 0; i < want; i++) {
        const lf = leaves[i];
        if (!lf.ok) respawnLeaf(lf);
        const s = sample(lf.x, lf.z);
        if (!s || s.depth < 0.04) {
          respawnLeaf(lf);
        } else {
          const k = 0.8;
          lf.x += s.fx * dt * k;
          lf.z += s.fz * dt * k;
          lf.y = s.level + 0.012;
          lf.ry += lf.spin * dt * (0.3 + Math.hypot(s.fx, s.fz) * 2);
        }
        q.setFromAxisAngle(Y, lf.ry);
        m4.compose(ps.set(lf.x, lf.y, lf.z), q, sc.setScalar(1));
        leafMesh.setMatrixAt(i, m4);
      }
      leafMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    update,
    counts: { pads: pads.length, flowers: flowers.length, reeds: reedItems.reduce((a, b) => a + b.length, 0), stems: stemItems.reduce((a, b) => a + b.length, 0), weeds: weeds.length, icicles: icicles.length },
    reedSpots: [...reedItems.flat(), ...stemItems.flat()].map((r) => [r.x, r.z]),
  };
}
