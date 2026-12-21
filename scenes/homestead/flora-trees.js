import * as THREE from 'three';
import { Rng, vnoise, clamp, lerp, smoothstep } from '../../engine/noise.js';
import { Geo, tube, smoothPath, cluster, sphereDirs, gem, crownHeights } from './flora-geo.js';

// Tree models for the flora module. Every tree is a real branch structure (trunk, limbs, branches,
// twigs, root flares) that looks good bare in winter, plus a canopy of leaf clusters laid over the
// crown envelope. A model is built once per variant and instanced many times.

const UP = new THREE.Vector3(0, 1, 0);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** the crown's centre (crowns may sit off the trunk by ox, oz) */
const crownC = (crown) => V(crown.ox || 0, crown.cy, crown.oz || 0);

/** crown envelope: ellipsoid with lumpy lobes. dir must be unit. Returns a point (Vector3). */
function envelope(crown, dir, seed) {
  const lob = vnoise(dir.x * 1.6 + seed * 3.1, dir.z * 1.6 + dir.y * 1.2 + seed, 3) - 0.5;
  const lob2 = vnoise(dir.x * 3.3 + seed, dir.z * 3.3 - dir.y * 2.1, 4) - 0.5;
  let k = 1 + lob * crown.lobe + lob2 * crown.lobe * 0.4;
  let dy = dir.y;
  // flatter underside
  if (dy < 0) dy *= crown.under ?? 0.75;
  return V((crown.ox || 0) + dir.x * crown.rx * k, crown.cy + dy * crown.ry * k, (crown.oz || 0) + dir.z * crown.rz * k);
}

/** normal of the crown ellipsoid at p (leans up a little so the sky lights the top) */
function crownNormalFn(crown) {
  return (x, y, z, out) => {
    out.set((x - (crown.ox || 0)) / (crown.rx * crown.rx), ((y - crown.cy) / (crown.ry * crown.ry)) * 1.0 + 0.05 / crown.ry, (z - (crown.oz || 0)) / (crown.rz * crown.rz));
    return out.normalize();
  };
}

function bend(from, to, rng, lift, wob, n = 4) {
  const ctrl = [from.clone()];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const p = from.clone().lerp(to, t);
    p.y += Math.sin(t * Math.PI) * lift;
    p.x += rng.float(-1, 1) * wob;
    p.z += rng.float(-1, 1) * wob;
    p.y += rng.float(-1, 1) * wob * 0.5;
    ctrl.push(p);
  }
  ctrl.push(to.clone());
  return ctrl;
}

/**
 * Deciduous tree. spec:
 *  trunkH, trunkR, lean, crown { cy, rx, ry, rz, lobe, under }, limbs, cluster { r, cover, squash, k },
 *  roots, rootR, twigs, low (side limbs), bark: { rough }, barkBlend (0..1 ramp2 on the trunk, birch marks)
 * Returns { bark: Geo, leaves: Geo, tips, crown, height, fork }
 */
