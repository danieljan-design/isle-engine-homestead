import { U } from '../../engine/material.js';
import { propMats, Regions, Tops } from './props-mat.js';
import { buildGarden } from './props-garden.js';
import { buildYard } from './props-yard.js';
import { buildFirePit, buildLanterns } from './props-fire.js';
import { buildDock, buildSteppingStones, buildBridge } from './props-water.js';
import { buildSwing, buildPicnic, buildLookout, buildSummit, buildPaddock } from './props-hill.js';

// Props and farm details: the vegetable garden, yard clutter around the cabin, the fire pit, lanterns,
// the dock and canoe, stepping stones, the footbridge, fences and signposts, the swing and picnic on the
// oak hill, the south lookout and the summit. Sub-builders live in props-*.js; each one that fails is
// logged and skipped so the rest still stands.
//
// Returns { anchors, ...anchors, garden, fireState, update }. anchors holds the spots other modules use:
//   dockEnd, dockStart, canoe, swingSeat, benchSeats (porch + lookout), porchBench, lookoutBench, fire,
//   fireSeats, telescope, cairn, scarecrow, gardenBeds, gardenGates, wateringCan, mailbox, picnic,
//   bridgeTop, steppingStones, paddockGates, lanterns, choppingBlock, trough, appleCrate, hay,
//   porchCrates { x, y, z, top, crates: [{ x, z, y, hw, hd, ry }] } (the stack in front of the porch),
//   perches [{ x, y, z, kind }] (fence post tops, gate posts, signposts, scarecrow arms: for birds),
//   fenceTops: the walkable surface fn (already registered) over every fence rail, gate rail and post top.
// Fence and gate colliders carry top (world y of their top rail), so a cat walking along them passes over.
// Seats carry face = yaw the sitter looks along ((sin f, cos f)). Interactables: 'props.swing' (push) and
// 'props.fire' (light / put out); both emit world events of type 'props'.

export async function build(ctx) {
  const t0 = performance.now();
  const c0 = ctx.world.colliders.length; // ours are the ones added from here on
  const M = propMats();
  const parts = {};
  const lanterns = [];
  const R = new Regions();
  // fence rails, gate rails and post tops (walkable strips for the cat), perches for the birds
  const T = { tops: new Tops(), perches: [] };
  const run = (name, fn) => {
    try {
      parts[name] = fn() || {};
    } catch (e) {
      console.error(`[props] ${name} failed:`, e);
    }
  };
  run('garden', () => buildGarden(ctx, M, R, T));
  run('yard', () => buildYard(ctx, M, R, lanterns, T));
  run('fire', () => buildFirePit(ctx, M, R));
  run('dock', () => buildDock(ctx, M, R, lanterns));
  run('stepping', () => buildSteppingStones(ctx, M, R));
  run('bridge', () => buildBridge(ctx, M, R));
  run('swing', () => buildSwing(ctx, M));
  run('picnic', () => buildPicnic(ctx, M, R));
  run('lookout', () => buildLookout(ctx, M, R, lanterns));
  run('summit', () => buildSummit(ctx, M, R));
  run('paddock', () => buildPaddock(ctx, M, R, T));
  run('lanterns', () => buildLanterns(ctx, M, R, lanterns));
  let regions = {};
  run('regions', () => (regions = R.build(ctx.scene)));
  const fenceTops = T.tops.items.length ? T.tops.register(ctx.world) : null;
  for (const a of parts.garden?.scarecrow?.armTips || []) T.perches.push({ ...a, kind: 'scarecrow' });
  // flora planted its ground cover before we stood here: clear it inside our solid things on the ground
  // (trough, beds, bales, crates, the woodpile, barrels), so no blade pokes up through their tops.
  // Fence and gate colliders (they carry top) and thin posts keep the grass at their feet.
  {
    const solid = ctx.world.colliders.slice(c0).filter((c) => c.top === undefined && (c.r !== undefined ? c.r >= 0.25 : Math.min(c.hw, c.hd) >= 0.2));
    const inside = (c, x, z) => {
      const m = -0.03;
      if (c.r !== undefined) return (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + m) ** 2;
      const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
      const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
      return Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m;
    };
    const reach = solid.map((c) => (c.r !== undefined ? c.r : Math.hypot(c.hw, c.hd)));
    ctx.modules?.flora?.clearGround?.((x, z) => solid.some((c, i) => Math.abs(x - c.x) < reach[i] && Math.abs(z - c.z) < reach[i] && inside(c, x, z)));
  }

  const P = parts;
  const anchors = {
    dockEnd: P.dock?.end || null,
    dockStart: P.dock?.start || null,
    canoe: P.dock?.canoe ? { x: P.dock.canoe.x, y: P.dock.canoe.y, z: P.dock.canoe.z, dir: P.dock.canoe.dir } : null,
    swingSeat: P.swing?.seat || null,
    benchSeats: [...(P.yard?.anchors?.porchBench?.seats || []).map(([x, y, z]) => ({ x, y, z, face: 0, at: 'porch' })), ...(P.lookout?.bench?.seats || []).map((s) => ({ ...s, at: 'lookout' }))],
    porchBench: P.yard?.anchors?.porchBench || null,
    lookoutBench: P.lookout?.bench || null,
    fire: P.fire?.position || null,
    fireSeats: P.fire?.seats || [],
    telescope: P.summit?.telescope || null,
    cairn: P.summit?.cairn || null,
    scarecrow: P.garden?.scarecrow || null,
    gardenBeds: P.garden?.beds || [],
    gardenGates: P.garden?.gates || [],
    wateringCan: P.garden?.wateringCan || null,
    mailbox: P.yard?.anchors?.mailbox || null,
    picnic: P.picnic || null,
    bridgeTop: P.bridge?.top || null,
    steppingStones: P.stepping?.stones || [],
    paddockGates: P.paddock?.gates || [],
    lanterns: P.lanterns?.positions || [],
    choppingBlock: P.yard?.anchors?.choppingBlock || null,
    trough: P.yard?.anchors?.trough || null,
    appleCrate: P.yard?.anchors?.appleCrate || null,
    hay: P.yard?.anchors?.hay || null,
    porchCrates: P.yard?.anchors?.porchCrates || null,
    perches: T.perches,
    fenceTops,
  };

  const { env } = ctx;
  const updaters = Object.values(parts).filter((p) => typeof p.update === 'function');
  // small things vanish when zoomed far out (they would only flicker as sub-pixel specks)
  const detail = [
    ctx.scene.getObjectByName('props:garden'),
    ...(P.yard?.laundry?.meshes || []),
    P.swing?.pivot,
    regions.south,
    regions.north,
  ].filter(Boolean);
  let far = null;
  console.info(`[props] built in ${Math.round(performance.now() - t0)} ms`);
  return {
    anchors,
    ...anchors,
    garden: P.garden || null,
    fireState: P.fire || null,
    update(dt, t) {
      const isFar = U.uPPU.value < 6;
      if (isFar !== far) {
        far = isFar;
        for (const o of detail) o.visible = !far;
        if (P.yard?.laundry) P.yard.laundry.far = far;
      }
      for (const p of updaters) p.update(dt, env, t);
    },
  };
}
