// The Homestead island plan. Every module places things from here, so the terrain, water, farm,
// props, plants and creatures all agree on where everything is.
//
// Units are metres. +x east, +z south, +y up. The default camera looks from the south-east, so the
// north-west is the back of the view (mountains), the south-east is the front.
//
//   north (back):  a mountain ridge with three peaks, pine forest, a spring that becomes a waterfall
//   middle:        the farmstead in a flat yard, a windmill on a knoll, the pond fed by the stream
//   east:          bee farm and lavender, the oak hill with a swing, a birch grove
//   south-east:    the river leaves the pond, runs east and pours off the island's edge
//   south / west:  sheep meadow, woods, the south lookout at the cliff edge
//
// Heights come from one analytic function sampled into a 0.5 m grid (L.height is a fast lookup).

import { fbm, ridged, smoothstep, lerp, clamp, vnoise } from '../../engine/noise.js';

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------------------------
// island outline

/** Radius of the island rim at angle a (radians, atan2(z, x)). */
export function rimRadius(a) {
  const n = fbm(Math.cos(a) * 1.7 + 4, Math.sin(a) * 1.7 + 4, 3, 77) - 0.5;
  return 66 + 6 * Math.sin(2 * a + 0.6) + 4 * Math.sin(3 * a - 1.1) + 2.2 * Math.sin(7 * a + 2) + n * 11;
}
const ZS = 0.92; // the island is a little wider east-west than north-south
/** metres from (x, z) to the rim, positive inside the island */
export function edgeDist(x, z) {
  const zz = z / ZS;
  return rimRadius(Math.atan2(zz, x)) - Math.hypot(x, zz);
}
/** the rim as a closed polygon [[x, z], ...] (n points, counter-clockwise) */
export function rimPolygon(n = 360) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const r = rimRadius(a);
    out.push([Math.cos(a) * r, Math.sin(a) * r * ZS]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// polylines

/** nearest point on a polyline: { d, i (segment), t (0..1 in segment), s (metres along), x, z, dx, dz } */
export function nearestOnPolyline(pts, x, z) {
  let best = { d: Infinity, i: 0, t: 0, s: 0, x: 0, z: 0, dx: 1, dz: 0 };
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1];
    const bx = pts[i + 1][0], bz = pts[i + 1][1];
    const vx = bx - ax, vz = bz - az;
    const len2 = vx * vx + vz * vz;
    const len = Math.sqrt(len2);
    const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
    const px = ax + vx * t, pz = az + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, i, t, s: acc + len * t, x: px, z: pz, dx: vx / len, dz: vz / len };
    acc += len;
  }
  return best;
}
export function polylineLength(pts) {
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return s;
}

// ---------------------------------------------------------------------------------------------
// water

/**
 * The river, from the mountain spring to the island's edge. Each point: [x, z, halfWidth, waterLevel].
 * Big level drops between neighbours are waterfalls (see RIVER_FALLS).
 */
export const RIVER = [
  [-12.0, -36.2, 0.9, 17.0], // spring pool outflow
  [-10.6, -33.6, 0.9, 16.85],
  [-9.4, -31.2, 1.0, 16.7], // lip of the mountain falls
  [-8.9, -29.6, 1.25, 10.4], // plunge pool
  [-7.4, -26.6, 1.1, 10.0],
  [-5.6, -23.4, 1.05, 9.2],
  [-4.4, -20.4, 1.05, 8.4],
  [-2.6, -17.8, 1.1, 7.8], // lip of the little cascade
  [-1.8, -16.6, 1.15, 5.6],
  [-0.4, -13.2, 1.2, 4.9],
  [1.2, -9.4, 1.25, 4.1], // stepping-stone crossing
  [2.4, -5.6, 1.3, 3.3],
  [3.4, -2.2, 1.4, 2.6],
  [4.0, 0.6, 1.6, 2.25], // into the pond
];
export const RIVER_OUT = [
  [13.6, 10.2, 1.5, 2.15], // out of the pond
  [18.4, 13.6, 1.6, 2.08],
  [24.2, 16.6, 1.7, 2.0],
  [30.0, 18.6, 1.7, 1.92],
  [35.0, 20.0, 1.6, 1.86], // bridge
  [40.5, 21.6, 1.7, 1.78],
  [46.0, 24.4, 1.8, 1.7],
  [51.0, 27.6, 1.8, 1.62],
  [56.0, 31.2, 1.9, 1.55],
  [61.0, 34.6, 2.0, 1.5],
  [67.0, 38.2, 2.0, 1.48], // past the rim: the edge waterfall starts where the rim cuts it
];
/** waterfalls: { from: [x, z], to: [x, z], top, bottom, width } (the edge fall is in EDGE_FALL) */
export const RIVER_FALLS = [
  { name: 'mountain', from: [-9.4, -31.2], to: [-8.9, -29.6], top: 16.7, bottom: 10.4, width: 2.0 },
  { name: 'cascade', from: [-2.6, -17.8], to: [-1.8, -16.6], top: 7.8, bottom: 5.6, width: 2.2 },
];