export function deciduous(spec, seed = 1) {
  const rng = new Rng(seed * 7919 + 13);
  const bark = new Geo();
  const twigs = new Geo(); // fine branches: only drawn when the leaves are gone
  // the finest fan of twigs (round F): still grown, so the random stream and every crown stay as they were, but never
  // built. Drawn, they made a dense net of 1 px lines over the winter snow.
  const fine = new Geo();
  const leaves = new Geo();
  const crown = { lobe: 0.2, under: 0.5, rz: spec.crown.rx, ...spec.crown };
  const tips = [];
  const markFn = spec.marks ? spec.marks(rng) : null;

  // ---- trunk ----
  const lean = spec.lean ?? 0.2;
  const la = rng.float(0, Math.PI * 2);
  const fork = V(Math.cos(la) * lean * spec.trunkH * 0.12, spec.trunkH, Math.sin(la) * lean * spec.trunkH * 0.12);
  const trunkCtrl = [V(0, -0.35, 0), V(0, 0.4, 0)];
  for (let i = 1; i <= 3; i++) {
    const t = i / 3;
    trunkCtrl.push(V(fork.x * t * t + rng.float(-1, 1) * 0.05 * spec.trunkR, spec.trunkH * t, fork.z * t * t + rng.float(-1, 1) * 0.05 * spec.trunkR));
  }
  const trunkPts = smoothPath(trunkCtrl, spec.trunkK ?? 3);
  const tr = trunkPts.map((p) => {
    const t = clamp(p.y / spec.trunkH, 0, 1);
    // flare at the base, then a gentle taper to the fork
    return spec.trunkR * (lerp(1.0, spec.forkTaper ?? 0.72, t) + 0.55 * Math.exp(-Math.max(0, p.y + 0.1) / (spec.trunkR * 1.2)));
  });
  tube(bark, trunkPts, tr, { sides: spec.trunkSides ?? 9, rough: 0.12, light: (t) => -0.02, blend: markFn ? (t, j, i) => markFn(t, j, i) : (t) => (t < 0.06 ? 0.6 : 0), cap: false });

  // ---- roots: a splayed flare of claws over the ground, thick where they leave the trunk ----
  const nr = spec.roots ?? rng.int(6, 7);
  for (let i = 0; i < nr; i++) {
    const a = (i / nr) * Math.PI * 2 + rng.float(-0.3, 0.3);
    const len = spec.trunkR * rng.float(1.7, 2.6) * (spec.rootLen ?? 1.35);
    const ca = Math.cos(a), sa = Math.sin(a);
    const r0 = spec.trunkR * rng.float(0.56, 0.72);
    const pts = smoothPath([
      V(ca * spec.trunkR * 0.3, 0.5 * spec.trunkR + 0.16, sa * spec.trunkR * 0.3),
      V(ca * spec.trunkR * 0.95, 0.12, sa * spec.trunkR * 0.95),
      V(ca * len * 0.62 + rng.float(-0.1, 0.1), 0.01, sa * len * 0.62 + rng.float(-0.1, 0.1)),
      V(ca * len, -0.08, sa * len),
    ], 2);
    tube(bark, pts, pts.map((p, k) => r0 * Math.pow(1 - k / pts.length, 1.4) + 0.04), { sides: 5, light: -0.04, blend: markFn ? 0 : 1, cap: true });
  }

  // ---- limbs, branches, twigs ----
  const nLimbs = spec.limbs ?? 4;
  const twigR = spec.twigR ?? 0.026;
  const a0 = rng.float(0, Math.PI * 2);
  const limbR0 = spec.trunkR * (spec.forkTaper ?? 0.72) * 0.68;
  const grow = (from, dir, depth, r0, reach) => {
    // target on/near the envelope in direction dir from the crown centre
    const d = dir.clone().normalize();
    let target;
    if (depth >= 3) {
      target = from.clone().addScaledVector(d, reach);
      // keep fine twigs inside the crown so they never poke through the leaves
      const c = crownC(crown);
      const dirc = target.clone().sub(c);
      const lim = envelope(crown, dirc.clone().normalize(), seed).sub(c).length() * (spec.twigIn ?? 0.95);
      if (dirc.length() > lim) target = c.add(dirc.setLength(lim));
    } else {
      const env = envelope(crown, d, seed);
      target = crownC(crown).lerp(env, reach);
    }
    const len = from.distanceTo(target);
    if (len < 0.15) return;
    let pts;
    if (depth === 0) pts = smoothPath(bend(from, target, rng, len * (spec.arch ?? 0.12), len * 0.06, 4), 2);
    else if (depth === 1) pts = smoothPath(bend(from, target, rng, len * (spec.arch ?? 0.12), len * 0.07, 3), 1);
    else if (depth === 2) pts = bend(from, target, rng, len * 0.08, len * 0.06, 2);
    else pts = [from.clone(), target];
    const r1 = depth === 0 ? r0 * 0.4 : depth === 1 ? Math.max(twigR * 1.5, r0 * 0.35) : depth === 2 ? twigR : twigR * 0.85;
    const radii = pts.map((_, k) => lerp(r0, r1, k / (pts.length - 1)));
    // thin branch ends lift towards the bark ramp's top tones (round F): the summer row tops out at a dark brown, so
    // nothing changes under the leaves, while the winter row's top tones are a grey-brown haze, so bare branches fade
    // out into their twigs instead of drawing a net of 1 px dark lines over the snow
    const light = depth >= 2 ? depth * 0.02 : (t, j, i) => depth * 0.02 + 0.6 * smoothstep(0.15, 0.06, radii[i]);
    // (birch: the limbs carry the dark marks; its twigs stay on the pale bark ramp, a light haze when bare)
    tube(depth >= 3 ? fine : depth >= 2 ? twigs : bark, pts, radii, { sides: depth === 0 ? 6 : depth === 1 ? 4 : 3, light, blend: markFn ? (depth === 0 ? (t, j, i) => markFn(t * 0.5 + 0.5, j, i) : depth === 1 ? 1 : 0) : 0, cap: true });
    if (depth >= 3 || (depth === 2 && !(spec.fine ?? true))) {
      tips.push(pts[pts.length - 1].clone());
      return;
    }
    if (depth === 2) {
      // fine twigs fanning out of the tip (they make the winter silhouette)
      const tip = pts[pts.length - 1];
      tips.push(tip.clone());
      const nf = rng.int(2, 3);
      for (let c = 0; c < nf; c++) {
        const side = V(rng.float(-1, 1), rng.float(-0.2, 1), rng.float(-1, 1)).normalize();
        const nd = d.clone().addScaledVector(side, 0.7).normalize();
        grow(tip, nd, 3, twigR, rng.float(0.25, 0.5) * (spec.fineLen ?? 1));
      }
      const mid = pts[1] || pts[0];
      const side = V(rng.float(-1, 1), rng.float(0, 1), rng.float(-1, 1)).normalize();
      grow(mid, d.clone().addScaledVector(side, 0.9).normalize(), 3, twigR, rng.float(0.3, 0.55) * (spec.fineLen ?? 1));
      return;
    }
    // children
    const nKids = depth === 0 ? rng.int(2, 3) : rng.int(spec.twigs?.[0] ?? 2, spec.twigs?.[1] ?? 4);
    for (let c = 0; c < nKids; c++) {
      const t = depth === 0 ? lerp(0.45, 1.0, (c + 0.5) / nKids) : lerp(0.35, 1.0, (c + rng.float(0.2, 0.8)) / nKids);
      const idx = Math.min(pts.length - 1, Math.round(t * (pts.length - 1)));
      const p = pts[idx];
      // spread around the parent direction
      const side = V(rng.float(-1, 1), rng.float(-0.4, 0.9), rng.float(-1, 1)).normalize();
      const nd = d.clone().addScaledVector(side, depth === 0 ? 0.75 : 0.55).normalize();
      if (nd.y < -0.45) nd.y = -0.45;
      const rr = radii[idx] * (depth === 0 ? 0.62 : 0.55);
      grow(p, nd, depth + 1, Math.max(rr, twigR * 1.2), depth === 0 ? rng.float(0.8, 0.92) : rng.float(0.88, 0.95));
    }
  };
  for (let i = 0; i < nLimbs; i++) {
    const a = a0 + (i / nLimbs) * Math.PI * 2 + rng.float(-0.4, 0.4);
    const el = rng.float(spec.limbEl?.[0] ?? 0.35, spec.limbEl?.[1] ?? 0.8);
    const dir = V(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    grow(fork.clone(), dir, 0, limbR0 * rng.float(0.85, 1.05), rng.float(0.55, 0.72));
  }
  // a leader going straight up
  grow(fork.clone(), V(rng.float(-0.15, 0.15), 1, rng.float(-0.15, 0.15)), 0, limbR0 * 0.9, 0.7);
  // low side limbs off the trunk
  for (let i = 0; i < (spec.low ?? 1); i++) {
    const y = spec.trunkH * rng.float(0.6, 0.85);
    const a = rng.float(0, Math.PI * 2);
    const dir = V(Math.cos(a), rng.float(0.15, 0.45), Math.sin(a));
    grow(V(fork.x * (y / spec.trunkH) ** 2, y, fork.z * (y / spec.trunkH) ** 2), dir, 1, spec.trunkR * 0.3, 0.95);
  }

  // ---- canopy clusters ----
  if (spec.cluster) {
    const C = spec.cluster;
    const area = 4 * Math.PI * Math.pow((Math.pow(crown.rx * crown.ry, 1.6) * 2 + Math.pow(crown.rx * crown.rz, 1.6)) / 3, 1 / 1.6);
    const n = Math.round((area / (Math.PI * C.r * C.r)) * (C.cover ?? 1.3));
    const cn = crownNormalFn(crown);
    const dirs = sphereDirs(n, rng, 0.4);
    const center = crownC(crown);
    for (const d of dirs) {
      if (d.y < (C.minY ?? -0.8)) continue;
      const depth = rng.float(C.depth?.[0] ?? 0.8, C.depth?.[1] ?? 1.0);
      const p = envelope(crown, d, seed).sub(center).multiplyScalar(depth).add(center);
      const r = C.r * rng.float(0.8, 1.25) * (1 + d.y * 0.08);
      const ax = cn(p.x, p.y, p.z, V());
      const blend = rng.chance(C.mix ?? 0.07) ? 1 : 0; // lime clusters are a small share (reference: 2-5% lime flecks)
      // deeper clusters sit in the shade of the outer ones
      const light = rng.float(-0.04, 0.04) + d.y * (C.vgrad ?? 0.04) - (1 - depth) * (C.deepDark ?? 0.5);
      cluster(leaves, p, r, { axis: ax, squash: C.squash ?? 0.5, lump: 0.18, seed: rng.float(0, 100), canopyN: cn, k: C.k ?? 0.35, light, blend, low: C.low });
    }
    // inner fill so you never see through, darker
    const ni = Math.round(n * (C.inner ?? 0.22));
    const dirs2 = sphereDirs(ni, rng, 0.5);
    for (const d of dirs2) {
      if (d.y < -0.7) continue;
      const p = envelope(crown, d, seed).sub(center).multiplyScalar(rng.float(0.62, 0.78)).add(center);
      cluster(leaves, p, C.r * rng.float(1.4, 1.9), { axis: cn(p.x, p.y, p.z, V()), squash: 0.8, lump: 0.15, seed: rng.float(0, 100), canopyN: cn, k: 0.7, light: -0.14, blend: rng.chance(0.4) ? 1 : 0, low: true });
    }
  }
  crownHeights(leaves);
  return { bark, twigs, leaves, tips, crown, seed, height: crown.cy + crown.ry * (1 + crown.lobe * 0.5), fork, trunkR: spec.trunkR };
}

/** Bare twigs only (no leaves) for a quick check. */
export function treeStats(t) {
  return { barkTris: t.bark.tris, leafTris: t.leaves.tris };
}

/**
 * Conifer: stacked serrated tiers around a thin trunk.
 * spec: { h, r (base tier radius), tiers, clear (trunk below the first tier), trunkR, droop, jag, lobes }
 */
export function conifer(spec, seed = 1) {
  const rng = new Rng(seed * 104729 + 7);
  const bark = new Geo();
  const leaves = new Geo();
  const h = spec.h;
  const clear = spec.clear ?? h * 0.12;
  tube(bark, [V(0, -0.3, 0), V(0, clear * 0.5, 0), V(0, h * 0.7, 0)], [spec.trunkR * 1.25, spec.trunkR, spec.trunkR * 0.45], { sides: 6, light: -0.04, cap: true });
  // a couple of root bumps
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng.float(-0.4, 0.4);
    tube(bark, [V(0, 0.25, 0), V(Math.cos(a) * spec.trunkR * 1.4, 0.05, Math.sin(a) * spec.trunkR * 1.4), V(Math.cos(a) * spec.trunkR * 2.4, -0.08, Math.sin(a) * spec.trunkR * 2.4)], [spec.trunkR * 0.5, spec.trunkR * 0.3, 0.03], { sides: 4, cap: true, light: -0.05 });
  }
  const nT = spec.tiers;
  const span = h - clear;
  for (let k = 0; k < nT; k++) {
    const t = k / (nT - 1);
    // tiers overlap: each tier's top sits above the next one's base
    const y0 = clear + span * Math.pow(t, 0.92) * 0.86;
    const R = spec.r * lerp(1, 0.16, Math.pow(t, 0.95)) * rng.float(0.94, 1.06);
    const th = Math.max(span / nT * (spec.tierH ?? 1.65), R * 0.9);
    tier(leaves, y0, R, th, spec, rng, k, t);
  }
  // top spike
  tier(leaves, h - span * 0.08, spec.r * 0.1, span * 0.12, { ...spec, lobes: 5, jag: 0.2 }, rng, nT, 1);
  return { bark, leaves, height: h, r: spec.r };
}

