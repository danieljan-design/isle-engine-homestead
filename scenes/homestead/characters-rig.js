import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYER_SHADOW } from '../../engine/core.js';

// Character rigs for the homestead (farmer, cat).
//
// Parts are modelled in the bind pose (character space: feet at y = 0, facing +z, left hand = +x)
// and tied to bones. Every frame the bones are posed and the vertices are skinned on the CPU into
// one mesh per material, so a whole character costs a handful of draw calls and parts can bend
// smoothly (two-bone weights) without any custom shader. The meshes use the shared Isle material,
// so characters get the same ramps, dither, light, shadows and outlines as the rest of the world.

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _k = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** Pose buffer: 9 numbers per bone (rx ry rz, tx ty tz, sx-1 sy-1 sz-1); poses add up. */
export class Pose {
  constructor(n) {
    this.n = n;
    this.a = new Float32Array(n * 9);
  }
  clear() {
    this.a.fill(0);
    return this;
  }
  r(b, x, y, z, w = 1) {
    const o = b * 9;
    this.a[o] += x * w;
    this.a[o + 1] += y * w;
    this.a[o + 2] += z * w;
    return this;
  }
  t(b, x, y, z, w = 1) {
    const o = b * 9 + 3;
    this.a[o] += x * w;
    this.a[o + 1] += y * w;
    this.a[o + 2] += z * w;
    return this;
  }
  s(b, x, y, z, w = 1) {
    const o = b * 9 + 6;
    this.a[o] += (x - 1) * w;
    this.a[o + 1] += (y - 1) * w;
    this.a[o + 2] += (z - 1) * w;
    return this;
  }
  /** this += other * w */
  add(other, w = 1) {
    const a = this.a, b = other.a;
    for (let i = 0; i < a.length; i++) a[i] += b[i] * w;
    return this;
  }
  copy(other) {
    this.a.set(other.a);
    return this;
  }
  /** this = this + (other - this) * k */
  lerp(other, k) {
    const a = this.a, b = other.a;
    for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * k;
    return this;
  }
}

export class SkinRig {
  constructor(name) {
    this.name = name;
    this.bones = [];
    this.index = {};
    this.parts = [];
    this.tagIds = { always: 0 };
    this.tagVis = new Uint8Array(32).fill(1);
    this.group = new THREE.Group();
    this.group.name = name;
    this.meshes = [];
    this.K = null;
    this.visible = true;
  }

  /**
   * bone(name, parentName | null, x, y, z, order): joint position in the bind pose (character space).
   * order is the Euler order of its rotation ('YXZ' default: yaw outermost; 'XYZ' puts the pitch
   * outermost, handy when a child must undo its parent's pitch and then turn about the vertical).
   */
  bone(name, parent, x, y, z, order = 'YXZ') {
    const p = parent == null ? -1 : this.index[parent];
    if (parent != null && p === undefined) throw new Error(`${this.name}: unknown parent bone ${parent}`);
    const pb = p >= 0 ? this.bones[p] : null;
    const b = {
      name,
      parent: p,
      bx: x, by: y, bz: z,
      lx: x - (pb ? pb.bx : 0), ly: y - (pb ? pb.by : 0), lz: z - (pb ? pb.bz : 0),
      order,
      m: new THREE.Matrix4(),
    };
    this.index[name] = this.bones.length;
    this.bones.push(b);
    return this.bones.length - 1;
  }

  tag(name) {
    if (!(name in this.tagIds)) this.tagIds[name] = Object.keys(this.tagIds).length;
    return this.tagIds[name];
  }
  show(name, on) {
    const id = this.tagIds[name];
    if (id) this.tagVis[id] = on ? 1 : 0;
  }
  shown(name) {
    const id = this.tagIds[name];
    return id ? !!this.tagVis[id] : true;
  }

