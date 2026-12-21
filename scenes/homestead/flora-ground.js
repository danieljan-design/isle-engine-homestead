import * as THREE from 'three';
import { Rng, lerp } from '../../engine/noise.js';
import { Geo, tube, cluster, gem, blade, stroke, quadAt, smoothPath } from './flora-geo.js';

// Small plants: grass tufts, clover, tall grass, wildflowers, ferns, mushrooms, lavender bushes,
// sunflowers, logs and stumps. Every builder returns a Geo modelled around (0, 0, 0) on the ground,
// to be instanced. Grass and flowers carry an aSplat ramp choice per vertex, so one material
// draws several colours (splat order is given next to each builder).

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---- grass: splat [blade, bladeLight, bladeDry, clover] -------------------------------------------

function bladeRamp(rng, dark = 0.68, light = 0.2) {
  const r = rng.next();
  return r < dark ? 0 : r < dark + light ? 1 : 2;
}

/**
 * lawn tuft: a clump of two or three small V, Y or W forks of 2-4 strokes, 3-6 px tall and a solid 1 px wide at
 * ppu 12 (the reference's dark blade scribbles), now and then a sunlit olive tip. Drawn with the lawn's dark
 * blade ramp. Round E: bigger and denser clumps (they read weak on the speckled lawn), in two-triangle strokes.
 */
export function lawnTuft(seed) {
  const rng = new Rng(seed);
  const g = new Geo();
  const groups = rng.int(2, 3);
  for (let k = 0; k < groups; k++) {
    const ox = k ? rng.float(-0.26, 0.26) : 0, oz = k ? rng.float(-0.26, 0.26) : 0;
    const n = rng.int(2, 4);
    const a0 = rng.float(0, Math.PI * 2);
    const hk = k ? rng.float(0.75, 0.95) : 1;
    for (let i = 0; i < n; i++) {
      // a V (two strokes leaning apart), a Y (a third, upright one between them) or a W (a fourth leaning off)
      const a = a0 + (i === 2 ? 0 : i === 3 ? rng.float(-1.7, 1.7) : (i ? 1 : -1) * rng.float(0.5, 0.9));
      const lean = i === 2 ? rng.float(0.0, 0.03) : rng.float(0.07, 0.16);
      g.ramp(bladeRamp(rng, 0.8, 0.06));
      stroke(g, ox + Math.cos(a) * 0.015, oz + Math.sin(a) * 0.015, rng.float(0.3, 0.54) * hk, 0.13, lean, a, rng.float(-0.03, 0.04));
    }
  }
  return g;
}

/** longer meadow tuft with a few dry blades and a seed stalk */
export function meadowTuft(seed) {
  const rng = new Rng(seed);
  const g = new Geo();
  const n = rng.int(6, 9);
  const a0 = rng.float(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2 + rng.float(-0.4, 0.4);
    const d = rng.float(0.02, 0.13);
    g.ramp(bladeRamp(rng, 0.6, 0.22));
    blade(g, Math.cos(a) * d, Math.sin(a) * d, rng.float(0.24, 0.5), 0.08, rng.float(0.06, 0.18), a + rng.float(-0.3, 0.3), rng.float(-0.05, 0.05));
  }
  if (rng.chance(0.6)) {
    const a = rng.float(0, Math.PI * 2);
    g.ramp(2);
    const h = rng.float(0.5, 0.66);
    blade(g, 0, 0, h, 0.07, 0.09, a);
    gem(g, Math.cos(a) * 0.09, h - 0.05, Math.sin(a) * 0.09, 0.026, 0.06, 0.05);
  }
  return g;
}

/**
 * autumn weed (round D: dock and sorrel gone to seed, the reference meadow's rust-brown sprigs): a stalk with a
 * side branch or two, rust-brown leaves fanned low and up the stalk, a seed head on top. 4-7 px tall at ppu 12,
 * about 30 triangles. stalk false (round E, half the sprigs): only the rust leaves, fanned from the base as a low
 * rosette, so the meadow carries fewer thin dark lines. Splat [weedStem, weedRust, weedRust, weedStem]; instance
 * in 90 degree steps.
 */