function tier(geo, y0, R, th, spec, rng, k, t) {
  // a skirt of needles: smooth cone with a lobed, slightly drooping rim; the leaf-cell shading
  // breaks it into needle clumps
  const lobes = Math.max(6, Math.round((spec.lobes ?? 12) * lerp(1, 0.5, t)));
  const n = lobes * 2;
  const droop = (spec.droop ?? 0.18) * th;
  const jag = spec.jag ?? 0.16;
  const rot = rng.float(0, Math.PI * 2);
  const lv = rng.float(-0.03, 0.03);
  const apex = geo.v(0, y0 + th, 0, 0, 1, 0, lv + 0.02, 0);
  const slope = th / R;
  const nrm = (a, up) => {
    const x = Math.cos(a) * slope, z = Math.sin(a) * slope;
    const l = Math.hypot(x, up, z);
    return [x / l, up / l, z / l];
  };
  const mid = [], rim = [], low = [];
  for (let i = 0; i < n; i++) {
    const tip = i % 2 === 0;
    const a = rot + (i / n) * Math.PI * 2 + (tip ? rng.float(-0.06, 0.06) : 0);
    const rr = R * (tip ? rng.float(0.93, 1.07) : 1 - jag * rng.float(0.7, 1.2));
    const ca = Math.cos(a), sa = Math.sin(a);
    const yr = y0 + (tip ? -droop * rng.float(0.6, 1.3) : droop * 0.3);
    let nn = nrm(a, tip ? 0.85 : 1.1);
    mid.push(geo.v(ca * rr * 0.55, y0 + th * 0.47, sa * rr * 0.55, ...nrm(a, 1.15), lv, 0));
    rim.push(geo.v(ca * rr, yr, sa * rr, ...nn, lv - 0.02, 0));
    // a lip under the rim so the edge has thickness
    low.push(geo.v(ca * rr * 0.9, yr - th * 0.1, sa * rr * 0.9, ca * 0.6, -0.8, sa * 0.6, lv - 0.2, 0));
  }
  const under = geo.v(0, y0 + th * 0.05, 0, 0, -1, 0, lv - 0.3, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    geo.tri(apex, mid[j], mid[i]);
    geo.tri(mid[i], mid[j], rim[j]);
    geo.tri(mid[i], rim[j], rim[i]);
    geo.tri(rim[i], rim[j], low[j]);
    geo.tri(rim[i], low[j], low[i]);
    geo.tri(low[i], low[j], under);
  }
}

