// Deterministic noise and random helpers for procedural modelling (CPU side).
// Every scene builds from fixed seeds, so the island looks the same on every load.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded random source with handy helpers. */
export class Rng {
  constructor(seed = 1) {
    this.next = mulberry32(seed);
  }
  float(a = 0, b = 1) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.float(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  /** roughly normal, mean 0, sd 1 */
  gauss() {
    let u = 0;
    for (let i = 0; i < 4; i++) u += this.next();
    return (u - 2) * 1.732;
  }
}

/** Integer hash -> [0, 1). */
export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth value noise in [0, 1]. */
export function vnoise(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = fade(xf);
  const v = fade(yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal value noise in [0, 1]. */
export function fbm(x, y, octaves = 4, seed = 0, lacunarity = 2.03, gain = 0.5) {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * freq, y * freq, seed + i * 17) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged fractal noise in [0, 1] (sharp crests, for mountains). */
export function ridged(x, y, octaves = 5, seed = 0) {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(vnoise(x * freq, y * freq, seed + i * 31) * 2 - 1);
    n *= n;
    sum += n * amp * prev;
    norm += amp;
    prev = n;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Poisson-disk style scatter inside a rectangle (Bridson). accept(x, z) can veto points.
 * Returns [[x, z], ...].
 */
export function scatter({ x0, z0, x1, z1, r, rng, accept = () => true, tries = 24, max = Infinity }) {
  const cell = r / Math.SQRT2;
  const gw = Math.ceil((x1 - x0) / cell);
  const gh = Math.ceil((z1 - z0) / cell);
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts = [];
  const active = [];
  const put = (x, z) => {
    const gx = Math.floor((x - x0) / cell);
    const gz = Math.floor((z - z0) / cell);
    grid[gz * gw + gx] = pts.length;
    pts.push([x, z]);
    active.push(pts.length - 1);
  };
  const ok = (x, z) => {
    if (x < x0 || x >= x1 || z < z0 || z >= z1) return false;
    const gx = Math.floor((x - x0) / cell);
    const gz = Math.floor((z - z0) / cell);
    for (let j = Math.max(0, gz - 2); j <= Math.min(gh - 1, gz + 2); j++) {
      for (let i = Math.max(0, gx - 2); i <= Math.min(gw - 1, gx + 2); i++) {
        const k = grid[j * gw + i];
        if (k >= 0) {
          const dx = pts[k][0] - x;
          const dz = pts[k][1] - z;
          if (dx * dx + dz * dz < r * r) return false;
        }
      }
    }
    return true;
  };
  // seed with a few random starts so disconnected regions fill too
  for (let s = 0; s < 64 && pts.length < max; s++) {
    const x = rng.float(x0, x1);
    const z = rng.float(z0, z1);
    if (ok(x, z) && accept(x, z)) put(x, z);
  }
  while (active.length && pts.length < max) {
    const ai = Math.floor(rng.next() * active.length);
    const [px, pz] = pts[active[ai]];
    let found = false;
    for (let t = 0; t < tries; t++) {
      const a = rng.float(0, Math.PI * 2);
      const d = rng.float(r, 2 * r);
      const x = px + Math.cos(a) * d;
      const z = pz + Math.sin(a) * d;
      if (ok(x, z) && accept(x, z)) {
        put(x, z);
        found = true;
        break;
      }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts;
}
