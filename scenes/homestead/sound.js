import { Rng } from '../../engine/noise.js';
import { clamp, smooth, db } from './sound-dsp.js';
import { Bank, RECIPES, WARM_ORDER } from './sound-voices.js';
import { Mixer, Bed, Channel } from './sound-mixer.js';

// Ambient sound for the Homestead: a calm, fully synthesised soundscape (WebAudio, no files).
//
//   beds    wind (follows the weather and the zoom), forest rustle and pine sough near trees, rain
//           light to heavy (and on the roofs nearby), storm thunder after 'lightning' (late by
//           distance), the snow hush, crickets, tree crickets and katydids on warm nights,
//           a spring frog chorus by the pond, birdsong by day (seasons, dawn chorus, weather)
//   zones   world.zones: river, waterfall, pond, chickens, bees, windmill, sheep, forest, fire, wind,
//           heard by distance from the listener (the player, else the camera target; the ear lifts
//           as the camera zooms out, so the whole island blends into one soft mix)
//   events  world events from life, characters, buildings, props, eggs and the HUD (see onWorld)
//
// Files: sound-dsp.js (DSP kit), sound-voices.js (every sound as a recipe + the Bank that renders
// them), sound-worker.js (renders the Bank off the main thread), sound-mixer.js (the node graph),
// sound-check.js (offline test renders and sound sheets, loaded only on demand).
// The AudioContext starts on the first user gesture; app.muted (the HUD owns M) and the 'mute'
// event are respected; the context is suspended while the tab is hidden or the sound is muted.
// No audio work happens before that first gesture (headless shots and benches pay nothing).
//
// API (ctx.modules.sound): play(key, { bus, x, y, z, db, reach, wet }) any recipe from
// sound-voices.js at a spot (or at the listener), start(), running, levels() (bus dBFS from
// AnalyserNodes), check() -> { render(name), meter(name, s), sheet(name) } for test renders.

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const TICK = 0.05; // control rate (s)
const LOOK = 0.12; // live scheduling window ahead of the audio clock (s)
export const VOLUME = 1.0; // master fader
export const TRIM = 0.72; // after the limiter: cancels the +2.85 dB make-up gain WebAudio's compressor adds
// bus faders (dB): the overall balance of the mix
export const MIX = { wind: 3, rain: -6, storm: 4, water: 5, forest: 6, birds: 9, night: 5, animals: 8, places: 9, foley: 12, ui: 6 };
const CHIME = db(-16); // an Easter egg found

// one-shots from world events: bus, recipe key, level at the source (dB), reach (m), reverb at distance
const ev = (bus, key, d, reach, wet) => ({ bus, key, g: db(d), reach, wet });
const EV = {
  rooster: ev('animals', 'rooster', -20, 85, 0.35),
  cluck: ev('animals', 'cluck', -21, 20, 0.15),
  sheep: ev('animals', 'sheep', -17, 55, 0.3),
  lamb: ev('animals', 'lamb', -18, 45, 0.3),
  frog: ev('night', 'ribbit', -20, 30, 0.2),
  owl: ev('night', 'owl', -17, 75, 0.55),
  splash: ev('water', 'splash', -19, 26, 0.18),
  chirp: ev('birds', 'chirp', -23, 24, 0.2),
  caw: ev('birds', 'caw', -20, 65, 0.35),
  fox: ev('night', 'fox', -21, 55, 0.45),
};
const E = {
  step: ev('foley', '', -24, 16, 0.04),
  paw: ev('foley', '', -33, 9, 0.03),
  jump: ev('foley', 'jump', -31, 9, 0.03),
  landCat: ev('foley', 'land.cat', -30, 9, 0.03),
  landFarmer: ev('foley', 'land.farmer', -22, 14, 0.04),
  meow: ev('foley', 'meow', -20, 26, 0.1),
  purr: ev('foley', 'purr', -25, 7, 0.02),
  tock: ev('foley', 'tock', -29, 12, 0.05),
  door: ev('places', 'door.open', -19, 28, 0.15),
  mill: ev('places', 'mill.open', -19, 30, 0.2),
  hatch: ev('places', 'hatch.open', -22, 22, 0.12),
  nest: ev('places', 'nest.open', -24, 16, 0.08),
  hive: ev('places', 'hive', -22, 18, 0.08),
  well: ev('places', 'well', -19, 26, 0.12),
  bench: ev('places', 'bench', -26, 12, 0.05),
  swing: ev('places', 'swing', -23, 24, 0.12),
  fire: ev('places', 'fire.light', -21, 22, 0.1),
  murmur: ev('animals', 'murmur', -25, 18, 0.12),
  quack: ev('water', 'quack', -24, 40, 0.25),
  munch: ev('animals', 'munch', -27, 9, 0.04),
  flyby: ev('places', 'flyby', -25, 10, 0.03),
  pop: ev('places', 'pop', -25, 18, 0.06),
  whoosh: ev('places', 'whoosh', -24, 40, 0.15),
  creak: ev('places', 'millcreak', -26, 34, 0.18),
  drip: ev('forest', 'drip', -27, 20, 0.25),
  snow: ev('forest', 'snowthump', -23, 34, 0.25),
};
// Easter egg moments (world event 'eggs' { id, kind, x, y, z } from the eggs module), by kind.
// 'chime' comes with the HUD's found-chime, so it only adds a soft sparkle at the spot.
const EGG = {
  glint: ev('places', 'glint', -27, 16, 0.25),
  chime: ev('places', 'glint', -24, 30, 0.35),
  pop: ev('places', 'egg.pop', -24, 22, 0.15),
  rise: ev('places', 'rise', -23, 30, 0.35),
  whoosh: ev('places', 'whoosh', -21, 45, 0.25),
  squeak: ev('animals', 'squeak', -27, 12, 0.08),
  snow: ev('forest', 'snowthump', -22, 25, 0.2),
  splash: ev('water', 'splash', -19, 30, 0.2),
  dig: ev('foley', 'dig', -23, 14, 0.05),
  bat: ev('foley', 'land.cat', -28, 9, 0.03),
  chirp: ev('birds', 'chirp', -21, 30, 0.2),
  look: ev('places', 'scope', -25, 10, 0.04),
};
const SURFACES = ['grass', 'dirt', 'stone', 'wood', 'water', 'sand', 'snow', 'mud'];
const STEP_KEY = { farmer: {}, cat: {} };
for (const s of SURFACES) {
  STEP_KEY.farmer[s] = `step.${s}`;
  STEP_KEY.cat[s] = `paw.${s}`;
}
// interactables that make their own sound (through 'building' / 'props' events) or none
const QUIET_IDS = new Set(['cabin-door', 'porch', 'mill-door', 'coop-door', 'coop-nest', 'well-crank', 'props.swing', 'props.fire', 'chars.cat', 'chars.farmer']);

