import * as THREE from 'three';
import { U, MAX_LIGHTS } from '../../engine/material.js';
import { defineRamp, ramp, rampTones } from '../../engine/palette.js';
import { smoothstep, clamp, lerp } from '../../engine/noise.js';

// Water surfaces: the river (in three bodies split by the two falls), the spring and plunge pools,
// the pond and the outflow to the island's edge.
//
// Each body is a 0.25 m grid laid over its region. A vertex gets the body's water level; the visible
// water is the part of the grid that is wet (ground below the level) and connected to the river or
// pool. Everything else is tucked under the ground, so the bank always cuts the water cleanly: there
// is never a gap at the shore and never a floating edge. At the falls' lips and at the island rim the
// mesh is clipped along a straight line, which is where the falling sheets start.

export const STEP = 0.25;
const MARGIN = 1.25; // how far past the river's half width a body may reach (under the banks)
export const MAX_ROCKS = 40;

// ---------------------------------------------------------------------------------------------
// colour ramps (dark + cool to light + warm)

// the pond: still water, sage green (it holds the trees around it). Open water draws tone 5 with a 25 % lattice of
// tone 4 dots (the reference pond: #6d866b with #566e54 dots). Round D: tone 5 (and water.sheen's) a step of about
// 2 % darker, so the open water's mean comes down to the reference's (0.478 against 0.462) with more drifts in it.
defineRamp('water.pond', {
  spring: ['#1d322e', '#283f39', '#355046', '#436152', '#55725c', '#67856e', '#86a48a', '#a4bca3'],
  summer: ['#1c302e', '#273f3a', '#344f46', '#425e52', '#546e5a', '#66816e', '#84a08a', '#a2b8a4'],
  autumn: ['#1d2e2d', '#283c38', '#344c44', '#425a4f', '#536a58', '#647c68', '#829a85', '#9fb39f'],
  winter: ['#212f36', '#2c3d45', '#3a4d56', '#485c66', '#586d77', '#687e88', '#879ca4', '#a5b7bd'],
});
// the river and the mountain pools: moving water, a grey teal a little bluer than the pond (it holds the sky), half a
// step lighter. Round C eased it 42 % toward the pond and a touch greyer: as turquoise it was the most saturated
// thing in the day frames (tone 5 saturation 0.39, now 0.29)
defineRamp('water.river', {
  spring: ['#1d3132', '#263f3f', '#314e4c', '#41645d', '#557b6f', '#699386', '#7fa798', '#9dbcae'],
  summer: ['#1c2f31', '#253d3d', '#304c4a', '#40625d', '#557a6f', '#689185', '#7da597', '#9bbaad'],
  autumn: ['#1c2d2f', '#253a3a', '#304947', '#3f5c58', '#527369', '#65897d', '#7a9c90', '#97b2a5'],
  winter: ['#222f36', '#2c3d45', '#384d55', '#465d66', '#576f78', '#6c858d', '#869ea4', '#a6b8bd'],
});
// sky caught in the ripples (tone for tone with the two above): a grey blue at about the value of the dots. Round D:
// tone 5 a little darker (the reference's blue dots are #5e7479 / #61777a), so blue dots keep their contrast on the
// bluer base in the drifts
defineRamp('water.sky', {
  summer: ['#1d2a33', '#26363f', '#30444e', '#3c535e', '#4b636e', '#5c767c', '#71888f', '#8fa3a8'],
  winter: ['#1f2c38', '#283846', '#334656', '#405668', '#4f6674', '#607884', '#778d99', '#95a8b2'],
});
// the pond's second base tone and its mid dots (tone for tone with the pond): the pond 40 % of the way to the sky one
// tone up. The reference pond splits its base between a sage (#6d866a) and a bluer grey teal (#6d8675) and its dots
// between dark green, a mid grey teal (#5c7369) and the sky's blue grey
defineRamp('water.sheen', {
  spring: ['#213435', '#2b4141', '#385150', '#46625d', '#577369', '#6a857a', '#8aa496', '#9cb2a5'],
  summer: ['#203235', '#2b4142', '#375150', '#46605d', '#577168', '#69837a', '#88a196', '#9ab0a6'],
  autumn: ['#213134', '#2b3f41', '#374f4e', '#465e5b', '#566e67', '#688076', '#879e93', '#99ada3'],
  winter: ['#24333c', '#2f414c', '#3c515d', '#4b606c', '#5b717c', '#6d838d', '#8da1aa', '#9fb1b9'],
});
// night: the water is a flat dark slate sheet (it holds the night sky), lit as painted by the moon tint; tone 2 is
// the sheet (lands near the reference's #2c4049 under the night light), 1 the ripples and shade, 3-4 lamp light
// (warm greys, so a lantern's small pool reads as lamplight, not a pale grey disc)
defineRamp('water.night', ['#2b323b', '#323c46', '#43505a', '#5a5c58', '#726c58']);
// foam and glints: pale grey teal, never white (the brightest pixels in the day water)
defineRamp('water.foam', ['#7fa3a0', '#97b6b2', '#adc6c1', '#c3d5d0']);
defineRamp('water.ice', ['#566d7a', '#6e8694', '#89a0ad', '#a5b9c4', '#c1d1d9', '#dee8ed']);

// ---------------------------------------------------------------------------------------------
// polylines with arc length

export class Line {
  constructor(pts) {
    this.pts = pts;
    this.s = [0];
    for (let i = 1; i < pts.length; i++) this.s.push(this.s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.len = this.s[this.s.length - 1];
  }
  /** point, unit tangent and half width at arc length s */
  at(s) {
    s = clamp(s, 0, this.len);
    let i = 0;
    while (i < this.pts.length - 2 && this.s[i + 1] < s) i++;
    const a = this.pts[i], b = this.pts[i + 1];
    const seg = this.s[i + 1] - this.s[i];
    const t = seg > 0 ? (s - this.s[i]) / seg : 0;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / seg, dz: (b[1] - a[1]) / seg, w: a[2] + (b[2] - a[2]) * t, i, t };
  }
  /** tangent averaged over +-r metres (no kinks at the corners) */
  tangent(s, r = 1.4) {
    let dx = 0, dz = 0;
    for (const o of [-r, -r * 0.5, 0, r * 0.5, r]) {
      const p = this.at(s + o);
      dx += p.dx;
      dz += p.dz;
    }
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  /** nearest point with s limited to [s0, s1]: { d, s, x, z, dx, dz, w, side } */
  nearest(x, z, s0 = 0, s1 = this.len) {
    let best = null;
    for (let i = 0; i < this.pts.length - 1; i++) {
      const sa = this.s[i], sb = this.s[i + 1];
      if (sb < s0 || sa > s1) continue;
      const a = this.pts[i], b = this.pts[i + 1];
      const vx = b[0] - a[0], vz = b[1] - a[1];
      const len = sb - sa;
      const t0 = clamp((s0 - sa) / len), t1 = clamp((s1 - sa) / len);
      const t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (len * len), t0, t1);
      const px = a[0] + vx * t, pz = a[1] + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) {
        const side = Math.sign((vx * (z - pz) - vz * (x - px)) || 1);
        best = { d, s: sa + len * t, x: px, z: pz, dx: vx / len, dz: vz / len, w: a[2] + (b[2] - a[2]) * t, side };
      }
    }
    return best;
  }
}