/** a few leaf-coloured "dots" spread over a canopy (blossom, apples) */
export function canopyDots(model, n, r, seed, { minY = -0.2, out = 1.02, ry = r } = {}) {
  const rng = new Rng(seed);
  const g = new Geo();
  const dirs = sphereDirs(n, rng, 0.8);
  const c = crownC(model.crown);
  for (const d of dirs) {
    if (d.y < minY) continue;
    const p = envelope(model.crown, d, model.seed ?? 1).sub(c).multiplyScalar(out * rng.float(0.97, 1.03)).add(c);
    gem(g, p.x, p.y, p.z, r * rng.float(0.8, 1.2), ry * rng.float(0.8, 1.2), rng.float(-0.05, 0.08));
  }
  return g;
}

// ---- species ------------------------------------------------------------------------------------

/** birch bark: dark horizontal marks (ramp2) scattered up the trunk, denser near the base */
export const birchMarks = (rng) => {
  const rows = new Map();
  return (t, j, i) => {
    let r = rows.get(i);
    if (r === undefined) {
      r = { on: rng.chance(0.3 + (1 - t) * 0.25), a: rng.int(0, 8), w: rng.int(1, 4) };
      rows.set(i, r);
    }
    if (!r.on) return 0;
    const d = (j - r.a + 14) % 7;
    return d < r.w ? 1 : 0;
  };
};