// songbirds: key, weight by season (spring, summer, autumn, winter), dawn boost, level dB, reach m
const SPECIES = [
  ['b.whistler', 1.0, 0.8, 0.2, 0, 1.6, -21, 75],
  ['b.robin', 1.0, 0.7, 0.4, 0, 1.9, -21, 65],
  ['b.chickadee', 0.6, 0.45, 0.7, 1.0, 1, -22, 55],
  ['b.trill', 0.8, 0.6, 0.15, 0, 1.2, -24, 45],
  ['b.wren', 0.7, 0.6, 0.35, 0.1, 1.2, -24, 40],
  ['b.dove', 0.3, 0.35, 0.15, 0, 1.2, -21, 60],
  ['b.cuckoo', 0.35, 0.05, 0, 0, 1, -22, 95],
  ['b.tsee', 0.1, 0, 0.3, 0.8, 1, -27, 30],
  ['b.nuthatch', 0.1, 0.05, 0.3, 0.6, 1, -24, 40],
];
const ZONE_KINDS = ['river', 'waterfall', 'pond', 'chickens', 'bees', 'windmill', 'sheep', 'forest', 'fire', 'wind'];

/** air absorption and obstruction: a darker sound from farther away */
const lpOf = (d) => clamp(18000 * Math.exp(-d / 32), 1400, 18000);

/** smooth distance falloff: 1 near, 0 at r */
function falloff(d, r) {
  const x = d / r;
  return x >= 1 ? 0 : (1 - x) * (1 - x) * (1 + 2 * x);
}

/** Poisson events with a rate that may change every tick (no allocations) */
class Proc {
  constructor(rand) {
    this.rand = rand;
    this.acc = 0;
    this.th = -Math.log(1 - rand());
    this.times = new Float64Array(16);
    this.n = 0;
  }
  run(rate, tA, tB) {
    this.n = 0;
    if (!(rate > 0) || tB <= tA) return 0;
    let t = tA;
    while (this.n < this.times.length) {
      const need = (this.th - this.acc) / rate;
      if (t + need > tB) {
        this.acc += rate * (tB - t);
        break;
      }
      t += need;
      this.times[this.n++] = t;
      this.acc = 0;
      this.th = -Math.log(1 - this.rand());
    }
    return this.n;
  }
}

class Soundscape {
  constructor(ctx) {
    this.ctx = ctx;
    this.app = ctx.app;
    this.env = ctx.env;
    this.world = ctx.world;
    this.rig = ctx.rig;
    this.L = ctx.layout;
    this.mods = ctx.modules || {};
    this.ac = null;
    this.mix = null;
    this.banks = new Map();
    this.worker = null;
    this.rng = new Rng((Date.now() ^ 0x5eed5) >>> 0);
    this.rand = () => this.rng.next();
    this.started = false;
    this.hidden = typeof document !== 'undefined' && document.hidden;
    this.mutedV = this.readMuted();
    this.off = null; // offline render { mix, t }
    this.acc = 0;
    this.schedT = 0;
    this.lis = { x: 0, y: 0, z: 0, rx: 1, rz: 0, ear: 0, zoom: 0, ppu: 18 };
    this.s = {}; // conditions this tick
    this.zk = {};
    for (const k of ZONE_KINDS) this.zk[k] = { w: 0, p: 0, d: 0, best: 0, x: 0, y: 0, z: 0, G: 0, pan: 0, dist: 99 };
    this.zk.pondFar = { w: 0, p: 0, d: 0, best: 0, x: 0, y: 0, z: 0, G: 0, pan: 0, dist: 99 };
    this.zk.sheepNear = { w: 0, p: 0, d: 0, best: 0, x: 0, y: 0, z: 0, G: 0, pan: 0, dist: 99 };
    this.zkList = Object.values(this.zk);
    const P = () => new Proc(this.rand);
    this.pr = { bird: P(), drop: P(), drip: P(), snow: P(), murmur: P(), pop: P(), flyby: P(), creak: P(), munch: P(), quack: P() };
    this.gust = 0.5;
    this.gustN = 0;
    this.reply = { t: -1, sp: 0 };
    this.pend = { nest: -1, nestPos: null, cluck: -1, cluckPos: null };
    this.swing = { t0: -1, k: 0, om: 1.6 };
    this.wellUntil = -1;
    this.lastClick = -1;
    this.lastCrack = -1e9;
    this.lastQ = -1;
    this.P = { x: 0, y: 0, z: 0 };
    this.geo = this.prepGeo();
    this.onVis = () => {
      this.hidden = document.hidden;
      this.applyRun();
    };
  }

  // ---- state -------------------------------------------------------------------------------------
  readMuted() {
    if (this.app && this.app.muted !== undefined) return !!this.app.muted;
    try {
      return localStorage.getItem('isle.muted') === '1';
    } catch (e) {
      return false;
    }
  }
  get muted() {
    return this.app && this.app.muted !== undefined ? !!this.app.muted : this.mutedV;
  }
  /** the mixer events and beds go to: the offline one while a test render runs */
  get M() {
    return this.off ? this.off.mix : this.mix;
  }
  now() {
    return this.off ? this.off.t : this.ac.currentTime;
  }
  live() {
    if (this.off) return true;
    return this.started && !this.muted && !this.hidden && this.ac && this.ac.state === 'running';
  }

  bankFor(sr) {
    let b = this.banks.get(sr);
    if (!b) {
      b = new Bank(sr);
      this.banks.set(sr, b);
    }
    return b;
  }

  // ---- starting, muting, the tab -----------------------------------------------------------------
  async start() {
    if (this.started) {
      this.applyRun();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ac = new AC({ latencyHint: 'balanced' });
    } catch (e) {
      return false;
    }
    this.started = true;
    const bank = this.bankFor(this.ac.sampleRate);
    for (const k of WARM_ORDER) bank.want(k);
    for (const k of Object.keys(RECIPES)) bank.want(k);
    this.startWorker(bank);
    this.mix = new Mixer(this.ac, bank, this.rand);
    this.mix.g = this.buildGraph(this.mix);
    this.mix.trim.gain.value = TRIM;
    document.addEventListener('visibilitychange', this.onVis);
    this.schedT = 0;
    await this.applyRun();
    return this.ac.state === 'running';
  }

  /** run or pause the context to match mute and visibility (fades so nothing clicks) */
  async applyRun() {
    if (!this.ac) return;
    this.wasMuted = this.muted;
    const on = !this.muted && !this.hidden;
    const t = this.ac.currentTime;
    const m = this.mix.master.gain;
    if (on) {
      clearTimeout(this.susT);
      if (this.ac.state !== 'running') {
        try {
          await this.ac.resume();
        } catch (e) {
          /* not allowed yet */
        }
      }
      const t1 = this.ac.currentTime;
      m.cancelScheduledValues(t1);
      m.setValueAtTime(m.value, t1);
      m.setTargetAtTime(VOLUME, t1, 0.7);
      this.acc = 0;
      this.schedT = 0;
    } else {
      m.cancelScheduledValues(t);
      m.setValueAtTime(m.value, t);
      m.setTargetAtTime(0, t, 0.08);
      clearTimeout(this.susT);
      this.susT = setTimeout(() => {
        if ((this.muted || this.hidden) && this.ac.state === 'running') this.ac.suspend().catch(() => {});
      }, 450);
    }
  }