export const POND = { x: 6.6, z: 7.0, rx: 10.6, rz: 7.4, rot: 0.3, level: 2.2, depth: 1.7 };
export const SPRING = { x: -12.6, z: -37.4, r: 2.6, level: 17.0, depth: 0.9 };
export const PLUNGE = { x: -8.7, z: -28.8, r: 2.4, level: 10.4, depth: 1.1 };

function pondE(x, z, p = POND) {
  const c = Math.cos(-p.rot), s = Math.sin(-p.rot);
  const lx = (x - p.x) * c - (z - p.z) * s;
  const lz = (x - p.x) * s + (z - p.z) * c;
  const a = Math.atan2(lz, lx);
  const wob = 1 + (vnoise(Math.cos(a) * 1.3 + 3, Math.sin(a) * 1.3 + 5, 41) - 0.5) * 0.18;
  return Math.hypot(lx / p.rx, lz / p.rz) / wob;
}
/** 0 at the pond's centre, 1 on its shore */
export const pondDist = (x, z) => pondE(x, z);

function riverAt(x, z) {
  const a = nearestOnPolyline(RIVER, x, z);
  const b = nearestOnPolyline(RIVER_OUT, x, z);
  const r = a.d <= b.d ? { ...a, pts: RIVER } : { ...b, pts: RIVER_OUT };
  const p0 = r.pts[r.i], p1 = r.pts[r.i + 1];
  // waterfalls: the level snaps at the lip instead of sloping
  const drop = p0[3] - p1[3];
  const tt = drop > 1 ? (r.t < 0.5 ? 0 : 1) : r.t;
  r.w = lerp(p0[2], p1[2], r.t);
  r.level = lerp(p0[3], p1[3], tt);
  r.fall = drop > 1;
  return r;
}

// ---------------------------------------------------------------------------------------------
// sites (where the farm and the props go). y comes from L.height.

export const SITES = {
  yard: { x: -15, z: 0, r: 15, h: 3.45 },
  cabin: { x: -19.5, z: -5.0, ry: 0, w: 6.0, d: 4.6, porch: 1.6 }, // front (door, porch) faces +z; round B size family (front wall stays at z -2.7)
  firepit: { x: -11.5, z: -7.5 },
  well: { x: -10.2, z: 2.6 },
  woodpile: { x: -26.1, z: -0.95, ry: 0 }, // free-standing lean-to between the porch and the mill path
  hay: { x: -23.7, z: 7.3 }, // hay bales corner by the coop path
  laundry: { a: [-22.6, 1.8], b: [-27.4, 3.2] },
  mailbox: { x: -15.4, z: 7.2 },
  bench: { x: -17.3, z: -2.28 }, // on the porch (buildings.anchors.porch.bench is the live spot)
  windmill: { x: -34.5, z: -18.5, ry: -0.75, knoll: 2.2 }, // sails face the camera (south-east)
  coop: { x: -31.0, z: 3.6, ry: 0.28 },
  run: { x: -30.6, z: 10.2, w: 9.0, d: 6.2, ry: 0.28 },
  garden: { x: -14.6, z: 11.8, w: 10.5, d: 7.0, ry: 0.06 },
  scarecrow: { x: -12.6, z: 12.4 },
  coldframe: { x: -21.6, z: 12.6, ry: 0.06 },
  orchard: { x: -45, z: 3, r: 9.5 },
  apiary: { x: 11.0, z: -14.5, ry: 0.22, n: 6, spacing: 2.1 },
  lavender: { x: 18.5, z: -18.5, w: 13, d: 8.5, ry: 0.22 },
  dock: { x: -4.4, z: 8.8, ry: Math.PI / 2, len: 8.5 }, // starts on the west shore, points east into the pond
  stepping: { x: 1.2, z: -9.4 }, // stepping stones across the stream
  bridge: { x: 35.0, z: 20.0, ry: 0.0, len: 7.0 }, // spans the river north-south
  oak: { x: 32.0, z: -5.0, hill: 3.0 },
  swing: { x: 35.7, z: -6.5 }, // ENE of the oak, so the limb runs to the screen right at az 45 and the seat shows broadside
  picnic: { x: 27.6, z: -1.2 },
  birches: { x: 47, z: -9, r: 12 },
  sheep: { x: 28, z: 36, r: 12 },
  shelter: { x: 36.5, z: 41.5, ry: -0.5 },
  southLookout: { x: -9.5, z: 50.0, ry: Math.PI }, // bench looking out over the edge
  summit: { x: -25.5, z: -42.5 }, // cairn and telescope on the big peak's shoulder
  springCave: { x: -14.8, z: -40.6 },
  fairyRing: { x: -37, z: 33 },
  spawn: { x: -17.0, z: 1.2 }, // in front of the porch
};

