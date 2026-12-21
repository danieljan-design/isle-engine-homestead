import * as THREE from 'three';
import { vnoise } from '../../engine/noise.js';

// Low-level modelling for the plants: an indexed mesh writer with per-vertex variation
// (colour attribute: x = tone shift + 0.5, y = ramp2 blend, z unused), tapered tubes for trunks
// and branches, and leaf clusters whose normals lean towards the whole canopy so a tree is lit as
// one mass while every cluster still has its own lit top and dark underside.

export class Geo {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.u = [];
    this.i = [];
    this.s = null; // optional aSplat (one-hot ramp choice per vertex)
    this.cur = [1, 0, 0, 0];
  }
  /** choose the splat ramp (0..3) for the vertices that follow */
  ramp(k) {
    if (!this.s) this.s = Array.from({ length: this.count * 4 }, (_, q) => (q % 4 === 0 ? 1 : 0));
    this.cur = [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, k === 3 ? 1 : 0];
    return this;
  }
  get count() {
    return this.p.length / 3;
  }
  v(x, y, z, nx, ny, nz, light = 0, blend = 0, s = 0, t = 0) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(0.5 + light, blend, 0);
    this.u.push(s, t);
    if (this.s) this.s.push(...this.cur);
    return this.count - 1;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.i.push(a, b, c, a, c, d);
  }
  /** append another Geo (optionally transformed by a Matrix4) */
  add(o, m = null) {
    const base = this.count;
    if (!m) {
      this.p.push(...o.p);
      this.n.push(...o.n);
    } else {
      const v = new THREE.Vector3();
      const nm = new THREE.Matrix3().getNormalMatrix(m);
      for (let k = 0; k < o.p.length; k += 3) {
        v.set(o.p[k], o.p[k + 1], o.p[k + 2]).applyMatrix4(m);
        this.p.push(v.x, v.y, v.z);
        v.set(o.n[k], o.n[k + 1], o.n[k + 2]).applyMatrix3(nm).normalize();
        this.n.push(v.x, v.y, v.z);
      }
    }
    this.c.push(...o.c);
    this.u.push(...o.u);
    if (o.s || this.s) {
      if (!this.s) this.s = Array.from({ length: base * 4 }, (_, k) => (k % 4 === 0 ? 1 : 0));
      if (o.s) this.s.push(...o.s);
      else for (let k = 0; k < o.p.length / 3; k++) this.s.push(1, 0, 0, 0);
    }
    for (const k of o.i) this.i.push(k + base);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.s) g.setAttribute('aSplat', new THREE.Float32BufferAttribute(this.s, 4));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
  get tris() {
    return this.i.length / 3;
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _t = new THREE.Vector3();
const _n = new THREE.Vector3();
const _bn = new THREE.Vector3();

/**
 * Tapered tube along points (Vector3[]), radii per point. Parallel-transport frames, so it never
 * twists. opts: { sides, light (number or fn(t)), blend (number or fn(t, side)), cap: true closes the end,
 * flare: fn(t) extra radius, ringLight: fn(i, j) per-vertex tone shift }
 */
export function tube(geo, pts, radii, opts = {}) {
  const sides = opts.sides ?? 6;
  const n = pts.length;
  if (n < 2) return;
  const lightF = typeof opts.light === 'function' ? opts.light : () => opts.light ?? 0;
  const blendF = typeof opts.blend === 'function' ? opts.blend : () => opts.blend ?? 0;
  // length along
  const sAt = [0];
  for (let i = 1; i < n; i++) sAt.push(sAt[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = sAt[n - 1] || 1;
  // initial frame
  _t.subVectors(pts[1], pts[0]).normalize();
  const ref = Math.abs(_t.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const nrm = new THREE.Vector3().crossVectors(_t, ref).normalize();
  const bin = new THREE.Vector3().crossVectors(_t, nrm).normalize();
  const prevT = _t.clone();
  const rings = [];
  const twist = opts.twist ?? 0;
  for (let i = 0; i < n; i++) {
    // tangent at i
    if (i === 0) _t.subVectors(pts[1], pts[0]);
    else if (i === n - 1) _t.subVectors(pts[n - 1], pts[n - 2]);
    else _t.subVectors(pts[i + 1], pts[i - 1]);
    _t.normalize();
    if (i > 0) {
      // rotate the frame from prevT to _t
      const axis = _a.crossVectors(prevT, _t);
      const sl = axis.length();
      if (sl > 1e-6) {
        axis.multiplyScalar(1 / sl);
        const ang = Math.acos(THREE.MathUtils.clamp(prevT.dot(_t), -1, 1));
        nrm.applyAxisAngle(axis, ang);
        bin.applyAxisAngle(axis, ang);
      }
    }
    prevT.copy(_t);
    const tt = sAt[i] / total;
    const ring = [];
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2 + twist * i;
      _n.copy(nrm).multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
      const r = radii[i] * (opts.rough ? 1 + (vnoise(j * 1.7 + i * 0.37, sAt[i] * 3.1, 9) - 0.5) * opts.rough : 1);
      const lx = lightF(tt, j, i) + (opts.ringLight ? opts.ringLight(i, j) : 0);
      ring.push(geo.v(pts[i].x + _n.x * r, pts[i].y + _n.y * r, pts[i].z + _n.z * r, _n.x, _n.y, _n.z, lx, blendF(tt, j, i), j / sides, sAt[i]));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = rings[i][j], b = rings[i][(j + 1) % sides], c = rings[i + 1][(j + 1) % sides], d = rings[i + 1][j];
      geo.quad(a, b, c, d);
    }
  }
  if (opts.cap !== false) {
    // close the far end with a little cone tip (reads as a rounded end)
    const e = pts[n - 1];
    _t.subVectors(pts[n - 1], pts[n - 2]).normalize();
    const tip = geo.v(e.x + _t.x * radii[n - 1] * 0.6, e.y + _t.y * radii[n - 1] * 0.6, e.z + _t.z * radii[n - 1] * 0.6, _t.x, _t.y, _t.z, lightF(1, 0, n - 1), blendF(1, 0, n - 1));
    const last = rings[n - 1];
    for (let j = 0; j < sides; j++) geo.tri(last[j], last[(j + 1) % sides], tip);
  }
}

/** Smooth path through control points (Catmull-Rom), k points per span. */
export function smoothPath(ctrl, k = 3) {
  if (ctrl.length < 3) return ctrl.map((p) => p.clone());
  const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  const n = (ctrl.length - 1) * k;
  const out = [];
  for (let i = 0; i <= n; i++) out.push(c.getPoint(i / n));
  return out;
}

// unit icosphere template (detail 1) for leaf clusters and lumps
const ICO = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  // merge duplicate vertices
  const verts = [];
  const map = new Map();
  const idx = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let k = map.get(key);
    if (k === undefined) {
      k = verts.length;
      map.set(key, k);
      const l = Math.hypot(x, y, z);
      verts.push([x / l, y / l, z / l]);
    }
    idx.push(k);
  }
  return { verts, idx };
})();
const ICO0 = (() => {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const pos = g.attributes.position;
  const verts = [];
  const map = new Map();
  const idx = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let k = map.get(key);
    if (k === undefined) {
      k = verts.length;
      map.set(key, k);
      const l = Math.hypot(x, y, z);
      verts.push([x / l, y / l, z / l]);
    }
    idx.push(k);
  }
  return { verts, idx };
})();

