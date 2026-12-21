import * as THREE from 'three';
import { vary, cyl, cone } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import { Part, DEG, boards, windowUnit } from './buildings-kit.js';

// The windmill: an octagonal smock mill. A stone base, a tapering weatherboarded tower with dark corner
// posts, a shingled ogee cap with a finial, and four lattice sails on a tilted windshaft (their own
// pivot, so they can turn). Local frame: origin on the knoll, +z = the side the sails face.

const OCT = 8;
const A0 = 0; // vertex angles k * 45 deg (faces centred on 22.5 + k * 45, so no face sits on a diagonal)
const ang = (k) => A0 + (k * Math.PI * 2) / OCT;
const vtx = (k, r, y) => [Math.sin(ang(k)) * r, y, Math.cos(ang(k)) * r];

/** octagonal frustum band between rings [[y, r], ...], flat faces, optional per-face light */
function octBands(rings, light = () => 0) {
  const pos = [];
  const col = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const [y0, r0] = rings[i];
    const [y1, r1] = rings[i + 1];
    for (let k = 0; k < OCT; k++) {
      const a = vtx(k, r0, y0), b = vtx(k + 1, r0, y0), c = vtx(k + 1, r1, y1), d = vtx(k, r1, y1);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      const l = light(k, i);
      for (let n = 0; n < 6; n++) col.push(0.5 + l, 0, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // winding: make the faces point outwards
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), az = p.getZ(i), bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1), cx = p.getX(i + 2), cy = p.getY(i + 2), cz = p.getZ(i + 2);
    const ay = p.getY(i);
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
    const mx = (ax + bx + cx) / 3, mz = (az + bz + cz) / 3;
    if (nx * mx + nz * mz < 0) {
      p.setXYZ(i + 1, cx, cy, cz);
      p.setXYZ(i + 2, bx, by, bz);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** a flat octagon (cap of a band) at height y */
function octDisc(r, y, up = true) {
  const pos = [];
  for (let k = 0; k < OCT; k++) {
    const a = vtx(k, r, y), b = vtx(k + 1, r, y);
    if (up) pos.push(0, y, 0, ...a, ...b);
    else pos.push(0, y, 0, ...b, ...a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // the fan winds clockwise seen from above with sin/cos angles; flip if the normal points the wrong way
  if ((g.attributes.normal.getY(0) > 0) !== up) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      const bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1);
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, bx, by, bz);
    }
    g.computeVertexNormals();
  }
  return g;
}

export const MILL = {
  FOOT: 0.6, // top of the stone footing
  BASE: 0.6, // (kept for callers: the plaster body starts here)
  R_BASE: 1.8,
  R_BODY0: 1.6,
  BODY_TOP: 5.7,
  R_BODY1: 1.05,
  HUB_Y: 6.38,
  HUB_Z: 1.62,
  TILT: 8 * DEG,
  SAIL: 4.3,
  DOOR_FACE: -1, // face index (centred between vertex k and k+1): -1 => centred on -22.5 deg
};

