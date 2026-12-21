import * as THREE from 'three';
import { vary, cyl, cone, gableEnd } from '../../engine/geo.js';
import { Rng } from '../../engine/noise.js';
import { Part, DEG, roofSlope, boards, boxSeg, tiledSlope, ridgeCap } from './buildings-kit.js';

// The small farm buildings: chicken coop and run, apiary, well, cold frame and the sheep shelter.
// Each builder works in its own local frame (origin on the ground at the site, +z = front) and gets a
// ground(x, z) function in that frame, so legs and posts reach the real ground on slopes.

const sackGeo = (s) => new THREE.IcosahedronGeometry(0.26 * s, 1).scale(1, 1.25, 0.82);

// ---------------------------------------------------------------------------------------------
// chicken coop: raised on legs, vertical board walls, a tiled gable roof in the cabin's terracotta family, a pop
// hatch with a ramp, a nest box and a perch. Built at its base size in its own frame; buildings.js scales that
// frame (COOP_SCALE, 1.5) so it sits in the cabin's chunky size class. The nest box stays where the eggs module
// looks for it (inside x 1.0..1.46, straw top at y 1.09 in this frame).

export const COOP_SCALE = 1.5;

export function buildCoop(M, ground, p = new Part('coop'), k = 1) {
  const rng = new Rng(523);
  const out = {};
  const W = 2.0, D = 1.5, LEG = 0.55, H = 1.05;
  const hw = W / 2, hd = D / 2;
  const y0 = LEG, y1 = LEG + H;
  const pitch = 38 * DEG;
  // legs reach the ground at each corner (chunky, with one brace each)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * (hw - 0.1), z = sz * (hd - 0.1);
    p.cube(M.timber, x - 0.08, ground(x, z) - 0.12, z - 0.08, x + 0.08, y0 + 0.05, z + 0.08, 0.02);
    p.beam(M.timber, [x, y0 - 0.3, z], [x - sx * 0.3, y0 - 0.02, z], 0.06, 0.07, 0.0);
  }
  // floor, walls of wide vertical boards (one warm ramp, tones per board, no dark seams), corner trims
  p.cube(M.wood, -hw - 0.05, y0 - 0.07, -hd - 0.05, hw + 0.05, y0 + 0.04, hd + 0.05, -0.04);
  const bw = 0.22 / COOP_SCALE; // 0.22 m boards once scaled
  const WM = M.coopWall || M.warm; // the coop's boards keep their local colour at night (buildings-kit nightShade)
  const wallBoards = (u0, u1, n0) => {
    const n = Math.max(2, Math.round((u1 - u0) / bw));
    boards(p, WM, { u0, u1, y0: y0 + 0.04, y1, z0: -0.03, z1: 0.03, n, rng, inset: 0.004 });
  };
  for (const [x, z, ry, L] of [[0, hd, 0, W], [0, -hd, Math.PI, W], [hw, 0, Math.PI / 2, D], [-hw, 0, -Math.PI / 2, D]]) {
    p.push(x, 0, z, ry);
    wallBoards(-L / 2, L / 2);
    p.pop();
  }
  p.cube(WM, -hw + 0.02, y0 + 0.04, -hd + 0.02, hw - 0.02, y1, hd - 0.02, -0.12); // the inside, closed
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    p.cube(M.timber, sx * (hw - 0.07), y0, sz * (hd - 0.07), sx * (hw + 0.05), y1, sz * (hd + 0.05), 0.04);
  }
  p.cube(M.timber, -hw - 0.04, y1 - 0.1, hd - 0.02, hw + 0.04, y1, hd + 0.06, 0.04); // top plate front
  // gable ends and the roof (tiles, like the cabin's)
  const rise = hd * Math.tan(pitch);
  p.add(gableEnd(D, rise, 0.1), WM, hw - 0.05, y1, 0, Math.PI / 2);
  p.add(gableEnd(D, rise, 0.1), WM, -hw + 0.05, y1, 0, -Math.PI / 2);
  const T = 0.1;
  const yTop = y1 + T / Math.cos(pitch) + rise;
  const run = hd + 0.26;
  const tk = 1 / COOP_SCALE;
  const yE = tiledSlope(p, M.tile, { x0: -hw - 0.2, x1: hw + 0.2, side: 1, yTop, run, pitch, thick: T, rng, seed: 5, tile: 0.44 * tk, course: 0.3 * tk, tt: 0.04 * tk, lichen: 0.3 });
  tiledSlope(p, M.tile, { x0: -hw - 0.2, x1: hw + 0.2, side: -1, yTop, run, pitch, thick: T, rng, seed: 6, dark: -0.02, tile: 0.44 * tk, course: 0.3 * tk, tt: 0.04 * tk, lichen: 0.3 });
  ridgeCap(p, M.tile, { x0: -hw - 0.24, x1: hw + 0.24, y: yTop - 0.01, r: 0.13 * tk, step: 0.44 * tk, rng });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.beam(M.timber, [sx * (hw + 0.22), yTop - 0.05, 0], [sx * (hw + 0.22), yE - 0.05, sz * (run + 0.01)], 0.06, 0.16, -0.01);
  // a round vent in each gable
  for (const sx of [-1, 1]) {
    p.push(sx * hw, 0, 0, sx > 0 ? Math.PI / 2 : -Math.PI / 2);
    p.add(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 8).rotateX(Math.PI / 2), M.dark, 0, y1 + rise * 0.42, 0.03);
    p.add(new THREE.TorusGeometry(0.11, 0.03, 3, 8), M.wood, 0, y1 + rise * 0.42, 0.05);
    p.pop();
  }

  // front: pop hatch (sliding, its own part) and the ramp with a few chunky cleats
  const hx = -0.48, hwid = 0.42, hh = 0.44;
  p.cube(M.dark, hx - hwid / 2, y0 + 0.04, hd - 0.01, hx + hwid / 2, y0 + 0.04 + hh, hd + 0.04);
  for (const s of [-1, 1]) p.cube(M.timber, hx + s * (hwid / 2 + 0.035) - 0.03, y0 + 0.02, hd + 0.02, hx + s * (hwid / 2 + 0.035) + 0.03, y0 + 0.04 + hh * 2.05, hd + 0.07, 0.04);
  const Hatch = new Part('coop-hatch');
  boards(Hatch, M.wood, { u0: -hwid / 2 - 0.01, u1: hwid / 2 + 0.01, y0: 0, y1: hh + 0.02, z0: 0, z1: 0.04, n: 3, rng });
  Hatch.cube(M.wood, -0.035, hh - 0.09, 0.035, 0.035, hh - 0.02, 0.07, -0.2);
  out.hatch = { pos: new THREE.Vector3(hx, y0 + 0.04, hd + 0.05), h: hh };
  const rampFoot = new THREE.Vector3(hx, ground(hx, hd + 1.2), hd + 1.2);
  const top = [hx, y0 + 0.02, hd + 0.05];
  const bot = [hx, rampFoot.y + 0.02, rampFoot.z];
  p.beam(M.wood, top, bot, 0.42, 0.05, 0.04);
  const len = Math.hypot(top[1] - bot[1], top[2] - bot[2]);
  for (let i = 1; i < len / 0.22; i++) {
    const t = (i * 0.22) / len;
    const y = top[1] + (bot[1] - top[1]) * t, z = top[2] + (bot[2] - top[2]) * t;
    p.beam(M.timber, [hx - 0.19, y + 0.04, z], [hx + 0.19, y + 0.04, z], 0.045, 0.04, 0.06);
  }
  out.rampFoot = rampFoot;
  out.rampTop = new THREE.Vector3(...top);

  // access door on the front right, with strap hinges and a turn-button
  const dx0 = 0.14, dx1 = 0.8;
  p.cube(M.timber, dx0 - 0.05, y0 + 0.1, hd + 0.02, dx1 + 0.05, y0 + 0.15, hd + 0.07, 0.04);
  boards(p, M.wood, { u0: dx0, u1: dx1, y0: y0 + 0.15, y1: y1 - 0.13, z0: hd + 0.02, z1: hd + 0.07, n: 3, rng });
  for (const y of [y0 + 0.26, y1 - 0.3]) p.cube(M.iron, dx1 - 0.3, y, hd + 0.06, dx1 + 0.01, y + 0.06, hd + 0.085);
  p.cube(M.wood, dx0 - 0.02, y0 + 0.52, hd + 0.06, dx0 + 0.06, y0 + 0.6, hd + 0.1, 0.1);

  // nest box on the east side, with a lid on its own hinge (straw top at y 1.09: the golden egg's nest)
  const nz0 = -0.5, nz1 = 0.5, nd = 0.46, ny0 = y0 + 0.14, ny1 = y0 + 0.62;
  p.cube(M.planks, hw, ny0, nz0, hw + nd, ny1 - 0.1, nz1);
  p.cube(M.wood, hw, ny0 - 0.05, nz0 - 0.02, hw + nd + 0.02, ny0, nz1 + 0.02, -0.06);
  p.beam(M.timber, [hw + nd - 0.05, ny0 - 0.04, 0], [hw + 0.05, ny0 - 0.36, 0], 0.07, 0.07, 0.0);
  p.cube(M.hay, hw + 0.04, ny1 - 0.12, nz0 + 0.04, hw + nd - 0.04, ny1 - 0.08, nz1 - 0.04);
  for (const [ez, s] of [[-0.18, 1], [0.05, 0.92], [0.24, 1.05]]) p.add(new THREE.IcosahedronGeometry(0.045 * s, 1).scale(1, 1.25, 1), M.egg, hw + nd * 0.5 + rng.float(-0.05, 0.05), ny1 - 0.05, ez);
  const Lid = new Part('coop-lid');
  {
    const lidPitch = Math.atan2(0.1, nd);
    Lid.push(0, 0, 0, 0, 0, -lidPitch);
    Lid.cube(M.tile, 0, 0, nz0 - 0.06, nd + 0.1, 0.07, nz1 + 0.06, 0.04);
    Lid.cube(M.tile, nd + 0.04, -0.06, nz0 - 0.06, nd + 0.1, 0.07, nz1 + 0.06, -0.1);
    Lid.pop();
  }
  out.lid = { pos: new THREE.Vector3(hw, ny1, 0) };
  out.nest = new THREE.Vector3(hw + nd + 0.5, 0, 0);

  // a small lantern on a bracket on the east side, just in front of the nest box (round C): at night it lights
  // the boards on the two sides people see in stepped warm rings (the east side is the moon-shaded one)
  {
    p.push(hw + 0.03, y1 - 0.36, hd - 0.1, Math.PI / 2); // frame: +z out of the east wall
    p.cube(M.iron, -0.045, 0.0, 0.0, 0.045, 0.3, 0.03); // wall plate
    p.cube(M.iron, -0.03, 0.25, 0.0, 0.03, 0.29, 0.22); // arm
    p.cube(M.lamp, -0.065, -0.04, 0.12, 0.065, 0.13, 0.25); // glass
    p.cube(M.iron, -0.08, 0.13, 0.11, 0.08, 0.16, 0.26);
    p.cube(M.iron, -0.075, -0.07, 0.115, 0.075, -0.04, 0.255);
    p.add(cone(0.1, 0.07, 4), M.iron, 0, 0.16, 0.185, Math.PI / 4);
    p.pop();
    out.lantern = new THREE.Vector3(hw + 0.22, y1 - 0.31, hd - 0.1); // the glass centre, in the coop's own frame
  }

  // one perch outside: a pole on two posts
  {
    const z = hd + 0.62, h = 0.36;
    for (const x of [0.3, 1.0]) p.cube(M.grey, x - 0.05, ground(x, z) - 0.05, z - 0.05, x + 0.05, h, z + 0.05, rng.float(-0.05, 0.05));
    p.rod(M.grey, [0.24, h + 0.02, z], [1.06, h + 0.02, z], 0.04, 5, 0.08);
  }

  out.part = p;
  out.hatchPart = Hatch;
  out.lidPart = Lid;
  out.size = { hw, hd, floorY: y0, legH: LEG };
  out.colliders = [{ x: 0, z: 0, hw: hw + 0.1, hd: hd + 0.1 }, { x: hw + nd / 2, z: 0, hw: nd / 2 + 0.05, hd: 0.55 }];
  // dry spots under the floor for hens in the rain: clear of the legs and their braces, along the
  // front and the east side so they still show from the usual view (local [x, z])
  out.under = [[-0.42, 0.42], [0.0, 0.47], [0.42, 0.42], [0.62, 0.1], [0.6, -0.26], [0.18, 0.12], [-0.25, 0.05]];
  return out;
}

