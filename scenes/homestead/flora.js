import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { Rng, fbm, vnoise, smoothstep, clamp, lerp, scatter } from '../../engine/noise.js';
import './flora-ramps.js';
import { deciduous, conifer, speciesSpec, heroOak, bush, hedge, canopyDots, owlPerch } from './flora-trees.js';
import { GroundMask, Batch, baseHeight, spread } from './flora-place.js';
import * as G from './flora-ground.js';
import { Geo, gem } from './flora-geo.js';

// Plants for the Homestead island (flora module): deciduous woods and single trees, the big oak
// with the swing limb, pines on the mountain, the birch grove, the orchard, bushes and hedges,
// the woodland floor (ferns, logs, stumps, mushrooms), the lavender field, sunflowers by the
// garden, and grass, clover and wildflowers everywhere else. Everything changes with the seasons.
//
// Spring blossom is drawn by the leaf-cell shading (small two-tone clumps on the clusters' upper part, round F):
// makeMaterial's leafCells option. Leaf geometry carries each vertex's height in its crown (crownHeights in flora-geo.js).
//
// Anchors returned (ctx.modules.flora):
//   trees: [{ x, y, z, top, r, kind }]   every tree (kind oak|beech|maple|birch|apple|pine, hero: true for the big oak)
//   perches: [{ x, y, z }]               crown tops for birds
//   owlPerch: { x, y, z, ry, clear }     on top of the big oak's swing limb, where the whole owl shows from the
//                                        usual view (clear: true when every probe of the bird is in view)
//   oak: { x, y, z, top, r }             the hero oak
//   oakBranch: { x, y, z, dir }          underside of the swing limb right over SITES.swing (about ground + 4.8 m)
//   berryBushes: [{ x, y, z, r }], orchard: [{ x, y, z }], fairyRing: { x, y, z, r }, lavender: { x, y, z, w, d, ry, rows }

