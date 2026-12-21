import * as THREE from 'three';
import { Rng, vnoise } from '../../engine/noise.js';
import { frame, segCollider, fenceColliders, PBuilder } from './props-mat.js';
import { groundFor } from '../../engine/ground.js';
import {
  A, at, box, boxC, cyl, cone, blob, rock, vary, tube, beam, pole, bench, teapot, cup, basket, cairn, fenceRun, gateLeaf, gatePost, flowerPot,
} from './props-shapes.js';

// Out on the island: the swing under the big oak and a picnic on the oak hill, the bench and lantern at
// the south lookout, the cairn and brass telescope on the summit, and the paddock fence round the sheep
// meadow (with open gates where the paths come in).

const TAU = Math.PI * 2;

// ---- swing ----------------------------------------------------------------------------------------------

export function buildSwing(ctx, M) {
  const { scene, layout: L, modules } = ctx;
  const S = L.SITES.swing, O = L.SITES.oak;
  const gy = L.height(S.x, S.z);
  let top = { x: S.x, y: gy + 4.8, z: S.z };
  let dir = [S.x - O.x, S.z - O.z];
  const fb = modules?.flora?.oakBranch;
  if (fb && Number.isFinite(fb.x) && Number.isFinite(fb.y) && Number.isFinite(fb.z)) {
    top = { x: fb.x, y: fb.y, z: fb.z };
    if (Array.isArray(fb.dir)) dir = [fb.dir[0], fb.dir[1]];
  }
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  dir = [dir[0] / dl, dir[1] / dl];
  // Round F (size family): a chunky seat that reads at the play zoom (ppu 12). The seat runs along the branch, so it
  // shows broadside when the limb runs across the view (SITES.swing sits ENE of the oak since round F: screen right at
  // azimuth 45). Seat 0.9 x 0.36 m: its lit top plank (light wood) is about 2 art px deep at ppu 12, over a dark
  // front rail; ropes 8.5 cm (about 1 px); its own ground pool follows the seat as it swings.
  const W = 0.9, D = 0.36, T = 0.075, half = 0.36;
  // the seat hangs about half a metre over the highest ground under its two ends
  const ground = Math.max(L.height(top.x, top.z), L.height(top.x + dir[0] * half, top.z + dir[1] * half), L.height(top.x - dir[0] * half, top.z - dir[1] * half));
  const seatY = ground + 0.52;
  const ropeLen = Math.max(1.2, top.y - seatY);
  // pivot on the branch; local x runs along the branch, the swing moves in local y-z
  const pivot = new THREE.Group();
  pivot.name = 'props:swing';
  pivot.position.set(top.x, top.y, top.z);
  pivot.rotation.y = Math.atan2(-dir[1], dir[0]);
  scene.add(pivot);
  const arm = new THREE.Group();
  pivot.add(arm);
  const b = new PBuilder();
  for (const x of [-half, half]) {
    b.add(box(0.085, ropeLen + 0.06, 0.085), M.rope, at(x, -ropeLen, 0));
    b.add(new THREE.TorusGeometry(0.1, 0.04, 4, 8).rotateY(Math.PI / 2), M.rope, at(x, 0.07, 0)); // loop round the branch
    b.add(box(0.12, 0.085, 0.12), M.rope, at(x, -ropeLen, 0)); // knot on the seat
  }
  b.add(vary(boxC(W, T, D), 0.12), M.endGrain, at(0, -ropeLen - T / 2, 0)); // the lit top plank (light wood)
  for (const z of [D / 2 - 0.05, -(D / 2 - 0.05)]) b.add(boxC(W - 0.12, 0.055, 0.065), M.post, at(0, -ropeLen - T - 0.027, z));
  arm.add(b.build({ name: 'props:swing:seat' }));
  // the worn patch of ground under the swing is the terrain's (at SITES.swing); this soft pool is the seat's own
  const ry = pivot.rotation.y, sy = Math.sin(ry), cy = Math.cos(ry);
  const pool = groundFor(ctx).add({ x: top.x, z: top.z, rx: W * 0.6, rz: D * 0.95, ry, lean: 0.1, strength: 0.7 });
  const fwd = [-dir[1], dir[0]]; // perpendicular to the branch, the way the seat faces
  // give it a push: the swing goes high and settles back over a few seconds
  let push = 0;
  ctx.world.addInteractable({
    id: 'props.swing', pos: [top.x, seatY, top.z], r: 0.8, label: 'Push the swing', icon: 'hand',
    onInteract(actor, world) {
      push = 1;
      world.emit('props', { id: 'swing', push: true, actor });
    },
  });
  const om = Math.sqrt(9.8 / ropeLen);
  return {
    seat: { x: top.x, y: seatY, z: top.z, face: Math.atan2(fwd[0], fwd[1]), hang: top },
    pivot,
    update(dt, e) {
      push *= Math.exp(-dt / 7);
      const w = 0.03 + 0.09 * e.windStrength + 0.42 * push;
      const th = Math.sin(e.time * om) * w + Math.sin(e.time * om * 0.5 + 1.3) * (0.03 + 0.09 * e.windStrength) * 0.3;
      arm.rotation.x = th;
      // the pool stays under the seat (pivot-local z = -ropeLen sin th), fainter as the seat swings up
      const zl = -ropeLen * Math.sin(th);
      pool.move(top.x + zl * sy, top.z + zl * cy, ry, undefined, 0.7 * (1 - 0.35 * Math.abs(Math.sin(th))));
    },
  };
}

