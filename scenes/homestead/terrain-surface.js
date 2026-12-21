import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { fbm, vnoise, hash2, smoothstep, clamp } from '../../engine/noise.js';
import * as L from './layout.js';

// The island's top surface: the layout height grid as a mesh (0.5 m), split into tiles so the
// camera only draws what it sees, with eight ground layers painted per vertex (lawn, meadow, dirt,
// trail and scree, shore pebbles, rock, snow caps, forest litter). Rock areas get strata and facets
// in their normals so slopes read as layered stone, not smooth domes.

export const LAYERS = ['lawn', 'meadow', 'dirt', 'trail', 'shore', 'rock', 'snow', 'litter'];
export const GROUND_RAMPS = LAYERS.map((k) => (k === 'snow' ? 'terrain.snowcap' : `terrain.${k}`));

const ZS = 0.92;
const S = L.SITES;
const near = (s, x, z) => Math.hypot(x - s.x, z - s.z);

/** project a point radially onto the rim (same parametrisation as layout.rimPolygon) */
export function toRim(x, z) {
  const a = Math.atan2(z / ZS, x);
  const r = L.rimRadius(a);
  return [Math.cos(a) * r, Math.sin(a) * r * ZS];
}

function rectLocal(site, x, z) {
  const c = Math.cos(-(site.ry || 0)), s = Math.sin(-(site.ry || 0));
  return [(x - site.x) * c - (z - site.z) * s, (x - site.x) * s + (z - site.z) * c];
}

/** paths that are stepping stones on grass instead of dirt: [name, from s, to s] */
export const STEPPING = [
  ['main', 0.6, 19.5],
  ['well', 0.4, 99],
  ['coop', 0.4, 99],
];
export function isStepping(p) {
  for (const [n, a, b] of STEPPING) if (p.name === n && p.s >= a && p.s <= b) return true;
  return false;
}

/** the chicken run (round F): 1 inside SITES.run, fading to 0 over 0.8 m outside it */
export function runK(x, z) {
  const [lx, lz] = rectLocal(S.run, x, z);
  const out = Math.hypot(Math.max(0, Math.abs(lx) - S.run.w / 2), Math.max(0, Math.abs(lz) - S.run.d / 2));
  return 1 - smoothstep(0, 0.8, out);
}

/**
 * Permanent snow on the high peaks (round F): fills out = { cover 0..1, rim 0..1 }. The snow line wanders with the
 * 5 m and 1 m noise plus a ragged 0.6 m noise, and the cover goes from none to full within about 0.25 m of height (one
 * grid cell on the steep faces), so a patch ends in a ragged line instead of a wide band that the splat dither printed
 * as a coarse 50% checker; the steepest faces stay bare (a 3 degree cut at about 57). rim: the outer metre of the
 * cover (by height, and along the bare steep faces), which terrain.js darkens by up to about 1.3 tones, so a patch
 * ends in one or two blue-lilac tones. n1, n2 as in groundWeights (or left out).
 */
export function snowAt(x, z, h, sl, n1, n2, out = { cover: 0, rim: 0 }) {
  out.cover = 0;
  out.rim = 0;
  if (h < 19) return out;
  if (n1 === undefined) n1 = fbm(x * 0.21 + 3.1, z * 0.21 - 1.7, 3, 301);
  if (n2 === undefined) n2 = fbm(x * 0.8 + 7.3, z * 0.8 + 2.9, 2, 307);
  const raw = h - 24.0 + (n1 - 0.5) * 6 + (n2 - 0.5) * 2.4 + (vnoise(x * 1.7 + 5.1, z * 1.7 - 3.3, 317) - 0.5) * 0.9;
  const steep = 57.5 - (sl + (n2 - 0.5) * 12);
  out.cover = smoothstep(-0.12, 0.12, raw) * smoothstep(-1.5, 1.5, steep);
  out.rim = out.cover * Math.max(1 - smoothstep(0.1, 0.9, raw), 1 - smoothstep(1.5, 7, steep));
  return out;
}
const _snow = { cover: 0, rim: 0 };