/** piecewise linear level along s from knots [[s, level], ...] */
function knotLevel(knots, s) {
  if (s <= knots[0][0]) return knots[0][1];
  for (let i = 0; i < knots.length - 1; i++) {
    const [sa, la] = knots[i], [sb, lb] = knots[i + 1];
    if (s <= sb) return sb > sa ? lerp(la, lb, (s - sa) / (sb - sa)) : lb;
  }
  return knots[knots.length - 1][1];
}
function knotSlope(knots, s) {
  return (knotLevel(knots, s - 0.8) - knotLevel(knots, s + 0.8)) / 1.6;
}

// ---------------------------------------------------------------------------------------------
// the plan of the water: bodies, lips, the rim crossing

/**
 * Works out where the water is from the layout and the terrain heights.
 * Returns { R1, R2, lips: [{ name, x, z, dx, dz, s, top, bottom, line }], rim: {...}, bodies: [...] }.
 */
export function planWater(L) {
  const R1 = new Line(L.RIVER);
  const R2 = new Line(L.RIVER_OUT);
  const H = L.height;

  // the lips: walk downstream from a little before each fall until the bed drops away
  const lips = [];
  for (const f of L.RIVER_FALLS) {
    const i = L.RIVER.findIndex((p) => Math.abs(p[0] - f.from[0]) < 1e-6 && Math.abs(p[1] - f.from[1]) < 1e-6);
    const sFrom = R1.s[Math.max(0, i)];
    let sLip = sFrom;
    for (let s = sFrom - 2.5; s < sFrom + 3; s += 0.02) {
      const p = R1.at(s);
      if (H(p.x, p.z) < f.top - 1.15) {
        sLip = s - 0.06;
        break;
      }
    }
    const p = R1.at(sLip);
    const [dx, dz] = R1.tangent(sLip, 0.6);
    lips.push({ name: f.name, s: sLip, x: p.x, z: p.z, dx, dz, top: f.top, bottom: f.bottom, width: f.width, w: p.w });
  }
  const [mtn, cas] = lips;

  // where the outflow crosses the rim
  let sRim = R2.len;
  for (let s = 0; s < R2.len; s += 0.02) {
    const p = R2.at(s);
    if (L.edgeDist(p.x, p.z) < 0) {
      sRim = s;
      break;
    }
  }
  const rp = R2.at(sRim);
  // the rim's outward normal there (gradient of edgeDist)
  const e = 0.2;
  let nx = -(L.edgeDist(rp.x + e, rp.z) - L.edgeDist(rp.x - e, rp.z));
  let nz = -(L.edgeDist(rp.x, rp.z + e) - L.edgeDist(rp.x, rp.z - e));
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;
  // the lip line sits a few centimetres inside the rim
  const rim = { name: 'edge', s: sRim, x: rp.x - nx * 0.04, z: rp.z - nz * 0.04, dx: nx, dz: nz, w: rp.w };

  // levels along the river, per body (falls cut the river into separate bodies)
  const RP = L.RIVER;
  const lvl = (i) => RP[i][3];
  // level along the river with fall segments held at their top (the level of the water above a lip)
  const levelAbove = (s) => {
    let i = 0;
    while (i < RP.length - 2 && R1.s[i + 1] < s) i++;
    const a = RP[i], b = RP[i + 1];
    if (a[3] - b[3] > 1) return a[3];
    return lerp(a[3], b[3], clamp((s - R1.s[i]) / (R1.s[i + 1] - R1.s[i])));
  };
  const knots1 = [];
  for (let i = 0; i < RP.length && R1.s[i] < mtn.s; i++) knots1.push([R1.s[i], lvl(i)]);
  knots1.push([mtn.s, levelAbove(mtn.s)]);
  mtn.top = knots1[knots1.length - 1][1];

  const knots2 = [[mtn.s, mtn.bottom]];
  for (let i = 0; i < RP.length; i++) if (R1.s[i] > mtn.s && R1.s[i] < cas.s && lvl(i) <= mtn.bottom + 0.01) knots2.push([R1.s[i], lvl(i)]);
  knots2.push([cas.s, levelAbove(cas.s)]);
  cas.top = knots2[knots2.length - 1][1];

  const knots3 = [[cas.s, cas.bottom]];
  for (let i = 0; i < RP.length; i++) if (R1.s[i] > cas.s && lvl(i) <= cas.bottom + 0.01) knots3.push([R1.s[i], lvl(i)]);
  const knotsOut = L.RIVER_OUT.map((p, i) => [R2.s[i], p[3]]);
  rim.top = knotLevel(knotsOut, sRim);

  const P = L.POND, SP = L.SPRING, PL = L.PLUNGE;
  const pondIn = R1.at(R1.len - 2.2); // where the stream meets the pond
  const pondOut = R2.at(1.8);

  // potential flow in a pool: a source and a sink
  const potential = (x, z, src, snk, k) => {
    const ax = x - src[0], az = z - src[1];
    const bx = x - snk[0], bz = z - snk[1];
    const a2 = Math.max(ax * ax + az * az, 0.8), b2 = Math.max(bx * bx + bz * bz, 0.8);
    return [k * (ax / a2 - bx / b2), k * (az / a2 - bz / b2)];
  };
  const riverSample = (line, knots, x, z, s0, s1, lipS = null) => {
    const n = line.nearest(x, z, s0, s1);
    if (!n || n.d > n.w + MARGIN) return null;
    const level = knotLevel(knots, n.s);
    const slope = Math.max(0, knotSlope(knots, n.s));
    let speed = clamp(0.32 + 3.2 * slope, 0.3, 1.8);
    if (lipS !== null) speed *= 1 + 0.9 * Math.exp(-Math.abs(lipS - n.s) / 1.4);
    const k = clamp(n.d / Math.max(n.w, 0.3));
    speed *= Math.max(0.3, 1 - 0.65 * k * k);
    const [tx, tz] = line.tangent(n.s);
    return { level, fx: tx * speed, fz: tz * speed, s: n.s, d: n.d * n.side, w: n.w, near: n.d - n.w };
  };

  const bodies = [
    {
      name: 'spring',
      cuts: [{ x: mtn.x, z: mtn.z, nx: mtn.dx, nz: mtn.dz, r: 5 }],
      seeds: [[SP.x, SP.z]],
      line: R1, s0: 0, s1: mtn.s,
      sample(x, z) {
        const r = riverSample(R1, knots1, x, z, 0, mtn.s + 0.6, mtn.s);
        const ds = Math.hypot(x - SP.x, z - SP.z) / SP.r;
        if (!r && ds > 1.35) return null;
        const pool = potential(x, z, [SP.x - 0.9, SP.z - 1.2], [L.RIVER[1][0], L.RIVER[1][1]], 0.16);
        if (!r) return { level: SP.level, fx: pool[0], fz: pool[1], rw: 0, tl: 1 };
        const k = smoothstep(0.85, 1.3, ds);
        return { level: lerp(SP.level, r.level, k), fx: lerp(pool[0], r.fx, k), fz: lerp(pool[1], r.fz, k), rw: k, tl: 1, s: r.s, d: r.d };
      },
      pinned: (x, z) => Math.hypot(x - SP.x, z - SP.z) < SP.r * 0.85,
    },
    {
      name: 'plunge',
      cuts: [{ x: cas.x, z: cas.z, nx: cas.dx, nz: cas.dz, r: 5 }],
      seeds: [[PL.x, PL.z]],
      line: R1, s0: mtn.s, s1: cas.s,
      sample(x, z) {
        const r = riverSample(R1, knots2, x, z, mtn.s - 0.6, cas.s + 0.6, cas.s);
        const dp = Math.hypot(x - PL.x, z - PL.z) / PL.r;
        if (!r && dp > 1.35) return null;
        const out = R1.at(R1.s[4] - 1.2);
        const pool = potential(x, z, [mtn.x + mtn.dx * 1.0, mtn.z + mtn.dz * 1.0], [out.x, out.z], 0.45);
        if (!r) return { level: PL.level, fx: pool[0], fz: pool[1], rw: 0, tl: 1 };
        const k = smoothstep(0.85, 1.3, dp);
        return { level: lerp(PL.level, r.level, k), fx: lerp(pool[0], r.fx, k), fz: lerp(pool[1], r.fz, k), rw: k, tl: 1, s: r.s, d: r.d };
      },
      pinned: (x, z) => Math.hypot(x - PL.x, z - PL.z) < PL.r * 0.85,
    },
    {
      name: 'main',
      cuts: [{ x: rim.x, z: rim.z, nx: rim.dx, nz: rim.dz, r: 6 }],
      seeds: [[P.x, P.z]],
      line: R1, s0: cas.s, s1: R1.len, line2: R2, s20: 0, s21: sRim,
      sample(x, z) {
        const a = riverSample(R1, knots3, x, z, cas.s - 0.6, R1.len);
        const nearRim = Math.hypot(x - rim.x, z - rim.z) < 5.5;
        let b = riverSample(R2, knotsOut, x, z, 0, R2.len, sRim);
        if (b && L.edgeDist(x, z) < (nearRim ? -1.5 : 0)) b = null;
        const pe = L.pondDist(x, z);
        if (!a && !b && pe > 1.35) return null;
        const pool = potential(x, z, [pondIn.x, pondIn.z], [pondOut.x, pondOut.z], 0.3);
        pool[0] += 0.03;
        pool[1] += 0.02;
        let r = a && b ? (a.near < b.near ? a : b) : a || b;
        if (!r) return { level: P.level, fx: pool[0], fz: pool[1], rw: 0, tl: 0 };
        const k = smoothstep(0.92, 1.4, pe);
        return { level: lerp(P.level, r.level, k), fx: lerp(pool[0], r.fx, k), fz: lerp(pool[1], r.fz, k), rw: k, tl: smoothstep(1.05, 1.9, pe), s: r === b ? r.s + 500 : r.s, d: r.d };
      },
      pinned: (x, z) => L.pondDist(x, z) < 0.9,
    },
  ];
  // seeds along the river centre lines
  for (let s = 0.2; s < mtn.s - 0.2; s += 0.5) bodies[0].seeds.push([R1.at(s).x, R1.at(s).z]);
  for (let s = mtn.s + 0.6; s < cas.s - 0.2; s += 0.5) bodies[1].seeds.push([R1.at(s).x, R1.at(s).z]);
  for (let s = cas.s + 0.5; s < R1.len; s += 0.5) bodies[2].seeds.push([R1.at(s).x, R1.at(s).z]);
  for (let s = 0; s < sRim - 0.1; s += 0.5) bodies[2].seeds.push([R2.at(s).x, R2.at(s).z]);

  // bounding boxes
  const grow = (bb, x, z, r) => {
    bb[0] = Math.min(bb[0], x - r);
    bb[1] = Math.min(bb[1], z - r);
    bb[2] = Math.max(bb[2], x + r);
    bb[3] = Math.max(bb[3], z + r);
  };
  const lineBox = (bb, line, s0, s1) => {
    for (let s = s0; s <= s1 + 0.5; s += 0.5) {
      const p = line.at(Math.min(s, s1));
      grow(bb, p.x, p.z, p.w + MARGIN + 1);
    }
  };
  const bb0 = [1e9, 1e9, -1e9, -1e9];
  grow(bb0, SP.x, SP.z, SP.r * 1.4);
  lineBox(bb0, R1, 0, mtn.s + 0.6);
  const bb1 = [1e9, 1e9, -1e9, -1e9];
  grow(bb1, PL.x, PL.z, PL.r * 1.4);
  lineBox(bb1, R1, mtn.s - 0.6, cas.s + 0.6);
  const bb2 = [1e9, 1e9, -1e9, -1e9];
  lineBox(bb2, R1, cas.s - 0.6, R1.len);
  lineBox(bb2, R2, 0, sRim + 1.5);
  grow(bb2, P.x, P.z, Math.max(P.rx, P.rz) * 1.45);
  bodies[0].bb = bb0;
  bodies[1].bb = bb1;
  bodies[2].bb = bb2;

  return { R1, R2, lips, rim, bodies, knots: { knots1, knots2, knots3, knotsOut } };
}

