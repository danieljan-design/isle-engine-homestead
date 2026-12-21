import * as THREE from 'three';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { Particles } from '../../engine/particles.js';
import { Builder, vary } from '../../engine/geo.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { Rng, clamp, smoothstep } from '../../engine/noise.js';

// Shared kit for the Easter eggs (eggs module): colour ramps, materials, a sparkle system, persistent
// glow dots, time-of-day tests, a camera-facing helper, interactables that know who is playing, and
// the found list kept in localStorage ('isle.eggs').

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const ease = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) * (1 - t);
export const back = (t) => {
  const s = 1.9;
  const u = t - 1;
  return 1 + u * u * ((s + 1) * u + s);
};
export { clamp, smoothstep };

// ---- colour ramps ---------------------------------------------------------------------------------------
// The eggs keep to ten ramps of their own ('eggs.' prefixed, dark and cool to light and warm) and reuse
// the shared core ramps (wood, bark, plaster, ink, snow, rock...) for everything else, so the palette stays
// modest. Core ramps are never redefined.
let rampsDone = false;
export function defineEggRamps() {
  if (rampsDone) return;
  rampsDone = true;
  defineRamp('eggs.gold', ['#2e1f0c', '#5a3c10', '#8c6216', '#c08f22', '#e8bd3c', '#fbe27a']);
  defineRamp('eggs.red', ['#320d12', '#5a161c', '#862424', '#b0352c', '#d24e38', '#ea7550']);
  defineRamp('eggs.blue', ['#111a2e', '#1a2848', '#253a66', '#335086', '#4868a4', '#6686c0']);
  defineRamp('eggs.skin', ['#4e2c22', '#7e4c3a', '#ac7254', '#d09676', '#e8b894']);
  defineRamp('eggs.pink', ['#4a2026', '#76384a', '#a25a64', '#c88080', '#e4a4a0']);
  defineRamp('eggs.glass', ['#0e2622', '#163e36', '#205a4a', '#327862', '#52987e', '#8cc4a8']);
  defineRamp('eggs.crystal', ['#1c1440', '#2c2266', '#423894', '#605ec0', '#8a90e0', '#c2d0f8']);
  defineRamp('eggs.orange', ['#461a0c', '#762c10', '#a84614', '#d4661e', '#f08a38']);
  defineRamp('eggs.sky', ['#29444f', '#3d6676', '#5a90a0', '#80b8c4', '#aedadf']);
  // the darker water ring the floating bottle sits in (round F; the same dark teal rim the ducks sit in)
  defineRamp('eggs.waterRing', ['#1f3f41', '#24484a', '#2b5153']);
}

