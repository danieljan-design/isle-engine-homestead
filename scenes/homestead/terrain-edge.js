import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { instances, merge, blob, cyl } from '../../engine/geo.js';
import { Rng, fbm, vnoise, ridged, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';
import { groundWeights, grassSplit, GROUND_SKY } from './terrain-surface.js';
import { CRAG_MONO, CRAG_LEDGES } from './terrain-rocks.js';

// The island edge and what hangs below it:
//   - a grass lip that overhangs the rim a little, with a ragged lower edge
//   - the cliff wall: a soil cross-section (topsoil, red clay, slate and pale stone strata) with
//     ledges, buttresses, embedded stones, roots and hanging vines
//   - the underside: an inverted, tiered rock mass with hanging spikes, tapering to a tip at y = -42
//   - small floating islets around the island (grass, soil, a craggy tip, some with a tiny tree)

const TAU = Math.PI * 2;
const ZS = 0.92;
export const TIP_Y = -42;
export const TIP = { x: 3, z: -5 };

/** where the river leaves over the rim (the edge waterfall) */
export function riverExit() {
  const pts = L.RIVER_OUT;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = L.edgeDist(pts[i][0], pts[i][1]), b = L.edgeDist(pts[i + 1][0], pts[i + 1][1]);
    if (a > 0 && b <= 0) {
      let lo = 0, hi = 1;
      for (let k = 0; k < 24; k++) {
        const m = (lo + hi) / 2;
        const x = lerp(pts[i][0], pts[i + 1][0], m), z = lerp(pts[i][1], pts[i + 1][1], m);
        if (L.edgeDist(x, z) > 0) lo = m;
        else hi = m;
      }
      const x = lerp(pts[i][0], pts[i + 1][0], lo), z = lerp(pts[i][1], pts[i + 1][1], lo);
      return { x, z, a: Math.atan2(z / ZS, x), w: lerp(pts[i][2], pts[i + 1][2], lo), level: lerp(pts[i][3], pts[i + 1][3], lo) };
    }
  }
  return null;
}

/**
 * Split a ring grid (N columns x K rows, column-major vertex order, closed round the ring) into sector
 * meshes so the camera culls the parts it cannot see. attrs: { name: [array, itemSize] }.
 */
function sectorMeshes(N, K, attrs, material, { sectors = 12, name = 'ring', shadow = true } = {}) {
  const out = [];
  const per = Math.ceil(N / sectors);
  for (let s0 = 0; s0 < N; s0 += per) {
    const cols = Math.min(per, N - s0) + 1; // one shared column with the next sector
    const g = new THREE.BufferGeometry();
    for (const [key, [arr, size]] of Object.entries(attrs)) {
      const sub = new Float32Array(cols * K * size);
      for (let c = 0; c < cols; c++) {
        const src = ((s0 + c) % N) * K * size;
        sub.set(arr.subarray(src, src + K * size), c * K * size);
      }
      g.setAttribute(key, new THREE.BufferAttribute(sub, size));
    }
    const idx = [];
    for (let c = 0; c < cols - 1; c++) {
      for (let k = 0; k < K - 1; k++) {
        const a = c * K + k, b = (c + 1) * K + k, cc = c * K + k + 1, d = (c + 1) * K + k + 1;
        idx.push(a, b, cc, b, d, cc);
      }
    }
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.name = `${name}:${s0}`;
    if (shadow) m.layers.enable(LAYER_SHADOW);
    out.push(m);
  }
  return out;
}

// ---- the rim -----------------------------------------------------------------------------------------

/** rim samples: { a, x, z, y, nx, nz (outward), grassy, lip, river } */
export function rimSamples(n) {
  const cols = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const r = L.rimRadius(a);
    cols.push({ a, x: Math.cos(a) * r, z: Math.sin(a) * r * ZS });
  }
  const w = {};
  const exit = riverExit();
  for (let i = 0; i < n; i++) {
    const p = cols[(i - 1 + n) % n], q = cols[(i + 1) % n], c = cols[i];
    const tx = q.x - p.x, tz = q.z - p.z;
    const tl = Math.hypot(tx, tz);
    c.nx = tz / tl;
    c.nz = -tx / tl;
    c.y = L.height(c.x, c.z);
    groundWeights(c.x - c.nx * 0.3, c.z - c.nz * 0.3, w);
    c.rocky = clamp(w.rock + w.snow);
    c.grassy = 1 - c.rocky;
    const rv = L.riverInfo(c.x, c.z);
    c.river = rv.d < rv.w + 0.6 ? 1 : 0;
    c.nearFall = exit ? Math.hypot(c.x - exit.x, c.z - exit.z) : 99;
  }
  return cols;
}

// row depths below the rim for the wall: dense in the soil, then spread over the stone
const TOP_ROWS = [0.1, 0.2, 0.33, 0.5, 0.7, 0.92, 1.16, 1.42, 1.7, 2.0, 2.32, 2.66, 3.02, 3.4];
const LOW_ROWS = 24;

function wallBottom(c) {
  const n1 = fbm(Math.cos(c.a) * 2 + 9, Math.sin(c.a) * 2, 3, 401);
  return Math.min(c.y - 6.6 - n1 * 2.2, -3.6 + (n1 - 0.5) * 2.4);
}

