import { makeKit } from './eggs-kit.js';
import { goldenEgg, wishingWell, snowman, millMouse, yarnBall } from './eggs-farm.js';
import { fairyRing, caveCrystal, gnome, isletNest } from './eggs-wild.js';
import { farBalloon, bottleMap, sunsetSwing } from './eggs-far.js';

// Easter eggs for the Homestead: twelve little secrets for a curious player, found without a guide.
// Hidden things to spot, secret interactions, things that only happen at some hours, in some weather
// or seasons, and a couple only the cat can do. Each one registers with world.addEgg and calls
// world.findEgg when found (the HUD toasts it and counts). Found eggs are remembered in localStorage
// ('isle.eggs') and restored quietly on load, so the counter survives a reload without a toast.
//
//   eggs-kit.js   ramps, materials, sparkles, glows, time tests, interactables per character
//   eggs-farm.js  golden egg, wishing well, snowman, mill mouse, ball of yarn
//   eggs-wild.js  fairy ring, cave crystal, wandering gnome, islet nest
//   eggs-far.js   faraway balloon (summit telescope), bottle map and buried chest, sunset swing
//
// Returns { eggs: [{ id, name, hint, where, how }], get(id), update, debug }.
// World events for the sound module: 'eggs' { id, kind, x, y, z } with kind 'glint' | 'pop' | 'rise' |
// 'whoosh' | 'chime' | 'squeak' | 'snow' | 'splash' | 'dig' | 'bat' | 'chirp' | 'look'.

const BUILDERS = [
  ['golden egg', goldenEgg],
  ['wishing well', wishingWell],
  ['fairy ring', fairyRing],
  ['cave crystal', caveCrystal],
  ['faraway balloon', farBalloon],
  ['gnome', gnome],
  ['mill mouse', millMouse],
  ['treasure', bottleMap],
  ['snowman', snowman],
  ['sunset swing', sunsetSwing],
  ['islet nest', isletNest],
  ['yarn', yarnBall],
];

/** did the clock pass hour x going forward from a to b (both 0..24)? */
function passed(a, b, x) {
  const d = (b - a + 24) % 24;
  if (d <= 0 || d > 12) return false;
  const k = (x - a + 24) % 24;
  return k > 0 && k <= d;
}

export async function build(ctx) {
  const t0 = performance.now();
  const { world, env } = ctx;
  const K = makeKit(ctx);
  const list = [];
  for (const [name, fn] of BUILDERS) {
    try {
      const e = fn(K);
      if (!e) {
        console.warn(`[eggs] ${name}: skipped (what it hangs on is missing)`);
        continue;
      }
      list.push(e);
      world.addEgg({ id: e.id, name: e.name, hint: e.hint });
    } catch (err) {
      console.error(`[eggs] ${name} failed:`, err);
    }
  }
  K.restore();
  let lastHour = env.hour;
  console.info(`[eggs] ${list.length} eggs in ${Math.round(performance.now() - t0)} ms`);

  return {
    eggs: list.map(({ id, name, hint, where, how }) => ({ id, name, hint, where, how })),
    get: (id) => list.find((e) => e.id === id) || null,
    update(dt, t) {
      // an in-game day passes each time dawn breaks (05:00) while the clock runs forward
      const h = env.hour;
      if (passed(lastHour, h, 5)) K.day++;
      lastHour = h;
      K.tick(dt);
      for (const e of list) {
        if (!e.update) continue;
        try {
          e.update(dt, t);
        } catch (err) {
          console.error(`[eggs] ${e.id} update failed:`, err);
          e.update = null;
        }
      }
    },
    debug: {
      K,
      list,
      /** [{ id, found }] */
      state: () => list.map((e) => ({ id: e.id, found: K.isFound(e.id) })),
      saved: () => K.savedList(),
      reset: () => K.resetSaved(),
      nextDay: () => ++K.day,
      egg: (id) => list.find((e) => e.id === id) || null,
    },
  };
}
