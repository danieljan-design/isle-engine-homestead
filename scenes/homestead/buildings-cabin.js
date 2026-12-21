import * as THREE from 'three';
import { gableEnd, vary, cyl, cone } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import { Part, DEG, ridgeCap, windowUnit, boards, hollyhock, shrub, tiledSlope } from './buildings-kit.js';

// The cabin: a compact, tall timber-framed cottage with plaster panels on a low stone footing, a steep tiled gable
// roof (ridge east-west) that makes up most of its silhouette, a stone chimney, big openings (a wide front door,
// windows about a metre square) and a front porch with chunky posts and two rails. Round B (Nov 6) size family:
// about 6.0 x 4.6 m with a 48 degree roof, so it sits in one toy-like size class with the coop, hives and well.
// Local frame: origin at the cabin centre on the ground, +z = front (porch, door).

export const CABIN = {
  HW: 3.0,
  HD: 2.3,
  FOOT: 0.42, // floor / top of the stone footing (level with the porch deck)
  WALL: 3.45, // top of the wall plate
  PITCH: 48 * DEG,
  EAVE: 0.55,
  VERGE: 0.4,
  T: 0.18,
  DECK: 0.42, // porch floor
  PORCH: 1.6,
  DOOR_U: 0.75,
  DOOR_W: 1.15,
  DOOR_H: 1.9,
};