const TAU = Math.PI * 2;
// a stable 0..1 hash of a position (extra placements that must not shift the shared random stream)
const hash2 = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export async function build(ctx) {
  const { scene, world, env, params, layout: L } = ctx;
  const t0 = performance.now();
  const rng = new Rng(4242);
  // the terrain module knows the drawn ground height, ground kinds and where its rocks are
  const T = ctx.modules?.terrain || null;
  const H = T?.heightAt || L.height;
  const occupied = T?.occupied || (() => false);

  // ---- materials ----------------------------------------------------------------------------------
  // canopies are lit as one soft mass: a wide wrap and a strong sky term keep the shade half in the mid
  // greens, and leaves take only part of the cast shadow (a crown never goes near-black under itself)
  // (sky-lit tops, darker undersides; the sun adds the upper-left to lower-right gradient)
  // (round C: wrap 0.6 -> 0.52 so the shade half sits as deep as the reference's, with khaki caps across the middle)
  const leafOpts = { grain: 0.35, mottle: 0.2, mottleScale: 1.2, wrap: 0.52, leafCut: 0.22, wind: 0.04, windHeight: 9, sunK: 0.5, skyK: 0.28, lift: 0.02, ditherW: 0.12, outline: 0.7, shadowRecv: 0.6 };
  // big flat-topped leaf clusters (8-12 px caps at ppu 12), about two tones of gap below each cap; few lime cells.
  // mass (round E): lit as one mass by day, the lower third and the far side from the light in the crown's own
  // shade (dark pockets, mid-green caps); lime flanks on a quarter of the sunny clusters. Round F: the lower part is
  // the crown's own height (crownHeights() in flora-geo.js), a few caps stay lit in the shade, caps lift a little more.
  // Blossom (bloom: share of clusters) is small two-tone clumps on the clusters' upper part: the orchard carries most
  // of it, maples some, oaks a touch, beeches none
  const cells = { size: 0.95, tilt: 0.4, line: 0.4, var: 0.16, mix: 0.13, bloomRamp: 'flora.bloomWhite', capLift: 0.18, capTop: 1, mass: 1, lime: 0.25 };
  // leaf material: the standard material with leaf-cell canopy shading (engine/material.js leafCells)
  const leafMaterial = (opts, leafCells) => makeVaryingMaterial({ ...opts, leafCells });
  const M = {
    oak: leafMaterial({ ramp: 'flora.oak', ramp2: 'flora.oakLime', ...leafOpts }, { ...cells, bloom: 0.08 }),
    // a third of the oaks turn olive-ochre instead of rust in autumn
    oakOlive: leafMaterial({ ramp: 'flora.oakOlive', ramp2: 'flora.oakLime', ...leafOpts }, { ...cells, bloom: 0.08 }),
    beech: leafMaterial({ ramp: 'flora.beech', ramp2: 'flora.beechLime', ...leafOpts, lift: 0.0 }, { ...cells, size: 0.85 }),
    maple: leafMaterial({ ramp: 'flora.maple', ramp2: 'flora.mapleLime', ...leafOpts }, { ...cells, size: 0.85, bloom: 0.3, bloomRamp: 'flora.bloomPink' }),
    birch: leafMaterial({ ramp: 'flora.birchLeaf', ramp2: 'flora.oakLime', ...leafOpts, leafCut: 0.3, lift: 0.04, windHeight: 8, flutter: 0.004 }, { ...cells, size: 0.68, line: 0.22, mix: 0.1 }),
    apple: leafMaterial({ ramp: 'flora.appleLeaf', ramp2: 'flora.oakLime', ...leafOpts, windHeight: 5 }, { ...cells, size: 0.7, bloom: 0.65, bloomRamp: 'flora.bloomPink' }),
    bush: leafMaterial({ ramp: 'flora.bush', ramp2: 'flora.oakLime', ...leafOpts, windHeight: 1.6, wind: 0.03, outline: 0.6 }, { ...cells, size: 0.55, line: 0.25, bloom: 0.25 }),
    hedge: leafMaterial({ ramp: 'flora.hedge', ramp2: 'flora.bush', ...leafOpts, windHeight: 1.6, wind: 0.015, leafCut: 0.2, sunK: 0.7, outline: 0.6 }, { ...cells, size: 0.45, line: 0.25, mix: 0.15, tilt: 0.8 }),
    pine: leafMaterial({ ramp: 'flora.pine', ramp2: 'flora.spruce', grain: 0.5, mottle: 0.2, mottleScale: 1.4, wrap: 0.3, wind: 0.025, windHeight: 12, sunK: 0.7, skyK: 0.22, lift: -0.02, leafCut: 0.16, ditherW: 0.12, outline: 0.7, shadowRecv: 0.6 }, { size: 1.0, tilt: 1.1, line: 0.3, var: 0.12, mix: 0.25 }),
    bark: makeVaryingMaterial({ ramp: 'flora.bark', ramp2: 'flora.barkRoot', grain: 0.45, pattern: 'streaks', patternSize: [0.14, 0.9], patternAmt: 0.6, sunK: 0.5, skyK: 0.2 }),
    // fine twigs (seen bare): a soft grey haze with no outline, so winter trees don't turn into black scribbles
    twig: makeVaryingMaterial({ ramp: 'flora.twig', grain: 0.3, sunK: 0.45, skyK: 0.3, outline: 0, snow: 1.6 }),
    birchBark: makeVaryingMaterial({ ramp: 'flora.birchBark', ramp2: 'flora.birchMark', grain: 0.3, sunK: 0.5, skyK: 0.22 }),
    appleBark: makeVaryingMaterial({ ramp: 'flora.appleBark', ramp2: 'flora.barkRoot', grain: 0.45, pattern: 'streaks', patternSize: [0.25, 0.6], patternAmt: 0.4, sunK: 0.5, skyK: 0.2 }),
    pineBark: makeVaryingMaterial({ ramp: 'flora.pineBark', grain: 0.4, pattern: 'streaks', patternSize: [0.25, 0.7], patternAmt: 0.4 }),
    fruit: makeVaryingMaterial({ ramp: 'flora.apple', grain: 0.2, outline: 0.5, wind: 0.04, windHeight: 5, sunK: 0.55, skyK: 0.25, snow: 0 }),
    berry: makeVaryingMaterial({ ramp: 'flora.berry', grain: 0.2, outline: 0.3, wind: 0.03, windHeight: 1.6, sunK: 0.5, skyK: 0.3, snow: 0 }),
    // summer blossom on a third of the shrubs: cream or terracotta flower dots
    bloomCream: makeVaryingMaterial({ ramp: 'flora.bushBloom', grain: 0.2, outline: 0.3, wind: 0.03, windHeight: 1.6, sunK: 0.5, skyK: 0.3, snow: 0 }),
    bloomTerra: makeVaryingMaterial({ ramp: 'flora.bushBloomRed', grain: 0.2, outline: 0.3, wind: 0.03, windHeight: 1.6, sunK: 0.5, skyK: 0.3, snow: 0 }),
    grass: makeVaryingMaterial({ splat: ['flora.blade', 'flora.bladeLight', 'flora.bladeDry', 'flora.clover'], doubleSide: true, outline: 0, wind: 0.2, windHeight: 0.45, grain: 0.35, lift: 0, sunK: 0.42, skyK: 0.26, snow: 0.5, wet: 0.6 }),
    // lawn tufts: the dark V and Y blade strokes of the reference's lawn
    lawnGrass: makeVaryingMaterial({ splat: ['flora.bladeDark', 'flora.bladeLight', 'flora.bladeDry', 'flora.clover'], doubleSide: true, outline: 0, wind: 0.2, windHeight: 0.45, grain: 0.3, lift: 0, sunK: 0.42, skyK: 0.26, snow: 0.5, wet: 0.6 }),
    flowersA: makeVaryingMaterial({ splat: ['flora.stem', 'flora.fRed', 'flora.fWhite', 'flora.fYellow'], doubleSide: true, outline: 0, wind: 0.22, windHeight: 0.35, grain: 0.22, sunK: 0.5, skyK: 0.3, snow: 0.3 }),
    flowersB: makeVaryingMaterial({ splat: ['flora.stem', 'flora.fViolet', 'flora.fPink', 'flora.fBlue'], doubleSide: true, outline: 0, wind: 0.22, windHeight: 0.35, grain: 0.22, sunK: 0.5, skyK: 0.3, snow: 0.3 }),
    fern: makeVaryingMaterial({ ramp: 'flora.fern', doubleSide: true, outline: 0.35, wind: 0.06, windHeight: 0.5, grain: 0.5, sunK: 0.55, skyK: 0.2, lift: -0.02 }),
    mush: makeVaryingMaterial({ splat: ['flora.mushStem', 'flora.mushCap', 'flora.mushStem', 'flora.mushBrown'], outline: 0.5, grain: 0.25, sunK: 0.5, skyK: 0.3 }),
    log: makeVaryingMaterial({ ramp: 'flora.logWood', ramp2: 'flora.moss', grain: 0.45, pattern: 'streaks', patternSize: [0.9, 0.25], patternAmt: 0.35, sunK: 0.5, skyK: 0.2 }),
    logEnd: makeVaryingMaterial({ ramp: 'flora.logEnd', grain: 0.4, sunK: 0.45, skyK: 0.25 }),
    lavender: makeVaryingMaterial({ splat: ['flora.lavLeaf', 'flora.lavender', 'flora.stem', 'flora.lavender'], outline: 0.4, wind: 0.08, windHeight: 0.6, grain: 0.4, sunK: 0.55, skyK: 0.22 }),
    // autumn weeds: dark stalks with rust-brown leaves, lit like the grass
    weeds: makeVaryingMaterial({ splat: ['flora.weedStem', 'flora.weedRust', 'flora.weedRust', 'flora.weedStem'], doubleSide: true, outline: 0, wind: 0.18, windHeight: 0.5, grain: 0.3, lift: 0, sunK: 0.42, skyK: 0.26, snow: 0.5, wet: 0.6 }),
    litter: makeVaryingMaterial({ ramp: 'flora.fallenLeaf', outline: 0, grain: 0.4, sunK: 0.5, skyK: 0.25, snow: 0.6, doubleSide: true }),
    sunflower: makeVaryingMaterial({ splat: ['flora.sunLeaf', 'flora.sunDisk', 'flora.sunPetal', 'flora.sunLeaf'], doubleSide: true, outline: 0.8, wind: 0.035, windHeight: 2.2, grain: 0.3, sunK: 0.55, skyK: 0.22 }),
  };
  const leafMats = ['oak', 'oakOlive', 'beech', 'maple', 'birch', 'apple'].map((k) => ({ m: M[k], base: M[k].uniforms.uLeafCut.value, mix: M[k].uniforms.uCellMix.value, sunK: M[k].uniforms.uSunK.value, lift: M[k].uniforms.uLift.value }));
  const pineU = { m: M.pine, sunK: M.pine.uniforms.uSunK.value, lift: M.pine.uniforms.uLift.value };
  const barkOut = [M.bark, M.appleBark].map((m) => ({ m, w: m.uniforms.uOutlineW.value }));

  const out = { trees: [], perches: [], owlPerch: null, oak: null, oakBranch: null, berryBushes: [], orchard: [], fairyRing: null, lavender: null };
  // trees split into big regions so far ones cull; small things are cheap enough as one mesh each
  const treesB = new Batch('trees', 60);
  const smallB = new Batch('small', 0);
  const groundB = new Batch('ground', 0);

  if (params?.get('flora') === 'lab') {
    buildLab({ L, M, treesB, smallB, groundB, out, H });
  } else {
    const mask = new GroundMask(L, 0.5, T);
    const tm = performance.now();
    const env_ = { L, M, world, rng, mask, treesB, smallB, groundB, out, H, occupied };
    const placed = placeTrees(env_);
    // the owl's perch, now that every tree that could hide it is placed
    if (out._oak) out.owlPerch = owlPerch(out._oak, out.trees) || out.owlPerch;
    delete out._oak;
    const tt = performance.now();
    placeUnderstory({ ...env_, placed });
    placeFarmPlants({ ...env_, placed });
    placeGround({ ...env_, placed });
    placeWeeds(env_);
    // the ground under a log moved off the swing (placeUnderstory): no blade, fern or mushroom pokes up through it
    // (its own two mushrooms beside it stay)
    for (const lg of out._movedLogs || []) {
      const under = (x, z) => {
        const dx = x - lg.x, dz = z - lg.z;
        return Math.abs(dx * lg.ax + dz * lg.az) < lg.len / 2 + 0.2 && Math.abs(dz * lg.ax - dx * lg.az) < 0.45;
      };
      groundB.drop(['grass', 'lawnExtra', 'tall', 'flowers', 'weeds', 'litter'], under);
      smallB.drop(['fern', 'mush'], under, lg.own);
    }
    delete out._movedLogs;
    console.info(`[flora] mask ${Math.round(tm - t0)} ms, trees ${Math.round(tt - tm)} ms, ground ${Math.round(performance.now() - tt)} ms`);
  }

  // ---- build the meshes ----
  treesB.build(scene);
  smallB.build(scene);
  groundB.build(scene);
  const tag = (b, t) => b.byTag(t);
  const canopies = [...tag(treesB, 'leaves'), ...tag(smallB, 'leaves')];
  const twigs = tag(treesB, 'twigs');
  const fruits = [...tag(treesB, 'fruit'), ...tag(smallB, 'berries')];
  const blossom = tag(smallB, 'blossom');
  const fallen = [...tag(smallB, 'fallen'), ...tag(groundB, 'litter')];
  const sunflowers = tag(smallB, 'sunflower');
  const ferns = tag(smallB, 'fern');
  const grass = tag(groundB, 'grass');
  const tall = tag(groundB, 'tall');
  const flowers = tag(groundB, 'flowers');
  const shrooms = tag(smallB, 'mush');
  const weeds = tag(groundB, 'weeds');
  const lawnExtra = tag(groundB, 'lawnExtra');

  const setVis = (list, v) => {
    for (const m of list) m.visible = v;
  };
  let lastKey = '';
  const update = () => {
    const w = [0, 1, 2, 3].map((s) => env.seasonWeight(s));
    const snow = env.snowCover;
    const ppu = U.uPPU.value;
    // leaves thin out as winter comes and grow back in spring
    const leafy = clamp(1 - w[3]);
    const thin = Math.pow(1 - leafy, 0.7);
    // night (the moon's hours): moonlit crown tops sink to the lawn's value and the teal of the night greens,
    // while the pines' moonlit shingle tops come up off their gaps
    const hr = env.hour;
    const night = Math.max(smoothstep(19.6, 20.6, hr), 1 - smoothstep(4.6, 5.6, hr));
    const clearK = 1 - Math.min(1, U.uWeatherGrey.value * 4); // clear moonlight is stronger than a cloudy night's
    for (const { m, base, mix, sunK, lift } of leafMats) {
      m.uniforms.uLeafCut.value = base + thin * 4.2 + w[2] * 0.06 + w[0] * 0.05;
      m.uniforms.uCellMix.value = mix + w[2] * 0.33; // more olive clusters in the rust crowns of autumn
      m.uniforms.uSunK.value = sunK * (1 - 0.3 * night);
      m.uniforms.uLift.value = lift + night * (0.03 - 0.055 * clearK);
    }
    pineU.m.uniforms.uSunK.value = pineU.sunK * (1 + 0.7 * night);
    pineU.m.uniforms.uLift.value = pineU.lift - 0.03 * night;
    // bare winter limbs keep a light, soft outline (round F): a full-weight line turned every 2 px limb near-black on
    // the snow
    for (const b of barkOut) b.m.uniforms.uOutlineW.value = b.w * (1 - 0.55 * w[3]);
    const key = [leafy > 0.02, leafy < 0.85, w[0] > 0.35, w[1] + w[2] > 0.45, w[2] > 0.3 || w[1] > 0.6, w[1] + w[2] > 0.4, snow < 0.5, ppu >= 11, ppu >= 6.5, w[3] < 0.5, w[3] < 0.6 && snow < 0.6, leafy > 0.5, w[2] > 0.4, w[2] + w[3] < 0.5].join();
    if (key === lastKey) return;
    lastKey = key;
    setVis(canopies, leafy > 0.02);
    setVis(twigs, leafy < 0.85);
    setVis(fruits, w[1] + w[2] > 0.45 && leafy > 0.5);
    setVis(blossom, w[0] + w[1] > 0.5 && leafy > 0.5);
    setVis(fallen, (w[2] > 0.3 || w[1] > 0.6) && snow < 0.5);
    setVis(sunflowers, w[1] + w[2] > 0.4);
    setVis(grass, snow < 0.5 && ppu >= 11);
    setVis(tall, ppu >= 6.5);
    setVis(flowers, snow < 0.5 && w[3] < 0.5 && ppu >= 6.5);
    setVis(ferns, w[3] < 0.6 && snow < 0.6);
    setVis(shrooms, snow < 0.6);
    setVis(weeds, w[2] > 0.4 && snow < 0.5 && ppu >= 6.5);
    setVis(lawnExtra, w[2] + w[3] < 0.5 && snow < 0.5 && ppu >= 11);
  };
  update();

  const n = treesB.count + smallB.count + groundB.count;
  const kinds = {};
  for (const t of out.trees) kinds[t.kind] = (kinds[t.kind] || 0) + 1;
  console.info(`[flora] ${out.trees.length} trees ${JSON.stringify(kinds)}, ${n} instances, ${treesB.meshes.length + smallB.meshes.length + groundB.meshes.length} meshes, ${Math.round(performance.now() - t0)} ms`);

  /**
   * Hide the ground cover (grass, tall grass, clover, flowers, litter) where test(x, z) is true, for
   * things built after flora that stand on the ground with a low or open top (a water trough, crates,
   * bales), so no blade pokes up through them. Returns how many instances were hidden.
   */
  const clearGround = (test) => {
    let hidden = 0;
    for (const m of groundB.meshes) {
      const a = m.instanceMatrix.array;
      let hit = false;
      for (let i = 0, o = 0; i < m.count; i++, o += 16) {
        if (a[o] === 0 && a[o + 5] === 0 && a[o + 10] === 0) continue; // already hidden
        if (!test(a[o + 12], a[o + 14])) continue;
        for (let k = 0; k < 11; k++) a[o + k] = 0; // zero scale, keep the position
        hit = true;
        hidden++;
      }
      if (hit) m.instanceMatrix.needsUpdate = true;
    }
    return hidden;
  };
  return { ...out, update, clearGround };
}