// ---------------------------------------------------------------------------------------------
// paths: { name, pts: [[x, z], ...], w: half width, kind: 'dirt' | 'stone' | 'trail' }

export const PATHS = [
  { name: 'main', w: 1.15, kind: 'dirt', pts: [[-18.6, -2.4], [-18.0, 1.0], [-16.8, 6.0], [-15.6, 16.6], [-13.4, 26.0], [-11.4, 36.0], [-10.0, 46.0], [-9.6, 49.0]] },
  { name: 'well', w: 0.95, kind: 'dirt', pts: [[-17.9, 1.2], [-13.8, 2.6], [-10.2, 4.0], [-6.4, 6.4], [-3.4, 8.6]] },
  { name: 'mill', w: 0.85, kind: 'dirt', pts: [[-23.8, -2.0], [-27.6, -6.0], [-30.6, -11.0], [-33.0, -15.2]] },
  { name: 'coop', w: 0.8, kind: 'dirt', pts: [[-17.0, 4.4], [-21.6, 5.0], [-26.2, 4.8], [-29.0, 4.4]] },
  { name: 'north', w: 0.85, kind: 'dirt', pts: [[-7.8, 4.6], [-5.4, 0.0], [-2.4, -5.6], [0.2, -8.8], [2.6, -10.0], [5.6, -12.0], [8.4, -13.2]] },
  { name: 'oak', w: 0.8, kind: 'dirt', pts: [[12.4, -13.4], [17.2, -10.6], [22.4, -7.8], [27.0, -4.6], [30.6, -3.6]] },
  { name: 'bridge', w: 0.8, kind: 'dirt', pts: [[31.6, -2.0], [33.4, 4.6], [34.6, 11.6], [35.0, 16.2], [35.0, 23.8], [34.2, 29.0], [31.4, 33.4]] },
  { name: 'meadow', w: 0.85, kind: 'dirt', pts: [[-15.0, 20.0], [-6.0, 22.6], [4.0, 24.6], [13.6, 27.6], [22.0, 31.0], [28.6, 34.0]] },
  // the trail (terrain owns it): a long diagonal up the rock step beside the mountain falls, past the spring pool
  // and in front of the cave crevice, then the summit switchback: leg A north along the foot of the summit's east
  // face, a landing at the north end, leg B back south up the face to the summit (graded, see TRAIL_GRADES)
  { name: 'trail', w: 0.7, kind: 'trail', pts: [[3.0, -10.4], [3.6, -15.2], [2.0, -19.6], [-0.6, -22.8], [-3.2, -25.8], [-5.4, -28.0], [-4.0, -29.6], [-8.0, -35.2], [-9.3, -37.4], [-10.25, -40.0], [-12.8, -40.6], [-16.4, -40.4], [-18.1, -40.8], [-18.65, -45.0], [-19.25, -49.2], [-19.95, -49.75], [-20.65, -49.25], [-21.5, -45.0], [-21.3, -41.6], [-23.1, -39.0], [-24.0, -39.6], [-24.6, -40.3]] },
];
/** graded stretches of the trail (terrain): first and last trail point of each, and the level landing (if any) */
export const TRAIL_GRADES = [
  { from: 5, to: 8 }, // beside the mountain falls
  { from: 11, to: 20, landing: [14, 16] }, // the summit switchback
];