/** outward offset of the wall surface at column c and depth d (negative = recessed under the island) */
function wallOffset(c, d, D) {
  const a = c.a;
  const ca = Math.cos(a), sa = Math.sin(a);
  if (d < 0.05) return -0.04;
  // soil: recessed under the lip, gently uneven
  const soilD = 3.4 + vnoise(ca * 9 + 3, sa * 9, 403) * 0.8; // below the soil-to-slate band, so the relief never hides it
  const soil = -0.1 + (vnoise(ca * 60, sa * 60 + d * 2.2, 405) - 0.5) * 0.14;
  if (d < soilD) return soil * (c.rocky > 0.5 ? 0.5 : 1);
  // stone: strata ledges (each layer its own step), buttresses, pocks; taller walls get bigger relief
  const tall = smoothstep(8, 30, D);
  const lay = Math.floor((d - soilD) / (0.9 + vnoise(ca * 4, sa * 4 + 7, 407) * 1.4 + tall * 1.2) + vnoise(ca * 6 + 1, sa * 6, 409) * 2.5);
  const step = ((hash2(lay, 3, 411) - 0.5) * 0.62 + (hash2(lay, Math.floor(a * 9), 413) - 0.5) * 0.25) * (1 + tall * 1.6);
  const rib = (ridged(ca * 7 + 5, sa * 7 + 2, 3, 415) - 0.45) * (0.9 + tall * 1.8);
  const pock = (vnoise(ca * 40 + d * 0.7, sa * 40, 417) - 0.5) * 0.3;
  const k = smoothstep(soilD, soilD + 0.5, d);
  // the very bottom tucks in towards the underside
  const tuck = -smoothstep(D - 2.5, D, d) * 0.6;
  return lerp(soil, step + rib + pock, k) + tuck;
}

/**
 * wall band weights at column c, depth d: [topsoil, clay, stone, mossy stone]. Top to bottom, like the reference
 * edge: dark umber under the grass, umber soil (about 1.2-1.7 m), then a wide band where soil and slate break
 * into each other (the splat rag turns it into blocky clumps), then slate-teal with moss streaks.
 */
function wallBands(c, d, out) {
  const ca = Math.cos(c.a), sa = Math.sin(c.a);
  const n = vnoise(ca * 22 + 1, sa * 22, 421);
  const n2 = vnoise(ca * 70, sa * 70 + d * 3, 423);
  const g = c.grassy;
  let top = 0, clay = 0, stone = 1, pale = 0;
  const paint = (k, cov) => {
    cov = clamp(cov);
    top *= 1 - cov; clay *= 1 - cov; stone *= 1 - cov; pale *= 1 - cov;
    if (k === 0) top += cov; else if (k === 1) clay += cov; else if (k === 2) stone += cov; else pale += cov;
  };
  // moss in the slate: streaks under the soil and patches lower down
  const clayD = (1.75 + n * 0.6 + (n2 - 0.5) * 0.25) * g;
  const mz = vnoise(ca * 34 + 7, sa * 34 + d * 0.35, 425);
  const mossK = d < clayD + 3.5 ? 0.6 : 0.68;
  paint(3, smoothstep(mossK, mossK + 0.08, mz + (n2 - 0.5) * 0.1) * smoothstep(clayD + 0.9, clayD + 1.8, d));
  // umber soil, dithering into the slate over about 1.4 m, then dark topsoil under the grass
  paint(1, (1 - smoothstep(clayD - 0.35, clayD + 1.6, d)) * (g > 0.05 ? 1 : 0));
  const topD = (0.6 + n * 0.3 + (n2 - 0.5) * 0.12) * g;
  paint(0, 1 - smoothstep(topD - 0.2, topD + 0.2, d));
  out[0] = top; out[1] = clay; out[2] = stone; out[3] = pale;
  return out;
}

/**
 * The wall, the lip and the underside, as one set of meshes.
 * Returns { group, cols, bottom (ring of [x, y, z]), offsetAt(angle, depth) }
 */