// =====================================================================================================
// trees

function placeTrees({ L, M, world, rng, mask, treesB, smallB, out, H, occupied }) {
  const S = L.SITES;
  const placed = []; // { x, z, r (canopy), t (trunk) }
  const tooClose = (x, z, r) => placed.some((p) => Math.hypot(p.x - x, p.z - z) < (p.r + r) * 0.62);
  const models = {};
  const variants = { oak: 3, beech: 2, maple: 2, birch: 3, apple: 3 };
  const model = (kind, v, form = 'big') => {
    const k = `${kind}${v}${form}`;
    if (!models[k]) {
      const spec = speciesSpec(kind, v, form);
      const m = deciduous(spec, 17 + v * 13 + kind.length);
      models[k] = { m, bark: m.bark.build(), twigs: m.twigs.build(), leaves: m.leaves.build(), spec };
    }
    return models[k];
  };
  const barkMat = { oak: M.bark, beech: M.bark, maple: M.bark, birch: M.birchBark, apple: M.appleBark };
  const twigMat = { oak: M.twig, beech: M.twig, maple: M.twig, birch: M.birchBark, apple: M.twig };
  // tree forms around the farm (round C): a mix of big crowns, big crowns lifted onto taller trunks, and medium
  // trees, so trunks and soft shadow pools show on the lawn. Only a few variants get the extra forms (fewer meshes).
  const FORM_V = { tall: { oak: [0, 1], beech: [0], maple: [0] }, mid: { oak: [0], beech: [0], maple: [0] } };
  const formV = (kind, form, v) => {
    const list = FORM_V[form]?.[kind];
    return list ? list[v % list.length] : v;
  };

  // Spots that must show from the default view (azimuth 45): no crown or trunk between them and the camera.
  // farm: true spots only keep the trees around the farm clear (the woods may stand behind them).
  // az lists the camera azimuths a spot is kept clear from (45 by default; round D adds the cabin's walls from 135).
  const keep = [];
  const keepSpot = (x, z, r, ht, farm = false, az = [45]) => keep.push({ x, z, r, ht, farm, az });
  keepSpot(S.fairyRing.x, S.fairyRing.z, 2.0, 0.3);
  {
    const ap = S.apiary, ca = Math.cos(ap.ry), sa = Math.sin(ap.ry);
    // the hives along the apiary (the buildings module sets them out within this row's span)
    for (let i = 0; i < ap.n; i++) {
      const t = (i - (ap.n - 1) / 2) * ap.spacing;
      keepSpot(ap.x + ca * t, ap.z + sa * t - 0.7, 1.3, 2.0);
    }
  }
  keepSpot(S.cabin.x, S.cabin.z + S.cabin.d / 2 + 0.8, 2.0, 2.5, true);
  // from az 135 (the camera in the north-east) people see the cabin's east and north walls under the roof
  keepSpot(S.cabin.x, S.cabin.z, 2.0, 2.6, true, [135]);
  keepSpot(S.garden.x, S.garden.z, 3.0, 0.8, true);
  keepSpot(S.well.x, S.well.z, 1.2, 2.0, true);
  keepSpot(S.coop.x, S.coop.z, 1.8, 2.2, true);
  keepSpot(S.firepit.x, S.firepit.z, 1.4, 0.5, true);
  // Late spots (Nov 8, before the X shots): kept clear without moving anything else. A tree that would hide one is
  // dropped with the random draws a placed tree makes (as the az-135 drop does) and leaves its footprint in `placed`
  // and the ground mask, so every tree, bush and tuft placed after it stays where it was. Only addTree tests them: the
  // ring search (hidesAnyV) and the big oak's own check see `keep` alone.
  // The swing seat from az 45 (round F judge): a birch at (41.5, -2.9) stood in front of it.
  const late = [{ x: S.swing.x, z: S.swing.z, r: 0.9, ht: 1.2, farm: false, az: [45] }];
  const SQ = Math.SQRT1_2;
  // per camera azimuth: the ground direction the camera looks along (x, z) and the screen's right (x, z)
  const VIEW = { 45: [-SQ, -SQ, SQ, -SQ], 135: [-SQ, SQ, -SQ, -SQ] };
  /**
   * Would a crown (centre cx, cz at height cy; radii rx across, ry up, rz deep) or the trunk at (x, z) hide a
   * kept spot (one of `spots`, `keep` by default) from one of its cameras (only the azimuths in azs, if given)?
   * A point h metres up shows where ground 1.73 h further back would.
   */
  const hidesSpot = (x, z, cx, cz, cy, rx, ry, rz, farmToo, azs = null, spots = keep) => spots.find((k) => {
    if (k.farm && !farmToo) return false;
    const rv = 2 * Math.hypot(ry * 0.87, rz * 0.5);
    for (const a of k.az) {
      if (azs && !azs.includes(a)) continue;
      const [fx, fz, qx, qz] = VIEW[a];
      for (const h of [0, k.ht]) {
        const back = (k.x - cx) * fx + (k.z - cz) * fz + h * 1.73;
        const u = (back - cy * 1.73) / (rv + k.r), w = Math.abs((k.x - cx) * qx + (k.z - cz) * qz) / (rx + k.r);
        if (u * u + w * w < 1) return true;
        const tb = (k.x - x) * fx + (k.z - z) * fz + h * 1.73;
        if (Math.abs((k.x - x) * qx + (k.z - z) * qz) < 0.5 + k.r && tb > -k.r && tb < (cy - ry * 0.5) * 1.73) return true;
      }
    }
    return false;
  });
  // would a ring tree here hide a kept spot (from the azimuths azs, or all) whichever variant addTree picks?
  const hidesAnyV = (kind, form, x, z, s, azs = null) => {
    const vs = form !== 'big' && FORM_V[form]?.[kind] ? FORM_V[form][kind] : [...Array(variants[kind]).keys()];
    return vs.some((v) => {
      const c = model(kind, v, form).m.crown;
      return hidesSpot(x, z, x, z, c.cy * s, c.rx * s, c.ry * s, c.rz * s, true, azs);
    });
  };

  const addTree = (kind, x, z, s, opts = {}) => {
    let v = opts.v ?? rng.int(0, variants[kind] - 1);
    const form = FORM_V[opts.form]?.[kind] ? opts.form : 'big';
    if (form !== 'big') v = formV(kind, form, v);
    const md = model(kind, v, form);
    const c = md.m.crown;
    if (hidesSpot(x, z, x, z, c.cy * s, c.rx * s, c.ry * s, c.rz * s, opts.farm, [45])) return null;
    // a tree that would hide a spot only from another azimuth (the cabin's walls from 135) is dropped too, but it
    // draws the random numbers a placed tree would, so the rest of the island stays where it was
    if (hidesSpot(x, z, x, z, c.cy * s, c.rx * s, c.ry * s, c.rz * s, opts.farm, opts.azs ?? [135])) {
      rng.float(0, TAU);
      rng.float(-0.05, 0.05);
      return null;
    }
    const tr = md.spec.trunkR * s;
    // a tree that would hide a late spot (the swing seat): the same draws, and its footprint stays (see `late`)
    if (hidesSpot(x, z, x, z, c.cy * s, c.rx * s, c.ry * s, c.rz * s, opts.farm, null, late)) {
      rng.float(0, TAU);
      rng.float(-0.05, 0.05);
      mask.block(x, z, tr * 1.3 + 0.1);
      placed.push({ x, z, r: c.rx * s, t: tr });
      return null;
    }
    const y = baseHeight(H, x, z, tr * 1.2) - 0.05;
    const ry = rng.float(0, TAU);
    const light = rng.float(-0.05, 0.05);
    treesB.add(md.bark, barkMat[kind], { x, y, z, ry, s }, { tag: 'bark' });
    treesB.add(md.twigs, twigMat[kind], { x, y, z, ry, s }, { tag: 'twigs' });
    const leafM = kind === 'oak' && v === 2 ? M.oakOlive : M[kind];
    treesB.add(md.leaves, leafM, { x, y, z, ry, s, light }, { tag: 'leaves' });
    world.addCollider({ x, z, r: tr * 1.15 + 0.12 });
    mask.block(x, z, tr * 1.3 + 0.1);
    const crown = md.m.crown;
    const top = y + md.m.height * s;
    out.trees.push({ x, y, z, top, r: crown.rx * s, kind });
    out.perches.push({ x, y: top - 0.15, z });
    placed.push({ x, z, r: crown.rx * s, t: tr });
    return { md, y, ry, s, form };
  };

  // ---- the big oak on the hill ----
  {
    const o = S.oak, sw = S.swing;
    const dx = sw.x - o.x, dz = sw.z - o.z;
    const reach = Math.hypot(dx, dz);
    const gy = baseHeight(H, o.x, o.z, 0.9) - 0.08;
    const hang = H(sw.x, sw.z) + 4.8 - gy;
    const m = heroOak(77, [dx / reach, dz / reach], reach, hang);
    const hc = m.crown;
    const hid = hidesSpot(o.x, o.z, o.x + hc.ox, o.z + hc.oz, hc.cy, hc.rx, hc.ry, hc.rz, true);
    if (hid) console.warn(`[flora] the big oak hides a kept spot from azimuth 45 (${hid.x.toFixed(1)}, ${hid.z.toFixed(1)})`);
    const bark = m.bark.build(), leaves = m.leaves.build();
    treesB.add(bark, M.bark, { x: o.x, y: gy, z: o.z }, { tag: 'bark', regionSize: 0 });
    treesB.add(m.twigs.build(), M.twig, { x: o.x, y: gy, z: o.z }, { tag: 'twigs', regionSize: 0 });
    treesB.add(leaves, M.oak, { x: o.x, y: gy, z: o.z, light: 0.02 }, { tag: 'leaves', regionSize: 0 });
    world.addCollider({ x: o.x, z: o.z, r: 0.95 });
    mask.block(o.x, o.z, 1.0);
    const top = gy + m.height;
    out.oak = { x: o.x, y: gy, z: o.z, top, r: m.crown.rx };
    out.oakBranch = { x: o.x + m.hangPoint.x, y: gy + m.hangPoint.y, z: o.z + m.hangPoint.z, dir: m.branchDir };
    out.trees.push({ x: o.x, y: gy, z: o.z, top, r: m.crown.rx, kind: 'oak', hero: true });
    out.perches.push({ x: o.x, y: top - 0.2, z: o.z });
    // owl: on the swing limb, near the trunk (refined once all trees stand: see owlPerch)
    out.owlPerch = { x: o.x + m.branchDir[0] * 1.3, y: gy + m.hangPoint.y + 0.45, z: o.z + m.branchDir[1] * 1.3, ry: Math.atan2(m.branchDir[0], m.branchDir[1]) };
    out._oak = { m, gy, x: o.x, z: o.z };
    placed.push({ x: o.x, z: o.z, r: m.crown.rx, t: 0.8 });
  }

  // ---- big trees ringing the farm clearing: clumps of 2-3 at the front (south) and the right (north-east) of
  // the default view, so the farm reads as a clearing framed by tree masses. Each spot is nudged to the
  // nearest free ground; bushes go under them (placeUnderstory).
  {
    // forms: two big low crowns hold the front corners, three are lifted onto taller trunks and two are medium
    // trees, so trunks and shadow pools show round the clearing (round C)
    const ring = [[-17.2, 23.0, 'oak', 'big'], [-8.5, 28.5, 'oak', 'tall'], [-1.6, 29.7, 'beech', 'mid'], [4.0, 18.8, 'beech', 'tall'], [6.3, 29.9, 'oak', 'big'], [-7.3, -9.5, 'oak', 'tall'], [-13.0, -18.0, 'beech', 'mid']];
    out._ring = [];
    for (const [x0, z0, kind, form] of ring) {
      const s = form === 'mid' ? 1.3 : kind === 'oak' ? 1.18 : 1.25;
      // nearest free ground; if that spot would hide the cabin from az 135, the nearest one (up to about 8 m
      // off) that keeps every kept spot clear from every azimuth, whichever variant comes up. Each ring tree
      // is still placed exactly once, so the random stream and the rest of the island stay as they were.
      const findSpot = (n, strict) => {
        for (let k = 0; k < n; k++) {
          const a = k * 2.4, d = k === 0 ? 0 : 0.5 + k * 0.12;
          const x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d;
          if (L.reserved(x, z, 1.6) || L.edgeDist(x, z) < 5 || L.slopeAt(x, z) > 18 || occupied(x, z, 1.2) || mask.kindAt(x, z) === 1) continue;
          if (tooClose(x, z, 3.8)) continue;
          if (strict && hidesAnyV(kind, form, x, z, s)) continue;
          return [x, z];
        }
        return null;
      };
      let spot = findSpot(30, false);
      let azs = null;
      if (spot && hidesAnyV(kind, form, spot[0], spot[1], s, [135])) {
        const alt = findSpot(60, true);
        if (alt) spot = alt;
        else azs = []; // nowhere near keeps the cabin clear: keep the first spot (and the frame) as it was
      }
      if (!spot) continue;
      const t = addTree(kind, spot[0], spot[1], s, { farm: true, form, azs });
      if (t) out._ring.push({ x: spot[0], z: spot[1], r: t.md.m.crown.rx * t.s, form: t.form });
    }
  }

  // ---- orchard: loose rows of apple trees ----
  {
    const o = S.orchard;
    const rows = [[-1, 3], [0, 3], [1, 2]];
    let i = 0;
    for (const [row, n] of rows) {
      for (let k = 0; k < n; k++) {
        const lx = (k - (n - 1) / 2) * 6.4 + rng.float(-0.6, 0.6) + (row === 0 ? 1.6 : 0);
        const lz = row * 6.0 + rng.float(-0.5, 0.5);
        const x = o.x + lx, z = o.z + lz;
        if (L.reserved(x, z, 1.0) || L.edgeDist(x, z) < 3) continue;
        const r = addTree('apple', x, z, rng.float(0.85, 1.0), { v: i % 3 });
        if (!r) continue;
        out.orchard.push({ x, y: r.y, z });
        const dots = appleDots(r.md, i);
        treesB.add(dots.fruit, M.fruit, { x, y: r.y, z, ry: r.ry, s: r.s }, { tag: 'fruit' });
        // windfalls on the grass
        const fall = new Rng(900 + i);
        for (let f = 0; f < 6; f++) {
          const a = fall.float(0, TAU), d = fall.float(0.6, 2.2);
          const fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
          smallB.add(appleGeo(), M.fruit, { x: fx, y: H(fx, fz) + 0.03, z: fz, ry: fall.float(0, TAU), s: fall.float(0.9, 1.15), light: fall.float(-0.1, 0.02) }, { tag: 'fallen', castShadow: false });
        }
        i++;
      }
    }
  }

  // ---- birch grove ----
  {
    const b = S.birches;
    const pts = spread({ x0: b.x - b.r - 2, z0: b.z - b.r - 2, x1: b.x + b.r + 2, z1: b.z + b.r + 2, r: 3.0, rng, accept: (x, z) => L.zones.birch(x, z) > 0.18 + rng.next() * 0.3 && !L.reserved(x, z, 1.0) && L.edgeDist(x, z) > 2.5 && L.slopeAt(x, z) < 30 && !occupied(x, z, 0.6) });
    for (const [x, z] of pts) {
      const s = rng.float(0.82, 1.15);
      if (tooClose(x, z, 1.8 * s * 0.6)) continue;
      addTree('birch', x, z, s);
    }
  }

  // ---- deciduous woods ----
  {
    const B = L.BOUNDS;
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 3.9, rng, accept: (x, z) => {
      const w = L.zones.woods(x, z);
      if (w < 0.3 || rng.next() > w * 1.4) return false;
      if (L.edgeDist(x, z) < 2.2 || L.reserved(x, z, 1.4) || L.slopeAt(x, z) > 30 || occupied(x, z, 0.9) || mask.kindAt(x, z) === 1) return false;
      if (Math.hypot(x - S.orchard.x, z - S.orchard.z) < S.orchard.r + 2.5) return false; // keep the orchard open
      return true;
    } });
    for (const [x, z] of pts) {
      const n = fbm(x * 0.05 + 3, z * 0.05, 2, 41);
      const kind = n < 0.42 ? 'beech' : n < 0.62 ? 'oak' : 'maple';
      const s = rng.float(0.78, 1.25);
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < (p.r + 3.2 * s) * 0.52)) continue;
      // a quarter of the woods trees stand on taller trunks, so the mass shows trunks and depth
      addTree(kind, x, z, s, { form: vnoise(x * 0.7 + 5, z * 0.7, 93) > 0.62 ? 'tall' : 'big' });
    }
  }

  // ---- single trees: by the river, around the farm and in the meadows ----
  {
    const B = L.BOUNDS;
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 7.5, rng, accept: (x, z) => {
      if (L.zones.woods(x, z) > 0.15 || L.zones.pine(x, z) > 0.2 || L.zones.birch(x, z) > 0.1) return false;
      if (L.edgeDist(x, z) < 3 || L.reserved(x, z, 2.2) || L.slopeAt(x, z) > 24 || H(x, z) > 12 || occupied(x, z, 1.0) || mask.kindAt(x, z) === 1) return false;
      const ri = L.riverInfo(x, z);
      const river = ri.d > ri.w + 2.5 && ri.d < ri.w + 7 ? 0.55 : 0;
      const yd = Math.hypot(x - S.yard.x, z - S.yard.z);
      const yardRim = yd > S.yard.r - 1 && yd < S.yard.r + 9 ? 0.3 : 0;
      const pd = L.pondDist(x, z);
      const pond = pd > 1.3 && pd < 1.9 ? 0.35 : 0;
      return rng.next() < Math.max(0.07, river, yardRim, pond);
    } });
    for (const [x, z] of pts) {
      const s = rng.float(0.72, 1.18);
      if (tooClose(x, z, 3.0 * s)) continue;
      const n = vnoise(x * 0.3, z * 0.3, 77);
      const kind = n < 0.45 ? 'oak' : n < 0.75 ? 'maple' : 'beech';
      // single trees: mostly medium trees on visible trunks, some lifted big crowns, a few big low ones
      const fh = vnoise(x * 0.9 + 17, z * 0.9, 57);
      const form = fh < 0.55 ? 'mid' : fh < 0.78 ? 'tall' : 'big';
      addTree(kind, x, z, form === 'mid' ? s * 1.15 : s, { farm: true, form });
    }
  }


  // ---- pines on the mountain and in the north-east ----
  {
    const pm = [];
    for (let v = 0; v < 4; v++) {
      const h = 8.5 + v * 1.6;
      // broad cones of big drooping tiers (the leaf cells break them into pointed shingles)
      const p = conifer({ h, r: h * 0.38, tiers: 4 + (v % 2), trunkR: 0.16 + v * 0.02, lobes: 8, droop: 0.32, jag: 0.3, tierH: 2.0 }, 5 + v);
      pm.push({ p, leaves: p.leaves.build(), bark: p.bark.build() });
    }
    const B = L.BOUNDS;
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 3.4, rng, accept: (x, z) => {
      const w = L.zones.pine(x, z);
      if (w < 0.2 || w < rng.next() * 0.85) return false;
      const h = H(x, z);
      if (h > 20.5 || L.edgeDist(x, z) < 1.8 || L.reserved(x, z, 0.9) || occupied(x, z, 0.7)) return false;
      if (rng.next() < smoothstep(12, 20.5, h) * 0.7) return false; // thin out with height
      return L.slopeAt(x, z) < 52;
    } });
    for (const [x, z] of pts) {
      const h = H(x, z);
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < (p.r + 2.4) * 0.55)) continue;
      const v = rng.int(0, 3);
      const s = rng.float(0.8, 1.2) * lerp(1, 0.6, smoothstep(10, 20, h));
      const md = pm[v];
      const y = baseHeight(H, x, z, 0.6) - 0.15;
      const ry = rng.float(0, TAU);
      treesB.add(md.bark, M.pineBark, { x, y, z, ry, s }, { tag: 'pinebark' });
      treesB.add(md.leaves, M.pine, { x, y, z, ry, s, light: rng.float(-0.05, 0.04) }, { tag: 'pine' });
      world.addCollider({ x, z, r: 0.3 * s + 0.1 });
      mask.block(x, z, 0.45 * s);
      const top = y + md.p.height * s;
      out.trees.push({ x, y, z, top, r: md.p.r * s, kind: 'pine' });
      out.perches.push({ x, y: top - 0.3, z });
      placed.push({ x, z, r: md.p.r * s, t: 0.25 });
    }
  }
  return placed;
}

