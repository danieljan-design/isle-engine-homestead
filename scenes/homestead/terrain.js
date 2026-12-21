import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { Rng, fbm, smoothstep, clamp } from '../../engine/noise.js';
import './terrain-ramps.js';
import * as L from './layout.js';
import { buildSurface, GROUND_RAMPS, GROUND_SKY, groundWeights, groundKind, runK, snowAt } from './terrain-surface.js';
import { rockShapes, planRocks, buildRocks, CRAG_MONO, CRAG_LEDGES } from './terrain-rocks.js';
import { pathShapes, planPaths, buildPathMeshes, stairSurface } from './terrain-paths.js';
import { buildWall, buildSpikes, buildEdgeLife, buildUnderRoots, buildIslet, planWallCrags, ISLETS, TIP_Y, TIP, riverExit } from './terrain-edge.js';
import { instances } from '../../engine/geo.js';

// Terrain: the island's top surface (eight ground layers), its edge (grass lip, soil and stone
// cross-section, roots and vines), the tiered rock underside with hanging spikes, floating islets,
// crags, boulders, stones and pebbles, stepping stones, stairs and wheel ruts.
//
// Returns (ctx.modules.terrain):
//   rim: { poly: [[x, y, z]...] top edge, at(angle) -> column, offsetAt(angle, depth), exit (river over the edge) }
//   underside: { tipY, tip: [x, y, z] }, islets: [{ x, y, z, r, group }]
//   rocks: [{ x, z, y, r, kind }], occupied(x, z, r) -> bool (rocks, stairs, stepping stones)
//   steppingStones: [{ x, y, z, r }], stairs: [{ x, y, z, ry, hw, hd }]
//   groundKind(x, z) -> 'lawn' | 'meadow' | 'dirt' | 'trail' | 'shore' | 'rock' | 'snow' | 'litter'
//   groundWeights(x, z) -> { lawn, meadow, ... } (sum 1), heightAt(x, z) -> height of the drawn ground

export const GROUND_OPTS = {
  splat: GROUND_RAMPS.slice(0, 4),
  splat2: GROUND_RAMPS.slice(4, 8),
  splatDither: 0.36,
  splatRag: 0.62, // ragged, clumpy layer borders (path and shore edges break up instead of reading as painted lines)
  splatRagScale: 2.6,
  grain: 0.3,
  mottle: 1.0, // the engine speckle carries the texture now (mottle counts 0.7x with it)
  mottleScale: 0.3,
  // round D: a wide, fully random two-tone dither (each pixel picks the tone under or over its light level, 21-79%
  // either way) and a stronger speckle, so the lit lawn is a fine close-tone mottle like the reference (with the
  // olive and green sibling ramps), not one flat green. Round E: how busy each layer and light level reads is set by
  // the eight-tone ramps (terrain-ramps.js): distinct lit grass tones, close pairs in shade and on the other layers
  ditherW: 1.2,
  ditherNoise: 1.0,
  speckle: 1.3, // 1.6 made the winter snow cover too cream and lilac (the speckle is shared with it)
  outline: 0.18,
  // round E: a little light wrap, with sunK eased to match, so the low dawn and evening sun still lifts the lit
  // ground about as much as round C did (the night setting below darkened it) while the day ground is unchanged
  // (flat ground at 9.5-15.5 h gets the same sun within 1%; at noon 4% less)
  wrap: 0.25,
  sunK: 0.46,
  // round E: a lantern lifts the ground by a fixed number of tones, and eight-tone ramps make each tone a smaller
  // step of light, so the lamp pools on the ground came out about 4% dimmer; 1.15 gives them back their round D
  // brightness and size (measured in rings round the cottage path lamp)
  lampK: 1.15,
  // round D: more of the ground's light comes from the sky and less from the flat lift (skyK 0.2 and lift 0.16
  // before, now 0.8 and -0.44). By day the ground is unchanged (sky 1, slopes compensated per vertex, see
  // GROUND_SKY); the night sky is 0.74, so the night ground sits about 0.95 tones darker (the reference's night lawn)
  skyK: GROUND_SKY.skyK,
  lift: GROUND_SKY.lift,
};

// the slate crags (round F: calm faces, see M.crag)
const CRAG = { ramp: 'terrain.crag', ramp2: 'terrain.rust', grain: 0.22, mottle: 0.45, mottleScale: 0.5, outline: 0.65, sunK: 0.55, skyK: 0.22, ditherW: 0.2, ditherNoise: 0.5, speckle: 0.35 };