export function pathAt(x, z) {
  let best = null;
  for (const p of PATHS) {
    const n = nearestOnPolyline(p.pts, x, z);
    if (!best || n.d - p.w < best.d - best.w) best = { ...n, w: p.w, kind: p.kind, name: p.name };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// height

const PEAKS = [
  { x: -34, z: -47, h: 34, r: 21 },
  { x: -7, z: -53, h: 27, r: 17 },
  { x: 24, z: -49, h: 22, r: 17 },
  { x: 46, z: -36, h: 11, r: 13 },
  { x: -56, z: -32, h: 13, r: 13 },
];
const bump = (x, z, cx, cz, r, h) => h * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));

/** ground before site pads and water (valley, mountains, knolls, the levelled yard) */
function heightBase(x, z) {
  // rolling valley
  let h = 3.0 + (fbm(x * 0.017, z * 0.017, 4, 11) - 0.5) * 3.4 + (fbm(x * 0.07, z * 0.07, 3, 5) - 0.5) * 0.7;
  // the valley climbs into the mountains
  h += smoothstep(-8, -44, z) * 5.5;
  // mountains: smooth domes roughened by ridged noise
  let m = 0;
  for (const p of PEAKS) m = Math.max(m, p.h * Math.exp((-((x - p.x) ** 2 + (z - p.z) ** 2) / (p.r * p.r)) * 1.5));
  const rg = ridged(x * 0.032 + 3, z * 0.032, 5, 21);
  h += m * (0.72 + 0.56 * rg) + smoothstep(4, 18, m) * (rg - 0.5) * 3;
  // knolls
  h += bump(x, z, SITES.windmill.x, SITES.windmill.z, 7.5, SITES.windmill.knoll);
  h += bump(x, z, SITES.oak.x, SITES.oak.z, 10, SITES.oak.hill);
  h += bump(x, z, SITES.southLookout.x, SITES.southLookout.z - 2, 9, 1.2);
  // the farm yard is levelled
  const y = SITES.yard;
  const fy = 1 - smoothstep(y.r - 4, y.r + 3, Math.hypot(x - y.x, (z - y.z) * 1.15));
  h = lerp(h, y.h + (fbm(x * 0.09, z * 0.09, 2, 3) - 0.5) * 0.25, fy);
  return h;
}

// flat pads under buildings and spots that sit outside the yard
const PADS = [
  { s: 'windmill', r: 4.6, k: 1 },
  { s: 'coop', r: 3.8, k: 1 },
  { s: 'run', rect: true, k: 1 },
  { s: 'lavender', rect: true, k: 0.85, hFrom: 'apiary' }, // same level as the hives, so no bank between them
  { s: 'apiary', r: 7.0, k: 1, protect: true }, // protect: the river bank never raises it
  { s: 'picnic', r: 3.2, k: 0.85 },
  { s: 'swing', r: 2.6, k: 0.7 },
  { s: 'summit', r: 3.6, k: 1 },
  { s: 'shelter', r: 4.2, k: 0.95 },
  { s: 'springCave', r: 2.6, k: 0.6 },
  { s: 'southLookout', r: 3.2, k: 0.85 },
  { s: 'orchard', r: 9, k: 0.45 },
  { s: 'fairyRing', r: 3, k: 0.6 },
].map((p) => ({ ...p, site: SITES[p.s], h: heightBase(SITES[p.hFrom || p.s].x, SITES[p.hFrom || p.s].z) }));

function rectOut(site, x, z) {
  const c = Math.cos(-(site.ry || 0)), sn = Math.sin(-(site.ry || 0));
  const lx = (x - site.x) * c - (z - site.z) * sn;
  const lz = (x - site.x) * sn + (z - site.z) * c;
  return Math.hypot(Math.max(0, Math.abs(lx) - site.w / 2), Math.max(0, Math.abs(lz) - site.d / 2));
}