/** builds the cabin in its local frame; returns parts, the door pivot and anchor data (local space) */
export function buildCabin(M) {
  const C = CABIN;
  const rng = new Rng(311);
  const p = new Part('cabin');
  // kept for the module's API (parts whose courses must run along z); empty now that the lean-to is gone
  const pr = new Part('cabin-rot');
  pr.m.makeRotationY(Math.PI / 2);
  const { HW, HD, FOOT, WALL, PITCH, EAVE, VERGE, T } = C;
  const tanP = Math.tan(PITCH);
  const yTop = WALL + T / Math.cos(PITCH) + HD * tanP; // roof top surface at the ridge
  const apex = WALL + HD * tanP; // gable apex (under the roof)
  const out = { windows: [], lights: [], anchors: {} };

  // ---- stone footing ----------------------------------------------------------------------------
  p.cube(M.stone, -HW - 0.1, -0.3, -HD - 0.1, HW + 0.1, FOOT, HD + 0.1);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    p.cube(M.stone, sx * HW - 0.24, -0.2, sz * HD - 0.24, sx * HW + 0.24, FOOT - 0.04, sz * HD + 0.24);
  }

  // ---- walls: plaster box with the timber frame proud of it -------------------------------------
  p.cube(M.plaster, -HW, FOOT, -HD, HW, WALL, HD);
  p.add(gableEnd(2 * HD, apex - WALL, 0.2), M.plaster, HW - 0.1, WALL, 0, Math.PI / 2);
  p.add(gableEnd(2 * HD, apex - WALL, 0.2), M.plaster, -HW + 0.1, WALL, 0, -Math.PI / 2);

  // corner posts (chunky: about 3 art px at the play zoom)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    p.cube(M.timber, sx * (HW - 0.2), FOOT, sz * (HD - 0.2), sx * (HW + 0.06), WALL, sz * (HD + 0.06), -0.02);
  }

  // timber frame per wall, in wall coordinates (u along the wall, wall surface at z = 0, outward +z): a sill,
  // a top plate, a mid rail and the posts beside the openings, one brace per wall (2-3 px timbers, few of them)
  const PR = 0.05; // how far timbers stand proud of the plaster
  const post = (u, y0 = FOOT, y1 = WALL, w = 0.2, l = 0) => p.cube(M.timber, u - w / 2, y0, 0, u + w / 2, y1, PR, l);
  const rail = (u0, u1, y, h = 0.18, l = 0.03) => p.cube(M.timber, u0, y, 0, u1, y + h, PR, l);
  const brace = (u0, y0, u1, y1, l = 0) => p.beam(M.timber, [u0, y0, PR * 0.5], [u1, y1, PR * 0.5], 0.18, PR, l);
  const MID = 0.98; // mid rail (under the window sills)
  const SILL = 1.15; // window bottom
  const WIN_H = 1.12;

  const wall = (x, z, ry, L, fn) => {
    p.push(x, 0, z, ry);
    rail(-L / 2, L / 2, FOOT, 0.2, 0.0);
    rail(-L / 2, L / 2, WALL - 0.26, 0.26, 0.05);
    fn(L);
    p.pop();
  };
  function win(u, y0, w, h, o = {}) {
    const r = windowUnit(p, M, { u, y0, w, h, rng, out: 0, ...o });
    const v = new THREE.Vector3(r.u, r.y, r.z).applyMatrix4(p.m);
    const n = new THREE.Vector3(0, 0, 1).transformDirection(p.m);
    return { pos: v, normal: n, w, h };
  }

  // front (south, +z): a big window with shutters and a flower box, the door, the lantern right of it
  const DU0 = C.DOOR_U - C.DOOR_W / 2, DU1 = C.DOOR_U + C.DOOR_W / 2;
  wall(0, HD, 0, 2 * HW, (L) => {
    rail(-L / 2, DU0 - 0.1, MID, 0.16);
    rail(DU1 + 0.1, L / 2, MID, 0.16);
    post(DU0 - 0.1, FOOT, WALL, 0.2);
    post(DU1 + 0.1, FOOT, WALL, 0.2);
    rail(DU0 - 0.2, DU1 + 0.2, FOOT + C.DOOR_H, 0.2, 0.06); // lintel
    brace(DU1 + 0.25, MID + 0.16, L / 2 - 0.3, WALL - 0.26, -0.02);
    out.windows.push(win(-1.45, SILL, 1.0, WIN_H, { shutterW: 0.9, flowers: ['petalRed', 'petalWhite', 'petalPink'] }));
  });

  // back (north): one window and the back door
  wall(0, -HD, Math.PI, 2 * HW, (L) => {
    rail(-L / 2, 0.85, MID, 0.16);
    post(0.9, FOOT, WALL, 0.2);
    post(2.15, FOOT, WALL, 0.2);
    rail(0.8, 2.25, FOOT + 1.85, 0.18, 0.05);
    brace(-0.3, MID + 0.16, 0.6, WALL - 0.26);
    out.windows.push(win(-1.5, SILL, 0.95, 1.05, { box: false, shutters: false }));
    const u0 = 1.02, u1 = 2.03;
    p.cube(M.interior, u0, FOOT, 0, u1, FOOT + 1.83, 0.012);
    boards(p, M.wood, { u0, u1, y0: FOOT + 0.02, y1: FOOT + 1.81, z0: 0.012, z1: 0.075, n: 4, rng });
    p.cube(M.iron, u0 + 0.04, FOOT + 0.38, 0.07, u0 + 0.6, FOOT + 0.45, 0.095);
    p.cube(M.iron, u0 + 0.04, FOOT + 1.38, 0.07, u0 + 0.6, FOOT + 1.45, 0.095);
    p.cube(M.stone, u0 - 0.15, -0.1, 0.05, u1 + 0.15, FOOT - 0.14, 0.62);
  });

  // east gable (+x, the camera's right side): one big window with a flower box
  wall(HW, 0, Math.PI / 2, 2 * HD, (L) => {
    rail(-L / 2, L / 2, MID, 0.16);
    post(-1.0);
    post(1.0);
    brace(1.1, MID + 0.16, L / 2 - 0.28, WALL - 0.26);
    out.windows.push(win(0, SILL, 1.0, WIN_H, { shutters: false, flowers: ['petalWhite', 'petalPink', 'petalRed'] }));
  });

  // west gable (-x): one window with shutters, no box
  wall(-HW, 0, -Math.PI / 2, 2 * HD, (L) => {
    rail(-L / 2, L / 2, MID, 0.16);
    post(-0.85);
    brace(-L / 2 + 0.28, MID + 0.16, -0.95, WALL - 0.26, 0.02);
    out.windows.push(win(0.55, SILL, 0.95, 1.05, { box: false, shutterW: 0.85 }));
  });

  // gable timbers: king post, two struts and an attic window on both ends
  for (const sx of [1, -1]) {
    p.push(sx * HW, 0, 0, sx > 0 ? Math.PI / 2 : -Math.PI / 2);
    const top = apex - 0.12;
    p.cube(M.timber, -0.1, WALL, 0, 0.1, top, PR, 0.0);
    p.beam(M.timber, [-HD + 0.4, WALL, PR * 0.5], [-0.14, WALL + (HD - 0.5) * tanP * 0.6, PR * 0.5], 0.17, PR, 0.02);
    p.beam(M.timber, [HD - 0.4, WALL, PR * 0.5], [0.14, WALL + (HD - 0.5) * tanP * 0.6, PR * 0.5], 0.17, PR, 0.02);
    const aw = windowUnit(p, M, { u: sx > 0 ? -0.72 : 0.72, y0: WALL + 0.36, w: 0.5, h: 0.6, panes: [1, 2], shutters: false, box: false, sill: true, curtains: false, rng });
    out.windows.push({ pos: new THREE.Vector3(aw.u, aw.y, aw.z).applyMatrix4(p.m), normal: new THREE.Vector3(0, 0, 1).transformDirection(p.m), w: 0.5, h: 0.6, attic: true });
    p.pop();
  }

  // ---- the front door (its own pivot so it can swing open) --------------------------------------
  const D = new Part('cabin-door');
  {
    // dark doorway behind the leaf (warm when the door stands open at night)
    p.cube(M.interior, DU0, FOOT, HD - 0.0, DU1, FOOT + C.DOOR_H, HD + 0.012);
    // threshold stone
    p.cube(M.stone, DU0 - 0.08, FOOT - 0.05, HD, DU1 + 0.08, FOOT + 0.02, HD + 0.2);
    // leaf in pivot space: hinge on the right edge of the doorway (x = 0), leaf runs to -x; four wide boards
    const w = C.DOOR_W - 0.02;
    boards(D, M.wood, { u0: -w, u1: -0.01, y0: 0.02, y1: C.DOOR_H - 0.02, z0: 0.0, z1: 0.07, n: 4, rng });
    // two strap hinges and a ring latch
    for (const y of [0.34, C.DOOR_H - 0.44]) D.cube(M.iron, -w * 0.64, y, 0.06, 0.02, y + 0.08, 0.09);
    D.cube(M.iron, -w + 0.13, 0.95, 0.06, -w + 0.22, 1.13, 0.1);
    D.add(new THREE.TorusGeometry(0.07, 0.016, 4, 8), M.iron, -w + 0.175, 0.89, 0.1);
    // a little window in the door, high up (a cross of two bars)
    D.cube(M.glass, -w * 0.7, 1.4, 0.06, -w * 0.3, 1.72, 0.075);
    D.cube(M.wood, -w * 0.72, 1.36, 0.07, -w * 0.28, 1.41, 0.09, -0.16);
    D.cube(M.wood, -w * 0.72, 1.71, 0.07, -w * 0.28, 1.76, 0.09, -0.16);
    D.cube(M.wood, -w * 0.54, 1.4, 0.07, -w * 0.46, 1.72, 0.09, -0.16);
    out.door = { hinge: new THREE.Vector3(DU1 - 0.01, FOOT + 0.0, HD + 0.015) };
  }

  // ---- roof ---------------------------------------------------------------------------------------
  const x0 = -HW - VERGE, x1 = HW + VERGE;
  const run = HD + EAVE;
  // tiles in staggered courses: per-tile tones clustered by noise into patches, no seam lines
  const yEave = tiledSlope(p, M.tile, { x0, x1, side: 1, yTop, run, pitch: PITCH, thick: T, rng, seed: 1, tile: 0.44, course: 0.3, lichen: 0.45 });
  tiledSlope(p, M.tile, { x0, x1, side: -1, yTop, run, pitch: PITCH, thick: T, rng, seed: 2, dark: -0.02, tile: 0.44, course: 0.3, lichen: 0.45 });
  ridgeCap(p, M.tile, { x0: x0 - 0.04, x1: x1 + 0.04, y: yTop - 0.02, r: 0.13, step: 0.44, rng });
  // barge boards along both verges, and a drip board along the eaves
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const a = [sx * (x1 + 0.04), yTop - 0.08, 0];
      const b = [sx * (x1 + 0.04), yEave - 0.08, sz * (run + 0.02)];
      p.beam(M.timber, a, b, 0.08, 0.28, -0.01);
    }
  }
  for (const sz of [-1, 1]) {
    const zz = sz * (run - 0.02);
    p.cube(M.timber, x0, yEave - T - 0.2, zz - 0.05, x1, yEave - T + 0.02, zz + 0.05, -0.03);
  }
  out.yTop = yTop;
  out.yEave = yEave;

  // ---- chimney (olive stone stack through the back slope, near the west end) --------------------
  {
    const cx = -1.85, cz = -1.0, w = 0.96, d = 0.86;
    const top = yTop + 1.15; // a tall stack well above the ridge, like the reference cottage's
    p.cube(M.stoneSmall, cx - w / 2, yTop - 1.8, cz - d / 2, cx + w / 2, top, cz + d / 2);
    p.cube(M.stone, cx - w / 2 - 0.08, top - 0.04, cz - d / 2 - 0.08, cx + w / 2 + 0.08, top + 0.12, cz + d / 2 + 0.08);
    p.add(vary(cyl(0.12, 0.15, 0.32, 8), 0.0), M.pot, cx - 0.17, top + 0.12, cz);
    p.add(vary(cyl(0.11, 0.14, 0.24, 8), -0.06), M.pot, cx + 0.2, top + 0.12, cz + 0.05);
    p.cube(M.interior, cx - 0.26, top + 0.435, cz - 0.09, cx - 0.08, top + 0.445, cz + 0.09);
    out.chimney = [new THREE.Vector3(cx - 0.17, top + 0.47, cz), new THREE.Vector3(cx + 0.2, top + 0.39, cz + 0.05)];
  }

  // ---- porch: a plank deck on a solid skirt, chunky posts with caps, two rails (no balusters) -------
  const PX0 = -HW - 0.15, PX1 = HW + 0.15, PZ0 = HD + 0.02, PZ1 = HD + C.PORCH;
  const DK = C.DECK;
  const S0 = C.DOOR_U - 0.62, S1 = C.DOOR_U + 0.62; // steps
  {
    p.cube(M.deck, PX0, DK - 0.08, PZ0, PX1, DK, PZ1);
    // fascia and a solid board skirt under the deck (front and both ends)
    p.cube(M.wood, PX0, DK - 0.2, PZ1 - 0.04, PX1, DK - 0.02, PZ1 + 0.03, 0.02);
    for (const [u0, u1] of [[PX0, S0], [S1, PX1]]) p.cube(M.planksDark, u0, -0.15, PZ1 - 0.1, u1, DK - 0.2, PZ1 - 0.03);
    for (const sx of [PX0 + 0.035, PX1 - 0.035]) p.cube(M.planksDark, sx - 0.035, -0.15, PZ0, sx + 0.035, DK - 0.02, PZ1 - 0.03);
    const PH = 0.95;
    const postAt = (x, z, h = PH) => {
      p.cube(M.wood, x - 0.1, -0.12, z - 0.1, x + 0.1, DK + h, z + 0.1, 0.02);
      p.cube(M.wood, x - 0.13, DK + h, z - 0.13, x + 0.13, DK + h + 0.07, z + 0.13, 0.14);
    };
    const railRun = (a, b) => {
      // a, b: [x, z] post centres; a chunky top rail (lit top face) and a mid rail
      p.beam(M.wood, [a[0], DK + PH - 0.055, a[1]], [b[0], DK + PH - 0.055, b[1]], 0.13, 0.11, 0.1);
      p.beam(M.wood, [a[0], DK + 0.42, a[1]], [b[0], DK + 0.42, b[1]], 0.1, 0.1, -0.02);
    };
    const zf = PZ1 - 0.1;
    const midF = [(PX0 + 0.1 + S0 - 0.1) / 2, zf];
    const pts = { fl: [PX0 + 0.1, zf], fm: midF, fs0: [S0 - 0.1, zf], fs1: [S1 + 0.1, zf], fr: [PX1 - 0.1, zf], bl: [PX0 + 0.1, PZ0 + 0.1], br: [PX1 - 0.1, PZ0 + 0.1] };
    for (const k of Object.keys(pts)) postAt(pts[k][0], pts[k][1]);
    railRun(pts.fl, pts.fm);
    railRun(pts.fm, pts.fs0);
    railRun(pts.fs1, pts.fr);
    railRun(pts.bl, pts.fl);
    railRun(pts.br, pts.fr);
    // steps: two chunky treads on a solid riser
    const treads = [[DK - 0.14, PZ1, PZ1 + 0.32], [DK - 0.28, PZ1 + 0.32, PZ1 + 0.64]];
    for (const [y, z0, z1] of treads) {
      p.cube(M.deck, S0, y - 0.07, z0, S1, y, z1 + 0.02);
      p.cube(M.planksDark, S0, -0.1, z1 - 0.06, S1, y - 0.07, z1 + 0.01);
    }
    for (const sx of [S0 + 0.03, S1 - 0.03]) p.cube(M.wood, sx - 0.05, -0.1, PZ1, sx + 0.05, DK - 0.12, PZ1 + 0.66, -0.06);
    // doormat
    p.cube(M.sack, C.DOOR_U - 0.45, DK, HD + 0.12, C.DOOR_U + 0.45, DK + 0.025, HD + 0.66);
    // one potted shrub by the steps and a bigger one at the west end
    const pot = (x, z, s, kind) => {
      p.add(vary(cyl(0.19 * s, 0.15 * s, 0.34 * s, 8), rng.float(-0.05, 0.05)), M.pot, x, DK, z);
      p.add(vary(cyl(0.205 * s, 0.205 * s, 0.06 * s, 8), 0.08), M.pot, x, DK + 0.3 * s, z);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + rng.float(0, 0.6);
        const r = i === 0 ? 0 : 0.12 * s;
        p.add(vary(new THREE.IcosahedronGeometry(0.15 * s, 0), rng.float(-0.12, 0.08)), M.leaf, x + Math.cos(a) * r, DK + 0.44 * s + (i === 0 ? 0.1 : 0), z + Math.sin(a) * r);
      }
      if (kind) for (let i = 0; i < 3; i++) {
        const a = rng.float(0, Math.PI * 2);
        p.add(vary(new THREE.IcosahedronGeometry(0.075 * s, 0), 0.05), M[kind], x + Math.cos(a) * 0.12 * s, DK + 0.58 * s, z + Math.sin(a) * 0.12 * s);
      }
    };
    pot(S0 - 0.38, PZ1 - 0.34, 1.0, 'petalRed');
    pot(PX0 + 0.42, PZ0 + 0.45, 1.15, null);
    const rails = [[pts.fl, pts.fm], [pts.fm, pts.fs0], [pts.fs1, pts.fr], [pts.bl, pts.fl], [pts.br, pts.fr]];
    out.porch = {
      x0: PX0, x1: PX1, z0: PZ0, z1: PZ1, y: DK, steps: { x0: S0, x1: S1, treads }, rails, posts: Object.values(pts), railTop: DK + PH, postTop: DK + PH + 0.07,
      // where the porch bench stands (props): against the wall east of the door, under the lantern, facing out
      bench: { x: 2.2, z: HD + 0.42, ry: 0, len: 1.3 },
    };
  }

  // ---- porch lantern (wall bracket right of the door) ----------------------------------------------
  {
    const u = DU1 + 0.36, y = FOOT + 1.62;
    p.push(u, y, HD);
    p.cube(M.iron, -0.05, 0.4, 0.0, 0.05, 0.47, 0.38);
    p.cube(M.iron, -0.07, 0.0, 0.0, 0.07, 0.56, 0.05);
    p.beam(M.iron, [0, 0.08, 0.02], [0, 0.42, 0.33], 0.035, 0.035);
    // the lantern hangs from the arm: bigger head (about 0.3 m), glass on four sides
    p.cube(M.lamp, -0.11, -0.06, 0.2, 0.11, 0.24, 0.42);
    for (const [a, b] of [[-0.13, -0.1], [0.1, 0.13]]) {
      p.cube(M.iron, a, -0.08, 0.18, b, 0.26, 0.21);
      p.cube(M.iron, a, -0.08, 0.41, b, 0.26, 0.44);
    }
    p.cube(M.iron, -0.14, -0.11, 0.17, 0.14, -0.06, 0.45);
    p.cube(M.iron, -0.15, 0.24, 0.16, 0.15, 0.29, 0.46);
    p.add(cone(0.2, 0.15, 4), M.iron, 0, 0.29, 0.31, Math.PI / 4);
    out.lantern = new THREE.Vector3(0, 0.08, 0.32).applyMatrix4(p.m);
    p.pop();
  }

  // ---- by the east gable: a water barrel and two tools leaning on the wall (the old lean-to is gone) --
  {
    const bx = HW + 0.5, bz = -1.35;
    p.add(vary(cyl(0.34, 0.31, 0.82, 10), 0.0), M.wood, bx, 0.0, bz);
    for (const y of [0.16, 0.62]) p.add(vary(cyl(0.345, 0.34, 0.07, 10), 0), M.iron, bx, y, bz);
    p.add(vary(cyl(0.31, 0.31, 0.03, 10), -0.1), M.wood, bx, 0.8, bz);
    const tool = (z, lean, head) => {
      const bxx = HW + 0.5, top = [HW + 0.1, 1.78, z + lean];
      p.rod(M.wood, [bxx, 0.08, z], top, 0.03, 5, 0.06);
      if (head === 'spade') p.cube(M.iron, bxx - 0.035, 0.08, z - 0.12, bxx + 0.035, 0.4, z + 0.12);
      if (head === 'fork') for (let i = -1; i <= 1; i++) p.cube(M.iron, bxx - 0.025, 0.08, z + i * 0.08 - 0.02, bxx + 0.025, 0.42, z + i * 0.08 + 0.02);
    };
    tool(-0.55, 0.08, 'spade');
    tool(-0.2, -0.05, 'fork');
  }

  // ---- rain barrel at the back-west corner ---------------------------------------------------------
  {
    const bx = -HW + 0.5, bz = -HD - 0.5;
    p.add(vary(cyl(0.38, 0.35, 0.88, 10), 0.02), M.wood, bx, 0.0, bz);
    for (const y of [0.16, 0.68]) p.add(vary(cyl(0.385, 0.38, 0.07, 10), 0), M.iron, bx, y, bz);
    p.add(cyl(0.35, 0.35, 0.02, 10), M.water, bx, 0.8, bz);
    p.cube(M.iron, bx - 0.05, 0.82, bz + 0.15, bx + 0.05, yEave - T - 0.1, bz + 0.25);
  }

  // ---- cottage-garden planting hugging the walls (a few tall clumps, not a confetti row) ----------
  {
    hollyhock(p, M, HW + 0.32, 1.55, { h: 1.7, kind: 'petalPink', rng });
    hollyhock(p, M, HW + 0.45, 2.0, { h: 1.4, kind: 'petalPink', rng });
    shrub(p, M, HW + 0.55, 0.85, { s: 1.15, rng, flowers: 'petalWhite' });
    hollyhock(p, M, -HW - 0.32, 1.7, { h: 1.55, kind: 'petalRed', rng });
    shrub(p, M, -HW - 0.5, -1.2, { s: 1.2, rng });
    hollyhock(p, M, 0.4, -HD - 0.34, { h: 1.5, kind: 'petalWhite', rng });
    shrub(p, M, -0.4, -HD - 0.5, { s: 1.1, rng, flowers: 'petalPink' });
  }

  out.part = p;
  out.rotPart = pr;
  out.doorPart = D;
  out.colliders = [
    { x: 0, z: 0, hw: HW + 0.14, hd: HD + 0.14 },
    { x: HW + 0.5, z: -1.35, r: 0.4 }, // water barrel by the east gable
    { x: -HW + 0.5, z: -HD - 0.5, r: 0.44 }, // rain barrel
  ];
  return out;
}
