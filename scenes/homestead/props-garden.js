import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { frame, proto, segCollider, fenceColliders, PBuilder } from './props-mat.js';
import { groundFor } from '../../engine/ground.js';
import { A, box, boxC, cyl, cone, blob, vary, at, beam, pole, lathe, fenceRun, gateLeaf, gatePost, wateringCan, litTop } from './props-shapes.js';

// The vegetable garden at SITES.garden: a low fence with two open gates where the main path runs through,
// six raised beds east of the path and a herb bed west of it (flora plants sunflowers outside the fence), a scarecrow
// in the cross walk, a tool rack, sacks, a compost bin and a watering can. Crops change with the season.

const BED_W = 2.1; // along local x
const BED_D = 1.25; // along local z
const BED_H = 0.55; // side height: solid 6-7 art px boxes at the play zoom (round B)
const SOIL = 0.47; // soil top above the bed's base

export function buildGarden(ctx, M, R, T = {}) {
  const { scene, world, layout: L } = ctx;
  const G = L.SITES.garden;
  const F = frame(G.x, G.z, -(G.ry || 0)); // the layout's rect convention
  const root = F.group('props:garden');
  scene.add(root);
  const ground = (lx, lz) => {
    const [x, z] = F.w(lx, lz);
    return L.height(x, z);
  };
  const rng = new Rng(41);
  const pools = groundFor(ctx);
  const b = R.framed('farm', F.matrix()); // static parts merge into the farm region
  const hw = G.w / 2, hd = G.d / 2;

  // ---- where the main path crosses the fence (local x interval on a fence line) -------------------
  const pathSpan = (lz) => {
    let lo = null, hi = null;
    for (let lx = -hw; lx <= hw; lx += 0.05) {
      const [x, z] = F.w(lx, lz);
      const p = L.pathAt(x, z);
      if (p.d < p.w - 0.05) {
        if (lo === null) lo = lx;
        hi = lx;
      }
    }
    return lo === null ? null : [lo, hi];
  };
  const north = pathSpan(-hd) || [-3.2, -1.1];
  const south = pathSpan(hd) || [-2.1, 0.1];
  const gateN = [north[0] - 0.05, north[1] + 0.05];
  const gateS = [south[0] - 0.05, south[1] + 0.05];

  // ---- fence ---------------------------------------------------------------------------------------
  const sidePts = (x0, z0, x1, z1, step = 1.25) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / step));
    const out = [];
    for (let i = 0; i <= n; i++) out.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
    return out;
  };
  const fopts = { h: 0.8, rails: [0.32, 0.64], postW: 0.22, rng, placed: new Set() };
  const runs = [
    sidePts(-hw, -hd, gateN[0], -hd),
    sidePts(gateN[1], -hd, hw, -hd),
    sidePts(hw, -hd, hw, hd),
    sidePts(hw, hd, gateS[1], hd),
    sidePts(gateS[0], hd, -hw, hd),
    sidePts(-hw, hd, -hw, -hd),
  ];
  for (const r of runs) if (r.length > 1) fenceColliders(world, fenceRun(b, M, r, ground, fopts), T.tops, T.perches, F.w);
  // gates: two leaves each, swung open into the garden
  const gate = (span, lz, inward) => {
    const [g0, g1] = span;
    const y0 = ground(g0, lz), y1 = ground(g1, lz);
    gatePost(b, M, at(g0, y0, lz));
    gatePost(b, M, at(g1, y1, lz));
    const w = (g1 - g0) / 2 - 0.1;
    const open = 1.25;
    gateLeaf(b, M, at(g0 + 0.08, y0 + 0.02, lz, -inward * open), w);
    gateLeaf(b, M, at(g1 - 0.08, y1 + 0.02, lz, Math.PI + inward * open), w);
    for (const [g, gy] of [[g0, y0], [g1, y1]]) {
      const [x, z] = F.w(g, lz);
      world.addCollider({ x, z, r: 0.12 });
      T.perches?.push({ x, y: gy + 1.16, z, kind: 'gatepost' });
    }
    // each open leaf is solid, and its top rail is a walkable strip (gateLeaf: top rail face at 0.84)
    for (const [hx, hy, yaw] of [[g0 + 0.08, y0, -inward * open], [g1 - 0.08, y1, Math.PI + inward * open]]) {
      const [ax, az] = F.w(hx, lz), [bx, bz] = F.w(hx + Math.cos(yaw) * w, lz - Math.sin(yaw) * w);
      const top = hy + 0.02 + 0.8375;
      const c = segCollider(world, ax, az, bx, bz, 0.05);
      if (c) c.top = top;
      T.tops?.seg(ax, az, top, bx, bz, top, 0.035);
    }
  };
  gate(gateN, -hd, 1);
  gate(gateS, hd, -1);

  // ---- beds ----------------------------------------------------------------------------------------
  const scare = F.l(L.SITES.scarecrow.x, L.SITES.scarecrow.z);
  const walkZ = scare[1];
  const rowZ = [walkZ - 1.1 - BED_D * 1.5, walkZ - 0.6 - BED_D / 2, walkZ + 0.6 + BED_D / 2];
  const colX = [0.45 + BED_W / 2, 0.45 + BED_W * 1.5 + 0.5];
  const beds = [];
  for (const z of rowZ) for (const x of colX) beds.push({ x, z, w: BED_W, d: BED_D });
  // herb bed west of the path
  beds.push({ x: -hw + 0.3 + 0.52, z: 0.75, w: 1.05, d: 3.4, herbs: true });

  for (const bd of beds) {
    let y0 = Infinity;
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) y0 = Math.min(y0, ground(bd.x + (cx * bd.w) / 2, bd.z + (cz * bd.d) / 2));
    bd.y0 = y0 - 0.02;
    bd.soilY = bd.y0 + SOIL;
    addBed(b, M, bd);
    const [x, z] = F.w(bd.x, bd.z);
    world.addCollider({ x, z, hw: bd.w / 2 + 0.04, hd: bd.d / 2 + 0.04, ry: -F.theta });
    pools.add({ x, z, rx: bd.w / 2 + 0.18, rz: bd.d / 2 + 0.16, ry: F.theta, box: true, lean: 0.2, strength: 0.75 });
  }

  // static supports at the back row: bean teepees (bed 0) and tomato stakes (bed 1)
  const tomatoBed = beds[1];
  const tomatoPts = rowPts(tomatoBed, 2, 4, 0.36);
  for (const p of tomatoPts) b.add(box(0.06, 1.0, 0.06), M.handle, at(p[0], p[1] - 0.1, p[2], rng.float(0, 1), 1, rng.float(-0.04, 0.04), rng.float(-0.04, 0.04)));
  const beanBed = beds[0];
  const teepees = [-0.55, 0.55].map((dx) => ({ x: beanBed.x + dx, z: beanBed.z, y: beanBed.soilY }));
  const beanPoles = [];
  for (const t of teepees) {
    const top = [t.x, t.y + 1.65, t.z];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const foot = [t.x + Math.cos(a) * 0.36, t.y - 0.05, t.z + Math.sin(a) * 0.32];
      b.add(pole(foot, [top[0] + Math.cos(a) * 0.06, top[1] + 0.12, top[2] + Math.sin(a) * 0.06], 0.026, 4), M.handle);
      beanPoles.push([foot, top]);
    }
    b.add(cyl(0.05, 0.05, 0.06, 6), M.rope, at(top[0], top[1] - 0.04, top[2]));
  }

  // ---- scarecrow -----------------------------------------------------------------------------------
  const sy = ground(scare[0], scare[1]);
  addScarecrow(b, M, at(scare[0], sy, scare[1], Math.PI / 4 - F.theta));
  {
    const [x, z] = F.w(scare[0], scare[1]);
    world.addCollider({ x, z, r: 0.22 });
  }

  // ---- tools, sacks, compost, watering can ---------------------------------------------------------
  const rack = { x: -hw + 0.22, z: -hd + 1.05 };
  addToolRack(b, M, at(rack.x, ground(rack.x, rack.z), rack.z, Math.PI / 2));
  {
    const [x, z] = F.w(rack.x, rack.z);
    world.addCollider({ x, z, hw: 0.15, hd: 0.55, ry: -F.theta });
  }
  const compost = { x: -hw + 0.62, z: hd - 0.55 };
  addCompost(b, M, at(compost.x, ground(compost.x, compost.z) - 0.02, compost.z));
  {
    const [x, z] = F.w(compost.x, compost.z);
    world.addCollider({ x, z, hw: 0.45, hd: 0.4, ry: -F.theta });
    pools.add({ x, z, rx: 0.6, rz: 0.52, ry: F.theta, box: true, lean: 0.15, strength: 0.8 });
  }
  const can = { x: -hw + 1.65, z: 1.25 };
  wateringCan(b, M, at(can.x, ground(can.x, can.z) - 0.01, can.z, 2.4));
  {
    const [x, z] = F.w(scare[0], scare[1]);
    pools.add({ x, z, rx: 0.3, rz: 0.24, lean: 0.2, strength: 0.7 });
  }


  // ---- crops per season -------------------------------------------------------------------------------
  const P = cropProtos(M);
  const seasons = [0, 1, 2, 3].map((s) => {
    const g = new THREE.Group();
    g.name = `props:garden:season${s}`;
    g.visible = false;
    root.add(g);
    return g;
  });
  // every crop of a season merges into one mesh per material (static, so merging beats instancing)
  const seasonB = [0, 1, 2, 3].map(() => new PBuilder());
  const put = (season, pr, items) => {
    for (const it of items) {
      const m = at(it.x, it.y, it.z, it.ry ?? 0, it.s ?? 1);
      for (const [mat, geo] of pr) {
        let g = geo;
        if (it.light && mat.vertexColors && geo.attributes.color) {
          g = geo.clone();
          const c = g.attributes.color;
          for (let i = 0; i < c.count; i++) c.setX(i, c.getX(i) + it.light);
        }
        seasonB[season].add(g, mat, m);
      }
    }
  };
  const plants = (bed, rows, per, k = 0, opts = {}) =>
    rowPts(bed, rows, per, opts.margin ?? 0.18).map((p, i) => ({
      x: p[0] + rng.float(-k, k), y: p[1] - (opts.sink ?? 0.0), z: p[2] + rng.float(-k, k),
      ry: rng.float(0, Math.PI * 2), s: (opts.s ?? 1) * rng.float(0.82, 1.15), light: rng.float(-0.06, 0.06),
    }));
  const [b0, b1, b2, b3, b4, b5, herb] = beds;
  // back row: b0 beans on teepees, b1 tomatoes on stakes; middle row b2, b3; front row b4, b5
  const tomatoes = tomatoPts.map((p) => ({ x: p[0], y: p[1], z: p[2], ry: rng.float(0, 6), s: rng.float(0.9, 1.08), light: rng.float(-0.05, 0.05) }));
  // one crop per bed, in a regular grid of three rows of four (about 0.45 m apart), like a planted bed
  const grid = (bed, k = 0.02, o = {}) => plants(bed, o.rows ?? 3, o.per ?? 4, k, { margin: o.margin ?? 0.33, s: o.s ?? 1 });
  // spring: seedlings, young lettuce, bean shoots, little herbs
  put(0, P.seedling, [...grid(b1, 0.02, { s: 1.5 }), ...grid(b2, 0.02, { s: 1.5 }), ...grid(b3, 0.02, { s: 1.5 }), ...grid(b5, 0.02, { s: 1.5 })], 'seedling');
  put(0, P.seedling, plants(b0, 2, 5, 0.02, { s: 1.7, margin: 0.3 }), 'beanShoot');
  put(0, P.lettuce, grid(b4, 0.02, { s: 0.85 }), 'lettuceYoung');
  put(0, P.herb, plants(herb, 1, 5, 0.04, { s: 0.75, margin: 0.35 }), 'herbYoung');
  // summer: beans, tomatoes, lettuce, carrots, cabbage, onions, herbs in flower
  put(1, P.tomato, tomatoes, 'tomato');
  put(1, P.lettuce, grid(b2, 0.02, { s: 1.2 }), 'lettuce');
  put(1, P.carrot, grid(b3, 0.02, { s: 1.25 }), 'carrot');
  put(1, P.cabbage, grid(b4, 0.02, { s: 1.0 }), 'cabbage');
  put(1, P.onion, grid(b5, 0.02, { s: 1.25 }), 'onion');
  put(1, P.herbFlower, plants(herb, 1, 5, 0.04, { margin: 0.35 }), 'herb');
  // autumn: spent tomatoes and mulch, pumpkins, squash, late cabbage
  put(2, P.tomatoLate, tomatoes, 'tomatoLate');
  put(2, P.mulch, grid(b1, 0.04, { s: 1.2 }), 'mulch');
  put(2, P.pumpkin, [...plants(b2, 2, 3, 0.04, { margin: 0.42 }), ...plants(b5, 2, 3, 0.04, { margin: 0.42 })].map((p) => ({ ...p, s: p.s * 1.15 })), 'pumpkin');
  put(2, P.squash, plants(b3, 2, 3, 0.04, { margin: 0.4, s: 1.15 }), 'squash');
  put(2, P.cabbage, grid(b4, 0.02, { s: 1.0 }), 'cabbageLate');
  put(2, P.herb, plants(herb, 1, 5, 0.04, { margin: 0.35 }), 'herbLate');
  // winter: a little kale, bare beds (snow lies on the soil by itself)
  put(3, P.kale, [...grid(b2, 0.02, { s: 1.1 }), ...grid(b4, 0.02, { s: 1.1 })], 'kale');
  put(3, P.mulch, grid(b5, 0.04, { s: 1.2 }), 'mulchWinter');
  put(3, P.herbBare, plants(herb, 1, 5, 0.04, { margin: 0.35, s: 0.85 }), 'herbBare');
  // bean vines climb the teepee poles (summer green, autumn brown, a few shoots in spring)
  for (const [season, k] of [[0, 0.25], [1, 1], [2, 0.8]]) {
    const vb = seasonB[season];
    const vr = new Rng(77 + season);
    for (const [foot, top] of beanPoles) {
      const n = Math.max(1, Math.round(8 * k));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / 8;
        const p = [foot[0] + (top[0] - foot[0]) * t, foot[1] + (top[1] - foot[1]) * t, foot[2] + (top[2] - foot[2]) * t];
        vb.add(vary(blob(0.085, { detail: 0, lump: 0.3, seed: i + season * 9 }), vr.float(-0.1, 0.08) + t * 0.08), M.leaf, at(p[0] + vr.float(-0.05, 0.05), p[1], p[2] + vr.float(-0.05, 0.05), vr.float(0, 6), [1.1, 0.8, 1.1]));
        if (season === 1 && vr.chance(0.35)) vb.add(blob(0.032, { detail: 0 }), M.red, at(p[0] + vr.float(-0.08, 0.08), p[1] + 0.05, p[2] + vr.float(-0.08, 0.08)));
        if (season >= 1 && vr.chance(0.3)) vb.add(cyl(0.012, 0.016, 0.12, 3), M.leafLight, at(p[0] + vr.float(-0.07, 0.07), p[1] - 0.12, p[2] + vr.float(-0.07, 0.07)));
      }
    }
  }
  seasonB.forEach((sb, i) => seasons[i].add(sb.build({ name: `props:garden:crops${i}` })));

  // ---- seasons switch (crops grow in over a few seconds after a change) -----------------------------
  let shown = -1;
  let grow = 1;
  let lastSV = null;
  const soilY = beds.reduce((a, bd) => a + bd.soilY, 0) / beds.length;
  const tmp = new THREE.Vector3();
  return {
    beds: beds.map((bd) => {
      const [x, z] = F.w(bd.x, bd.z);
      return { x, z, y: bd.soilY, w: bd.w, d: bd.d, ry: -F.theta, h: BED_H };
    }),
    scarecrow: (() => {
      const [x, z] = F.w(scare[0], scare[1]);
      // the arm bar runs along the scarecrow's local x; it faces world yaw pi / 4 (see addScarecrow above)
      const ax = Math.cos(Math.PI / 4) * 0.56, az = -Math.sin(Math.PI / 4) * 0.56;
      return { x, y: sy, z, top: sy + 2.0, arms: sy + 1.42, armTips: [{ x: x + ax, y: sy + 1.5, z: z + az }, { x: x - ax, y: sy + 1.5, z: z - az }] };
    })(),
    gates: [gateN, gateS].map((g, i) => {
      const [x, z] = F.w((g[0] + g[1]) / 2, i ? hd : -hd);
      return { x, z };
    }),
    wateringCan: (() => {
      const [x, z] = F.w(can.x, can.z);
      return { x, y: ground(can.x, can.z), z };
    })(),
    update(dt, env) {
      const sv = env.seasonValue;
      const s = Math.round(sv) % 4;
      // a season set straight away (no easing) shows grown crops; an eased change grows them in
      const jumped = lastSV === null || Math.abs(((sv - lastSV + 6) % 4) - 2) > 0.2;
      lastSV = sv;
      if (s !== shown) {
        seasons.forEach((g, i) => {
          g.visible = i === s;
          g.scale.set(1, 1, 1);
          g.position.y = 0;
        });
        shown = s;
        grow = jumped ? 1 : 0.05;
      }
      if (grow < 1) {
        // crops grow up out of the soil: scale about the soil height, not the world origin
        grow = Math.min(1, grow + dt / 2.5);
        const k = 1 - Math.pow(1 - grow, 3);
        tmp.set(1, k, 1);
        seasons[s].scale.copy(tmp);
        seasons[s].position.y = soilY * (1 - k);
      }
    },
  };
}