/** analytic ground height (before the grid). Outside the island it keeps going (for the rim). */
export function heightRaw(x, z) {
  let h = heightBase(x, z);
  for (const p of PADS) {
    const d = p.rect ? rectOut(p.site, x, z) : Math.max(0, Math.hypot(x - p.site.x, z - p.site.z) - p.r);
    if (d < 3.5) h = lerp(h, p.h, (1 - smoothstep(0, 3.5, d)) * p.k);
  }

  // pond basin
  const pe = pondE(x, z);
  if (pe < 1.6) {
    const P = POND;
    // a shallow shelf (under 0.3 m deep for about the first metre from the shore), then the basin
    const shelf = smoothstep(1.0, 0.9, pe);
    const deep = Math.pow(Math.max(0, 1 - (pe / 0.9) * (pe / 0.9)), 0.55);
    const bed = P.level - 0.05 - 0.22 * shelf - (P.depth - 0.27) * deep;
    const bank = P.level + 0.18 + Math.max(0, pe - 1) * 1.6;
    const target = pe < 1 ? bed : bank;
    h = lerp(target, h, smoothstep(1.0, 1.6, pe));
    if (pe < 1) h = Math.min(h, bed);
  }
  // spring and plunge pools
  for (const p of [SPRING, PLUNGE]) {
    const d = Math.hypot(x - p.x, z - p.z) / p.r;
    if (d < 2.6) {
      const bed = p.level - p.depth * Math.max(0, 1 - d * d) - 0.1;
      const bank = p.level + 0.35 + Math.max(0, d - 1) * 1.2;
      // pools only ever raise their shore (so a pool under a cliff never cuts the cliff down)
      if (d < 1) h = Math.min(lerp(bed, h, 0), bed);
      else h = Math.max(h, lerp(bank, h, smoothstep(1.0, 2.6, d)));
    }
  }
  // river channel
  const r = riverAt(x, z);
  const reach = r.w + 6.5;
  if (r.d < reach) {
    const k = r.d / r.w;
    const bed = r.level - (0.35 + 0.45 * Math.max(0, 1 - k * k)) - 0.05;
    const bank = r.level + 0.22 + Math.max(0, r.d - r.w) * 0.42;
    const target = k < 1 ? bed : bank;
    const blend = smoothstep(r.w, reach, r.d);
    const carved = lerp(target, h, blend);
    const inPool = pe < 1.05 || Math.hypot(x - SPRING.x, z - SPRING.z) < SPRING.r * 1.02 || Math.hypot(x - PLUNGE.x, z - PLUNGE.z) < PLUNGE.r * 1.02;
    // protected pads (the apiary): the river may only lower the ground there, never raise a bank over it
    let prot = 0;
    for (const p of PADS) if (p.protect) prot = Math.max(prot, 1 - smoothstep(p.r, p.r + 3.5, Math.hypot(x - p.site.x, z - p.site.z)));
    h = inPool ? Math.min(h, carved) : lerp(carved, Math.min(h, carved), prot);
    if (k < 1) h = Math.min(h, bed);
  }
  return h;
}

