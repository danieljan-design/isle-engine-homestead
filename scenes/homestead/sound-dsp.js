import { mulberry32 } from '../../engine/noise.js';

// Plain-JS DSP for the sound module: seeded noise, filters, envelopes and a few synthesis blocks
// (tones, bubbles, modal knocks, filtered bursts, formant voices, stick-slip creaks). Every sound the
// island makes is computed with these into Float32Arrays once, then played by WebAudio. No files.

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const db = (d) => Math.pow(10, d / 20);

/** piecewise-linear curve through [[u, v], ...] (u ascending), as a function of u */
export function pw(pts) {
  const n = pts.length;
  return (u) => {
    if (u <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < n; i++) {
      if (u <= pts[i][0]) {
        const a = pts[i - 1], b = pts[i];
        return a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0] || 1);
      }
    }
    return pts[n - 1][1];
  };
}

/** attack / release envelope on normalised time u: sine-shaped ends, flat middle */
export function ar(u, a = 0.1, r = 0.3) {
  if (u < 0 || u > 1) return 0;
  if (u < a) return Math.sin((u / a) * Math.PI * 0.5) ** 2;
  if (u > 1 - r) return Math.cos(((u - (1 - r)) / r) * Math.PI * 0.5) ** 2;
  return 1;
}
/** percussive envelope: quick sine attack, then (1 - u)^k */
export function perc(u, a = 0.02, k = 3) {
  if (u < 0 || u >= 1) return 0;
  if (u < a) return Math.sin((u / a) * Math.PI * 0.5);
  return Math.pow((1 - u) / (1 - a), k);
}

/** state-variable filter (TPT form): one tick gives lp, bp, bpn (unity peak) and hp */
export class SVF {
  constructor(sr, f = 1000, q = 0.707) {
    this.sr = sr;
    this.s1 = 0;
    this.s2 = 0;
    this.lp = 0;
    this.bp = 0;
    this.bpn = 0;
    this.hp = 0;
    this.set(f, q);
  }
  set(f, q = this.q) {
    this.q = q;
    const g = Math.tan((Math.PI * Math.min(Math.max(f, 5), this.sr * 0.45)) / this.sr);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  }
  tick(x) {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.lp = v2;
    this.bp = v1;
    this.bpn = v1 * this.k;
    this.hp = x - this.k * v1 - v2;
    return v2;
  }
}

/** one-pole lowpass (and highpass as x - lp) */
export class OnePole {
  constructor(sr, f) {
    this.z = 0;
    this.sr = sr;
    this.set(f);
  }
  set(f) {
    this.a = 1 - Math.exp((-TAU * f) / this.sr);
    return this;
  }
  lp(x) {
    return (this.z += this.a * (x - this.z));
  }
  hp(x) {
    return x - (this.z += this.a * (x - this.z));
  }
}

/** seeded noise: white, pink (Kellet) and brown (leaky integrator) */
export class Noise {
  constructor(rand) {
    this.r = rand;
    this.b0 = this.b1 = this.b2 = 0;
    this.br = 0;
  }
  white() {
    return this.r() * 2 - 1;
  }
  pink() {
    const w = this.r() * 2 - 1;
    this.b0 = 0.99765 * this.b0 + w * 0.099046;
    this.b1 = 0.963 * this.b1 + w * 0.2965164;
    this.b2 = 0.57 * this.b2 + w * 1.0526913;
    return (this.b0 + this.b1 + this.b2 + w * 0.1848) * 0.22;
  }
  brown() {
    this.br = (this.br + 0.02 * (this.r() * 2 - 1)) / 1.02;
    return this.br * 3.5;
  }
}

/** slowly wandering value in [-1, 1] (smoothed random steps), for vibrato, flutter and swells */
export class Drift {
  constructor(rand, sr, hz) {
    this.r = rand;
    this.v = 0;
    this.goal = rand() * 2 - 1;
    this.k = 1 - Math.exp((-TAU * hz) / sr);
    this.n = Math.max(1, Math.round(sr / (hz * 3)));
    this.i = 0;
  }
  tick() {
    if (++this.i >= this.n) {
      this.i = 0;
      this.goal = this.r() * 2 - 1;
    }
    this.v += (this.goal - this.v) * this.k;
    return this.v;
  }
}