// ---------------------------------------------------------------------------------------------
// grids and meshes

/**
 * Sample a body over its grid: level, flow, wetness, the connected water, shore distances.
 * Returns the grid (kept for queries) and a triangle mesh.
 */
export function buildBody(L, body) {
  const H = L.height;
  const [x0, z0, x1, z1] = body.bb;
  const gx0 = Math.floor(x0 / STEP) * STEP, gz0 = Math.floor(z0 / STEP) * STEP;
  const nx = Math.ceil((x1 - gx0) / STEP) + 1, nz = Math.ceil((z1 - gz0) / STEP) + 1;
  const N = nx * nz;
  const lev = new Float32Array(N), hgt = new Float32Array(N);
  const fx = new Float32Array(N), fz = new Float32Array(N);
  const rs = new Float32Array(N), rd = new Float32Array(N), rw = new Float32Array(N), tl = new Float32Array(N);
  const reg = new Uint8Array(N), pin = new Uint8Array(N);
  for (let j = 0; j < nz; j++) {
    const z = gz0 + j * STEP;
    for (let i = 0; i < nx; i++) {
      const x = gx0 + i * STEP;
      const k = j * nx + i;
      hgt[k] = H(x, z);
      const r = body.sample(x, z);
      if (!r) continue;
      reg[k] = 1;
      lev[k] = r.level;
      fx[k] = r.fx;
      fz[k] = r.fz;
      rw[k] = r.rw;
      tl[k] = r.tl;
      rs[k] = r.s ?? 0;
      rd[k] = r.d ?? 0;
      pin[k] = body.pinned(x, z) ? 1 : 0;
    }
  }
  // smooth level and flow (removes the seams the nearest-point lookup leaves at the bends)
  const tmp = new Float32Array(N), tfx = new Float32Array(N), tfz = new Float32Array(N);
  for (let it = 0; it < 6; it++) {
    tmp.set(lev);
    tfx.set(fx);
    tfz.set(fz);
    for (let j = 1; j < nz - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        if (!reg[k]) continue;
        let sl = 0, sx = 0, sz = 0, n = 0;
        for (const o of [k - 1, k + 1, k - nx, k + nx]) {
          if (!reg[o]) continue;
          sl += tmp[o];
          sx += tfx[o];
          sz += tfz[o];
          n++;
        }
        if (!n) continue;
        if (!pin[k]) lev[k] = tmp[k] * 0.5 + (sl / n) * 0.5;
        fx[k] = tfx[k] * 0.5 + (sx / n) * 0.5;
        fz[k] = tfz[k] * 0.5 + (sz / n) * 0.5;
      }
    }
  }
  // wet and connected
  const wet = new Uint8Array(N);
  for (let k = 0; k < N; k++) wet[k] = reg[k] && hgt[k] < lev[k] - 0.004 ? 1 : 0;
  const conn = new Uint8Array(N);
  const stack = [];
  for (const [sx, sz] of body.seeds) {
    const i = Math.round((sx - gx0) / STEP), j = Math.round((sz - gz0) / STEP);
    if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
    const k = j * nx + i;
    if (wet[k] && !conn[k]) {
      conn[k] = 1;
      stack.push(k);
    }
  }
  while (stack.length) {
    const k = stack.pop();
    const i = k % nx, j = (k / nx) | 0;
    if (i > 0 && wet[k - 1] && !conn[k - 1]) { conn[k - 1] = 1; stack.push(k - 1); }
    if (i < nx - 1 && wet[k + 1] && !conn[k + 1]) { conn[k + 1] = 1; stack.push(k + 1); }
    if (j > 0 && wet[k - nx] && !conn[k - nx]) { conn[k - nx] = 1; stack.push(k - nx); }
    if (j < nz - 1 && wet[k + nx] && !conn[k + nx]) { conn[k + nx] = 1; stack.push(k + nx); }
  }
  // distance to the shore (metres), chamfer transform seeded with the sub-cell crossing
  const INF = 1e6;
  const dist = new Float32Array(N).fill(INF);
  for (let k = 0; k < N; k++) {
    if (!conn[k]) {
      dist[k] = 0;
      continue;
    }
    const i = k % nx, j = (k / nx) | 0;
    const dw = lev[k] - hgt[k];
    for (const [o, ok] of [[k - 1, i > 0], [k + 1, i < nx - 1], [k - nx, j > 0], [k + nx, j < nz - 1]]) {
      if (!ok || conn[o]) continue;
      const dd = Math.min(0, lev[o] - hgt[o]);
      const tcross = dw / Math.max(1e-4, dw - dd);
      dist[k] = Math.min(dist[k], STEP * clamp(tcross, 0.05, 1));
    }
  }
  const D1 = STEP, D2 = STEP * Math.SQRT2;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      if (!conn[k]) continue;
      dist[k] = Math.min(dist[k], dist[k - 1] + D1, dist[k - nx] + D1, dist[k - nx - 1] + D2, dist[k - nx + 1] + D2);
    }
    for (let j = nz - 2; j > 0; j--) for (let i = nx - 2; i > 0; i--) {
      const k = j * nx + i;
      if (!conn[k]) continue;
      dist[k] = Math.min(dist[k], dist[k + 1] + D1, dist[k + nx] + D1, dist[k + nx + 1] + D2, dist[k + nx - 1] + D2);
    }
  }

  // triangles of every cell that touches the connected water
  const vy = (k) => (conn[k] ? lev[k] : Math.min(lev[k], hgt[k] - 0.035));
  const tris = [];
  const vert = (k) => {
    const i = k % nx, j = (k / nx) | 0;
    return [gx0 + i * STEP, vy(k), gz0 + j * STEP, lev[k] - hgt[k], fx[k], fz[k], Math.min(dist[k], 4), rs[k], rd[k], rw[k], tl[k]];
  };
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      if (!(conn[a] || conn[b] || conn[c] || conn[d])) continue;
      if (!(reg[a] || reg[b] || reg[c] || reg[d])) continue;
      const va = vert(a), vb = vert(b), vc = vert(c), vd = vert(d);
      // split along the diagonal whose ends agree best on depth (cleaner shore lines)
      if (Math.abs(va[3] - vd[3]) < Math.abs(vb[3] - vc[3])) {
        tris.push([va, vc, vd], [va, vd, vb]);
      } else {
        tris.push([va, vc, vb], [vb, vc, vd]);
      }
    }
  }
  // clip at the lips / the rim
  let out = tris;
  for (const cut of body.cuts) {
    const next = [];
    for (const t of out) {
      const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cz = (t[0][2] + t[1][2] + t[2][2]) / 3;
      if (Math.hypot(cx - cut.x, cz - cut.z) > cut.r) {
        next.push(t);
        continue;
      }
      for (const c of clipTri(t, cut)) next.push(c);
    }
    out = next;
  }

  const n = out.length * 3;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const aDepth = new Float32Array(n), aFlow = new Float32Array(n * 2), aShore = new Float32Array(n), aRiver = new Float32Array(n * 4);
  let v = 0;
  for (const t of out) {
    for (const p of t) {
      pos.set([p[0], p[1], p[2]], v * 3);
      nor.set([0, 1, 0], v * 3);
      aDepth[v] = p[3];
      aFlow[v * 2] = p[4];
      aFlow[v * 2 + 1] = p[5];
      aShore[v] = p[6];
      aRiver.set([p[7], p[8], p[9], p[10]], v * 4);
      v++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aDepth', new THREE.BufferAttribute(aDepth, 1));
  g.setAttribute('aFlow', new THREE.BufferAttribute(aFlow, 2));
  g.setAttribute('aShore', new THREE.BufferAttribute(aShore, 1));
  g.setAttribute('aRiver', new THREE.BufferAttribute(aRiver, 4));
  g.computeBoundingSphere();
  g.computeBoundingBox();

  const grid = { x0: gx0, z0: gz0, nx, nz, lev, hgt, fx, fz, conn, dist, rw, tl, cuts: body.cuts, name: body.name, H };
  let wetCount = 0, edgeWet = 0;
  for (let k = 0; k < N; k++) if (conn[k]) wetCount++;
  for (let k = 0; k < N; k++) if (wet[k] && !conn[k] && reg[k]) edgeWet++;
  return { geometry: g, grid, stats: { cells: nx * nz, wet: wetCount, strayWet: edgeWet, tris: out.length } };
}

/** clip a triangle (vertices are attribute arrays, [0] x, [2] z) to the side dot(p - c, n) <= 0 */
function clipTri(t, cut) {
  const side = (p) => (p[0] - cut.x) * cut.nx + (p[2] - cut.z) * cut.nz;
  const poly = [];
  for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3];
    const sa = side(a), sb = side(b);
    if (sa <= 0) poly.push(a);
    if ((sa <= 0) !== (sb <= 0)) {
      const k = sa / (sa - sb);
      poly.push(a.map((v, j) => v + (b[j] - v) * k));
    }
  }
  const res = [];
  for (let i = 1; i < poly.length - 1; i++) res.push([poly[0], poly[i], poly[i + 1]]);
  return res;
}