/**
 * spec for a species variant. kind: oak | beech | maple | birch | apple. v = variant index.
 * form (oak, beech, maple): 'big' (default), 'tall' (the same crown, a little smaller, lifted onto a taller trunk)
 * or 'mid' (a medium tree: a crown about 45 px across on a trunk that shows about 25 px at ppu 12, like the
 * reference's mid trees, so the trunk and its soft shadow pool read on the lawn).
 */
export function speciesSpec(kind, v, form = 'big') {
  const base = baseSpec(kind, v);
  if (form === 'big' || !['oak', 'beech', 'maple'].includes(kind)) return base;
  const rng = new Rng(2000 + v * 37 + kind.length * 11);
  const j = (a, b) => rng.float(a, b);
  if (form === 'tall') {
    const k = j(0.88, 0.94);
    const lift = j(1.1, 1.4);
    const cr = base.crown;
    return { ...base, trunkH: base.trunkH + lift * 0.85, crown: { ...cr, cy: cr.cy + lift, rx: cr.rx * k, rz: cr.rz * k, ry: cr.ry * k }, low: 1 };
  }
  // mid: a round crown on a slim, clearly visible trunk
  const rx = j(1.2, 1.45);
  return { ...base, trunkH: j(2.6, 3.0), trunkR: j(0.2, 0.24), lean: 0.2, forkTaper: 0.78, limbs: 4, low: 0, limbEl: [0.5, 0.95], twigs: [2, 4], crown: { cy: j(4.0, 4.35), rx, rz: rx * j(0.92, 1.05), ry: j(1.25, 1.45), lobe: 0.3, under: 0.4 }, cluster: { ...base.cluster, r: 0.66, cover: 1.2 } };
}

function baseSpec(kind, v) {
  const rng = new Rng(1000 + v * 31 + kind.length * 7);
  const j = (a, b) => rng.float(a, b);
  if (kind === 'oak') {
    const rx = j(3.4, 4.2);
    return { trunkH: j(2.0, 2.4), trunkR: j(0.38, 0.46), lean: 0.3, crown: { cy: j(4.1, 4.6), rx, rz: rx * j(0.9, 1.05), ry: j(2.1, 2.5), lobe: 0.34, under: 0.35 }, limbs: 5, low: 2, limbEl: [0.3, 0.7], twigs: [3, 5], cluster: { r: 1.0, cover: 1.15, depth: [0.9, 1.06], squash: 0.8, k: 0.88 } };
  }
  if (kind === 'beech') {
    const rx = j(2.8, 3.2);
    return { trunkH: j(2.4, 2.8), trunkR: j(0.3, 0.36), lean: 0.15, forkTaper: 0.8, crown: { cy: j(4.7, 5.2), rx, rz: rx * j(0.92, 1.05), ry: j(2.0, 2.4), lobe: 0.34, under: 0.35 }, limbs: 5, low: 1, limbEl: [0.45, 0.9], twigs: [3, 5], cluster: { r: 0.95, cover: 1.15, depth: [0.9, 1.05], squash: 0.8, k: 0.88 } };
  }
  if (kind === 'maple') {
    const rx = j(2.8, 3.2);
    return { trunkH: j(1.9, 2.2), trunkR: j(0.31, 0.36), lean: 0.25, crown: { cy: j(3.8, 4.2), rx, rz: rx * j(0.92, 1.05), ry: j(2.0, 2.3), lobe: 0.34, under: 0.35 }, limbs: 4, low: 1, limbEl: [0.35, 0.8], twigs: [3, 4], cluster: { r: 0.9, cover: 1.15, depth: [0.9, 1.05], squash: 0.8, k: 0.88 } };
  }
  if (kind === 'birch') {
    const rx = j(2.0, 2.4);
    return { trunkH: j(3.4, 4.2), trunkR: j(0.15, 0.19), lean: 0.4, forkTaper: 0.75, trunkSides: 7, trunkK: 9, rootLen: 0.7, roots: 4, marks: birchMarks, crown: { cy: j(5.8, 6.4), rx, rz: rx * j(0.9, 1.1), ry: j(1.9, 2.3), lobe: 0.34, under: 0.5 }, limbs: 5, low: 2, limbEl: [0.75, 1.15], arch: 0.06, twigR: 0.022, twigs: [3, 5], twigIn: 0.88, fineLen: 0.7, cluster: { r: 0.62, cover: 0.8, depth: [0.82, 1.03], squash: 0.75, k: 0.65, minY: -0.6, inner: 0.1 } };
  }
  if (kind === 'apple') {
    const rx = j(2.1, 2.5);
    return { trunkH: j(1.3, 1.6), trunkR: j(0.17, 0.21), lean: 0.5, forkTaper: 0.8, rootLen: 0.6, roots: 4, crown: { cy: j(2.9, 3.2), rx, rz: rx * j(0.9, 1.05), ry: rx * j(0.62, 0.68), lobe: 0.32, under: 0.35 }, limbs: 5, low: 0, limbEl: [0.2, 0.6], arch: 0.18, twigR: 0.02, twigs: [3, 5], cluster: { r: 0.72, cover: 1.15, depth: [0.9, 1.04], squash: 0.8, k: 0.86 } };
  }
  throw new Error(`unknown species ${kind}`);
}