// sample into a grid
const G = { x0: -82, z0: -78, step: 0.5, nx: 0, nz: 0, data: null };
G.nx = Math.round((82 * 2) / G.step) + 1;
G.nz = Math.round((78 + 70) / G.step) + 1;
G.data = new Float32Array(G.nx * G.nz);
for (let j = 0; j < G.nz; j++) {
  const z = G.z0 + j * G.step;
  for (let i = 0; i < G.nx; i++) G.data[j * G.nx + i] = heightRaw(G.x0 + i * G.step, z);
}
// soften the ground under paths across their width (keeps the climb, removes side slope)
{
  const copy = G.data.slice();
  for (let j = 2; j < G.nz - 2; j++) {
    const z = G.z0 + j * G.step;
    for (let i = 2; i < G.nx - 2; i++) {
      const x = G.x0 + i * G.step;
      if (Math.abs(x) > 75 || z < -75 || z > 66) continue;
      const p = pathAt(x, z);
      if (p.d > p.w + 1.2) continue;
      const k = 1 - smoothstep(p.w, p.w + 1.2, p.d);
      let s = 0;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += copy[(j + b) * G.nx + i + a];
      const avg = s / 25;
      const idx = j * G.nx + i;
      const r = riverAt(x, z);
      if (r.d < r.w + 0.3) continue; // never fill the river
      G.data[idx] = lerp(copy[idx], avg, k * 0.85);
    }
  }
}
// (terrain) graded trail stretches (TRAIL_GRADES): each climbs at one even grade so its stairs are walkable
// (about 31 degrees beside the falls, 35 on the summit switchback, instead of ladders at 60-78), the summit one
// with a near-level landing at the hairpin. On the bench the ground follows the profile; beyond it the ground may
// stand at most a steep bank (about 72 degrees) above or below it, so each switchback leg is a shelf with a rock
// bank to the next. The river, the summit pad (props within 2.8 m) and the crystal cave's outcrop (eggs, at
// -15.25, -41.9) keep their ground.
for (const sec of TRAIL_GRADES) {
  const T = PATHS.find((p) => p.name === 'trail');
  const { from, to, landing } = sec;
  const P = T.pts.slice(from, to + 1);
  const n = P.length;
  const S = [0];
  for (let i = 0; i < n - 1; i++) S.push(S[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]));
  const h0 = height(P[0][0], P[0][1]), hE = height(P[n - 1][0], P[n - 1][1]);
  const L0 = landing ? landing[0] - from : n - 1, L1 = landing ? landing[1] - from : n - 1;
  const lRise = landing ? 0.2 : 0;
  const grade = (hE - h0 - lRise) / (S[L0] + S[n - 1] - S[L1]);
  const H = S.map((s, i) => {
    if (i <= L0) return h0 + s * grade;
    if (i <= L1) return h0 + S[L0] * grade + ((s - S[L0]) / (S[L1] - S[L0])) * lRise;
    return h0 + S[L0] * grade + lRise + (s - S[L1]) * grade;
  });
  const profile = (s) => {
    for (let i = 0; i < n - 1; i++) if (s <= S[i + 1]) return lerp(H[i], H[i + 1], (s - S[i]) / Math.max(1e-6, S[i + 1] - S[i]));
    return H[n - 1];
  };
  const keep = (x, z) => {
    // the cave outcrop: an ellipse on its own axes (u along (0.954, -0.3), v along (0.3, 0.954)); the summit pad
    const dx = x + 15.65, dz = z + 43.0;
    const cave = smoothstep(1.0, 1.22, Math.hypot((dx * 0.954 - dz * 0.3) / 1.75, (dx * 0.3 + dz * 0.954) / 1.6));
    const top = smoothstep(2.9, 3.4, Math.hypot(x - SITES.summit.x, z - SITES.summit.z));
    return Math.min(cave, top);
  };
  const W = T.w + 0.25, K = 3.0;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of P) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const copy = G.data.slice();
  const i0 = Math.floor((x0 - 4 - G.x0) / G.step), i1 = Math.ceil((x1 + 4 - G.x0) / G.step);
  const j0 = Math.floor((z0 - 4 - G.z0) / G.step), j1 = Math.ceil((z1 + 4 - G.z0) / G.step);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = G.x0 + i * G.step, z = G.z0 + j * G.step;
      const q = nearestOnPolyline(P, x, z);
      if (q.d > 3.4) continue;
      // fades in and out over the first and last metre, so the ground either side of the stretch is left as it was
      const k = keep(x, z) * smoothstep(0, 1.2, q.s) * smoothstep(0, 1.2, S[n - 1] - q.s);
      if (k <= 0) continue;
      const r = riverAt(x, z);
      if (r.d < r.w + 0.3) continue;
      const idx = j * G.nx + i;
      const h = copy[idx];
      const ht = profile(q.s);
      const lim = Math.max(0, q.d - W) * K;
      G.data[idx] = lerp(h, clamp(h, ht - lim, ht + lim), k);
    }
  }
}
// (terrain, round D) the narrow bench between the falls flight and the switchback (trail points 9 to 11, from about
// (-10.2, -40.0)): the ground fell away across the trail on its south side, so a walker coming down 0.35-0.45 m off
// the centreline stepped up 0.41-0.52 m onto the top tread's corner. Fill the low side up to the centreline's own
// height across the trail (a level shelf, then a steep bank down to the slope), fading in and out along it. Nothing
// is cut away, and the centreline, which the stairs follow, keeps its height.
{
  const T = PATHS.find((p) => p.name === 'trail');
  const P = T.pts.slice(8, 12);
  const S = [0];
  for (let i = 0; i < P.length - 1; i++) S.push(S[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]));
  const sA = S[1] - 0.9, sB = S[3] - 0.9, F = 0.6; // from the top two treads to just before the switchback's grading
  const W = T.w + 0.05, K = 2.6; // a level shoulder 0.75 m either side of the centreline, then the bank
  const copy = G.data.slice();
  const hOld = (x, z) => {
    const fx = (x - G.x0) / G.step, fz = (z - G.z0) / G.step;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = copy[j * G.nx + i], b = copy[j * G.nx + i + 1], c = copy[(j + 1) * G.nx + i], d = copy[(j + 1) * G.nx + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of P) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const i0 = Math.floor((x0 - 3 - G.x0) / G.step), i1 = Math.ceil((x1 + 3 - G.x0) / G.step);
  const j0 = Math.floor((z0 - 3 - G.z0) / G.step), j1 = Math.ceil((z1 + 3 - G.z0) / G.step);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = G.x0 + i * G.step, z = G.z0 + j * G.step;
      const q = nearestOnPolyline(P, x, z);
      if (q.d > W + 2.2) continue;
      const k = smoothstep(sA - F, sA, q.s) * (1 - smoothstep(sB, sB + F, q.s));
      if (k <= 0) continue;
      const r = riverAt(x, z);
      if (r.d < r.w + 0.3) continue;
      const idx = j * G.nx + i;
      const lo = hOld(q.x, q.z) - Math.max(0, q.d - W) * K;
      if (copy[idx] < lo) G.data[idx] = lerp(copy[idx], lo, k);
    }
  }
}
export const HEIGHT_GRID = G;