/** bilinear lookup in a body grid: { level, depth, shore, fx, fz, wet } or null */
export function gridSample(gr, x, z) {
  const fi = (x - gr.x0) / STEP, fj = (z - gr.z0) / STEP;
  const i = Math.floor(fi), j = Math.floor(fj);
  if (i < 0 || j < 0 || i >= gr.nx - 1 || j >= gr.nz - 1) return null;
  const k = j * gr.nx + i;
  const c = gr.conn;
  const wsum = c[k] + c[k + 1] + c[k + gr.nx] + c[k + gr.nx + 1];
  if (!wsum) return null;
  for (const cut of gr.cuts) {
    if (Math.hypot(x - cut.x, z - cut.z) < cut.r && (x - cut.x) * cut.nx + (z - cut.z) * cut.nz > 0) return null;
  }
  const u = fi - i, v = fj - j;
  const bl = (a) => (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + gr.nx] * (1 - u) + a[k + gr.nx + 1] * u) * v;
  const level = bl(gr.lev);
  const ground = gr.H(x, z);
  return { level, depth: level - ground, shore: bl(gr.dist), fx: bl(gr.fx), fz: bl(gr.fz), river: bl(gr.rw), wet: level - ground > 0 && wsum >= 2, body: gr.name };
}

// ---------------------------------------------------------------------------------------------
// the surface shader

