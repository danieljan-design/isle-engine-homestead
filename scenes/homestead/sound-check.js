import { Mixer, BUSES } from './sound-mixer.js';
import { encodeWav } from './sound-dsp.js';
import { VOLUME, TRIM } from './sound.js';
import { Rng } from '../../engine/noise.js';

// Test renders for the soundscape (loaded only when asked for: await sound.check()).
//
//   const chk = await __app.sceneApi.modules.find((m) => m.name === 'sound').check();
//   const r = await chk.render('summer-day');   // { wav (base64), png (spectrogram data URL), levels, stats }
//   const m = await chk.meter('summer-day', 6); // live AnalyserNode levels per bus while the island runs
//
// A render drives the real island: it sets the scene up, steps the simulation in fixed chunks (so the
// creatures, characters and weather make their real events) while the soundscape schedules into an
// OfflineAudioContext with one extra pair of channels per bus, then measures every bus.

const SR = 48000;

const SCENARIOS = {
  'summer-day': {
    title: 'Summer morning at the farm: the rooster, chickens, birds, footsteps, the nest box and the well',
    seconds: 28,
    setup(k) {
      k.set({ season: 1, weather: 'clear', hour: 6.55, ppu: 20 });
      k.mode('farmer');
      k.tp(-19.6, 4.7);
    },
    script(t, k) {
      if (t === 1) k.walk(-1, 0.03, 5.2);
      if (t >= 2.5 && t <= 3.25) k.hour(6.55 + (t - 2.25) * 0.09); // the morning moves past the rooster's crow
      if (t === 8) k.near(k.A.coopNest, 1.1);
      if (t === 8.5) k.use();
      if (t === 13) k.walk(1, 0.25, 4.5);
      if (t === 19) k.near(k.A.wellCrank, 0.8);
      if (t === 19.5) k.use();
    },
  },
  'spring-night': {
    title: 'Spring night by the pond: frogs, the peeper chorus, crickets, the owl, water lapping, steps on the dock',
    seconds: 28,
    setup(k) {
      k.set({ season: 0, weather: 'clear', hour: 22.5, ppu: 20 });
      k.mode('farmer');
      const s = k.P.dockStart;
      if (s) k.tp(s.x - 1.2, s.z);
      else k.tp(-6, 8.8);
    },
    script(t, k) {
      if (t === 1.5) k.walk(1, 0, 4.2);
    },
  },
  'rain-storm': {
    title: 'Rain on the porch, then a storm rolls in: roof rain, heavier rain, wind, thunder',
    seconds: 28,
    setup(k) {
      k.set({ season: 1, weather: 'rain', hour: 16.0, ppu: 20 });
      k.mode('farmer');
      k.tp(-17.0, 1.6);
    },
    script(t, k) {
      if (t === 0.75) k.walk(0, -1, 1.6);
      if (t === 10) {
        k.weather('storm');
        k.bolt(3);
      }
      if (t === 18) {
        k.crack(); // the next bolt is a near one
        k.bolt(0.5);
      }
    },
  },
  'winter-snow': {
    title: 'Snowy winter afternoon: the hush, crunching steps, a soft wind, lighting the fire pit',
    seconds: 28,
    setup(k) {
      k.set({ season: 3, weather: 'snow', hour: 14.5, ppu: 20 });
      k.mode('farmer');
      k.tp(-13.0, 1.0);
    },
    script(t, k) {
      if (t === 1) {
        const f = k.P.fire || { x: -11.5, z: -7.5 };
        const dx = f.x + 13.0, dz = f.z - 1.0, d = Math.hypot(dx, dz);
        k.walk(dx / d, dz / d, 4.6);
      }
      if (t === 7.5) k.near(k.P.fire || { x: -11.5, z: -7.5 }, 1.6);
      if (t === 8) k.use();
    },
  },
  // extra checks (not part of the four review mixes)
  'cat-play': {
    title: 'The cat on the porch: paws on wood and grass, a jump, meows, a purr; HUD clicks and an egg chime',
    seconds: 18,
    setup(k) {
      k.set({ season: 1, weather: 'clear', hour: 15.5, ppu: 26 });
      k.mode('cat');
      const p = k.A.porch;
      k.tp(p ? p.x - 1.5 : -19, p ? p.z : -1.5, 'cat');
    },
    script(t, k) {
      if (t === 0.5) k.walk(1, 0, 2.5);
      if (t === 3.5) k.key('Space');
      if (t === 5) k.use();
      if (t === 6.5) k.walk(0, 1, 3, true);
      if (t === 10.5) k.emit('purr', k.me());
      if (t === 12) k.emit('eggs', { id: 'yarn', kind: 'bat', ...k.me() });
      if (t === 12.75) k.emit('eggs', { id: 'golden-egg', kind: 'glint', ...k.me() });
      if (t === 14) k.emit('ui', { id: 'time:day' });
      if (t === 14.5) k.emit('ui', { id: 'weather:rain' });
      if (t === 15) {
        k.emit('chime', { kind: 'egg', id: 'test', name: 'Test' });
        k.emit('eggs', { id: 'fairy-ring', kind: 'chime', ...k.me() });
      }
    },
  },
  'summer-night': {
    title: 'Summer night at the fire pit: crickets, tree crickets, katydids, the fire, the owl',
    seconds: 24,
    setup(k) {
      k.set({ season: 1, weather: 'clear', hour: 22.5, ppu: 20 });
      k.mode('farmer');
      const f = k.P.fire || { x: -11.5, z: -7.5 };
      k.tp(f.x + 2.2, f.z + 1.6);
    },
  },
  'island-overview': {
    title: 'The whole island from far out on a cloudy day: wind, the falls and the river far below',
    seconds: 16,
    setup(k) {
      k.set({ season: 1, weather: 'cloudy', hour: 11, x: 0, z: 0, ppu: 4.5, mode: 'camera' });
    },
  },
};