export function weedSprig(seed, stalk = true) {
  const rng = new Rng(seed);
  const g = new Geo();
  const h = rng.float(0.36, 0.58);
  const a0 = rng.float(0, Math.PI * 2);
  if (stalk) {
    g.ramp(0);
    blade(g, 0, 0, h, 0.08, rng.float(0.02, 0.06), a0);
    const nb = rng.int(1, 2);
    for (let i = 0; i < nb; i++) {
      const a = a0 + (i ? 1 : -1) * rng.float(0.6, 1.1);
      blade(g, Math.cos(a) * 0.02, Math.sin(a) * 0.02, h * rng.float(0.4, 0.6), 0.07, rng.float(0.08, 0.14), a, 0, 0, h * rng.float(0.3, 0.5));
    }
  }
  g.ramp(1);
  const nl = rng.int(3, 5);
  for (let i = 0; i < nl; i++) {
    const a = a0 + (i / nl) * Math.PI * 2 + rng.float(-0.4, 0.4);
    blade(g, 0, 0, rng.float(0.12, 0.2) * (stalk ? 1 : 1.3), 0.11, rng.float(0.14, 0.22), a, rng.float(-0.04, 0.06), 0, stalk && i >= 2 ? h * rng.float(0.25, 0.6) : 0);
  }
  if (stalk) {
    const ta = a0 + Math.PI;
    gem(g, Math.cos(a0) * 0.03, h - 0.02, Math.sin(a0) * 0.03, 0.04, 0.06, -0.06);
    if (rng.chance(0.5)) gem(g, Math.cos(ta) * 0.05, h * 0.55, Math.sin(ta) * 0.05, 0.035, 0.05, -0.04);
  }
  return g;
}

/** clover patch: round three-leaf clovers flat on the ground, a blade or two */
export function cloverPatch(seed) {
  const rng = new Rng(seed);
  const g = new Geo();
  const n = rng.int(4, 7);
  for (let i = 0; i < n; i++) {
    const cx = rng.float(-0.16, 0.16), cz = rng.float(-0.16, 0.16);
    const y = rng.float(0.02, 0.06);
    const rot = rng.float(0, Math.PI * 2);
    g.ramp(3);
    for (let k = 0; k < 3; k++) {
      const a = rot + (k / 3) * Math.PI * 2;
      const lx = cx + Math.cos(a) * 0.035, lz = cz + Math.sin(a) * 0.035;
      const s = 0.03;
      quadAt(g, lx, y + 0.005 * k, lz, s, 0, 0, 0, 0, s, 0, 1, 0, rng.float(-0.04, 0.08));
    }
  }
  for (let i = 0; i < 2; i++) {
    g.ramp(bladeRamp(rng));
    const a = rng.float(0, Math.PI * 2);
    blade(g, rng.float(-0.1, 0.1), rng.float(-0.1, 0.1), rng.float(0.12, 0.24), 0.08, 0.04, a);
  }
  return g;
}

/** tall grass clump, arching blades */
export function tallGrass(seed) {
  const rng = new Rng(seed);
  const g = new Geo();
  const n = rng.int(10, 15);
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2);
    const d = rng.float(0, 0.18);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = rng.float(0.45, 0.85);
    const lean = rng.float(0.08, 0.26);
    const r = bladeRamp(rng, 0.5, 0.2);
    g.ramp(r);
    // two-segment blade that bends over
    const ca = Math.cos(a), sa = Math.sin(a);
    const w = 0.04;
    const alongX = Math.abs(ca) < Math.abs(sa);
    const px = alongX ? w : 0, pz = alongX ? 0 : w;
    const mx = x + ca * lean * 0.35, mz = z + sa * lean * 0.35, my = h * 0.62;
    const tx = x + ca * lean, tz = z + sa * lean;
    const b0 = g.v(x - px, 0, z - pz, 0, 1, 0, 0, 0);
    const b1 = g.v(x + px, 0, z + pz, 0, 1, 0, 0, 0);
    const m0 = g.v(mx - px * 0.7, my, mz - pz * 0.7, 0, 1, 0, 0.02, 0);
    const m1 = g.v(mx + px * 0.7, my, mz + pz * 0.7, 0, 1, 0, 0.02, 0);
    const t = g.v(tx, h, tz, 0, 1, 0, 0.05, 0);
    g.quad(b0, b1, m1, m0);
    g.tri(m0, m1, t);
  }
  // seed heads
  for (let i = 0; i < rng.int(1, 3); i++) {
    const a = rng.float(0, Math.PI * 2);
    g.ramp(2);
    const h = rng.float(0.7, 0.95);
    blade(g, 0, 0, h, 0.07, 0.12, a);
    gem(g, Math.cos(a) * 0.11, h - 0.03, Math.sin(a) * 0.11, 0.026, 0.07, 0.06);
  }
  return g;
}