export const SHADER_COMMON = /* glsl */ `
float iHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float iHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float iNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(iHash3(i), iHash3(i + vec3(1, 0, 0)), f.x), mix(iHash3(i + vec3(0, 1, 0)), iHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(iHash3(i + vec3(0, 0, 1)), iHash3(i + vec3(1, 0, 1)), f.x), mix(iHash3(i + vec3(0, 1, 1)), iHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float iNoise2(vec2 p) { return iNoise(vec3(p, 0.5)); }
float iFbm(vec2 p) { return iNoise2(p) * 0.55 + iNoise2(p * 2.07 + 3.1) * 0.3 + iNoise2(p * 4.3 + 7.7) * 0.15; }
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
vec3 pal(float r, float tone, float season) {
  return texelFetch(uPalette, ivec2(int(tone), int(r) * 4 + int(season)), 0).rgb;
}
const vec2 POISSON[12] = vec2[12](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));
// Soft cast shadows, the land's kernel (engine/material.js): the 12 taps spread over a disc of uShadowSoftPx art
// pixels (the same penumbra width on screen at every zoom), each compared against the receiving plane ng at the tap
// (receiver-plane bias, so a wide kernel never shades its own surface at low sun). Returns the lit fraction.
float shadowAt(vec3 wp, vec3 n, vec3 ng) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp + n * 0.06, 1.0);
  vec3 s = sc.xyz / sc.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  vec3 r0 = vec3(uShadowMatrix[0][0], uShadowMatrix[1][0], uShadowMatrix[2][0]);
  vec3 r1 = vec3(uShadowMatrix[0][1], uShadowMatrix[1][1], uShadowMatrix[2][1]);
  vec3 r2 = vec3(uShadowMatrix[0][2], uShadowMatrix[1][2], uShadowMatrix[2][2]);
  float ia = inversesqrt(dot(r0, r0));
  float b = length(r2);
  float rad = max(uShadowSoftPx / (uPPU * ia), uShadowTexel.x * uShadowSoft);
  float ndl = max(-dot(ng, r2) / b, 0.08);
  vec2 gm = vec2(dot(ng, r0), dot(ng, r1)) * ia / ndl;
  gm *= min(1.0, 12.0 / max(length(gm), 1e-4));
  vec2 g = gm * b * ia;
  float bias = 0.0009;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 o = POISSON[i] * rad;
    sum += step(s.z + dot(g, o) - bias, texture(uShadowMap, s.xy + o).r);
  }
  return sum / 12.0;
}
float seasonAt(vec2 p) {
  float s0 = floor(mod(uSeason, 4.0));
  float sb = fract(uSeason);
  float sn = iFbm(p * 0.06 + 31.0);
  return (sb > 0.001 && sb > sn * 0.9 + 0.05) ? mod(s0 + 1.0, 4.0) : s0;
}
// point lights (lanterns, windows): returns the banded light amount, fills the colour. rk scales the lights' reach;
// lin 1 = a linear falloff (the water: a lantern by the pond makes a small pool of a few warm rings right under it,
// capped, never a pale disc), 0 = the land's squared falloff
float lampsAt(vec3 wp, vec3 N, ivec2 pix, out vec3 lampC, float rk, float lin) {
  vec3 lampCol = vec3(0.0);
  float lampI = 0.0;
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i].xyz - wp;
    float d = length(L);
    float r = uLightPos[i].w * rk;
    if (d < r) {
      float att = 1.0 - d / r;
      att *= mix(att, 0.6, lin);
      float nl = clamp(dot(N, L / max(d, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
      float k = att * nl * uLightCol[i].w;
      lampCol += uLightCol[i].rgb * k;
      lampI += k;
    }
  }
  lampC = lampI > 1e-4 ? lampCol / lampI : vec3(0.0);
  return floor(clamp(lampI, 0.0, mix(1.5, 1.0, lin)) * 4.0 + bayer4(pix + 2)) / 4.0;
}
`;

const SHARED_UNIFORMS = /* glsl */ `
uniform float uTime;
uniform float uPass;
uniform sampler2D uPalette;
uniform float uSeason;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform vec3 uSunTint;
uniform vec3 uShadeTint;
uniform float uSkyAmt;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec2 uShadowTexel;
uniform float uShadowSoft;
uniform float uShadowSoftPx;
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec4 uLightCol[${MAX_LIGHTS}];
uniform int uLightCount;
uniform float uLamps;
uniform float uSnow;
uniform float uRain;
uniform float uWeatherDark;
uniform float uWeatherGrey;
uniform float uPPU;
uniform vec2 uPixOrigin;
uniform float uCloudShadow;
uniform vec2 uCloudOffset;
uniform float uCloudScale;
uniform vec3 uCamDir;
uniform vec4 uWind;
`;
export { SHARED_UNIFORMS };