/**
 * The hero oak: big, broad, with one strong horizontal limb that reaches out over the swing.
 * swingDir: unit [dx, dz] from the trunk towards the swing; reach: metres to the swing point;
 * hang: height of the branch underside above the oak's base at the swing.
 */
export function heroOak(seed, swingDir, reach, hang) {
  // the crown leans a little east of the trunk (towards the screen's right in the default view), so from
  // azimuth 45 it no longer hides the far end of the apiary behind it
  const spec = { trunkH: 5.0, trunkR: 0.62, lean: 0.12, forkTaper: 0.72, roots: 7, rootLen: 1.25, crown: { cy: 9.0, rx: 5.3, rz: 5.0, ry: 3.1, lobe: 0.3, under: 0.32, ox: 1.7, oz: -0.9 }, limbs: 6, low: 1, limbEl: [0.2, 0.6], twigs: [3, 5], twigR: 0.028, cluster: { r: 1.2, cover: 1.15, depth: [0.9, 1.05], squash: 0.8, k: 0.86, minY: -0.62 } };
  const m = deciduous(spec, seed);
  // the swing limb: leaves the trunk a little below the fork, runs level out past the swing point,
  // then sweeps up and sideways into the crown (so its line reads from the usual camera angles)
  const rng = new Rng(seed + 99);
  const dx = swingDir[0], dz = swingDir[1];
  const sx = -dz, sz = dx; // sideways
  const r0 = 0.32;
  const yb = hang + 0.22; // centre line above the hanging point (the ropes hang from its underside)
  const start = V(dx * 0.35, yb - 0.45, dz * 0.35);
  const P = (a, side, y) => V(dx * a + sx * side, y, dz * a + sz * side);
  const pts = smoothPath([
    start,
    P(1.3, 0.05, yb - 0.1),
    P(reach - 0.3, 0.12, yb + 0.02),
    P(reach + 0.8, 0.45, yb + 0.22),
    P(reach + 1.6, 1.2, yb + 1.0),
    P(reach + 1.9, 2.0, yb + 2.2),
  ], 4);
  const radii = pts.map((p, k) => lerp(r0, 0.08, Math.pow(k / (pts.length - 1), 0.85)));
  const v0 = m.bark.count;
  tube(m.bark, pts, radii, { sides: 7, cap: true, rough: 0.06 });
  // round F: the swing limb reads as a lit branch at the play zoom, not a dark hook: its upper side lifts a step and
  // takes the warm root-brown ramp (ramp2), the underside keeps the dark bark the ropes hang from
  for (let v = v0, n = m.bark.count; v < n; v++) {
    const up = smoothstep(0.15, 0.75, m.bark.n[v * 3 + 1]);
    m.bark.c[v * 3] += 0.14 * up;
    m.bark.c[v * 3 + 1] = Math.max(m.bark.c[v * 3 + 1], up);
  }
  // a second low limb the other way, for the sprawling oak look from the other sides
  {
    const a = Math.atan2(dz, dx) + Math.PI * 0.85;
    const ex = Math.cos(a), ez = Math.sin(a);
    const q = smoothPath([V(ex * 0.3, yb + 0.3, ez * 0.3), V(ex * 1.8, yb + 0.6, ez * 1.8), V(ex * 3.6, yb + 1.5, ez * 3.6), V(ex * 4.6, yb + 2.8, ez * 4.6)], 4);
    tube(m.bark, q, q.map((p, k) => lerp(0.28, 0.08, k / (q.length - 1))), { sides: 6, cap: true, rough: 0.06 });
  }
  // twigs at the limb's end (its leaves are part of the crown above)
  const tip = pts[pts.length - 1];
  for (let i = 0; i < 4; i++) {
    const a = rng.float(0, Math.PI * 2);
    const tgt = tip.clone().add(V(Math.cos(a) * 0.9, rng.float(0.2, 0.8), Math.sin(a) * 0.9));
    tube(m.twigs, smoothPath([tip.clone(), tip.clone().lerp(tgt, 0.5).add(V(0, 0.15, 0)), tgt], 2), [0.06, 0.045, 0.035, 0.03, 0.028], { sides: 3, cap: true });
  }
  // where the ropes hang (just under the limb, right over the swing)
  let best = pts[0], bd = Infinity;
  for (const p of pts) {
    const d = Math.abs(p.x * dx + p.z * dz - reach);
    if (d < bd) { bd = d; best = p; }
  }
  const k = pts.indexOf(best);
  m.hangPoint = V(dx * reach, best.y - radii[k], dz * reach);
  m.branchDir = [dx, dz];
  m.limb = { pts, radii, reach };
  return m;
}