function helpers(snd) {
  const app = snd.app, env = snd.env;
  const C = () => app.controls;
  const k = {
    A: snd.mods.buildings?.anchors || {},
    P: snd.mods.props?.anchors || {},
    set: (o) => window.__isle.set(o),
    hour: (h) => env.setHour(h),
    mode: (m) => C()?.setMode?.(m),
    tp: (x, z, kind = 'farmer') => C()?.teleport?.(x, z, kind),
    walk: (dx, dz, s, run = false) => C()?.debugWalk?.(dx, dz, s, run),
    weather: (w) => env.setWeather(w),
    bolt: (s) => (env.nextBolt = s),
    crack: () => (snd.nearNext = true),
    /** stand next to something (only teleports if not already close) */
    near(p, d = 1) {
      if (!p) return;
      const me = C()?.player?.pos;
      if (me && Math.hypot(me.x - p.x, me.z - p.z) < d + 0.5) return;
      k.tp(p.x + d * 0.7, p.z + d * 0.7);
    },
    use: () => k.key('KeyE'),
    key(code) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Space' ? ' ' : code.slice(-1).toLowerCase() }));
      setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code })), 0);
    },
    emit: (type, d) => snd.world.emit(type, d),
    me() {
      const p = C()?.player?.pos;
      return p ? { x: p.x, z: p.z } : {};
    },
  };
  return k;
}

const db = (ms) => (ms > 1e-12 ? 10 * Math.log10(ms) : -120);

