import * as THREE from 'three';
import { planWater, buildBody, gridSample, makeSurfaceMaterial, shoreline, openPoints, MAX_ROCKS } from './water-surface.js';
import { buildFalls } from './water-falls.js';
import { buildPlants } from './water-plants.js';
import { rampLinear } from '../../engine/palette.js';
import { Rng, smoothstep } from '../../engine/noise.js';

// Water: the river from the mountain spring to the island's edge, the spring and plunge pools, the
// pond, three falls, water plants, rain rings and splashes, winter ice, autumn leaves.
//   water-surface.js  surfaces (grid per water body, custom shader: dither, ripples, foam, ice)
//   water-falls.js    falling sheets, spray, mist
//   water-plants.js   lily pads, reeds and cattails, water grass, floating leaves, icicles
//
// Other modules can use (ctx.modules.water):
//   isWater(x, z), levelAt(x, z), depthAt(x, z), flowAt(x, z) -> [fx, fz] m/s, sample(x, z)
//   addFoam(x, z, r)  a foam ring on the water around something standing in it (posts, stones)
//   anchors: { pondShore, pondOpen, river, falls, spring }  (see the bottom of this file)
// Objects that stand in the water when the island has finished building get foam rings on their own.

// whole tones the open water drops in each weather, so it keeps about 1.1-1.2x the lawn's value as the light greys
// (round F: rain and storm one more tone down; at one tone the rain pond sat at 1.28x the rain lawn)
const WEATHER_SHIFT = { cloudy: 0, rain: 2, storm: 2, fog: 0, snow: 0 };