/** wear at farm spots (0..1, broken up by noise when painted) */
function worn(x, z, n2) {
  let w = 0;
  const ring = (s, r, k = 1) => {
    const d = near(s, x, z);
    if (d < r + 1.5) w = Math.max(w, (1 - smoothstep(r * 0.3, r, d)) * k);
  };
  ring(S.firepit, 2.3, 1.0);
  ring(S.well, 1.5, 0.7);
  ring(S.woodpile, 1.8, 0.65);
  ring(S.swing, 1.0, 0.8);
  ring(S.shelter, 3.0, 0.65);
  ring(S.coop, 2.0, 0.6);
  // the chicken run is scratched bare in patches
  {
    const [lx, lz] = rectLocal(S.run, x, z);
    const out = Math.hypot(Math.max(0, Math.abs(lx) - S.run.w / 2), Math.max(0, Math.abs(lz) - S.run.d / 2));
    if (out < 1) w = Math.max(w, (1 - smoothstep(0, 0.6, out)) * smoothstep(0.5, 0.75, fbm(x * 0.45, z * 0.45, 2, 19)) * 0.8);
  }
  return w;
}

/**
 * Ground layer weights at (x, z): { lawn, meadow, dirt, trail, shore, rock, snow, litter } (sum 1).
 * Later layers paint over earlier ones.
 */
export function groundWeights(x, z, out = {}) {
  for (const k of LAYERS) out[k] = 0;
  const h = L.height(x, z);
  const sl = L.slopeAt(x, z);
  const n1 = fbm(x * 0.21 + 3.1, z * 0.21 - 1.7, 3, 301); // ~5 m
  const n2 = fbm(x * 0.8 + 7.3, z * 0.8 + 2.9, 2, 307); // ~1 m
  const paint = (k, c) => {
    if (!(c > 0)) return;
    c = Math.min(1, c);
    for (const key of LAYERS) out[key] *= 1 - c;
    out[k] += c;
  };
  const md = L.zones.meadow(x, z);
  out.meadow = md;
  out.lawn = 1 - md;
  // forest floor: needles in the pine belt; under the leafy woods only in the densest cores (the lawn carries on
  // under the trees there, as in the reference woodland)
  const nf = (n2 - 0.5) * 0.35;
  paint('litter', Math.max(smoothstep(0.5, 0.8, L.zones.pine(x, z) + nf), smoothstep(0.8, 0.98, L.zones.woods(x, z) + nf) * 0.9));
  // worn farm spots, broken into clumps
  {
    const wr = worn(x, z, n2);
    if (wr > 0) paint('dirt', smoothstep(0.5, 0.8, wr + (n2 - 0.5) * 0.6 + (vnoise(x * 2.1, z * 2.1, 309) - 0.5) * 0.3));
  }
  // loose scree at the foot of the crags
  // (broken into patches, so it never reads as a road along the mountain foot)
  const scree = smoothstep(21, 29, sl + (n2 - 0.5) * 8) * smoothstep(6.5, 9.5, h) * smoothstep(0.4, 0.55, n1 + (n2 - 0.5) * 0.3) * smoothstep(0.48, 0.62, vnoise(x * 0.85 + 2.3, z * 0.85, 313));
  paint('trail', scree * 0.85);
  // rock on steep slopes and on high ground (low grassy banks in the valley stay grass)
  const lowK = 1 - smoothstep(8, 12, h);
  const rk = Math.max(smoothstep(31 + lowK * 7, 40 + lowK * 8, sl + (n1 - 0.5) * 16 + (n2 - 0.5) * 5), smoothstep(26, 31, h + (n1 - 0.5) * 6) * smoothstep(10, 22, sl));
  // the mill knoll's flanks are a grassy bank between its slate ledges (terrain-rocks.js), not one smooth slate face
  // that reads as a dark pond (round C); the mountain behind keeps its rock
  const knoll = (1 - smoothstep(8.4, 9.8, near(S.windmill, x, z) + (n2 - 0.5) * 1.2)) * (1 - smoothstep(11.0, 12.8, h + (n1 - 0.5) * 1.5));
  paint('rock', rk * (1 - knoll));
  // water edges: sand and pebbles round the pond and pools, along the river; the bed under water
  {
    let sh = 0;
    // a narrow muted bank (about 0.3 m past the waterline), not a sand ring
    const pe = L.pondDist(x, z);
    if (pe < 1.4) sh = Math.max(sh, 1 - smoothstep(1.0, 1.03, pe + (n2 - 0.5) * 0.035 + (n1 - 0.5) * 0.02));
    for (const p of [L.SPRING, L.PLUNGE]) {
      const d = Math.hypot(x - p.x, z - p.z) / p.r;
      if (d < 1.6) sh = Math.max(sh, 1 - smoothstep(1.02, 1.12, d + (n2 - 0.5) * 0.08));
    }
    const rv = L.riverInfo(x, z);
    if (rv.d < rv.w + 2) sh = Math.max(sh, 1 - smoothstep(rv.w + 0.02, rv.w + 0.28, rv.d + (n2 - 0.5) * 0.3));
    if (L.waterDepthAt(x, z) > 0.02) sh = 1;
    paint('shore', sh);
  }
  // permanent ragged snow on the high peaks (steepest faces stay bare; round F: a crisp ragged edge, see snowAt)
  paint('snow', snowAt(x, z, h, sl, n1, n2, _snow).cover);
  // paths on top of everything
  const p = L.pathAt(x, z);
  if (p.d < p.w + 1) {
    const edge = (n2 - 0.5) * 0.36 + (vnoise(x * 2.3, z * 2.3, 311) - 0.5) * 0.16;
    if (p.kind === 'trail') {
      paint('trail', 1 - smoothstep(p.w * 0.45, p.w + 0.15, p.d + edge));
    } else if (isStepping(p)) {
      // stepping stones sit on grass: only a faint worn line down the middle
      paint('dirt', (1 - smoothstep(p.w * 0.1, p.w * 0.55, p.d + edge)) * 0.38 * smoothstep(0.45, 0.62, n2));
    } else {
      // packed dirt with a soft, ragged edge where the grass creeps in
      paint('dirt', 1 - smoothstep(p.w * 0.4, p.w + 0.2, p.d + edge));
    }
  }
  return out;
}