// Round B (Nov 6): one dominant body (cream plaster, shaded face by face) on a 0.6 m olive stone footing, eight
// corner posts and two timber bands, a cap in the cabin's terracotta tiles, and four sails of light slats about
// every 3 px in a dark frame. Sized to the compact cabin (about 0.44 of its width).
export function buildMill(M) {
  const rng = new Rng(907);
  const p = new Part('mill');
  const C = MILL;
  const out = { windows: [], lights: [] };
  const faceAngle = (f) => ang(f) + Math.PI / OCT; // centre of face f
  const apothem = (r) => r * Math.cos(Math.PI / OCT);
  const radiusAt = (y) => C.R_BODY0 + ((C.R_BODY1 - C.R_BODY0) * (y - C.FOOT)) / (C.BODY_TOP - C.FOOT);

  // ---- stone footing ----------------------------------------------------------------------------
  p.add(octBands([[-0.4, C.R_BASE + 0.04], [0.0, C.R_BASE + 0.04], [C.FOOT, C.R_BASE - 0.04]], (k) => (k % 2 ? -0.02 : 0.02)), M.stone);
  p.add(octDisc(C.R_BASE - 0.04, C.FOOT), M.stone);

  // ---- plaster body -----------------------------------------------------------------------------
  const rings = [];
  const N = 5;
  for (let i = 0; i <= N; i++) {
    const y = C.FOOT + ((C.BODY_TOP - C.FOOT) * i) / N;
    rings.push([y, radiusAt(y)]);
  }
  p.add(octBands(rings), M.plaster);
  // corner posts on every vertex
  for (let k = 0; k < OCT; k++) {
    const a = vtx(k, radiusAt(C.FOOT) + 0.035, C.FOOT);
    const b = vtx(k, C.R_BODY1 + 0.035, C.BODY_TOP);
    p.beam(M.timber, a, b, 0.17, 0.12, k % 2 ? -0.02 : 0.02);
  }
  // two timber bands: the sill on the footing and a mid rail; the curb under the cap is the third
  for (const [y, h] of [[C.FOOT, 0.2], [3.2, 0.17], [C.BODY_TOP - 0.06, 0.26]]) {
    const r = radiusAt(y) + 0.04;
    for (let k = 0; k < OCT; k++) {
      const a = vtx(k, r, y + h / 2), b = vtx(k + 1, r, y + h / 2);
      p.beam(M.timber, a, b, 0.08, h, 0.04);
    }
  }

  // ---- windows and the door --------------------------------------------------------------------
  // wall frame on face f, origin on the face at height yc, leaning with the taper, outward +z
  const leanBody = Math.atan(apothem(C.R_BODY0 - C.R_BODY1) / (C.BODY_TOP - C.FOOT));
  const onFace = (f, yc, fn, lean = true) => {
    const a = faceAngle(f);
    const r = apothem(yc < C.FOOT ? C.R_BASE : radiusAt(yc));
    p.push(Math.sin(a) * r, yc, Math.cos(a) * r, a, lean ? -leanBody : 0);
    fn();
    p.pop();
  };
  const addWin = (f, yc, w, h) => onFace(f, yc, () => {
    const r = windowUnit(p, M, { u: 0, y0: -h / 2, w, h, panes: [2, 2], shutters: false, box: false, curtains: true, rng, frame: 0.09 });
    out.windows.push({ pos: new THREE.Vector3(r.u, r.y, r.z + 0.03).applyMatrix4(p.m), normal: new THREE.Vector3(0, 0, 1).transformDirection(p.m), w, h });
  });
  addWin(0, 2.75, 0.6, 0.76);
  addWin(-1, 4.35, 0.5, 0.62);
  addWin(3, 3.6, 0.52, 0.66);

  // the door on face DOOR_FACE: through the footing into the body, a timber frame and a stone step
  const D = new Part('mill-door');
  onFace(C.DOOR_FACE, 0.95, () => {
    const w = 0.92, h = 1.8, y0 = 0.08 - 0.95;
    p.cube(M.interior, -w / 2, y0, -0.06, w / 2, y0 + h, 0.02);
    p.cube(M.timber, -w / 2 - 0.16, y0 + h, -0.05, w / 2 + 0.16, y0 + h + 0.2, 0.08, 0.04);
    p.cube(M.timber, -w / 2 - 0.15, y0 - 0.02, -0.05, -w / 2, y0 + h, 0.07, 0.0);
    p.cube(M.timber, w / 2, y0 - 0.02, -0.05, w / 2 + 0.15, y0 + h, 0.07, 0.0);
    p.cube(M.stone, -w / 2 - 0.22, y0 - 0.4, 0.0, w / 2 + 0.22, y0 - 0.0, 0.6);
    // leaf in pivot space (hinge on its left): three wide boards, two straps, a ring
    boards(D, M.wood, { u0: 0.0, u1: w - 0.02, y0: 0.0, y1: h - 0.02, z0: 0, z1: 0.06, n: 3, rng });
    for (const y of [0.32, h - 0.46]) D.cube(M.iron, -0.01, y, 0.05, (w - 0.02) * 0.6, y + 0.07, 0.08);
    D.cube(M.iron, w - 0.21, 0.85, 0.05, w - 0.13, 1.0, 0.1);
    out.door = { hinge: new THREE.Vector3(-w / 2 + 0.01, y0, 0.02).applyMatrix4(p.m), ry: faceAngle(C.DOOR_FACE), tilt: -leanBody };
    out.doorFront = new THREE.Vector3(0, -0.95, 0.95).applyMatrix4(p.m);
    // a lantern on a bracket to the right of the door (a bigger head, about 0.3 m)
    const ly = 1.6 - 0.95;
    p.cube(M.iron, w / 2 + 0.3, ly + 0.42, 0.0, w / 2 + 0.37, ly + 0.49, 0.34);
    p.cube(M.lamp, w / 2 + 0.22, ly, 0.18, w / 2 + 0.44, ly + 0.28, 0.4);
    p.cube(M.iron, w / 2 + 0.2, ly + 0.28, 0.16, w / 2 + 0.46, ly + 0.33, 0.42);
    p.cube(M.iron, w / 2 + 0.2, ly - 0.05, 0.16, w / 2 + 0.46, ly, 0.42);
    p.cube(M.iron, w / 2 + 0.31, ly + 0.33, 0.26, w / 2 + 0.36, ly + 0.42, 0.31);
    p.add(cone(0.17, 0.13, 4), M.iron, w / 2 + 0.33, ly + 0.33, 0.29, Math.PI / 4);
    out.lantern = new THREE.Vector3(w / 2 + 0.33, ly + 0.14, 0.5).applyMatrix4(p.m);
  });

  // two sacks and a crate by the door, an old millstone leaning on the footing
  onFace(C.DOOR_FACE, 0.0, () => {
    const sack = (x, z, s, ry, lean = 0) => {
      const g = new THREE.IcosahedronGeometry(0.3 * s, 1).scale(1, 1.3, 0.82);
      p.add(vary(g, rng.float(-0.06, 0.06)), M.sack, x, 0.33 * s, z, ry, lean);
      p.add(vary(new THREE.CylinderGeometry(0.06 * s, 0.12 * s, 0.17 * s, 6), 0.06), M.sack, x, 0.7 * s, z, ry, lean);
    };
    sack(1.05, 0.42, 1.0, 0.4);
    sack(1.42, 0.7, 0.9, 1.3);
    sack(-1.0, 0.5, 0.92, 0.9);
    p.cube(M.warm, 1.5, 0.0, 0.0, 2.05, 0.46, 0.46, 0.02);
    p.cube(M.warm, 1.48, 0.44, -0.02, 2.07, 0.5, 0.48, 0.12);
    p.add(vary(new THREE.CylinderGeometry(0.5, 0.5, 0.16, 12), 0.0), M.rock, -1.45, 0.48, 0.24, 0, Math.PI / 2 - 0.22);
    p.add(new THREE.CylinderGeometry(0.1, 0.1, 0.17, 6), M.dark, -1.45, 0.48, 0.24, 0, Math.PI / 2 - 0.22);
  }, false);

  // ---- cap: an ogee cap in the cabin's terracotta tiles, a curb rim and a finial ------------------
  const CY = C.BODY_TOP + 0.2;
  const capRings = [[CY, 1.44], [CY + 0.3, 1.36], [CY + 0.82, 1.02], [CY + 1.4, 0.5], [CY + 1.66, 0.14]];
  p.add(octBands(capRings, (k, i) => (k % 2 ? -0.02 : 0.02) - i * 0.01), M.roof);
  p.add(octDisc(1.44, CY, false), M.roof);
  for (let k = 0; k < OCT; k++) p.beam(M.timber, vtx(k, 1.47, CY + 0.07), vtx(k + 1, 1.47, CY + 0.07), 0.07, 0.17, 0.0);
  p.add(vary(cyl(0.06, 0.08, 0.3, 6), 0.05), M.iron, 0, CY + 1.64, 0);
  p.add(vary(new THREE.IcosahedronGeometry(0.14, 1), 0.1), M.iron, 0, CY + 1.98, 0);
  // the windshaft housing poking out of the cap front
  {
    const a = [0, C.HUB_Y - 0.05 - Math.sin(C.TILT) * 0.9, C.HUB_Z - 0.9];
    const b = [0, C.HUB_Y, C.HUB_Z - 0.12];
    p.beam(M.timber, a, b, 0.32, 0.32, 0.02);
  }
  out.hub = new THREE.Vector3(0, C.HUB_Y, C.HUB_Z);

  // tail pole: a long beam from the back of the cap down to a stake on the ground
  {
    const top = [0, CY + 0.12, -1.3];
    const foot = [0, 0.45, -3.7];
    p.beam(M.timber, top, foot, 0.2, 0.2, 0.02);
    for (const sx of [-1, 1]) p.beam(M.timber, [sx * 1.0, CY + 0.04, -0.9], [0, CY - 0.9, -2.1], 0.11, 0.11, -0.02);
    p.cube(M.timber, -0.08, -0.2, -3.9, 0.08, 0.62, -3.74, 0.0);
  }

  // ---- sails (their own pivot): a whip, a dark frame and light slats every 0.25 m ------------------
  const S = new Part('mill-sails');
  S.add(vary(new THREE.BoxGeometry(0.5, 0.5, 0.34), 0.0), M.timber, 0, 0, 0);
  S.add(vary(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 8).rotateX(Math.PI / 2), -0.1), M.timber, 0, 0, 0.22);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    S.push(0, 0, 0, 0, 0, a);
    S.cube(M.timber, -0.1, 0.2, -0.07, 0.1, C.SAIL, 0.08, 0.02);
    const y0 = 0.8, y1 = C.SAIL - 0.05;
    const W = 0.92;
    // the frame: two long rails and an end bar (dark)
    for (const x of [0.42, W]) S.cube(M.timber, x - 0.05, y0, 0.0, x + 0.05, y1, 0.06, x > 0.8 ? 0.04 : 0.0);
    S.cube(M.timber, 0.06, y1 - 0.08, 0.0, W + 0.05, y1, 0.06, 0.02);
    // slats: light boards about one and a half art pixels wide with a gap between
    const n = Math.round((y1 - 0.1 - y0) / 0.25);
    for (let j = 0; j < n; j++) {
      const y = y0 + 0.06 + j * 0.25;
      S.cube(M.cream, 0.1, y, 0.015, W - 0.02, y + 0.12, 0.05, j % 2 ? -0.02 : 0.02);
    }
    S.pop();
  }
  out.part = p;
  out.doorPart = D;
  out.sailPart = S;
  out.colliders = [{ x: 0, z: 0, r: C.R_BASE + 0.15 }, { x: 0, z: -3.82, r: 0.4 }];
  return out;
}