/**
 * A leaf cluster: a lumpy ellipsoid ball at c with radius r, flattened along `axis` by `squash`.
 * Normals = mix(own ball normal, canopyN(p)) by k (0 = own, 1 = canopy), so the canopy reads as
 * one lit mass. light/blend go to the vertex colour (tone shift / ramp2).
 */
export function cluster(geo, c, r, { axis = null, squash = 0.75, lump = 0.16, seed = 0, canopyN = null, k = 0.5, light = 0, blend = 0, lightFn = null, low = false } = {}) {
  const T = low ? ICO0 : ICO;
  const base = geo.count;
  const ax = axis ? axis.clone().normalize() : new THREE.Vector3(0, 1, 0);
  for (const [x, y, z] of T.verts) {
    _a.set(x, y, z);
    const nl = vnoise(x * 2.1 + seed * 7.3, z * 2.1 + y * 1.7 + seed, 5);
    const rr = r * (1 + (nl - 0.5) * 2 * lump);
    // squash along the axis
    const along = _a.dot(ax);
    _b.copy(_a).addScaledVector(ax, along * (squash - 1)).multiplyScalar(rr);
    const px = c.x + _b.x, py = c.y + _b.y, pz = c.z + _b.z;
    // own normal of the squashed ball
    _n.copy(_a).addScaledVector(ax, along * (1 / Math.max(squash, 0.05) - 1)).normalize();
    if (canopyN) {
      const cn = canopyN(px, py, pz, _bn);
      _n.multiplyScalar(1 - k).addScaledVector(cn, k).normalize();
    }
    const lx = light + (lightFn ? lightFn(px, py, pz, _a) : 0);
    geo.v(px, py, pz, _n.x, _n.y, _n.z, lx, blend);
  }
  for (let i = 0; i < T.idx.length; i += 3) geo.tri(base + T.idx[i], base + T.idx[i + 1], base + T.idx[i + 2]);
}