export async function build(ctx) {
  const { scene, world } = ctx;
  const t0 = performance.now();
  const M = {
    ground: makeVaryingMaterial(GROUND_OPTS),
    wall: makeVaryingMaterial({
      splat: ['terrain.topsoil', 'terrain.clay', 'terrain.stone', 'terrain.stonePale'], splatDither: 0.9, splatRag: 0.7, splatRagScale: 4.4,
      pattern: 'blocks', patternSize: [1.3, 0.85], patternAmt: 1.2, grain: 0.34, mottle: 0.4, mottleScale: 0.8, ditherW: 0.25,
      snow: 0.6, outline: 0.55, sunK: 0.5, skyK: 0.22, lift: 0.05, ditherNoise: 0.25,
    }),
    under: makeMaterial({ ramp: 'terrain.under', pattern: 'blocks', patternSize: [1.9, 1.25], patternAmt: 1.35, grain: 0.34, mottle: 0.5, mottleScale: 0.12, flat: true, snow: 0, outline: 0.55, sunK: 0.5, skyK: 0.3, lift: 0.08 }),
    // slate monoliths: hard edges, but a light outline (no line on the sunlit rims), rust patches from ramp2; a wider
    // dither (round C) so flat-lit faces stipple between two tones at night instead of one flat teal sheet.
    // Round F: calm faces like the reference's broad slate facets. The speckle's ordered sibling picks printed a
    // coarse khaki and slate checker over every face (edge 0.59-0.63 on the az 135 crags, 0.47-0.50 now): a third of
    // the speckle, a half-random dither and less grain leave a soft stipple (at night the faces are a little calmer
    // too: the windmill-night slab edge 0.126 to 0.080, against the reference's stippled 0.36)
    crag: makeVaryingMaterial(CRAG),
    // high crags: the same slate (their snow caps are their own parts, below)
    cragSnow: makeVaryingMaterial(CRAG),
    // the high crags' snow caps (round F): lilac and cream like the winter snow, a soft random speckle between close
    // tones instead of one flat pale block per cap
    cragCap: makeVaryingMaterial({ ramp: 'terrain.cragcap', grain: 0.3, mottle: 0.9, mottleScale: 0.9, outline: 0.65, sunK: 0.55, skyK: 0.22, lift: 0.04, ditherW: 0.6, ditherNoise: 1, speckle: 0.7 }),
    // the mill knoll's ledges: the same slate with mossy tops (round C)
    cragMoss: makeVaryingMaterial({ ...CRAG, ramp2: 'terrain.moss' }),
    wallRock: makeVaryingMaterial({ ramp: 'terrain.wallRock', ramp2: 'terrain.moss', grain: 0.35, mottle: 0.45, mottleScale: 0.9, outline: 0.65, sunK: 0.5, skyK: 0.22, lift: 0.04, snow: 0.8 }),
    boulder: makeVaryingMaterial({ ramp: 'terrain.boulder', ramp2: 'terrain.rust', grain: 0.34, mottle: 0.45, mottleScale: 1.4, outline: 0.65, sunK: 0.55, skyK: 0.22 }),
    mossy: makeVaryingMaterial({ ramp: 'terrain.boulder', ramp2: 'terrain.moss', grain: 0.34, mottle: 0.45, mottleScale: 1.4, outline: 0.65, sunK: 0.55, skyK: 0.22 }),
    pebble: makeVaryingMaterial({ ramp: 'terrain.pebble', ramp2: 'terrain.shore', grain: 0.3, outline: 0.35, sunK: 0.55, skyK: 0.2 }),
    // stepping stones: flat slabs flush with the grass, two flat tones each, no outline or rim. Round F: lampK 0.7, so
    // inside a lantern's field the stones read warm tan like the reference's instead of pale cream (the field on the
    // grass round them is unchanged)
    step: makeVaryingMaterial({ ramp: 'terrain.stepWarm', ramp2: 'terrain.stepCool', grain: 0.14, mottle: 0.35, mottleScale: 2.2, outline: 0, sunK: 0.6, skyK: 0.2, lift: 0.02, ditherW: 0.1, speckle: 0.6, lampK: 0.7 }),
    stair: makeVaryingMaterial({ ramp: 'terrain.stair', grain: 0.3, mottle: 0.35, mottleScale: 1.6, outline: 0.7, sunK: 0.55, skyK: 0.22 }),
    rut: makeMaterial({ ramp: 'terrain.dirt', lift: -0.1, grain: 0.3, outline: 0, sunK: 0.5, skyK: 0.2 }),
    root: makeMaterial({ ramp: 'terrain.root', grain: 0.3, outline: 0.7, snow: 0.3, sunK: 0.45, skyK: 0.25, wrap: 0.2 }),
    vine: makeMaterial({ ramp: 'terrain.vine', grain: 0.5, wrap: 0.3, wind: 0.06, windHeight: -2.5, flutter: 0.01, outline: 0.5, sunK: 0.5, skyK: 0.25 }),
    isletLeaf: makeVaryingMaterial({ ramp: 'terrain.isletLeaf', grain: 0.55, mottle: 0.4, mottleScale: 2, wrap: 0.25, leafCut: 0.33, wind: 0.04, windHeight: 2, sunK: 0.6, skyK: 0.16, ditherW: 0.14 }),
    isletBark: makeMaterial({ ramp: 'terrain.isletBark', grain: 0.4, outline: 1 }),
  };

  // ---- plan first (rocks, stairs, stepping stones), so the ground can darken around them ----
  // ?knoll=calm: Daniel's option to calm the mill knoll's west stack (terrain-rocks.js, off by default)
  const rockPlan = planRocks(1234, { calmKnoll: ctx.params?.get?.('knoll') === 'calm' });
  const occ = rockPlan.occ;
  const pathPlan = planPaths(occ, 77);
  for (const st of pathPlan.step) occ.add({ x: st.x, z: st.z, r: st.r, kind: 'stepping' });

  const tmp = [];
  const aoAt = (x, z, y, w) => {
    let ao = 0;
    // hollows darker, crests a touch lighter
    let avg = 0;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      avg += L.height(x + Math.cos(a) * 1.6, z + Math.sin(a) * 1.6);
    }
    const cav = avg / 6 - y;
    ao -= clamp(cav * 0.22, 0, 0.12);
    ao += clamp(-cav * 0.05, 0, 0.03);
    // contact shade round rocks, stairs and stones
    for (const o of occ.near(x, z, 0.9, tmp)) {
      const d = Math.hypot(o.x - x, o.z - z) - o.r;
      const reach = o.kind === 'stepping' ? 0.14 : 0.25 + Math.min(0.7, o.r * 0.35);
      if (d < reach) ao -= (o.kind === 'stepping' ? 0.06 : 0.11) * (1 - smoothstep(-0.2, reach, d));
    }
    // worn path edges
    const p = L.pathAt(x, z);
    if (p.d < p.w + 0.6 && p.kind !== 'trail') ao -= 0.04 * (1 - smoothstep(0.15, 0.5, Math.abs(p.d - p.w)));
    // forest floor in the shade of the canopy
    ao -= w.litter * 0.05;
    // broad light and dark swathes across the grass
    ao += (fbm(x * 0.075 + 11, z * 0.075 - 4, 3, 371) - 0.5) * 0.16 * (1 - w.rock - w.snow);
    // the chicken run (round F): no grass blades grow there (flora keeps it clear), and it lay in a light swathe just
    // over the night grain's level, so by night its bare lawn was one flat lighter tone. Trampled ground: a little
    // darker in soft patches, so at night it carries the lawn's grain (tone 2 under tone 3) and by day a darker mottle
    // like the bladed lawn round it
    const rk = runK(x, z);
    if (rk > 0) ao += (Math.min(ao, 0) - 0.02 - 0.03 * fbm(x * 0.6 + 3, z * 0.6 - 7, 2, 401) - ao) * rk;
    // the high snow patches end in a ragged rim one or two tones darker (round F, see snowAt in terrain-surface.js)
    if (w.snow > 0) ao -= 0.18 * snowAt(x, z, y, L.slopeAt(x, z), undefined, undefined, snowTmp).rim;
    return clamp(ao, -0.22, 0.04);
  };
  const snowTmp = { cover: 0, rim: 0 };

  const surf = buildSurface(M.ground, { aoAt });
  scene.add(surf.group);
  const tSurf = performance.now();

  // ---- edge, underside, islets ----
  const shapes = rockShapes();
  const wall = buildWall(M, { columns: 960, meshHeight: surf.meshHeight });
  scene.add(wall.group);
  const rng = new Rng(4242);
  scene.add(buildSpikes(wall.under, M, rng));
  scene.add(buildEdgeLife(wall, M, shapes, rng));
  scene.add(buildUnderRoots(wall.under, M, rng));
  {
    const wc = planWallCrags(wall, rng);
    const g = new THREE.Group();
    g.name = 'terrain:wallCrags';
    for (const [list, mat] of [[wc.rocky, M.wallRock], [wc.soil, M.wallRock]]) {
      for (let k = CRAG_MONO; k < CRAG_MONO + CRAG_LEDGES; k++) {
        const items = list.filter((it) => it.shape === k);
        if (items.length) g.add(instances(shapes.crag[k], mat, items, { name: `terrain:wallCrag${k}` }));
      }
    }
    scene.add(g);
  }
  const islets = ISLETS.map((d) => {
    const g = buildIslet(d, M, shapes);
    scene.add(g);
    return { ...d, group: g };
  });
  const tEdge = performance.now();

  // ---- rocks and paths ----
  const rocks = buildRocks(rockPlan, shapes, M);
  scene.add(rocks.group);
  const paths = buildPathMeshes(pathPlan, { ...pathShapes(), flatStone: shapes.flatStone }, M, surf.meshHeight);
  scene.add(paths);
  {
    // flat stones in the trail use the rock instancer
    const g = buildRocks({ crag: [], cragSnow: [], boulder: [], mossy: [], pebble: [], flatStone: pathPlan.trailStones }, shapes, M);
    scene.add(g.group);
  }
  const tRocks = performance.now();

  // ---- world: colliders, stairs ----
  const rockList = [];
  for (const list of [rockPlan.crag, rockPlan.cragSnow, rockPlan.cragMoss, rockPlan.boulder, rockPlan.mossy]) {
    for (const it of list) {
      // tilted slabs keep their ground point in cx, cz (the instance origin is their top)
      const x = it.cx ?? it.x, z = it.cz ?? it.z;
      rockList.push({ x, z, y: it.y, r: it.r, kind: it.kind });
      if (it.r <= 0.42) continue;
      // ledges are long slabs along the contour: box colliders; everything else a circle
      if (it.kind === 'crag' && it.shape >= CRAG_MONO) world.addCollider({ x, z, hw: it.s[0] * 0.88, hd: it.s[2] * 0.88, ry: it.ry });
      else world.addCollider({ x, z, r: it.r * 0.82 });
    }
  }
  if (pathPlan.stairs.length) world.addSurface(stairSurface(pathPlan.stairs));
  world.heightAt = L.height;

  console.info(`[terrain] surface ${Math.round(tSurf - t0)} ms, edge ${Math.round(tEdge - tSurf)} ms, rocks+paths ${Math.round(tRocks - tEdge)} ms; ${rockList.length} rocks, ${rockPlan.pebble.length} pebbles, ${pathPlan.step.length} stepping stones, ${pathPlan.stair.length} stair stones`);

  const exit = riverExit();
  return {
    rim: {
      poly: wall.cols.map((c) => [c.x, c.y, c.z]),
      at: (a) => wall.cols[((Math.round((a / (Math.PI * 2)) * wall.cols.length) % wall.cols.length) + wall.cols.length) % wall.cols.length],
      offsetAt: wall.offsetAt,
      exit,
    },
    underside: { tipY: TIP_Y, tip: [TIP.x, TIP_Y, TIP.z] },
    islets: islets.map(({ x, y, z, r, group }) => ({ x, y, z, r, group })),
    rocks: rockList,
    occupied: (x, z, r = 0) => occ.hit(x, z, r),
    steppingStones: pathPlan.step.map(({ x, y, z, r }) => ({ x, y, z, r })),
    stairs: pathPlan.stairs.map(({ x, y, z, ry, hw, hd }) => ({ x, y, z, ry, hw, hd })),
    groundKind,
    groundWeights: (x, z) => groundWeights(x, z),
    heightAt: surf.meshHeight,
    update(dt, t) {
      // islets bob slowly
      for (const it of islets) {
        const g = it.group;
        g.position.y = g.userData.base + Math.sin(t * g.userData.speed + g.userData.phase) * 0.35;
      }
      // pebbles vanish when zoomed far out
      rocks.pebbles.visible = U.uPPU.value > 6;
    },
  };
}