let _appleGeo = null;
function appleGeo() {
  if (!_appleGeo) {
    const g = new Geo();
    gem(g, 0, 0.02, 0, 0.055, 0.05, 0.02);
    _appleGeo = g.build();
  }
  return _appleGeo;
}

const appleCache = new Map();
function appleDots(md, i) {
  const k = md.spec.trunkH;
  if (appleCache.has(k)) return appleCache.get(k);
  const fruit = canopyDots(md.m, 46, 0.075, 70 + i, { minY: -0.5, out: 1.13, ry: 0.07 }).build();
  const r = { fruit };
  appleCache.set(k, r);
  return r;
}

// =====================================================================================================
// bushes, hedges, woodland floor

function placeUnderstory({ L, M, world, rng, mask, smallB, out, placed, H, occupied }) {
  const S = L.SITES;
  const B = L.BOUNDS;
  const free = (x, z, r) => !placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.t + r + 0.3);
  // the swing as the default camera (az 45, 30 degrees up) sees it, as screen boxes measured at the hang point
  // (oakBranch): a0..a1 metres across the screen (right +), h0..h1 the heights they cover. The two ropes hang 0.36 m
  // either side of it from the limb down to the seat (about half a metre up); the limb runs left to the trunk and on
  // past the ropes before it sweeps up into the crown; the trunk stands to the left. Would a log lying from (x, z)
  // along (ax, az) show within pad metres of any of them?
  const hb = out.oakBranch;
  const SQ = Math.SQRT1_2;
  const gy = H(S.swing.x, S.swing.z);
  const boxes = [];
  if (hb && Array.isArray(hb.dir) && out.oak) {
    const top = hb.y - gy, rope = 0.36 * Math.abs((hb.dir[0] - hb.dir[1]) * SQ);
    const dx = out.oak.x - hb.x, dz = out.oak.z - hb.z, ta = (dx - dz) * SQ;
    boxes.push({ a0: -rope, a1: rope, h0: 0.5, h1: top });
    boxes.push({ a0: ta, a1: 1.1, h0: top - 0.1, h1: top + 1.2 });
    boxes.push({ a0: ta - 0.9, a1: ta + 0.9, h0: out.oak.y - gy - (dx + dz) * SQ / 1.73, h1: top + 2 });
  }
  const onSwing = (x, z, len, ax, az, pad = 0.8) => {
    if (!boxes.length) return false;
    for (let t = -0.5; t <= 0.501; t += 0.125) {
      const px = x + ax * len * t, pz = z + az * len * t;
      const dx = px - hb.x, dz = pz - hb.z;
      // a point h up and `back` metres further from the camera shows level with the hang point's h + back / 1.73
      const h = H(px, pz) - gy + 0.3 - (dx + dz) * SQ / 1.73, a = (dx - dz) * SQ;
      if (boxes.some((b) => a > b.a0 - pad && a < b.a1 + pad && h > b.h0 - pad && h < b.h1 + pad)) return true;
    }
    return false;
  };
  const movedLogs = [];

  // ---- shrubs at the woods edges and in the meadows ----
  const shrubGeos = [0, 1, 2].map((v) => {
    const m = bush(300 + v, 0.85 + v * 0.15, 0.62 + v * 0.08, 0.4);
    return { m, leaves: m.leaves.build(), bark: m.bark.build() };
  });
  const berryGeos = shrubGeos.map((g, v) => canopyDots(g.m, 40, 0.05, 400 + v, { minY: -0.3, out: 1.12 }).build());
  const bloomGeos = shrubGeos.map((g, v) => canopyDots(g.m, 26, 0.07, 450 + v, { minY: -0.1, out: 1.08 }).build());
  {
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 5.5, rng, accept: (x, z) => {
      const w = Math.max(L.zones.woods(x, z) * 0.6, smoothstep(0.45, 0.7, L.zones.meadow(x, z)) * 0.05);
      if (rng.next() > w) return false;
      return mask.ok(x, z) && !L.reserved(x, z, 0.8) && L.slopeAt(x, z) < 28 && H(x, z) < 14 && !occupied(x, z, 0.6);
    } });
    for (const [x, z] of pts) {
      if (!free(x, z, 0.8)) continue;
      const v = rng.int(0, 2);
      const s = rng.float(0.75, 1.15);
      const y = baseHeight(H, x, z, 0.5) - 0.06;
      const ry = rng.float(0, TAU);
      smallB.add(shrubGeos[v].leaves, M.bush, { x, y, z, ry, s, light: rng.float(-0.06, 0.04) }, { tag: 'evergreen' });
      if (rng.chance(0.33)) smallB.add(bloomGeos[v], rng.chance(0.5) ? M.bloomCream : M.bloomTerra, { x, y, z, ry, s }, { tag: 'blossom' });
      mask.block(x, z, 0.5 * s);
      placed.push({ x, z, r: 0.9 * s, t: 0.6 * s });
    }
  }

  // ---- bushes under the big trees that ring the farm (on the side the default camera sees) ----
  for (const t of out._ring || []) {
    const nb = rng.int(1, 2);
    if (t.form !== 'big') continue;
    for (let k = 0; k < nb; k++) {
      const a = Math.PI * 0.25 + rng.float(-0.9, 0.9);
      const d = t.r * rng.float(0.45, 0.75);
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      if (!mask.ok(x, z) || L.reserved(x, z, 0.8) || L.slopeAt(x, z) > 24 || occupied(x, z, 0.6) || !free(x, z, 0.8)) continue;
      const v = rng.int(0, 2);
      const sc = rng.float(0.85, 1.15);
      smallB.add(shrubGeos[v].leaves, M.bush, { x, y: baseHeight(H, x, z, 0.5) - 0.06, z, ry: rng.float(0, TAU), s: sc, light: rng.float(-0.06, 0.03) }, { tag: 'evergreen' });
      mask.block(x, z, 0.5 * sc);
      placed.push({ x, z, r: 0.9 * sc, t: 0.6 * sc });
    }
  }
  delete out._ring;

  // ---- berry bushes near the farm ----
  {
    const cands = [];
    for (let a = 0; a < TAU; a += 0.21) {
      const r = S.yard.r + rng.float(1.5, 6);
      cands.push([S.yard.x + Math.cos(a) * r, S.yard.z + Math.sin(a) * r * 0.9]);
    }
    for (let i = 0; i < 8; i++) cands.push([S.garden.x + rng.float(-7, 7), S.garden.z + rng.float(4.5, 7)]);
    for (let i = 0; i < 6; i++) cands.push([S.coop.x + rng.float(-5, 5), S.coop.z + rng.float(-6, -3)]);
    let n = 0;
    for (const [x, z] of cands) {
      if (n >= 14) break;
      if (L.reserved(x, z, 0.9) || !mask.ok(x, z) || L.slopeAt(x, z) > 20 || L.edgeDist(x, z) < 3 || occupied(x, z, 0.7)) continue;
      if (out.berryBushes.some((b) => Math.hypot(b.x - x, b.z - z) < 4)) continue;
      if (!free(x, z, 0.9)) continue;
      const v = n % 3;
      const s = rng.float(0.85, 1.05);
      const y = baseHeight(H, x, z, 0.5) - 0.06;
      const ry = rng.float(0, TAU);
      smallB.add(shrubGeos[v].leaves, M.bush, { x, y, z, ry, s, light: rng.float(-0.03, 0.05) }, { tag: 'evergreen' });
      smallB.add(berryGeos[v], M.berry, { x, y, z, ry, s }, { tag: 'berries' });
      world.addCollider({ x, z, r: 0.55 * s });
      mask.block(x, z, 0.55 * s);
      out.berryBushes.push({ x, y, z, r: 0.9 * s });
      placed.push({ x, z, r: 0.9 * s, t: 0.6 * s });
      n++;
    }
  }

  // ---- hedges: along the north of the yard and beside the orchard ----
  // A piece that would run into something already standing (a tree, a bush, a terrain rock) is left
  // out, so the line opens round it instead of leaves growing through bark or stone.
  {
    const hg = [0, 1].map((v) => hedge(500 + v, 2.0, 1.25, 0.9).leaves.build());
    const lines = [
      [[-30.5, -9.5], [-27, -12.4], [-22, -13.6], [-16.5, -13.2]],
      [[-38.5, -5.5], [-38.8, 1.5], [-38.2, 8.5]],
    ];
    const mine = new Set();
    const inCol = (c, x, z, m) => {
      if (c.r !== undefined) return Math.hypot(x - c.x, z - c.z) < c.r + m;
      const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
      const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
      return Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m;
    };
    // the piece's footprint (half length hw along the line at angle a, half depth hd) against every collider
    const blocked = (x, z, hw, hd, a) => {
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let u = -1; u <= 1.001; u += 0.25) {
        for (let v = -1; v <= 1.001; v += 0.5) {
          const px = x + u * hw * ca - v * hd * sa, pz = z + u * hw * sa + v * hd * ca;
          for (const c of world.colliders) if (!mine.has(c) && c.enabled !== false && inCol(c, px, pz, 0.08)) return true;
        }
      }
      return false;
    };
    for (const ln of lines) {
      for (let i = 0; i < ln.length - 1; i++) {
        const [ax, az] = ln[i], [bx, bz] = ln[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.round(len / 2.0));
        const ry = -Math.atan2(bz - az, bx - ax);
        const s = len / n / 2.0;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          if (L.reserved(x, z, 0.3) || L.edgeDist(x, z) < 2) continue;
          const light = rng.float(-0.04, 0.03); // drawn before the test so the rest of the planting keeps its dice
          if (blocked(x, z, len / n / 2, 0.45 * Math.max(1, s), -ry)) continue;
          const y = baseHeight(H, x, z, 0.8) - 0.05;
          smallB.add(hg[k % 2], M.hedge, { x, y, z, ry, s, light }, { tag: 'evergreen' });
          const col = { x, z, hw: len / n / 2, hd: 0.45, ry: -ry };
          world.addCollider(col);
          mine.add(col);
          mask.block(x, z, 0.9);
        }
      }
    }
  }

  // ---- woodland floor: ferns, logs, stumps, mushrooms ----
  const fernGeos = [0, 1, 2].map((v) => G.fern(600 + v).build());
  const mushGeos = [0, 1, 2, 3].map((v) => G.mushrooms(700 + v, v === 3).build());
  {
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 1.5, rng, accept: (x, z) => {
      const w = Math.max(L.zones.woods(x, z), L.zones.pine(x, z) * 0.4, L.zones.birch(x, z) * 0.5);
      if (w < 0.2 || rng.next() > w * 0.8) return false;
      return mask.ok(x, z) && L.slopeAt(x, z) < 32;
    } });
    for (const [x, z] of pts) {
      if (!free(x, z, 0.4)) continue;
      smallB.add(fernGeos[rng.int(0, 2)], M.fern, { x, y: H(x, z) - 0.02, z, ry: rng.float(0, TAU), s: rng.float(0.75, 1.3), light: rng.float(-0.06, 0.05) }, { tag: 'fern', castShadow: false });
    }
  }
  const logGeos = [0, 1].map((v) => {
    const l = G.fallenLog(800 + v, 2.4 + v * 1.1, 0.26 + v * 0.05);
    return { bark: l.bark.build(), ends: l.ends.build(), len: 2.4 + v * 1.1 };
  });
  const stumpGeos = [0, 1].map((v) => {
    const st = G.stump(820 + v, 0.34 + v * 0.08, 0.42 + v * 0.12);
    return { bark: st.bark.build(), top: st.top.build() };
  });
  {
    let logs = 0, stumps = 0;
    const pts = spread({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, r: 7, rng, accept: (x, z) => L.zones.woods(x, z) > 0.35 || (L.zones.meadow(x, z) > 0.6 && rng.next() < 0.08) });
    for (const [x, z] of pts) {
      if (!mask.ok(x, z) || L.reserved(x, z, 1.2) || L.slopeAt(x, z) > 18 || occupied(x, z, 1.2)) continue;
      const isLog = rng.chance(0.5) && logs < 12;
      if (isLog) {
        const g = logGeos[logs % 2];
        const ry = rng.float(0, TAU);
        const ok = [-0.5, 0, 0.5].every((t) => {
          const px = x + Math.cos(-ry) * g.len * t, pz = z + Math.sin(-ry) * g.len * t;
          return mask.ok(px, pz) && free(px, pz, 0.3);
        });
        if (!ok) continue;
        // a log that would show right behind the swing's ropes from az 45 (or against its limb or the oak's trunk; the
        // mossy log by the oak, round F judge) moves to the nearest spot that keeps them clear. Its footprint in the
        // ground mask stays where it was drawn, so every stump, mushroom and tuft placed after it keeps its dice
        // (build() clears the ground under the new spot); its two mushrooms go with it.
        let lx = x, lz = z, moved = null;
        const ax = Math.cos(-ry), az = Math.sin(-ry);
        if (onSwing(x, z, g.len, ax, az)) {
          const fits = (nx, nz) => {
            if (onSwing(nx, nz, g.len, ax, az) || L.reserved(nx, nz, 1.2) || L.slopeAt(nx, nz) > 18) return false;
            const h0 = H(nx, nz);
            const ends = [-0.5, 0, 0.5].map((t) => [nx + ax * g.len * t, nz + az * g.len * t]);
            if (!ends.every(([px, pz]) => mask.ok(px, pz) && free(px, pz, 0.3) && !occupied(px, pz, 0.5) && Math.abs(H(px, pz) - h0) < 0.3)) return false;
            // clear of every other spot this loop sets a log or a stump on (logs reach 1.75 m from their middle)
            return !pts.some(([qx, qz]) => (qx !== x || qz !== z) && ends.some(([px, pz]) => Math.hypot(px - qx, pz - qz) < 2.4));
          };
          // the nearest spot that fits, on a 0.25 m grid up to 4 m off: across the screen (u) and towards the camera (v)
          const offs = [];
          for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) if (i * i + j * j <= 256) offs.push([i * 0.25, j * 0.25]);
          offs.sort((p, q) => p[0] * p[0] + p[1] * p[1] - q[0] * q[0] - q[1] * q[1] || p[0] - q[0] || p[1] - q[1]);
          let spot = null;
          for (const [u, v] of offs) {
            const nx = x + SQ * (u + v), nz = z + SQ * (v - u); // (SQ, -SQ): the screen's right at az 45, (SQ, SQ): towards the camera
            if (fits(nx, nz)) {
              spot = [nx, nz];
              break;
            }
          }
          if (spot) {
            [lx, lz] = spot;
            moved = { x: lx, z: lz, ax, az, len: g.len, own: new Set() };
            movedLogs.push(moved);
          }
        }
        const y = H(lx, lz) - 0.06;
        smallB.add(g.bark, M.log, { x: lx, y, z: lz, ry }, { tag: 'log' });
        smallB.add(g.ends, M.logEnd, { x: lx, y, z: lz, ry }, { tag: 'log' });
        world.addCollider({ x: lx, z: lz, hw: g.len / 2, hd: 0.3, ry: -ry });
        for (const t of [-0.4, 0, 0.4]) mask.block(x + Math.cos(-ry) * g.len * t, z + Math.sin(-ry) * g.len * t, 0.35);
        for (let k = 0; k < 2; k++) {
          const t = rng.float(-0.4, 0.4);
          const sd = k ? 1 : -1;
          const mx = lx + Math.cos(-ry) * g.len * t + Math.sin(-ry) * 0.42 * sd, mz = lz + Math.sin(-ry) * g.len * t - Math.cos(-ry) * 0.42 * sd;
          const geo = mushGeos[rng.int(0, 3)];
          const item = { x: mx, y: H(mx, mz) - 0.01, z: mz, ry: rng.float(0, TAU), s: rng.float(0.8, 1.2) };
          smallB.add(geo, M.mush, item, { tag: 'mush', castShadow: false });
          moved?.own.add(item);
        }
        logs++;
      } else if (stumps < 14) {
        if (!free(x, z, 0.5)) continue;
        const g = stumpGeos[stumps % 2];
        const y = baseHeight(H, x, z, 0.4) - 0.04;
        const ry = rng.float(0, TAU);
        smallB.add(g.bark, M.bark, { x, y, z, ry }, { tag: 'stump' });
        smallB.add(g.top, M.logEnd, { x, y, z, ry }, { tag: 'stump' });
        world.addCollider({ x, z, r: 0.45 });
        mask.block(x, z, 0.5);
        stumps++;
      }
    }
  }
  // mushrooms under trees in the woods
  {
    let n = 0;
    for (const p of placed) {
      if (n > 90) break;
      if (L.zones.woods(p.x, p.z) < 0.3 && rng.next() > 0.12) continue;
      if (!rng.chance(0.45)) continue;
      const a = rng.float(0, TAU), d = p.t + rng.float(0.4, 1.4);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (!mask.ok(x, z)) continue;
      smallB.add(mushGeos[rng.int(0, 3)], M.mush, { x, y: H(x, z) - 0.01, z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.25) }, { tag: 'mush', castShadow: false });
      n++;
    }
  }
  // the fairy ring
  {
    const f = S.fairyRing;
    const r = 1.7;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + rng.float(-0.08, 0.08);
      const x = f.x + Math.cos(a) * r * rng.float(0.94, 1.06), z = f.z + Math.sin(a) * r * rng.float(0.94, 1.06);
      smallB.add(mushGeos[i % 3], M.mush, { x, y: H(x, z) - 0.01, z, ry: rng.float(0, TAU), s: rng.float(0.9, 1.2) }, { tag: 'mush', castShadow: false });
      mask.block(x, z, 0.2);
    }
    out.fairyRing = { x: f.x, y: H(f.x, f.z), z: f.z, r };
  }
  out._movedLogs = movedLogs;
}

