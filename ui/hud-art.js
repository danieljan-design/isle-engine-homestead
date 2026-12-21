// Dithered dot pictures for the HUD panels. One motif runs through them all: a small floating island
// with a windmill, a cabin and a tree. 'time' moves the sun (or the moon) along its track over the
// island, 'sky' puts the weather over it, 'season' dresses it for the time of year.
// Square dots on a 2 CSS px grid with a 4 x 4 ordered dither, in white at a few strengths: the
// panels' small echo of the scene's pixel art. Drawn only while a panel is open.

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const LEVELS = [0.14, 0.22, 0.32, 0.44, 0.58, 0.74, 0.9];
const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const bayer = (i, j) => BAYER[(i & 3) + (j & 3) * 4];

export class DotArt {
  /** kind: 'time' | 'sky' | 'season'; cell = CSS px per dot (the season picture is drawn larger) */
  constructor(canvas, kind, cell = kind === 'season' ? 3 : 2) {
    this.cv = canvas;
    this.kind = kind;
    this.C = cell;
    this.g = canvas.getContext('2d');
    this.w = this.h = this.gw = this.gh = 0;
    this.dpr = 1;
    const r = rng(kind.length * 977 + 13);
    this.stars = Array.from({ length: 14 }, () => [r(), r() * 0.55, r() * TAU]);
    this.drops = Array.from({ length: 44 }, () => [r(), r(), 0.6 + r() * 0.8]);
    this.flakes = Array.from({ length: 34 }, () => [r(), r(), 0.5 + r() * 0.7, r() * TAU]);
    this.discs = [];
  }