  /**
   * add(geometry, material, bone, { tag, light, blend, bone2, weight })
   * light / blend: number or fn(x, y, z, nx, ny, nz) (per-vertex tone shift and ramp2 blend).
   * bone2 + weight(x, y, z) -> weight of `bone` (the rest goes to bone2) for smooth bends.
   */
  add(geom, material, bone, opts = {}) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    if (!g.attributes.normal) g.computeVertexNormals();
    const bi = typeof bone === 'string' ? this.index[bone] : bone;
    if (bi === undefined) throw new Error(`${this.name}: unknown bone ${bone}`);
    const b2 = opts.bone2 === undefined ? -1 : typeof opts.bone2 === 'string' ? this.index[opts.bone2] : opts.bone2;
    this.parts.push({ g, material, bone: bi, bone2: b2, weight: opts.weight, light: opts.light ?? 0, blend: opts.blend ?? 0, tagId: opts.tag ? this.tag(opts.tag) : 0 });
    return this;
  }

  /** merge the parts into one dynamic mesh per material */
  build({ center = [0, 0.8, 0], radius = 1.6, castShadow = true } = {}) {
    const byMat = new Map();
    for (const p of this.parts) {
      if (!byMat.has(p.material)) byMat.set(p.material, []);
      byMat.get(p.material).push(p);
    }
    for (const [mat, list] of byMat) {
      let n = 0;
      for (const p of list) n += p.g.attributes.position.count;
      const bindP = new Float32Array(n * 3);
      const bindN = new Float32Array(n * 3);
      const ba = new Uint8Array(n);
      const bb = new Uint8Array(n);
      const w = new Float32Array(n);
      const tg = new Uint8Array(n);
      const col = new Float32Array(n * 3);
      let o = 0;
      for (const p of list) {
        const pa = p.g.attributes.position;
        const na = p.g.attributes.normal;
        for (let i = 0; i < pa.count; i++, o++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);
          bindP[o * 3] = x; bindP[o * 3 + 1] = y; bindP[o * 3 + 2] = z;
          bindN[o * 3] = nx; bindN[o * 3 + 1] = ny; bindN[o * 3 + 2] = nz;
          ba[o] = p.bone;
          if (p.bone2 >= 0 && p.weight) {
            w[o] = Math.min(1, Math.max(0, p.weight(x, y, z)));
            bb[o] = p.bone2;
          } else {
            w[o] = 1;
            bb[o] = p.bone;
          }
          tg[o] = p.tagId;
          const L = typeof p.light === 'function' ? p.light(x, y, z, nx, ny, nz) : p.light;
          const B = typeof p.blend === 'function' ? p.blend(x, y, z, nx, ny, nz) : p.blend;
          col[o * 3] = 0.5 + L;
          col[o * 3 + 1] = B;
        }
      }
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(bindP.slice(), 3).setUsage(THREE.DynamicDrawUsage);
      const nrm = new THREE.BufferAttribute(bindN.slice(), 3).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', pos);
      geo.setAttribute('normal', nrm);
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      if (mat.vertexColors) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), radius);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `${this.name}:${mat.userData.isle?.ramp || 'mat'}`;
      if (castShadow) mesh.layers.enable(LAYER_SHADOW);
      this.group.add(mesh);
      this.meshes.push({ mesh, pos, nrm, bindP, bindN, ba, bb, w, tg, n });
    }
    this.K = new Float32Array(this.bones.length * 16);
    return this.group;
  }

  /** pose the bones from a Pose and skin every mesh */
  apply(pose) {
    const P = pose.a;
    const K = this.K;
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i];
      const o = i * 9;
      _e.set(P[o], P[o + 1], P[o + 2], b.order);
      _q.setFromEuler(_e);
      _v.set(b.lx + P[o + 3], b.ly + P[o + 4], b.lz + P[o + 5]);
      _s.set(1 + P[o + 6], 1 + P[o + 7], 1 + P[o + 8]);
      b.m.compose(_v, _q, _s);
      if (b.parent >= 0) b.m.premultiply(this.bones[b.parent].m);
      _m.makeTranslation(-b.bx, -b.by, -b.bz);
      _k.multiplyMatrices(b.m, _m);
      K.set(_k.elements, i * 16);
    }
    for (const s of this.meshes) this._skin(s);
  }

  _skin(s) {
    const K = this.K, P = s.pos.array, N = s.nrm.array, BP = s.bindP, BN = s.bindN;
    const ba = s.ba, bb = s.bb, W = s.w, tg = s.tg, vis = this.tagVis;
    for (let v = 0, i = 0; v < s.n; v++, i += 3) {
      const a = ba[v] * 16;
      if (!vis[tg[v]]) {
        // hidden parts collapse to their bone (degenerate triangles draw nothing)
        P[i] = K[a + 12]; P[i + 1] = K[a + 13]; P[i + 2] = K[a + 14];
        N[i] = 0; N[i + 1] = 1; N[i + 2] = 0;
        continue;
      }
      const x = BP[i], y = BP[i + 1], z = BP[i + 2];
      const nx = BN[i], ny = BN[i + 1], nz = BN[i + 2];
      let px = K[a] * x + K[a + 4] * y + K[a + 8] * z + K[a + 12];
      let py = K[a + 1] * x + K[a + 5] * y + K[a + 9] * z + K[a + 13];
      let pz = K[a + 2] * x + K[a + 6] * y + K[a + 10] * z + K[a + 14];
      let qx = K[a] * nx + K[a + 4] * ny + K[a + 8] * nz;
      let qy = K[a + 1] * nx + K[a + 5] * ny + K[a + 9] * nz;
      let qz = K[a + 2] * nx + K[a + 6] * ny + K[a + 10] * nz;
      const w = W[v];
      if (w < 0.999) {
        const b = bb[v] * 16;
        const u = 1 - w;
        px = px * w + (K[b] * x + K[b + 4] * y + K[b + 8] * z + K[b + 12]) * u;
        py = py * w + (K[b + 1] * x + K[b + 5] * y + K[b + 9] * z + K[b + 13]) * u;
        pz = pz * w + (K[b + 2] * x + K[b + 6] * y + K[b + 10] * z + K[b + 14]) * u;
        qx = qx * w + (K[b] * nx + K[b + 4] * ny + K[b + 8] * nz) * u;
        qy = qy * w + (K[b + 1] * nx + K[b + 5] * ny + K[b + 9] * nz) * u;
        qz = qz * w + (K[b + 2] * nx + K[b + 6] * ny + K[b + 10] * nz) * u;
      }
      const l = 1 / (Math.sqrt(qx * qx + qy * qy + qz * qz) || 1);
      P[i] = px; P[i + 1] = py; P[i + 2] = pz;
      N[i] = qx * l; N[i + 1] = qy * l; N[i + 2] = qz * l;
    }
    s.pos.needsUpdate = true;
    s.nrm.needsUpdate = true;
  }

  /** character-space point (bind pose, on bone b) after posing -> out (character space) */
  pointOn(b, x, y, z, out) {
    const K = this.K, a = b * 16;
    return out.set(
      K[a] * x + K[a + 4] * y + K[a + 8] * z + K[a + 12],
      K[a + 1] * x + K[a + 5] * y + K[a + 9] * z + K[a + 13],
      K[a + 2] * x + K[a + 6] * y + K[a + 10] * z + K[a + 14],
    );
  }
}