// ---- materials ----------------------------------------------------------------------------------------
// Varying materials (ramp + ramp2 in one draw call, blend and tone per vertex) keep the egg props cheap.
const SOLID = { grain: 0.35, sunK: 0.52, skyK: 0.22, outline: 1 };
let mats = null;
export function eggMats() {
  if (mats) return mats;
  defineEggRamps();
  const V = (o) => makeVaryingMaterial({ ...SOLID, ...o });
  mats = {
    // golden egg and coins (gold + cream): a little emissive so they catch the eye at dawn and night
    gold: V({ ramp: 'eggs.gold', ramp2: 'plaster', grain: 0.18, sunK: 0.62, emissive: [0.32, 0.2, 0.04], emissiveDay: 0.18, emissiveNight: 0.5, glow: 0.5 }),
    // gnome: coat + beard, hat + skin, boots and belt + buckle
    gnomeA: V({ ramp: 'eggs.blue', ramp2: 'white', grain: 0.3 }),
    gnomeB: V({ ramp: 'eggs.red', ramp2: 'eggs.skin', grain: 0.25 }),
    gnomeC: V({ ramp: 'woodDark', ramp2: 'eggs.gold', grain: 0.25 }),
    // mouse: warm tan fur (reads on the grey door step) + pink ears, nose and tail
    mouse: V({ ramp: 'woodLight', ramp2: 'eggs.pink', grain: 0.25, lift: 0.1 }),
    hole: makeMaterial({ ramp: 'ink', grain: 0.2, outline: 0.6, sunK: 0.1, skyK: 0.05, lift: -0.1, snow: 0, wet: 0, shadowRecv: 0 }),
    // bottle: glass + cork; the map: paper + ink, water + land, the red mark
    // soft outline (round F): the floating bottle is about 2 art px tall at the play zoom, so a full-weight line
    // darkened every one of its pixels; its darker water ring draws the edge instead
    bottle: V({ ramp: 'eggs.glass', ramp2: 'woodLight', grain: 0.2, sunK: 0.6, lift: 0.06, snow: 0, outline: 0.3 }),
    // flat and unlit, flagged as water (outline -1) so the composite treats it like the pond round it
    waterRing: makeMaterial({ ramp: 'eggs.waterRing', grain: 0, mottle: 0, sunK: 0, skyK: 0, wrap: 0, lift: 0.5, outline: -1, speckle: 0, shadowRecv: 0, wet: 0, ditherW: 0, snow: 0 }),
    paper: V({ ramp: 'plaster', ramp2: 'woodDark', grain: 0.22, sunK: 0.15, skyK: 0.12, lift: 0.3, wrap: 1, outline: 1, snow: 0, wet: 0, shadowRecv: 0, emissive: [0.16, 0.14, 0.1], emissiveNight: 1, emissiveDay: 0 }),
    mapInk: V({ ramp: 'water', ramp2: 'grass', grain: 0.1, sunK: 0.1, skyK: 0.1, lift: 0.5, wrap: 1, outline: 0, snow: 0, wet: 0, shadowRecv: 0, emissive: [0.06, 0.09, 0.09], emissiveNight: 1, emissiveDay: 0 }),
    mapMark: makeMaterial({ ramp: 'eggs.red', grain: 0, sunK: 0.1, skyK: 0.1, lift: 0.62, wrap: 1, outline: 0, snow: 0, wet: 0, shadowRecv: 0, emissive: [0.2, 0.05, 0.03], emissiveDay: 0.2, emissiveNight: 1, glow: 0.35 }),
    // chest and dig spot: wood + iron, soil + stones
    chest: V({ ramp: 'wood', ramp2: 'metal', grain: 0.35, pattern: 'planks', patternSize: [0.5, 0.09], patternAmt: 0.7 }),
    soil: V({ ramp: 'soil', ramp2: 'rock', grain: 0.7, outline: 0.35, sunK: 0.45, skyK: 0.24, flat: true }),
    // cave: rock + moss, the dark inside, the crystal (violet + pale blue)
    rock: V({ ramp: 'rock', ramp2: 'grass', grain: 0.42, mottle: 0.45, mottleScale: 1.6, outline: 0.9, sunK: 0.55, flat: true }),
    cave: makeMaterial({ ramp: 'ink', grain: 0.25, outline: 0.2, sunK: 0.12, skyK: 0.05, lift: -0.06, snow: 0, wet: 0, lampK: 0.6 }),
    crystal: V({ ramp: 'eggs.crystal', ramp2: 'eggs.sky', grain: 0.12, sunK: 0.7, skyK: 0.2, lift: 0.1, flat: true, emissive: [0.16, 0.13, 0.42], emissiveDay: 0.25, emissiveNight: 0.8, glow: 0.9, snow: 0, wet: 0 }),
    // snowman: snow + coal, carrot + scarf, twigs (bark + straw)
    snow: V({ ramp: 'snow', ramp2: 'ink', grain: 0.22, sunK: 0.55, skyK: 0.3, snow: 0, wet: 0 }),
    trim: V({ ramp: 'eggs.orange', ramp2: 'eggs.red', grain: 0.3, snow: 0 }),
    twig: V({ ramp: 'bark', ramp2: 'woodLight', grain: 0.3, outline: 0.8, snow: 0.4 }),
    // nest: the robin (brown + orange breast), blue eggs (+ cream)
    bird: V({ ramp: 'wood', ramp2: 'eggs.orange', grain: 0.25, snow: 0 }),
    blueEgg: V({ ramp: 'eggs.sky', ramp2: 'plaster', grain: 0.15, outline: 0.6, snow: 0 }),
    // yarn ball (red + pale thread)
    yarn: V({ ramp: 'eggs.red', ramp2: 'plaster', grain: 0.4, outline: 1, snow: 0.3 }),
    // hot air balloon: envelope gores (red + cream, blue + cream), basket (wicker + iron), burner flame
    gore: V({ ramp: 'eggs.red', ramp2: 'plaster', grain: 0.25, sunK: 0.56, skyK: 0.26, wrap: 0.15, emissive: [0.34, 0.16, 0.06], emissiveDay: 0, emissiveNight: 0.55, glow: 0.15, snow: 0, wet: 0.4 }),
    gore2: V({ ramp: 'eggs.blue', ramp2: 'plaster', grain: 0.25, sunK: 0.56, skyK: 0.26, wrap: 0.15, emissive: [0.24, 0.16, 0.08], emissiveDay: 0, emissiveNight: 0.5, glow: 0.12, snow: 0, wet: 0.4 }),
    basket: V({ ramp: 'woodLight', ramp2: 'metal', grain: 0.35, pattern: 'planks', patternSize: [0.12, 0.06], patternAmt: 0.7, snow: 0 }),
    flame: makeMaterial({ ramp: 'eggs.gold', grain: 0.2, outline: 0, sunK: 0.1, skyK: 0, lift: 0.7, emissive: [1.4, 0.7, 0.2], emissiveDay: 0.5, emissiveNight: 1, glow: 1.6, snow: 0, wet: 0, shadowRecv: 0 }),
  };
  return mats;
}

