import * as L from './layout.js';

// Homestead: a cozy farmstead on a floating island. This file only wires the modules together.
// Each module exports build(ctx) and may return { update(dt, t), post(post, env), ... }.
// A module that fails is logged and skipped, so one broken part never takes the island down.
// Build only some modules with ?only=terrain,flora (handy while working on one part).

export const MODULES = ['terrain', 'water', 'flora', 'buildings', 'props', 'life', 'sky', 'characters', 'eggs', 'sound'];

export async function build(ctx) {
  const { world, params, rig } = ctx;
  ctx.layout = L;
  world.bounds = L.BOUNDS;
  world.heightAt = L.height;
  world.surfaceAt = (x, z) => (world.onSurface(x, z) ? 'wood' : L.surfaceAt(x, z));
  world.walkable = (x, z) => {
    if (world.onSurface(x, z)) return true;
    if (L.edgeDist(x, z) < 0.7) return false;
    if (L.waterDepthAt(x, z) > 0.35) return false;
    const p = L.pathAt(x, z);
    return p.d < p.w + 0.4 || L.slopeAt(x, z) < 38;
  };

  const only = params?.get('only')?.split(',').map((s) => s.trim());
  const skip = params?.get('skip')?.split(',').map((s) => s.trim()) || [];
  const apis = [];
  ctx.modules = {};
  for (const name of MODULES) {
    if ((only && !only.includes(name)) || skip.includes(name)) continue;
    const t0 = performance.now();
    try {
      const mod = await import(`./${name}.js`);
      const api = (await mod.build(ctx)) || {};
      api.name = name;
      apis.push(api);
      ctx.modules[name] = api;
      console.info(`[homestead] ${name}: ${Math.round(performance.now() - t0)} ms`);
    } catch (e) {
      console.error(`[homestead] module "${name}" failed:`, e);
    }
  }

  const s = L.SITES.spawn;
  rig.goal.target.set(s.x + 2, L.height(s.x, s.z), s.z - 2);
  rig.goal.ppu = 18;
  rig.goal.azimuth = 45;
  rig.cut();

  return {
    modules: apis,
    layout: L, // the plan, read only (the HUD's place card names the areas from it)
    controls: ctx.modules.characters?.controls || null,
    update(dt, t) {
      for (const a of apis) a.update?.(dt, t);
    },
    post(post, env) {
      for (const a of apis) a.post?.(post, env);
    },
  };
}