export function buildWall(M, { columns = 960, meshHeight } = {}) {
  const cols = rimSamples(columns);
  const N = cols.length;
  const K = TOP_ROWS.length + LOW_ROWS;
  const pos = new Float32Array(N * K * 3);
  const spl = new Float32Array(N * K * 4);
  const shade = new Float32Array(N * K * 3); // per-vertex light shift: proud strata lighter, recesses darker
  const depthAt = (c, k) => {
    if (k < TOP_ROWS.length) return TOP_ROWS[k];
    const D = c.y - c.yb;
    const t = (k - TOP_ROWS.length + 1) / LOW_ROWS;
    return lerp(TOP_ROWS[TOP_ROWS.length - 1], D, t);
  };
  const bands = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const c = cols[i];
    c.yb = wallBottom(c);
    const D = c.y - c.yb;
    for (let k = 0; k < K; k++) {
      const d = depthAt(c, k);
      const o = wallOffset(c, d, D);
      const v = (i * K + k) * 3;
      pos[v] = c.x + c.nx * o;
      pos[v + 1] = c.y - d;
      pos[v + 2] = c.z + c.nz * o;
      wallBands(c, d, bands);
      spl.set(bands, (i * K + k) * 4);
      // relief light: compare with the soft average offset at this depth
      const ref = -0.1 + (d > 2.6 ? 0.05 : 0);
      let lt = clamp((o - ref) * 0.16, -0.1, 0.08);
      if (d < 0.32) lt -= 0.09 * (1 - d / 0.32); // in the shade of the grass lip
      shade[(i * K + k) * 3] = 0.5 + lt;
    }
  }
  // smooth normals from the whole ring grid (so sector seams match); winding faces outwards
  // (the rim runs counter-clockwise seen from above)
  const nrm = new Float32Array(N * K * 3);
  {
    const P = (i, k) => [pos[(((i + N) % N) * K + k) * 3], pos[(((i + N) % N) * K + k) * 3 + 1], pos[(((i + N) % N) * K + k) * 3 + 2]];
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < K; k++) {
        const a = P(i + 1, k), b = P(i - 1, k);
        const c = P(i, Math.max(0, k - 1)), d = P(i, Math.min(K - 1, k + 1));
        const tx = a[0] - b[0], ty = a[1] - b[1], tz = a[2] - b[2]; // along the rim
        const ux = c[0] - d[0], uy = c[1] - d[1], uz = c[2] - d[2]; // up the wall
        let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        // make sure it points out of the island
        const col = cols[i];
        if (nx * col.nx + nz * col.nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const v = (i * K + k) * 3;
        nrm[v] = nx; nrm[v + 1] = ny; nrm[v + 2] = nz;
      }
    }
  }
  const group = new THREE.Group();
  group.name = 'terrain:edge';
  for (const m of sectorMeshes(N, K, { position: [pos, 3], normal: [nrm, 3], aSplat: [spl, 4], color: [shade, 3] }, M.wall, { name: 'terrain:wall' })) group.add(m);

  // ---- grass lip -------------------------------------------------------------------------------
  {
    const lp = [];
    const ln = [];
    const quad = (a, b, c, d) => lp.push(...a, ...b, ...c, ...a, ...c, ...d);
    const pts = [];
    for (let i = 0; i < N; i++) {
      const c = cols[i];
      const rough = vnoise(Math.cos(c.a) * 90, Math.sin(c.a) * 90, 431);
      const jag = hash2(i, 7, 433);
      const over = c.river ? 0.0 : (0.2 + rough * 0.16) * (c.rocky > 0.6 ? 0.45 : 1);
      const drop = c.river ? 0.06 : (0.27 + rough * 0.16 + (jag > 0.75 ? 0.1 : 0) + (jag < 0.12 ? -0.06 : 0)) * (c.rocky > 0.6 ? 0.6 : 1);
      c.over = over;
      c.drop = drop;
      const ix = c.x - c.nx * 0.45, iz = c.z - c.nz * 0.45;
      const iy = meshHeight(ix, iz) + 0.012;
      pts.push({
        p0: [ix, iy, iz],
        p1: [c.x + c.nx * over * 0.7, c.y + 0.03, c.z + c.nz * over * 0.7],
        p2: [c.x + c.nx * over, c.y - 0.02 - drop * 0.25, c.z + c.nz * over],
        p3: [c.x + c.nx * (over * 0.9), c.y - drop, c.z + c.nz * (over * 0.9)],
        p4: [c.x - c.nx * 0.12, c.y - drop + 0.03, c.z - c.nz * 0.12],
      });
    }
    for (let i = 0; i < N; i++) {
      const A = pts[i], B = pts[(i + 1) % N];
      quad(A.p0, B.p0, B.p1, A.p1);
      quad(A.p1, B.p1, B.p2, A.p2);
      quad(A.p2, B.p2, B.p3, A.p3);
      quad(A.p3, B.p3, B.p4, A.p4);
    }
    void ln;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    g.computeVertexNormals();
    // ground weights from just inside the rim, so the lip matches the grass next to it
    const p = g.attributes.position;
    const s1 = new Float32Array(p.count * 4), s2 = new Float32Array(p.count * 4), col = new Float32Array(p.count * 3);
    const w = {};
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), z = p.getZ(v);
      const a = Math.atan2(z / ZS, x);
      const r = L.rimRadius(a);
      const rx = Math.cos(a) * (r - 0.5), rz = Math.sin(a) * (r - 0.5) * ZS;
      groundWeights(rx, rz, w);
      // a fringe of grass in the ground's own greens: dirt, trail and shore fold into the lawn here (then the same
      // olive and green sibling split as the ground next to it)
      w.lawn += w.dirt + w.trail + w.shore;
      grassSplit(rx, rz, w);
      s1.set([w.lawn, w.meadow, 0, 0], v * 4);
      s2.set([0, w.rock, w.snow, w.litter], v * 4);
      // the lip's face and underside sit in its own shade
      const ny = g.attributes.normal.getY(v);
      // the outer face and its rounded edge read as a dark grass fringe (plus the round D sky compensation)
      col[v * 3] = 0.5 + (ny < 0.5 ? -0.24 : ny < 0.85 ? -0.07 : 0) + GROUND_SKY.comp * (1 - ny);
    }
    g.setAttribute('aSplat', new THREE.BufferAttribute(s1, 4));
    g.setAttribute('aSplat2', new THREE.BufferAttribute(s2, 4));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const lip = new THREE.Mesh(g, M.ground);
    lip.name = 'terrain:lip';
    lip.layers.enable(LAYER_SHADOW);
    group.add(lip);
  }

  // ---- underside -------------------------------------------------------------------------------
  const bottom = [];
  for (let i = 0; i < N; i++) {
    const v = (i * K + K - 1) * 3;
    bottom.push([pos[v], pos[v + 1], pos[v + 2]]);
  }
  const under = buildUnderside(bottom, cols, M);
  group.add(under.mesh);

  /** outward offset of the wall at angle a and depth d below the rim (for the edge waterfall) */
  const offsetAt = (a, d) => {
    const i = ((Math.round((a / TAU) * N) % N) + N) % N;
    const c = cols[i];
    return wallOffset(c, d, c.y - c.yb);
  };
  return { group, cols, bottom, offsetAt, under };
}