// ---- picnic ---------------------------------------------------------------------------------------------

export function buildPicnic(ctx, M, R) {
  const { scene, world, layout: L } = ctx;
  const P = L.SITES.picnic;
  const F = frame(P.x, P.z, 0.38);
  const b = R.framed('east', F.matrix());
  const nx = 8, nz = 6, cs = 0.22;
  const W = nx * cs, D = nz * cs;
  const yAt = (lx, lz) => {
    const [x, z] = F.w(lx, lz);
    return L.height(x, z) + 0.028;
  };
  // gingham: alternating squares, each following the ground
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x0 = -W / 2 + i * cs, z0 = -D / 2 + j * cs;
    const q = new THREE.BufferGeometry();
    const p = [[x0, z0], [x0 + cs, z0], [x0 + cs, z0 + cs], [x0, z0 + cs]].map(([x, z]) => [x, yAt(x, z) + (i === 0 || j === 0 || i === nx - 1 || j === nz - 1 ? 0.004 : 0), z]);
    q.setAttribute('position', new THREE.Float32BufferAttribute([...p[0], ...p[3], ...p[2], ...p[0], ...p[2], ...p[1]], 3));
    q.computeVertexNormals();
    const k = (i + j) % 2;
    b.add(q, k ? M.checkRed : M.checkCream);
  }
  // a fold-over at one corner gives the blanket a little thickness
  b.add(boxC(0.5, 0.025, 0.2), M.checkCream, at(W / 2 - 0.3, yAt(W / 2 - 0.3, D / 2 - 0.08) + 0.01, D / 2 - 0.08, 0.1));
  const on = (lx, lz) => yAt(lx, lz) + 0.005;
  basket(b, M, at(0.5, on(0.5, -0.32), -0.32, 0.25));
  teapot(b, M, at(-0.3, on(-0.3, 0.05), 0.05, 0.6));
  cup(b, M, at(-0.02, on(-0.02, 0.32), 0.32));
  cup(b, M, at(-0.55, on(-0.55, -0.22), -0.22));
  b.add(cyl(0.13, 0.11, 0.02, 10), M.ceramic, at(0.12, on(0.12, 0.25), 0.25));
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1;
    b.add(blob(0.048, { detail: 0, seed: 40 + i }), M.red, at(0.12 + Math.cos(a) * 0.05, on(0.12, 0.25) + 0.06, 0.25 + Math.sin(a) * 0.05));
  }
  b.add(box(0.03, 0.03, 0.01), M.leaf, at(0.12, on(0.12, 0.25) + 0.11, 0.25));
  // a book left open, and a sun hat
  b.add(boxC(0.22, 0.03, 0.16), M.linen, at(-0.42, on(-0.42, 0.4) + 0.01, 0.4, 0.4));
  b.add(boxC(0.02, 0.035, 0.16), M.red, at(-0.42, on(-0.42, 0.4) + 0.015, 0.4, 0.4));
  const hat = at(0.68, on(0.68, 0.32) + 0.01, 0.32, 0.2, 1, 0.08, 0);
  b.add(cyl(0.2, 0.2, 0.02, 12), M.strawFlat, hat);
  b.add(cyl(0.1, 0.11, 0.09, 10), M.straw, hat.clone().multiply(at(0, 0.01, 0)));
  b.add(cyl(0.112, 0.112, 0.025, 10), M.indigo, hat.clone().multiply(at(0, 0.02, 0)));
  const [cx, cz] = F.w(0, 0);
  return { x: cx, y: L.height(cx, cz), z: cz, ry: -F.theta, seats: [F.w(-0.45, 0.25), F.w(0.35, 0.3)].map(([x, z]) => ({ x, y: L.height(x, z) + 0.03, z })) };
}