  setMuted(v) {
    this.mutedV = !!v;
    if (!this.started) {
      if (!this.mutedV) this.start();
      return;
    }
    this.applyRun();
  }

  /** background rendering of the sound bank (keeps the main thread free); falls back to time slices */
  startWorker(bank) {
    if (typeof Worker === 'undefined') return;
    try {
      const w = new Worker(new URL('./sound-worker.js', import.meta.url), { type: 'module' });
      bank.attachWorker(w);
      this.worker = w;
    } catch (e) {
      this.worker = null;
    }
  }

  // ---- geometry: forest density, trees to sing from, roofs for the rain ---------------------------
  prepGeo() {
    const L = this.L;
    const B = L?.BOUNDS || { x0: -80, x1: 80, z0: -80, z1: 80 };
    const cs = 4;
    const nx = Math.ceil((B.x1 - B.x0) / cs) + 1, nz = Math.ceil((B.z1 - B.z0) / cs) + 1;
    const dec = new Float32Array(nx * nz), pine = new Float32Array(nx * nz);
    const cell = (x, z) => {
      const i = clamp(Math.floor((x - B.x0) / cs), 0, nx - 1), j = clamp(Math.floor((z - B.z0) / cs), 0, nz - 1);
      return j * nx + i;
    };
    const trees = this.mods.flora?.trees || [];
    if (trees.length) {
      for (const t of trees) (t.kind === 'pine' ? pine : dec)[cell(t.x, t.z)] += 1;
    } else if (L?.zones) {
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const x = B.x0 + (i + 0.5) * cs, z = B.z0 + (j + 0.5) * cs;
          dec[j * nx + i] = Math.max(L.zones.woods(x, z), L.zones.birch(x, z)) * 0.8;
          pine[j * nx + i] = L.zones.pine(x, z) * 0.8;
        }
      }
    }
    const blur = (g) => {
      const tmp = new Float32Array(g.length);
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            let s = 0, n = 0;
            for (let k = -2; k <= 2; k++) {
              const ii = i + k;
              if (ii < 0 || ii >= nx) continue;
              s += g[j * nx + ii];
              n++;
            }
            tmp[j * nx + i] = s / n;
          }
        }
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            let s = 0, n = 0;
            for (let k = -2; k <= 2; k++) {
              const jj = j + k;
              if (jj < 0 || jj >= nz) continue;
              s += tmp[jj * nx + i];
              n++;
            }
            g[j * nx + i] = s / n;
          }
        }
      }
      for (let i = 0; i < g.length; i++) g[i] = 1 - Math.exp(-g[i] * 1.6);
    };
    blur(dec);
    blur(pine);
    // trees bucketed in 10 m cells (birds sing from their crowns)
    const tc = 10;
    const tx = Math.ceil((B.x1 - B.x0) / tc) + 1, tz = Math.ceil((B.z1 - B.z0) / tc) + 1;
    const counts = new Int32Array(tx * tz + 1);
    const tcell = (x, z) => clamp(Math.floor((z - B.z0) / tc), 0, tz - 1) * tx + clamp(Math.floor((x - B.x0) / tc), 0, tx - 1);
    for (const t of trees) counts[tcell(t.x, t.z) + 1]++;
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    const items = new Int32Array(trees.length);
    const fill = counts.slice();
    trees.forEach((t, k) => (items[fill[tcell(t.x, t.z)]++] = k));
    const TX = new Float32Array(trees.length), TY = new Float32Array(trees.length), TZ = new Float32Array(trees.length);
    trees.forEach((t, k) => {
      TX[k] = t.x;
      TY[k] = (t.top ?? t.y + 6) - 0.6;
      TZ[k] = t.z;
    });
    // roofs: cabin, coop, windmill, shelter
    const A = this.mods.buildings?.anchors || {};
    const S = L?.SITES || {};
    const roofs = [];
    if (A.cabin) roofs.push({ x: A.cabin.x, z: A.cabin.z, hw: A.cabin.w / 2 + 1.2, hd: A.cabin.d / 2 + 2.2 });
    else if (S.cabin) roofs.push({ x: S.cabin.x, z: S.cabin.z, hw: S.cabin.w / 2 + 1.2, hd: S.cabin.d / 2 + 2.2 });
    for (const p of [A.coop || S.coop, A.windmill || S.windmill, A.shelter || S.shelter]) if (p) roofs.push({ x: p.x, z: p.z, hw: 2.4, hd: 2.4 });
    return { B, cs, nx, nz, dec, pine, tc, tx, tz, counts, items, TX, TY, TZ, n: trees.length, roofs };
  }

  /** forest density (deciduous, pine) at x, z: bilinear lookup in the blurred grids */
  forestAt(x, z) {
    const G = this.geo;
    const fx = clamp((x - G.B.x0) / G.cs - 0.5, 0, G.nx - 1.001), fz = clamp((z - G.B.z0) / G.cs - 0.5, 0, G.nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const k = j * G.nx + i, k2 = k + G.nx;
    const D = G.dec, P = G.pine;
    this.s.dec = (D[k] * (1 - u) + D[k + 1] * u) * (1 - v) + (D[k2] * (1 - u) + D[k2 + 1] * u) * v;
    this.s.pine = (P[k] * (1 - u) + P[k + 1] * u) * (1 - v) + (P[k2] * (1 - u) + P[k2 + 1] * u) * v;
  }

  /** a perch for a singing bird: a tree crown near the listener (into this.P); false = open ground */
  perch(minD, maxD) {
    const G = this.geo, Ls = this.lis, P = this.P;
    for (let k = 0; k < 6; k++) {
      const a = this.rand() * TAU, d = minD + (maxD - minD) * Math.pow(this.rand(), 0.8);
      const x = Ls.x + Math.cos(a) * d, z = Ls.z + Math.sin(a) * d;
      if (!G.n) break;
      const ci = clamp(Math.floor((z - G.B.z0) / G.tc), 0, G.tz - 1) * G.tx + clamp(Math.floor((x - G.B.x0) / G.tc), 0, G.tx - 1);
      const n = G.counts[ci + 1] - G.counts[ci];
      if (n > 0) {
        const t = G.items[G.counts[ci] + Math.floor(this.rand() * n)];
        P.x = G.TX[t];
        P.y = G.TY[t];
        P.z = G.TZ[t];
        return true;
      }
    }
    const a = this.rand() * TAU, d = minD + (maxD - minD) * this.rand();
    P.x = Ls.x + Math.cos(a) * d;
    P.z = Ls.z + Math.sin(a) * d;
    P.y = (this.world.heightAt?.(P.x, P.z) ?? Ls.y) + 2;
    return false;
  }

  // ---- the node graph (per mixer: live or offline) -------------------------------------------------
  buildGraph(mx) {
    const B = mx.bus;
    const ch = (bus) => new Channel(mx, B[bus]);
    const g = {};
    for (const [name, d] of Object.entries(MIX)) if (B[name]) B[name].gain.value = db(d);
    const bed = (key, dest, chain = [], o = {}) => {
      const b = new Bed(mx, key, dest, chain, o);
      b.norm = bedNorm(b, key);
      return b;
    };
    g.windLow = bed('L.brown', B.wind, [['lowpass', 500, 0.5]]);
    g.windMid = bed('L.pink', B.wind, [['bandpass', 1100, 0.6]]);
    g.howl = bed('L.white', B.wind, [['bandpass', 560, 10], ['bandpass', 560, 3]]);
    g.howl2 = bed('L.white', B.wind, [['bandpass', 830, 11], ['bandpass', 830, 3]]);
    g.rustle = bed('L.rustle', B.forest, [['highpass', 600, 0.5], ['lowpass', 7500, 0.5]]);
    g.pine = bed('L.pink', B.forest, [['bandpass', 850, 0.7], ['lowpass', 2400, 0.5]]);
    g.rainL = bed('L.rainLight', B.rain);
    g.rainH = bed('L.rainHeavy', B.rain);
    g.hiss = bed('L.white', B.rain, [['bandpass', 5200, 0.5]]);
    g.body = bed('L.pink', B.rain, [['lowpass', 1100, 0.5]]);
    g.roof = bed('L.roof', B.rain, [['lowpass', 5000, 0.5]]);
    g.crickets = bed('L.crickets', B.night);
    g.trill = bed('L.trill', B.night);
    g.katy = bed('L.katydid', B.night);
    g.river = ch('water');
    g.babA = bed('L.babbleA', g.river);
    g.babB = bed('L.babbleB', g.river, [], { rate: 0.93 });
    g.rush = bed('L.brown', g.river, [['lowpass', 650, 0.6]]);
    g.fall = ch('water');
    g.roar = bed('L.pink', g.fall, [['bandpass', 1000, 0.45], ['lowpass', 5200, 0.5]]);
    g.rumble = bed('L.brown', g.fall, [['lowpass', 240, 0.6]]);
    g.spray = bed('L.white', g.fall, [['highpass', 3500, 0.5], ['lowpass', 9500, 0.5]]);
    g.pond = ch('water');
    g.lap = bed('L.lap', g.pond);
    g.peepCh = ch('night');
    g.peep = bed('L.peepers', g.peepCh);
    g.beesCh = ch('places');
    g.bees = bed('L.bees', g.beesCh);
    g.fireCh = ch('places');
    g.crackle = bed('L.fire', g.fireCh);
    g.fireRoar = bed('L.brown', g.fireCh, [['lowpass', 320, 0.6]]);
    return g;
  }

  // ---- the control tick ------------------------------------------------------------------------------
  update(dt) {
    if (this.off) this.off.t += dt;
    // follow app.muted even if no 'mute' event comes with it (the HUD owns M and may change)
    else if (this.ac && this.muted !== this.wasMuted) this.applyRun();
    const M = this.M;
    if (!M || !this.live()) {
      this.acc = 0;
      return;
    }
    this.acc += dt;
    if (this.acc < TICK) return;
    const step = Math.min(0.5, this.acc);
    this.acc = 0;
    const now = this.now();
    const tA = Math.max(this.schedT, now + (this.off ? 0 : 0.02));
    const tB = now + (this.off ? TICK : LOOK);
    if (tB > tA) this.schedT = tB;
    M.bank.warm(this.off ? 1e9 : 2);
    M.ensureVerb();
    this.listen();
    this.conditions();
    this.zones();
    this.beds(M, now, step);
    if (tB > tA) this.events(M, tA, tB, now);
  }

  listen() {
    const Ls = this.lis;
    const p = this.app?.controls?.player?.pos || this.world.actor?.pos || null;
    const tg = this.rig.target;
    const src = p || tg;
    Ls.x = src.x;
    Ls.y = src.y;
    Ls.z = src.z;
    const a = this.rig.azimuth * DEG;
    Ls.rx = Math.cos(a);
    Ls.rz = -Math.sin(a);
    Ls.ppu = this.rig.ppu;
    Ls.zoom = smooth(13, 4.5, Ls.ppu);
    Ls.ear = 42 * Ls.zoom;
  }

  conditions() {
    const e = this.env, w = e.weights, S = this.s;
    const h = e.hour;
    S.day = smooth(5.3, 6.6, h) * (1 - smooth(19.3, 20.4, h));
    S.night = Math.max(smooth(19.4, 21.0, h), 1 - smooth(4.4, 5.6, h));
    S.frogs = Math.max(smooth(19.8, 20.6, h), 1 - smooth(4.4, 5.0, h));
    S.dawn = Math.exp(-(((h - 6.4) / 1.0) ** 2));
    S.dusk = Math.exp(-(((h - 19.0) / 0.8) ** 2));
    S.rain = clamp((w.rain || 0) + 1.4 * (w.storm || 0), 0, 1.4);
    S.storm = w.storm || 0;
    S.snow = w.snow || 0;
    S.fog = w.fog || 0;
    S.cloud = w.cloudy || 0;
    S.ws = e.windStrength ?? 0.32;
    S.sp = e.seasonWeight(0);
    S.su = e.seasonWeight(1);
    S.au = e.seasonWeight(2);
    S.wi = e.seasonWeight(3);
    S.freeze = smooth(0.15, 0.85, S.wi);
    S.cover = e.snowCover || 0;
    S.wet = e.wetness || 0;
    S.fair = clamp(1 - 1.3 * S.rain - 1.5 * S.snow - 0.6 * S.fog - 0.25 * S.cloud);
    const Ls = this.lis;
    this.forestAt(Ls.x, Ls.z);
    S.trees = clamp(Math.max(S.dec, S.pine) * 1.25);
    // the nearest roof (rain on wood)
    let roof = 0;
    const roofs = this.geo.roofs;
    for (let i = 0; i < roofs.length; i++) {
      const r = roofs[i];
      const dx = Math.max(0, Math.abs(Ls.x - r.x) - r.hw), dz = Math.max(0, Math.abs(Ls.z - r.z) - r.hd);
      roof = Math.max(roof, 1 - smooth(0.5, 7, Math.hypot(dx, dz)));
    }
    S.roof = roof;
    S.edge = this.L?.edgeDist ? this.L.edgeDist(Ls.x, Ls.z) : 30;
  }

  /** sum every sound zone into one level, pan and distance per kind */
  zones() {
    const Ls = this.lis, Z = this.zk, list = this.zkList;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      a.w = a.p = a.d = a.best = 0;
    }
    const zs = this.world.zones;
    const grow = 1 + 1.2 * Ls.zoom, ear2 = Ls.ear * Ls.ear;
    for (let i = 0; i < zs.length; i++) {
      const z = zs[i];
      const a = Z[z.kind];
      if (!a) continue;
      const gain = z.gain ?? 1;
      if (!(gain > 0)) continue;
      const dx = z.pos.x - Ls.x, dz = z.pos.z - Ls.z, dy = (z.pos.y - Ls.y) * 0.5;
      const h2 = dx * dx + dz * dz;
      const d = Math.sqrt(h2 + dy * dy + ear2);
      const r = (z.r || 8) * grow + Ls.ear * 0.9;
      const pan = (dx * Ls.rx + dz * Ls.rz) / (Math.sqrt(h2) + 3);
      this.acc1(a, falloff(d, r) * gain, pan, d, z.pos);
      if (z.kind === 'pond') this.acc1(Z.pondFar, falloff(d, r * 2.6) * gain, pan, d, z.pos);
      else if (z.kind === 'sheep') this.acc1(Z.sheepNear, falloff(d, r * 0.6) * gain, pan, d, z.pos);
    }
    const shrink = 1 - 0.45 * Ls.zoom;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      a.G = a.w > 0 ? Math.min(1.1, Math.sqrt(a.w)) * shrink : 0;
      a.pan = a.w > 0 ? clamp(a.p / a.w, -1, 1) * 0.85 : 0;
      a.dist = a.w > 0 ? a.d / a.w : 99;
    }
  }
  acc1(a, f, pan, d, pos) {
    if (!(f > 0)) return;
    const w = f * f;
    a.w += w;
    a.p += w * pan;
    a.d += w * d;
    if (f > a.best) {
      a.best = f;
      a.x = pos.x;
      a.y = pos.y;
      a.z = pos.z;
    }
  }

  beds(M, t, step) {
    const g = M.g, S = this.s, Ls = this.lis, Z = this.zk;
    // gusts: a slow natural swell, a little faster in strong wind
    const T = t;
    this.gustN += (this.rand() * 2 - 1) * step * (0.6 + S.ws);
    this.gustN -= this.gustN * step * 0.3;
    this.gust = clamp(0.5 + 0.3 * Math.sin(T * (0.17 + 0.2 * S.ws)) * Math.sin(T * 0.071 + 1.7) + 0.22 * clamp(this.gustN, -1, 1));
    const gust = this.gust;

    // wind: more of it on the rim, up the mountain and when the camera is far out
    const exposure = clamp(Math.max(Ls.zoom, smooth(14, 2, S.edge) * 0.85, smooth(11, 26, Ls.y) * 0.9, Z.wind.G));
    const wl = (0.12 + 0.88 * Math.pow(S.ws, 1.25)) * (0.55 + 0.4 * exposure);
    g.windLow.set(0.5 * wl * (0.7 + 0.3 * gust) * (1 - 0.3 * Ls.zoom), t, 0.8);
    g.windLow.freq(0, 360 + 300 * gust + 200 * S.ws, t, 0.6);
    g.windMid.set(0.3 * wl * Math.pow(gust, 1.6) * (1 + 0.6 * Ls.zoom), t, 0.6);
    g.windMid.freq(0, 750 + 900 * gust, t, 0.5);
    const hk = smooth(0.45, 1, S.ws) * (0.35 + exposure) * gust * gust;
    g.howl.set(0.06 * wl * hk, t, 0.8);
    g.howl2.set(0.04 * wl * hk, t, 0.8);
    g.howl.freq(0, 540 + 90 * Math.sin(T * 0.06), t, 1);
    g.howl2.freq(0, 820 + 120 * Math.sin(T * 0.045 + 1), t, 1);

    // trees: leaves rustle (deciduous, thin in winter, crisp in autumn), pines sough
    const leaf = 0.85 * S.sp + 1.0 * S.su + 1.15 * S.au + 0.12 * S.wi;
    const act = (0.2 + 0.8 * S.ws) * (0.45 + 0.55 * gust) * (1 - 0.5 * Ls.zoom) * (1 - 0.35 * S.snow);
    const dec = Math.max(S.dec, Z.forest.G);
    g.rustle.set(0.9 * dec * leaf * act, t, 0.5);
    g.rustle.freq(1, 6500 + 3000 * S.au, t, 2);
    g.pine.set(0.55 * S.pine * act * (0.6 + 0.4 * gust), t, 0.6);

    // rain
    const r = S.rain;
    g.rainL.set(0.35 * smooth(0, 0.3, r) * (1 - 0.6 * smooth(0.7, 1.3, r)) * (1 - 0.3 * Ls.zoom), t, 0.8);
    g.rainH.set(0.42 * smooth(0.5, 1.4, r) * (1 - 0.2 * Ls.zoom), t, 0.8);
    g.hiss.set(0.1 * r, t, 0.8);
    g.body.set(0.12 * r, t, 0.8);
    g.roof.set(0.3 * r * S.roof * (1 - Ls.zoom), t, 0.6);

    // snow hush (and a little in fog)
    M.hush(clamp(Math.max(0.95 * S.snow, 0.55 * S.cover, 0.35 * S.fog)), t);

    // night insects (warm nights), temperature sets the chirp rate
    const placeK = (1 - 0.6 * smooth(14, 26, Ls.y)) * (1 - 0.55 * Ls.zoom);
    const insK = S.night * clamp(1 - 1.2 * S.rain - S.snow - 0.4 * S.fog) * placeK;
    const cr = insK * (0.45 * S.sp + S.su + 0.4 * S.au);
    g.crickets.set(0.09 * cr, t, 1.2);
    g.crickets.setRate(0.93 * S.sp + 1.0 * S.su + 0.86 * S.au + 0.86 * S.wi, t);
    g.trill.set(0.04 * insK * (0.7 * S.su + 0.45 * S.au), t, 1.5); // tree crickets: late summer and autumn
    g.katy.set(0.045 * insK * (0.6 * S.su + 0.25 * S.au), t, 1.5);

    // zones
    const Zr = Z.river, Gr = Zr.G * (1 - 0.6 * S.freeze);
    g.babA.set(0.2 * Gr, t, 0.8);
    g.babB.set(0.16 * Gr, t, 0.8);
    g.rush.set(0.14 * Gr, t, 0.8);
    g.river.place(Zr.pan, lpOf(Zr.dist) * (1 - 0.6 * S.freeze), t);
    const Zf = Z.waterfall, Gf = Zf.G * (1 - 0.45 * S.freeze);
    g.roar.set(0.4 * Gf, t, 0.8);
    g.rumble.set(0.3 * Gf, t, 0.8);
    g.spray.set(0.1 * Gf, t, 0.8);
    g.fall.place(Zf.pan, lpOf(Zf.dist), t);
    const Zp = Z.pond, Gp = Zp.G * (1 - S.freeze);
    g.lap.set(0.2 * Gp, t, 0.8);
    g.pond.place(Zp.pan, lpOf(Zp.dist), t);
    const Zq = Z.pondFar;
    const pk = Zq.G * S.frogs * (S.sp + 0.3 * S.su) * (1 - S.freeze) * (1 - 0.5 * S.snow);
    g.peep.set(0.12 * pk, t, 1.5);
    g.peepCh.place(Zq.pan, lpOf(Zq.dist), t);
    const Zb = Z.bees, Gb = Zb.G * (1 - S.rain);
    g.bees.set(0.42 * Gb, t, 0.7);
    g.beesCh.place(Zb.pan, lpOf(Zb.dist), t);
    const Zi = Z.fire;
    g.crackle.set(0.19 * Zi.G, t, 0.6);
    g.fireRoar.set(0.12 * Zi.G, t, 0.6);
    g.fireCh.place(Zi.pan, lpOf(Zi.dist), t);
  }

  events(M, tA, tB, now) {
    const S = this.s, Ls = this.lis, Z = this.zk, pr = this.pr;
    // birdsong
    const season = S.sp * 1.0 + S.su * 0.85 + S.au * 0.45 + S.wi * 0.28; // little in winter
    const weather = clamp(1 - 0.9 * S.rain - S.storm - 0.4 * S.snow - 0.45 * S.fog - 0.2 * S.cloud);
    const birdK = S.day * (1 + 1.4 * S.dawn + 0.4 * S.dusk) * season * weather * (0.5 + 0.5 * S.trees) * (1 - 0.55 * Ls.zoom);
    let n = pr.bird.run(0.42 * birdK, tA, tB);
    for (let i = 0; i < n; i++) this.bird(M, pr.bird.times[i], -1);
    if (this.reply.t >= 0 && this.reply.t < tB) {
      const t = Math.max(this.reply.t, tA);
      this.reply.t = -1;
      if (birdK > 0.05) this.bird(M, t, this.reply.sp);
    }

    // rain drops close by, drips after rain or in fog, snow sliding off branches
    const r = S.rain;
    n = pr.drop.run(5 * smooth(0.05, 0.6, r) * (1 - Ls.zoom), tA, tB);
    for (let i = 0; i < n; i++) M.play('rain', 'drop', pr.drop.times[i], db(-25) * (0.3 + 0.7 * this.rand()), this.rand() * 1.6 - 0.8, 9000 + 7000 * this.rand(), 0, 0.92 + 0.16 * this.rand());
    const dripK = 1.3 * smooth(0.25, 0.85, S.wet) * (1 - smooth(0.02, 0.2, r)) * (0.25 + 0.75 * S.trees) + 0.35 * S.fog * S.trees;
    n = pr.drip.run(dripK * (1 - Ls.zoom), tA, tB);
    for (let i = 0; i < n; i++) {
      this.perch(2, 12);
      this.playAt(E.drip, 'drip', this.P.x, this.P.y - 2, this.P.z, pr.drip.times[i], 0.5 + 0.5 * this.rand());
    }
    n = pr.snow.run(0.05 * S.cover * S.wi * S.trees * (1 - Ls.zoom), tA, tB);
    for (let i = 0; i < n; i++) {
      this.perch(5, 25);
      this.playAt(E.snow, 'snowthump', this.P.x, this.P.y - 3, this.P.z, pr.snow.times[i]);
    }

    // the chicken run's murmur
    const Zc = Z.chickens;
    n = pr.murmur.run((0.9 * S.day + 0.04 * S.night) * Zc.G * (1 - 0.6 * S.rain), tA, tB);
    for (let i = 0; i < n; i++) this.playAt(E.murmur, 'murmur', Zc.x + this.rand() * 4 - 2, Zc.y + 0.3, Zc.z + this.rand() * 4 - 2, pr.murmur.times[i]);
    // fire pops
    const Zi = Z.fire;
    n = pr.pop.run(0.9 * Zi.G, tA, tB);
    for (let i = 0; i < n; i++) this.playAt(E.pop, 'pop', Zi.x, Zi.y, Zi.z, pr.pop.times[i], 0.4 + 0.6 * this.rand());
    // bees buzzing past near the hives
    const Zb = Z.bees;
    n = pr.flyby.run(0.18 * Zb.G * Zb.G * S.day * (1 - S.rain), tA, tB);
    for (let i = 0; i < n; i++) this.playAt(E.flyby, 'flyby', Ls.x, Ls.y, Ls.z, pr.flyby.times[i], 0.6 + 0.4 * this.rand());
    // sheep grazing (close up)
    const Zs = Z.sheepNear;
    n = pr.munch.run(0.5 * Zs.G * S.day, tA, tB);
    for (let i = 0; i < n; i++) this.playAt(E.munch, 'munch', Zs.x + this.rand() * 3 - 1.5, Zs.y, Zs.z + this.rand() * 3 - 1.5, pr.munch.times[i]);
    // ducks now and then
    const ducks = this.mods.life?.anchors?.ducks;
    n = pr.quack.run(ducks?.length ? (1 / 40) * Z.pond.G * 2 * S.day * (1 - S.freeze) : 0, tA, tB);
    for (let i = 0; i < n; i++) {
      const d = ducks[Math.floor(this.rand() * ducks.length)];
      const p = d?.pos || d;
      if (p) this.playAt(E.quack, 'quack', p.x, p.y ?? Ls.y, p.z, pr.quack.times[i]);
    }
    // the windmill: a sail sweeping past (synced to the real sails), the shaft groaning now and then
    const Zm = Z.windmill;
    const sails = this.mods.buildings?.anchors?.millSails;
    if (sails && Zm.G > 0.01) {
      const q = Math.floor(((sails.rotation.z % TAU) + TAU) / (Math.PI / 2)) & 3;
      if (this.lastQ >= 0 && q !== this.lastQ) this.playAt(E.whoosh, 'whoosh', Zm.x, Zm.y, Zm.z, tA, 0.35 + 0.65 * S.ws);
      this.lastQ = q;
    }
    n = pr.creak.run(0.1 * Zm.G, tA, tB);
    for (let i = 0; i < n; i++) this.playAt(E.creak, 'millcreak', Zm.x, Zm.y, Zm.z, pr.creak.times[i], 0.5 + 0.5 * this.rand());

    // scheduled follow-ups
    const pd = this.pend;
    if (pd.nest >= 0 && pd.nest < tB) {
      const p = pd.nestPos;
      this.playAt(E.nest, 'nest.close', p.x, p.y, p.z, Math.max(pd.nest, tA));
      pd.nest = -1;
    }
    if (pd.cluck >= 0 && pd.cluck < tB) {
      const p = pd.cluckPos;
      this.playAt(E.murmur, 'murmur', p.x, p.y, p.z, Math.max(pd.cluck, tA));
      pd.cluck = -1;
    }
    this.swingTick(M, tA, tB, now);
  }

  /** one bird phrase from a perch near the listener; sp = species index or -1 to pick by season */
  bird(M, t, sp) {
    const S = this.s;
    if (sp < 0) {
      let sum = 0;
      for (let i = 0; i < SPECIES.length; i++) sum += this.speciesW(i);
      if (!(sum > 0)) return;
      let x = this.rand() * sum;
      sp = 0;
      for (; sp < SPECIES.length - 1; sp++) {
        x -= this.speciesW(sp);
        if (x <= 0) break;
      }
    }
    const spc = SPECIES[sp];
    const key = spc[0], dB = spc[6], reach = spc[7];
    // sometimes one of the little birds you can see on the paths sings
    const sb = this.mods.life?.anchors?.songbirds;
    let placed = false;
    if (sb?.length && this.rand() < 0.25) {
      const b = sb[Math.floor(this.rand() * sb.length)];
      const p = b?.visible === false ? null : b?.pos;
      if (p && Math.hypot(p.x - this.lis.x, p.z - this.lis.z) < 30) {
        this.P.x = p.x;
        this.P.y = p.y;
        this.P.z = p.z;
        placed = true;
      }
    }
    if (!placed) this.perch(6, Math.min(reach * 0.7, 45));
    BIRD.g = db(dB);
    BIRD.reach = reach;
    this.playAt(BIRD, key, this.P.x, this.P.y, this.P.z, t, 0.75 + 0.25 * this.rand(), 0.95 + 0.1 * this.rand());
    if (this.reply.t < 0 && this.rand() < 0.25 && S.wi < 0.5) {
      this.reply.t = t + 1.4 + this.rand() * 2.6;
      this.reply.sp = sp;
    }
  }
  speciesW(i) {
    const S = this.s, sp = SPECIES[i];
    return (sp[1] * S.sp + sp[2] * S.su + sp[3] * S.au + sp[4] * S.wi) * (1 + (sp[5] - 1) * S.dawn);
  }

  /** play an event sound at a world position: distance, pan, air absorption and reverb */
  playAt(e, key, x, y, z, t, gainMul = 1, rate = 0) {
    const M = this.M, Ls = this.lis;
    const dx = x - Ls.x, dz = z - Ls.z, dy = (y - Ls.y) * 0.5;
    const h2 = dx * dx + dz * dz;
    const d = Math.sqrt(h2 + dy * dy + Ls.ear * Ls.ear);
    const reach = e.reach * (1 + 1.5 * Ls.zoom) + Ls.ear;
    const f = falloff(d, reach);
    if (f < 0.003) return false;
    const gain = e.g * f * gainMul * (1 - 0.4 * Ls.zoom);
    const pan = clamp((dx * Ls.rx + dz * Ls.rz) / (Math.sqrt(h2) + 4), -1, 1) * 0.85;
    const lpf = clamp(18000 * Math.exp(-d / 28), 1100, 18000);
    const wet = e.wet * (0.35 + 0.65 * smooth(0, reach * 0.8, d));
    return M.play(e.bus, key, t, gain, pan, lpf, wet, rate || 0.94 + 0.12 * this.rand());
  }
  /** at the listener (no position known) */
  playHere(e, key, t, gainMul = 1, rate = 0) {
    const Ls = this.lis;
    return this.playAt(e, key, Ls.x, Ls.y, Ls.z, t, gainMul, rate);
  }

  swingTick(M, tA, tB) {
    const sw = this.swing;
    if (sw.t0 < 0) return;
    const et = this.env.time;
    const ahead = tB - this.now();
    for (let guard = 0; guard < 4; guard++) {
      const tk = (Math.PI / 2 + sw.k * Math.PI) / sw.om; // env time of the k-th turn of the swing
      if (tk > et + ahead) break;
      sw.k++;
      if (tk < et - 0.3) continue;
      const amp = Math.exp(-(tk - sw.t0) / 7);
      if (amp < 0.12) {
        sw.t0 = -1;
        break;
      }
      const p = this.swingPos();
      this.playAt(E.swing, 'swing', p.x, p.y + 3, p.z, Math.max(tA, this.now() + (tk - et)), amp);
    }
  }
  swingPos() {
    const s = this.mods.props?.anchors?.swingSeat || this.mods.props?.swingSeat;
    if (s) return s;
    const S = this.L.SITES.swing;
    this.P.x = S.x;
    this.P.z = S.z;
    this.P.y = this.world.heightAt(S.x, S.z) + 0.6;
    return this.P;
  }

  // ---- world and environment events ------------------------------------------------------------------
  onWorld(type, d) {
    if (type === 'mute') {
      this.setMuted(d?.muted);
      return;
    }
    if (!this.M || !this.live()) return;
    if (!d) d = {};
    const t = this.now() + (this.off ? 0 : 0.015);
    const Ls = this.lis;
    const e = EV[type];
    if (e) {
      let key = e.key;
      if (type === 'frog') {
        const S = this.s;
        key = this.rand() * (S.sp + S.su + S.au + 1e-3) < S.sp ? 'ribbit' : 'gunk';
      }
      this.playAt(e, key, d.x ?? Ls.x, d.y ?? Ls.y, d.z ?? Ls.z, t, 1);
      return;
    }
    const A = this.mods.buildings?.anchors || {};
    switch (type) {
      case 'step': {
        const cat = d.kind === 'cat';
        const surf = this.surface(d.surface);
        this.playAt(cat ? E.paw : E.step, STEP_KEY[cat ? 'cat' : 'farmer'][surf], d.x ?? Ls.x, Ls.y, d.z ?? Ls.z, t, d.run ? 1.3 : 0.7 + 0.25 * this.rand(), d.run ? 1.04 + 0.06 * this.rand() : 0);
        break;
      }
      case 'jump':
        this.playAt(E.jump, 'jump', d.x ?? Ls.x, Ls.y, d.z ?? Ls.z, t);
        break;
      case 'land': {
        const cat = d.kind === 'cat';
        const k = cat ? clamp(0.5 + (d.speed || 2) * 0.12, 0.5, 1.2) : 1;
        this.playAt(cat ? E.landCat : E.landFarmer, cat ? 'land.cat' : 'land.farmer', d.x ?? Ls.x, Ls.y, d.z ?? Ls.z, t, k);
        this.playAt(cat ? E.paw : E.step, STEP_KEY[cat ? 'cat' : 'farmer'][this.surface(d.surface)], d.x ?? Ls.x, Ls.y, d.z ?? Ls.z, t + 0.01, k);
        break;
      }
      case 'meow':
        this.playAt(E.meow, 'meow', d.x ?? Ls.x, Ls.y, d.z ?? Ls.z, t, 1, 0.96 + 0.08 * this.rand());
        break;
      case 'purr':
        this.playAt(E.purr, 'purr', d.x ?? Ls.x, Ls.y, d.z ?? Ls.z, t + 0.35);
        break;
      case 'interact':
        if (d.id && !QUIET_IDS.has(d.id) && !d.id.startsWith('hive-') && !d.id.startsWith('chars.sit')) this.playHere(E.tock, 'tock', t);
        break;
      case 'building':
        this.onBuilding(d, A, t);
        break;
      case 'props':
        this.onProps(d, t);
        break;
      case 'chime':
        this.M.play('ui', 'chime', t, CHIME, 0, 18000, 0, 1);
        break;
      case 'egg':
        // the HUD answers an egg with 'chime'; without a HUD, chime here
        if (!this.app?.hud) this.M.play('ui', 'chime', t, CHIME, 0, 18000, 0, 1);
        break;
      case 'eggs': {
        const g = EGG[d.kind];
        if (!g) break;
        // the telescope's view is far away: that one is heard where you stand
        if (d.kind === 'look') this.playHere(g, g.key, t);
        else this.playAt(g, g.key, d.x ?? Ls.x, d.y ?? Ls.y, d.z ?? Ls.z, t);
        break;
      }
      case 'ui': {
        if (t - this.lastClick < 0.045) break;
        this.lastClick = t;
        const id = d.id || '';
        const v = id.startsWith('mode') ? 0 : id.startsWith('time') ? 1 : id.startsWith('weather') ? 2 : id.startsWith('season') ? 3 : id.startsWith('tools') ? 4 : 5;
        this.M.play('ui', 'click', t, db(-30), 0, 18000, 0, 1, v);
        break;
      }
    }
  }

  surface(s) {
    const S = this.env;
    if (s === 'water' || s === 'wood' || s === 'stone') return s;
    if (s === 'snow' || (S.snowCover > 0.45 && (s === 'grass' || s === 'dirt' || s === 'sand' || !s))) return 'snow';
    if (S.wetness > 0.55 && s === 'dirt') return 'mud';
    return STEP_KEY.farmer[s] ? s : 'grass';
  }

  onBuilding(d, A, t) {
    const id = d.id || '';
    const at = (p, e, key, k = 1) => (p ? this.playAt(e, key, p.x, p.y ?? this.lis.y, p.z, t, k) : this.playHere(e, key, t, k));
    if (id === 'cabin-door') at(A.cabinDoor, E.door, d.open ? 'door.open' : 'door.close');
    else if (id === 'mill-door') at(A.millDoor, E.mill, d.open ? 'mill.open' : 'mill.close');
    else if (id === 'coop-door') {
      at(A.coopDoor, E.hatch, d.open ? 'hatch.open' : 'hatch.close');
      const p = A.coopDoor || this.lis;
      if (this.rand() < 0.6) {
        this.pend.cluck = t + 0.5 + this.rand() * 0.6;
        this.pend.cluckPos = p;
      }
    } else if (id === 'coop-nest') {
      at(A.coopNest, E.nest, 'nest.open');
      this.pend.nest = t + 3.55;
      this.pend.nestPos = A.coopNest || this.lis;
    } else if (id.startsWith('hive-')) at(d.pos || A.hives?.[d.hive], E.hive, 'hive');
    else if (id === 'well-crank') {
      if (t > this.wellUntil) {
        at(A.wellCrank, E.well, 'well');
        this.wellUntil = t + 5.5;
      }
    } else if (id === 'porch') at(A.porch, E.bench, 'bench');
  }

  onProps(d, t) {
    const P = this.mods.props?.anchors || {};
    if (d.id === 'swing') {
      const s = P.swingSeat;
      const len = s?.hang ? Math.max(1, s.hang.y - s.y) : 4;
      this.swing.om = Math.sqrt(9.8 / len);
      this.swing.t0 = this.env.time;
      this.swing.k = Math.ceil((this.env.time * this.swing.om - Math.PI / 2) / Math.PI);
    } else if (d.id === 'fire') {
      const p = P.fire || this.mods.props?.fireState?.position;
      E.fire.key = d.lit ? 'fire.light' : 'fire.out';
      if (p) this.playAt(E.fire, E.fire.key, p.x, p.y, p.z, t);
      else this.playHere(E.fire, E.fire.key, t);
    }
  }

  onLightning() {
    if (!this.M || !this.live()) return;
    // the bolt is somewhere 0.7 to 3 km off: thunder arrives later, darker and softer from far.
    // Most are far rolls; a near crack comes now and then, never two within 25 s.
    let D = 700 + 2300 * Math.pow(this.rand(), 0.7);
    if (D < 1250 && this.now() - this.lastCrack < 25) D = 1250 + 1750 * this.rand();
    if (this.nearNext) D = 850 + 300 * this.rand(); // test renders ask for one near crack
    this.nearNext = false;
    const near = D < 1250;
    if (near) this.lastCrack = this.now();
    const t = this.now() + D / 343;
    const g = (near ? db(-13) : db(-9)) * (1 - 0.45 * smooth(700, 3000, D));
    const lpf = near ? 9000 : 2600 + 3000 * (1 - smooth(1250, 3000, D));
    this.M.play('storm', near ? 'thunder.near' : 'thunder.far', t, g, this.rand() * 0.8 - 0.4, lpf, 0.35, 0.9 + 0.15 * this.rand());
  }

  // ---- the public face ----------------------------------------------------------------------------------
  api() {
    const self = this;
    return {
      update: (dt) => self.update(dt),
      /** start the audio (after a user gesture) */
      start: () => self.start(),
      /** play any recipe at a position or at the listener: { bus, x, y, z, db, reach, wet } */
      play(key, o = {}) {
        if (!self.M || !self.live()) return false;
        const e = ev(o.bus || 'places', key, o.db ?? -20, o.reach ?? 25, o.wet ?? 0.15);
        const t = self.now() + 0.015;
        return o.x !== undefined ? self.playAt(e, key, o.x, o.y ?? self.lis.y, o.z, t) : self.playHere(e, key, t);
      },
      get running() {
        return !!(self.ac && self.ac.state === 'running');
      },
      get context() {
        return self.ac;
      },
      get mixer() {
        return self.mix;
      },
      /** instantaneous bus levels (dBFS), creating the analysers on first use */
      levels() {
        if (!self.mix) return null;
        const L = self.mix.levels();
        const out = {};
        for (const [k, v] of Object.entries(L)) out[k] = { rms: v.ms > 0 ? 10 * Math.log10(v.ms) : -120, peak: v.peak > 0 ? 20 * Math.log10(v.peak) : -120 };
        return out;
      },
      /** offline test renders (sound-check.js) */
      async check() {
        const m = await import('./sound-check.js');
        return m.makeCheck(self);
      },
      debug: self,
    };
  }
}

