import * as THREE from 'three';
import { U } from './material.js';
import { hexToLinear } from './palette.js';

// Pixel particles: every particle is a whole number of art pixels (a square, a streak, a sparkle or
// a dot). They depth-test against the world, so rain hides behind roofs and fireflies behind trees.
//
//   const sparks = new Particles({ capacity: 400, lit: 0 });
//   scene.add(sparks.points);
//   sparks.emit({ x, y, z, vy: 1.2, life: 1.5, size: 1, color: '#ffcf6a', glow: 1.5 });
//   world.onUpdate((dt) => sparks.update(dt));
//
// update(dt, fn) integrates velocity, gravity and drag, then calls fn(p, i, dt) for each live particle,
// where p is a view with x, y, z, vx, vy, vz, age, life, size, glow, shape and data[i] (your own).
// Return false from fn to kill a particle.
//
// Immediate mode (things drawn fresh every frame: bees, fireflies, sprites), instead of emit/update:
//   for (...) dots.write(n++, x, y, z, size, shape, r, g, b, glow);   // colour linear, shape 0..3 or a name
//   dots.setCount(n);                                                  // draws the first n and uploads them
// The typed arrays (x, y, z, size, shape, glow, r, g, b, count) stay public; write() is a shorthand.

const VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
in float aGlow;
in float aShape;
out vec3 vColor;
out float vGlow;
out float vShape;
out float vSize;
uniform float uScale;
void main() {
  vColor = aColor;
  vGlow = aGlow;
  vShape = aShape;
  vSize = aSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  gl_PointSize = max(1.0, floor(aSize * uScale + 0.5));
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
in vec3 vColor;
in float vGlow;
in float vShape;
in float vSize;
uniform vec3 uShadeTint;
uniform vec3 uSunTint;
uniform float uLit;
uniform float uPass;
void main() {
  if (uPass > 0.5) discard;
  vec2 pc = gl_PointCoord - 0.5;
  float n = max(1.0, floor(vSize + 0.5));
  vec2 px = floor(gl_PointCoord * n);
  float c = floor(n * 0.5);
  if (vShape > 0.5 && vShape < 1.5) {
    // vertical streak, one pixel wide
    if (px.x != c) discard;
  } else if (vShape > 1.5 && vShape < 2.5) {
    // sparkle: a plus sign
    if (px.x != c && px.y != c) discard;
  } else if (vShape > 2.5) {
    // round dot
    if (length(pc) > 0.5) discard;
  }
  vec3 tint = mix(vec3(1.0), mix(uShadeTint, uSunTint, 0.5), uLit);
  oColor = vec4(vColor * tint, vGlow);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

export const SHAPES = { square: 0, streak: 1, sparkle: 2, dot: 3 };

export class Particles {
  constructor({ capacity = 1000, lit = 1, name = 'particles', scale = 1 } = {}) {
    this.capacity = capacity;
    this.count = 0;
    const n = capacity;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n); this.vz = new Float32Array(n);
    this.age = new Float32Array(n); this.life = new Float32Array(n);
    this.size = new Float32Array(n); this.glow = new Float32Array(n); this.shape = new Float32Array(n);
    this.gravity = new Float32Array(n); this.drag = new Float32Array(n);
    this.r = new Float32Array(n); this.g = new Float32Array(n); this.b = new Float32Array(n);
    this.data = new Array(n).fill(null);

    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aGlow = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    this.aShape = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aGlow', this.aGlow);
    geo.setAttribute('aShape', this.aShape);
    geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uShadeTint: U.uShadeTint, uSunTint: U.uSunTint, uPass: U.uPass, uLit: { value: lit }, uScale: { value: scale } },
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.name = name;
    this.view = new ParticleView(this);
  }

  /** emit({ x, y, z, vx, vy, vz, life, size, color, glow, shape, gravity, drag, data }) -> index or -1 */
  emit(o) {
    if (this.count >= this.capacity) return -1;
    const i = this.count++;
    this.x[i] = o.x || 0; this.y[i] = o.y || 0; this.z[i] = o.z || 0;
    this.vx[i] = o.vx || 0; this.vy[i] = o.vy || 0; this.vz[i] = o.vz || 0;
    this.age[i] = 0; this.life[i] = o.life ?? 2;
    this.size[i] = o.size ?? 1; this.glow[i] = o.glow ?? 0;
    this.shape[i] = typeof o.shape === 'string' ? SHAPES[o.shape] ?? 0 : o.shape ?? 0;
    this.gravity[i] = o.gravity ?? 0; this.drag[i] = o.drag ?? 0;
    const c = Array.isArray(o.color) ? o.color : hexToLinear(o.color || '#ffffff');
    this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
    this.data[i] = o.data ?? null;
    return i;
  }

  setColor(i, c) {
    const v = Array.isArray(c) ? c : hexToLinear(c);
    this.r[i] = v[0]; this.g[i] = v[1]; this.b[i] = v[2];
  }

  /**
   * Immediate mode: set particle i (0 <= i < capacity) to draw at (x, y, z), size art pixels,
   * shape (0 square, 1 streak, 2 sparkle, 3 dot, or the name), linear colour r, g, b, glow amount.
   * Only the drawn fields are written (motion, age and data stay as they are). Then setCount(n).
   */
  write(i, x, y, z, size = 1, shape = 0, r = 1, g = 1, b = 1, glow = 0) {
    if (i < 0 || i >= this.capacity) return;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.size[i] = size;
    this.shape[i] = typeof shape === 'string' ? SHAPES[shape] ?? 0 : shape;
    this.r[i] = r; this.g[i] = g; this.b[i] = b;
    this.glow[i] = glow;
  }

  /** Immediate mode: draw the first n particles (clamped to the capacity) and upload them now. */
  setCount(n) {
    this.count = Math.max(0, Math.min(this.capacity, Math.floor(n) || 0));
    this.flush();
  }

  _kill(i) {
    const j = --this.count;
    if (i === j) return;
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'size', 'glow', 'shape', 'gravity', 'drag', 'r', 'g', 'b']) this[k][i] = this[k][j];
    this.data[i] = this.data[j];
  }

  update(dt, fn = null) {
    const v = this.view;
    for (let i = 0; i < this.count; i++) {
      this.age[i] += dt;
      if (this.life[i] > 0 && this.age[i] >= this.life[i]) {
        this._kill(i--);
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= d; this.vz[i] *= d;
      this.vy[i] = this.vy[i] * d - this.gravity[i] * dt;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
      if (fn) {
        v.i = i;
        if (fn(v, i, dt) === false) {
          this._kill(i--);
          continue;
        }
      }
    }
    this.flush();
  }

  /** write the arrays to the GPU (update() does this for you) */
  flush() {
    const n = this.count;
    const P = this.aPos.array, S = this.aSize.array, C = this.aColor.array, G = this.aGlow.array, H = this.aShape.array;
    for (let i = 0; i < n; i++) {
      P[i * 3] = this.x[i]; P[i * 3 + 1] = this.y[i]; P[i * 3 + 2] = this.z[i];
      S[i] = this.size[i]; G[i] = this.glow[i]; H[i] = this.shape[i];
      C[i * 3] = this.r[i]; C[i * 3 + 1] = this.g[i]; C[i * 3 + 2] = this.b[i];
    }
    for (const a of [this.aPos, this.aSize, this.aColor, this.aGlow, this.aShape]) {
      a.needsUpdate = true;
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, n * a.itemSize));
    }
    this.points.geometry.setDrawRange(0, n);
  }

  clear() {
    this.count = 0;
    this.flush();
  }
}