async function renderScenario(snd, name, { seconds, seed = 7, taps = true } = {}) {
  const sc = SCENARIOS[name];
  if (!sc) throw new Error(`no scenario ${name}`);
  const app = snd.app;
  const dur = seconds || sc.seconds;
  const k = helpers(snd);
  const wasPaused = app.paused;
  app.paused = true;
  sc.setup(k);
  window.__isle.advance(2.0); // let creatures and weather settle into the scene

  const t0 = performance.now();
  const bank = snd.bankFor(SR);
  bank.warmAll();
  const tBank = performance.now() - t0;

  const nch = taps ? 2 + BUSES.length * 2 : 2;
  const ac = new OfflineAudioContext({ numberOfChannels: nch, length: Math.ceil(dur * SR), sampleRate: SR });
  const rng = new Rng(seed);
  const keepRng = snd.rng;
  snd.rng = rng;
  const mix = new Mixer(ac, bank, () => rng.next(), { taps });
  mix.g = snd.buildGraph(mix);
  mix.ensureVerb();
  mix.master.gain.value = VOLUME;
  mix.trim.gain.value = TRIM;
  snd.off = { mix, t: 0 };
  snd.acc = 0;
  snd.schedT = 0;
  const keepCrack = snd.lastCrack;
  snd.lastCrack = -1e9;
  snd.nearNext = false;
  const counts = {};
  const play = mix.play.bind(mix);
  mix.play = (bus, key, ...rest) => {
    const ok = play(bus, key, ...rest);
    if (ok) counts[key] = (counts[key] || 0) + 1;
    return ok;
  };
  const step = 0.25;
  try {
    for (let i = 0; i * step < dur; i++) {
      sc.script?.(i * step, k);
      window.__isle.advance(step);
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    snd.off = null;
    snd.rng = keepRng;
    snd.lastCrack = keepCrack;
    snd.nearNext = false;
    app.paused = wasPaused;
  }
  const zones = Object.fromEntries(Object.entries(snd.zk).filter(([, v]) => v.G > 0.005).map(([z, v]) => [z, +v.G.toFixed(2)]));
  const beds = Object.entries(mix.g).filter(([, b]) => b && b.src !== undefined && b.src).map(([n]) => n);
  const t1 = performance.now();
  const buf = await ac.startRendering();
  const tRender = performance.now() - t1;

  // levels: whole-render rms and peak per tap (stereo power), plus the loudest second of the output
  const levels = {};
  const tap = (name, c) => {
    const a = buf.getChannelData(c), b = buf.getChannelData(c + 1);
    let s = 0, pk = 0;
    for (let i = 0; i < a.length; i++) {
      s += a[i] * a[i] + b[i] * b[i];
      const m = Math.max(Math.abs(a[i]), Math.abs(b[i]));
      if (m > pk) pk = m;
    }
    levels[name] = { rms: +db(s / (2 * a.length)).toFixed(1), peak: +(pk > 0 ? 20 * Math.log10(pk) : -120).toFixed(1) };
  };
  tap('out', 0);
  if (taps) BUSES.forEach((n, i) => tap(n, 2 + i * 2));
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let loud = -120;
  for (let s0 = 0; s0 + SR <= L.length; s0 += SR / 2) {
    let s = 0;
    for (let i = s0; i < s0 + SR; i++) s += L[i] * L[i] + R[i] * R[i];
    loud = Math.max(loud, db(s / (2 * SR)));
  }
  levels.out.loudestSecond = +loud.toFixed(1);
  const wav = await toBase64(encodeWav([L, R], SR));
  const png = spectrogram(L, R, SR, sc.title);
  return {
    name,
    title: sc.title,
    seconds: dur,
    levels,
    counts,
    zones,
    beds,
    stats: { bankMs: Math.round(bank.ms), bankBuffers: bank.count, bankWarmMs: Math.round(tBank), renderMs: Math.round(tRender), realtimeX: +(dur / (tRender / 1000)).toFixed(1) },
    wav,
    png,
  };
}

/** live: let the island run in real time and average the AnalyserNode levels per bus */
async function meterScenario(snd, name, seconds = 6) {
  const sc = SCENARIOS[name];
  const k = helpers(snd);
  if (!snd.started) await snd.start();
  if (snd.ac.state !== 'running') await snd.ac.resume();
  sc.setup(k);
  snd.mix.meter();
  await new Promise((r) => setTimeout(r, 2500)); // the beds fade in
  const acc = {};
  let n = 0;
  const tEnd = performance.now() + seconds * 1000;
  while (performance.now() < tEnd) {
    const L = snd.mix.levels();
    for (const [b, v] of Object.entries(L)) {
      const a = (acc[b] = acc[b] || { ms: 0, peak: 0 });
      a.ms += v.ms;
      a.peak = Math.max(a.peak, v.peak);
    }
    n++;
    await new Promise((r) => setTimeout(r, 100));
  }
  const out = {};
  for (const [b, a] of Object.entries(acc)) out[b] = { rms: +db(a.ms / n).toFixed(1), peak: +(a.peak > 0 ? 20 * Math.log10(a.peak) : -120).toFixed(1) };
  return { name, samples: n, state: snd.ac.state, sampleRate: snd.ac.sampleRate, baseLatency: snd.ac.baseLatency, levels: out };
}

function toBase64(ab) {
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.readAsDataURL(new Blob([ab], { type: 'audio/wav' }));
  });
}