// =====================================================================================================
// lavender field and sunflowers

function placeFarmPlants({ L, M, rng, mask, smallB, out, H }) {
  const S = L.SITES;
  // ---- lavender: neat rows across the field ----
  {
    const f = S.lavender;
    const geos = [0, 1, 2].map((v) => G.lavenderBush(900 + v).build());
    const c = Math.cos(f.ry), s = Math.sin(f.ry);
    const rows = 7;
    const rowGap = (f.d - 1.0) / (rows - 1);
    for (let r = 0; r < rows; r++) {
      const lz = -f.d / 2 + 0.5 + r * rowGap;
      for (let lx = -f.w / 2 + 0.45; lx <= f.w / 2 - 0.45; lx += 0.62) {
        const jx = lx + rng.float(-0.06, 0.06), jz = lz + rng.float(-0.06, 0.06);
        // local -> world (inverse of the layout's rect test rotation)
        const x = f.x + jx * c - jz * s, z = f.z + jx * s + jz * c;
        const p = L.pathAt(x, z);
        if (p.d < p.w + 0.2 || L.waterLevelAt(x, z) !== null) continue;
        smallB.add(geos[rng.int(0, 2)], M.lavender, { x, y: H(x, z) - 0.03, z, ry: rng.int(0, 3) * (Math.PI / 2), s: rng.float(0.85, 1.1), light: rng.float(-0.05, 0.05) }, { tag: 'lavender' });
      }
    }
    out.lavender = { x: f.x, y: H(f.x, f.z), z: f.z, w: f.w, d: f.d, ry: f.ry, rows };
  }

  // ---- sunflowers along the back of the garden ----
  {
    const g = S.garden;
    const geos = [0, 1, 2].map((v) => G.sunflower(950 + v, 1.65 + v * 0.18).build());
    const c = Math.cos(g.ry), s = Math.sin(g.ry);
    const spots = [];
    for (let lx = -g.w / 2 + 0.3; lx <= g.w / 2 - 0.3; lx += 0.72) spots.push([lx, -g.d / 2 - 0.7]);
    for (let lz = -g.d / 2 + 0.2; lz <= g.d / 2 - 0.5; lz += 0.72) spots.push([-g.w / 2 - 0.7, lz]);
    for (const [lx, lz] of spots) {
      const x = g.x + lx * c - lz * s, z = g.z + lx * s + lz * c;
      const p = L.pathAt(x, z);
      if (p.d < p.w + 0.35 || L.reserved(x, z, -0.45)) continue;
      // heads turn towards the south-east, a little varied
      smallB.add(geos[rng.int(0, 2)], M.sunflower, { x, y: H(x, z) - 0.04, z, ry: Math.PI * 0.25 + rng.float(-0.35, 0.35), s: rng.float(0.9, 1.08), light: rng.float(-0.04, 0.04) }, { tag: 'sunflower' });
      mask.block(x, z, 0.25);
    }
  }
}