/**
 * What hides a point from a camera looking along -view (view = unit vector from the scene towards the
 * camera): the triangles of some Geos (tree-local), projected along view into a coarse 2D grid.
 * Returns hidden(p) -> true when a triangle lies between p and the camera.
 */
export function viewBlocker(geos, view, cell = 0.3) {
  const c = view.clone().normalize();
  const r = new THREE.Vector3().crossVectors(c, UP).normalize();
  const u = new THREE.Vector3().crossVectors(r, c).normalize();
  const tris = [];
  const grid = new Map();
  const key = (i, j) => i * 8192 + j;
  for (const g of geos) {
    const P = g.p;
    for (let k = 0; k < g.i.length; k += 3) {
      const t = new Float32Array(9);
      for (let q = 0; q < 3; q++) {
        const o = g.i[k + q] * 3;
        const x = P[o], y = P[o + 1], z = P[o + 2];
        t[q * 3] = x * r.x + y * r.y + z * r.z;
        t[q * 3 + 1] = x * u.x + y * u.y + z * u.z;
        t[q * 3 + 2] = x * c.x + y * c.y + z * c.z;
      }
      const n = tris.length;
      tris.push(t);
      const i0 = Math.floor(Math.min(t[0], t[3], t[6]) / cell), i1 = Math.floor(Math.max(t[0], t[3], t[6]) / cell);
      const j0 = Math.floor(Math.min(t[1], t[4], t[7]) / cell), j1 = Math.floor(Math.max(t[1], t[4], t[7]) / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const kk = key(i, j);
        if (!grid.has(kk)) grid.set(kk, []);
        grid.get(kk).push(n);
      }
    }
  }
  return (p) => {
    const pu = p.x * r.x + p.y * r.y + p.z * r.z, pv = p.x * u.x + p.y * u.y + p.z * u.z, pd = p.x * c.x + p.y * c.y + p.z * c.z;
    const list = grid.get(key(Math.floor(pu / cell), Math.floor(pv / cell)));
    if (!list) return false;
    for (const n of list) {
      const t = tris[n];
      const x0 = t[0], y0 = t[1], x1 = t[3], y1 = t[4], x2 = t[6], y2 = t[7];
      const den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(den) < 1e-9) continue;
      const a = ((y1 - y2) * (pu - x2) + (x2 - x1) * (pv - y2)) / den;
      const b = ((y2 - y0) * (pu - x2) + (x0 - x2) * (pv - y2)) / den;
      const g = 1 - a - b;
      if (a < 0 || b < 0 || g < 0) continue;
      if (a * t[2] + b * t[5] + g * t[8] > pd + 0.03) return true;
    }
    return false;
  };
}

/**
 * A bush: a lumpy mound of a few big leaf clusters (one on top, the rest round the sides), lit as one
 * mass, so the outline scallops like the trees' crowns. rx, ry = mound radii, r = cluster radius.
 * Returns the deciduous model shape (crown for canopyDots, leaves; bark and twigs empty).
 */
export function bush(seed, rx = 0.8, ry = 0.62, r = 0.42) {
  const rng = new Rng(seed * 7919 + 13);
  const leaves = new Geo();
  const crown = { cy: ry * 0.72, rx, rz: rx * 0.92, ry, lobe: 0.24, under: 0.3 };
  const cn = crownNormalFn(crown);
  const n = rng.int(4, 5);
  const a0 = rng.float(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    let p, br;
    if (i === 0) {
      p = V(rng.float(-0.1, 0.1) * rx, crown.cy + ry * 0.2, rng.float(-0.1, 0.1) * rx);
      br = r * rng.float(1.3, 1.45);
    } else {
      const a = a0 + (i / (n - 1)) * Math.PI * 2 + rng.float(-0.35, 0.35);
      const d = rx * rng.float(0.42, 0.58);
      p = V(Math.cos(a) * d, crown.cy * rng.float(0.5, 0.8), Math.sin(a) * d * 0.92);
      br = r * rng.float(1.05, 1.3);
    }
    const light = rng.float(-0.04, 0.04) - (i === 0 ? 0 : 0.03);
    cluster(leaves, p, br, { axis: cn(p.x, p.y, p.z, V()), squash: 0.85, lump: 0.2, seed: rng.float(0, 100), canopyN: cn, k: 0.6, light, blend: rng.chance(0.2) ? 1 : 0 });
  }
  crownHeights(leaves);
  return { bark: new Geo(), twigs: new Geo(), leaves, tips: [], crown, seed, height: crown.cy + ry, fork: V(), trunkR: 0.05 };
}