// ---------------------------------------------------------------------------------------------
// chicken run: chunky posts with caps, a top and a mid rail (lit tops), a bottom board, chicken wire as a sparse
// dark dot veil, a board gate standing ajar, feeder and water

export function buildRun(M, ground, { w, d, gateU = -2.2 }, p = new Part('run')) {
  const rng = new Rng(611);
  const out = {};
  const hw = w / 2, hd = d / 2;
  const H = 1.05;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const gw = 1.1; // gate width (north side, centred on gateU)
  const postAt = (x, z, h = H) => {
    const g = ground(x, z);
    p.cube(M.grey, x - 0.1, g - 0.15, z - 0.1, x + 0.1, g + h, z + 0.1, rng.float(-0.04, 0.04));
    p.cube(M.grey, x - 0.12, g + h, z - 0.12, x + 0.12, g + h + 0.06, z + 0.12, 0.14);
  };
  const span = (a, b) => {
    // top rail, mid rail, bottom board and wire mesh between two post positions, following the ground
    const ga = ground(a[0], a[1]), gb = ground(b[0], b[1]);
    p.beam(M.grey, [a[0], ga + H - 0.06, a[1]], [b[0], gb + H - 0.06, b[1]], 0.1, 0.12, 0.1);
    p.beam(M.grey, [a[0], ga + 0.58, a[1]], [b[0], gb + 0.58, b[1]], 0.08, 0.1, 0.04);
    p.beam(M.grey, [a[0], ga + 0.12, a[1]], [b[0], gb + 0.12, b[1]], 0.05, 0.22, -0.04);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const g = new THREE.PlaneGeometry(len, 1).translate(0, 0.5, 0);
    const pp = g.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const t = pp.getX(i) / len + 0.5;
      const yb = ga + (gb - ga) * t;
      pp.setY(i, yb + 0.22 + pp.getY(i) * (H - 0.34));
    }
    g.computeVertexNormals();
    p.add(g, M.wire, (a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, ang - Math.PI / 2);
  };
  // walk the perimeter with posts every ~1.8 m
  const pts = [];
  for (let s = 0; s < 4; s++) {
    const a = corners[s], b = corners[(s + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 1.8));
    for (let i = 0; i < n; i++) pts.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, s]);
  }
  // insert the gate posts on the north side (s = 0, z = -hd)
  const g0 = [gateU - gw / 2, -hd], g1 = [gateU + gw / 2, -hd];
  const ring = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    ring.push(a);
    if (a[2] === 0 && a[0] < g0[0] && (b[2] !== 0 || b[0] > g1[0])) ring.push([g0[0], -hd, 0, 'g0'], [g1[0], -hd, 0, 'g1']);
  }
  // drop a perimeter post that would stand right next to a gate post
  const ring2 = ring.filter((a) => a[3] || !ring.some((b) => b[3] && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5));
  for (let i = 0; i < ring2.length; i++) {
    const a = ring2[i], b = ring2[(i + 1) % ring2.length];
    postAt(a[0], a[1], a[3] ? H + 0.1 : H);
    if (a[3] === 'g0') continue; // the gate fills this gap
    span(a, b);
  }
  // the gate: a framed board panel with a diagonal brace, hinged at g0 and standing ajar
  {
    const ga = ground(g0[0], g0[1]);
    p.push(g0[0] + 0.1, ga, -hd, -0.55);
    const L = gw - 0.2;
    p.cube(M.warm, 0, 0.08, -0.04, 0.1, H - 0.02, 0.04, 0.0);
    p.cube(M.warm, L - 0.1, 0.08, -0.04, L, H - 0.02, 0.04, 0.0);
    for (const [y, l] of [[0.14, -0.02], [0.5, 0.04], [H - 0.2, 0.1]]) p.cube(M.warm, 0.0, y, -0.035, L, y + 0.15, 0.035, l);
    p.beam(M.warm, [0.08, 0.24, 0.0], [L - 0.08, H - 0.18, 0.0], 0.11, 0.06, -0.04);
    p.pop();
    out.gate = new THREE.Vector3(gateU, ga, -hd - 0.6);
  }
  // feeder trough and a water dish inside
  {
    const x = 1.8, z = 0.6, g = ground(x, z);
    p.cube(M.wood, x - 0.6, g, z - 0.16, x + 0.6, g + 0.2, z + 0.16, -0.02);
    p.cube(M.hay, x - 0.55, g + 0.15, z - 0.11, x + 0.55, g + 0.19, z + 0.11);
    for (const s of [-1, 1]) p.cube(M.wood, x + s * 0.62 - 0.04, g, z - 0.19, x + s * 0.62 + 0.04, g + 0.34, z + 0.19, 0.05);
    p.rod(M.wood, [x - 0.62, g + 0.34, z], [x + 0.62, g + 0.34, z], 0.03, 5, 0.06);
    const wx = -1.6, wz = 1.3, wg = ground(wx, wz);
    p.add(vary(cyl(0.3, 0.26, 0.14, 10), 0.05), M.zinc, wx, wg, wz);
    p.add(cyl(0.27, 0.27, 0.02, 10), M.water, wx, wg + 0.12, wz);
    for (let i = 0; i < 8; i++) {
      const sx = -3.2 + rng.float(-0.6, 0.6), sz = -1.6 + rng.float(-0.5, 0.5);
      p.add(vary(new THREE.IcosahedronGeometry(rng.float(0.1, 0.16), 0).scale(1.6, 0.35, 1.2), rng.float(-0.1, 0.1)), M.hayLoose, sx, ground(sx, sz) + 0.02, sz, rng.float(0, 3));
    }
  }
  out.part = p;
  out.feeder = { x: 1.8, z: 0.6 };
  out.dish = { x: -1.6, z: 1.3 };
  // colliders: thin boxes along each side (gate gap left open)
  out.colliders = [
    { x: 0, z: hd, hw: hw, hd: 0.1 },
    { x: -hw, z: 0, hw: 0.1, hd: hd },
    { x: hw, z: 0, hw: 0.1, hd: hd },
    { x: (-hw + g0[0]) / 2, z: -hd, hw: (g0[0] + hw) / 2, hd: 0.1 },
    { x: (g1[0] + hw) / 2, z: -hd, hw: (hw - g1[0]) / 2, hd: 0.1 },
  ];
  return out;
}

