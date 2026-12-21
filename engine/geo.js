import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYER_SHADOW } from './core.js';
import { vnoise } from './noise.js';

// Geometry helpers for procedural modelling. Units are metres. Y is up.
// Typical use:
//   const b = new Builder();
//   b.add(box(2, 1, 1), M.wood, at(0, 0.5, 0));
//   b.add(gable(3, 2, 1.2, 0.3), M.roof, at(0, 1, 0));
//   scene.add(b.build({ name: 'shed' }));

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();

/** Matrix from position, rotation (radians, Y first) and scale. */
export function at(x = 0, y = 0, z = 0, ry = 0, s = 1, rx = 0, rz = 0) {
  tmpE.set(rx, ry, rz, 'YXZ');
  tmpQ.setFromEuler(tmpE);
  if (typeof s === 'number') tmpS.set(s, s, s);
  else tmpS.set(s[0], s[1], s[2]);
  return new THREE.Matrix4().compose(tmpP.set(x, y, z), tmpQ, tmpS);
}

/** Non-indexed copy with flat normals (crisp facets). */
export function flat(g) {
  const n = g.index ? g.toNonIndexed() : g.clone();
  n.computeVertexNormals();
  return n;
}

/** Make every geometry in a merge have the same attributes (position, normal, uv[, color]). */
function normalize(g, withColor) {
  let n = g.index ? g.toNonIndexed() : g;
  if (!n.attributes.normal) n.computeVertexNormals();
  const count = n.attributes.position.count;
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k);
  if (withColor && !n.attributes.color) {
    const c = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c[i * 3] = 0.5;
    n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  }
  if (!withColor && n.attributes.color) n.deleteAttribute('color');
  return n;
}

export function merge(geoms, withColor = false) {
  const list = geoms.filter(Boolean).map((g) => normalize(g, withColor));
  return list.length ? mergeGeometries(list, false) : new THREE.BufferGeometry();
}

/**
 * Per-vertex variation for materials made with makeVaryingMaterial:
 * light = tone shift (-0.5..0.5, 0 none), blend = 0..1 towards the material's ramp2.
 */
export function vary(g, light = 0, blend = 0) {
  const n = g.index ? g.toNonIndexed() : g;
  const count = n.attributes.position.count;
  const c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    c[i * 3] = 0.5 + light;
    c[i * 3 + 1] = blend;
  }
  n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return n;
}

// ---- primitives (all sit on y = 0 unless noted) -----------------------------------------------

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
export const boxC = (w, h, d) => new THREE.BoxGeometry(w, h, d); // centred
export const cyl = (rt, rb, h, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg, 1).translate(0, h / 2, 0);
export const cone = (r, h, seg = 8) => new THREE.ConeGeometry(r, h, seg, 1).translate(0, h / 2, 0);
export const ball = (r, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);

/** Gable roof: width along x, depth along z, ridge height h above y = 0, eave overhang o. */
export function gable(w, d, h, o = 0.2) {
  const W = w / 2 + o;
  const D = d / 2 + o;
  const t = 0.12; // thickness
  const v = [
    // left slope (top)
    [-W, 0, -D], [0, h, -D], [0, h, D], [-W, 0, D],
    // right slope (top)
    [0, h, -D], [W, 0, -D], [W, 0, D], [0, h, D],
  ];
  const g = new THREE.BufferGeometry();
  const pos = [];
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad(v[3], v[2], v[1], v[0]);
  quad(v[7], v[6], v[5], v[4]);
  // undersides (slightly lower) so the roof has thickness from below
  const dn = (p) => [p[0], p[1] - t, p[2]];
  quad(dn(v[0]), dn(v[1]), dn(v[2]), dn(v[3]));
  quad(dn(v[4]), dn(v[5]), dn(v[6]), dn(v[7]));
  // eave edges
  quad(v[0], v[3], dn(v[3]), dn(v[0]));
  quad(v[6], v[5], dn(v[5]), dn(v[6]));
  // gable ends of the slab
  quad(v[0], dn(v[0]), dn(v[1]), v[1]);
  quad(v[1], dn(v[1]), dn(v[4]), v[4]);
  quad(v[4], dn(v[4]), dn(v[5]), v[5]);
  quad(v[3], v[2], dn(v[2]), dn(v[3]));
  quad(v[2], v[7], dn(v[7]), dn(v[2]));
  quad(v[7], v[6], dn(v[6]), dn(v[7]));
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Triangular wall that fills a gable end: width w at the base, peak h, at z = 0, facing +z. */
export function gableEnd(w, h, depth = 0.1) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Lumpy blob for leaf clusters, bushes, rocks, clouds. */
export function blob(r, { detail = 1, lump = 0.18, seed = 0, squash = 1, flatBottom = 0 } = {}) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    const k = 1 + (vnoise(n.x * 2.3 + seed, n.z * 2.3 + n.y * 1.7, 7) - 0.5) * 2 * lump;
    v.copy(n).multiplyScalar(r * k);
    v.y *= squash;
    if (flatBottom > 0 && v.y < -r * flatBottom) v.y = -r * flatBottom;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const m = mergeVertices(g);
  m.computeVertexNormals();
  return m;
}

