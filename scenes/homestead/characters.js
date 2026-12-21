import * as THREE from 'three';
import { groundFor } from '../../engine/ground.js';
import { buildFarmer } from './characters-farmer.js';
import { buildCat, CAT_SCALE } from './characters-cat.js';
import { makeFx } from './characters-fx.js';
import { makeControls } from './characters-controls.js';

// characters: the farmer and the cat, and the controls that drive them (app.js uses our controls
// instead of its plain free camera).
//
// Returns { controls, farmer, cat } where farmer / cat are the public actors
// ({ kind, pos, vel, facing, moving, running, grounded, gesture(name), face(x, z) }).
// world.actor is the character being played (null in the free camera).
// Events on world: 'step' { kind, surface, x, z, run }, 'jump' / 'land' (cat, and the farmer when
// he drops off something), 'meow', 'purr', 'interact' { kind, id }.

const DEG = Math.PI / 180;
// the curled-up sleep pose bends the body round to the left and tucks the head in; this turn shows its face and
// the curl of the tail to the camera
const NAP_TURN = -0.9;

// ---- perches: tops of low things the cat can jump onto ------------------------------------------
// The porch, dock, bridge and stepping stones are walkable surfaces from their own modules. Smaller
// things (bench seats, crates, the chopping block, the logs round the fire) only exist as colliders,
// so the cat gets their tops here, from the anchors those modules export. The fence and gate rails
// (props) and the porch railing (buildings) register their own thin top surfaces; the cat just needs
// to know them as perches so a jump can land on them.

function rectTop(cx, cz, hw, hd, ry, y) {
  const c = Math.cos(-ry), sn = Math.sin(-ry);
  const R = Math.hypot(hw, hd);
  return (x, z) => {
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz > R * R) return null;
    const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    return Math.abs(lx) <= hw && Math.abs(lz) <= hd ? y : null;
  };
}
function discTop(cx, cz, r, y) {
  return (x, z) => ((x - cx) ** 2 + (z - cz) ** 2 <= r * r ? y : null);
}
function segTop(ax, az, bx, bz, r, y) {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
  return (x, z) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const dx = x - ax - vx * t, dz = z - az - vz * t;
    return dx * dx + dz * dz <= r * r ? y : null;
  };
}

function addPerches(world, props, buildings) {
  const out = [];
  const add = (fn, tag) => {
    world.addSurface(fn);
    fn.tag = tag;
    out.push(fn);
  };
  // surfaces another module already registered with the world: only remember them as perches
  const known = (fn) => {
    if (typeof fn === 'function' && world.surfaces.includes(fn) && !out.includes(fn)) out.push(fn);
  };
  const A = props?.anchors || props || {};
  known(A.fenceTops);
  known((buildings?.anchors || buildings)?.porch?.railTop);
  // the crate stack in front of the porch: two crates on the ground, an open one on top (sit in it)
  for (const c of A.porchCrates?.crates || []) add(rectTop(c.x, c.z, c.hw, c.hd, c.ry || 0, c.y), 'porchCrate');
  const pb = A.porchBench;
  if (pb?.seats?.length) add(rectTop(pb.x, pb.z + 0.02, 0.62, 0.17, pb.ry || 0, pb.seats[0][1]), 'porchBench');
  const lb = A.lookoutBench;
  if (lb?.seats?.length) add(rectTop(lb.x, lb.z, 0.66, 0.17, -(lb.ry || 0), lb.seats[0].y), 'lookoutBench');
  if (A.appleCrate) add(discTop(A.appleCrate.x, A.appleCrate.z, 0.24, A.appleCrate.y), 'appleCrate');
  if (A.choppingBlock) add(discTop(A.choppingBlock.x, A.choppingBlock.z, 0.22, A.choppingBlock.y), 'choppingBlock');
  const fs = A.fireSeats || [];
  for (let i = 0; i + 1 < fs.length; i += 2) {
    const a = fs[i], b = fs[i + 1];
    if (Math.hypot(a.x - b.x, a.z - b.z) > 1.2) continue;
    const ex = (b.x - a.x) * 0.35, ez = (b.z - a.z) * 0.35;
    add(segTop(a.x - ex, a.z - ez, b.x + ex, b.z + ez, 0.12, (a.y + b.y) / 2), 'fireLog');
  }
  return out;
}