// ---------------------------------------------------------------------------------------------
// apiary: six chunky hives in two loose staggered rows (cream boxes, some blended towards sage, a thick
// terracotta lid that overhangs), each on a low stand with a landing board; small pots by every other hive;
// a honey bench at the east end. Round B size family: about 1.8x the old hives (0.9 m boxes).

export function buildApiary(M, ground, { n, spacing, back = -0.7, clear = null }) {
  const rng = new Rng(733);
  const p = new Part('apiary');
  const out = { hives: [] };
  const BW = 1.0, BD = 1.0;
  for (let i = 0; i < n; i++) {
    const row = i % 2, col = Math.floor(i / 2);
    const x = (col - (Math.ceil(n / 2) - 1) / 2) * 2.25 + (row ? 0.9 : -0.35) + rng.float(-0.15, 0.15);
    let z = back + (row ? 0.2 : -1.6) + rng.float(-0.18, 0.18);
    // keep the front of every hive (landing board included) clear of the paths that meet by the apiary
    if (clear) for (let k = 0; k < 12 && !clear(x, z + 0.75, 0.35); k++) z -= 0.25;
    const ry = rng.float(-0.22, 0.22);
    const top = ground(x, z) + 0.26;
    p.push(x, 0, z, ry);
    // a low stand: four chunky legs and two rails
    for (const [a, b] of [[-0.4, -0.38], [0.4, -0.38], [-0.4, 0.38], [0.4, 0.38]]) {
      p.cube(M.grey, a - 0.06, top - 0.33, b - 0.06, a + 0.06, top - 0.05, b + 0.06, rng.float(-0.05, 0.02));
    }
    for (const a of [-0.4, 0.4]) p.cube(M.grey, a - 0.07, top - 0.13, -0.5, a + 0.07, top - 0.04, 0.5, 0.04);
    // bottom board and landing board
    p.cube(M.wood, -BW / 2 - 0.03, top - 0.05, -BD / 2 - 0.03, BW / 2 + 0.03, top + 0.02, BD / 2, -0.02);
    p.beam(M.wood, [0, top - 0.0, BD / 2 - 0.02], [0, top - 0.07, BD / 2 + 0.24], BW - 0.1, 0.04, 0.06);
    // boxes: a deep brood box and a shallow super; every other hive leans towards sage (ramp2 blend)
    const blend = i % 3 === 1 ? 0.62 : 0;
    let y = top + 0.02;
    for (const [h, l] of [[0.48, rng.float(-0.03, 0.03)], [0.32, rng.float(-0.01, 0.05)]]) {
      p.add(vary(boxSeg(BW, h, BD), l, blend), M.hive, 0, y + h / 2, 0);
      // hand holds, one dark slot per side and the front
      for (const sx of [-1, 1]) p.cube(M.dark, sx * (BW / 2) - 0.015, y + h * 0.55, -0.12, sx * (BW / 2) + 0.015, y + h * 0.55 + 0.06, 0.12);
      y += h;
    }
    // entrance slot
    p.cube(M.dark, -0.26, top + 0.02, BD / 2 - 0.01, 0.26, top + 0.09, BD / 2 + 0.015);
    // the lid: a thick terracotta slab that overhangs on every side, a lighter top plane, a dark front edge
    p.add(vary(boxSeg(BW + 0.24, 0.14, BD + 0.24), 0.04), M.tile, 0, y + 0.07, 0);
    p.add(vary(boxSeg(BW + 0.12, 0.05, BD + 0.12), 0.12), M.tile, 0, y + 0.165, 0);
    const front = new THREE.Vector3(0, top + 0.06, BD / 2 + 0.3).applyMatrix4(p.m);
    const centre = new THREE.Vector3(0, y, 0).applyMatrix4(p.m);
    out.hives.push({ centre, entrance: front, ry, top: y + 0.35 });
    // a small pot (a tub with a sprig) by every other hive
    if (i % 2 === 0) {
      const px = BW / 2 + 0.4, pz = 0.3;
      const gy = ground(x + px, z + pz);
      p.add(vary(cyl(0.17, 0.13, 0.3, 8), rng.float(-0.05, 0.05)), M.pot, px, gy - 0.02, pz);
      p.add(vary(new THREE.IcosahedronGeometry(0.17, 0), rng.float(-0.1, 0.05)), M.leaf, px, gy + 0.38, pz);
    }
    p.pop();
  }
  // honey bench at the east end: planks on trestles, jars, a smoker
  {
    let bx = 4.5, bz = back - 0.9;
    if (clear) for (let k = 0; k < 12 && !clear(bx, bz + 0.3, 0.3); k++) bz -= 0.25;
    const g = ground(bx, bz);
    p.push(bx, g, bz, -0.25);
    for (const s of [-1, 1]) {
      p.beam(M.grey, [s * 0.5, 0.0, -0.2], [s * 0.5, 0.44, 0.0], 0.08, 0.08, 0.0);
      p.beam(M.grey, [s * 0.5, 0.0, 0.2], [s * 0.5, 0.44, 0.0], 0.08, 0.08, 0.0);
    }
    p.cube(M.greyPlanks, -0.72, 0.44, -0.21, 0.72, 0.51, 0.21);
    const jar = (x, z, s) => {
      p.add(vary(cyl(0.075 * s, 0.08 * s, 0.17 * s, 8), rng.float(-0.04, 0.06)), M.honey, x, 0.51, z);
      p.add(vary(cyl(0.08 * s, 0.08 * s, 0.04, 8), 0.04), M.cream, x, 0.51 + 0.17 * s, z);
    };
    jar(-0.5, -0.05, 1.0);
    jar(-0.3, 0.07, 1.1);
    jar(-0.12, -0.06, 0.95);
    jar(0.06, 0.06, 1.05);
    p.add(vary(cyl(0.09, 0.09, 0.22, 8), 0.05), M.zinc, 0.4, 0.51, 0.0);
    p.add(vary(cone(0.09, 0.1, 8), 0.1), M.zinc, 0.4, 0.73, 0.0);
    p.cube(M.wood, 0.5, 0.53, -0.07, 0.57, 0.7, 0.07, -0.1);
    p.pop();
    out.bench = new THREE.Vector3(bx, g, bz);
  }
  out.part = p;
  out.hiveR = 0.68;
  return out;
}