/** plant positions in a bed: rows along the bed's long side, [x, y, z] in garden space */
function rowPts(bed, rows, per, margin = 0.18) {
  const out = [];
  const y = bed.soilY ?? bed.y0 + SOIL;
  const alongZ = !!bed.herbs;
  const Ln = alongZ ? bed.d : bed.w, S = alongZ ? bed.w : bed.d;
  for (let r = 0; r < rows; r++) {
    const v = rows > 1 ? -S / 2 + 0.2 + (r * (S - 0.4)) / (rows - 1) : 0;
    for (let i = 0; i < per; i++) {
      const u = per > 1 ? -Ln / 2 + margin + (i * (Ln - 2 * margin)) / (per - 1) : 0;
      out.push(alongZ ? [bed.x + v, y, bed.z + u] : [bed.x + u, y, bed.z + v]);
    }
  }
  return out;
}

/** raised bed: a solid box of horizontal planks (half-strength seams) under a lit rim, corner posts, ridged soil */
function addBed(b, M, bd) {
  const { x, z, w, d, y0 } = bd;
  const t = 0.08, h = BED_H;
  b.add(box(w, h, t), M.bedBoard, at(x, y0 - 0.05, z + d / 2 - t / 2));
  b.add(box(w, h, t), M.bedBoard, at(x, y0 - 0.05, z - d / 2 + t / 2));
  b.add(box(t, h, d - 2 * t), M.bedBoard, at(x - w / 2 + t / 2, y0 - 0.05, z));
  b.add(box(t, h, d - 2 * t), M.bedBoard, at(x + w / 2 - t / 2, y0 - 0.05, z));
  // the rim: a cap board round the top, one tone lighter on its top face
  const ry = y0 - 0.05 + h;
  b.add(litTop(boxC(w + 0.04, 0.05, t + 0.04), 0.22), M.plank, at(x, ry, z + d / 2 - t / 2));
  b.add(litTop(boxC(w + 0.04, 0.05, t + 0.04), 0.22), M.plank, at(x, ry, z - d / 2 + t / 2));
  b.add(litTop(boxC(t + 0.04, 0.05, d - 2 * t), 0.22), M.plank, at(x - w / 2 + t / 2, ry, z));
  b.add(litTop(boxC(t + 0.04, 0.05, d - 2 * t), 0.22), M.plank, at(x + w / 2 - t / 2, ry, z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(litTop(box(0.11, h + 0.06, 0.11), 0.2), M.post, at(x + sx * (w / 2 - 0.03), y0 - 0.06, z + sz * (d / 2 - 0.03)));
  // soil: low ridges along the rows (along z for the long herb bed)
  const iw = w - 2 * t, id = d - 2 * t;
  const nx = Math.max(4, Math.round(iw / 0.12)), nz = Math.max(4, Math.round(id / 0.08));
  const g = new THREE.PlaneGeometry(iw, id, nx, nz).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const rowsV = bd.herbs ? [0] : [-(d / 2 - 0.2), 0, d / 2 - 0.2];
  for (let i = 0; i < p.count; i++) {
    const lz = p.getZ(i), lx = p.getX(i);
    const v = bd.herbs ? lx : lz;
    let ridge = 0;
    for (const rv of rowsV) ridge = Math.max(ridge, Math.exp(-(((v - rv) / (bd.herbs ? 0.32 : 0.13)) ** 2)));
    const edge = Math.min(1, (0.5 - Math.abs(lx / iw)) * 8, (0.5 - Math.abs(lz / id)) * 8);
    p.setY(i, SOIL - 0.04 + ridge * 0.04 * Math.max(0, edge) + Math.sin(lx * 13.1 + lz * 7.7) * 0.005);
  }
  g.computeVertexNormals();
  b.add(g, M.soil, at(x, y0, z));
}

/** scarecrow facing +z: pole, arms, patched coat, red scarf, sack head, straw hat */
function addScarecrow(b, M, P) {
  b.add(box(0.085, 2.05, 0.085), M.weathered, A(P, 0, -0.25, 0));
  b.add(boxC(1.36, 0.075, 0.075), M.weathered, A(P, 0, 1.42, -0.02));
  // coat: a flared six-sided body, sleeves along the arms
  const body = new THREE.CylinderGeometry(0.19, 0.27, 0.66, 6, 1).scale(1, 1, 0.62).translate(0, 0.33, 0);
  b.add(body, M.indigo, A(P, 0, 0.9, 0, Math.PI / 6));
  b.add(boxC(0.06, 0.6, 0.02), M.indigo, A(P, 0.0, 1.22, 0.15, 0, 1, 0.03, 0)); // lapel line
  for (const sx of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.075, 0.098, 0.52, 5).rotateZ((sx * Math.PI) / 2), M.indigo, A(P, sx * 0.43, 1.4, -0.01, 0, 1, 0, sx * 0.1));
    for (let i = 0; i < 3; i++) b.add(cone(0.03, 0.15, 3).rotateZ((-sx * Math.PI) / 2), M.straw, A(P, sx * (0.71 + i * 0.01), 1.36 - i * 0.03, -0.04 + i * 0.04, 0, 1, 0, sx * (0.25 + i * 0.2)));
  }
  // straw sticking out under the coat
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add(cone(0.035, 0.2, 3).rotateX(Math.PI), M.straw, A(P, Math.cos(a) * 0.17, 0.93, Math.sin(a) * 0.11, a, 1, Math.sin(a) * 0.3, Math.cos(a) * 0.3));
  }
  // patches
  b.add(box(0.13, 0.13, 0.025), M.red, A(P, -0.08, 1.02, 0.16, 0.1, 1, -0.26, 0.15));
  b.add(box(0.11, 0.1, 0.025), M.squash, A(P, 0.1, 1.28, 0.125, -0.1, 1, -0.2, -0.2));
  b.add(box(0.12, 0.1, 0.1), M.squash, A(P, -0.45, 1.36, -0.01, 0, 1, 0, -0.1));
  // buttons
  for (const y of [1.12, 1.24, 1.36]) b.add(box(0.035, 0.035, 0.02), M.char, A(P, 0.0, y, 0.175 - (y - 1.1) * 0.12));
  // scarf and head
  b.add(cyl(0.11, 0.13, 0.08, 7), M.red, A(P, 0, 1.54, 0));
  b.add(box(0.07, 0.2, 0.03), M.red, A(P, 0.06, 1.38, 0.12, 0.2, 1, 0.1, -0.2));
  b.add(blob(0.155, { detail: 1, lump: 0.08, seed: 5, squash: 1.08 }), M.burlap, A(P, 0, 1.75, 0));
  b.add(cyl(0.07, 0.08, 0.06, 6), M.rope, A(P, 0, 1.58, 0));
  for (const sx of [-1, 1]) b.add(box(0.045, 0.045, 0.03), M.char, A(P, sx * 0.055, 1.78, 0.14));
  b.add(box(0.1, 0.02, 0.02), M.char, A(P, 0, 1.69, 0.145));
  // straw hat with a band, tipped back a little
  const hat = A(P, 0.02, 1.87, -0.01, 0.3, 1, -0.14, 0.08);
  b.add(cyl(0.29, 0.29, 0.03, 12), M.strawFlat, hat);
  b.add(cyl(0.135, 0.15, 0.16, 9), M.straw, hat.clone().multiply(at(0, 0.02, 0)));
  b.add(cyl(0.153, 0.153, 0.04, 9), M.red, hat.clone().multiply(at(0, 0.03, 0)));
}

