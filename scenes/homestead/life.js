import { Rng } from '../../engine/noise.js';
import { U } from '../../engine/material.js';
import { defineLifeRamps, SetBank, Conditions, PoolShadows, DeepPools, makeViewTest } from './life-kit.js';
import { buildChickens } from './life-chickens.js';
import { buildPond } from './life-pond.js';
import { buildSheep } from './life-sheep.js';
import { buildInsects } from './life-insects.js';
import { buildBirds } from './life-birds.js';
import { buildWild } from './life-wild.js';

// Creatures and ambient life for the Homestead: chickens, ducks, sheep, bees, butterflies,
// dragonflies, fireflies, songbirds, a flock over the mountains, crows, fish, frogs, a fox and an owl.
// Everything follows the time of day, the weather and the season.
//
// Simulation runs in update() (fixed steps); the creature meshes are posed once per rendered frame
// in post(), right before the engine draws. Creatures are instanced parts (one InstancedMesh per
// place + colour + primitive), refilled each frame without allocations.
//
// Sound events (world.emit): 'rooster', 'cluck', 'sheep', 'lamb', 'frog', 'owl', 'splash', 'chirp',
// 'caw', 'fox', each with { x, y, z, source: 'life' }. Sound zones: 'chickens', 'pond', 'sheep', 'bees'.

export async function build(ctx) {
  const t0 = performance.now();
  defineLifeRamps();
  const { scene, world, env, rig, layout: L } = ctx;
  const cond = new Conditions(env);
  const bank = new SetBank(scene);
  const K = {
    ctx,
    L,
    scene,
    world,
    env,
    rig,
    cond,
    bank,
    U,
    shadows: new PoolShadows(ctx, 96),
    deep: new DeepPools(ctx, 16), // the sheep's solid pools
    modules: ctx.modules || {},
    rng: new Rng(4242),
    emit: (type, pos) => world.emit(type, { x: pos.x, y: pos.y, z: pos.z, source: 'life' }),
  };
  K.view = makeViewTest(K);

  const systems = [];
  const add = (name, fn) => {
    try {
      const s = fn(K);
      s.name = name;
      systems.push(s);
      return s;
    } catch (e) {
      console.error(`[life] ${name} failed:`, e);
      return null;
    }
  };
  const chickens = add('chickens', buildChickens);
  const pond = add('pond', buildPond);
  const sheep = add('sheep', buildSheep);
  const insects = add('insects', buildInsects);
  const birds = add('birds', buildBirds);
  const wild = add('wild', buildWild);

  // tiny things vanish (and stop costing anything) when zoomed far out
  const farGroups = new Set(['farm', 'birds', 'pond', 'garden', 'woods', 'oak']);
  let time = 0;
  console.info(`[life] built in ${Math.round(performance.now() - t0)} ms`);

  const anchors = {
    chickens: chickens?.anchors || [],
    coopDoor: chickens?.door || null,
    ducks: pond?.anchors.ducks || [],
    frogs: pond?.anchors.frogs || [],
    fish: pond?.anchors.fish || null,
    lilyPads: pond?.anchors.lilyPads || null,
    sheep: sheep?.anchors || [],
    hives: insects?.anchors.hives || [],
    butterflies: insects?.anchors.butterflies || [],
    fireflies: insects?.anchors.fireflies || [],
    songbirds: birds?.anchors.songbirds || [],
    crows: birds?.anchors.crows || [],
    flock: birds?.anchors.flock || null,
    fox: wild?.anchors.fox || null,
    owl: wild?.anchors.owl || null,
  };
  /** every creature with a position, for the eggs and sound modules: [{ id, kind, pos }] */
  const creatures = [
    ...anchors.chickens, ...anchors.ducks, ...anchors.sheep, ...anchors.songbirds, ...anchors.crows, ...anchors.frogs,
    ...(anchors.fox ? [{ id: 'fox', kind: 'fox', pos: anchors.fox.pos }] : []),
    ...(anchors.owl ? [{ id: 'owl', kind: 'owl', pos: anchors.owl.pos }] : []),
  ];

  return {
    anchors,
    creatures,
    events: ['rooster', 'cluck', 'sheep', 'lamb', 'frog', 'owl', 'splash', 'chirp', 'caw', 'fox'],
    update(dt) {
      time += dt;
      cond.update(dt);
      for (const s of systems) {
        try {
          s.update?.(dt, time);
        } catch (e) {
          console.error(`[life] ${s.name} update failed:`, e);
          s.update = null;
        }
      }
    },
    post() {
      bank.begin();
      // zoomed far out the small creatures (and their pools) vanish; the sheep stay
      K.shadows.far = rig.ppu < 6;
      K.shadows.begin();
      K.deep.begin();
      for (const s of systems) {
        try {
          s.draw?.(time);
        } catch (e) {
          console.error(`[life] ${s.name} draw failed:`, e);
          s.draw = null;
        }
      }
      const far = rig.ppu < 6;
      K.shadows.end();
      K.deep.end();
      bank.end();
      for (const set of bank.list) if (far && farGroups.has(set.mesh.name.split(':')[1])) set.mesh.visible = false;
    },
    debug: { systems, bank, cond, K },
  };
}