// ---------------------------------------------------------------------------------------------
// well: a round wall of olive stones, two chunky posts, a tiled roof in the cabin's terracotta family, a winch
// with a crank, rope and bucket. Built at base size; buildings.js scales its frame (WELL_SCALE, 1.25).

export const WELL_SCALE = 1.25;

export function buildWell(M, ground, p = new Part('well')) {
  const rng = new Rng(419);
  const out = {};
  const R = 0.8; // outer radius of the stone ring
  const RIM = 0.72;
  const g0 = ground(0, 0);
  // dark core and the inner shaft
  p.add(new THREE.CylinderGeometry(R - 0.12, R - 0.12, RIM + 0.35, 14, 1, true).translate(0, (RIM + 0.35) / 2 - 0.35, 0), M.dark);
  p.add(new THREE.CylinderGeometry(R - 0.1, R - 0.1, 0.02, 14).translate(0, 0.08, 0), M.water);
  // stones in three courses (chunky, close tones)
  const courses = 3, n = 11;
  for (let c = 0; c < courses; c++) {
    const yb = -0.08 + c * 0.25;
    for (let i = 0; i < n; i++) {
      const a = ((i + (c % 2) * 0.5) / n) * Math.PI * 2 + rng.float(-0.04, 0.04);
      const sw = (2 * Math.PI * R) / n - 0.03;
      const g = new THREE.BoxGeometry(sw * rng.float(0.9, 1.0), 0.23 + rng.float(-0.02, 0.02), 0.25 + rng.float(-0.02, 0.03));
      const rr = R - 0.1 + rng.float(-0.012, 0.015);
      p.add(vary(g, rng.float(-0.07, 0.07)), M.rock, Math.sin(a) * rr, yb + 0.115, Math.cos(a) * rr, a, rng.float(-0.03, 0.03), rng.float(-0.03, 0.03));
    }
  }
  // flat coping stones on the rim
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.15;
    const sw = (2 * Math.PI * (R - 0.08)) / 9 - 0.02;
    p.add(vary(new THREE.BoxGeometry(sw, 0.1, 0.32), rng.float(0.02, 0.1)), M.rock, Math.sin(a) * (R - 0.1), RIM + 0.0, Math.cos(a) * (R - 0.1), a);
  }
  // posts (about 3 px once scaled) and the cross beam
  const PX = R + 0.06, PH = 1.95;
  for (const s of [-1, 1]) {
    p.cube(M.timber, s * PX - 0.1, ground(s * PX, 0) - 0.1 - g0, -0.1, s * PX + 0.1, PH, 0.1, 0.02);
    p.beam(M.timber, [s * PX, 1.6, -0.05], [s * (PX - 0.32), PH - 0.05, -0.05], 0.08, 0.08, -0.02);
  }
  p.cube(M.timber, -PX - 0.14, PH - 0.02, -0.11, PX + 0.14, PH + 0.14, 0.11, 0.06);
  // roof: one tiled gable
  const pitch = 34 * DEG, run = 0.78, yTop = PH + 0.14 + 0.07 / Math.cos(pitch) + 0.62 * Math.tan(pitch);
  const tk = 1 / WELL_SCALE;
  tiledSlope(p, M.tile, { x0: -PX - 0.18, x1: PX + 0.18, side: 1, yTop, run, pitch, thick: 0.08, rng, seed: 9, tile: 0.44 * tk, course: 0.3 * tk, tt: 0.04 * tk, lichen: 0.3 });
  tiledSlope(p, M.tile, { x0: -PX - 0.18, x1: PX + 0.18, side: -1, yTop, run, pitch, thick: 0.08, rng, seed: 10, dark: -0.02, tile: 0.44 * tk, course: 0.3 * tk, tt: 0.04 * tk, lichen: 0.3 });
  ridgeCap(p, M.tile, { x0: -PX - 0.22, x1: PX + 0.22, y: yTop - 0.01, r: 0.12 * tk, step: 0.44 * tk, rng });
  for (const s of [-1, 1]) {
    p.add(vary(gableEnd(1.24, (yTop - PH - 0.22) * 0.85, 0.06), -0.04), M.wood, s * (PX + 0.02), PH + 0.14, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  // winch roller with rope wound round the middle
  const WY = 1.42;
  p.rod(M.wood, [-PX + 0.08, WY, 0], [PX + 0.2, WY, 0], 0.09, 8, 0.0);
  p.rod(M.rope, [-0.22, WY, 0], [0.22, WY, 0], 0.125, 8, 0.0);
  // the crank (its own pivot: turns about x) on the east side
  const Crank = new Part('well-crank');
  Crank.cube(M.iron, 0.0, -0.035, -0.035, 0.06, 0.36, 0.035);
  Crank.rod(M.iron, [0.02, 0.34, 0], [0.22, 0.34, 0], 0.04, 6);
  out.crank = new THREE.Vector3(PX + 0.2, WY, 0);
  // rope (its own mesh, scaled as the bucket goes down) and the bucket
  const Rope = new Part('well-rope');
  Rope.cube(M.rope, -0.022, -1, -0.022, 0.022, 0, 0.022);
  out.ropeTop = new THREE.Vector3(0.05, WY - 0.12, 0.1);
  const Bucket = new Part('well-bucket');
  Bucket.add(vary(cyl(0.17, 0.14, 0.28, 10), 0.02), M.wood, 0, -0.42, 0);
  for (const y of [-0.38, -0.2]) Bucket.add(vary(cyl(0.175, 0.17, 0.04, 10), -0.2), M.wood, 0, y, 0);
  Bucket.add(vary(new THREE.TorusGeometry(0.17, 0.016, 3, 10, Math.PI), -0.25), M.wood, 0, -0.16, 0);
  Bucket.cube(M.wood, -0.018, -0.0, -0.018, 0.018, 0.0 + 0.02, 0.018, -0.2);
  out.bucketHang = 0.08; // bucket hook below the rope top
  // a wooden bucket on the ground beside the well
  p.add(vary(cyl(0.18, 0.15, 0.32, 10), -0.02), M.wood, 1.2, ground(1.2, 0.5) - g0, 0.5);
  p.add(vary(cyl(0.185, 0.18, 0.04, 10), -0.2), M.wood, 1.2, ground(1.2, 0.5) - g0 + 0.24, 0.5);
  p.add(cyl(0.16, 0.16, 0.01, 10), M.water, 1.2, ground(1.2, 0.5) - g0 + 0.28, 0.5);
  out.part = p;
  out.crankPart = Crank;
  out.ropePart = Rope;
  out.bucketPart = Bucket;
  out.radius = R;
  out.colliders = [{ x: 0, z: 0, r: R + 0.12 }];
  return out;
}

// ---------------------------------------------------------------------------------------------
// cold frame: a sloped wooden box with two glazed lights, one propped open; seedlings in rows

export function buildColdFrame(M, ground, p = new Part('coldframe')) {
  const rng = new Rng(829);
  const W = 1.9, D = 1.0, HB = 0.46, HF = 0.28;
  const hw = W / 2, hd = D / 2;
  const g = (x, z) => ground(x, z);
  // walls
  p.cube(M.greyPlanks, -hw, -0.08, -hd, hw, HB, -hd + 0.06);
  p.cube(M.greyPlanks, -hw, -0.08, hd - 0.06, hw, HF, hd);
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape();
    sh.moveTo(-hd, -0.08);
    sh.lineTo(hd, -0.08);
    sh.lineTo(hd, HF);
    sh.lineTo(-hd, HB);
    sh.lineTo(-hd, -0.08);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: false }).translate(0, 0, -0.03);
    p.add(geo, M.greyPlanks, s * (hw - 0.03), 0, 0, s > 0 ? -Math.PI / 2 : -Math.PI / 2);
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) p.cube(M.grey, sx * hw - 0.05, -0.08, sz * hd - 0.05, sx * hw + 0.05, sz < 0 ? HB + 0.02 : HF + 0.02, sz * hd + 0.05, 0.04);
  // soil and seedlings
  p.cube(M.soil, -hw + 0.06, 0.04, -hd + 0.06, hw - 0.06, 0.1, hd - 0.06);
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 9; i++) {
      const x = -hw + 0.2 + i * ((W - 0.4) / 8) + rng.float(-0.03, 0.03);
      const z = -hd + 0.2 + r * ((D - 0.4) / 3) + rng.float(-0.03, 0.03);
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + rng.float(0, 1);
        const leaf = new THREE.IcosahedronGeometry(0.045, 0).scale(1.3, 0.45, 0.8);
        p.add(vary(leaf, rng.float(-0.12, 0.12)), M.seedling, x + Math.cos(a) * 0.04, 0.12 + rng.float(0.02, 0.07), z + Math.sin(a) * 0.04, a);
      }
    }
  }
  // the two lights (frames + glass); the left one is propped open on a stick
  const slope = Math.atan2(HB - HF, D);
  const light = (x0, x1, open) => {
    p.push(0, HB + 0.02, -hd, 0, slope - open);
    const L = D / Math.cos(slope) + 0.04;
    p.cube(M.cream, x0, 0, 0, x0 + 0.05, 0.05, L, 0.04);
    p.cube(M.cream, x1 - 0.05, 0, 0, x1, 0.05, L, 0.04);
    p.cube(M.cream, x0, 0, 0, x1, 0.05, 0.05, 0.02);
    p.cube(M.cream, x0, 0, L - 0.05, x1, 0.05, L, 0.06);
    p.cube(M.cream, (x0 + x1) / 2 - 0.02, 0.0, 0, (x0 + x1) / 2 + 0.02, 0.04, L, 0.0);
    p.add(new THREE.PlaneGeometry(x1 - x0 - 0.06, L - 0.06).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.03, L / 2), M.pane);
    // a handle on the front edge
    p.cube(M.iron, (x0 + x1) / 2 - 0.06, 0.04, L - 0.03, (x0 + x1) / 2 + 0.06, 0.07, L + 0.03);
    p.pop();
  };
  light(-hw, 0, 0.62);
  light(0, hw, 0);
  // prop stick under the open light
  p.beam(M.wood, [-hw * 0.5, HF - 0.02, hd - 0.12], [-hw * 0.5, HB + 0.62, -0.06], 0.035, 0.035, 0.05);
  // pots with seedlings beside it
  for (const [x, z, s] of [[hw + 0.35, 0.2, 1.0], [hw + 0.42, -0.2, 0.85], [hw + 0.72, 0.05, 0.9]]) {
    const gy = 0;
    p.add(vary(cyl(0.12 * s, 0.09 * s, 0.2 * s, 8), rng.float(-0.05, 0.05)), M.pot, x, gy - 0.02, z);
    p.add(cyl(0.11 * s, 0.11 * s, 0.01, 8), M.soil, x, gy + 0.16 * s, z);
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1;
      p.add(vary(new THREE.IcosahedronGeometry(0.05 * s, 0).scale(1.2, 0.6, 0.9), rng.float(-0.1, 0.1)), M.seedling, x + Math.cos(a) * 0.04, gy + 0.22 * s, z + Math.sin(a) * 0.04, a);
    }
  }
  return { part: p, colliders: [{ x: 0, z: 0, hw: hw + 0.06, hd: hd + 0.06 }] };
}