/** a Builder whose geometry carries per-vertex light / blend (for the varying materials above) */
export class EBuilder extends Builder {
  /** add(geom, mat, matrix, light = 0, blend = 0) */
  add(geom, material, matrix = null, light = 0, blend = 0) {
    let g = geom;
    if (material?.vertexColors) {
      if (geom.attributes.color) {
        // the geometry brings its own per-vertex tone / blend: keep it, shift the tone
        g = geom.index ? geom.toNonIndexed() : geom.clone();
        if (light) {
          const c = g.attributes.color;
          for (let i = 0; i < c.count; i++) c.setX(i, c.getX(i) + light);
        }
      } else g = vary(geom.index ? geom.toNonIndexed() : geom.clone(), light, blend);
    }
    return super.add(g, material, matrix);
  }
  /** build, then optionally turn off shadows for the whole group */
  make(name, { castShadow = true } = {}) {
    const g = this.build({ name, castShadow });
    return g;
  }
}

/** disable or enable shadow casting on every mesh under o */
export function setShadow(o, on) {
  o.traverse((m) => {
    if (m.isMesh || m.isInstancedMesh) {
      if (on) m.layers.enable(LAYER_SHADOW);
      else m.layers.disable(LAYER_SHADOW);
    }
  });
}

// ---- sparkles and glows ---------------------------------------------------------------------------------
const colCache = new Map();
export function lin(hex) {
  let c = colCache.get(hex);
  if (!c) {
    c = hexToLinear(hex);
    colCache.set(hex, c);
  }
  return c;
}

/**
 * One-shot pixel particles for every egg: sparkles, glints, puffs, fluff, dirt. A glowing set (unlit,
 * feeds the bloom) and a lit set (takes the light of the hour). Particles fade their glow over life; the
 * per-particle data slot holds the starting glow (a number, so emitting allocates nothing).
 */