// =====================================================================================================
// grass, clover, tall grass and wildflowers

/**
 * Autumn weeds (round D): rust-brown sprigs over the meadows, gathered in loose drifts with sparse singles
 * between (the reference's autumn meadow has many). Their own random stream, so nothing else moves.
 */
function placeWeeds({ L, M, mask, groundB }) {
  const B = L.BOUNDS;
  const wr = new Rng(5150);
  // round E: half the sprigs drop the stalk (low rust rosettes), so the meadow carries fewer thin dark lines
  const sprigs = [0, 1, 2, 3].map((v) => G.weedSprig(1600 + v, v < 2).build());
  const cell = 0.8;
  let n = 0;
  for (let z = B.z0; z < B.z1; z += cell) {
    for (let x = B.x0; x < B.x1; x += cell) {
      const px = x + wr.float(0, cell), pz = z + wr.float(0, cell);
      const roll = wr.next();
      const m = L.zones.meadow(px, pz);
      if (m < 0.25) continue;
      const drift = smoothstep(0.52, 0.74, vnoise(px * 0.11 + 9, pz * 0.11, 211));
      const p = (0.08 + 0.3 * drift) * smoothstep(0.25, 0.5, m);
      if (roll > p || !mask.ok(px, pz) || mask.pathDist(px, pz) < 0.35) continue;
      groundB.add(sprigs[(n + Math.floor(px * 7.3 + pz * 3.1)) & 3], M.weeds, { x: px, y: mask.heightAt(px, pz) - 0.02, z: pz, ry: (Math.floor(px * 13.7 + pz * 5.3) & 3) * (Math.PI / 2), s: 0.85 + 0.35 * roll / Math.max(p, 1e-3), light: (drift - 0.5) * 0.06 }, { tag: 'weeds', castShadow: false });
      n++;
    }
  }
  return n;
}