/**
 * Round D: the drawn grass is two close-tone sibling ramps (terrain.lawn green, terrain.meadow olive, see
 * terrain-ramps.js). Each grass vertex takes mostly one of them, about a third olive on the lawn and half in the meadows,
 * leaning a little olive or green in broad patches, so the lit ground is a fine mottle of close tones. Only the drawn
 * splat attributes change (buildSurface, the rim lip, the islets): groundWeights() and groundKind() keep the lawn and
 * meadow zones for the other modules. Changes w.lawn and w.meadow in place.
 */
export function grassSplit(x, z, w) {
  const g = w.lawn + w.meadow;
  if (!(g > 0)) return w;
  const share = 0.33 + 0.22 * (w.meadow / g) + (fbm(x * 0.11 + 5.3, z * 0.11 - 2.1, 2, 331) - 0.5) * 0.3;
  const o = hash2(Math.round(x * 2), Math.round(z * 2), 337) < share ? 0.9 : 0.1;
  w.lawn = g * (1 - o);
  w.meadow = g * o;
  return w;
}

/** the dominant ground kind at (x, z) */
export function groundKind(x, z) {
  const w = groundWeights(x, z);
  let best = 'lawn';
  for (const k of LAYERS) if (w[k] > w[best]) best = k;
  return best;
}

// ---- strata and facets for rock normals ---------------------------------------------------------

function cellJitter(x, z, size, seed) {
  // nearest jittered cell centre (voronoi) -> stable per-cell random values
  const gx = Math.floor(x / size), gz = Math.floor(z / size);
  let best = 1e9, bx = 0, bz = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cz = gz + j;
    const px = (cx + 0.15 + hash2(cx, cz, seed) * 0.7) * size;
    const pz = (cz + 0.15 + hash2(cx, cz, seed + 1) * 0.7) * size;
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; bx = cx; bz = cz; }
  }
  return [hash2(bx, bz, seed + 2), hash2(bx, bz, seed + 3), hash2(bx, bz, seed + 4)];
}