/**
 * where the cat naps at the start: in the sun on the lawn beside the foot of the porch steps, off the path,
 * facing the camera (Nov 8: an orange cat on the brown step was hard to see at the play zoom; on the grass it
 * reads at once). Else curled up on the top porch step, else in the open crate on top of the stack in front of
 * the porch, else the free seat of the porch bench, else the porch floor by it.
 */
function grassBySteps(world, L, buildings) {
  const B = buildings?.anchors || buildings || {};
  const st = B.porch?.steps, door = B.cabinDoor;
  if (!st || !door) return null;
  const dx = door.x - st.x, dz = door.z - st.z, d = Math.hypot(dx, dz);
  if (d < 0.3 || d > 4) return null;
  const ux = dx / d, uz = dz / d; // from the foot of the steps towards the door
  for (const out of [0.55, 0.85, 0.35]) for (const side of [1.15, -1.15, 1.45, -1.45, 0.95, -0.95]) {
    const x = st.x - uz * side - ux * out, z = st.z + ux * side - uz * out;
    if (world.onSurface(x, z)) continue; // not on the porch, steps or a prop top
    const p = L.pathAt(x, z);
    if (p && p.d < p.w + 0.3) continue; // off the path and its stepping stones
    if (L.waterDepthAt(x, z) > 0.01) continue;
    const m = world.move(x, z, x, z, 0.3); // inside a collider (a prop, the porch skirt)? then it gets pushed
    if (Math.hypot(m.x - x, m.z - z) > 0.02) continue;
    return { x, z };
  }
  return null;
}

function topStep(world, buildings) {
  const B = buildings?.anchors || buildings || {};
  const st = B.porch?.steps, door = B.cabinDoor, top = B.porchFloorY;
  if (!st || !door || typeof top !== 'number') return null;
  const dx = door.x - st.x, dz = door.z - st.z, d = Math.hypot(dx, dz);
  if (d < 0.3 || d > 4) return null;
  const ux = dx / d, uz = dz / d; // from the foot of the steps towards the door
  const g = world.heightAt(st.x, st.z);
  // walk in: the highest tread below the porch floor, and the stretch of it along the walk
  let best = -Infinity, t0 = 0, t1 = 0;
  for (let t = 0; t <= d; t += 0.03) {
    const y = world.standHeight(st.x + ux * t, st.z + uz * t, top + 0.05);
    if (y < g + 0.08 || y > top - 0.04) continue;
    if (y > best + 0.02) {
      best = y;
      t0 = t1 = t;
    } else if (Math.abs(y - best) <= 0.02) t1 = t;
  }
  if (!Number.isFinite(best) || t1 - t0 < 0.12) return null;
  const tm = (t0 + t1) / 2;
  const cx = st.x + ux * tm, cz = st.z + uz * tm;
  for (const side of [0.34, -0.34, 0.24, -0.24, 0]) {
    const x = cx - uz * side, z = cz + ux * side;
    if (Math.abs(world.standHeight(x, z, top + 0.05) - best) < 0.03) return { x, z };
  }
  return null;
}

function napSpot(world, L, props, buildings, az) {
  const a = (az ?? 45) * DEG;
  const facing = Math.atan2(Math.sin(a), Math.cos(a)); // towards the camera
  const grass = grassBySteps(world, L, buildings);
  if (grass) return { x: grass.x, z: grass.z, yaw: facing + NAP_TURN, grass: true };
  const step = topStep(world, buildings);
  if (step) return { x: step.x, z: step.z, yaw: facing + NAP_TURN };
  const open = (props?.anchors?.porchCrates?.crates || []).find((c) => c.open);
  if (open) return { x: open.x, z: open.z, yaw: 2.3 };
  const pb = props?.anchors?.porchBench || props?.porchBench;
  if (pb?.seats?.length > 1) {
    const [x, , z] = pb.seats[1];
    return { x: x + 0.04, z, yaw: 2.3 };
  }
  const b = L.SITES.bench;
  for (const [dx, dz] of [[-1.25, 0.35], [1.0, 0.6], [0.0, 0.75]]) {
    const x = b.x + dx, z = b.z + dz;
    if (world.onSurface(x, z)) return { x, z, yaw: 2.3 };
  }
  return { x: b.x + 1.15, z: b.z + 0.3, yaw: 2.3 };
}