// ---- pixel snapping --------------------------------------------------------------------------

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();

/**
 * Snap a world position to the art-pixel grid of the camera, so a character rasterises the same
 * way while it walks (no crawling pixels on its body). Same maths as CameraRig.apply.
 */
export function snapToPixels(rig, p, out) {
  const a = (rig.azimuth * Math.PI) / 180;
  const e = (rig.elevation * Math.PI) / 180;
  _fwd.set(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
  _right.crossVectors(_fwd, UP).normalize();
  _up.crossVectors(_right, _fwd).normalize();
  const texel = 1 / rig.ppu;
  const tx = p.dot(_right) / texel;
  const ty = p.dot(_up) / texel;
  return out
    .copy(p)
    .addScaledVector(_right, (Math.round(tx) - tx) * texel)
    .addScaledVector(_up, (Math.round(ty) - ty) * texel);
}

// ---- modelling helpers (bind space) ----------------------------------------------------------

const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

/** ellipsoid with radii (rx, ry, rz) at (x, y, z); axis 'z' puts the poles on z (rings across a body) */
export function ellipsoid(rx, ry, rz, x, y, z, ws = 10, hs = 8, axis = 'y') {
  const g = new THREE.SphereGeometry(1, ws, hs);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

/** capsule from a to b ([x, y, z]) with radius r */
export function capsule(a, b, r, rs = 7, cs = 2) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = Math.max(1e-4, A.distanceTo(B));
  const g = new THREE.CapsuleGeometry(r, len, cs, rs);
  _dir.subVectors(B, A).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, _dir));
  _mid.addVectors(A, B).multiplyScalar(0.5);
  g.translate(_mid.x, _mid.y, _mid.z);
  return g;
}

/** cylinder from a (radius ra) to b (radius rb) */
export function cylinder(a, b, ra, rb, seg = 8, open = false) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = Math.max(1e-4, A.distanceTo(B));
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1, open);
  _dir.subVectors(B, A).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, _dir));
  _mid.addVectors(A, B).multiplyScalar(0.5);
  g.translate(_mid.x, _mid.y, _mid.z);
  return g;
}

/** box of size (w, h, d) centred at (x, y, z), rotated (rx, ry, rz) */
export function cube(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
  g.translate(x, y, z);
  return g;
}

/** tube through points ([x, y, z], ...) with radius r(t) */
export function tubeThrough(points, r, seg = 6, steps = 0) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const n = steps || Math.max(4, points.length * 4);
  const g = new THREE.TubeGeometry(curve, n, 1, seg, false);
  const p = g.attributes.position;
  const c = new THREE.Vector3();
  const per = seg + 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    curve.getPointAt(t, c);
    const k = typeof r === 'function' ? r(t) : r;
    for (let j = 0; j < per; j++) {
      const idx = i * per + j;
      p.setXYZ(idx, c.x + (p.getX(idx) - c.x) * k, c.y + (p.getY(idx) - c.y) * k, c.z + (p.getZ(idx) - c.z) * k);
    }
  }
  g.computeVertexNormals();
  // round end caps so the tube is closed
  const parts = [g.toNonIndexed()];
  for (const t of [0, 1]) {
    curve.getPointAt(t, c);
    const k = typeof r === 'function' ? r(t) : r;
    parts.push(new THREE.SphereGeometry(k, seg, 4).translate(c.x, c.y, c.z).toNonIndexed());
  }
  return mergeGeometries(parts, false);
}

/** squash the bottom of a geometry flat at y = floor */
export function flatBottom(g, floor) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < floor) p.setY(i, floor);
  g.computeVertexNormals();
  return g;
}

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const sstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