/** A rock: blob with flat facets and a flattened base. */
export function rock(r, seed = 0, squash = 0.7) {
  return flat(blob(r, { detail: 1, lump: 0.28, seed, squash, flatBottom: 0.3 }));
}

/** Tube along points (array of Vector3), radius r (number or fn(t)). */
export function tube(points, r = 0.05, seg = 6) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, Math.max(2, points.length * 4), typeof r === 'number' ? r : 0.05, seg, false);
  if (typeof r === 'function') {
    // taper: scale rings around the curve
    const p = g.attributes.position;
    const rings = g.parameters.tubularSegments + 1;
    const per = seg + 1;
    const c = new THREE.Vector3();
    for (let i = 0; i < rings; i++) {
      const t = i / (rings - 1);
      curve.getPointAt(t, c);
      const k = r(t) / 0.05;
      for (let j = 0; j < per; j++) {
        const idx = i * per + j;
        p.setXYZ(idx, c.x + (p.getX(idx) - c.x) * k, c.y + (p.getY(idx) - c.y) * k, c.z + (p.getZ(idx) - c.z) * k);
      }
    }
    g.computeVertexNormals();
  }
  return g;
}

// ---- building meshes ----------------------------------------------------------------------------

/**
 * Collects geometry per material and merges it into one mesh per material.
 * build() returns a Group; shadows are on unless castShadow is false.
 */
export class Builder {
  constructor() {
    this.parts = new Map();
  }
  add(geom, material, matrix = null) {
    const g = geom.index ? geom.toNonIndexed() : geom.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(g);
    return this;
  }
  build({ name = 'part', castShadow = true } = {}) {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(merge(list, mat.vertexColors), mat);
      mesh.name = `${name}:${mat.userData.isle?.ramp || 'mat'}`;
      if (castShadow) mesh.layers.enable(LAYER_SHADOW);
      group.add(mesh);
    }
    return group;
  }
}

/**
 * Instanced copies of one geometry. items: [{ x, y, z, ry, s, light, blend }]
 * light/blend go to instanceColor (x = tone shift + 0.5, y = ramp2 blend).
 */
export function instances(geom, material, items, { castShadow = true, name = 'inst' } = {}) {
  const mesh = new THREE.InstancedMesh(geom, material, Math.max(1, items.length));
  mesh.name = name;
  const useColor = items.some((it) => it.light !== undefined || it.blend !== undefined);
  items.forEach((it, i) => {
    mesh.setMatrixAt(i, at(it.x, it.y ?? 0, it.z, it.ry ?? 0, it.s ?? 1, it.rx ?? 0, it.rz ?? 0));
    if (useColor) mesh.setColorAt(i, new THREE.Color(0.5 + (it.light ?? 0), it.blend ?? 0, 0));
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  if (castShadow) mesh.layers.enable(LAYER_SHADOW);
  return mesh;
}