export async function build(ctx) {
  const { world, rig } = ctx;
  const L = ctx.layout;
  const fx = makeFx(ctx);
  const farmer = buildFarmer(ctx, fx);
  const cat = buildCat(ctx, fx);

  // the farmer starts in front of the porch, facing the camera; the cat is asleep by the bench
  const s = L.SITES.spawn;
  farmer.mover.place(s.x, s.z, (rig.goal.azimuth || 45) * DEG);
  const props = ctx.modules?.props;
  const perches = addPerches(world, props, ctx.modules?.buildings);
  cat.mover.perches = perches;
  cat.mover.rails = perches.filter((f) => f.tag === 'fenceTops' || f.tag === 'porchRail');
  // over the deep stream the stepping-stone crossing keeps both of them on the stones (props' anchors)
  const stones = (props?.anchors?.steppingStones || []).filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z));
  farmer.mover.stones = cat.mover.stones = stones;
  const nap = napSpot(world, L, props, ctx.modules?.buildings, rig.goal.azimuth || 45);
  cat.mover.place(nap.x, nap.z, nap.yaw);
  cat.mover.y = cat.mover.pos.y = world.standHeight(nap.x, nap.z);
  cat.setPosture('sleep', true);
  // napping in the grass: clear the blades and flowers right under the cat so it doesn't sleep behind them
  if (nap.grass) ctx.modules?.flora?.clearGround?.((x, z) => Math.hypot(x - nap.x, z - nap.z) < 0.42);
  // the character you are not playing is in the way (a soft obstacle)
  const farmerCol = world.addCollider({ x: s.x, z: s.z, r: 0.22 });
  const catCol = world.addCollider({ x: nap.x, z: nap.z, r: 0.24 });
  // soft pools on the ground (or the porch, dock, bridge) under both characters, from the engine's ground pools
  const ground = groundFor(ctx);
  // (a little wider than the critique's 0.32 x 0.24 m: the pools' outer half is a dither, so the solid core of
  // a smaller one hides under his boots)
  const farmerPool = ground.add({ x: s.x, z: s.z, rx: 0.42, rz: 0.3, strength: 1, lean: 0.08 });
  const catPool = ground.add({ x: nap.x, z: nap.z, rx: 0.26, rz: 0.44, strength: 0.95, lean: 0.06 });

  let controls = null;
  const tmp = new THREE.Vector3();
  // things to do a moment later (simulation time, so pausing and __isle.advance stay in step)
  const timers = [];
  const later = (t, fn) => timers.push({ t, fn });

  // the character you are not playing can be petted / greeted
  const catIt = world.addInteractable({
    id: 'chars.cat', pos: [nap.x, 0, nap.z], r: 0.4, label: 'Pet the cat', icon: 'hand', selfGesture: true,
    onInteract(actor) {
      const c = cat.mover.pos;
      if (actor?.kind === 'farmer') {
        controls.approach(farmer, c.x, c.z, 0.75, () => {
          farmer.actor.face(c.x, c.z);
          // crouch for a cat on the floor, a standing pat for one up on a bench; a reach if he can't get close
          const d = Math.hypot(c.x - farmer.mover.pos.x, c.z - farmer.mover.pos.z);
          const up = cat.mover.y > farmer.mover.y + 0.3;
          farmer.play(d > 1.0 || up ? 'reach' : 'pet', up && d <= 1.0 ? { dur: 1.3 } : {});
          wakeCat('purr');
          later(0.45, () => heartOver(cat, 0.42 * CAT_SCALE));
        });
      } else {
        wakeCat(cat.state.w.sleep > 0.5 ? 'yawn' : 'meow');
        heartOver(cat, 0.42 * CAT_SCALE);
        world.emit('meow', { x: c.x, z: c.z });
      }
    },
  });
  const farmerIt = world.addInteractable({
    id: 'chars.farmer', pos: [s.x, 0, s.z], r: 0.3, label: 'Say hello', icon: 'hand', selfGesture: true,
    onInteract(actor) {
      const f = farmer.mover.pos;
      if (actor?.kind === 'cat') {
        controls.approach(cat, f.x, f.z, 0.5, () => {
          cat.actor.face(f.x, f.z);
          cat.play('headbutt');
          farmer.actor.face(cat.mover.pos.x, cat.mover.pos.z);
          farmer.play('pet', { dur: 1.5 });
          world.emit('meow', { x: f.x, z: f.z });
          later(0.5, () => heartOver(cat, 0.45 * CAT_SCALE));
        });
      } else {
        // clicked in the free camera: he turns to the camera and waves
        const a = rig.azimuth * DEG;
        farmer.actor.face(f.x + Math.sin(a), f.z + Math.cos(a));
        farmer.play('wave');
      }
    },
  });

  // ---- seats: the farmer can sit on the porch bench, the lookout bench and the logs round the fire
  const A = props?.anchors || props || {};
  const seats = [];
  if (A.porchBench?.seats) for (const [x, y, z] of A.porchBench.seats) seats.push({ x, y, z, face: A.porchBench.ry || 0, at: 'porch' });
  for (const sx of A.lookoutBench?.seats || []) seats.push({ ...sx, at: 'lookout' });
  for (const sx of A.fireSeats || []) seats.push({ ...sx, at: 'fire' });
  /** walk to the free seat nearest (x, z) of a group and sit down */
  function sitNear(x, z, at) {
    let best = null, bd = Infinity;
    for (const st of seats) {
      if (at && st.at !== at) continue;
      // a seat the cat is sleeping on is taken
      if (Math.hypot(st.x - cat.mover.pos.x, st.z - cat.mover.pos.z) < 0.42 && cat.mover.y > st.y - 0.2) continue;
      const d = Math.hypot(st.x - x, st.z - z);
      if (d < bd) {
        bd = d;
        best = st;
      }
    }
    if (!best) return false;
    const f = best.face ?? 0;
    const fx = best.x + Math.sin(f) * 0.62, fz = best.z + Math.cos(f) * 0.62;
    controls.approach(farmer, fx, fz, 0.12, () => farmer.sitOn(best), 2.5);
    return true;
  }
  if (A.lookoutBench) {
    const lb = A.lookoutBench;
    world.addInteractable({ id: 'chars.sit-lookout', pos: [lb.x, lb.y, lb.z], r: 0.95, label: 'Sit on the bench', icon: 'sit', selfGesture: true, onInteract: (actor) => actor?.kind === 'farmer' && sitNear(actor.pos.x, actor.pos.z, 'lookout') });
  }
  const fireSeats = seats.filter((q) => q.at === 'fire');
  for (let i = 0; i + 1 < fireSeats.length; i += 2) {
    const a = fireSeats[i], b = fireSeats[i + 1];
    world.addInteractable({ id: `chars.sit-fire-${i / 2}`, pos: [(a.x + b.x) / 2, a.y, (a.z + b.z) / 2], r: 0.7, label: 'Sit by the fire', icon: 'sit', selfGesture: true, onInteract: (actor) => actor?.kind === 'farmer' && sitNear(actor.pos.x, actor.pos.z, 'fire') });
  }
  // "Sit on the porch" belongs to the buildings module: it tells whoever is playing to sit
  world.on((type, d) => {
    if (type !== 'building' || !d?.sit) return;
    if (d.actor?.kind === 'farmer') sitNear(farmer.mover.pos.x, farmer.mover.pos.z, 'porch');
    else if (d.actor?.kind === 'cat') {
      cat.setPosture('sit');
      cat.state.idleT = 2;
    }
  });

  /** keep a character's pool under its feet: on what it stands on, shrinking and fading while it is in the air */
  function poolUnder(m, pool, rx, rz, k) {
    const x = m.pos.x, z = m.pos.z;
    let y = m.y, lift = 0;
    if (m.air) {
      y = world.standHeight(x, z, m.y + 0.05);
      lift = Math.max(0, m.y - y);
    }
    const f = Math.max(0, 1 - lift / 1.4);
    pool.rx = rx * (0.6 + 0.4 * f);
    pool.rz = rz * (0.6 + 0.4 * f);
    // on open ground the engine lifts the pool to the highest of its extents (slopes); on the porch, dock,
    // bridge, a bench or a rail it sits at the height of the feet
    const onGround = Math.abs(y - world.heightAt(x, z)) < 0.06;
    pool.move(x, z, m.facing, onGround ? undefined : y, k * f);
  }

  function wakeCat(act) {
    if (cat.state.posture === 'sleep' || cat.state.posture === 'loaf') cat.setPosture('sit');
    cat.state.idleT = 3;
    cat.play(act);
    world.emit('purr', { x: cat.mover.pos.x, z: cat.mover.pos.z });
  }
  function heartOver(ch, h) {
    const p = ch.mover.pos;
    fx.heart(p.x, p.y + h, p.z);
  }

  controls = makeControls(ctx, { farmer, cat }, {
    onTakeCat() {
      // taking the cat over wakes it; it turns round to look at you
      if (cat.state.posture === 'sleep' || cat.state.posture === 'loaf') {
        cat.setPosture('sit');
        cat.state.idleT = 2;
      }
      const a = rig.goal.azimuth * DEG, p = cat.mover.pos;
      cat.actor.face(p.x + Math.sin(a), p.z + Math.cos(a));
    },
    afterUpdate(dt, mode) {
      // the idle one watches the active one; the active one glances at what it could use
      const fp = farmer.mover.pos, cp = cat.mover.pos;
      farmer.state.lookAt = mode === 'farmer' ? (controls.nearest && controls.nearest !== catIt ? controls.nearest.pos : Math.hypot(cp.x - fp.x, cp.z - fp.z) < 3.5 ? cp : null) : cp;
      cat.state.lookAt = mode === 'cat' ? (controls.nearest ? controls.nearest.pos : null) : tmp.set(fp.x, fp.y + 1.1, fp.z);
      catIt.pos.copy(cp);
      farmerIt.pos.copy(fp);
      catIt.enabled = mode !== 'cat';
      farmerIt.enabled = mode !== 'farmer';
      // obstacles: only the one you are not playing, and only on the same level
      farmerCol.x = fp.x;
      farmerCol.z = fp.z;
      catCol.x = cp.x;
      catCol.z = cp.z;
      farmerCol.enabled = mode !== 'farmer' && (mode !== 'cat' || Math.abs(fp.y - cp.y) < 0.4);
      catCol.enabled = mode !== 'cat' && (mode !== 'farmer' || Math.abs(fp.y - cp.y) < 0.4) && cat.mover.grounded;
      for (let i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) timers.splice(i, 1)[0].fn();
      }
      fx.update(dt);
    },
  });

  // skin only what can be seen (or cast a shadow into view)
  const near = (ch) => {
    const t = rig.target;
    const r = (ctx.engine.low.w / rig.ppu) * 0.75 + 12;
    return Math.hypot(ch.mover.pos.x - t.x, ch.mover.pos.z - t.z) < r;
  };

  return {
    controls,
    farmer: farmer.actor,
    cat: cat.actor,
    perches: perches.map((f) => f.tag),
    update() {},
    post() {
      if (near(farmer)) farmer.post();
      if (near(cat)) cat.post();
      // pools: a little rounder when the cat sits or curls up, fading as either leaves the ground
      const w = cat.state.w;
      const curl = Math.min(1, w.sit * 0.6 + w.loaf * 0.8 + w.sleep);
      poolUnder(farmer.mover, farmerPool, 0.42, 0.3, 1);
      poolUnder(cat.mover, catPool, 0.26 + 0.08 * curl + 0.04 * w.sleep, 0.44 - 0.1 * curl + 0.04 * w.sleep, 0.95);
    },
  };
}
