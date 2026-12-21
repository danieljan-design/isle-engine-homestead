import * as THREE from 'three';
import { rampLinear } from '../../engine/palette.js';
import { Rng, clamp, smoothstep } from '../../engine/noise.js';
import { SKY_GLSL, shared } from './sky-glsl.js';

// Weather and season particles in one pool and one draw call: rain streaks (slanted with the wind),
// splashes, snowflakes, spring petals, summer pollen, autumn leaves and winter flurries. Everything
// spawns in the slab of air the camera sees (so the count on screen stays the same at every zoom),
// depth-tests against the world, and lands on the real ground or water.

const VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
in vec3 aShape; // shape id, alpha (stipple), lit (0 = keeps its colour at night, 1 = takes the light)
in float aGlow;
out vec3 vColor;
out float vGlow;
flat out float vShape;
flat out float vSize;
flat out float vAlpha;
flat out float vLit;
void main() {
  vColor = aColor;
  vGlow = aGlow;
  vShape = aShape.x;
  vAlpha = aShape.y;
  vLit = aShape.z;
  vSize = max(1.0, floor(aSize + 0.5));
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  gl_PointSize = vSize;
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform float uSlope;
uniform vec3 uTint;
uniform sampler2D uPalette;
uniform float uSeason;
in vec3 vColor;
in float vGlow;
flat in float vShape;
flat in float vSize;
flat in float vAlpha;
flat in float vLit;
${SKY_GLSL}
void main() {
  if (uPass > 0.5) discard;
  float n = vSize;
  vec2 px = floor(gl_PointCoord * n);
  float c = floor(n * 0.5);
  int sh = int(vShape + 0.5);
  if (sh == 1) {
    if (px.x != c) discard; // vertical streak
  } else if (sh == 2) {
    if (px.x != c + floor((px.y - c) * uSlope + 0.5)) discard; // rain streak leaning with the wind
  } else if (sh == 3) {
    if (px.y != c) discard; // horizontal pair (a leaf seen edge-on)
  } else if (sh == 4) {
    if (px.x != c && px.y != c) discard; // little plus (a glint)
  }
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (vAlpha < 0.999 && skBayer(pix) >= vAlpha) discard;
  vec3 col = vColor * mix(vec3(1.0), uTint, vLit);
  oColor = vec4(col, vGlow);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

const K = { RAIN: 0, SPLASH: 1, SNOW: 2, REST: 3, PETAL: 4, POLLEN: 5, LEAF: 6, FLURRY: 7 };
const SH = { square: 0, vstreak: 1, rain: 2, hpair: 3, plus: 4 };

export class SkyParticles {
  constructor({ scene, L, capacity = 4200, seed = 77, flora = null }) {
    this.L = L;
    this.rng = new Rng(seed);
    this.cap = capacity;
    this.n = 0;
    const N = capacity;
    const f = () => new Float32Array(N);
    Object.assign(this, { x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(), age: f(), life: f(), size: f(), shape: f(), alpha: f(), lit: f(), glow: f(), r: f(), g: f(), b: f(), ph: f(), kind: new Uint8Array(N), aux: f() });
    this.counts = new Int32Array(8);

    const geo = new THREE.BufferGeometry();
    const dyn = (k) => new THREE.BufferAttribute(new Float32Array(N * k), k).setUsage(THREE.DynamicDrawUsage);
    this.aPos = dyn(3);
    this.aSize = dyn(1);
    this.aColor = dyn(3);
    this.aShape = dyn(3);
    this.aGlow = dyn(1);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aShape', this.aShape);
    geo.setAttribute('aGlow', this.aGlow);
    geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...shared('uPass', 'uPixOrigin', 'uPalette', 'uSeason'), uSlope: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.name = 'sky:particles';
    scene.add(this.points);

    // where things land: ground or water (1 m grid), the cloud sea off the island
    const B = L.BOUNDS;
    const G = (this.top = { x0: B.x0, z0: B.z0, step: 1, nx: Math.ceil(B.x1 - B.x0) + 1, nz: Math.ceil(B.z1 - B.z0) + 1, h: null, water: null });
    G.h = new Float32Array(G.nx * G.nz);
    G.water = new Uint8Array(G.nx * G.nz);
    for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
      const x = G.x0 + i, z = G.z0 + j;
      const k = j * G.nx + i;
      if (L.edgeDist(x, z) < 0.3) { G.h[k] = -49; continue; }
      const gh = L.height(x, z);
      const w = L.waterLevelAt(x, z);
      if (w !== null && w > gh + 0.02) { G.h[k] = w; G.water[k] = 1; } else G.h[k] = gh;
    }

    // tree canopies (from flora when it exposes them): leaves fall from the broadleaf trees,
    // spring petals from the orchard's apple trees first
    this.canopies = [];
    this.blossom = [];
    const list = Array.isArray(flora?.trees) ? flora.trees : [];
    for (const t of list) {
      const c = canopyOf(t, L);
      if (!c || t.kind === 'pine') continue;
      this.canopies.push(c);
      if (t.kind === 'apple') this.blossom.push(c);
    }

    // colours
    const lin = (name, tone, season = 1) => rampLinear(name, tone, season);
    this.C = {
      rain: [lin('sky.rain', 2), lin('sky.rain', 3), lin('sky.rain', 1)],
      splash: lin('sky.rain', 3),
      snow: [lin('sky.snowflake', 0), lin('sky.snowflake', 2), lin('sky.snowflake', 3)],
      petal: [lin('sky.petal', 1, 0), lin('sky.petal', 2, 0), lin('sky.petal', 3, 0), lin('sky.snowflake', 3)],
      pollen: [lin('sky.pollen', 2), lin('sky.pollen', 3)],
      leaf: [1, 2, 2, 3, 3, 4].map((t) => lin('sky.leaf', t)),
    };
    this.slope = 0;
  }

  surfaceAt(x, z) {
    const G = this.top;
    const i = Math.round(x - G.x0), j = Math.round(z - G.z0);
    if (i < 0 || j < 0 || i >= G.nx || j >= G.nz) return -49;
    return G.h[j * G.nx + i];
  }
  waterAt(x, z) {
    const G = this.top;
    const i = Math.round(x - G.x0), j = Math.round(z - G.z0);
    if (i < 0 || j < 0 || i >= G.nx || j >= G.nz) return false;
    return G.water[j * G.nx + i] === 1;
  }

  /** emit(kind, x, y, z, vx, vy, vz, life, size, shape, r, g, b, lit, alpha, glow, aux): no objects, no garbage */
  emit(kind, x, y, z, vx, vy, vz, life, size, shape, r, g, b, lit = 1, alpha = 1, glow = 0, aux = 0) {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    this.kind[i] = kind;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life;
    this.size[i] = size; this.shape[i] = shape; this.alpha[i] = alpha; this.lit[i] = lit; this.glow[i] = glow;
    this.r[i] = r; this.g[i] = g; this.b[i] = b;
    this.ph[i] = this.rng.float(0, 6.28);
    this.aux[i] = aux;
    this.counts[kind]++;
    return i;
  }

  kill(i) {
    this.counts[this.kind[i]]--;
    const j = --this.n;
    if (i === j) return;
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'size', 'shape', 'alpha', 'lit', 'glow', 'r', 'g', 'b', 'ph', 'kind', 'aux']) this[k][i] = this[k][j];
  }

  /**
   * A random point in the air the camera sees, h metres above the ground (h in [h0, h1]).
   * Returns false when no good point was found.
   */
  pick(view, h0, h1, out, top = false, onScreen = false) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const r = this.rng;
    for (let k = 0; k < 4; k++) {
      const h = top ? h1 : r.float(h0, h1);
      const sx = r.float(-HW - 2, HW + 2);
      // on screen now, or (for things falling from the top) anywhere they will fall through
      const D0 = (-HH - cosE * h) / sinE - 2, D1 = (onScreen ? HH - cosE * h : HH) / sinE + 2;
      let D = r.float(D0, D1);
      let x = T.x + right.x * sx + fg.x * D, z = T.z + right.z * sx + fg.z * D;
      let gy = this.surfaceAt(x, z);
      if (gy < -40) gy = T.y; // over the cloud sea: keep it in the view slab
      // correct for hills and hollows once, so the point stays on screen
      const sy = sinE * D + cosE * (gy + h - T.y);
      if (sy > HH + 1 || sy < -HH - cosE * h - 1) {
        D -= (cosE * (gy - T.y)) / sinE;
        x = T.x + right.x * sx + fg.x * D;
        z = T.z + right.z * sx + fg.z * D;
        gy = this.surfaceAt(x, z);
        if (gy < -40) gy = T.y;
      }
      out.x = x; out.y = gy + h; out.z = z; out.gy = gy;
      return true;
    }
    return false;
  }

  /** is (x, y, z) hidden from the camera by a tree canopy (canopies as spheres)? */
  occluded(view, x, y, z) {
    const bx = -view.fg.x * view.cosE, by = view.sinE, bz = -view.fg.z * view.cosE;
    for (const c of this.canopies) {
      const wx = c.x - x, wy = c.y - y, wz = c.z - z;
      const rr = Math.max(c.r, c.ry) * 0.95;
      const t = wx * bx + wy * by + wz * bz;
      const w2 = wx * wx + wy * wy + wz * wz;
      if (w2 < rr * rr) return true;
      if (t > 0 && w2 - t * t < rr * rr) return true;
    }
    return false;
  }

  /**
   * Is the island's ground (or water) right behind (x, y, z) as the camera sees it? Round F: summer motes are tiny pale
   * specks, so one with the sky or the cloud sea behind it (off the island, over the rim, above a ridge or the summit)
   * read as a star by day. Marches away from the camera along the view until the ground is hit (true) or the ray is
   * below the island's top (false).
   */
  groundBehind(view, x, y, z) {
    const fx = view.fg.x * view.cosE, fz = view.fg.z * view.cosE, fy = -view.sinE;
    for (let s = 0; s < 90; s += 1.2) {
      const px = x + fx * s, py = y + fy * s, pz = z + fz * s;
      const gy = this.surfaceAt(px, pz);
      if (gy >= py) return gy > -40;
      if (py < -2) return false;
    }
    return false;
  }

  /** on screen (with a margin of m metres) */
  inScreen(view, x, y, z, m) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const dx = x - T.x, dz = z - T.z;
    const sx = dx * right.x + dz * right.z;
    const sy = sinE * (dx * fg.x + dz * fg.z) + cosE * (y - T.y);
    return Math.abs(sx) < HW + m && Math.abs(sy) < HH + m;
  }

  /** inside the view slab (with a margin), so far-off particles get recycled when the camera moves */
  inView(view, x, y, z, m) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const dx = x - T.x, dz = z - T.z;
    const sx = dx * right.x + dz * right.z;
    const sy = sinE * (dx * fg.x + dz * fg.z) + cosE * (y - T.y);
    return Math.abs(sx) < HW + m && sy < HH + m && sy > -HH - m - 40;
  }

  update(dt, S) {
    const { view, wind, time } = S;
    const r = this.rng;
    const area = S.area; // screen area relative to 1600x900
    const zoomK = clamp(Math.pow(18 / view.ppu, 0.6), 1, 2.6); // things fall a little faster when far away, so they still read
    const ws = 0.6 + 3.2 * S.windStrength;
    const wx = wind.x, wz = wind.y;
    const tmp = this._tmp || (this._tmp = { x: 0, y: 0, z: 0, gy: 0 });

    // ---- targets ----
    const H = clamp((2.1 * view.HH) / view.cosE, 14, 140);
    const want = this._want || (this._want = new Int32Array(8));
    want[K.RAIN] = Math.round(S.rain * 1250 * area);
    want[K.SNOW] = Math.round(S.snow * 1500 * area);
    want[K.PETAL] = Math.round(S.petals * 110 * area);
    want[K.POLLEN] = Math.round(S.pollen * 80 * area);
    want[K.LEAF] = Math.round(S.leaves * 120 * area);
    want[K.FLURRY] = Math.round(S.flurry * 40 * area);

    // a jump in the weather (a still being set up) clears what no longer belongs
    if (this._lastRain !== undefined && this._lastRain - S.rain > 0.35) this.clearKind(K.RAIN);
    if (this._lastSnow !== undefined && this._lastSnow - S.snow > 0.35) this.clearKind(K.SNOW);
    this._lastRain = S.rain;
    this._lastSnow = S.snow;

    // ---- rain ----
    const fall = 10.5 * zoomK * (1 + 0.15 * S.storm);
    const rvx = wx * ws * 1.2, rvz = wz * ws * 1.2;
    // screen-space lean of the streaks
    const vsx = rvx * view.right.x + rvz * view.right.z;
    const vsy = view.sinE * (rvx * view.fg.x + rvz * view.fg.z) - view.cosE * fall;
    this.slope = clamp(vsx / Math.max(1e-3, -vsy), -0.85, 0.85);
    const len = Math.round(clamp(fall * view.cosE * view.ppu * 0.028, 2, 9));
    let need = want[K.RAIN] - this.counts[K.RAIN];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      if (!this.pick(view, 0, H, tmp, false, true)) break;
      const c = this.C.rain[r.int(0, 2)];
      this.emit(K.RAIN, tmp.x, tmp.y, tmp.z, rvx, -fall * r.float(0.9, 1.1), rvz, 30, len, SH.rain, c[0], c[1], c[2], 1, r.chance(0.3) ? 0.5 : 1);
    }

    // ---- snow ----
    const sfall = 1.15 * zoomK;
    need = want[K.SNOW] - this.counts[K.SNOW];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      if (!this.pick(view, 0, H * 0.8, tmp, false, true)) break;
      const near = r.chance(0.28);
      const c = this.C.snow[near ? 2 : r.chance(0.5) ? 0 : 1];
      this.emit(K.SNOW, tmp.x, tmp.y, tmp.z, 0, -sfall * (near ? 1.35 : r.float(0.7, 1.05)), 0, 60, near ? 2 : 1, SH.square, c[0], c[1], c[2], 0.85, 1, 0, near ? 1 : 0);
    }
    // winter flurries (a few flakes on still days)
    need = want[K.FLURRY] - this.counts[K.FLURRY];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      if (!this.pick(view, 0, H * 0.6, tmp)) break;
      const c = this.C.snow[2];
      this.emit(K.FLURRY, tmp.x, tmp.y, tmp.z, 0, -0.6 * zoomK, 0, r.float(8, 16), 1, SH.square, c[0], c[1], c[2], 0.8, 0);
    }

    // ---- season air ----
    need = want[K.PETAL] - this.counts[K.PETAL];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      if (!this.spawnNearTree(view, tmp, 2, 9, this.blossom.length && r.chance(0.7) ? this.blossom : this.canopies)) break;
      const c = this.C.petal[r.int(0, 3)];
      this.emit(K.PETAL, tmp.x, tmp.y, tmp.z, 0, -0.35, 0, r.float(9, 16), r.chance(0.6) ? 2 : 1, SH.square, c[0], c[1], c[2], 1, 0);
    }
    need = want[K.POLLEN] - this.counts[K.POLLEN];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      if (!this.pick(view, 0.4, 4.5, tmp, false, true) || this.occluded(view, tmp.x, tmp.y, tmp.z) || !this.groundBehind(view, tmp.x, tmp.y, tmp.z)) continue;
      const c = this.C.pollen[r.int(0, 1)];
      this.emit(K.POLLEN, tmp.x, tmp.y, tmp.z, 0, 0, 0, r.float(6, 12), 1, SH.square, c[0], c[1], c[2], 0.25, 0, 0.4, r.next());
    }
    need = want[K.LEAF] - this.counts[K.LEAF];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      if (!this.spawnNearTree(view, tmp, 3, 11, this.canopies)) break;
      const c = this.C.leaf[r.int(0, 5)];
      this.emit(K.LEAF, tmp.x, tmp.y, tmp.z, 0, -0.75, 0, 40, 2, SH.square, c[0], c[1], c[2], 1, 1, 0, r.float(2.5, 6));
    }

    // ---- integrate ----
    const gust = 0.75 + 0.25 * Math.sin(time * 0.7) * Math.sin(time * 0.31 + 1.3);
    for (let i = 0; i < this.n; i++) {
      const kd = this.kind[i];
      this.age[i] += dt;
      const a = this.age[i];
      if (a > this.life[i] && kd !== K.RAIN) { this.kill(i--); continue; }
      // more than wanted (the season or weather changed, the camera pulled back): thin out gently
      if ((kd >= K.PETAL || kd === K.SNOW) && this.counts[kd] > want[kd] + 2 && this.rng.next() < dt * 1.5) { this.kill(i--); continue; }
      let x = this.x[i], y = this.y[i], z = this.z[i];
      if (kd === K.RAIN) {
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        const gy = this.surfaceAt(x, z);
        if (y <= gy) {
          if (gy > -40 && this.inView(view, x, gy, z, 0)) this.splash(x, gy, z, this.waterAt(x, z), S.rain);
          // back to the top of the slab
          if (this.counts[K.RAIN] > want[K.RAIN] || !this.pick(view, 0, H, tmp, true)) { this.kill(i--); continue; }
          x = tmp.x; y = tmp.y; z = tmp.z;
          this.vy[i] = -fall * this.rng.float(0.9, 1.1);
        } else if (!this.inView(view, x, y, z, 6)) {
          if (!this.pick(view, 0, H, tmp)) { this.kill(i--); continue; }
          x = tmp.x; y = tmp.y; z = tmp.z;
        }
        this.vx[i] = rvx; this.vz[i] = rvz;
        this.size[i] = len;
      } else if (kd === K.SPLASH) {
        this.vy[i] -= 11 * dt;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
      } else if (kd === K.SNOW || kd === K.FLURRY || kd === K.PETAL) {
        const ph = this.ph[i];
        const sway = kd === K.PETAL ? 0.9 : 0.45;
        x += (wx * ws * (kd === K.PETAL ? 0.9 : 0.7) * gust + Math.sin(a * 1.3 + ph) * sway) * dt;
        z += (wz * ws * (kd === K.PETAL ? 0.9 : 0.7) * gust + Math.cos(a * 1.1 + ph * 1.7) * sway) * dt;
        y += (this.vy[i] + (kd === K.PETAL ? Math.sin(a * 3.1 + ph) * 0.35 : 0)) * dt;
        if (kd !== K.SNOW) this.alpha[i] = Math.min(1, a / 1.2, (this.life[i] - a) / 1.5);
        if (kd === K.PETAL && this.size[i] > 1) this.shape[i] = Math.sin(a * 5 + ph) > 0.3 ? SH.hpair : SH.square;
        const gy = this.surfaceAt(x, z);
        if (y <= gy + 0.02) {
          if (gy > -40 && !this.waterAt(x, z) && this.n < this.cap) {
            // settle for a moment on the ground
            this.emit(K.REST, x, gy + 0.03, z, 0, 0, 0, kd === K.PETAL ? this.rng.float(2, 4) : this.rng.float(0.8, 1.8), 1, SH.square, this.r[i], this.g[i], this.b[i], this.lit[i]);
          }
          this.kill(i--);
          continue;
        }
        if (kd === K.SNOW ? !this.inView(view, x, y, z, 8) : !this.inScreen(view, x, y, z, 3)) { this.kill(i--); continue; }
      } else if (kd === K.LEAF) {
        const ph = this.ph[i];
        const tumble = this.aux[i];
        // swing side to side as it falls, carried by the wind
        const sw = Math.sin(a * 1.6 + ph);
        x += (wx * ws * 1.1 * gust + sw * 0.9 * -wz) * dt;
        z += (wz * ws * 1.1 * gust + sw * 0.9 * wx) * dt;
        y += (this.vy[i] * (0.7 + 0.5 * Math.abs(sw))) * dt;
        const fr = Math.floor(a * tumble + ph) % 3;
        this.shape[i] = fr === 0 ? SH.square : fr === 1 ? SH.hpair : SH.vstreak;
        this.size[i] = fr === 0 ? 2 : 2;
        const gy = this.surfaceAt(x, z);
        if (y <= gy + 0.02) {
          if (gy > -40 && this.n < this.cap) this.emit(K.REST, x, gy + 0.03, z, 0, 0, 0, this.rng.float(3, 6), 2, SH.hpair, this.r[i], this.g[i], this.b[i], 1);
          this.kill(i--);
          continue;
        }
        if (!this.inScreen(view, x, y, z, 3)) { this.kill(i--); continue; }
      } else if (kd === K.POLLEN) {
        const ph = this.ph[i];
        x += (wx * 0.35 + Math.sin(a * 0.7 + ph) * 0.3) * dt;
        z += (wz * 0.35 + Math.cos(a * 0.6 + ph * 2.1) * 0.3) * dt;
        y += Math.sin(a * 0.9 + ph * 3.3) * 0.18 * dt;
        const tw = 0.5 + 0.5 * Math.sin(a * 4.0 + ph * 5.0);
        this.alpha[i] = Math.min(1, a / 1.5, (this.life[i] - a) / 1.5);
        this.glow[i] = 0; // day motes don't glow (glow draws as rings now); they twinkle by their shape
        this.shape[i] = tw > 0.985 && S.sun > 0.7 && this.aux[i] > 0.5 ? SH.plus : SH.square;
        this.size[i] = this.shape[i] === SH.plus ? 3 : 1;
        // (drifted out over the edge: gone, it would hang against the sky or the cloud sea)
        if (!this.inScreen(view, x, y, z, 3) || this.surfaceAt(x, z) < -40) { this.kill(i--); continue; }
      } else if (kd === K.REST) {
        this.alpha[i] = Math.min(1, (this.life[i] - a) / 0.8);
      }
      this.x[i] = x; this.y[i] = y; this.z[i] = z;
    }
    this.flush();
  }

  clearKind(kind) {
    for (let i = 0; i < this.n; i++) if (this.kind[i] === kind) this.kill(i--);
  }

  splash(x, y, z, water, amt) {
    const r = this.rng;
    if (r.next() > 0.55 + 0.3 * Math.min(1, amt)) return;
    const n = water ? 1 : r.int(1, 2);
    const c = this.C.splash;
    for (let k = 0; k < n && this.n < this.cap; k++) {
      const a = r.float(0, 6.28);
      const sp = r.float(0.4, 0.9);
      this.emit(K.SPLASH, x, y + 0.04, z, Math.cos(a) * sp, r.float(1.2, 2.0), Math.sin(a) * sp, r.float(0.14, 0.24), 1, SH.square, c[0], c[1], c[2], 0.9);
    }
    if (water && this.n < this.cap) this.emit(K.SPLASH, x, y + 0.02, z, 0, 0, 0, 0.12, 3, SH.plus, c[0], c[1], c[2], 0.9);
  }

  /**
   * A spawn point just outside a tree's canopy, on the side the camera sees (so the leaf is seen
   * leaving the tree), or now and then anywhere in the air (blown in from trees off screen).
   */
  spawnNearTree(view, out, h0, h1, list) {
    const r = this.rng;
    for (let tries = 0; tries < 5; tries++) {
      let ok = false;
      if (list.length && r.chance(0.45)) {
        const face = Math.atan2(-view.fg.z, -view.fg.x);
        for (let k = 0; k < 6 && !ok; k++) {
          const c = list[r.int(0, list.length - 1)];
          if (!this.inScreen(view, c.x, c.y, c.z, -1)) continue;
          const a = face + r.float(-1.5, 1.5), d = c.r * r.float(1.0, 1.2);
          out.x = c.x + Math.cos(a) * d;
          out.z = c.z + Math.sin(a) * d;
          out.y = c.y + r.float(-0.8, 0.1) * c.ry;
          ok = true;
        }
      }
      if (!ok) ok = this.pick(view, h0, h1, out, false, true);
      // only where the camera can see it (falling leaves inside the woods would be wasted)
      if (ok && !this.occluded(view, out.x, out.y, out.z)) return true;
    }
    return false;
  }

  flush() {
    const n = this.n;
    const P = this.aPos.array, Sz = this.aSize.array, C = this.aColor.array, Sh = this.aShape.array, G = this.aGlow.array;
    for (let i = 0; i < n; i++) {
      P[i * 3] = this.x[i]; P[i * 3 + 1] = this.y[i]; P[i * 3 + 2] = this.z[i];
      Sz[i] = this.size[i];
      C[i * 3] = this.r[i]; C[i * 3 + 1] = this.g[i]; C[i * 3 + 2] = this.b[i];
      Sh[i * 3] = this.shape[i]; Sh[i * 3 + 1] = this.alpha[i]; Sh[i * 3 + 2] = this.lit[i];
      G[i] = this.glow[i];
    }
    for (const a of [this.aPos, this.aSize, this.aColor, this.aShape, this.aGlow]) {
      a.needsUpdate = true;
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, n * a.itemSize));
    }
    this.points.geometry.setDrawRange(0, n);
    this.material.uniforms.uSlope.value = this.slope;
  }
}