const _n = new THREE.Vector3();
const _h = new THREE.Vector3();
/** smooth layout normal bent into strata (ledge tops and risers) and facets where there is rock */
export function rockyNormal(x, z, rockW, out = new THREE.Vector3()) {
  const n = L.normalAt(x, z, 0.5);
  out.set(n[0], n[1], n[2]);
  if (rockW < 0.02) return out;
  const h = L.height(x, z);
  // strata: wandering horizontal layers 1.6-2.6 m thick
  const T = 1.6 + fbm(x * 0.03 + 5, z * 0.03, 2, 341) * 1.0;
  const ph = (h + fbm(x * 0.045, z * 0.045 + 3, 2, 343) * 4.5) / T;
  const f = ph - Math.floor(ph);
  _h.set(n[0], 0, n[2]);
  const hl = _h.length();
  if (hl > 1e-4) _h.multiplyScalar(1 / hl);
  // f near 1: ledge top (faces up), else riser (faces out)
  // (round B: strata and facets are gentle, so the slopes read as one slate mass under the monoliths, not
  // horizontal bands and camouflage patches)
  const top = smoothstep(0.62, 0.8, f) * (1 - smoothstep(0.96, 1.0, f));
  _n.copy(out);
  if (top > 0) _n.lerp(new THREE.Vector3(_h.x * 0.25, 1, _h.z * 0.25).normalize(), top * 0.3);
  else _n.lerp(new THREE.Vector3(_h.x, 0.35, _h.z).normalize(), 0.2);
  // facets: each voronoi cell tilts a little its own way
  const [a, b, c] = cellJitter(x, z, 3.4, 351);
  _n.x += (a - 0.5) * 0.3;
  _n.z += (b - 0.5) * 0.3;
  _n.y += (c - 0.5) * 0.12;
  _n.normalize();
  return out.lerp(_n, clamp(rockW)).normalize();
}

// ---- mesh -----------------------------------------------------------------------------------------

/**
 * Round D: the ground material takes more of its light from the sky (skyK) and less from its flat lift, so the
 * night ground (sky amount 0.74) sits about 0.95 tones darker while flat ground by day (sky 1) is unchanged. Slopes
 * get less sky light from a bigger skyK; `comp` (light per unit of 1 - normal.y) puts that back through the vertex
 * light channel, so by day every slope, the rim lip and the islets read exactly as before.
 */
export const GROUND_SKY = { skyK: 0.8, lift: -0.44, comp: 0.5 * (0.8 - 0.2) };

export const GRID = { x0: -78, z0: -74, step: 0.5, nx: 0, nz: 0 };
GRID.nx = Math.round((78 - GRID.x0) / GRID.step) + 1;
GRID.nz = Math.round((64 - GRID.z0) / GRID.step) + 1;

/**
 * Build the top surface. Returns { group, heights (Float32Array per grid vertex), inside, meshHeight(x, z) }.
 */