// tiers of the underside: [fraction of the way down, radius scale]. Steep bands near the rim (seen from
// the 30 degree camera) with inward shelves between, then a tapering root to the tip.
const TIERS = [
  [0.0, 1.0], [0.05, 0.988], [0.12, 0.972], [0.14, 0.935], [0.22, 0.915], [0.3, 0.885], [0.32, 0.84], [0.42, 0.81], [0.5, 0.755],
  [0.52, 0.69], [0.62, 0.625], [0.7, 0.53], [0.73, 0.44], [0.82, 0.335], [0.88, 0.235], [0.93, 0.14], [0.97, 0.06], [1.0, 0.0],
];

function buildUnderside(bottom, cols, M) {
  const N = bottom.length;
  const R = TIERS.length;
  const pos = new Float32Array(N * R * 3);
  for (let i = 0; i < N; i++) {
    const c = cols[i];
    const ca = Math.cos(c.a), sa = Math.sin(c.a);
    const [bx, by, bz] = bottom[i];
    const lobe = ridged(ca * 2.2 + 4, sa * 2.2 + 1, 3, 451); // deeper hanging lobes in places
    for (let j = 0; j < R; j++) {
      let [t, s] = TIERS[j];
      if (j > 0 && j < R - 1) {
        t = clamp(t + (vnoise(ca * 5 + j * 1.7, sa * 5, 453) - 0.5) * 0.05 + (lobe - 0.5) * 0.06 * t, 0.01, 0.99);
        s *= 1 + (vnoise(ca * 13 + j, sa * 13 - j, 455) - 0.5) * 0.12 + (ridged(ca * 16 + j * 0.3, sa * 16, 2, 457) - 0.5) * 0.08;
      }
      const tipY = TIP_Y + (1 - lobe) * 0;
      const y = lerp(by, tipY, t) - (lobe - 0.5) * 3 * Math.sin(t * Math.PI);
      const v = (i * R + j) * 3;
      pos[v] = TIP.x + (bx - TIP.x) * s;
      pos[v + 1] = j === 0 ? by : y;
      pos[v + 2] = TIP.z + (bz - TIP.z) * s;
    }
  }
  const nrm = new Float32Array(N * R * 3);
  for (let i = 0; i < N * R; i++) nrm[i * 3 + 1] = -1;
  const mesh = new THREE.Group();
  mesh.name = 'terrain:under';
  // the underside's shadow would fall on nothing, so it stays out of the shadow pass
  for (const m of sectorMeshes(N, R, { position: [pos, 3], normal: [nrm, 3] }, M.under, { name: 'terrain:under', shadow: false })) mesh.add(m);
  return { mesh, tiersAt: (i, j) => [pos[(i * R + j) * 3], pos[(i * R + j) * 3 + 1], pos[(i * R + j) * 3 + 2]], R, N };
}

// ---- hanging spikes under the island -----------------------------------------------------------------