/** a tree's canopy from what flora exposes ({ x, y, z, top, r, kind }): { x, y, z, r, ry } or null */
function canopyOf(t, L) {
  if (!t || typeof t.x !== 'number' || typeof t.z !== 'number') return null;
  const gy = typeof t.y === 'number' ? t.y : L.height(t.x, t.z);
  if (typeof t.top === 'number' && t.top > gy) {
    const h = t.top - gy;
    return { x: t.x, z: t.z, y: t.top - h * 0.3, r: (t.r ?? 2.5) * 0.85, ry: h * 0.2 };
  }
  const s = t.s ?? t.scale ?? 1;
  if (t.crown && typeof t.crown.cy === 'number') return { x: t.x, z: t.z, y: gy + t.crown.cy * s, r: (t.crown.rx ?? 2.5) * s, ry: (t.crown.ry ?? 2) * s };
  const h = t.h ?? t.height ?? 7 * s;
  const r = t.r ?? t.radius ?? t.canopy ?? 2.6 * s;
  if (t.kind === 'pine' || t.kind === 'conifer') return { x: t.x, z: t.z, y: gy + h * 0.55, r: r * 0.7, ry: h * 0.3 };
  return { x: t.x, z: t.z, y: gy + h * 0.68, r, ry: h * 0.22 };
}