// ---- south lookout ---------------------------------------------------------------------------------------

export function buildLookout(ctx, M, R, lanterns) {
  const { scene, world, layout: L } = ctx;
  const S = L.SITES.southLookout;
  // face the rim: walk down the edge-distance slope
  const e = 0.5;
  let gx = L.edgeDist(S.x + e, S.z) - L.edgeDist(S.x - e, S.z);
  let gz = L.edgeDist(S.x, S.z + e) - L.edgeDist(S.x, S.z - e);
  const gl = Math.hypot(gx, gz) || 1;
  const face = [-gx / gl, -gz / gl];
  const ry = Math.atan2(face[0], face[1]);
  const y = L.height(S.x, S.z);
  const b = R.get('south');
  bench(b, M, at(S.x, y - 0.02, S.z, ry), 1.45);
  world.addCollider({ x: S.x, z: S.z, hw: 0.75, hd: 0.26, ry: -ry });
  groundFor(ctx).add({ x: S.x, z: S.z, rx: 0.85, rz: 0.34, ry, box: true, lean: 0.15, strength: 0.75 });
  // a little lantern to the east of the bench and a flower pot to the west
  const c = Math.cos(ry), s = Math.sin(ry);
  const side = (o, back) => [S.x + c * o + s * back, S.z - s * o + c * back];
  const [lx, lz] = side(1.15, -0.15);
  lanterns.push({ kind: 'top', x: lx, z: lz, ry: ry + 0.3 });
  const [px, pz] = side(-1.05, -0.05);
  flowerPot(b, M, at(px, L.height(px, pz), pz, 0), 0, 1.15, 21);
  const [qx, qz] = side(-1.3, 0.3);
  flowerPot(b, M, at(qx, L.height(qx, qz), qz, 0), 2, 0.8, 22);
  const seats = [-0.36, 0.36].map((o) => {
    const [x, z] = side(o, 0.02);
    return { x, y: y + 0.46, z, face: ry };
  });
  return { bench: { x: S.x, y, z: S.z, ry, seats }, lantern: { x: lx, z: lz } };
}

// ---- summit ----------------------------------------------------------------------------------------------

