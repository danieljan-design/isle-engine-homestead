import * as THREE from 'three';
import { merge } from '../../engine/geo.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { Rng } from '../../engine/noise.js';
import { frame, fenceColliders } from './props-mat.js';
import { groundFor } from '../../engine/ground.js';
import { nightAmount } from './buildings-kit.js';
import {
  A, at, box, boxC, cyl, cone, blob, vary, tube, beam, pole, bench, barrel, crate, hayBale, sack, flowerPot, stump, axe,
  wheelbarrow, trough, fenceRun, signpost,
} from './props-shapes.js';

// Around the cabin: the woodpile with a lean-to roof, chopping block and axe, the laundry line (cloth
// moves in the wind and is taken in when it rains), the mailbox, the porch bench, barrels, crates, hay,
// sacks, a wheelbarrow, a water trough by the run, flower pots, rustic path fences and signposts.

const TAU = Math.PI * 2;

export function buildYard(ctx, M, R, lanterns, T = {}) {
  const { scene, world, layout: L } = ctx;
  const S = L.SITES;
  const rng = new Rng(17);
  const pools = groundFor(ctx); // soft contact pools under every solid prop (engine/ground.js)
  const b = R.get('farm'); // world space, merged per material with the rest of the farm
  const H = (x, z) => L.height(x, z);
  const anchors = {};

  // ---- woodpile: a stack under a lean-to, log ends facing south (at SITES.woodpile) ----------------
  // Built in the site's own frame (wp is its local origin); the chopping block, barrels and sack
  // stand round it at fixed offsets, so they follow the site.
  const WS = S.woodpile;
  const WF = frame(WS.x, WS.z, -(WS.ry || 0));
  const wb = R.framed('farm', WF.matrix());
  const wp = { x: 0, z: 0, len: 2.3, depth: 0.46 };
  const wy = H(WS.x, WS.z);
  const logs = [];
  {
    const rows = 6, r0 = 0.082;
    for (let row = 0; row < rows; row++) {
      const n = Math.floor(wp.len / (r0 * 2.05)) - (row % 2);
      const span = n * r0 * 2.05;
      for (let i = 0; i < n; i++) {
        const r = r0 * rng.float(0.84, 1.12);
        const x = wp.x - span / 2 + r0 * 1.02 + i * r0 * 2.05 + rng.float(-0.012, 0.012);
        const y = wy + r0 + row * r0 * 1.78 + 0.03;
        logs.push({ x, y, z: wp.z + rng.float(-0.03, 0.03), r, ry: rng.float(-0.04, 0.04), spin: rng.float(0, TAU), light: rng.float(-0.12, 0.1) });
      }
    }
    // a couple of logs lying on the ground in front
    logs.push({ x: wp.x + 0.5, y: wy + 0.08, z: wp.z + 0.55, r: 0.08, ry: 0.5, spin: 1, light: 0.05 });
    logs.push({ x: wp.x - 0.3, y: wy + 0.075, z: wp.z + 0.62, r: 0.075, ry: -0.3, spin: 2, light: -0.05 });
    // frame: posts, a sill, the roof
    for (const sx of [-1, 1]) {
      const x = wp.x + sx * (wp.len / 2 + 0.07);
      wb.add(box(0.1, 1.42, 0.1), M.weathered, at(x, wy - 0.12, wp.z + 0.36));
      wb.add(box(0.1, 1.62, 0.1), M.weathered, at(x, wy - 0.12, wp.z - 0.36));
      wb.add(boxC(0.08, 0.08, 0.82), M.weathered, at(x, wy + 1.24, wp.z, 0, 1, 0.24, 0));
    }
    wb.add(boxC(wp.len + 0.3, 0.07, 0.07), M.weathered, at(wp.x, wy + 1.41, wp.z - 0.36));
    wb.add(boxC(wp.len + 0.3, 0.07, 0.07), M.weathered, at(wp.x, wy + 1.21, wp.z + 0.36));
    for (const z of [-0.18, 0.18]) wb.add(boxC(wp.len + 0.2, 0.06, 0.08), M.post, at(wp.x, wy + 0.02, wp.z + z));
    // roof: five wide planks running down the slope (south), butted tight (no dark gap dots), a little overhang
    const n = 5;
    const rw = (wp.len + 0.6) / n;
    for (let i = 0; i < n; i++) {
      const x = wp.x - (wp.len + 0.6) / 2 + rw * (i + 0.5);
      wb.add(vary(boxC(rw - 0.004, 0.06, 1.25), rng.float(-0.12, 0.0)), M.plank, at(x, wy + 1.36, wp.z + 0.02, 0, 1, 0.22, 0));
    }
    world.addCollider({ x: WS.x, z: WS.z, hw: wp.len / 2 + 0.15, hd: 0.45, ry: WS.ry || 0 });
    pools.add({ x: WS.x, z: WS.z, rx: wp.len / 2 + 0.45, rz: 0.7, ry: -(WS.ry || 0), box: true, lean: 0.25 });
  }
  // logs: bark sides and end-grain caps (rz turns the axis to x, ry then turns it to z)
  for (const l of logs) addLog(wb, M, at(l.x, l.y, l.z, l.ry + Math.PI / 2, 1, 0, Math.PI / 2), l.r, wp.depth * (0.92 + Math.abs(l.light) * 0.4), l.light);
  // chopping block with the axe, split wood and chips
  {
    const [bx, bz] = WF.w(1.85, 0.75);
    const by = H(bx, bz);
    stump(b, M, at(bx, by - 0.03, bz, 0.4), 0.25, 0.44);
    axe(b, M, at(bx + 0.05, by + 0.41, bz + 0.02, 0.6, 1, 0, -0.62));
    world.addCollider({ x: bx, z: bz, r: 0.3 });
    pools.add({ x: bx, z: bz, rx: 0.36, rz: 0.32, lean: 0.12, strength: 0.8 });
    for (let i = 0; i < 3; i++) {
      const a = 0.8 + i * 0.9;
      b.add(vary(box(0.4, 0.09, 0.11), rng.float(-0.06, 0.06)), M.endGrain, at(bx + Math.cos(a) * 0.55, by - 0.01, bz + Math.sin(a) * 0.5, a + 0.6, 1, 0, 0.0));
    }
    for (let i = 0; i < 14; i++) {
      const a = rng.float(0, TAU), r = rng.float(0.3, 0.85);
      b.add(box(0.07, 0.02, 0.04), M.lightWood, at(bx + Math.cos(a) * r, by - 0.005, bz + Math.sin(a) * r * 0.8, rng.float(0, 3)));
    }
    anchors.choppingBlock = { x: bx, y: by + 0.44, z: bz };
  }
  // barrels and a sack by the west end of the woodpile
  for (const [dx, dz, s] of [[-1.75, 0.3, 1], [-2.02, 0.97, 0.92]]) {
    const [x, z] = WF.w(dx, dz);
    const y = H(x, z);
    barrel(b, M, at(x, y - 0.02, z, rng.float(0, 3)), s);
    world.addCollider({ x, z, r: 0.3 * s });
    pools.add({ x, z, rx: 0.4 * s, rz: 0.36 * s, lean: 0.12 });
  }
  {
    const [x, z] = WF.w(-1.4, 1.3);
    sack(b, M, at(x, H(x, z) - 0.02, z, 0.8, 1, 0.08, -0.1), 0.9);
  }

  // ---- crates in front of the porch, an apple crate and pots at its east end -----------------------
  {
    // in front of the porch's west end, clear of its steps (follows the cabin if it moves)
    const pr = ctx.modules?.buildings?.anchors?.porch?.rect;
    const cx = pr ? pr.x0 + 0.55 : -22.4, cz = pr ? pr.z1 + 0.62 : -0.32, cy = H(cx, cz);
    crate(b, M, at(cx, cy - 0.01, cz, 0.06));
    crate(b, M, at(cx + 0.55, cy - 0.01, cz + 0.04, -0.05));
    crate(b, M, at(cx + 0.18, cy + 0.41, cz + 0.01, 0.35), 0.5, 0.4, 0.46, true);
    world.addCollider({ x: cx + 0.28, z: cz, hw: 0.58, hd: 0.3, ry: 0 });
    pools.add({ x: cx + 0.28, z: cz + 0.02, rx: 0.68, rz: 0.36, box: true, lean: 0.18 });
    // the stack's tops (box convention ry, like colliders): two crates on the ground, an open one on them
    anchors.porchCrates = {
      x: cx + 0.28, y: cy, z: cz, top: cy + 0.81,
      crates: [
        { x: cx, z: cz, y: cy + 0.41, hw: 0.26, hd: 0.24, ry: -0.06 },
        { x: cx + 0.55, z: cz + 0.04, y: cy + 0.41, hw: 0.26, hd: 0.24, ry: 0.05 },
        { x: cx + 0.18, z: cz + 0.01, y: cy + 0.77, hw: 0.25, hd: 0.23, ry: -0.35, open: true },
      ],
    };
    const ax = -15.12, az = -1.25, ay = H(ax, az);
    crate(b, M, at(ax, ay - 0.01, az, 0.25), 0.5, 0.34, 0.44, true);
    for (let i = 0; i < 9; i++) b.add(blob(0.055, { detail: 0, seed: i }), M.red, at(ax - 0.15 + (i % 3) * 0.14 + rng.float(-0.02, 0.02), ay + 0.32, az - 0.12 + Math.floor(i / 3) * 0.12 + rng.float(-0.02, 0.02)));
    world.addCollider({ x: ax, z: az, r: 0.32 });
    pools.add({ x: ax, z: az, rx: 0.36, rz: 0.3, ry: -0.25, box: true, lean: 0.12 });
    flowerPot(b, M, at(-15.25, H(-15.25, -0.45), -0.45), 0, 1.1, 3);
    flowerPot(b, M, at(-14.82, H(-14.82, -0.62), -0.62), 1, 0.85, 4);
    flowerPot(b, M, at(-15.0, H(-15.0, -0.12), -0.12), 2, 0.75, 5);
    anchors.appleCrate = { x: ax, y: ay + 0.34, z: az };
  }

  // ---- porch bench (stands on the buildings' porch if there is one) --------------------------------
  {
    // the cabin says where its porch bench goes (against the wall, under the lantern); else SITES.bench
    const pb = ctx.modules?.buildings?.anchors?.porch?.bench;
    const x = pb ? pb.x : S.bench.x, z = pb ? pb.z : S.bench.z;
    const y = pb ? pb.y : world.standHeight(x, z);
    bench(b, M, at(x, y, z, 0));
    world.addCollider({ x, z, hw: 0.66, hd: 0.25, ry: 0 });
    anchors.porchBench = { x, y, z, ry: 0, seats: [[x - 0.33, y + 0.48, z + 0.02], [x + 0.33, y + 0.48, z + 0.02]] };
    // a cushion and a mug on the bench
    b.add(boxC(0.42, 0.06, 0.34), M.red, at(x - 0.35, y + 0.505, z - 0.01, 0.06));
    b.add(cyl(0.04, 0.036, 0.09, 7), M.ceramic, at(x + 0.52, y + 0.48, z + 0.05));
  }

  // ---- mailbox by the main path, door towards the path --------------------------------------------
  {
    const { x, z } = S.mailbox;
    const y = H(x, z);
    const P = at(x, y, z, Math.PI); // local +x -> west, towards the path
    b.add(box(0.1, 1.2, 0.1), M.weathered, A(P, 0, -0.18, 0));
    b.add(beam([0.0, 0.62, 0], [0.0, 0.98, 0.0], 0.06, 0.06), M.weathered, P);
    b.add(box(0.5, 0.04, 0.17), M.weathered, A(P, 0.02, 1.0, 0));
    b.add(box(0.46, 0.13, 0.24), M.sage, A(P, 0.02, 1.04, 0));
    const roof = new THREE.CylinderGeometry(0.12, 0.12, 0.46, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
    b.add(roof, M.sage, A(P, 0.02, 1.17, 0));
    b.add(box(0.025, 0.24, 0.22), M.sage, A(P, 0.255, 1.04, 0));
    b.add(box(0.03, 0.04, 0.04), M.brass, A(P, 0.275, 1.2, 0));
    // flag on the camera side, raised
    b.add(boxC(0.03, 0.26, 0.025), M.red, A(P, -0.1, 1.27, -0.135));
    b.add(boxC(0.13, 0.08, 0.02), M.red, A(P, -0.04, 1.36, -0.135));
    world.addCollider({ x, z, r: 0.16 });
    pools.add({ x, z, rx: 0.24, rz: 0.2, lean: 0.12, strength: 0.6 });
    flowerPot(b, M, at(x + 0.32, y, z + 0.2), 1, 0.8, 9);
    anchors.mailbox = { x, y: y + 1.2, z, door: [x - 0.3, y + 1.1, z], out: [-1, 0] };
  }

  // ---- wheelbarrow near the garden gate, hay and sacks by the coop path, trough by the run ----------
  {
    const x = -19.6, z = 6.6;
    wheelbarrow(b, M, at(x, H(x, z), z, 1.15));
    world.addCollider({ x, z, hw: 0.75, hd: 0.36, ry: Math.atan2(Math.cos(1.15), Math.sin(1.15)) });
    pools.add({ x, z, rx: 0.75, rz: 0.38, ry: 1.15 + Math.PI / 2, box: true, lean: 0.15, strength: 0.8 });
  }
  {
    // the bales sit round SITES.hay (the corner by the coop path), the sacks just east of them
    const HS = S.hay;
    const hx = HS.x - 0.2, hz = HS.z - 0.3, hy = H(hx, hz);
    hayBale(b, M, at(hx, hy - 0.03, hz, 0.3));
    hayBale(b, M, at(hx + 0.38, H(hx + 0.38, hz + 0.62) - 0.03, hz + 0.62, 0.15));
    hayBale(b, M, at(hx + 0.12, hy + 0.41, hz + 0.25, 0.22));
    // pitchfork stuck in the top bale
    const pf = at(hx + 0.2, hy + 0.7, hz + 0.3, 0.9, 1, 0.12, 0.28);
    b.add(box(0.045, 1.25, 0.045), M.handle, pf);
    b.add(boxC(0.2, 0.04, 0.04), M.metal, pf.clone().multiply(at(0, -0.02, 0)));
    for (const dx of [-0.08, 0, 0.08]) b.add(box(0.025, 0.24, 0.025), M.metal, pf.clone().multiply(at(dx, -0.26, 0)));
    for (let i = 0; i < 18; i++) {
      const a = rng.float(0, TAU), r = rng.float(0.5, 1.1);
      b.add(box(0.12, 0.015, 0.025), M.strawFlat, at(hx + 0.2 + Math.cos(a) * r, H(hx, hz) - 0.005, hz + 0.3 + Math.sin(a) * r * 0.8, rng.float(0, 3)));
    }
    world.addCollider({ x: hx + 0.2, z: hz + 0.3, hw: 0.75, hd: 0.55, ry: -0.25 });
    pools.add({ x: hx + 0.2, z: hz + 0.3, rx: 0.7, rz: 0.6, ry: 0.25, box: true, lean: 0.22 });
    pools.add({ x: HS.x + 0.85, z: HS.z + 0.3, rx: 0.42, rz: 0.36, lean: 0.12, strength: 0.8 });
    sack(b, M, at(HS.x + 0.7, H(HS.x + 0.7, HS.z + 0.55) - 0.02, HS.z + 0.55, 1.0), 1.0);
    sack(b, M, at(HS.x + 0.98, H(HS.x + 0.98, HS.z + 0.1) - 0.02, HS.z + 0.1, 2.2, 1, 0.0, 0.1), 0.85);
    world.addCollider({ x: HS.x + 0.85, z: HS.z + 0.3, r: 0.35 });
    anchors.hay = { x: HS.x, y: hy + 0.85, z: HS.z };
  }
  {
    const tx = -25.55, tz = 11.66;
    const ry = -(Math.PI / 2 + (S.run.ry || 0));
    const ty = H(tx, tz);
    const tr = trough(b, M, at(tx, ty - 0.03, tz, ry), 1.4);
    const wm = new THREE.Mesh(tr.water, M.water);
    wm.position.set(tx, ty - 0.03 + tr.waterY, tz);
    wm.rotation.y = ry;
    wm.name = 'props:trough:water';
    scene.add(wm);
    world.addCollider({ x: tx, z: tz, hw: 0.72, hd: 0.28, ry: -ry });
    pools.add({ x: tx, z: tz, rx: 0.82, rz: 0.36, ry, box: true, lean: 0.15, strength: 0.85 });
    bucketNear(b, M, tx + 0.75 * Math.cos(-ry) + 0.25, ty, tz - 0.6);
    anchors.trough = { x: tx, y: ty + 0.38, z: tz };
  }

  // ---- laundry line ---------------------------------------------------------------------------------
  const laundry = buildLaundry(ctx, M, b, rng);

  // ---- rustic fences along paths near the farm ---------------------------------------------------------
  {
    const placed = new Set();
    const along = (name, s0, s1, side, off, step = 1.9) => {
      const p = L.PATHS.find((q) => q.name === name);
      const pts = [];
      for (let s = s0; s <= s1 + 1e-6; s += step) {
        const q = pointAt(p.pts, s);
        const o = p.w + off;
        pts.push([q.x - q.dz * o * side, q.z + q.dx * o * side]);
      }
      return pts;
    };
    const runs = [
      along('main', 24.5, 31.5, 1, 0.75), // west side of the main path, south of the garden
      along('meadow', 2.5, 9.5, -1, 0.7), // north side of the meadow path
      along('well', 9.4, 13.8, 1, 0.75), // south side of the well path before the pond
    ];
    for (const r of runs) {
      const segs = fenceRun(b, M, r, H, { h: 0.86, rails: [0.32, 0.66], rng, placed, mat: M.weatheredFlat });
      fenceColliders(world, segs, T.tops, T.perches);
    }
  }

  // ---- signposts at junctions ------------------------------------------------------------------------
  {
    const spots = [
      { x: -16.7, z: 20.4, dirs: [[-0.1, -1], [1, 0.3], [0.22, 1]] },
      { x: -8.8, z: 3.1, dirs: [[0.46, -0.89], [0.85, 0.53], [-0.93, -0.37]] },
      { x: 4.45, z: -8.9, dirs: [[0.1, -1], [0.83, -0.55], [-0.93, 0.36]] },
      { x: 30.2, z: -1.6, dirs: [[-0.85, -0.5], [0.2, 1], [0.6, -0.8]] },
    ];
    spots.forEach((s, i) => {
      const p = clearOfPaths(L, s.x, s.z, 0.45);
      signpost(b, M, p[0], H(p[0], p[1]), p[1], s.dirs, 31 + i);
      world.addCollider({ x: p[0], z: p[1], r: 0.12 });
      pools.add({ x: p[0], z: p[1], rx: 0.2, rz: 0.18, lean: 0.12, strength: 0.55 });
      T.perches?.push({ x: p[0], y: H(p[0], p[1]) + 1.75, z: p[1], kind: 'sign' });
    });
  }

  // ---- lanterns near the farm (built by props-lights) -------------------------------------------------
  // round C: two, wide apart (the path fork by the mailbox, the main path south of the garden), so a close view
  // holds one or two lamp pools like the reference; the coop has its own small lantern (buildings)
  for (const [x, z, ry] of [[-15.2, 4.6, 0.6], [-13.3, 18.3, 2.6]]) {
    const p = clearOfPaths(L, x, z, 0.5);
    lanterns.push({ kind: 'top', x: p[0], z: p[1], ry });
  }

  return { anchors, laundry, update: laundry.update };
}

/** a log along local y (length len, radius r): bark side plus end-grain caps */
export function addLog(b, M, P, r, len, light = 0, seg = 7) {
  const [side, cap0, cap1] = splitGroups(new THREE.CylinderGeometry(r, r, len, seg, 1, false));
  b.add(side, M.bark, P);
  b.add(vary(merge([cap0, cap1]), light), M.endGrain, P);
}

/** split a grouped indexed geometry (e.g. a closed cylinder: side, top, bottom) into one geometry per group */
function splitGroups(geo) {
  const idx = geo.index.array;
  return geo.groups.map((g) => {
    const ng = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) ng.setAttribute(k, geo.attributes[k]);
    ng.setIndex(Array.from(idx.slice(g.start, g.start + g.count)));
    return ng.toNonIndexed();
  });
}