// a reused event record for birdsong (its level and reach change per species)
const BIRD = ev('birds', '', -22, 60, 0.4);

/** output RMS gain of a noise bed's filter chain for its colour, so level 1 is about -20 dBFS */
const FR = new Float32Array(48).map((_, i) => 20 * Math.pow(1000, i / 47));
function bedNorm(bed, key) {
  if (!bed.filters.length || !(key === 'L.white' || key === 'L.pink' || key === 'L.brown')) return 1;
  const color = key === 'L.pink' ? 1 : key === 'L.brown' ? 2 : 0;
  const mag = new Float32Array(48), ph = new Float32Array(48), tot = new Float32Array(48).fill(1);
  for (const f of bed.filters) {
    f.getFrequencyResponse(FR, mag, ph);
    for (let i = 0; i < 48; i++) tot[i] *= mag[i] * mag[i];
  }
  let num = 0, den = 0;
  for (let i = 0; i < 48; i++) {
    const w = color === 1 ? 1 : color === 2 ? 1 / FR[i] : FR[i];
    num += w * tot[i];
    den += w;
  }
  return Math.min(30, Math.sqrt(den / Math.max(num, 1e-9)));
}

export async function build(ctx) {
  const snd = new Soundscape(ctx);
  const { world, env } = ctx;
  world.on((type, d) => snd.onWorld(type, d));
  env.on((type) => {
    if (type === 'lightning') snd.onLightning();
  });
  // browsers only let audio start from a user gesture
  const gesture = () => {
    if (snd.started) {
      for (const ev of GESTURES) window.removeEventListener(ev, gesture, true);
      return;
    }
    if (!snd.muted) snd.start();
  };
  for (const ev of GESTURES) window.addEventListener(ev, gesture, { capture: true, passive: true });
  return snd.api();
}
const GESTURES = ['pointerdown', 'keydown', 'touchend', 'mousedown'];