const SURF_VERT = /* glsl */ `
in float aDepth;
in vec2 aFlow;
in float aShore;
in vec4 aRiver;
out vec3 vWorld;
out float vDepth;
out vec2 vFlow;
out float vShore;
out vec4 vRiver;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vDepth = aDepth;
  vFlow = aFlow;
  vShore = aShore;
  vRiver = aRiver;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SURF_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${SHARED_UNIFORMS}
uniform float uRampPond;
uniform float uRampRiver;
uniform float uRampSky;
uniform float uRampSheen;
uniform float uRampNight;
uniform float uRampFoam;
uniform float uRampIce;
uniform float uRampSnow;
uniform vec4 uRocks[${MAX_ROCKS}];
uniform int uRockCount;
uniform vec4 uLips[4];
uniform int uLipCount;
uniform vec4 uImpacts[4];
uniform int uImpactCount;
uniform float uFreeze;
uniform float uNight;
uniform float uWeatherShift;
in vec3 vWorld;
in float vDepth;
in vec2 vFlow;
in float vShore;
in vec4 vRiver;
${SHADER_COMMON}

void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  vec2 P = vWorld.xz;
  float t = uTime;
  float speed = length(vFlow);
  vec2 dir = speed > 1e-4 ? vFlow / speed : vec2(0.7071, 0.7071);
  float calm = 1.0 - smoothstep(0.12, 0.45, speed);
  float rapid = smoothstep(0.55, 1.25, speed);
  float rw = clamp(vRiver.z, 0.0, 1.0);
  float season = seasonAt(P);
  vec3 N = vec3(0.0, 1.0, 0.0);
  float fw = max(fwidth(vShore), 1e-4);
  float apx = 1.0 / max(uPPU, 1.0); // one art pixel in metres
  float night = uNight;
  float still = 1.0 - smoothstep(0.16, 0.3, speed); // the pond and the slow pools: no foam, darker rings

  // ---- light: soft cast shadows (the land's art-pixel kernel) and, under real cloud, drifting cloud shadows ----
  float lit = smoothstep(0.1, 0.9, shadowAt(vWorld, N, N));
  float cmask = smoothstep(0.52, 0.62, iFbm(P * uCloudScale + uCloudOffset)) * step(0.3, uCloudShadow);
  float shade = (1.0 - lit * (1.0 - cmask)) * step(0.02, uSunAmt); // 0 in the light .. 1 in shade
  float diff = max(uSunDir.y, 0.0);
  float sun = diff * (1.0 - shade) * uSunAmt;
  vec3 lampC;
  float lampQ = lampsAt(vWorld, N, pix, lampC, 1.0, 1.0);

  // ---- tone (in ramp tones): open water sits at x.75, which the dither draws as the base tone with a regular
  // 2 px lattice of darker dots (25 %). Shade moves the whole lattice a tone down (the soft band in between steps
  // through checker and sparse light dots), the weather shifts it by whole tones (sweeping across the water
  // while it changes), and a 2-3 px band at the bank is a checker: a soft darker edge, no light rim ----
  float shoreK = 1.0 - smoothstep(1.5 * apx, 3.5 * apx, vShore);
  float sweep = 0.02 + 0.96 * iNoise2(P * 0.09 + 5.3);
  float tv = 4.75 - shade * (1.0 - night) - shoreK * 0.25 - floor(uWeatherShift + sweep);
  tv = clamp(tv, 0.0, 7.0);
  float base = floor(tv);
  float fq = floor(fract(tv) * 4.0 + 0.5) / 4.0;
  float up = step(bay, fq - 0.01);
  float tone = min(base + up, 7.0);
  float hiTone = min(base + step(0.01, fq), 7.0); // the lattice's base tone (the lighter of the two)
  bool dotPix = tone < hiTone - 0.5;            // this pixel drew the darker tone of the pair
  // pond and river ramps blend over the outflow in four flat steps with a narrow dithered seam (no hue jump)
  float tl4 = clamp(vRiver.w, 0.0, 1.0) * 4.0;
  float tlq = (floor(tl4) + step(bayer4(pix + ivec2(1, 2)), smoothstep(0.4, 0.6, fract(tl4)))) / 4.0;

  // ---- the sky in the water: in drifting patches the lattice dots catch the sky (blue grey at about their value),
  // and on the dot rows short screen-horizontal dashes (2-5 px) join them; on the river the dashes run with the flow
  float skyN = iNoise(vec3(float(pix.x) * 0.045 + t * 0.06, float(pix.y) * 0.13 - t * 0.02, t * 0.035));
  float skyPatch = step(0.6, skyN);
  // wide slow drifts (screen-horizontal streaks about 10-40 px long and 2-6 px tall, moving a pixel or so a second)
  // of the second base: there the base turns the bluer grey teal (water.sheen), every other dot steps to its mid grey
  // teal (the rest keep the dark green, as the reference's do all over), and in the drift cores the dots catch the
  // sky. Round D: the reference's open water splits its base about 70 / 30 between sage and the bluer tone, spread
  // evenly over the pond; ours was 83 / 17 in small patches, so one tone covered 60-70 % of it. Three octaves (the
  // finer two a little skewed) keep any 60 x 22 px stretch at about 10-50 % drift; a narrow dithered seam at the
  // drift's edge, no hard line. About 25 % of the water is drift, 10 % core.
  vec2 dp = vec2(pix);
  float driftN = iNoise(vec3(dp.x * 0.05 - t * 0.03 + 17.3, dp.y * 0.14 + t * 0.01 + 5.1, t * 0.014 + 2.7)) * 0.3
               + iNoise(vec3(dp.x * 0.09 + dp.y * 0.025 + t * 0.05 + 3.9, dp.y * 0.24 - dp.x * 0.012 - t * 0.02 + 8.2, t * 0.03 + 6.1)) * 0.4
               + iNoise(vec3(dp.x * 0.16 - dp.y * 0.03 + t * 0.07 + 9.1, dp.y * 0.4 + dp.x * 0.02 + 1.3, t * 0.04 + 4.4)) * 0.3;
  float driftQ = driftN + (bayer4(pix + ivec2(2, 1)) - 0.5) * 0.04;
  bool drift = driftQ > 0.57;
  float driftCore = step(0.63, driftQ);
  skyPatch = max(skyPatch, driftCore);
  bool driftMid = drift && (((pix.x >> 1) + (pix.y >> 1)) & 1) == 0;
  // round the sky patches the dots step through a mid grey teal, and in their cores the base turns the bluer grey
  // teal too, so open water holds two base tones and three dot tones in soft drifts instead of one even lattice
  bool sheenPix = dotPix ? ((skyN > 0.48 && skyN <= 0.6) || driftMid) : (skyN > 0.66 || drift);
  float dash = 0.0;
  if ((pix.y & 1) == 1) {
    float rowH = iHash(vec2(float(pix.y), 3.7));
    float xs = float(pix.x) + floor(rowH * 37.0);
    float cell = floor(xs / 8.0);
    float on = step(iHash(vec2(cell, float(pix.y)) + floor(t * 0.13 + rowH * 5.0) * 0.137), 0.3);
    float len = 2.0 + floor(iHash(vec2(cell + 0.5, float(pix.y))) * 2.99);
    dash = on * step(mod(xs, 8.0), len - 1.0);
  }
  float skyStill = max(dotPix ? skyPatch : 0.0, dash * step(0.52, skyN));
  float skyRiv = 0.0;
  {
    // the river: dashes along the flow lanes, one pixel thick, moving with the water
    float s = vRiver.x, d = vRiver.y;
    float wd = max(fwidth(d), 1e-4);
    float spacing = 0.21;
    float lane = floor(d / spacing);
    float lcd = abs(d - (lane + 0.5) * spacing);
    float lh = iHash(vec2(lane, 13.1));
    float u = s - t * speed * (0.85 + 0.35 * lh) * 1.1;
    float dashLen = mix(0.14, 0.36, iHash(vec2(lane, 3.7))) * (1.0 + rapid * 1.2);
    float period = dashLen + mix(0.6, 1.8, iHash(vec2(lane, 9.2))) * (1.0 - rapid * 0.5);
    float c2 = floor(u / period);
    float inDash = step(fract(u / period) * period, dashLen) * step(mix(0.74, 0.45, rapid), iHash(vec2(lane, c2)));
    skyRiv = step(lcd, 0.55 * wd) * inDash;
  }
  float sky = mix(skyStill, skyRiv, step(bayer4(pix + ivec2(3, 2)), rw));

  // ---- foam: only where the water moves (the river's banks and rapids, the falls); still water gets none ----
  float foam = 0.0;
  float lap = 0.5 + 0.5 * sin(t * 1.15 + P.x * 1.7 + P.y * 1.3);
  // streaming foam along the banks of the faster river
  foam = max(foam, step(vShore, 0.4) * step(0.84 - rapid * 0.2, iNoise(vec3(vRiver.x * 2.4 - t * speed * 2.0, vRiver.y * 5.0, t * 0.4))) * smoothstep(0.45, 0.9, speed));
  // white water on the rapids: broken streaks along the flow lanes
  {
    float d = vRiver.y;
    float wd = max(fwidth(d), 1e-4);
    float lane = floor(d / 0.13);
    float lcd = abs(d - (lane + 0.5) * 0.13);
    float u = vRiver.x - t * speed * (1.05 + 0.3 * iHash(vec2(lane, 2.2)));
    float len = mix(0.12, 0.4, iHash(vec2(lane, 5.5)));
    float per = len + mix(0.3, 1.0, iHash(vec2(lane, 8.8)));
    float on = step(fract(u / per) * per, len) * step(1.0 - rapid * 0.55, iHash(vec2(lane, floor(u / per))));
    float churn = step(0.62, iNoise(vec3(vRiver.x * 1.3 - t * speed * 1.2, d * 2.0, t * 0.3)));
    foam = max(foam, rw * on * step(lcd, 0.75 * wd + 0.004) * churn);
  }
  // rocks and posts: a foam ring and wake in moving water; on still water a darker ring one tone down and a short
  // darker reflection under them on screen (towards the camera), the way the reference grounds things in its pond
  float ring = 0.0;
  vec2 camF = normalize(uCamDir.xz + vec2(1e-5, 0.0));
  for (int i = 0; i < ${MAX_ROCKS}; i++) {
    if (i >= uRockCount) break;
    vec4 r = uRocks[i];
    vec2 dv = P - r.xy;
    float dist = length(dv) - r.z;
    if (dist > 2.5) continue;
    if (still > 0.5) {
      ring = max(ring, step(dist, max(1.6 * apx, 0.06)));
      float al = dot(dv, -camF);
      float ac = abs(dot(dv, vec2(-camF.y, camF.x)));
      float reach = r.z * 0.9 + 0.22;
      ring = max(ring, step(0.0, al) * step(al, reach) * step(ac, r.z * 0.75 + 0.6 * apx) * step(bay, 1.0 - 0.6 * al / reach));
    } else {
      float a = atan(dv.y, dv.x);
      float rr = step(dist, max(0.03 + 0.035 * (0.5 + 0.5 * sin(t * 1.9 + r.x * 3.0 + a * 3.0)), 1.2 * fw));
      vec2 q = vec2(dot(dv, dir), dot(dv, vec2(-dir.y, dir.x)));
      float reachW = 0.4 + 2.2 * speed;
      float wake = step(0.0, q.x) * step(abs(q.y), (r.z + 0.05) * (1.0 - q.x / reachW)) * step(0.55, iNoise2(vec2(q.x * 5.0 - t * speed * 5.0, q.y * 8.0)));
      foam = max(foam, max(rr, wake * smoothstep(0.08, 0.45, speed)) * step(0.5, r.w));
    }
  }
  // the brink of a fall
  float lipFoam = 0.0; // near a lip or a fall's foot the foam stays at the foam ramp's middle tones (no near-white bar)
  for (int i = 0; i < 4; i++) {
    if (i >= uLipCount) break;
    vec4 l = uLips[i];
    vec2 n = vec2(cos(l.z), sin(l.z));
    vec2 dv = P - l.xy;
    float sd = dot(dv, n);
    float lat = abs(dot(dv, vec2(-n.y, n.x)));
    if (lat > l.w + 0.6) continue;
    if (sd > 0.03 || sd < -0.8) continue;
    float br = 1.0 - smoothstep(0.0, 0.6, -sd);
    float streaks = iNoise(vec3(lat * 7.0, sd * 3.0 - t * 2.5, t * 0.5));
    foam = max(foam, step(1.0 - br * 0.6, streaks) * step(lat, l.w + 0.1));
    // the brink itself: a broken pale line (dashes about 0.1-0.25 m long), not a ruled edge across the whole lip
    foam = max(foam, step(-0.05 - 0.035 * lap, sd) * step(lat, l.w + 0.1) * step(0.44, iNoise2(vec2(lat * 7.0 + 1.3, 2.0 + l.x))));
    lipFoam = max(lipFoam, step(sd, 0.03) * step(-0.9, sd) * step(lat, l.w + 0.6));
  }
  // where a fall lands: churned water and rings, fading out in dots
  for (int i = 0; i < 4; i++) {
    if (i >= uImpactCount) break;
    vec4 im = uImpacts[i];
    float d = length(P - im.xy) / im.z;
    if (d > 2.2) continue;
    float churn = iNoise(vec3(P * 3.2, t * 1.7));
    foam = max(foam, step(0.36 + 0.6 * smoothstep(0.15, 1.1, d), churn) * step(d, 1.25) * step(bay, 1.0 - 0.5 * smoothstep(0.5, 1.2, d)) * im.w);
    float rg = abs(fract(d * 1.6 - t * 0.45) - 0.5);
    foam = max(foam, step(rg, 0.02 + 0.5 * fwidth(d * 1.6)) * step(0.66, iNoise2(P * 1.7 + t * 0.25)) * step(0.75, d) * (1.0 - smoothstep(1.2, 2.0, d)) * im.w);
    lipFoam = max(lipFoam, step(d, 2.2));
  }
  // rain rings
  float rainRing = 0.0;
  if (uRain > 0.01) {
    for (int k = 0; k < 2; k++) {
      vec2 g = P * 0.95 + float(k) * vec2(0.37, 0.61);
      vec2 cell = floor(g);
      vec2 loc = fract(g) - 0.5;
      float sd = iHash(cell + float(k) * 7.1);
      float tt = fract(t * (0.8 + 0.4 * iHash(cell + 2.0)) + sd * 3.0);
      vec2 c = (vec2(iHash(cell + 5.0), iHash(cell + 8.0)) - 0.5) * 0.55;
      float rr = length(loc - c);
      float rad = 0.03 + tt * 0.24;
      float on = step(sd, uRain * 0.2 * smoothstep(6.0, 12.0, uPPU));
      rainRing = max(rainRing, step(abs(rr - rad), 0.55 * fwidth(rr) + 0.002) * step(tt, 0.6) * on);
    }
  }

  // ---- colour (day) ----
  vec3 col = mix(pal(uRampPond, tone, season), pal(uRampRiver, tone, season), tlq);
  if (sheenPix && tlq < 0.5) col = pal(uRampSheen, tone, season);
  vec3 skyC = pal(uRampSky, hiTone, season);
  if (sky > 0.5) col = skyC;
  // the waterline of moving water: one light pixel where it runs along the bank, breathing in and out
  float edge = step(vShore, max(0.02 + 0.035 * lap, 1.05 * fw)) * step(-0.03, vDepth) * (1.0 - still);
  if (edge > 0.5) col = mix(pal(uRampPond, min(hiTone + 1.0, 7.0), season), pal(uRampRiver, min(hiTone + 1.0, 7.0), season), tlq);
  if (rainRing > 0.5) col = mix(pal(uRampPond, min(hiTone + 1.0, 7.0), season), pal(uRampRiver, min(hiTone + 1.0, 7.0), season), tlq);
  if (ring > 0.5) col = mix(pal(uRampPond, max(tone - 1.0, 0.0), season), pal(uRampRiver, max(tone - 1.0, 0.0), season), tlq);
  if (foam > 0.5) {
    float ft = clamp(1.0 + sun * 1.6 + (iHash(vec2(pix) + 0.3) - 0.5) * 0.9, 0.0, 3.0);
    col = pal(uRampFoam, floor(ft), season);
    // where a fall lands (and along its lip): teal and pale grey teal spray, a checker of the foam's two middle tones
    // and the water's own light tone, nothing near white
    if (lipFoam > 0.5) col = ((pix.x + pix.y) & 1) == 0 ? pal(uRampFoam, min(floor(ft), 2.0), season) : mix(pal(uRampPond, min(hiTone + 1.0, 7.0), season), pal(uRampRiver, min(hiTone + 1.0, 7.0), season), tlq);
  }

  // ---- ice (winter): the pond and pools freeze over from the banks in; the river only along its
  // slow edges; fast water and the foot of a fall stay open ----
  float frozen = 0.0;
  float deep = smoothstep(0.45, 1.65, vDepth);
  float sh = 1.0 - shade;
  if (uFreeze > 0.001) {
    float pondK = 1.0 - rw;
    float reach = uFreeze * mix((0.2 + 0.7 * (1.0 - rapid)) * (1.0 - smoothstep(0.5, 1.1, speed) * 0.7), 14.0, pondK * calm);
    for (int i = 0; i < 4; i++) {
      if (i >= uImpactCount) break;
      float d = length(P - uImpacts[i].xy) / uImpacts[i].z;
      reach *= smoothstep(0.9, 1.9, d);
    }
    float edgeN = iFbm(P * 0.55 + 4.0) - 0.5;
    float iceD = vShore - (reach + edgeN * min(1.4, reach * 0.6));
    if (iceD < 0.0) {
      frozen = 1.0;
      // a few long cracks: borders of big cells, one pixel wide, broken up
      vec2 g = P * 0.32;
      vec2 i0 = floor(g);
      float d1 = 9.0, d2 = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 c = i0 + vec2(x, y);
        vec2 o = c + vec2(iHash(c + 1.3), iHash(c + 7.9)) * 0.85 + 0.075;
        float dd = length(g - o);
        if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) { d2 = dd; }
      }
      float cedge = (d2 - d1) / 0.32;
      float crack = step(cedge, max(0.01, 0.75 * fwidth(cedge))) * step(0.52, iNoise2(P * 0.9 + 2.0));
      // the ice: pale and glassy, darker where it is clear over deep water, light streaks across
      float streakI = step(0.8, iNoise(vec3(float(pix.x + pix.y) * 0.04, float(pix.x - pix.y) * 0.4, 1.0)));
      float il = 2.55 - deep * 0.55 + (iFbm(P * 0.5) - 0.5) * 0.9 - (1.0 - sh) * uSunAmt * 0.9 + streakI * 0.75;
      float ib = floor(il);
      float itone = clamp(ib + step(bay, floor(fract(il) * 4.0 + 0.5) / 4.0 - 0.01), 0.0, 5.0);
      itone = max(itone - crack, 0.0);
      col = pal(uRampIce, itone, season);
      // snow drifted onto the ice in patches
      float sn = iFbm(P * 0.36 + 9.0) + (iHash(vec2(pix)) - 0.5) * 0.06;
      if (uSnow > 0.05 && sn > 0.63 - uSnow * 0.08 && crack < 0.5) {
        float st = clamp(3.2 + (sh - 0.5) * 1.6 + (bay - 0.5) * 0.9, 0.0, 4.0);
        col = pal(uRampSnow, floor(st), season);
      }
      // a bright rim where the ice meets open water
      if (iceD > -0.05 - fw && reach < 13.0) col = pal(uRampIce, 4.0, season);
    }
  }

  // ---- light colour ----
  float litMask = step(0.15, sun / max(uSunAmt, 1e-3)) * step(0.02, uSunAmt);
  vec3 tint = mix(uShadeTint, uSunTint, litMask);
  vec3 lampK = lampC * lampQ;
  col *= tint + lampK * 0.9;
  // grey weathers grey the water with the land (the tint dims it; this takes out the turquoise in fog and rain)
  col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), uWeatherGrey * 0.5 * (1.0 - frozen));

  // ---- night: a flat dark slate sheet (the night sky in the water), only about 15 % lighter than the ground; its
  // ripples are a few darker dashes, shade one tone down at the edges of the soft band, and a lamp lifts a small warm
  // pool of rings (at most a tone and a half at the core) ----
  if (night > 0.001) {
    float nt = 2.0 - step(0.5, dash) - step(0.5, shoreK) * step(bay, 0.5);
    nt = clamp(nt + floor(lampQ * 1.6 + bayer4(pix + 3) * 0.5), 0.0, 4.0);
    vec3 nc = pal(uRampNight, nt, season) * (tint + lampK * 2.6);
    if (ring > 0.5) nc *= 0.8;
    float k = night * (1.0 - frozen * 0.5) * (1.0 - foam * 0.6);
    col = mix(col, nc, k);
  }

  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, 0.0);
  // outline weight -1 is the engine's water flag: no outline, no height mist, little fog on these pixels
  oNormal = vec4(vn * 0.5 + 0.5, -1.0);
}
`;