/**
 * A trimmed hedge segment along x (len): a row of overlapping leaf clusters every 0.6 m with a gently
 * undulating top, over a lower row that fills the base. Lit as one long mass.
 */
export function hedge(seed, len = 2.2, h = 1.2, d = 0.9) {
  const rng = new Rng(seed);
  const leaves = new Geo();
  const hw = len / 2;
  // the hedge's overall normal: a rounded box (so the blobs are lit as one mass)
  const boxN = (x, y, z, out) => {
    const cx = Math.max(-hw + 0.3, Math.min(hw - 0.3, x)), cy = Math.max(0.3, Math.min(h - 0.35, y));
    out.set(x - cx, (y - cy) + 0.15, z);
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    return out.normalize();
  };
  const n = Math.max(3, Math.round(len / 0.6));
  for (let i = 0; i <= n; i++) {
    const x = -hw + (len * i) / n + rng.float(-0.06, 0.06);
    const r = rng.float(0.45, 0.6);
    const y = h - r * 0.75 + rng.float(-0.12, 0.12);
    const p = V(x, y, rng.float(-0.06, 0.06));
    cluster(leaves, p, r, { axis: boxN(p.x, p.y + 1, p.z, V()), squash: 0.85, lump: 0.18, seed: rng.float(0, 100), canopyN: boxN, k: 0.55, light: rng.float(-0.03, 0.03), blend: 0 });
    if (i < n) {
      const q = V(x + len / n / 2, 0.38, rng.float(-0.05, 0.05));
      cluster(leaves, q, rng.float(0.5, 0.58), { axis: V(0, 1, 0), squash: 0.9, lump: 0.15, seed: rng.float(0, 100), canopyN: boxN, k: 0.6, light: -0.06, blend: 0, low: true });
    }
  }
  crownHeights(leaves);
  return { leaves };
}

/**
 * The owl's perch on the hero oak: the top of the swing limb where the whole bird shows from the usual
 * view (azimuth 45, 30 degrees up): clear of this oak's leaves and bark and of the crowns of the trees
 * around it, and off the swing's ropes. oak = { m (heroOak model), gy, x, z }; trees = flora's list.
 * Returns a world point { x, y, z, ry, clear } (clear: every probe of the bird is in view) or null.
 */
export function owlPerch(oak, trees = []) {
  const { m, gy, x: ox, z: oz } = oak;
  if (!m?.limb) return null;
  const view = V(Math.sin(Math.PI / 4) * Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), Math.cos(Math.PI / 4) * Math.cos(Math.PI / 6));
  const hidden = viewBlocker([m.leaves, m.bark], view);
  const { pts, radii, reach } = m.limb;
  const [dx, dz] = m.branchDir;
  const side = V(view.z, 0, -view.x).normalize();
  const others = trees.filter((t) => !t.hero && Math.hypot(t.x - ox, t.z - oz) < 26);
  // another tree's crown (a ball of radius r under its top) between the point and the camera
  const crownHides = (wx, wy, wz) => others.some((t) => {
    const cx = t.x - wx, cy = t.top - t.r - wy, cz = t.z - wz;
    const along = cx * view.x + cy * view.y + cz * view.z;
    return along > 0 && cx * cx + cy * cy + cz * cz - along * along < t.r * t.r * 0.85;
  });
  // feet, body, head and ear tufts of an owl about 0.5 m tall, plus its two sides
  const probes = [[0, 0.12], [0, 0.3], [0, 0.48], [-0.11, 0.28], [0.11, 0.28]];
  let best = null;
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1];
    const hor = Math.hypot(q.x - p.x, q.z - p.z);
    if (hor < 1e-4 || Math.abs(q.y - p.y) > 0.42 * hor) continue; // too steep to sit on
    for (let f = 0; f < 1; f += 0.25) {
      const c = p.clone().lerp(q, f);
      const a = c.x * dx + c.z * dz; // metres out from the trunk along the limb
      if (a < 0.95 || a > reach + 1.5 || Math.abs(a - reach) < 0.6) continue;
      const top = V(c.x, c.y + lerp(radii[k], radii[k + 1], f) * 0.92, c.z);
      let miss = 0;
      for (const [sd, h] of probes) {
        const pt = top.clone().addScaledVector(side, sd);
        pt.y += h;
        if (hidden(pt) || crownHides(ox + pt.x, gy + pt.y, oz + pt.z)) miss++;
      }
      const score = miss * 10 + a * 0.1; // all of it in view first, then the nearest the trunk
      if (!best || score < best.score) best = { score, miss, top };
    }
  }
  if (!best) return null;
  return { x: ox + best.top.x, y: gy + best.top.y, z: oz + best.top.z, ry: Math.atan2(dx, dz), clear: best.miss === 0 };
}

export { envelope };