/** Even-ish directions on the unit sphere (Fibonacci), jittered. */
export function sphereDirs(n, rng, jitter = 0.35) {
  const out = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const rr = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * ga;
    const d = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr);
    d.x += rng.float(-1, 1) * jitter / Math.sqrt(n) * 3;
    d.y += rng.float(-1, 1) * jitter / Math.sqrt(n) * 3;
    d.z += rng.float(-1, 1) * jitter / Math.sqrt(n) * 3;
    out.push(d.normalize());
  }
  return out;
}

/** Lay a flat quad (petals, clover leaves) centred at c with half-axes u, v; faces the normal n. */
export function quadAt(geo, cx, cy, cz, ux, uy, uz, vx, vy, vz, nx, ny, nz, light = 0, blend = 0) {
  // make the winding agree with the normal so single-sided materials and the double-side flip work
  const cxn = uy * vz - uz * vy, cyn = uz * vx - ux * vz, czn = ux * vy - uy * vx;
  if (cxn * nx + cyn * ny + czn * nz < 0) {
    const tx = ux, ty = uy, tz = uz;
    ux = vx; uy = vy; uz = vz;
    vx = tx; vy = ty; vz = tz;
  }
  const a = geo.v(cx - ux - vx, cy - uy - vy, cz - uz - vz, nx, ny, nz, light, blend);
  const b = geo.v(cx + ux - vx, cy + uy - vy, cz + uz - vz, nx, ny, nz, light, blend);
  const c = geo.v(cx + ux + vx, cy + uy + vy, cz + uz + vz, nx, ny, nz, light, blend);
  const d = geo.v(cx - ux + vx, cy - uy + vy, cz - uz + vz, nx, ny, nz, light, blend);
  geo.quad(a, b, c, d);
}

/**
 * Crown height (round F): writes each vertex's height within the whole crown (-1 at its lowest leaf, 1 at its top)
 * into the colour attribute's free third channel as 0.55 + 0.45 h, so the leaf-cell shading can sit the crown's lower
 * part in its own shade as one mass (material.js leafCells reads it from vVar.z; 0 there means no crown height).
 */
export function crownHeights(geo) {
  const P = geo.p, C = geo.c;
  let y0 = Infinity, y1 = -Infinity;
  for (let k = 1; k < P.length; k += 3) {
    if (P[k] < y0) y0 = P[k];
    if (P[k] > y1) y1 = P[k];
  }
  const span = Math.max(1e-3, y1 - y0);
  for (let k = 1; k < P.length; k += 3) C[k + 1] = 0.55 + 0.45 * (((P[k] - y0) / span) * 2 - 1);
  return geo;
}