/** the surface material (one, shared by every water body) */
export function makeSurfaceMaterial() {
  const own = {
    uRampPond: { value: ramp('water.pond') },
    uRampRiver: { value: ramp('water.river') },
    uRampSky: { value: ramp('water.sky') },
    uRampSheen: { value: ramp('water.sheen') },
    uRampNight: { value: ramp('water.night') },
    uRampFoam: { value: ramp('water.foam') },
    uRampIce: { value: ramp('water.ice') },
    uRampSnow: { value: ramp('snow') },
    uRocks: { value: Array.from({ length: MAX_ROCKS }, () => new THREE.Vector4()) },
    uRockCount: { value: 0 },
    uLips: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    uLipCount: { value: 0 },
    uImpacts: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    uImpactCount: { value: 0 },
    uFreeze: { value: 0 },
    uNight: { value: 0 },
    uWeatherShift: { value: 0 },
  };
  for (const r of ['water.pond', 'water.river', 'water.sky', 'water.sheen']) if (rampTones(r) !== 8) throw new Error(`${r} ramp must have 8 tones`);
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SURF_VERT,
    fragmentShader: SURF_FRAG,
    uniforms: { ...U, ...own },
  });
  m.name = 'water:surface';
  return m;
}

// ---------------------------------------------------------------------------------------------
// points for planting and anchors