function bucketNear(b, M, x, y, z) {
  b.add(new THREE.LatheGeometry([[0.0, 0.0], [0.11, 0.0], [0.14, 0.24], [0.15, 0.25], [0.13, 0.25], [0.105, 0.02], [0.0, 0.02]].map(([r, h]) => new THREE.Vector2(r, h)), 10), M.zinc, at(x, y - 0.01, z));
  b.add(tube([new THREE.Vector3(-0.145, 0.24, 0), new THREE.Vector3(-0.1, 0.38, 0.05), new THREE.Vector3(0.1, 0.38, 0.05), new THREE.Vector3(0.145, 0.24, 0)], 0.018, 4), M.metal, at(x, y - 0.01, z, 0.5));
}

/** point and direction at arc length s along a polyline */
export function pointAt(pts, s) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const len = Math.hypot(bx - ax, bz - az);
    if (acc + len >= s || i === pts.length - 2) {
      const t = Math.min(1, Math.max(0, (s - acc) / len));
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / len, dz: (bz - az) / len };
    }
    acc += len;
  }
  return { x: pts[0][0], z: pts[0][1], dx: 1, dz: 0 };
}

/** nudge (x, z) away from the nearest path until it is at least clear metres outside it */
export function clearOfPaths(L, x, z, clear = 0.5) {
  for (let i = 0; i < 12; i++) {
    const p = L.pathAt(x, z);
    const gap = p.d - p.w;
    if (gap >= clear) break;
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
    x += (dx / d) * (clear - gap + 0.02);
    z += (dz / d) * (clear - gap + 0.02);
  }
  return [x, z];
}