// ---------------------------------------------------------------------------------------------
// sheep shelter (round C): a field shelter 6.4 m along its open front, so three of the big sheep stand under the
// roof side by side (life spaces them 1.8 m apart) with their heads out towards the usual camera, and the rest
// wait in front of it, in view. Closed end walls of dark vertical boards, a raised plank floor, and a light golden
// thatch on one pitch, low at the front and high at the back, so the roof faces the camera as the warmest light
// mass. The back is open too, towards the paddock, so the flock walks straight in: from the usual camera the floor
// hides that side (the front eave is low enough), so it reads as a three-sided shed. Local frame: +z = the open
// front (camera side, azimuth 45), -z = the paddock side.

export function buildShelter(M, ground) {
  const rng = new Rng(947);
  const p = new Part('shelter');
  const W = 6.4, D = 3.3, FLOOR = 0.2, HF = 2.35, HB = 3.0; // HF: eave at the front, HB: at the back
  const hw = W / 2, hd = D / 2;
  const hAt = (z) => HF + ((HB - HF) * (hd - z)) / D; // wall top at depth z (high at the back)
  // four chunky corner posts, from the ground to the roof line
  for (const [x, z] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) {
    p.cube(M.timber, x - 0.12, ground(x, z) - 0.15, z - 0.12, x + 0.12, hAt(z) + 0.02, z + 0.12, rng.float(-0.02, 0.04));
  }
  // raised plank floor on two sills, a fascia board along both open edges
  for (const z of [-hd + 0.3, hd - 0.3]) p.cube(M.timber, -hw, ground(0, z) - 0.05, z - 0.08, hw, FLOOR - 0.06, z + 0.08, -0.04);
  // the floor boards without seams: through the wide opening a plank pattern read as busy stripes
  p.cube(M.wood, -hw + 0.05, FLOOR - 0.06, -hd + 0.05, hw - 0.05, FLOOR, hd - 0.05, -0.06);
  for (const s of [-1, 1]) p.cube(M.timber, -hw + 0.1, Math.min(ground(-hw, s * hd), ground(hw, s * hd)) - 0.05, s * hd - 0.06, hw - 0.1, FLOOR - 0.01, s * hd + 0.06, -0.02);
  // headers along both long sides, with knee braces at the corners (the front ones frame the opening)
  p.cube(M.timber, -hw - 0.08, HF - 0.2, hd - 0.1, hw + 0.08, HF + 0.02, hd + 0.1, 0.04);
  p.cube(M.timber, -hw - 0.08, HB - 0.2, -hd - 0.1, hw + 0.08, HB + 0.02, -hd + 0.1, 0.02);
  for (const [z, H] of [[hd, HF], [-hd, HB]]) {
    for (const s of [-1, 1]) p.beam(M.timber, [s * (hw - 0.08), H - 0.85, z], [s * (hw - 0.8), H - 0.16, z], 0.12, 0.12, 0.02);
  }
  // end walls: boards up to the roof line (built in side frames), a mid rail outside
  for (const s of [-1, 1]) {
    p.push(s * hw, 0, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2);
    const n = Math.round((D - 0.24) / 0.26);
    for (let i = 0; i < n; i++) {
      const u0 = -hd + 0.12 + ((D - 0.24) * i) / n, u1 = -hd + 0.12 + ((D - 0.24) * (i + 1)) / n - 0.004;
      const zc = s > 0 ? -(u0 + u1) / 2 : (u0 + u1) / 2; // u runs opposite ways on the two sides
      p.cube(M.wood, u0, -0.05, -0.04, u1, hAt(zc) - 0.06, 0.04, rng.float(-0.07, 0.05) + (i % 2 ? -0.03 : 0.03));
    }
    p.pop();
    p.beam(M.timber, [s * (hw + 0.05), 1.15, -hd], [s * (hw + 0.05), 1.15, hd], 0.1, 0.14, 0.02);
  }
  // thatched roof: one thick layer and a top layer, an overhang all round, a rolled ridge at the high back edge
  const pitch = Math.atan2(HB - HF, D);
  const over = 0.45;
  const run = D + over * 2;
  const yHi = HB + 0.04 + over * Math.tan(pitch);
  p.push(0, yHi, -hd - over, 0);
  roofSlope(p, M.thatch, { x0: -hw - 0.42, x1: hw + 0.42, side: 1, yTop: 0.24, run, pitch, thick: 0.24, segX: 7, segZ: 3 });
  roofSlope(p, M.thatch, { x0: -hw - 0.3, x1: hw + 0.3, side: 1, yTop: 0.4, run: run - 0.16, pitch, thick: 0.2, segX: 7, segZ: 3 });
  p.pop();
  p.rod(M.thatch, [-hw - 0.4, yHi + 0.24, -hd - over - 0.02], [hw + 0.4, yHi + 0.24, -hd - over - 0.02], 0.2, 7, 0.08);
  // a ragged fringe of tufts along the low front edge (the camera side)
  const frontY = yHi + 0.24 - run * Math.tan(pitch);
  for (let x = -hw - 0.36; x <= hw + 0.36; x += 0.26) {
    const l = rng.float(0.1, 0.18);
    p.beam(M.thatch, [x + rng.float(-0.04, 0.04), frontY - 0.08, -hd - over + run - 0.08], [x + rng.float(-0.05, 0.05), frontY - 0.08 - l, -hd - over + run + 0.0], 0.22, 0.09, 0.04);
  }
  // inside: a hay rack on the west end wall, loose hay on the floor
  {
    const x0 = -hw + 0.1;
    p.cube(M.wood, x0, 1.0, -1.0, x0 + 0.42, 1.08, 1.0, -0.04);
    for (const z of [-0.95, 0.95]) p.cube(M.timber, x0, 1.0, z - 0.04, x0 + 0.44, 1.5, z + 0.04, 0.0);
    for (let i = 0; i < 6; i++) {
      const z = -0.8 + i * 0.32 + rng.float(-0.04, 0.04);
      p.add(vary(new THREE.IcosahedronGeometry(rng.float(0.2, 0.26), 0).scale(0.8, 0.9, 1.2), rng.float(-0.1, 0.1)), M.hayLoose, x0 + 0.22, 1.26 + rng.float(0, 0.08), z, rng.float(0, 3));
    }
    for (let i = 0; i < 10; i++) {
      const x = rng.float(-2.7, 2.7), z = rng.float(-1.2, 1.0);
      p.add(vary(new THREE.IcosahedronGeometry(rng.float(0.2, 0.32), 0).scale(1.5, 0.3, 1.2), rng.float(-0.12, 0.1)), M.hayLoose, x, FLOOR + 0.02, z, rng.float(0, 3));
    }
  }
  // bales stacked against the east end (in view from the usual camera)
  const bale = (x, z, ry, y = 0) => {
    p.push(x, ground(x, z) + y, z, ry);
    p.cube(M.hay, -0.5, 0, -0.26, 0.5, 0.46, 0.26);
    for (const bx of [-0.22, 0.22]) p.cube(M.rope, bx - 0.025, -0.005, -0.265, bx + 0.025, 0.465, 0.265);
    p.pop();
  };
  bale(hw + 0.42, 0.55, Math.PI / 2 + 0.1);
  bale(hw + 0.42, -0.55, Math.PI / 2 - 0.08);
  bale(hw + 0.45, 0.0, Math.PI / 2, 0.46);
  // water trough along the west end, outside
  const tr = { x: -hw - 0.62, z: 0.3 };
  {
    const g = ground(tr.x, tr.z);
    p.push(tr.x, g, tr.z, Math.PI / 2 + 0.06);
    p.cube(M.grey, -0.75, 0.0, -0.24, 0.75, 0.4, 0.24, 0.0);
    p.cube(M.water, -0.69, 0.33, -0.18, 0.69, 0.35, 0.18);
    for (const s of [-1, 1]) p.cube(M.grey, s * 0.58 - 0.06, -0.1, -0.28, s * 0.58 + 0.06, 0.14, 0.28, -0.06);
    p.pop();
  }
  // places for the flock under the roof (local [x, z]): one row across the opening, 2.3 m apart; life spreads its
  // sheep over this width (three fit) and stands them a little further in, heads out of the front
  const spots = [[-2.3, 0.62], [0, 0.62], [2.3, 0.62]];
  return {
    part: p,
    spots,
    size: { hw, hd, floor: FLOOR, front: HF, back: HB },
    trough: tr,
    colliders: [{ x: -hw, z: 0, hw: 0.14, hd: hd + 0.1 }, { x: hw, z: 0, hw: 0.14, hd: hd + 0.1 }, { x: tr.x, z: tr.z, hw: 0.3, hd: 0.78 }, { x: hw + 0.42, z: 0, hw: 0.32, hd: 1.08 }],
  };
}