/** band-limited sawtooth step (PolyBLEP) for a phase in [0, 1) and increment dt */
export function saw(ph, dt) {
  let s = 2 * ph - 1;
  if (ph < dt) {
    const t = ph / dt;
    s -= t + t - t * t - 1;
  } else if (ph > 1 - dt) {
    const t = (ph - 1) / dt;
    s -= t * t + t + t + 1;
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// the synth: blocks that add sound into Float32Arrays. One Synth per generated buffer (seeded).

export class Synth {
  constructor(sr, seed = 1) {
    this.sr = sr;
    this.r = mulberry32(seed >>> 0);
    this.noise = new Noise(this.r);
  }
  rnd(a = 0, b = 1) {
    return a + (b - a) * this.r();
  }
  int(a, b) {
    return Math.floor(this.rnd(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.r() * arr.length)];
  }
  chance(p) {
    return this.r() < p;
  }
  /** log-uniform between a and b */
  logr(a, b) {
    return a * Math.pow(b / a, this.r());
  }
  buf(sec) {
    return new Float32Array(Math.max(1, Math.ceil(sec * this.sr)));
  }
  span(out, t0, dur) {
    const i0 = Math.max(0, Math.floor(t0 * this.sr));
    const n = Math.max(1, Math.floor(dur * this.sr));
    return [i0, Math.min(out.length, i0 + n), n];
  }

  /** a tone: frequency f(u) Hz and amplitude a(u) over normalised time u; harm = [a2, a3, ...] */
  tone(out, t0, dur, f, a, harm = null, pan = null) {
    const [i0, i1, n] = this.span(out, t0, dur);
    const sr = this.sr;
    let ph = this.r();
    const nh = harm ? harm.length : 0;
    const base = Math.floor(t0 * sr);
    for (let i = i0; i < i1; i++) {
      const u = (i - base) / n;
      ph += f(u) / sr;
      ph -= Math.floor(ph);
      const p = TAU * ph;
      let s = Math.sin(p);
      for (let h = 0; h < nh; h++) s += harm[h] * Math.sin(p * (h + 2));
      out[i] += a(u) * s;
    }
  }

  /** filtered noise burst. type 'lp' | 'bp' | 'hp'; f -> f1 sweep; env = perc(att, k) unless shape(u) given */
  burst(out, t0, dur, amp, { type = 'bp', f = 2000, f1 = f, q = 0.7, att = 0.01, k = 3, shape = null, color = 'white' } = {}) {
    const [i0, i1, n] = this.span(out, t0, dur);
    const flt = new SVF(this.sr, f, q);
    const nz = this.noise;
    const sweep = f1 !== f;
    const base = Math.floor(t0 * this.sr);
    for (let i = i0; i < i1; i++) {
      const u = (i - base) / n;
      if (sweep && (i & 31) === 0) flt.set(f * Math.pow(f1 / f, u), q);
      const x = color === 'pink' ? nz.pink() : color === 'brown' ? nz.brown() : nz.white();
      flt.tick(x);
      const y = type === 'lp' ? flt.lp : type === 'hp' ? flt.hp : flt.bpn;
      out[i] += amp * y * (shape ? shape(u) : perc(u, att, k));
    }
  }

  /** a gas bubble in water (Minnaert): a sine whose pitch rises as it rings down */
  bubble(out, t0, f0, dur, amp, rise = 0.6) {
    const [i0, i1, n] = this.span(out, t0, dur);
    const sr = this.sr;
    let ph = 0;
    const atk = Math.max(2, Math.floor(sr * 0.0015));
    for (let i = i0; i < i1; i++) {
      const j = i - i0;
      const u = j / n;
      ph += (f0 * (1 + rise * u)) / sr;
      const e = Math.exp(-4.5 * u) * (1 - u) * (j < atk ? j / atk : 1);
      out[i] += amp * e * Math.sin(TAU * ph);
    }
  }

  /** modal ring: damped sines [[f, tau (s), gain], ...] struck at t0 (wood, stone, metal, bells) */
  modes(out, t0, amp, list, { click = 0.3, clickF = 3000 } = {}) {
    const sr = this.sr;
    const i0 = Math.floor(t0 * sr);
    for (const [f, tau, g] of list) {
      const n = Math.min(out.length - i0, Math.floor(tau * sr * 6));
      const w = (TAU * f) / sr;
      const d = Math.exp(-1 / (tau * sr));
      // recursive damped sine (2-pole resonator impulse response)
      let y1 = 0, y2 = 0;
      const c = 2 * d * Math.cos(w), d2 = d * d;
      let x = Math.sin(w) * amp * g;
      for (let j = 0; j < n; j++) {
        const y = x + c * y1 - d2 * y2;
        x = 0;
        y2 = y1;
        y1 = y;
        out[i0 + j] += y;
      }
    }
    if (click > 0) this.burst(out, t0, 0.004, amp * click, { type: 'bp', f: clickF, q: 0.8, att: 0.05, k: 2 });
  }

  /** tiny noise grains: n clicks spread over [t0, t0 + span] (crunch, grit, crackle, rustle) */
  grains(out, t0, span, n, amp, fLo, fHi, { q = 1.2, dLo = 0.001, dHi = 0.003, shape = null } = {}) {
    for (let k = 0; k < n; k++) {
      const u = this.r();
      if (shape && this.r() > shape(u)) continue;
      const a = amp * this.logr(0.2, 1);
      this.burst(out, t0 + u * span, this.rnd(dLo, dHi), a, { type: 'bp', f: this.logr(fLo, fHi), q, att: 0.15, k: 2 });
    }
  }

  /**
   * Voiced sound through formants: band-limited saw source with jitter and breath, three parallel
   * band-passes whose centres follow formants(u) -> [f1, f2, f3]. Animals and the cat use this.
   */
  voice(out, t0, dur, { f0, amp, formants, bw = [90, 130, 200], fg = [1, 0.55, 0.25], breath = 0.06, jitter = 0.008, trem = null, bright = 0.0, lp = 5000 }) {
    const [i0, i1, n] = this.span(out, t0, dur);
    const sr = this.sr;
    const F = [new SVF(sr), new SVF(sr), new SVF(sr)];
    const soft = new SVF(sr, lp, 0.6); // animals are heard softened: no buzz above lp
    const nz = this.noise;
    const jd = new Drift(this.r, sr, 30);
    let ph = this.r();
    const base = Math.floor(t0 * sr);
    let fm = formants(0);
    for (let i = i0; i < i1; i++) {
      const u = (i - base) / n;
      if (((i - i0) & 31) === 0) {
        fm = formants(u);
        for (let k = 0; k < 3; k++) F[k].set(fm[k], fm[k] / bw[k]);
      }
      const fr = f0(u) * (1 + jitter * jd.tick());
      const dt = fr / sr;
      ph += dt;
      ph -= Math.floor(ph);
      let src = saw(ph, dt) * (1 - breath) + nz.white() * breath * 1.6;
      if (trem) src *= 1 - trem[1] * (0.5 + 0.5 * Math.cos(TAU * trem[0] * (i - base) / sr));
      let y = 0;
      for (let k = 0; k < 3; k++) {
        F[k].tick(src);
        y += F[k].bpn * fg[k];
      }
      out[i] += amp(u) * soft.tick(y + bright * src * 0.15);
    }
  }

  /**
   * Stick-slip creak (doors, ropes, timber): an impulse train at rate(u) Hz with jitter, ringing a
   * small bank of resonant band-passes [[f, q, g], ...].
   */
  creak(out, t0, dur, { rate, amp, modes, jitter = 0.12 }) {
    const [i0, i1, n] = this.span(out, t0, dur);
    const sr = this.sr;
    const R = modes.map(([f, q]) => new SVF(sr, f, q));
    const G = modes.map((m) => m[2]);
    // each slip is a soft ~1 ms bump (not a click), so the wood's resonances carry the sound
    const W = Math.max(4, Math.round(sr * 0.0011));
    const pulse = new Float32Array(W).map((_, k) => Math.sin((Math.PI * (k + 0.5)) / W) ** 2 / (W * 0.5));
    let next = 0, pi = W, pa = 0;
    const base = Math.floor(t0 * sr);
    for (let i = i0; i < i1; i++) {
      const u = (i - base) / n;
      if (--next <= 0) {
        const r = Math.max(1, rate(u));
        next = (sr / r) * (1 + jitter * (this.r() * 2 - 1));
        pa = (0.6 + 0.4 * this.r()) * (this.r() < 0.5 ? 1 : -1);
        pi = 0;
      }
      const x = pi < W ? pulse[pi++] * pa : 0;
      let y = 0;
      for (let k = 0; k < R.length; k++) {
        R[k].tick(x);
        y += R[k].bp * G[k];
      }
      out[i] += amp(u) * y;
    }
  }

  /** draw into a scratch buffer with fn(buf), scale it to `peak`, then mix it into out at t0 */
  part(out, t0, sec, peak, fn) {
    const tmp = this.buf(sec);
    fn(tmp);
    normalize([tmp], peak);
    mixAt(out, tmp, t0, this.sr);
  }

  /** a stereo layer: fn(L, R) fills it, then it is scaled to the given rms */
  layer(sec, rms, fn) {
    const L = this.buf(sec), R = this.buf(sec);
    fn(L, R);
    normalize([L, R], 0.5, rms);
    return [L, R];
  }

  /** Karplus-Strong pluck (a loose string, a frog's banjo "gunk") */
  pluck(out, t0, f, dur, amp, { bright = 0.5, decay = 0.996 } = {}) {
    const sr = this.sr;
    const L = Math.max(2, Math.round(sr / f));
    const line = new Float32Array(L);
    for (let i = 0; i < L; i++) line[i] = this.r() * 2 - 1;
    let p = 0, last = 0;
    const [i0, i1, n] = this.span(out, t0, dur);
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / n;
      const cur = line[p];
      const nxt = line[(p + 1) % L];
      const v = decay * (bright * cur + (1 - bright) * 0.5 * (cur + nxt));
      line[p] = v;
      p = (p + 1) % L;
      last = cur;
      out[i] += amp * last * (1 - u) * (i - i0 < 40 ? (i - i0) / 40 : 1);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// buffer helpers

export function peakOf(chs) {
  let p = 0;
  for (const c of chs) for (let i = 0; i < c.length; i++) p = Math.max(p, Math.abs(c[i]));
  return p;
}
export function rmsOf(chs) {
  let s = 0, n = 0;
  for (const c of chs) {
    for (let i = 0; i < c.length; i++) s += c[i] * c[i];
    n += c.length;
  }
  return Math.sqrt(s / Math.max(1, n));
}
/** scale so the peak is `peak` (or the rms is `rms` when given) */
export function normalize(chs, peak = 0.5, rms = 0) {
  const k = rms > 0 ? rms / Math.max(1e-9, rmsOf(chs)) : peak / Math.max(1e-9, peakOf(chs));
  for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= k;
  return chs;
}
/** short fades at both ends (no clicks) */
export function fadeEdges(c, sr, inMs = 2, outMs = 8) {
  const a = Math.min(c.length >> 1, Math.floor((inMs / 1000) * sr));
  const b = Math.min(c.length >> 1, Math.floor((outMs / 1000) * sr));
  for (let i = 0; i < a; i++) c[i] *= i / a;
  for (let i = 0; i < b; i++) c[c.length - 1 - i] *= i / b;
  return c;
}
/** remove DC and sub-sonic drift (one-pole highpass) */
export function dcBlock(c, sr, f = 22) {
  const k = Math.exp((-TAU * f) / sr);
  let x1 = 0, y1 = 0;
  for (let i = 0; i < c.length; i++) {
    const x = c[i];
    const y = x - x1 + k * y1;
    x1 = x;
    y1 = y;
    c[i] = y;
  }
  return c;
}
/** make a seamless loop: the last `fade` seconds cross-fade (equal power) into the start */
export function loopify(c, sr, fade = 0.25) {
  const F = Math.min(Math.floor(fade * sr), c.length >> 2);
  const N = c.length - F;
  const out = new Float32Array(N);
  out.set(c.subarray(0, N));
  for (let i = 0; i < F; i++) {
    const t = i / F;
    out[i] = c[i] * Math.sin(t * Math.PI * 0.5) + c[N + i] * Math.cos(t * Math.PI * 0.5);
  }
  return out;
}
/** add src into out starting at t0 seconds */
export function mixAt(out, src, t0, sr, gain = 1) {
  const i0 = Math.max(0, Math.floor(t0 * sr));
  const n = Math.min(src.length, out.length - i0);
  for (let i = 0; i < n; i++) out[i0 + i] += src[i] * gain;
}
/** sum stereo layers: dst[c] += src[c] * gain */
export function sum2(dst, src, gain = 1) {
  for (let c = 0; c < dst.length; c++) {
    const d = dst[c], s = src[c % src.length];
    for (let i = 0; i < d.length && i < s.length; i++) d[i] += s[i] * gain;
  }
  return dst;
}
/** feedback comb with a damped loop (the echo down a well shaft) */
export function comb(c, sr, delay, fb, lpf, wet = 0.6) {
  const D = Math.max(1, Math.round(delay * sr));
  const line = new Float32Array(D);
  const lp = new OnePole(sr, lpf);
  let p = 0;
  for (let i = 0; i < c.length; i++) {
    const y = line[p];
    line[p] = c[i] + lp.lp(y) * fb;
    p = (p + 1) % D;
    c[i] = c[i] * 0.75 + y * wet;
  }
  return c;
}

/** add a mono event into a stereo pair at pan p in [-1, 1] */
export function addPanned(L, R, src, at, p, gain = 1) {
  const th = ((clamp(p, -1, 1) + 1) * Math.PI) / 4;
  const gl = Math.cos(th) * gain, gr = Math.sin(th) * gain;
  const n = Math.min(src.length, L.length - at);
  for (let i = 0; i < n; i++) {
    L[at + i] += src[i] * gl;
    R[at + i] += src[i] * gr;
  }
}

/** 16-bit PCM WAV (interleaved, TPDF dither) from channel arrays */
export function encodeWav(chs, sr) {
  const nc = chs.length, n = chs[0].length;
  const buf = new ArrayBuffer(44 + n * nc * 2);
  const v = new DataView(buf);
  const str = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * nc * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, nc, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * nc * 2, true);
  v.setUint16(32, nc * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * nc * 2, true);
  let o = 44;
  const r = mulberry32(99);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const d = (r() - r()) / 32768;
      const s = Math.max(-1, Math.min(1, chs[c][i] + d));
      v.setInt16(o, Math.round(s * 32767), true);
      o += 2;
    }
  }
  return buf;
}