// ---- laundry: posts, a sagging rope, pegs, and cloth that swings and ripples in the wind -------------

function buildLaundry(ctx, M, b, rng) {
  const { scene, layout: L, env } = ctx;
  const [ax, az] = L.SITES.laundry.a, [bx, bz] = L.SITES.laundry.b;
  const ya = L.height(ax, az), yb = L.height(bx, bz);
  const HT = 1.92;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  const nx = -uz, nz = ux;
  const ropeY = (s) => {
    const t = s / len;
    return ya + HT + (yb - ya) * t - 0.17 * 4 * t * (1 - t);
  };
  // posts with a cap and a little brace
  for (const [x, z, y, sgn] of [[ax, az, ya, -1], [bx, bz, yb, 1]]) {
    b.add(box(0.1, HT + 0.32, 0.1), M.weathered, at(x, y - 0.25, z, Math.atan2(-uz, ux), 1, 0, sgn * 0.03));
    b.add(cone(0.085, 0.09, 4), M.weathered, at(x + ux * sgn * 0.03, y + HT + 0.07, z + uz * sgn * 0.03, Math.PI / 4));
    b.add(beam([x + ux * sgn * 0.5, y - 0.02, z + uz * sgn * 0.5], [x, y + 0.75, z], 0.06, 0.07), M.weathered);
    ctx.world.addCollider({ x, z, r: 0.12 });
  }
  const ropePts = [];
  for (let i = 0; i <= 14; i++) {
    const s = (i / 14) * len;
    ropePts.push(new THREE.Vector3(ax + ux * s, ropeY(s), az + uz * s));
  }
  b.add(tube(ropePts, 0.022, 4), M.rope);

  // items: [start (m along the line), width, height, material key, kind]
  // [start (m along the line), width, height, cloth: [material, blend], kind]
  const LIN = ['clothA', 0], SAGE = ['clothA', 1], INDIGO = ['clothB', 0], RED = ['clothB', 1];
  const items = [
    [0.35, 0.95, 0.8, LIN, 'sheet'],
    [1.45, 0.5, 0.5, INDIGO, 'shirt'],
    [2.12, 0.11, 0.22, RED, 'sock'],
    [2.3, 0.11, 0.21, RED, 'sock'],
    [2.6, 0.7, 0.5, SAGE, 'towel'],
    [3.45, 0.44, 0.66, INDIGO, 'trousers'],
    [4.05, 0.48, 0.34, LIN, 'pillow'],
  ];
  const byMat = new Map();
  const grid = ([key, blend], ph, s0, s1, h, nxq, nyq, shape) => {
    if (!byMat.has(key)) byMat.set(key, []);
    byMat.get(key).push({ ph, s0, s1, h, nx: nxq, ny: nyq, shape, blend });
  };
  items.forEach(([s0, w, h, key, kind], i) => {
    const ph = i * 1.7 + rng.float(0, 1);
    if (kind === 'shirt') {
      grid(key, ph, s0 + 0.09, s0 + w - 0.09, h, 3, 4, null);
      // sleeves hang from the shoulders
      grid(key, ph, s0, s0 + 0.12, h * 0.55, 1, 2, (u, v) => [-(1 - v) * 0.0 - v * 0.06, 0]);
      grid(key, ph, s0 + w - 0.12, s0 + w, h * 0.55, 1, 2, (u, v) => [v * 0.06, 0]);
    } else if (kind === 'trousers') {
      grid(key, ph, s0, s0 + w * 0.46, h, 1, 4, null);
      grid(key, ph, s0 + w * 0.54, s0 + w, h, 1, 4, null);
      grid(key, ph, s0, s0 + w, 0.14, 2, 1, null);
    } else grid(key, ph, s0, s0 + w, h, Math.max(1, Math.round(w / 0.16)), Math.max(2, Math.round(h / 0.15)), null);
    // two pegs per item
    for (const s of kind === 'sock' ? [s0 + w / 2] : [s0 + 0.05, s0 + w - 0.05]) b.add(boxC(0.035, 0.08, 0.035), M.lightWood, at(ax + ux * s, ropeY(s) - 0.01, az + uz * s, Math.atan2(-uz, ux)));
  });

  // build one dynamic mesh per cloth material
  const meshes = [];
  for (const [key, panels] of byMat) {
    const rest = []; // per vertex: s, d, ph, v
    const blends = [];
    let curBlend = 0;
    const tri = (a, c, d) => {
      rest.push(...a, ...c, ...d);
      blends.push(curBlend, curBlend, curBlend);
    };
    for (const p of panels) {
      curBlend = p.blend;
      const V = (i, j) => {
        const u = i / p.nx, v = j / p.ny;
        let s = p.s0 + (p.s1 - p.s0) * u;
        const extra = p.shape ? p.shape(u, v) : [0, 0];
        s += extra[0];
        // a slightly ragged hem: lower edge varies
        const d = p.h * v * (1 + (v === 1 ? Math.sin(s * 23.1) * 0.04 : 0)) + 0.01;
        return [s, d, p.ph, v];
      };
      for (let j = 0; j < p.ny; j++) for (let i = 0; i < p.nx; i++) {
        const a = V(i, j), c = V(i + 1, j), d = V(i + 1, j + 1), e = V(i, j + 1);
        tri(a, e, c);
        tri(c, e, d);
      }
    }
    const n = rest.length / 4;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = 0.5;
      col[i * 3 + 1] = blends[i];
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(g, M[key]);
    mesh.name = `props:laundry:${key}`;
    mesh.layers.enable(LAYER_SHADOW);
    scene.add(mesh);
    meshes.push({ mesh, g, pos, rest: new Float32Array(rest), n });
  }

  const pose = (t, wind, str) => {
    const perp = wind.x * nx + wind.y * nz;
    const swing0 = Math.max(-0.75, Math.min(0.75, perp * str * 1.1));
    for (const m of meshes) {
      const R = m.rest, P = m.pos;
      for (let i = 0; i < m.n; i++) {
        const s = R[i * 4], d = R[i * 4 + 1], ph = R[i * 4 + 2], v = R[i * 4 + 3];
        const th = swing0 + (Math.sin(t * 1.5 + ph + s * 0.7) * 0.13 + Math.sin(t * 2.7 + ph * 1.7 + s * 1.9) * 0.05) * (0.35 + str);
        const rip = Math.sin(t * 4.4 - s * 6.5 + ph) * 0.035 * v * (0.25 + str);
        const off = d * Math.sin(th) + rip;
        P[i * 3] = ax + ux * s + nx * off;
        P[i * 3 + 1] = ropeY(s) - d * Math.cos(th) + Math.abs(rip) * 0.3;
        P[i * 3 + 2] = az + uz * s + nz * off;
      }
      m.g.attributes.position.needsUpdate = true;
      m.g.computeVertexNormals();
    }
  };
  pose(0, { x: 0.8, y: 0.6 }, 0.3);
  for (const m of meshes) {
    m.g.computeBoundingSphere();
    m.g.boundingSphere.radius += 1.0;
  }
  let shown = true;
  // round C: at night the washing falls about two tones (like the cabin's plaster), so the sheets no longer
  // stay the palest thing in a moonlit frame; lamp light still lifts them
  const nightCloth = meshes.map((m) => m.mesh.material).filter((m, i, a) => m?.uniforms?.uLift && a.indexOf(m) === i)
    .map((m) => ({ m, lift: m.uniforms.uLift.value, drop: m === M.clothA ? 0.36 : 0.2 }));
  const api = {
    meshes: meshes.map((m) => m.mesh),
    far: false,
    update(dt, envIn, t) {
      const e = envIn || env;
      const night = nightAmount(e.hour);
      for (const c of nightCloth) c.m.uniforms.uLift.value = c.lift - c.drop * night;
      // the washing is taken in when it rains or snows (and not drawn when zoomed far out)
      const wet = (e.weights.rain || 0) + (e.weights.storm || 0) + (e.weights.snow || 0);
      const vis = wet < 0.5 && !api.far;
      if (vis !== shown) {
        shown = vis;
        for (const m of meshes) m.mesh.visible = vis;
      }
      if (vis) pose(e.time, e.wind, e.windStrength);
    },
  };
  return api;
}