// ---- wildflowers: splat A [stem, fRed, fWhite, fYellow], B [stem, fViolet, fPink, fBlue] --------

/**
 * A clump of wildflowers: 3-5 shaded blooms 4-6 art px across at ppu 12 on short stems, each over a
 * rosette of flat leaves. A bloom is a darker lower gem, a smaller lighter gem on top and a dark centre
 * (lit top, darker under-edge). slots: colour slots (1..3) to use; kind: 'poppy' | 'daisy' | 'button' |
 * 'spike' (a spike is two blooms stacked on a taller stem).
 */
export function flowerCluster(seed, slots, kind = 'button', n = 4) {
  const rng = new Rng(seed);
  const g = new Geo();
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2);
    const d = i === 0 ? rng.float(0, 0.06) : rng.float(0.12, 0.42);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = kind === 'spike' ? rng.float(0.3, 0.42) : rng.float(0.15, 0.27);
    // the leafy rosette under the bloom (stem slot): 3-4 flat leaves lying near the ground
    g.ramp(0);
    const nl = rng.int(3, 4);
    const la = rng.float(0, Math.PI * 2);
    for (let k = 0; k < nl; k++) {
      const b = la + (k / nl) * Math.PI * 2 + rng.float(-0.35, 0.35);
      const L = rng.float(0.16, 0.24);
      const cb = Math.cos(b), sb = Math.sin(b);
      const y0 = 0.025 + k * 0.006;
      const w = L * 0.38;
      const lt = rng.float(-0.16, -0.06); // a dark leafy rosette under the blooms
      const v0 = g.v(x, y0, z, 0, 1, 0, lt - 0.04, 0);
      const v1 = g.v(x + cb * L * 0.5 - sb * w, y0 + 0.03, z + sb * L * 0.5 + cb * w, 0, 1, 0, lt, 0);
      const v2 = g.v(x + cb * L, y0 + 0.01, z + sb * L, 0, 1, 0, lt + 0.03, 0);
      const v3 = g.v(x + cb * L * 0.5 + sb * w, y0 + 0.03, z + sb * L * 0.5 - cb * w, 0, 1, 0, lt, 0);
      g.quad(v0, v1, v2, v3);
    }
    // stem
    const lean = rng.float(0.0, 0.04);
    const ang = rng.float(0, Math.PI * 2);
    blade(g, x, z, h, 0.07, lean, ang, -0.04);
    const hx = x + Math.cos(ang) * lean, hz = z + Math.sin(ang) * lean;
    const slot = slots[i % slots.length];
    g.ramp(slot);
    const R = kind === 'poppy' ? rng.float(0.17, 0.22) : rng.float(0.13, 0.18);
    // (round E: the lit top and the centre sit on the body, so they are upper halves only: 8 fewer tris a bloom)
    const bloom = (y, r) => {
      gem(g, hx, y, hz, r, r * 0.55, -0.1); // body and darker under-edge
      gem(g, hx, y + 0.03, hz, r * 0.68, r * 0.42, 0.08, 0, true); // lit top
      gem(g, hx, y + 0.03 + r * 0.42, hz, 0.035, 0.02, -0.45, 0, true); // dark centre
    };
    if (kind === 'spike') {
      bloom(h - 0.02, R * 0.8);
      bloom(h - 0.02 - R * 1.1, R * 0.9);
    } else if (kind === 'daisy' && slots.includes(3) && slot !== 3) {
      // a cream bloom with a peach eye
      gem(g, hx, h, hz, R, R * 0.5, -0.06);
      gem(g, hx, h + 0.03, hz, R * 0.7, R * 0.38, 0.1, 0, true);
      g.ramp(3);
      gem(g, hx, h + 0.03 + R * 0.38, hz, 0.045, 0.025, 0.0, 0, true);
    } else bloom(h, R);
  }
  return g;
}

// ---- woodland floor --------------------------------------------------------------------------------