export function buildSummit(ctx, M, R) {
  const { scene, world, layout: L } = ctx;
  const S = L.SITES.summit;
  const b = R.get('north');
  const cx = S.x - 0.85, cz = S.z - 0.55;
  cairn(b, M, at(cx, L.height(cx, cz) - 0.06, cz), 7);
  world.addCollider({ x: cx, z: cz, r: 0.5 });
  groundFor(ctx).add({ x: cx, z: cz, rx: 0.62, rz: 0.55, lean: 0.2 });
  // brass telescope on a wooden tripod, looking out to the north-east
  const tx = S.x + 0.95, tz = S.z + 0.5, ty = L.height(tx, tz);
  const look = [0.62, -0.78];
  const yaw = Math.atan2(look[0], look[1]);
  const T = at(tx, ty, tz, yaw);
  const headY = 1.12;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    b.add(beam([Math.cos(a) * 0.48, -0.05, Math.sin(a) * 0.48], [Math.cos(a) * 0.05, headY, Math.sin(a) * 0.05], 0.05, 0.05), M.lightWood, T);
  }
  b.add(cyl(0.065, 0.075, 0.09, 8), M.brass, A(T, 0, headY - 0.02, 0));
  b.add(box(0.05, 0.12, 0.05), M.metal, A(T, 0, headY + 0.05, 0));
  const tube0 = A(T, 0, headY + 0.17, 0, 0, 1, -0.2, 0);
  b.add(new THREE.CylinderGeometry(0.062, 0.046, 0.92, 10).rotateX(Math.PI / 2), M.brass, tube0);
  for (const z of [-0.18, 0.2]) b.add(new THREE.CylinderGeometry(0.068, 0.068, 0.035, 10).rotateX(Math.PI / 2), M.brass, tube0.clone().multiply(at(0, 0, z)));
  b.add(new THREE.CylinderGeometry(0.072, 0.068, 0.1, 10).rotateX(Math.PI / 2), M.metal, tube0.clone().multiply(at(0, 0, 0.48)));
  b.add(new THREE.CylinderGeometry(0.024, 0.03, 0.13, 7).rotateX(Math.PI / 2), M.metal, tube0.clone().multiply(at(0, 0, -0.52)));
  world.addCollider({ x: tx, z: tz, r: 0.42 });
  groundFor(ctx).add({ x: tx, z: tz, rx: 0.5, rz: 0.45, lean: 0.25, strength: 0.6 });
  // a few flat stones around, and a small stone bench slab
  const rng = new Rng(97);
  for (let i = 0; i < 6; i++) {
    const a = rng.float(0, TAU), r = rng.float(1.6, 2.8);
    const x = S.x + Math.cos(a) * r, z = S.z + Math.sin(a) * r;
    b.add(rock(rng.float(0.14, 0.26), 900 + i, 0.5), M.stone, at(x, L.height(x, z) - 0.04, z, a));
  }
  const eye = new THREE.Vector3(0, headY + 0.17, -0.58).applyMatrix4(T);
  return {
    telescope: { x: tx, y: ty, z: tz, eye: [eye.x, eye.y, eye.z], dir: look, stand: [tx - look[0] * 0.9, tz - look[1] * 0.9] },
    cairn: { x: cx, y: L.height(cx, cz) + 1.2, z: cz },
  };
}

// ---- sheep meadow paddock -----------------------------------------------------------------------------