/** tool rack against a fence: two posts, two rails, a rake, a spade and a hoe; faces +z */
function addToolRack(b, M, P) {
  for (const x of [-0.45, 0.45]) b.add(box(0.08, 1.25, 0.08), M.weathered, A(P, x, -0.15, 0));
  b.add(boxC(1.06, 0.07, 0.05), M.weathered, A(P, 0, 0.95, 0.04));
  b.add(boxC(1.06, 0.07, 0.05), M.weathered, A(P, 0, 0.35, 0.04));
  b.add(boxC(1.12, 0.05, 0.22), M.weathered, A(P, 0, 1.12, 0.03, 0, 1, 0.15, 0));
  // rake
  const rk = A(P, -0.28, 0, 0.12, 0, 1, 0.12, 0.05);
  b.add(box(0.045, 1.35, 0.045), M.handle, rk);
  b.add(boxC(0.34, 0.05, 0.05), M.metal, rk.clone().multiply(at(0, 1.36, 0)));
  for (let i = 0; i < 5; i++) b.add(box(0.025, 0.09, 0.025), M.metal, rk.clone().multiply(at(-0.14 + i * 0.07, 1.38, 0)));
  // spade (blade down)
  const sp = A(P, 0.05, 0, 0.13, 0.2, 1, 0.1, -0.04);
  b.add(boxC(0.17, 0.25, 0.025), M.zinc, sp.clone().multiply(at(0, 0.13, 0)));
  b.add(box(0.045, 0.95, 0.045), M.handle, sp.clone().multiply(at(0, 0.24, 0)));
  b.add(boxC(0.14, 0.04, 0.04), M.handle, sp.clone().multiply(at(0, 1.2, 0)));
  // hoe
  const ho = A(P, 0.3, 0, 0.12, -0.3, 1, 0.14, -0.08);
  b.add(box(0.045, 1.3, 0.045), M.handle, ho);
  b.add(boxC(0.16, 0.08, 0.025), M.metal, ho.clone().multiply(at(0.05, 1.3, 0.03, 0, 1, 0.5, 0)));
}