/** A tiny octahedron (flower heads, berries, apples): 8 tris (4 with top: the upper half only). */
export function gem(geo, x, y, z, r, ry = r, light = 0, blend = 0, top = false) {
  const b = geo.count;
  const s = 0.57735;
  geo.v(x, y + ry, z, 0, 1, 0, light + 0.05, blend);
  geo.v(x + r, y, z, s * 1.4, s * 0.4, 0, light, blend);
  geo.v(x, y, z + r, 0, s * 0.4, s * 1.4, light, blend);
  geo.v(x - r, y, z, -s * 1.4, s * 0.4, 0, light, blend);
  geo.v(x, y, z - r, 0, s * 0.4, -s * 1.4, light, blend);
  // top: only the upper pyramid (4 tris), for a gem that sits on another one and never shows its underside
  if (!top) geo.v(x, y - ry, z, 0, -1, 0, light - 0.08, blend);
  for (let i = 0; i < 4; i++) {
    const a = b + 1 + i, c = b + 1 + ((i + 1) % 4);
    geo.tri(b, c, a);
    if (!top) geo.tri(b + 5, a, c);
  }
}

/**
 * A grass blade: a narrow strip with a pointed tip, leaning by `lean` towards angle ang. Its width
 * runs along the x or z axis (whichever is more across the lean). Seen from any of the four camera
 * angles an axis-aligned strip shows 0.71 of its width, so w = 0.08 m draws as an unbroken 1-px
 * stroke at the close zoom. Instance these with rotations in 90 degree steps only.
 * Normal up, so it is lit like the ground (darker via the ramp).
 */
export function blade(geo, x, z, h, w, lean, ang, light = 0, blend = 0, y = 0) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const alongX = Math.abs(ca) < Math.abs(sa);
  const px = alongX ? w * 0.5 : 0, pz = alongX ? 0 : w * 0.5;
  const hm = h * 0.78;
  const mx = x + ca * lean * 0.6, mz = z + sa * lean * 0.6;
  const tx = x + ca * lean, tz = z + sa * lean;
  const a = geo.v(x - px, y, z - pz, 0, 1, 0, light, blend);
  const b = geo.v(x + px, y, z + pz, 0, 1, 0, light, blend);
  const c = geo.v(mx + px * 0.9, y + hm, mz + pz * 0.9, 0, 1, 0, light + 0.03, blend);
  const d = geo.v(mx - px * 0.9, y + hm, mz - pz * 0.9, 0, 1, 0, light + 0.03, blend);
  const t = geo.v(tx, y + h, tz, 0, 1, 0, light + 0.05, blend);
  geo.quad(a, b, c, d);
  geo.tri(d, c, t);
}

/**
 * A lawn stroke (round E): the same strip as blade() but straight and tapering to a narrow top in two triangles
 * instead of three, for the many short dark strokes of the lawn tufts (3-6 px at ppu 12, where the bend and the
 * pointed tip of a blade don't show). top = the top's width as a share of w. Same axis rules as blade(): instance
 * in 90 degree steps.
 */
export function stroke(geo, x, z, h, w, lean, ang, light = 0, blend = 0, y = 0, top = 0.4) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const alongX = Math.abs(ca) < Math.abs(sa);
  const px = alongX ? w * 0.5 : 0, pz = alongX ? 0 : w * 0.5;
  const tx = x + ca * lean, tz = z + sa * lean;
  const a = geo.v(x - px, y, z - pz, 0, 1, 0, light, blend);
  const b = geo.v(x + px, y, z + pz, 0, 1, 0, light, blend);
  const c = geo.v(tx + px * top, y + h, tz + pz * top, 0, 1, 0, light + 0.05, blend);
  const d = geo.v(tx - px * top, y + h, tz - pz * top, 0, 1, 0, light + 0.05, blend);
  geo.quad(a, b, c, d);
}