/** where the connected water meets dry ground: [{ x, z, nx, nz, body }] (n points from the water outwards) */
export function shoreline(gr, keep = () => true) {
  const out = [];
  const { nx, nz, conn, lev, hgt, x0, z0 } = gr;
  const add = (ka, kb, ax, az, bx, bz) => {
    // ka wet, kb dry
    const da = lev[ka] - hgt[ka], db = lev[kb] - hgt[kb];
    const t = clamp(da / Math.max(1e-4, da - Math.min(db, 0)), 0, 1);
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const l = Math.hypot(bx - ax, bz - az) || 1;
    if (keep(x, z, (bx - ax) / l, (bz - az) / l)) out.push({ x, z, nx: (bx - ax) / l, nz: (bz - az) / l, body: gr.name });
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    const x = x0 + i * STEP, z = z0 + j * STEP;
    if (i < nx - 1 && conn[k] !== conn[k + 1]) conn[k] ? add(k, k + 1, x, z, x + STEP, z) : add(k + 1, k, x + STEP, z, x, z);
    if (j < nz - 1 && conn[k] !== conn[k + nx]) conn[k] ? add(k, k + nx, x, z, x, z + STEP) : add(k + nx, k, x, z + STEP, x, z);
  }
  return out;
}

/** connected water points at least minShore from the bank, thinned to every `every` cells */
export function openPoints(gr, minShore = 0.3, every = 2) {
  const out = [];
  for (let j = 0; j < gr.nz; j += every) for (let i = 0; i < gr.nx; i += every) {
    const k = j * gr.nx + i;
    if (gr.conn[k] && gr.dist[k] >= minShore) out.push([gr.x0 + i * STEP, gr.z0 + j * STEP]);
  }
  return out;
}