/** fern clump: arching fronds with notched edges. Plain geometry (fern ramp). */
export function fern(seed) {
  const rng = new Rng(seed);
  const g = new Geo();
  const n = rng.int(6, 9);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.float(-0.3, 0.3);
    const len = rng.float(0.45, 0.75);
    const up = rng.float(0.22, 0.38);
    const ca = Math.cos(a), sa = Math.sin(a);
    const segs = 5;
    let prevL = -1, prevR = -1, prevC = -1;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const r = len * t;
      const y = up * Math.sin(t * Math.PI * 0.85) + 0.02;
      const w = (k % 2 ? 0.09 : 0.06) * (1 - t * 0.85) + 0.008;
      const cx = ca * r, cz = sa * r;
      const nx = -sa, nz = ca;
      const lt = 0.04 * (1 - t) - (k % 2 ? 0 : 0.04);
      const L = g.v(cx + nx * w, y - 0.01, cz + nz * w, 0, 1, 0, lt, 0);
      const C = g.v(cx, y + 0.012, cz, ca * 0.2, 1, sa * 0.2, lt + 0.03, 0);
      const R = g.v(cx - nx * w, y - 0.01, cz - nz * w, 0, 1, 0, lt, 0);
      if (prevC >= 0) {
        g.quad(prevL, L, C, prevC);
        g.quad(prevC, C, R, prevR);
      }
      prevL = L; prevC = C; prevR = R;
    }
  }
  return g;
}

/** mushrooms: splat [mushStem, mushCap, fWhite-ish dots (mushStem light), mushBrown] */
export function mushrooms(seed, brown = false) {
  const rng = new Rng(seed);
  const g = new Geo();
  const n = rng.int(2, 5);
  for (let i = 0; i < n; i++) {
    const x = rng.float(-0.16, 0.16), z = rng.float(-0.16, 0.16);
    const h = rng.float(0.07, 0.17);
    const r = rng.float(0.065, 0.11) * (i === 0 ? 1.3 : 1);
    g.ramp(0);
    tube(g, [V(x, 0, z), V(x, h, z)], [r * 0.32, r * 0.26], { sides: 5, cap: false, light: 0.05 });
    g.ramp(brown ? 3 : 1);
    cluster(g, V(x, h + r * 0.15, z), r, { squash: 0.55, lump: 0.06, seed: i, low: true, light: 0.02 });
    if (!brown) {
      g.ramp(2);
      for (let k = 0; k < 3; k++) {
        const a = rng.float(0, Math.PI * 2), d = rng.float(0.2, 0.6) * r;
        gem(g, x + Math.cos(a) * d, h + r * 0.62 - d * 0.25, z + Math.sin(a) * d, 0.02, 0.012, 0.1);
      }
    }
  }
  return g;
}

/** fallen log lying along x, with moss on top (blend 1 = ramp2 moss) and cut ends (Geo `ends`) */
export function fallenLog(seed, len = 2.6, r = 0.28) {
  const rng = new Rng(seed);
  const bark = new Geo();
  const ends = new Geo();
  const pts = [];
  for (let i = 0; i <= 6; i++) pts.push(V(-len / 2 + (len * i) / 6, r * 0.9 + rng.float(-0.03, 0.03), rng.float(-0.04, 0.04)));
  const radii = pts.map((_, i) => r * (1 - i * 0.03));
  // moss on the upper side: vertices whose ring normal points up
  tube(bark, pts, radii, { sides: 9, cap: false, rough: 0.08, blend: (t, j) => { const a = (j / 9) * Math.PI * 2; return 0; } });
  // recolour moss by normal (tube writes normals; blend where ny > 0.45, patchy)
  for (let k = 0; k < bark.count; k++) {
    const ny = bark.n[k * 3 + 1];
    const x = bark.p[k * 3];
    const patch = Math.sin(x * 2.3 + seed) * 0.5 + 0.5;
    bark.c[k * 3 + 1] = ny > 0.35 && patch > 0.25 ? 1 : 0;
  }
  // a broken branch stub
  const sx = rng.float(-0.4, 0.4) * len;
  tube(bark, [V(sx, r * 1.4, 0), V(sx + 0.15, r * 1.4 + 0.35, 0.1)], [r * 0.25, r * 0.12], { sides: 4, cap: true });
  // end discs
  for (const sgn of [-1, 1]) {
    const e = sgn < 0 ? pts[0] : pts[pts.length - 1];
    const rr = sgn < 0 ? radii[0] : radii[radii.length - 1];
    const c = ends.v(e.x + sgn * 0.01, e.y, e.z, sgn, 0, 0, 0.1, 0);
    const ring = [];
    for (let j = 0; j < 9; j++) {
      const a = (j / 9) * Math.PI * 2;
      ring.push(ends.v(e.x + sgn * 0.01, e.y + Math.cos(a) * rr * 0.98, e.z + Math.sin(a) * rr * 0.98, sgn, 0, 0, -0.12, 0));
    }
    for (let j = 0; j < 9; j++) {
      if (sgn > 0) ends.tri(c, ring[j], ring[(j + 1) % 9]);
      else ends.tri(c, ring[(j + 1) % 9], ring[j]);
    }
  }
  return { bark, ends };
}