export class Fx {
  constructor(scene) {
    this.glow = new Particles({ capacity: 900, lit: 0, name: 'eggs:glow' });
    this.lit = new Particles({ capacity: 420, lit: 1, name: 'eggs:lit' });
    scene.add(this.glow.points, this.lit.points);
    this.o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, color: lin('#ffffff'), glow: 0, shape: 0, gravity: 0, drag: 0, data: 0 };
    this.step = (p) => {
      const f = p.age / Math.max(1e-3, p.life);
      const g0 = p.data || 0;
      p.glow = g0 * (1 - f * f);
      if (p.shape === 2 && f > 0.55 && p.size > 1) p.size -= 1;
      return true;
    };
  }
  /** emit({ x, y, z, vx, vy, vz, life, size, color (hex), glow, shape, gravity, drag }) on the glowing set */
  spark(x, y, z, o = {}, lit = false) {
    const e = this.o;
    e.x = x; e.y = y; e.z = z;
    e.vx = o.vx || 0; e.vy = o.vy || 0; e.vz = o.vz || 0;
    e.life = o.life ?? 0.8;
    e.size = o.size ?? 1;
    e.color = lin(o.color || '#fff4c8');
    e.glow = o.glow ?? 1;
    e.data = e.glow;
    e.shape = o.shape ?? 2;
    e.gravity = o.gravity || 0;
    e.drag = o.drag || 0;
    return (lit ? this.lit : this.glow).emit(e);
  }
  /** a ring / ball of n sparkles flying outwards from (x, y, z) */
  burst(x, y, z, n, o = {}) {
    const sp = o.speed ?? 0.8;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const u = Math.random() * 2 - 1;
      const k = Math.sqrt(1 - u * u);
      const s = sp * (0.5 + Math.random() * 0.6);
      this.spark(x, y, z, {
        ...o,
        vx: Math.cos(a) * k * s,
        vy: (o.up ?? 0.4) + u * s * (o.flat ? 0.3 : 1),
        vz: Math.sin(a) * k * s,
        life: (o.life ?? 0.7) * (0.7 + Math.random() * 0.6),
        color: Array.isArray(o.colors) ? o.colors[i % o.colors.length] : o.color,
        size: o.sizes ? o.sizes[i % o.sizes.length] : o.size,
        shape: o.shapes ? o.shapes[i % o.shapes.length] : o.shape,
      }, !!o.lit);
    }
  }
  update(dt) {
    this.glow.update(dt, this.step);
    this.lit.update(dt, this.step);
  }
}

/** persistent glow dots refilled every frame (fairy ring caps, fireflies, crystal shimmer) */
export class Glows {
  constructor(scene, capacity, name, lit = 0) {
    this.p = new Particles({ capacity, lit, name });
    scene.add(this.p.points);
    this.n = 0;
  }
  begin() {
    this.n = 0;
  }
  add(x, y, z, size, glow, c, shape = 0) {
    const p = this.p;
    if (this.n >= p.capacity) return;
    const i = this.n++;
    p.x[i] = x; p.y[i] = y; p.z[i] = z;
    p.size[i] = size; p.glow[i] = glow; p.shape[i] = shape;
    p.r[i] = c[0]; p.g[i] = c[1]; p.b[i] = c[2];
  }
  end() {
    this.p.count = this.n;
    this.p.flush();
  }
}

// ---- the kit ------------------------------------------------------------------------------------------------
const STORE = 'isle.eggs';