export async function build(ctx) {
  const { scene, layout: L, env, world, rig } = ctx;
  const t0 = performance.now();
  const plan = planWater(L);
  const mat = makeSurfaceMaterial();
  const bodies = [];
  for (const b of plan.bodies) {
    const r = buildBody(L, b);
    const mesh = new THREE.Mesh(r.geometry, mat);
    mesh.name = `water:${b.name}`;
    scene.add(mesh);
    bodies.push({ ...r, mesh, body: b });
  }
  const tSurf = performance.now();

  const sample = (x, z) => {
    for (const b of bodies) {
      const s = gridSample(b.grid, x, z);
      if (s && s.wet) return s;
    }
    return null;
  };
  const isMine = (o) => !!o.name?.startsWith('water');

  // ---- falls ----
  const falls = buildFalls({ scene, L, plan, sample, surfaceMat: mat, isMine });
  const tFalls = performance.now();

  // ---- shorelines, open water ----
  const shore = [];
  for (const b of bodies) {
    for (const p of shoreline(b.grid, (x, z, nx, nz) => !!sample(x - nx * 0.12, z - nz * 0.12))) shore.push(p);
  }
  const spawn = [];
  for (const b of bodies) for (const p of openPoints(b.grid, 0.35, 2)) spawn.push(p);

  // ---- plants ----
  const plants = buildPlants({ scene, L, sample, shore, spawn, falls: falls.falls });
  const tPlants = performance.now();

  // ---- foam rings: things standing in the water ----
  const U = mat.uniforms;
  const foams = [];
  const pushFoams = () => {
    foams.sort((a, b) => b.pri - a.pri);
    const n = Math.min(MAX_ROCKS, foams.length);
    for (let i = 0; i < n; i++) U.uRocks.value[i].set(foams[i].x, foams[i].z, foams[i].r, 1);
    U.uRockCount.value = n;
  };
  const addFoam = (x, z, r, pri = null) => {
    const s = sample(x, z);
    if (!s) return false;
    if (foams.some((f) => Math.hypot(f.x - x, f.z - z) < Math.max(0.12, Math.min(f.r, r) * 0.6))) return false;
    foams.push({ x, z, r, pri: pri ?? 10 + Math.hypot(s.fx, s.fz) * 4 + r });
    pushFoams();
    return true;
  };
  const scanFoam = () => {
    const m = new THREE.Matrix4();
    const box = new THREE.Box3();
    const c = new THREE.Vector3(), sz = new THREE.Vector3();
    const cand = [];
    const consider = (b) => {
      b.getCenter(c);
      b.getSize(sz);
      const s = sample(c.x, c.z);
      if (!s) return;
      if (b.min.y > s.level - 0.02 || b.max.y < s.level + 0.03) return;
      const r = Math.min(sz.x, sz.z) * 0.5 * 0.82;
      if (r < 0.05 || r > 1.6) return;
      cand.push({ x: c.x, z: c.z, r, pri: 5 + Math.hypot(s.fx, s.fz) * 4 + r });
    };
    scene.updateMatrixWorld(true);
    // only solid things: no sky, mist, clouds, smoke or effects, nothing see-through
    const soft = (o) => /^(sky|life|characters)|mist|cloud|smoke|fx|glow|spray|rain|snow|particle/i.test(o.name || '') || o.material?.transparent;
    scene.traverse((o) => {
      if (!o.isMesh || isMine(o) || soft(o)) return;
      const g = o.geometry;
      if (!g?.attributes?.position) return;
      if (!g.boundingBox) g.computeBoundingBox();
      if (o.isInstancedMesh) {
        const lb = g.boundingBox;
        if (lb.max.x - lb.min.x > 6 || lb.max.z - lb.min.z > 6) return;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          m.premultiply(o.matrixWorld);
          consider(box.copy(lb).applyMatrix4(m));
        }
      } else {
        box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
        box.getSize(sz);
        if (sz.x < 3.2 && sz.z < 3.2) consider(box);
        else if (!o.name?.startsWith('terrain') && box.intersectsBox(waterBox)) merged.push(o);
      }
    });
    // merged meshes (a dock, a bridge): find where their triangles cross the water and ring each cluster
    const pts = new Map();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), cc = new THREE.Vector3();
    for (const o of merged) {
      const g = o.geometry, pos = g.attributes.position, idx = g.index;
      const n = idx ? idx.count : pos.count;
      if (n > 90000) continue;
      for (let i = 0; i < n; i += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(o.matrixWorld);
        cc.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(o.matrixWorld);
        const y0 = Math.min(a.y, b.y, cc.y), y1 = Math.max(a.y, b.y, cc.y);
        if (y1 < 1.3 || y0 > 17.2) continue;
        const cx = (a.x + b.x + cc.x) / 3, cz = (a.z + b.z + cc.z) / 3;
        const s = sample(cx, cz);
        if (!s || y0 > s.level || y1 < s.level) continue;
        if (s.shore < 0.22) continue; // something on the bank, not standing in the water
        const key = `${Math.floor(cx / 0.4)},${Math.floor(cz / 0.4)}`;
        const p = pts.get(key) || { x: 0, z: 0, n: 0, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, name: o.name };
        p.x += cx; p.z += cz; p.n++;
        p.x0 = Math.min(p.x0, a.x, b.x, cc.x); p.x1 = Math.max(p.x1, a.x, b.x, cc.x);
        p.z0 = Math.min(p.z0, a.z, b.z, cc.z); p.z1 = Math.max(p.z1, a.z, b.z, cc.z);
        pts.set(key, p);
      }
    }
    for (const p of pts.values()) {
      const r = Math.min(0.6, Math.max(0.08, Math.min(p.x1 - p.x0, p.z1 - p.z0) * 0.5));
      cand.push({ x: p.x / p.n, z: p.z / p.n, r, pri: 4 + r, name: p.name });
    }
    for (const f of cand.sort((p, q) => q.pri - p.pri)) addFoam(f.x, f.z, f.r, f.pri);
  };
  const merged = [];
  const waterBox = new THREE.Box3();
  for (const b of bodies) waterBox.union(b.geometry.boundingBox);
  waterBox.expandByScalar(0.5);

  // ---- sound zones ----
  const zones = [];
  const zone = (kind, x, y, z, r, gain) => zones.push(world.addZone({ kind, pos: new THREE.Vector3(x, y, z), r, gain }));
  const { R1, R2, lips, rim } = plan;
  for (let s = 3; s < R1.len; s += 7) {
    const p = R1.at(s);
    const w = sample(p.x, p.z);
    if (!w) continue;
    zone('river', p.x, w.level, p.z, 7, Math.min(0.95, 0.35 + Math.hypot(w.fx, w.fz) * 0.5));
  }
  for (let s = 6; s < rim.s; s += 7) {
    const p = R2.at(s);
    const w = sample(p.x, p.z);
    if (w) zone('river', p.x, w.level, p.z, 7, 0.4);
  }
  for (const f of falls.falls) {
    if (f.kind === 0) zone('waterfall', f.impact.x, (f.top + f.bottom) / 2, f.impact.z, f.name === 'mountain' ? 16 : 10, f.name === 'mountain' ? 1 : 0.7);
    else zone('waterfall', f.lip.x, f.top - 4, f.lip.z, 18, 1);
  }
  zone('pond', L.POND.x, L.POND.level, L.POND.z, 13, 0.55);

  // ---- anchors ----
  const thin = (pts, d) => {
    const out = [];
    for (const p of pts) if (out.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > d)) out.push(p);
    return out;
  };
  const pondShore = thin(shore.filter((p) => p.body === 'main' && L.pondDist(p.x, p.z) < 1.15), 1.1).map((p) => ({ x: p.x, y: L.POND.level, z: p.z, nx: p.nx, nz: p.nz }));
  const pondOpen = thin(spawn.filter(([x, z]) => L.pondDist(x, z) < 0.85).map(([x, z]) => ({ x, z })), 1.6)
    .filter((p) => (sample(p.x, p.z)?.shore ?? 0) > 1.0)
    .map((p) => ({ x: p.x, y: L.POND.level, z: p.z }));
  const river = [];
  for (const [line, s1] of [[R1, R1.len], [R2, rim.s]]) {
    for (let s = 0; s < s1; s += 2) {
      const p = line.at(s);
      const w = sample(p.x, p.z);
      if (w) river.push({ x: p.x, y: w.level, z: p.z, dx: p.dx, dz: p.dz, w: p.w });
    }
  }
  const anchors = {
    pondShore,
    pondOpen,
    river,
    falls: falls.falls.map((f) => ({ name: f.name, x: f.lip.x, z: f.lip.z, top: f.top, bottom: f.bottom, impact: { ...f.impact } })),
    spring: { x: L.SPRING.x, y: L.SPRING.level, z: L.SPRING.z },
  };

  // ---- rain splashes ----
  const rng = new Rng(77);
  const splashCol = [rampLinear('water.foam', 3), rampLinear('water.foam', 2)];
  const EM = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gravity: 5, drag: 0, life: 0.22, size: 1, color: splashCol[0], shape: 2, glow: 0, data: -999 };

  console.info(
    `[water] surfaces ${Math.round(tSurf - t0)} ms, falls ${Math.round(tFalls - tSurf)} ms, plants ${Math.round(tPlants - tFalls)} ms; ` +
      `${bodies.map((b) => `${b.body.name} ${b.stats.tris} tris`).join(', ')}; ` +
      `falls ${falls.falls.map((f) => `${f.name} ${f.width.toFixed(1)} m`).join(', ')}; ` +
      `${plants.counts.pads} pads, ${plants.counts.reeds} reed clumps, ${plants.counts.weeds} tufts, ${zones.length} sound zones`,
  );

  let first = 2;
  return {
    plan,
    sample,
    isWater: (x, z) => !!sample(x, z),
    levelAt: (x, z) => sample(x, z)?.level ?? null,
    depthAt: (x, z) => Math.max(0, sample(x, z)?.depth ?? 0),
    flowAt: (x, z) => {
      const s = sample(x, z);
      return s ? [s.fx, s.fz] : [0, 0];
    },
    addFoam,
    anchors,
    zones,
    update(dt, t) {
      // once the whole island exists, ring everything that stands in the water with foam
      if (first > 0 && --first === 0) scanFoam();
      const winter = env.seasonWeight(3);
      const freeze = smoothstep(0.15, 0.85, winter);
      U.uFreeze.value = freeze;
      // night by the clock (the sky module's curve), not by the lamps: a stormy afternoon is not night
      const h = env.hour;
      U.uNight.value = Math.min(1, Math.max(0, 1 - smoothstep(4.9, 6.4, h) + smoothstep(19.0, 20.5, h)));
      // grey weathers move the open water down by whole tones (it stays a 25 % dot lattice, never a checker)
      const w = env.weights;
      U.uWeatherShift.value = WEATHER_SHIFT.cloudy * w.cloudy + WEATHER_SHIFT.rain * w.rain + WEATHER_SHIFT.storm * w.storm + WEATHER_SHIFT.fog * w.fog + WEATHER_SHIFT.snow * w.snow;
      falls.mat.uniforms.uNight.value = U.uNight.value;
      falls.update(dt, env, freeze);
      plants.update(dt, t, env, rig, freeze, U.uNight.value);
      // rain: little splashes pop up on the open water around the view
      const rain = U.uRain.value * (1 - freeze);
      if (rain > 0.02) {
        const R = Math.min(40, 520 / rig.ppu);
        let n = Math.floor(rain * 90 * dt * (R / 22) ** 2 + rng.next());
        while (n-- > 0) {
          const a = rng.float(0, Math.PI * 2), d = Math.sqrt(rng.next()) * R;
          const x = rig.target.x + Math.cos(a) * d, z = rig.target.z + Math.sin(a) * d;
          const s = sample(x, z);
          if (!s || s.depth < 0.05) continue;
          EM.x = x; EM.y = s.level + 0.03; EM.z = z;
          EM.vy = rng.float(0.5, 1.1);
          EM.life = rng.float(0.14, 0.26);
          EM.color = splashCol[rng.int(0, 1)];
          EM.shape = rng.chance(0.3) ? 2 : 0;
          EM.size = EM.shape === 2 ? 3 : 1;
          falls.spray.emit(EM);
        }
      }
    },
  };
}