/** slatted compost bin with dark compost inside */
function addCompost(b, M, P) {
  const w = 0.9, d = 0.8, h = 0.55;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(box(0.07, h + 0.08, 0.07), M.weathered, A(P, sx * (w / 2 - 0.035), -0.05, sz * (d / 2 - 0.035)));
  for (let i = 0; i < 4; i++) {
    const y = 0.04 + i * 0.13;
    for (const sz of [-1, 1]) b.add(box(w, 0.09, 0.035), M.weathered, A(P, 0, y, sz * (d / 2 - 0.02)));
    for (const sx of [-1, 1]) b.add(box(0.035, 0.09, d - 0.04), M.weathered, A(P, sx * (w / 2 - 0.02), y, 0));
  }
  b.add(blob(0.36, { detail: 1, lump: 0.3, seed: 9, squash: 0.5 }).scale(1.1, 1, 0.95), M.soil, A(P, 0, 0.42, 0));
  b.add(blob(0.12, { detail: 0, seed: 3 }), M.leaf, A(P, 0.15, 0.55, 0.1, 0, [1, 0.5, 1]));
  b.add(blob(0.09, { detail: 0, seed: 4 }), M.strawFlat, A(P, -0.18, 0.56, -0.05, 0, [1.4, 0.4, 1]));
}