export function buildPaddock(ctx, M, R, T = {}) {
  const { scene, world, layout: L } = ctx;
  const S = L.SITES.sheep, SH = L.SITES.shelter;
  const rng = new Rng(101);
  const b = R.get('east');
  const thS = Math.atan2(SH.z - S.z, SH.x - S.x);
  const radius = (a) => {
    let d = Math.abs(((a - thS + Math.PI * 3) % TAU) - Math.PI);
    return 13.4 + 2.3 * Math.exp(-((d / 0.7) ** 2)) + (vnoise(Math.cos(a) * 1.6 + 3, Math.sin(a) * 1.6, 5) - 0.5) * 1.0;
  };
  // trees from the flora module (the fence steps round their trunks)
  const trees = (ctx.modules?.flora?.trees || []).filter((t) => Number.isFinite(t.x) && Math.hypot(t.x - S.x, t.z - S.z) < 22);
  const nearTree = (x, z, r) => trees.some((t) => Math.hypot(t.x - x, t.z - z) < r);
  const N = 42;
  let pts = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    let r = radius(a);
    let x = S.x + Math.cos(a) * r, z = S.z + Math.sin(a) * r;
    // keep inside the island, out of the river and clear of tree trunks
    for (let k = 0; k < 8 && (L.edgeDist(x, z) < 1.6 || L.waterDepthAt(x, z) > 0 || nearTree(x, z, 1.0)); k++) {
      r -= 0.6;
      x = S.x + Math.cos(a) * r;
      z = S.z + Math.sin(a) * r;
    }
    pts.push([x, z]);
  }
  pts.push(pts[0]);
  const segNearTree = (i) => {
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    for (let t = 0; t <= 1.001; t += 0.125) if (nearTree(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, 0.55)) return true;
    return false;
  };
  // segments the paths cross become gates
  const crosses = (i) => {
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    for (let t = 0; t <= 1.001; t += 0.1) {
      const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      const p = L.pathAt(x, z);
      if (p.d < p.w + 0.15) return true;
    }
    return false;
  };
  const gap = pts.slice(0, -1).map((_, i) => crosses(i));
  const segs = fenceRun(b, M, pts, L.height, { h: 0.95, rails: [0.36, 0.72], rng, mat: M.weatheredFlat, gapAt: (i) => gap[i] || segNearTree(i), placed: new Set() });
  fenceColliders(world, segs, T.tops, T.perches);
  // gates: merge runs of crossing segments, posts at both ends, two leaves swung inward
  const gates = [];
  for (let i = 0; i < gap.length; i++) {
    if (!gap[i] || (i > 0 && gap[i - 1])) continue;
    let j = i;
    while (j + 1 < gap.length && gap[j + 1]) j++;
    const [x1, z1] = pts[i], [x2, z2] = pts[j + 1];
    gates.push([x1, z1, x2, z2]);
  }
  for (const [x1, z1, x2, z2] of gates) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
    // inward normal
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    let nx = -uz, nz = ux;
    if ((S.x - mx) * nx + (S.z - mz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    for (const [x, z] of [[x1, z1], [x2, z2]]) {
      gatePost(b, M, at(x, L.height(x, z), z, Math.atan2(-uz, ux)), 1.15);
      world.addCollider({ x, z, r: 0.12 });
      T.perches?.push({ x, y: L.height(x, z) + 1.23, z, kind: 'gatepost' });
    }
    const w = len / 2 - 0.1;
    const base = Math.atan2(-uz, ux);
    const open = 1.15;
    // each leaf swings from the fence line towards the inside of the paddock
    const leaf = (x, z, yaw0, dirSign) => {
      for (const t of [open, -open]) {
        const yaw = yaw0 + dirSign * t;
        const fx = Math.cos(yaw), fz = -Math.sin(yaw);
        if (fx * nx + fz * nz > 0.2) {
          gateLeaf(b, M, at(x, L.height(x, z) + 0.02, z, yaw), w);
          // the open leaf is solid, and its top rail is a walkable strip (gateLeaf: top rail face at 0.84)
          const top = L.height(x, z) + 0.02 + 0.8375;
          const c = segCollider(world, x, z, x + fx * w, z + fz * w, 0.05);
          if (c) c.top = top;
          T.tops?.seg(x, z, top, x + fx * w, z + fz * w, top, 0.035);
          return;
        }
      }
    };
    leaf(x1 + ux * 0.09, z1 + uz * 0.09, base, 1);
    leaf(x2 - ux * 0.09, z2 - uz * 0.09, base + Math.PI, 1);
  }
  return { gates: gates.map(([x1, z1, x2, z2]) => ({ x: (x1 + x2) / 2, z: (z1 + z2) / 2 })), ring: pts };
}