  fit() {
    const w = Math.round(this.cv.clientWidth);
    const h = Math.round(this.cv.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!w || !h) return false;
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.cv.width = Math.round(w * dpr);
      this.cv.height = Math.round(h * dpr);
      this.gw = Math.floor(w / this.C);
      this.gh = Math.floor(h / this.C);
      this.A = new Float32Array(this.gw * this.gh);
    }
    return true;
  }

  // ---- the dot buffer -----------------------------------------------------------------------------
  put(i, j, a) {
    i = Math.round(i);
    j = Math.round(j);
    if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) return;
    const k = j * this.gw + i;
    if (a > this.A[k]) this.A[k] = a;
  }
  clear(i, j) {
    i = Math.round(i);
    j = Math.round(j);
    if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) return;
    this.A[j * this.gw + i] = 0;
  }
  /** soft round glow in halftone dots (every other cell), density falls from r0 to r1 */
  halo(cx, cy, r0, r1, a, sx = 1) {
    const x0 = Math.max(0, Math.floor(cx - r1 * sx)) & ~1;
    const x1 = Math.min(this.gw - 1, Math.ceil(cx + r1 * sx));
    const y0 = Math.max(0, Math.floor(cy - r1)) & ~1;
    const y1 = Math.min(this.gh - 1, Math.ceil(cy + r1));
    for (let j = y0; j <= y1; j += 2)
      for (let i = x0; i <= x1; i += 2) {
        const d = Math.hypot((i - cx) / sx, j - cy);
        const den = 1 - sstep(r0, r1, d);
        if (den > bayer(i >> 1, j >> 1)) this.put(i, j, a * (0.55 + 0.45 * den));
      }
  }
  /** a filled blob from circles [[x, y, r], ...] with dithered shading (lit top, sparse underside) */
  blob(circles, a, top = 1, under = 0.35) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y, r] of circles) {
      x0 = Math.min(x0, x - r);
      x1 = Math.max(x1, x + r);
      y0 = Math.min(y0, y - r);
      y1 = Math.max(y1, y + r);
    }
    for (let j = Math.floor(y0); j <= Math.ceil(y1); j++)
      for (let i = Math.floor(x0); i <= Math.ceil(x1); i++) {
        let inside = false;
        for (const [x, y, r] of circles) if ((i - x) ** 2 + (j - y) ** 2 <= r * r) inside = true;
        if (!inside) continue;
        const v = (j - y0) / Math.max(1, y1 - y0);
        const den = top + (under - top) * sstep(0.25, 1, v);
        if (den > bayer(i, j)) this.put(i, j, a);
      }
  }
  line(xa, ya, xb, yb, a, step = 1) {
    const n = Math.max(1, Math.round(Math.hypot(xb - xa, yb - ya) / step));
    for (let s = 0; s <= n; s++) this.put(xa + ((xb - xa) * s) / n, ya + ((yb - ya) * s) / n, a);
  }
  flush() {
    const g = this.g;
    const k = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    // one pass over the grid: each dot joins the path of its nearest tone, then each tone fills once
    const cell = this.C * k;
    const cs = Math.round(cell);
    const paths = LEVELS.map(() => new Path2D());
    const used = new Uint8Array(LEVELS.length);
    for (let j = 0; j < this.gh; j++) {
      const y = Math.round(j * cell);
      for (let i = 0; i < this.gw; i++) {
        const a = this.A[j * this.gw + i];
        if (a <= 0.02) continue;
        let l = 0;
        while (l < LEVELS.length - 1 && a > (LEVELS[l] + LEVELS[l + 1]) / 2) l++;
        paths[l].rect(Math.round(i * cell), y, cs, cs);
        used[l] = 1;
      }
    }
    for (let l = 0; l < LEVELS.length; l++) {
      if (!used[l]) continue;
      g.fillStyle = `rgba(246, 250, 244, ${LEVELS[l]})`;
      g.fill(paths[l]);
    }
    // smooth discs on top (the sun and the moon are the only round, unpixelled things, as a highlight)
    for (const [gx, gy, rr, kind, ph] of this.discs) {
      // discs are given in grid units (centre) and in 2-px-dot units (radius)
      const x = gx * this.C + this.C / 2;
      const y = gy * this.C + this.C / 2;
      const r = (rr * this.C) / 2;
      const d = this.discCanvas(r, kind, ph);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(d, Math.round((x - r - 2) * k), Math.round((y - r - 2) * k));
    }
  }
  /** a sun or moon disc on its own little canvas (so the moon's bite does not cut the dots behind it) */
  discCanvas(r, kind, ph) {
    const k = this.dpr;
    const size = Math.ceil((r * 2 + 4) * k);
    const c = (this._disc ||= document.createElement('canvas'));
    if (c.width !== size) c.width = c.height = size;
    const g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, size, size);
    const x = r + 2;
    const y = r + 2;
    g.globalCompositeOperation = 'source-over';
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fillStyle = 'rgba(248, 251, 246, 0.96)';
    g.fill();
    if (kind === 'moon') {
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(x + r * 0.58, y - r * 0.34, r * 0.9, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'source-over';
    }
    // soft dithered cells over the lower right of the disc, like the texture on a paper lantern
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(60, 74, 62, 0.17)';
    for (let j = -r; j < r; j += 2)
      for (let i = -r; i < r; i += 2) {
        const s = (i + j) / (2 * r);
        if (s > 0.02 && bayer((i + 64) >> 1, (j + 64) >> 1) < s * 0.95) g.fillRect(Math.round(x + i), Math.round(y + j), 2, 2);
      }
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  // ---- the island ---------------------------------------------------------------------------------
  /** the island's top at column i (grid), set by island() */
  topAt(i) {
    const t = this._top;
    if (!t) return 0;
    return t[Math.max(0, Math.min(t.length - 1, Math.round(i - this._ix)))] ?? this._ty;
  }
  island(cx, top, half, depth, o = {}) {
    const { dim = 1, snow = 0, tufts = 1 } = o;
    const i0 = Math.floor(cx - half);
    const i1 = Math.ceil(cx + half);
    this._ix = i0;
    this._ty = top;
    this._top = [];
    for (let i = i0; i <= i1; i++) {
      const u = (i - cx) / half;
      if (Math.abs(u) > 1) {
        this._top.push(top + 3);
        continue;
      }
      const ty = Math.round(top + u * u * 2.4 - Math.sin((u + 0.35) * 2.6) * 0.9);
      this._top.push(ty);
      const jag = (hash(i * 3.1) - 0.5) * 2.4 * (1 - Math.abs(u));
      const by = Math.round(ty + 2 + depth * Math.pow(1 - Math.min(1, Math.abs(u + 0.12) / 1.05), 1.4) + jag);
      this.put(i, ty, (snow ? 0.92 : 0.8) * dim);
      if (snow && Math.abs(u) < 0.96) this.put(i, ty + 1, 0.74 * dim);
      for (let j = ty + 1; j <= ty + 2; j++) if (((i + j) & 1) === 0) this.put(i, j, 0.52 * dim);
      for (let j = ty + 3; j <= by; j++) {
        const f = 1 - (j - ty - 3) / Math.max(1, by - ty - 3);
        if (0.18 + 0.5 * f > bayer(i, j)) this.put(i, j, 0.34 * dim);
      }
      if (tufts && !snow && hash(i * 7.7) > 0.72 && Math.abs(u) < 0.9) this.put(i, ty - 1, 0.46 * dim);
    }
  }
  windmill(x, t, dim = 1, snow = 0) {
    const b = this.topAt(x);
    for (let j = 0; j < 10; j++) {
      const hw = 2 - j * 0.12;
      for (let i = Math.round(x - hw); i <= Math.round(x + hw); i++) this.put(i, b - 1 - j, (i === Math.round(x - hw) ? 0.66 : 0.5) * dim);
    }
    // cap
    this.line(x - 2, b - 11, x + 2, b - 11, (snow ? 0.9 : 0.64) * dim);
    this.line(x - 1, b - 12, x + 1, b - 12, (snow ? 0.9 : 0.64) * dim);
    this.clear(x, b - 2);
    this.clear(x, b - 3);
    const hx = x;
    const hy = b - 10;
    const a0 = t * 0.45;
    for (let s = 0; s < 4; s++) {
      const a = a0 + (s * Math.PI) / 2;
      const ex = hx + Math.cos(a) * 9;
      const ey = hy + Math.sin(a) * 9;
      this.line(hx, hy, ex, ey, 0.72 * dim);
      // the sail cloth: a second, softer line beside the spar
      for (const o of [1.1, 2.1]) {
        const px = -Math.sin(a) * o;
        const py = Math.cos(a) * o;
        this.line(hx + Math.cos(a) * 3 + px, hy + Math.sin(a) * 3 + py, ex + px, ey + py, 0.36 * dim);
      }
    }
    this.put(hx, hy, 0.9 * dim);
  }
  cabin(x, t, o = {}) {
    const { dim = 1, lit = 0, snow = 0, smoke = 1 } = o;
    const b = this.topAt(x);
    const w = 6;
    for (let j = 1; j <= 4; j++) for (let i = x - w / 2; i <= x + w / 2; i++) this.put(i, b - j, (i === x - w / 2 || i === x + w / 2 ? 0.62 : 0.46) * dim);
    // roof
    for (let r = 0; r < 4; r++) for (let i = x - w / 2 - 1 + r; i <= x + w / 2 + 1 - r; i++) this.put(i, b - 5 - r, (snow ? 0.92 : r === 0 ? 0.7 : 0.58) * dim);
    // door and window
    this.clear(x - 1, b - 1);
    this.clear(x - 1, b - 2);
    if (lit > 0.05) {
      this.put(x + 1.5, b - 3, 0.9);
      this.put(x + 2, b - 3, 0.9);
      this.halo(x + 2, b - 3, 1, 5, 0.3 * lit);
    } else this.clear(x + 2, b - 3);
    // chimney and a thread of smoke
    this.put(x + 2, b - 8, 0.6 * dim);
    this.put(x + 2, b - 9, 0.6 * dim);
    if (smoke)
      for (let k = 0; k < 5; k++) {
        const p = (t * 0.25 + k / 5) % 1;
        this.put(x + 2 + Math.sin(p * 5 + k) * 1.2 + p * 3, b - 10 - p * 12, 0.36 * (1 - p) * dim + 0.06);
      }
  }
  tree(x, t, o = {}) {
    const { dim = 1, leaves = 1, bloom = 0, bare = 0, snow = 0, k = 1 } = o;
    const b = this.topAt(x);
    const trunk = Math.round(4 * k);
    for (let j = 1; j <= trunk; j++) {
      this.put(x, b - j, 0.64 * dim);
      if (k > 1.2 && j < trunk - 1) this.put(x + 1, b - j, 0.5 * dim);
    }
    if (bare) {
      const L = (xa, ya, xb, yb, a) => this.line(x + xa * k, b - ya * k, x + xb * k, b - yb * k, a * dim);
      L(0, 4, -3.2, 8.4, 0.62);
      L(0.3, 5, 3.4, 9, 0.62);
      L(0, 4, 0, 10.6, 0.62);
      L(-2, 7, -4.4, 9.2, 0.5);
      L(2.2, 7.6, 4.6, 8.4, 0.5);
      L(0, 9, -1.6, 11.2, 0.5);
      if (snow) for (const [dx, dy] of [[-3.2, 8.9], [3.4, 9.5], [0, 11.1], [-4.4, 9.7], [4.6, 8.9], [-1.6, 11.7]]) this.put(x + dx * k, b - dy * k, 0.92);
      return;
    }
    const sway = Math.sin(t * 0.8) * 0.3;
    const C = [
      [x + sway, b - 8 * k, 4.2 * k],
      [x - 2.6 * k + sway, b - 6.5 * k, 3 * k],
      [x + 2.8 * k + sway, b - 6.8 * k, 3 * k],
    ];
    this.blob(C, 0.52 * dim, 0.95 * leaves, 0.4 * leaves);
    if (bloom)
      for (let n = 0; n < 9 * k * k; n++) {
        const a = hash(n * 9.1) * TAU;
        const r = Math.sqrt(hash(n * 4.3)) * 4.4 * k;
        this.put(x + sway + Math.cos(a) * r, b - 8 * k + Math.sin(a) * r * 0.8, 0.94);
      }
  }

  // ---- the pictures -------------------------------------------------------------------------------
  draw(s, t) {
    if (!this.fit()) return;
    this.A.fill(0);
    this.discs.length = 0;
    if (this.kind === 'time') this.drawTime(s, t);
    else if (this.kind === 'sky') this.drawSky(s, t);
    else this.drawSeason(s, t);
    this.flush();
  }

  /** the sun (or the moon) on its track over the island */
  drawTime(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.7);
    const h = ((s.hour % 24) + 24) % 24;
    const day = h >= 5.5 && h <= 20.5;
    const p = day ? (h - 5.5) / 15 : (((h - 20.5 + 24) % 24) / 9);
    const rx = gw * 0.4;
    const ry = top - 9;
    // the track: a dotted half ellipse
    for (let a = 0; a <= Math.PI + 1e-3; a += Math.PI / 40) this.put(Math.round(cx + Math.cos(a) * rx) & ~1, Math.round(top - Math.sin(a) * ry) & ~1, 0.2);
    const a = Math.PI - p * Math.PI;
    const sx = cx + Math.cos(a) * rx;
    const sy = top - Math.sin(a) * ry;
    const low = 1 - sstep(0.12, 0.3, Math.sin(a));
    const lit = day ? 0 : 1;
    if (!day) {
      for (const [u, v, ph] of this.stars) {
        const tw = 0.5 + 0.5 * Math.sin(t * 0.9 + ph);
        if (tw > 0.25) this.put(Math.round(4 + u * (gw - 8)), Math.round(3 + v * (top - 10)), 0.25 + 0.5 * tw);
      }
    }
    // glow: round, spread along the horizon when the sun is low
    this.halo(sx, sy, day ? 5 : 4.4, day ? 16 : 12, day ? 0.5 : 0.34);
    if (day && low > 0) this.halo(sx, top - 1, 2, 16 * low, 0.36 * low, 2.2);
    this.island(cx, top, gw * 0.3, 15, { dim: day ? 1 : 0.78 });
    this.windmill(cx - gw * 0.15, t, day ? 1 : 0.78);
    this.cabin(cx + gw * 0.02, t, { dim: day ? 1 : 0.78, lit });
    this.tree(cx + gw * 0.18, t, { dim: day ? 1 : 0.78 });
    this.discs.push([sx, sy, day ? 9 : 8, day ? 'sun' : 'moon', t]);
  }

  /** the weather over the island */
  drawSky(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.72);
    const w = s.weather;
    const snowy = w === 'snow';
    const fog = w === 'fog';
    const drift = Math.sin(t * 0.13) * 3;
    const ca = [
      [cx - 9 + drift, 17, 5.2],
      [cx - 2 + drift, 13, 7.4],
      [cx + 7 + drift, 16, 6],
      [cx + 13 + drift, 19, 3.8],
      [cx - 14 + drift, 20, 3.4],
    ];
    const cb = ca.map(([x, y, r]) => [x + 22 - drift * 1.6, y - 5, r * 0.62]);
    if (w === 'clear') {
      const sx = cx + gw * 0.18;
      const sy = 15;
      this.halo(sx, sy, 4.6, 14, 0.46);
      const a0 = t * 0.12;
      for (let k = 0; k < 8; k++) {
        const a = a0 + (k * TAU) / 8;
        for (let r = 8; r <= (k % 2 ? 10 : 12); r += 2) this.put(sx + Math.cos(a) * r, sy + Math.sin(a) * r, 0.62);
      }
      this.discs.push([sx, sy, 8, 'sun', t]);
    }
    if (w === 'cloudy') {
      this.blob(cb, 0.4, 0.9, 0.3);
      this.blob(ca, 0.8, 1, 0.42);
    }
    if (w === 'rain' || w === 'storm' || snowy) {
      const storm = w === 'storm';
      if (storm) this.blob(cb, 0.3, 0.75, 0.25);
      this.blob(ca, storm ? 0.52 : snowy ? 0.74 : 0.62, storm ? 0.85 : 1, storm ? 0.5 : 0.42);
      if (!snowy) {
        const n = storm ? 44 : 30;
        for (let k = 0; k < n; k++) {
          const [u, ph, sp] = this.drops[k];
          const x0 = cx - 16 + u * 34 + drift;
          const len = top - 26;
          const y = 25 + ((ph * len + t * 22 * sp * (storm ? 1.5 : 1)) % len);
          const x = x0 - (y - 25) * (storm ? 0.22 : 0.12);
          this.put(x, y, 0.6);
          this.put(x + 0.25, y - 1, 0.36);
        }
      }
      if (storm) {
        const cyc = t % 5.5;
        if (cyc < 0.34) {
          const f = 1 - cyc / 0.34;
          let x = cx + 3 + drift;
          let y = 22;
          const pts = [[x, y]];
          for (let k = 0; k < 5; k++) {
            x += k % 2 ? -3 : 3;
            y += 4.5;
            pts.push([x, y]);
          }
          for (let k = 0; k < pts.length - 1; k++) this.line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], 0.95 * f + 0.05);
          this.halo(cx + drift, 14, 4, 20, 0.3 * f);
        }
      }
    }
    if (snowy) {
      for (const [u, ph, sp, sw] of this.flakes) {
        const len = top - 22;
        const y = 22 + ((ph * len + t * 5 * sp) % len);
        const x = cx - 22 + u * 46 + Math.sin(t * 0.7 + sw) * 1.6;
        this.put(x, y, 0.78);
      }
    }
    this.island(cx, top, gw * 0.28, 13, { dim: fog ? 0.7 : 1, snow: snowy ? 1 : 0 });
    this.windmill(cx - gw * 0.13, t * (w === 'storm' ? 2.2 : w === 'clear' ? 0.8 : 1.2), fog ? 0.7 : 1, snowy);
    this.cabin(cx + gw * 0.03, t, { dim: fog ? 0.7 : 1, snow: snowy ? 1 : 0, smoke: w !== 'storm' });
    this.tree(cx + gw * 0.18, t, { dim: fog ? 0.7 : 1 });
    if (fog) {
      // soft bands of mist drifting past at different speeds
      for (let b = 0; b < 5; b++) {
        const y = 10 + b * 9;
        const sp = (b % 2 ? -1 : 1) * (1.4 + b * 0.5);
        for (let j = y; j < y + 6; j++)
          for (let i = 0; i < gw; i++) {
            const n = 0.55 + 0.45 * Math.sin((i + t * sp) * 0.09 + b * 1.7) * Math.sin((i - t * sp * 0.6) * 0.041 + b);
            const edge = 1 - Math.abs((j - y - 2.5) / 3.2);
            if (n * edge * 0.8 > bayer(i, j)) this.put(i, j, 0.4);
          }
      }
    }
  }

  /** the island through the seasons */
  drawSeason(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.7);
    const se = ((s.season % 4) + 4) % 4;
    const winter = se === 3;
    if (se === 1) {
      const sx = cx + gw * 0.33;
      this.halo(sx, 13, 4, 12, 0.42);
      this.discs.push([sx, 13, 6.4, 'sun', t]);
    }
    this.island(cx, top, gw * 0.36, 18, { snow: winter ? 1 : 0, tufts: !winter });
    this.windmill(cx - gw * 0.22, t, 1, winter);
    this.cabin(cx - gw * 0.04, t, { snow: winter ? 1 : 0 });
    const tx = Math.round(cx + gw * 0.16);
    if (se === 0) this.tree(tx, t, { bloom: 1, leaves: 0.78, k: 1.55 });
    else if (se === 1) this.tree(tx, t, { leaves: 1.05, k: 1.55 });
    else if (se === 2) this.tree(tx, t, { leaves: 0.6, k: 1.55 });
    else this.tree(tx, t, { bare: 1, snow: 1, k: 1.55 });
    // what drifts in the air
    if (se === 0)
      for (let k = 0; k < 12; k++) {
        const [u, ph, sp] = this.drops[k];
        const p = (ph + t * 0.05 * sp) % 1;
        this.put(tx - 10 + u * 34 + p * 22, top - 30 + p * 26 + Math.sin(t + k) * 1.5, 0.66);
      }
    if (se === 2)
      for (let k = 0; k < 10; k++) {
        const [u, ph, sp, sw] = this.flakes[k];
        const p = (ph + t * 0.06 * sp) % 1;
        const x = tx - 4 + u * 10 + Math.sin(t * 1.4 + sw) * 3 + p * 10;
        const y = top - 12 + p * 22;
        const flip = Math.sin(t * 3 + sw) > 0;
        this.put(x, y, 0.72);
        this.put(x + (flip ? 1 : -1), y + (flip ? 0 : 1), 0.5);
      }
    if (winter)
      for (const [u, ph, sp, sw] of this.flakes) {
        const len = gh - 4;
        const y = 2 + ((ph * len + t * 4 * sp) % len);
        const x = u * gw + Math.sin(t * 0.6 + sw) * 1.5;
        this.put(x, y, 0.7);
      }
  }
}