/** tree stump with roots and a cut top */
export function stump(seed, r = 0.38, h = 0.5) {
  const rng = new Rng(seed);
  const bark = new Geo();
  const top = new Geo();
  tube(bark, [V(0, -0.2, 0), V(0, h * 0.4, 0), V(0, h, 0)], [r * 1.25, r * 1.02, r], { sides: 9, cap: false, rough: 0.12 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng.float(-0.4, 0.4);
    const ca = Math.cos(a), sa = Math.sin(a);
    tube(bark, smoothPath([V(ca * r * 0.4, h * 0.45, sa * r * 0.4), V(ca * r * 1.05, 0.1, sa * r * 1.05), V(ca * r * 1.9, -0.05, sa * r * 1.9)], 2), [r * 0.42, r * 0.3, r * 0.2, 0.04, 0.03], { sides: 5, cap: true, blend: 1 });
  }
  const c = top.v(0, h + 0.005, 0, 0, 1, 0, 0.12, 0);
  const ring = [];
  for (let j = 0; j < 9; j++) {
    const a = (j / 9) * Math.PI * 2;
    ring.push(top.v(Math.cos(a) * r * 0.97, h + 0.005 + rng.float(-0.02, 0.02), Math.sin(a) * r * 0.97, 0, 1, 0, -0.1, 0));
  }
  for (let j = 0; j < 9; j++) top.tri(c, ring[(j + 1) % 9], ring[j]);
  return { bark, top };
}

// ---- lavender: splat [lavLeaf, lavender, stem, lavender] -------------------------------------------

export function lavenderBush(seed) {
  const rng = new Rng(seed);
  const g = new Geo();
  g.ramp(0);
  cluster(g, V(0, 0.12, 0), 0.3, { squash: 0.6, lump: 0.2, seed, light: -0.02 });
  cluster(g, V(rng.float(-0.1, 0.1), 0.14, rng.float(-0.1, 0.1)), 0.22, { squash: 0.7, lump: 0.2, seed: seed + 1, light: 0.02, low: true });
  const n = 44;
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * 0.32;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = rng.float(0.46, 0.7);
    const lean = d * 0.3;
    // green stem, then the purple flower head as a wider blade on top
    g.ramp(2);
    blade(g, x, z, h * 0.62, 0.065, lean * 0.55, a, -0.02, 0, 0.12);
    g.ramp(1);
    const sx = x + Math.cos(a) * lean * 0.55, sz = z + Math.sin(a) * lean * 0.55;
    blade(g, sx, sz, h * 0.42, 0.1, lean * 0.45, a, rng.float(-0.02, 0.08), 0, 0.12 + h * 0.5);
  }
  return g;
}

// ---- sunflowers: splat [sunLeaf, sunDisk, sunPetal, sunLeaf] ---------------------------------------