// ---- crop prototypes ----------------------------------------------------------------------------------

function cropProtos(M) {
  const r = new Rng(9);
  const P = {};
  P.seedling = proto((b) => {
    b.add(vary(blob(0.04, { detail: 0, seed: 1, squash: 0.45 }).scale(1.4, 1, 0.8), 0.06), M.leafLight, at(-0.03, 0.04, 0, 0.3));
    b.add(vary(blob(0.04, { detail: 0, seed: 2, squash: 0.45 }).scale(1.4, 1, 0.8), 0.12), M.leafLight, at(0.03, 0.05, 0.01, -0.3));
    b.add(cyl(0.012, 0.014, 0.05, 3), M.leafLight, at(0, 0, 0));
  });
  P.lettuce = proto((b) => {
    b.add(vary(blob(0.1, { detail: 1, lump: 0.3, seed: 3, squash: 0.72 }), 0.14), M.leafLight, at(0, 0.08, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      b.add(vary(blob(0.075, { detail: 0, lump: 0.25, seed: 10 + i, squash: 0.45 }), -0.06 + (i % 2) * 0.04), M.leafLight, at(Math.cos(a) * 0.085, 0.05, Math.sin(a) * 0.085, -a, 1, 0, 0.35));
    }
  });
  P.cabbage = proto((b) => {
    b.add(vary(blob(0.115, { detail: 1, lump: 0.1, seed: 4, squash: 0.88 }), 0.16), M.cabbage, at(0, 0.12, 0));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      b.add(vary(blob(0.1, { detail: 1, lump: 0.25, seed: 20 + i, squash: 0.32 }).scale(1.25, 1, 1), -0.08 + (i % 3) * 0.04), M.cabbage, at(Math.cos(a) * 0.14, 0.07, Math.sin(a) * 0.14, -a, 1, 0, 0.5));
    }
  });
  P.carrot = proto((b) => {
    // a feathery clump: stems leaning out, leafy tufts at their tips, the orange shoulder showing
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + r.float(0, 0.4);
      const lean = 0.35 + r.float(0, 0.3), h = 0.17 + r.float(0, 0.07);
      b.add(vary(cone(0.026, h, 3), 0.04 + r.float(-0.05, 0.05)), M.leaf, at(Math.cos(a) * 0.015, 0.01, Math.sin(a) * 0.015, -a, 1, 0, -lean));
      const tx = Math.cos(a) * Math.sin(lean) * h, tz = Math.sin(a) * Math.sin(lean) * h;
      b.add(vary(blob(0.045, { detail: 0, lump: 0.35, seed: 30 + i, squash: 0.7 }), 0.1 + r.float(-0.04, 0.06)), M.leaf, at(tx, Math.cos(lean) * h + 0.01, tz));
    }
    b.add(vary(blob(0.055, { detail: 0, seed: 38, squash: 0.8 }), 0.12), M.leaf, at(0, 0.16, 0));
    b.add(cyl(0.036, 0.03, 0.04, 6), M.orange, at(0.01, -0.01, 0.01));
  });
  P.onion = proto((b) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add(vary(cone(0.026, 0.26 + (i % 2) * 0.07, 3), 0.06 * (i % 2) - 0.02), M.cabbage, at(Math.cos(a) * 0.02, 0.02, Math.sin(a) * 0.02, -a, 1, 0, -0.22));
    }
    b.add(blob(0.04, { detail: 0, seed: 7, squash: 0.7 }), M.linen, at(0, 0.0, 0));
  });
  P.tomato = proto((b) => {
    const parts = [[0.0, 0.24, 0.07, 0.11], [0.08, 0.45, -0.05, 0.12], [-0.07, 0.62, 0.04, 0.11], [0.03, 0.82, -0.02, 0.1], [0.08, 0.3, -0.08, 0.08]];
    parts.forEach(([x, y, z, rr], i) => b.add(vary(blob(rr, { detail: 1, lump: 0.32, seed: 40 + i }), r.float(-0.08, 0.06) + y * 0.08), M.leaf, at(x, y, z)));
    const fruit = [[0.1, 0.32, 0.06], [-0.08, 0.42, 0.09], [0.12, 0.55, -0.02], [-0.1, 0.66, -0.05], [0.04, 0.5, 0.12], [-0.02, 0.28, -0.11]];
    fruit.forEach(([x, y, z], i) => b.add(blob(0.042, { detail: 0, seed: i }), i === 4 ? M.leafLight : M.red, at(x, y, z)));
  });
  P.tomatoLate = proto((b) => {
    [[0.03, 0.3, 0.04, 0.09], [-0.05, 0.55, -0.03, 0.08], [0.05, 0.75, 0.0, 0.06]].forEach(([x, y, z, rr], i) => b.add(vary(blob(rr, { detail: 0, lump: 0.35, seed: 50 + i }), -0.05), M.leaf, at(x, y, z, 0, [1, 1.3, 1])));
    b.add(blob(0.04, { detail: 0, seed: 2 }), M.red, at(0.08, 0.4, 0.05));
    b.add(blob(0.04, { detail: 0, seed: 3 }), M.red, at(0.1, 0.03, -0.12));
  });
  const ribbed = (rad) => {
    const g = new THREE.SphereGeometry(rad, 14, 9);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 + 0.085 * Math.cos(a * 8);
      p.setXYZ(i, x * k, y * 0.7, z * k);
    }
    g.computeVertexNormals();
    return g;
  };
  P.pumpkin = proto((b) => {
    b.add(ribbed(0.2), M.orange, at(0, 0.125, 0));
    b.add(cyl(0.018, 0.026, 0.08, 5), M.leaf, at(0, 0.25, 0, 0, 1, 0.25, 0));
    b.add(vary(blob(0.13, { detail: 1, lump: 0.3, seed: 61, squash: 0.25 }), -0.04), M.leaf, at(0.24, 0.035, -0.12));
    b.add(vary(blob(0.11, { detail: 1, lump: 0.3, seed: 62, squash: 0.25 }), 0.03), M.leaf, at(-0.2, 0.03, 0.16));
    b.add(pole([0.06, 0.02, 0.18], [0.3, 0.02, 0.05], 0.018, 3), M.leaf);
  });
  P.squash = proto((b) => {
    const g = lathe([[0.0, 0], [0.06, 0.015], [0.082, 0.07], [0.07, 0.13], [0.05, 0.2], [0.046, 0.27], [0.03, 0.31], [0.0, 0.32]], 9).rotateZ(Math.PI / 2).translate(0.16, 0.075, 0);
    b.add(g, M.squash);
    b.add(cyl(0.014, 0.02, 0.06, 4).rotateZ(Math.PI / 2), M.leaf, at(-0.19, 0.08, 0));
    b.add(vary(blob(0.12, { detail: 1, lump: 0.3, seed: 63, squash: 0.25 }), -0.03), M.leaf, at(0.05, 0.03, 0.17));
  });
  P.mulch = proto((b) => {
    for (let i = 0; i < 4; i++) b.add(box(0.16, 0.02, 0.03), M.strawFlat, at(r.float(-0.08, 0.08), 0.0, r.float(-0.06, 0.06), r.float(0, 3)));
    b.add(vary(blob(0.05, { detail: 0, seed: 70 }), -0.1), M.leaf, at(0.02, 0.02, 0.0, 0, [1, 0.6, 1]));
  });
  P.kale = proto((b) => {
    b.add(cyl(0.022, 0.03, 0.16, 5), M.cabbage, at(0, 0, 0));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + r.float(0, 0.4);
      const y = 0.1 + (i % 3) * 0.05;
      b.add(vary(blob(0.065, { detail: 1, lump: 0.45, seed: 80 + i }).scale(0.85, 1.9, 0.55), r.float(-0.06, 0.12)), M.cabbage, at(Math.cos(a) * 0.07, y + 0.08, Math.sin(a) * 0.07, -a, 1, 0, -0.55));
    }
  });
  const herb = (flower, bare) =>
    proto((b) => {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.6;
        b.add(vary(blob(bare ? 0.06 : 0.1, { detail: 1, lump: 0.35, seed: 90 + i, squash: 0.75 }), r.float(-0.1, 0.08)), M.leaf, at(Math.cos(a) * 0.08, 0.07, Math.sin(a) * 0.08));
      }
      if (flower) for (let i = 0; i < 6; i++) b.add(blob(0.03, { detail: 0, seed: i }), M.bloom3, at(r.float(-0.13, 0.13), 0.16 + r.float(0, 0.06), r.float(-0.13, 0.13)));
    });
  P.herb = herb(false, false);
  P.herbFlower = herb(true, false);
  P.herbBare = herb(false, true);
  return P;
}