// ---- a spectrogram review image (log frequency, Noxe colours) -------------------------------------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i + j], ui = im[i + j];
        const vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ur + vr;
        im[i + j] = ui + vi;
        re[i + j + len / 2] = ur - vr;
        im[i + j + len / 2] = ui - vi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

function spectrogram(L, R, sr, title) {
  const N = 2048, hop = 1024;
  const frames = Math.floor((L.length - N) / hop);
  const W = Math.min(1400, frames), H = 360, top = 36, left = 54, bottom = 70;
  const cv = document.createElement('canvas');
  cv.width = left + W + 16;
  cv.height = top + H + bottom;
  const g = cv.getContext('2d');
  g.fillStyle = '#141823';
  g.fillRect(0, 0, cv.width, cv.height);
  const img = g.createImageData(W, H);
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const re = new Float64Array(N), im = new Float64Array(N);
  const f0 = 40, f1 = 16000;
  const binOf = (y) => (f0 * Math.pow(f1 / f0, 1 - y / (H - 1))) / (sr / N);
  const pal = [[20, 24, 35], [52, 34, 110], [110, 43, 240], [176, 140, 255], [237, 239, 242]];
  const col = (v) => {
    const x = Math.max(0, Math.min(0.999, v)) * (pal.length - 1);
    const i = Math.floor(x), t = x - i;
    return pal[i].map((c, k) => c + (pal[i + 1][k] - c) * t);
  };
  const env = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const fr = Math.floor((x * frames) / W);
    const s0 = fr * hop;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const v = 0.5 * (L[s0 + i] + R[s0 + i]);
      re[i] = v * win[i];
      im[i] = 0;
      e += v * v;
    }
    env[x] = 10 * Math.log10(e / N + 1e-12);
    fft(re, im);
    for (let y = 0; y < H; y++) {
      const b = binOf(y);
      const b0 = Math.floor(b), t = b - b0;
      const m0 = Math.hypot(re[b0], im[b0]), m1 = Math.hypot(re[b0 + 1], im[b0 + 1]);
      const d = 20 * Math.log10((m0 + (m1 - m0) * t) / (N / 4) + 1e-9);
      const [r, gg, bb] = col((d + 100) / 80);
      const o = (y * W + x) * 4;
      img.data[o] = r;
      img.data[o + 1] = gg;
      img.data[o + 2] = bb;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, left, top);
  g.font = '11px monospace';
  g.fillStyle = '#B08CFF';
  g.fillText(title, left, 20);
  g.fillStyle = '#69707F';
  for (const f of [100, 300, 1000, 3000, 10000]) {
    const y = top + (1 - Math.log(f / f0) / Math.log(f1 / f0)) * (H - 1);
    g.fillRect(left - 4, y, 4, 1);
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, 8, y + 4);
  }
  const secs = L.length / sr;
  for (let s = 0; s <= secs; s += 5) {
    const x = left + (s / secs) * W;
    g.fillRect(x, top + H, 1, 4);
    g.fillText(`${s}s`, x - 6, top + H + 16);
  }
  // output level (dBFS, -60..0) under the spectrogram
  g.strokeStyle = '#B08CFF';
  g.beginPath();
  for (let x = 0; x < W; x++) {
    const y = top + H + 64 - ((Math.max(-60, env[x]) + 60) / 60) * 40;
    if (x) g.lineTo(left + x, y);
    else g.moveTo(left + x, y);
  }
  g.stroke();
  g.fillText('-60', 8, top + H + 66);
  g.fillText('0 dB', 8, top + H + 28);
  return cv.toDataURL('image/png');
}