export function makeKit(ctx) {
  const { engine, rig, env, world, scene, layout: L } = ctx;
  const modules = ctx.modules || {};
  const fx = new Fx(scene);
  const M = eggMats();
  const rng = new Rng(20251105);
  const tmpP = { x: 0, y: 0, z: 0 };
  const axes = { right: new THREE.Vector3(), up: new THREE.Vector3(), off: new THREE.Vector3(), az: -1, el: -1 };

  // found list (survives reloads); ids, in the order they were found
  let saved = [];
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || '[]');
    saved = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    saved = [];
  }
  const save = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch {
      // private mode or storage full: the counter just won't survive a reload
    }
  };

  const its = [];
  const K = {
    ctx, engine, rig, env, world, scene, L, modules, fx, M, rng,
    TAU,
    day: 0,
    time: 0,
    get controls() {
      return modules.characters?.controls || ctx.app?.controls || null;
    },
    /** 'farmer' | 'cat' | 'camera' */
    get mode() {
      return this.controls?.mode || 'camera';
    },
    /** the character being played ({ kind, pos, ... }) or null in the free camera */
    get actor() {
      return world.actor || null;
    },
    hour: () => env.hour,
    isNight: () => env.hour >= 20.0 || env.hour < 4.9,
    isDawn: () => env.hour >= 5.0 && env.hour < 8.75,
    isSunset: () => env.hour >= 17.2 && env.hour < 19.9,
    isMidnight: () => env.hour >= 21.75 || env.hour < 3.0,
    clearSky: () => (env.weights?.clear ?? 0) > 0.6,
    rainy: () => (env.weights?.rain ?? 0) + (env.weights?.storm ?? 0) > 0.35,
    snowLying: () => env.snowCover > 0.55,

    /** mark an egg found: the HUD toasts it once; remembered across reloads */
    found(id) {
      if (!world.findEgg(id)) return false;
      if (!saved.includes(id)) saved.push(id);
      save();
      return true;
    },
    isFound: (id) => !!world.eggs.get(id)?.found,
    /** restore what was found before a reload, silently (no toast) */
    restore() {
      for (const id of saved) {
        const e = world.eggs.get(id);
        if (e) e.found = true;
      }
    },
    resetSaved() {
      saved = [];
      save();
      for (const e of world.eggs.values()) e.found = false;
    },
    savedList: () => saved.slice(),

    /** a sound / event hook for the sound module: world event 'eggs' { id, kind, x, y, z } */
    emit(id, kind, p) {
      world.emit('eggs', { id, kind, x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0, source: 'eggs' });
    },

    /** camera axes from the rig (screen right, screen up, towards the camera), cached per view */
    view() {
      if (axes.az !== rig.azimuth || axes.el !== rig.elevation) {
        const a = rig.azimuth * DEG, e = rig.elevation * DEG;
        axes.off.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
        axes.right.set(Math.cos(a), 0, -Math.sin(a));
        axes.up.set(-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e));
        axes.az = rig.azimuth;
        axes.el = rig.elevation;
      }
      return axes;
    },
    /** turn an object so its local +z faces the camera (and +y is screen up) */
    billboard(o) {
      o.rotation.set(-rig.elevation * DEG, rig.azimuth * DEG, 0, 'YXZ');
    },
    /** is p on screen, inside the central fx / fy share of the canvas (0.5 = middle half)? */
    onScreen(p, fx2 = 1, fy2 = 1) {
      const s = engine.project(p, rig, tmpP);
      if (!(s.z > -1 && s.z < 1)) return false;
      const W = engine.out.cssW, H = engine.out.cssH;
      return Math.abs(s.x - W / 2) < (W / 2) * fx2 && Math.abs(s.y - H / 2) < (H / 2) * fy2;
    },
    /** distance on the ground from the played character to (x, z), Infinity in the free camera */
    near(x, z) {
      const a = world.actor;
      return a ? Math.hypot(a.pos.x - x, a.pos.z - z) : Infinity;
    },

    /**
     * An interactable that knows who may use it and what it says to each:
     *   { id, pos, r, label, labels: { farmer, cat, camera }, who: ['farmer', 'cat', 'camera'], when(), onUse(actor) }
     */
    interact(o) {
      const who = o.who || ['farmer', 'cat', 'camera'];
      const it = world.addInteractable({
        id: o.id,
        pos: o.pos,
        r: o.r ?? 0.6,
        label: o.label || 'Look',
        icon: o.icon || 'hand',
        promptH: o.promptH,
        gesture: o.gesture,
        selfGesture: o.selfGesture,
        onInteract(actor) {
          const kind = actor?.kind || 'camera';
          if (!who.includes(kind)) return;
          if (o.when && !o.when()) return;
          o.onUse?.(actor, kind);
        },
      });
      it._eggs = { who, labels: o.labels || null, base: o.label || 'Look', when: o.when || null };
      its.push(it);
      return it;
    },

    /** a point light that starts off; set .intensity / .on as you like */
    light(o) {
      return engine.addLight({ radius: 3, color: '#ffd27a', intensity: 1, flicker: 0, night: false, on: false, ...o });
    },

    /** called every frame by eggs.js before the eggs update */
    tick(dt) {
      K.time += dt;
      const kind = K.mode;
      for (const it of its) {
        const e = it._eggs;
        let ok = e.who.includes(kind);
        if (ok && e.when) ok = !!e.when();
        it.enabled = ok;
        if (ok && e.labels) {
          const l = e.labels[kind] || e.base;
          if (l !== it.label) it.label = l;
        }
      }
      fx.update(dt);
    },
  };
  return K;
}

/** world-space point on a local frame: origin (x, y, z), yaw theta (three.js rotation.y) */
export function framePoint(o, theta, lx, ly, lz, out = new THREE.Vector3()) {
  const c = Math.cos(theta), s = Math.sin(theta);
  return out.set(o.x + lx * c + lz * s, o.y + ly, o.z - lx * s + lz * c);
}

export { U };