/** fast ground height (bilinear from the 0.5 m grid) */
export function height(x, z) {
  const fx = (x - G.x0) / G.step;
  const fz = (z - G.z0) / G.step;
  const i = clamp(Math.floor(fx), 0, G.nx - 2);
  const j = clamp(Math.floor(fz), 0, G.nz - 2);
  const u = clamp(fx - i, 0, 1);
  const v = clamp(fz - j, 0, 1);
  const a = G.data[j * G.nx + i];
  const b = G.data[j * G.nx + i + 1];
  const c = G.data[(j + 1) * G.nx + i];
  const d = G.data[(j + 1) * G.nx + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** ground normal [x, y, z] */
export function normalAt(x, z, e = 0.5) {
  const hx = height(x + e, z) - height(x - e, z);
  const hz = height(x, z + e) - height(x, z - e);
  const n = [-hx, 2 * e, -hz];
  const l = Math.hypot(n[0], n[1], n[2]);
  return [n[0] / l, n[1] / l, n[2] / l];
}
/** slope in degrees */
export function slopeAt(x, z) {
  return (Math.acos(normalAt(x, z)[1]) * 180) / Math.PI;
}

// ---------------------------------------------------------------------------------------------
// water queries

/** water surface height at (x, z), or null if dry */
export function waterLevelAt(x, z) {
  if (pondE(x, z) < 1.02) return POND.level;
  for (const p of [SPRING, PLUNGE]) if (Math.hypot(x - p.x, z - p.z) < p.r * 1.02) return p.level;
  const r = riverAt(x, z);
  if (r.d < r.w) return r.level;
  return null;
}
/** is (x, z) under water (and how deep) */
export function waterDepthAt(x, z) {
  const l = waterLevelAt(x, z);
  return l === null ? 0 : Math.max(0, l - height(x, z));
}
/** nearest river info: { d, w, level, dx, dz (flow direction), s, fall } */
export const riverInfo = riverAt;

// ---------------------------------------------------------------------------------------------
// zones (0..1 weights) for planting

export const zones = {
  /** pine forest on the mountain slopes and in the north-east */
  pine(x, z) {
    const h = height(x, z);
    const slopes = smoothstep(5.5, 9, h) * (1 - smoothstep(21, 26, h));
    const ne = smoothstep(14, 4, Math.hypot(x - 52, z + 22) - 6);
    const n = fbm(x * 0.05 + 7, z * 0.05, 3, 13);
    return clamp(Math.max(slopes * smoothstep(0.32, 0.5, n), ne * smoothstep(0.3, 0.45, n)));
  },
  /** deciduous woods: the west edge, the south-west and the southern rim */
  woods(x, z) {
    const n = fbm(x * 0.06 + 2, z * 0.06 + 9, 3, 17);
    const west = smoothstep(-44, -54, x);
    const sw = 1 - smoothstep(12, 20, Math.hypot(x + 36, z - 32));
    const south = smoothstep(26, 36, z) * smoothstep(16, 6, edgeDist(x, z)) * (1 - smoothstep(-6, 6, x - 10));
    return clamp(Math.max(west, sw, south) * smoothstep(0.33, 0.48, n));
  },
  /** birch grove in the east */
  birch(x, z) {
    const b = SITES.birches;
    return clamp(1 - smoothstep(b.r * 0.6, b.r, Math.hypot(x - b.x, z - b.z))) * smoothstep(0.3, 0.42, fbm(x * 0.1, z * 0.1, 2, 3));
  },
  /** flower patches (higher around the bees and in the sheep meadow) */
  flowers(x, z) {
    const n = fbm(x * 0.11 + 4, z * 0.11, 3, 23);
    const near = Math.max(1 - smoothstep(6, 16, Math.hypot(x - SITES.apiary.x, z - SITES.apiary.z)), 1 - smoothstep(6, 14, Math.hypot(x - SITES.sheep.x, z - SITES.sheep.z)));
    return clamp(smoothstep(0.58 - near * 0.12, 0.7 - near * 0.12, n));
  },
  /** longer meadow grass vs short lawn */
  meadow(x, z) {
    const yard = 1 - smoothstep(SITES.yard.r, SITES.yard.r + 8, Math.hypot(x - SITES.yard.x, z - SITES.yard.z));
    return clamp(smoothstep(0.42, 0.6, fbm(x * 0.045 + 1, z * 0.045, 3, 29)) * (1 - yard * 0.8));
  },
};

// ---------------------------------------------------------------------------------------------
// reserved ground (don't plant trees or scatter rocks here)

const rect = (s, x, z, m) => {
  const c = Math.cos(-(s.ry || 0)), sn = Math.sin(-(s.ry || 0));
  const lx = (x - s.x) * c - (z - s.z) * sn;
  const lz = (x - s.x) * sn + (z - s.z) * c;
  return Math.abs(lx) < s.w / 2 + m && Math.abs(lz) < s.d / 2 + m;
};
const near = (s, x, z, r) => Math.hypot(x - s.x, z - s.z) < r;

/** true where buildings, paths, water and farm spots are (plus margin metres) */
export function reserved(x, z, m = 0.5) {
  if (edgeDist(x, z) < 1.2) return true;
  const S = SITES;
  if (rect({ ...S.cabin, d: S.cabin.d + S.cabin.porch * 2 }, x, z, m + 1.2)) return true;
  if (rect(S.run, x, z, m) || rect(S.garden, x, z, m) || rect(S.lavender, x, z, m)) return true;
  if (near(S.coop, x, z, 3.2 + m) || near(S.well, x, z, 1.8 + m) || near(S.windmill, x, z, 4.5 + m)) return true;
  if (near(S.firepit, x, z, 2.6 + m) || near(S.woodpile, x, z, 2.0 + m) || near(S.mailbox, x, z, 0.8 + m)) return true;
  if (near(S.shelter, x, z, 3.5 + m) || near(S.southLookout, x, z, 2.5 + m) || near(S.summit, x, z, 3 + m)) return true;
  if (near(S.picnic, x, z, 2.5 + m) || near(S.swing, x, z, 1.6 + m) || near(S.coldframe, x, z, 1.6 + m)) return true;
  if (near(S.hay, x, z, 1.0 + m)) return true;
  if (nearestOnPolyline([S.laundry.a, S.laundry.b], x, z).d < 0.3 + m) return true;
  const ap = S.apiary;
  if (Math.hypot(x - ap.x, z - ap.z) < ap.n * ap.spacing * 0.6 + m) return true;
  if (pondE(x, z) < 1.12 + m * 0.08) return true;
  for (const p of [SPRING, PLUNGE]) if (Math.hypot(x - p.x, z - p.z) < p.r + 0.6 + m) return true;
  const r = riverAt(x, z);
  if (r.d < r.w + 0.8 + m) return true;
  const p = pathAt(x, z);
  if (p.d < p.w + 0.4 + m) return true;
  // the dock and the bridge
  const dk = S.dock;
  if (rect({ x: dk.x + Math.cos(0) * dk.len * 0.5, z: dk.z, w: dk.len + 1, d: 2.2, ry: 0 }, x, z, m)) return true;
  if (rect({ ...S.bridge, w: 2.4, d: S.bridge.len }, x, z, m)) return true;
  return false;
}

/** ground type for footsteps and decals */
export function surfaceAt(x, z) {
  if (waterDepthAt(x, z) > 0.05) return 'water';
  const p = pathAt(x, z);
  if (p.d < p.w) return p.kind === 'stone' ? 'stone' : 'dirt';
  if (slopeAt(x, z) > 38 || height(x, z) > 22) return 'stone';
  if (pondE(x, z) < 1.12) return 'sand';
  return 'grass';
}

export const BOUNDS = { x0: -78, x1: 78, z0: -74, z1: 64 };