/** a sunflower; face = direction the head looks (radians, around y) */
export function sunflower(seed, h = 1.8) {
  const rng = new Rng(seed);
  const g = new Geo();
  g.ramp(0);
  const lean = rng.float(0.04, 0.12);
  const top = V(lean * 0.5, h, lean);
  tube(g, smoothPath([V(0, 0, 0), V(0.01, h * 0.5, lean * 0.3), top], 3), [0.055, 0.05, 0.045, 0.04, 0.036, 0.033, 0.03], { sides: 5, cap: false });
  // leaves: broad drooping blades
  for (let i = 0; i < 4; i++) {
    const y = h * (0.25 + i * 0.16);
    const a = i * 2.4 + rng.float(-0.3, 0.3);
    const ca = Math.cos(a), sa = Math.sin(a);
    const L = 0.38 - i * 0.04;
    const base = V(0, y, 0);
    const mid = V(ca * L * 0.55, y + 0.05, sa * L * 0.55);
    const tip = V(ca * L, y - 0.08, sa * L);
    const w = 0.12 - i * 0.012;
    const side = V(-sa * w, 0, ca * w);
    const a0 = g.v(base.x, base.y, base.z, 0, 1, 0, 0, 0);
    const m0 = g.v(mid.x + side.x, mid.y, mid.z + side.z, 0, 1, 0, 0.03, 0);
    const m1 = g.v(mid.x - side.x, mid.y, mid.z - side.z, 0, 1, 0, 0.03, 0);
    const t0 = g.v(tip.x, tip.y, tip.z, 0, 1, 0, -0.02, 0);
    g.tri(a0, m0, m1);
    g.tri(m0, t0, m1);
  }
  // head: faces +z (rotate the instance to aim it), tilted down a little
  const hc = top.clone().add(V(0, 0.04, 0.06));
  const tilt = 0.35;
  const fwd = V(0, -Math.sin(tilt), Math.cos(tilt));
  const upv = V(0, Math.cos(tilt), Math.sin(tilt));
  const right = V(1, 0, 0);
  const R = 0.2;
  // petals ring (behind the disc)
  g.ramp(2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const dir = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(upv, Math.sin(a));
    const c = hc.clone().addScaledVector(dir, R * 1.2).addScaledVector(fwd, -0.01);
    const along = dir.clone().multiplyScalar(0.095);
    const across = dir.clone().cross(fwd).multiplyScalar(0.05);
    quadAt(g, c.x, c.y, c.z, along.x, along.y, along.z, across.x, across.y, across.z, fwd.x, fwd.y, fwd.z, rng.float(-0.03, 0.06));
    // back side
    quadAt(g, c.x - fwd.x * 0.01, c.y - fwd.y * 0.01, c.z - fwd.z * 0.01, across.x, across.y, across.z, along.x, along.y, along.z, -fwd.x, -fwd.y, -fwd.z, -0.1);
  }
  // disc
  g.ramp(1);
  const cen = g.v(hc.x + fwd.x * 0.02, hc.y + fwd.y * 0.02, hc.z + fwd.z * 0.02, fwd.x, fwd.y, fwd.z, 0.04, 0);
  const ring = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const p = hc.clone().addScaledVector(right, Math.cos(a) * R).addScaledVector(upv, Math.sin(a) * R);
    const nn = fwd.clone().multiplyScalar(0.7).addScaledVector(right, Math.cos(a) * 0.3).addScaledVector(upv, Math.sin(a) * 0.3).normalize();
    ring.push(g.v(p.x, p.y, p.z, nn.x, nn.y, nn.z, -0.04, 0));
  }
  const back = g.v(hc.x - fwd.x * 0.06, hc.y - fwd.y * 0.06, hc.z - fwd.z * 0.06, -fwd.x, -fwd.y, -fwd.z, -0.1, 0);
  for (let i = 0; i < 10; i++) {
    g.tri(cen, ring[i], ring[(i + 1) % 10]);
    g.tri(back, ring[(i + 1) % 10], ring[i]);
  }
  return g;
}

/** fallen leaves (autumn): small flat leaves scattered over a patch, a few curled up */
export function leafLitter(seed, r = 1.3, n = 46) {
  const rng = new Rng(seed);
  const g = new Geo();
  for (let i = 0; i < n; i++) {
    const a = rng.float(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * r;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const s = rng.float(0.045, 0.07);
    const ra = rng.float(0, Math.PI * 2);
    const ux = Math.cos(ra) * s, uz = Math.sin(ra) * s;
    const tilt = rng.chance(0.25) ? 0.5 : 0;
    quadAt(g, x, 0.03 + tilt * s, z, ux, tilt * s, uz, -uz * 0.65, 0, ux * 0.65, 0, 1, 0, rng.float(-0.12, 0.12));
  }
  return g;
}