// ---- sound sheets: every one-shot back to back (as rendered, -6 dBFS peaks), for auditioning ------
export const SHEETS = {
  birds: ['b.whistler', 'b.robin', 'b.chickadee', 'b.trill', 'b.wren', 'b.dove', 'b.cuckoo', 'b.tsee', 'b.nuthatch', 'chirp', 'caw', 'owl', 'fox'],
  farm: ['rooster', 'cluck', 'murmur', 'sheep', 'lamb', 'ribbit', 'gunk', 'quack', 'splash', 'munch', 'flyby', 'hive'],
  foley: ['step.grass', 'step.dirt', 'step.stone', 'step.wood', 'step.water', 'step.sand', 'step.snow', 'step.mud', 'paw.grass', 'paw.wood', 'paw.snow', 'jump', 'land.cat', 'land.farmer', 'meow', 'purr', 'tock', 'click', 'chime'],
  places: ['door.open', 'door.close', 'mill.open', 'mill.close', 'hatch.open', 'hatch.close', 'nest.open', 'nest.close', 'well', 'bench', 'swing', 'fire.light', 'fire.out', 'pop', 'whoosh', 'millcreak', 'drop', 'drip', 'snowthump', 'thunder.far', 'thunder.near'],
  eggs: ['glint', 'egg.pop', 'rise', 'squeak', 'dig', 'scope'],
};
async function renderSheet(snd, name, variants = 2) {
  const bank = snd.bankFor(SR);
  bank.warmAll();
  const parts = [];
  let len = 0;
  const gap = Math.floor(0.35 * SR);
  for (const key of SHEETS[name]) {
    for (let v = 0; v < variants; v++) {
      const b = bank.get(key, Math.random, v);
      // mono, at the sheet rate (thunder is rendered at half rate)
      const k = b.sampleRate / SR;
      const n = Math.floor(b.length / k);
      const m = new Float32Array(n);
      for (let c = 0; c < b.numberOfChannels; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < n; i++) m[i] += d[Math.min(d.length - 1, Math.floor(i * k))] / b.numberOfChannels;
      }
      parts.push(m);
      len += n + gap;
    }
  }
  const out = new Float32Array(len);
  let o = 0;
  for (const m of parts) {
    out.set(m, o);
    o += m.length + gap;
  }
  return { name, keys: SHEETS[name], seconds: +(len / SR).toFixed(1), wav: await toBase64(encodeWav([out], SR)), png: spectrogram(out, out, SR, `Sound sheet: ${name} (${SHEETS[name].join(', ')}), ${variants} variants each`) };
}

export function makeCheck(snd) {
  return {
    scenarios: Object.fromEntries(Object.entries(SCENARIOS).map(([k, v]) => [k, v.title])),
    render: (name, o) => renderScenario(snd, name, o),
    meter: (name, seconds) => meterScenario(snd, name, seconds),
    sheet: (name, variants) => renderSheet(snd, name, variants),
  };
}