/** a reusable accessor passed to update callbacks */
class ParticleView {
  constructor(p) {
    this.p = p;
    this.i = 0;
  }
  get x() { return this.p.x[this.i]; } set x(v) { this.p.x[this.i] = v; }
  get y() { return this.p.y[this.i]; } set y(v) { this.p.y[this.i] = v; }
  get z() { return this.p.z[this.i]; } set z(v) { this.p.z[this.i] = v; }
  get vx() { return this.p.vx[this.i]; } set vx(v) { this.p.vx[this.i] = v; }
  get vy() { return this.p.vy[this.i]; } set vy(v) { this.p.vy[this.i] = v; }
  get vz() { return this.p.vz[this.i]; } set vz(v) { this.p.vz[this.i] = v; }
  get age() { return this.p.age[this.i]; } set age(v) { this.p.age[this.i] = v; }
  get life() { return this.p.life[this.i]; } set life(v) { this.p.life[this.i] = v; }
  get size() { return this.p.size[this.i]; } set size(v) { this.p.size[this.i] = v; }
  get glow() { return this.p.glow[this.i]; } set glow(v) { this.p.glow[this.i] = v; }
  get shape() { return this.p.shape[this.i]; } set shape(v) { this.p.shape[this.i] = v; }
  get data() { return this.p.data[this.i]; } set data(v) { this.p.data[this.i] = v; }
  color(c) { this.p.setColor(this.i, c); }
}