function placeGround({ L, M, rng, mask, groundB, placed, H }) {
  const S = L.SITES;
  const B = L.BOUNDS;
  const lawn = [0, 1, 2, 3].map((v) => G.lawnTuft(1000 + v).build());
  const meadow = [0, 1, 2].map((v) => G.meadowTuft(1100 + v).build());
  const clover = [0, 1].map((v) => G.cloverPatch(1200 + v).build());
  const tall = [0, 1].map((v) => G.tallGrass(1300 + v).build());
  // wildflower clumps (3-5 blooms each); A: terracotta, cream, peach; B: mauve, old rose, dusty blue
  const fA = [
    G.flowerCluster(1400, [1], 'poppy', 4).build(),
    G.flowerCluster(1401, [2, 3], 'daisy', 5).build(),
    G.flowerCluster(1402, [3], 'button', 4).build(),
    G.flowerCluster(1403, [1, 2], 'button', 5).build(),
  ];
  const fB = [
    G.flowerCluster(1410, [1], 'spike', 3).build(),
    G.flowerCluster(1411, [2], 'button', 4).build(),
    G.flowerCluster(1412, [3], 'button', 4).build(),
    G.flowerCluster(1413, [1, 2], 'button', 5).build(),
  ];
  const yard = S.yard;
  const cab = S.cabin;
  const millA = L.PATHS.find((p) => p.name === 'mill')?.pts.slice(1) || null;
  // where wildflowers gather in drifts (chance per 0.46 m cell): the flower zones, the edges of the farm's
  // paths, by the mill stairs and in front of the cabin; elsewhere only a rare single clump
  const driftAt = (px, pz, pd, fl) => {
    let p = fl > 0.3 ? 0.085 * smoothstep(0.3, 0.8, fl) : 0;
    const dn = vnoise(px * 0.18 + 3, pz * 0.18, 31);
    if (pd > 0.25 && pd < 1.6 && Math.hypot(px - yard.x, pz - yard.z) < yard.r + 14) p = Math.max(p, 0.16 * smoothstep(0.56, 0.72, dn));
    if (millA && L.nearestOnPolyline(millA, px, pz).d < 3.2) p = Math.max(p, 0.14 * smoothstep(0.4, 0.6, dn));
    if (mask.isLitter(px, pz) || L.zones.woods(px, pz) > 0.4) p = Math.max(p, 0.03 * smoothstep(0.5, 0.65, dn));
    const lx = px - cab.x, lz = pz - cab.z;
    if (Math.abs(lx) < cab.w / 2 + 1.5 && lz > cab.d / 2 && lz < cab.d / 2 + cab.porch + 4.5) p = Math.max(p, 0.14 * smoothstep(0.35, 0.55, dn));
    return Math.max(p, 0.004);
  };
  let n = 0;
  const cell = 0.46;
  for (let z = B.z0; z < B.z1; z += cell) {
    for (let x = B.x0; x < B.x1; x += cell) {
      const px = x + rng.float(0, cell), pz = z + rng.float(0, cell);
      if (!mask.ok(px, pz)) continue;
      const pd = mask.pathDist(px, pz);
      const fl = L.zones.flowers(px, pz);
      if (rng.next() < driftAt(px, pz, pd, fl) * (1 - smoothstep(14, 21, mask.heightAt(px, pz)) * 0.7)) {
        // one kind per drift, now and then another mixed in
        const isA = vnoise(px * 0.21, pz * 0.21, 9) > 0.45;
        const pick = rng.chance(0.8) ? Math.min(3, Math.floor(vnoise(px * 0.3 + 7, pz * 0.3, 17) * 4)) : rng.int(0, 3);
        groundB.add(isA ? fA[pick] : fB[pick], isA ? M.flowersA : M.flowersB, { x: px, y: mask.heightAt(px, pz) - 0.02, z: pz, ry: rng.float(0, TAU), s: rng.float(0.9, 1.15) }, { tag: 'flowers', castShadow: false });
        n++;
        continue;
      }
      const slope = mask.slopeAt(px, pz);
      const h = H(px, pz);
      const meadowW = L.zones.meadow(px, pz);
      const clump = fbm(px * 0.35 + 5, pz * 0.35, 2, 61);
      const inYard = Math.hypot(px - yard.x, (pz - yard.z) * 1.15) < yard.r - 2;
      // density: clumpy, thinner near paths, in the yard and on steep or high ground
      // the lawn: dark V and Y strokes (2-4 px at ppu 12) gathered in loose groups, with clean speckled lawn
      // between them (about 5% of the lit lawn's pixels, round C); the meadow stays denser
      const grp = meadowW > 0.4 ? 1 : 0.25 + 1.5 * smoothstep(0.42, 0.72, vnoise(px * 0.75 + 11, pz * 0.75, 71));
      let dens = meadowW > 0.4 ? 0.08 + smoothstep(0.3, 0.7, clump) * 0.9 : (0.22 + smoothstep(0.3, 0.75, clump) * 0.5) * grp;
      dens *= smoothstep(0.0, 0.9, pd) * 0.6 + 0.4;
      if (inYard) dens *= meadowW > 0.4 ? 0.55 : 0.8;
      if (mask.isLitter(px, pz)) dens *= 0.6; // under the woods' crowns little of the floor shows (fewer triangles)
      dens *= 1 - smoothstep(26, 40, slope) * 0.7;
      dens *= 1 - smoothstep(14, 21, h) * 0.6;
      if (rng.next() > dens) continue;
      const y = h - 0.02;
      const ry = rng.int(0, 3) * (Math.PI / 2); // 90 degree steps keep the 1-px blades unbroken
      const r = rng.next();
      if (meadowW > 0.55 && clump > 0.55 && r < 0.2) {
        groundB.add(tall[rng.int(0, 1)], M.grass, { x: px, y, z: pz, ry, s: rng.float(0.8, 1.2), light: rng.float(-0.05, 0.04) }, { tag: 'tall', castShadow: false });
      } else if (!inYard && meadowW < 0.4 && r < 0.13) {
        groundB.add(clover[rng.int(0, 1)], M.grass, { x: px, y, z: pz, ry, s: rng.float(0.85, 1.25), light: rng.float(-0.04, 0.05) }, { tag: 'grass', castShadow: false });
      } else if (meadowW > 0.4) {
        groundB.add(meadow[rng.int(0, 2)], M.grass, { x: px, y, z: pz, ry, s: rng.float(0.8, 1.25), light: rng.float(-0.06, 0.04) }, { tag: 'grass', castShadow: false });
      } else {
        groundB.add(lawn[rng.int(0, 3)], M.lawnGrass, { x: px, y, z: pz, ry, s: rng.float(0.85, 1.2) * (inYard ? 0.85 : 1), light: rng.float(-0.06, 0.03) }, { tag: 'grass', castShadow: false });
        // round E: denser clumps. Half the lawn tufts get a second one beside them (positions from a hash, so the
        // random stream and everything placed after stays where it was); the clean lawn between clumps stays clean.
        // Spring and summer only: the autumn straw keeps round D's sparser strokes
        if (hash2(px, pz) < 0.5) {
          const ex = px + (hash2(pz, px) - 0.5) * 0.56, ez = pz + (hash2(px + 7.1, pz - 3.3) - 0.5) * 0.56;
          if (mask.ok(ex, ez) && mask.pathDist(ex, ez) > 0.3) {
            const hv = hash2(ex, ez);
            groundB.add(lawn[Math.floor(hv * 4) & 3], M.lawnGrass, { x: ex, y: H(ex, ez) - 0.02, z: ez, ry: Math.floor(hash2(ez, ex) * 4) * (Math.PI / 2), s: (0.85 + 0.35 * hv) * (inYard ? 0.85 : 1), light: (hash2(ex + 3.7, ez) - 0.6) * 0.09 }, { tag: 'lawnExtra', castShadow: false });
          }
        }
      }
      n++;
    }
  }
  // fallen leaves under the deciduous trees (shown in autumn with the windfalls)
  {
    const lit = [0, 1, 2].map((v) => G.leafLitter(1500 + v).build());
    for (const p of placed) {
      if (p.t > 0.75 || p.t < 0.12) continue; // trees with trunks (not pines, not the hero oak)
      for (let k = 0; k < 2; k++) {
        const a = rng.float(0, TAU), d = rng.float(0.5, Math.max(0.8, p.r * 0.75));
        const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
        if (!mask.ok(x, z)) continue;
        groundB.add(lit[rng.int(0, 2)], M.litter, { x, y: H(x, z) - 0.02, z, ry: rng.float(0, TAU), s: rng.float(0.8, 1.3) }, { tag: 'litter', castShadow: false });
      }
    }
  }
  // tall grass at some trunk bases
  for (const p of placed) {
    if (!rng.chance(0.35)) continue;
    for (let k = 0; k < 3; k++) {
      const a = rng.float(0, TAU), d = p.t + rng.float(0.15, 0.6);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (!mask.ok(x, z)) continue;
      groundB.add(tall[rng.int(0, 1)], M.grass, { x, y: H(x, z) - 0.02, z, ry: rng.int(0, 3) * (Math.PI / 2), s: rng.float(0.6, 0.9), light: rng.float(-0.06, 0.02) }, { tag: 'tall', castShadow: false });
    }
  }
  return n;
}