function spikeGeo(seed, sides = 7, rings = 7) {
  const rng = new Rng(seed);
  const pts = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const r = j === rings ? 0 : Math.pow(1 - t, 0.85) * (1 + rng.float(-0.12, 0.12));
    const ox = rng.float(-0.08, 0.08) * t, oz = rng.float(-0.08, 0.08) * t;
    const ring = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU + seed;
      const k = r * (1 + (hash2(i, j, seed) - 0.5) * 0.35);
      ring.push([Math.cos(a) * k + ox, -t, Math.sin(a) * k + oz]);
    }
    pts.push(ring);
  }
  const p = [];
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < sides; i++) {
      const a = pts[j][i], b = pts[j][(i + 1) % sides], c = pts[j + 1][i], d = pts[j + 1][(i + 1) % sides];
      p.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  // cap on top (inside the mass, but never a hole)
  for (let i = 0; i < sides; i++) {
    const a = pts[0][i], b = pts[0][(i + 1) % sides];
    p.push(0, 0, 0, ...b, ...a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

export function buildSpikes(under, M, rng) {
  const geos = [0, 1, 2, 3].map((k) => spikeGeo(3 + k * 11));
  const items = [[], [], [], []];
  const { N, R } = under;
  const shelves = [3, 4, 6, 7, 9, 10, 12, 13, 14];
  for (let n = 0; n < 46; n++) {
    const j = shelves[rng.int(0, shelves.length - 1)];
    const i = rng.int(0, N - 1);
    const [x, y, z] = under.tiersAt(i, j);
    const depth = TIP_Y - y;
    const len = clamp(rng.float(3, 10) * (1 - j / R) + 2, 2, Math.max(2.5, -depth * 0.9 + 4));
    const rad = rng.float(1.1, 3.2) * (1 - j / R * 0.6);
    // pull a little inwards so the spike's top sits inside the mass
    const cx = TIP.x + (x - TIP.x) * 0.96, cz = TIP.z + (z - TIP.z) * 0.96;
    items[n % 4].push({ x: cx, y: y + 0.6, z: cz, ry: rng.float(0, TAU), s: [rad, len, rad * rng.float(0.8, 1.2)] });
  }
  const g = new THREE.Group();
  g.name = 'terrain:spikes';
  items.forEach((list, k) => list.length && g.add(instances(geos[k], M.under, list, { name: `terrain:spike${k}`, castShadow: false })));
  return g;
}

// ---- ledges set into the cliff -------------------------------------------------------------------------

/**
 * Ledge blocks along the strata of the tall cliffs: each sector of the rim gets a few strata depths and
 * the ledges run along them in broken rows (gaps between), so the wall reads as layered rock.
 * A few single ledges sit in the stone under the soil of the lower walls.
 */
export function planWallCrags(wall, rng) {
  const { cols } = wall;
  const N = cols.length;
  const rocky = [], soil = [];
  const SECT = 24;
  const per = Math.ceil(N / SECT);
  for (let s0 = 0; s0 < N; s0 += per) {
    // strata depths for this sector (metres below the rim), shared by its columns
    const strata = [];
    for (let d = rng.float(2.4, 4.2); d < 40; d += rng.float(3.2, 6.0)) strata.push(d);
    for (let i = s0; i < Math.min(N, s0 + per); i += 6) {
      const c = cols[i];
      if (c.river || c.nearFall < 7) continue;
      const D = c.y - c.yb;
      const tall = D > 10;
      if (!tall) {
        if (!rng.chance(0.07)) continue;
        const d = rng.float(3.0, Math.max(3.2, D - 2.5));
        const o = wall.offsetAt(c.a, d) + 0.2;
        soil.push({ x: c.x + c.nx * o, y: c.y - d, z: c.z + c.nz * o, ry: Math.atan2(c.nx, c.nz) + rng.float(-0.12, 0.12), rz: rng.float(-0.05, 0.05), s: [rng.float(0.9, 1.6), rng.float(0.6, 1.0), 0.45], light: rng.float(-0.06, 0.04), shape: CRAG_MONO + rng.int(0, CRAG_LEDGES - 1) });
        continue;
      }
      for (const d0 of strata) {
        if (d0 > D - 2) break;
        // rows are broken: noise along the rim decides where a ledge sits
        if (vnoise(i * 0.07 + d0 * 1.3, d0, 441) < 0.68) continue;
        const d = d0 + rng.float(-0.15, 0.15);
        const depth = rng.float(0.6, 1.4);
        const o = wall.offsetAt(c.a, d) + depth * 0.4;
        rocky.push({
          x: c.x + c.nx * o, y: c.y - d, z: c.z + c.nz * o, ry: Math.atan2(c.nx, c.nz) + rng.float(-0.1, 0.1),
          rz: rng.float(-0.04, 0.04), s: [rng.float(1.6, 3.2), rng.float(1.0, 2.6), depth], light: rng.float(-0.05, 0.04), shape: CRAG_MONO + rng.int(0, CRAG_LEDGES - 1),
        });
      }
    }
  }
  return { rocky, soil };
}

// ---- roots, vines and stones in the wall ---------------------------------------------------------------

/** a thin tapering tube along points (one Catmull-Rom subdivision, few sides): cheap roots */
function rootTube(points, radius, sides = 4) {
  const curve = new THREE.CatmullRomCurve3(points);
  const n = Math.max(3, points.length * 2);
  const P = curve.getSpacedPoints(n);
  const p = [];
  const up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const rings = P.map((c, i) => {
    t.copy(P[Math.min(n, i + 1)]).sub(P[Math.max(0, i - 1)]).normalize();
    a.crossVectors(t, Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up).normalize();
    b.crossVectors(t, a).normalize();
    const r = radius(i / n);
    const ring = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * TAU;
      ring.push([c.x + (a.x * Math.cos(ang) + b.x * Math.sin(ang)) * r, c.y + (a.y * Math.cos(ang) + b.y * Math.sin(ang)) * r, c.z + (a.z * Math.cos(ang) + b.z * Math.sin(ang)) * r]);
    }
    return ring;
  });
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < sides; k++) {
      const A = rings[i][k], B = rings[i][(k + 1) % sides], C = rings[i + 1][k], D = rings[i + 1][(k + 1) % sides];
      p.push(...A, ...B, ...C, ...B, ...D, ...C);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

export function buildEdgeLife(wall, M, shapes, rng) {
  const { cols } = wall;
  const N = cols.length;
  const group = new THREE.Group();
  group.name = 'terrain:edgeLife';
  const rootParts = [];
  const stoneItems = [[], [], [], [], [], []];
  const vineItems = [[], [], [], []];
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  for (let i = 0; i < N; i++) {
    const c = cols[i];
    if (c.river || c.nearFall < 5.5) continue;
    const treeNear = Math.max(L.zones.woods(c.x - c.nx * 2, c.z - c.nz * 2), L.zones.pine(c.x - c.nx * 2, c.z - c.nz * 2), L.zones.birch(c.x - c.nx * 2, c.z - c.nz * 2));
    const g = c.grassy;
    // roots poking out of the soil: small clusters that wander down the wall, some dangling free
    if (g > 0.5 && rng.chance(0.035 + treeNear * 0.12)) {
      const n = 1 + (rng.chance(0.5) ? 1 : 0) + (rng.chance(treeNear) ? 1 : 0);
      const tx = -c.nz, tz = c.nx;
      for (let r = 0; r < n; r++) {
        const side0 = rng.float(-0.35, 0.35);
        let d = rng.float(0.15, 0.9);
        let lat = side0;
        let out = 0.04;
        const pts = [];
        const steps = rng.int(5, 8);
        const drift = rng.float(-0.12, 0.12);
        for (let k = 0; k <= steps; k++) {
          const o = Math.max(wall.offsetAt(c.a, Math.min(d, 3)), -0.1) + out;
          pts.push(v3(c.x + c.nx * o + tx * lat, c.y - d, c.z + c.nz * o + tz * lat));
          // mostly down, wandering sideways, bulging away from the wall and back
          d += rng.float(0.18, 0.42) * (k === 0 ? 0.5 : 1);
          lat += drift + rng.float(-0.12, 0.12);
          out = clamp(out + rng.float(-0.05, 0.08), 0.02, 0.26);
        }
        const r0 = rng.float(0.018, 0.045) * (1 + treeNear * 0.5);
        rootParts.push(rootTube(pts, (t) => r0 * (1 - t * 0.8) + 0.005, 4));
        if (rng.chance(0.35)) {
          const p0 = pts[Math.min(2, pts.length - 1)].clone();
          const p1 = p0.clone().add(v3(tx * rng.float(-0.4, 0.4), -rng.float(0.2, 0.5), tz * rng.float(-0.4, 0.4)));
          const p2 = p1.clone().add(v3(c.nx * 0.06 + tx * rng.float(-0.2, 0.2), -rng.float(0.25, 0.5), c.nz * 0.06 + tz * rng.float(-0.2, 0.2)));
          rootParts.push(rootTube([p0, p1, p2], (t) => r0 * 0.55 * (1 - t * 0.8) + 0.004, 4));
        }
      }
    }
    // stones bedded in the clay and the stone below
    if (rng.chance(g > 0.5 ? 0.16 : 0.1)) {
      const d = g > 0.5 ? (rng.chance(0.6) ? rng.float(0.7, 2.2) : rng.float(2.2, 5.5)) : rng.float(0.3, 6);
      const o = wall.offsetAt(c.a, d);
      const r = rng.float(0.08, 0.3) * (d > 2.4 ? 1.4 : 1);
      stoneItems[rng.int(0, 5)].push({ x: c.x + c.nx * (o + r * 0.1), y: c.y - d, z: c.z + c.nz * (o + r * 0.1), ry: rng.float(0, TAU), rx: rng.float(-0.6, 0.6), s: [r, r * rng.float(0.5, 0.85), r * rng.float(0.8, 1.1)], light: rng.float(-0.08, 0.04) });
    }
    // vines hanging from the lip
    if (g > 0.5 && rng.chance(0.035 + treeNear * 0.08)) {
      const vo = (c.over ?? 0.25) + 0.05;
      vineItems[rng.int(0, 3)].push({ x: c.x + c.nx * vo, y: c.y - (c.drop ?? 0.2) * 0.6, z: c.z + c.nz * vo, ry: Math.atan2(c.nx, c.nz) + rng.float(-0.3, 0.3), s: rng.float(0.7, 1.35) });
    }
  }
  if (rootParts.length) {
    const m = new THREE.Mesh(merge(rootParts), M.root);
    m.name = 'terrain:roots';
    m.layers.enable(LAYER_SHADOW);
    group.add(m);
  }
  stoneItems.forEach((list, k) => list.length && group.add(instances(shapes.boulder[k], M.wallRock, list, { name: `terrain:wallStone${k}` })));
  const vines = vineGeos();
  vineItems.forEach((list, k) => list.length && group.add(instances(vines[k], M.vine, list, { name: `terrain:vine${k}`, castShadow: false })));
  return group;
}

/** a hanging vine: a wavy strand of little leaf clumps, hanging down from y = 0 */
function vineGeos() {
  const out = [];
  for (let k = 0; k < 4; k++) {
    const rng = new Rng(500 + k);
    const parts = [];
    const len = 1.2 + k * 0.55;
    const n = Math.round(len / 0.14);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const y = -t * len;
      const wx = Math.sin(t * 7 + k) * 0.05;
      const r = (0.075 - t * 0.03) * rng.float(0.8, 1.2);
      parts.push(blob(r, { detail: 0, lump: 0.3, seed: k * 31 + i }).translate(wx + rng.float(-0.03, 0.03), y, rng.float(0, 0.06)));
      if (rng.chance(0.25)) parts.push(blob(r * 0.7, { detail: 0, lump: 0.3, seed: k * 17 + i }).translate(wx + rng.float(-0.12, 0.12), y - 0.03, 0.03));
    }
    out.push(merge(parts));
  }
  return out;
}

// ---- hanging roots under the island --------------------------------------------------------------------

export function buildUnderRoots(under, M, rng) {
  const parts = [];
  const { N } = under;
  for (let n = 0; n < 70; n++) {
    const i = rng.int(0, N - 1);
    const j = rng.pick([1, 2, 3, 4, 5, 6]);
    const [x, y, z] = under.tiersAt(i, j);
    const cx = TIP.x + (x - TIP.x) * 0.985, cz = TIP.z + (z - TIP.z) * 0.985;
    const len = rng.float(1.5, 6.5);
    const pts = [];
    const dx = rng.float(-0.4, 0.4), dz = rng.float(-0.4, 0.4);
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      pts.push(new THREE.Vector3(cx + dx * t + Math.sin(t * 5 + n) * 0.12, y + 0.3 - len * t, cz + dz * t + Math.cos(t * 4 + n) * 0.12));
    }
    const r0 = rng.float(0.04, 0.12);
    parts.push(rootTube(pts, (t) => r0 * (1 - t * 0.85) + 0.01, 5));
  }
  const m = new THREE.Mesh(merge(parts), M.root);
  m.name = 'terrain:underRoots';
  return m;
}

// ---- floating islets ------------------------------------------------------------------------------------

export const ISLETS = [
  { x: -24, y: -7, z: 79, r: 4.2, tree: true, seed: 1 },
  { x: 90, y: 3, z: -6, r: 5.0, tree: true, seed: 2 },
  { x: -93, y: -5, z: 10, r: 4.6, rock: true, seed: 3 },
  { x: 68, y: 13, z: -62, r: 3.4, seed: 4 },
  { x: -66, y: -13, z: 58, r: 3.0, tree: true, seed: 5 },
  { x: 84, y: -19, z: 48, r: 2.4, seed: 6 },
  { x: -80, y: 9, z: -46, r: 2.8, rock: true, seed: 7 },
];

function isletWeights(x, z, out, y, R) {
  for (const k of ['lawn', 'meadow', 'dirt', 'trail', 'shore', 'rock', 'snow', 'litter']) out[k] = 0;
  const n = fbm(x * 0.6 + R, z * 0.6, 2, 461);
  out.meadow = smoothstep(0.4, 0.6, n);
  out.lawn = 1 - out.meadow;
  return out;
}

export function buildIslet(def, M, shapes) {
  const rng = new Rng(900 + def.seed);
  const R = def.r;
  const g = new THREE.Group();
  g.name = `terrain:islet${def.seed}`;
  const SEG = 40;
  const rimR = (a) => R * (1 + (vnoise(Math.cos(a) * 1.6 + def.seed * 7, Math.sin(a) * 1.6, 471) - 0.5) * 0.45);
  const topH = (x, z) => {
    const d = Math.hypot(x, z) / R;
    return Math.max(0, 1 - d * d) * R * 0.09 + (fbm(x * 0.5 + def.seed, z * 0.5, 2, 473) - 0.5) * 0.25;
  };
  // top: polar grid
  const RINGS = 6;
  const tp = [];
  const ring = [];
  for (let j = 0; j <= RINGS; j++) {
    const row = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU;
      const r = rimR(a) * (j / RINGS);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      row.push([x, topH(x, z), z]);
    }
    ring.push(row);
  }
  for (let j = 0; j < RINGS; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = ring[j][i], b = ring[j][(i + 1) % SEG], c = ring[j + 1][i], d = ring[j + 1][(i + 1) % SEG];
      tp.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  top.computeVertexNormals();
  {
    const p = top.attributes.position;
    const s1 = new Float32Array(p.count * 4), s2 = new Float32Array(p.count * 4), col = new Float32Array(p.count * 3);
    const w = {};
    for (let v = 0; v < p.count; v++) {
      isletWeights(p.getX(v) + def.x, p.getZ(v) + def.z, w, 0, R);
      grassSplit(p.getX(v) + def.x, p.getZ(v) + def.z, w);
      s1.set([w.lawn, w.meadow, 0, 0], v * 4);
      col[v * 3] = 0.5 + (Math.hypot(p.getX(v), p.getZ(v)) / R) * -0.04 + GROUND_SKY.comp * (1 - top.attributes.normal.getY(v));
    }
    top.setAttribute('aSplat', new THREE.BufferAttribute(s1, 4));
    top.setAttribute('aSplat2', new THREE.BufferAttribute(s2, 4));
    top.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const topM = new THREE.Mesh(top, M.ground);
  topM.layers.enable(LAYER_SHADOW);
  g.add(topM);

  // wall (soil) and craggy underside cone
  const wallD = R * 0.35 + 0.8;
  const tipD = R * rng.float(1.9, 2.6) + 2;
  const prof = [
    [0, 1.0, 0], [0.18, 1.025, 0.14], [0.4, 0.985, wallD * 0.55], [0.7, 0.95, wallD], [1, 0.92, wallD + 0.3],
    [1.4, 0.8, wallD + 0.4], [1.8, 0.74, wallD + tipD * 0.2], [2.2, 0.6, wallD + tipD * 0.26], [2.6, 0.52, wallD + tipD * 0.42],
    [3.0, 0.4, wallD + tipD * 0.48], [3.4, 0.3, wallD + tipD * 0.66], [3.8, 0.2, wallD + tipD * 0.74], [4.2, 0.1, wallD + tipD * 0.9], [5, 0, wallD + tipD],
  ];
  const rows = prof.length;
  const wp = [], ws = [];
  const grid = [];
  for (let j = 0; j < rows; j++) {
    const row = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU;
      const [, s, d] = prof[j];
      const lobe = vnoise(Math.cos(a) * 1.8 + def.seed * 3, Math.sin(a) * 1.8, 475);
      const rr = rimR(a) * s * (j > 1 ? 1 + (hash2(i, j, def.seed) - 0.5) * 0.24 + (lobe - 0.5) * 0.3 * Math.min(1, j / 6) : 1);
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const y = j === 0 ? topH(Math.cos(a) * rimR(a), Math.sin(a) * rimR(a)) : topH(Math.cos(a) * rimR(a), Math.sin(a) * rimR(a)) - d - (j > 4 ? (hash2(i, j + 9, def.seed) - 0.5) * 0.7 + (lobe - 0.5) * tipD * 0.3 * (j / rows) : 0);
      const band = d < 0.35 ? [1, 0, 0, 0] : d < wallD * 0.62 ? [0, 1, 0, 0] : d < wallD + 0.2 ? [0, 0, 0, 1] : [0, 0, 1, 0];
      row.push({ p: [x, y, z], b: band });
    }
    grid.push(row);
  }
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = grid[j][i], b = grid[j][(i + 1) % SEG], c = grid[j + 1][i], d = grid[j + 1][(i + 1) % SEG];
      for (const q of [a, b, c, b, d, c]) {
        wp.push(...q.p);
        ws.push(...q.b);
      }
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  wg.setAttribute('aSplat', new THREE.Float32BufferAttribute(ws, 4));
  {
    const n = wp.length / 3;
    const col = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) col[v * 3] = 0.5 + (hash2(v, 3, def.seed) - 0.5) * 0.06;
    wg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  wg.computeVertexNormals();
  const wm = new THREE.Mesh(wg, M.wall);
  wm.layers.enable(LAYER_SHADOW);
  g.add(wm);

  // hanging roots
  const roots = [];
  for (let k = 0; k < Math.round(R * 2.5); k++) {
    const a = rng.float(0, TAU);
    const rr = rimR(a) * rng.float(0.55, 0.92);
    const y0 = -wallD * rng.float(0.6, 1.1);
    const len = rng.float(0.6, 2.2);
    const pts = [0, 1, 2, 3].map((t) => new THREE.Vector3(Math.cos(a) * (rr + t * 0.05) + Math.sin(t * 2 + k) * 0.06, y0 - (len * t) / 3, Math.sin(a) * (rr + t * 0.05)));
    const r0 = rng.float(0.02, 0.05);
    roots.push(rootTube(pts, (t) => r0 * (1 - t * 0.8) + 0.006, 4));
  }
  const rm = new THREE.Mesh(merge(roots), M.root);
  rm.layers.enable(LAYER_SHADOW);
  g.add(rm);

  // a tiny tree
  if (def.tree) {
    const tx = rng.float(-R * 0.25, R * 0.25), tz = rng.float(-R * 0.25, R * 0.25);
    const ty = topH(tx, tz) - 0.05;
    const h = rng.float(1.5, 2.1);
    const trunk = merge([
      cyl(0.06, 0.1, h, 6),
      cyl(0.03, 0.05, h * 0.45, 5).rotateZ(0.8).translate(0.12, h * 0.55, 0),
      cyl(0.03, 0.05, h * 0.4, 5).rotateZ(-0.9).translate(-0.1, h * 0.6, 0.02),
    ]);
    const tm = new THREE.Mesh(trunk, M.isletBark);
    tm.position.set(tx, ty, tz);
    tm.layers.enable(LAYER_SHADOW);
    g.add(tm);
    const leaves = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU * 1.7 + rng.float(-0.3, 0.3);
      const rr = k === 0 ? 0 : rng.float(0.35, 0.75);
      const cr = rng.float(0.42, 0.62);
      const b = blob(cr, { detail: 1, lump: 0.25, seed: def.seed * 13 + k, squash: 0.85 }).translate(Math.cos(a) * rr, h + 0.15 + (k === 0 ? 0.35 : rng.float(-0.25, 0.3)), Math.sin(a) * rr);
      const n = b.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let v = 0; v < n; v++) c[v * 3] = 0.5 + rng.float(-0.04, 0.04) + (k === 0 ? 0.04 : 0);
      b.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      leaves.push(b);
    }
    const lm = new THREE.Mesh(merge(leaves, true), M.isletLeaf);
    lm.position.set(tx, ty, tz);
    lm.layers.enable(LAYER_SHADOW);
    g.add(lm);
  }
  if (def.rock) {
    const items = [{ x: rng.float(-R * 0.3, R * 0.3), z: rng.float(-R * 0.3, R * 0.3), r: rng.float(0.5, 0.8) }, { x: rng.float(-R * 0.4, R * 0.4), z: rng.float(-R * 0.4, R * 0.4), r: rng.float(0.22, 0.36) }];
    for (const it of items) {
      it.y = topH(it.x, it.z) - it.r * 0.15;
      it.s = [it.r, it.r * 0.8, it.r];
      it.ry = rng.float(0, TAU);
    }
    g.add(instances(shapes.mossy[def.seed % shapes.mossy.length], M.mossy, items, { name: 'terrain:isletRock' }));
  }
  g.position.set(def.x, def.y, def.z);
  g.userData.base = def.y;
  g.userData.phase = rng.float(0, TAU);
  g.userData.speed = rng.float(0.16, 0.26);
  return g;
}