export function buildSurface(material, { tile = 80, aoAt = null } = {}) {
  const { x0, z0, step, nx, nz } = GRID;
  const N = nx * nz;
  const pos = new Float32Array(N * 3);
  const nrm = new Float32Array(N * 3);
  const sp1 = new Float32Array(N * 4);
  const sp2 = new Float32Array(N * 4);
  const col = new Float32Array(N * 3);
  const inside = new Uint8Array(N);
  const hgt = new Float32Array(N);
  const w = {};
  const v = new THREE.Vector3();
  // which vertices are needed (inside, or a neighbour of inside)
  const need = new Uint8Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (L.edgeDist(x0 + i * step, z0 + j * step) > 0) inside[j * nx + i] = 1;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!inside[j * nx + i]) continue;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b;
      if (ii >= 0 && jj >= 0 && ii < nx && jj < nz) need[jj * nx + ii] = 1;
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!need[k]) continue;
      let x = x0 + i * step;
      let z = z0 + j * step;
      if (!inside[k]) [x, z] = toRim(x, z);
      const y = L.height(x, z);
      hgt[k] = y;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      groundWeights(x, z, w);
      grassSplit(x, z, w);
      sp1[k * 4] = w.lawn; sp1[k * 4 + 1] = w.meadow; sp1[k * 4 + 2] = w.dirt; sp1[k * 4 + 3] = w.trail;
      sp2[k * 4] = w.shore; sp2[k * 4 + 1] = w.rock; sp2[k * 4 + 2] = w.snow; sp2[k * 4 + 3] = w.litter;
      rockyNormal(x, z, Math.min(1, w.rock * 1.3 + w.snow * 0.4), v);
      nrm[k * 3] = v.x; nrm[k * 3 + 1] = v.y; nrm[k * 3 + 2] = v.z;
      col[k * 3] = 0.5 + (aoAt ? aoAt(x, z, y, w) : 0) + GROUND_SKY.comp * (1 - v.y);
    }
  }

  // tiles
  const group = new THREE.Group();
  group.name = 'terrain:top';
  for (let tj = 0; tj < nz - 1; tj += tile) {
    for (let ti = 0; ti < nx - 1; ti += tile) {
      const i1 = Math.min(nx - 1, ti + tile), j1 = Math.min(nz - 1, tj + tile);
      const tw = i1 - ti + 1, th = j1 - tj + 1;
      const idx = [];
      for (let j = tj; j < j1; j++) for (let i = ti; i < i1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        if (!(inside[a] || inside[b] || inside[c] || inside[d])) continue;
        const la = (j - tj) * tw + (i - ti);
        idx.push(la, la + tw, la + 1, la + 1, la + tw, la + tw + 1);
      }
      if (!idx.length) continue;
      const tp = new Float32Array(tw * th * 3), tn = new Float32Array(tw * th * 3);
      const t1 = new Float32Array(tw * th * 4), t2 = new Float32Array(tw * th * 4), tc = new Float32Array(tw * th * 3);
      for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
        const k = (tj + j) * nx + ti + i, l = j * tw + i;
        tp.set(pos.subarray(k * 3, k * 3 + 3), l * 3);
        tn.set(nrm.subarray(k * 3, k * 3 + 3), l * 3);
        t1.set(sp1.subarray(k * 4, k * 4 + 4), l * 4);
        t2.set(sp2.subarray(k * 4, k * 4 + 4), l * 4);
        tc.set(col.subarray(k * 3, k * 3 + 3), l * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(tp, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(tn, 3));
      g.setAttribute('aSplat', new THREE.BufferAttribute(t1, 4));
      g.setAttribute('aSplat2', new THREE.BufferAttribute(t2, 4));
      g.setAttribute('color', new THREE.BufferAttribute(tc, 3));
      g.setIndex(idx);
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const m = new THREE.Mesh(g, material);
      m.name = `terrain:top:${ti}:${tj}`;
      m.layers.enable(LAYER_SHADOW);
      group.add(m);
    }
  }

  /** exact height of the drawn surface (same triangles as the mesh); falls back to the layout near the rim */
  function meshHeight(x, z) {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return L.height(x, z);
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    if (!(inside[a] && inside[b] && inside[c] && inside[d])) return L.height(x, z);
    const u = fx - i, t = fz - j;
    if (u + t <= 1) return hgt[a] + (hgt[b] - hgt[a]) * u + (hgt[c] - hgt[a]) * t;
    return hgt[d] + (hgt[c] - hgt[d]) * (1 - u) + (hgt[b] - hgt[d]) * (1 - t);
  }

  return { group, meshHeight, inside, heights: hgt };
}

/** splat attributes for any geometry from world positions (lip, islets): returns the geometry */
export function paintGeometry(g, { weightsAt = groundWeights, offset = [0, 0, 0] } = {}) {
  const p = g.attributes.position;
  const s1 = new Float32Array(p.count * 4), s2 = new Float32Array(p.count * 4);
  const w = {};
  for (let i = 0; i < p.count; i++) {
    weightsAt(p.getX(i) + offset[0], p.getZ(i) + offset[2], w, p.getY(i) + offset[1]);
    grassSplit(p.getX(i) + offset[0], p.getZ(i) + offset[2], w);
    s1.set([w.lawn, w.meadow, w.dirt, w.trail], i * 4);
    s2.set([w.shore, w.rock, w.snow, w.litter], i * 4);
  }
  g.setAttribute('aSplat', new THREE.BufferAttribute(s1, 4));
  g.setAttribute('aSplat2', new THREE.BufferAttribute(s2, 4));
  return g;
}