// =====================================================================================================
// lab: one of each plant in a row, for look development (?flora=lab)

function buildLab({ L, M, treesB, smallB, H }) {
  const z = 38;
  const kinds = ['oak', 'beech', 'maple', 'birch', 'apple'];
  kinds.forEach((kind, i) => {
    const spec = speciesSpec(kind, 0);
    const m = deciduous(spec, 17 + kind.length);
    const x = -8 + i * 8;
    const y = H(x, z);
    const bark = m.bark.build(), leaves = m.leaves.build();
    const barkMat = kind === 'birch' ? M.birchBark : kind === 'apple' ? M.appleBark : M.bark;
    treesB.add(bark, barkMat, { x, y, z }, { tag: 'bark' });
    treesB.add(leaves, M[kind], { x, y, z }, { tag: 'leaves' });
    treesB.add(bark, barkMat, { x, y: H(x, z + 9), z: z + 9 }, { tag: 'bark' });
    if (kind === 'apple') {
      const d = appleDots({ m, spec }, 0);
      treesB.add(d.fruit, M.fruit, { x, y, z }, { tag: 'fruit' });
    }
    console.info(`[flora] lab ${kind}: bark ${m.bark.tris} tris, leaves ${m.leaves.tris} tris`);
  });
  const p = conifer({ h: 10, r: 3.8, tiers: 5, trunkR: 0.2, lobes: 8, droop: 0.32, jag: 0.3, tierH: 2.0 }, 3);
  treesB.add(p.leaves.build(), M.pine, { x: 32, y: H(32, z), z }, { tag: 'pine' });
  treesB.add(p.bark.build(), M.pineBark, { x: 32, y: H(32, z), z }, { tag: 'pinebark' });
  // small plants on a strip in front
  const zz = z + 5;
  const geos = [
    [G.lawnTuft(1).build(), M.lawnGrass], [G.meadowTuft(2).build(), M.grass], [G.cloverPatch(3).build(), M.grass], [G.tallGrass(4).build(), M.grass],
    [G.flowerCluster(5, [1], 'poppy', 5).build(), M.flowersA], [G.flowerCluster(6, [2, 3], 'daisy', 5).build(), M.flowersA], [G.flowerCluster(7, [1], 'spike', 6).build(), M.flowersB],
    [G.fern(8).build(), M.fern], [G.mushrooms(9).build(), M.mush], [G.lavenderBush(10).build(), M.lavender], [G.sunflower(11).build(), M.sunflower],
  ];
  geos.forEach(([g, m], i) => {
    const x = -6 + i * 1.6;
    smallB.add(g, m, { x, y: H(x, zz), z: zz }, { tag: 'lab' });
  });
  const lg = G.fallenLog(12, 2.6, 0.28);
  smallB.add(lg.bark.build(), M.log, { x: 14, y: H(14, zz), z: zz }, { tag: 'lab' });
  smallB.add(lg.ends.build(), M.logEnd, { x: 14, y: H(14, zz), z: zz }, { tag: 'lab' });
  const st = G.stump(13);
  smallB.add(st.bark.build(), M.bark, { x: 18, y: H(18, zz), z: zz }, { tag: 'lab' });
  smallB.add(st.top.build(), M.logEnd, { x: 18, y: H(18, zz), z: zz }, { tag: 'lab' });
  const b = bush(14);
  smallB.add(b.leaves.build(), M.bush, { x: 21, y: H(21, zz), z: zz }, { tag: 'leaves' });
  smallB.add(canopyDots(b, 40, 0.045, 3, { minY: -0.3, out: 0.98 }).build(), M.berry, { x: 21, y: H(21, zz), z: zz }, { tag: 'berries' });
  const h = hedge(15);
  smallB.add(h.leaves.build(), M.hedge, { x: 25, y: H(25, zz), z: zz }, { tag: 'leaves' });
}
