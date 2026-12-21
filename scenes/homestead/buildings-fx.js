import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { U } from '../../engine/material.js';
import { Rng } from '../../engine/noise.js';

// Chimney smoke: soft puffs that rise, drift with the wind, swell and thin out. More of it at night and in the cold.
//
// Round F: the smoke is tinted by the hour instead of lit like a pale surface. Each puff is drawn in two tones (its
// upper-left, the side the key light comes from, in the light tone, the rest in the shade tone; older puffs turn to
// the shade tone), a little warm as it leaves the chimney, then fades out through a world-locked 50% and 25% dither
// instead of popping off. By day the light tone tops out near #cfd6c8 (no near-white column); at night the column sits
// at about lum 0.28-0.32, a step above the moonlit ground, so it no longer outshines everything but the windows.
//
// The puffs use the engine's Particles for the simulation and buffers, with their own point material (a custom shader
// that follows ARCHITECTURE.md: GLSL3, two outputs, shadow pass skipped, linear colours, world-locked Bayer dither).
// Per puff, the colour attribute carries (tone 0..1, coverage 0..1, warmth 0..1); the hour's three colours are uniforms.
// Puff size is in metres (the point size follows the zoom).

// palettes in sRGB, keyed by light: day, low sun (golden hour), night; overcast greys and darkens them per frame
const PAL = {
  day: { light: [0.745, 0.768, 0.717], shade: [0.6, 0.632, 0.6], warm: [0.77, 0.74, 0.68] },
  gold: { light: [0.79, 0.725, 0.66], shade: [0.62, 0.59, 0.6], warm: [0.82, 0.68, 0.56] },
  // measured at 22 h (ppu 12, smoke pixels only): light tone lum about 0.32, shade 0.285 (moonlit ground under it 0.17)
  night: { light: [0.296, 0.332, 0.328], shade: [0.255, 0.292, 0.296], warm: [0.39, 0.33, 0.28] },
};
const CAP = [0.81, 0.84, 0.785]; // #cfd6c8: the day's brightest smoke tone

const VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
out vec3 vData;
out float vN;
uniform float uScale;
void main() {
  vData = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  vN = max(1.0, floor(aSize * uScale + 0.5));
  gl_PointSize = vN;
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
in vec3 vData;
in float vN;
uniform vec3 uLight;
uniform vec3 uShade;
uniform vec3 uWarm;
uniform vec2 uPixOrigin;
uniform float uPass;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  float n = vN;
  vec2 px = floor(gl_PointCoord * n); // 0 .. n-1, y down
  // round puffs from 4 px up (smaller ones stay square)
  if (n > 3.5 && length((px + 0.5) / n - 0.5) > 0.5) discard;
  // thinning out: a world-locked ordered dither (1, 0.5, 0.25 coverage), so overlapping puffs keep one clean screen
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (bayer4(pix) >= vData.y) discard;
  // two tones: the side towards the key light (upper left of the screen) light, the rest shade
  float shadeSide = n > 2.5 ? step(n - 0.5, px.x + px.y) : 0.0;
  float t = max(step(0.5, vData.x), shadeSide);
  vec3 c = mix(uLight, uShade, t);
  c = mix(c, uWarm, vData.z * (1.0 - 0.5 * t));
  oColor = vec4(c, 0.0);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

const frac = (v) => v - Math.floor(v);
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Smoke {
  constructor(scene, sources) {
    this.ps = new Particles({ capacity: 420, lit: 0, name: 'buildings:smoke' });
    this.uni = {
      uScale: { value: 12 },
      uLight: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      uShade: { value: new THREE.Vector3(0.4, 0.4, 0.4) },
      uWarm: { value: new THREE.Vector3(0.5, 0.45, 0.4) },
      uPixOrigin: U.uPixOrigin,
      uPass: U.uPass,
    };
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uni });
    this.ps.material.dispose();
    this.ps.material = mat;
    this.ps.points.material = mat;
    scene.add(this.ps.points);
    this.sources = sources;
    this.acc = sources.map(() => 0);
    this.rng = new Rng(77);
    this.t = 0;
    this.wx = 0;
    this.wz = 0;
    this.spec = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, size: 0.2, color: [0, 1, 1], shape: 0, drag: 0, data: 0, glow: 0 };
    this._c = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._g = new THREE.Vector3();
    this._cap = new THREE.Vector3(CAP[0], CAP[1], CAP[2]);
    this.step = this._step.bind(this);
  }

  /** pre-run the simulation so the column is already there on load */
  warm(env, seconds = 8) {
    for (let i = 0; i < seconds * 30; i++) this.update(1 / 30, env);
  }

  /** the hour's three smoke colours (linear) into the uniforms */
  _tint(env) {
    const night = env ? env.night ?? U.uNight.value : U.uNight.value;
    // low sun: how warm the key light is (0 at noon, 1 at the golden hours), and none at night
    const sun = U.uSunTint.value;
    const gold = smooth(0.16, 0.32, (sun.x - sun.z) / Math.max(0.3, sun.y)) * (1 - night);
    const grey = U.uWeatherGrey.value;
    const dark = U.uWeatherDark.value;
    const keys = ['light', 'shade', 'warm'];
    for (let k = 0; k < 3; k++) {
      const a = PAL.day[keys[k]], b = PAL.gold[keys[k]], c = PAL.night[keys[k]];
      const o = this._c[k];
      for (let j = 0; j < 3; j++) {
        let v = a[j] + (b[j] - a[j]) * gold;
        v += (c[j] - v) * night;
        o.setComponent(j, v);
      }
      // overcast: towards its own grey, a little darker (the weather dims the world the same way)
      const l = (o.x + o.y + o.z) / 3;
      o.lerp(this._g.set(l, l, l * 1.02), Math.min(1, grey * 0.9)).multiplyScalar(0.55 + 0.45 * dark);
      if (k < 2) o.min(this._cap);
      this.uni[k === 0 ? 'uLight' : k === 1 ? 'uShade' : 'uWarm'].value.set(toLin(o.x), toLin(o.y), toLin(o.z));
    }
  }

  update(dt, env) {
    this.t += dt;
    this.uni.uScale.value = U.uPPU.value; // sizes are metres
    this._tint(env);
    const night = U.uLamps.value;
    const cold = env ? Math.min(1, env.seasonWeight(3) + env.snowCover * 0.4 + (env.weights?.snow || 0) * 0.5 + (env.weights?.rain || 0) * 0.3) : 0;
    const wind = env ? env.windStrength : 0.3;
    const drift = 0.25 + wind * 1.6;
    this.wx = (env ? env.wind.x : 0.8) * drift;
    this.wz = (env ? env.wind.y : 0.5) * drift;
    const rate = 2.2 + night * 1.6 + cold * 2.4; // puffs per second per pot
    const r = this.rng;
    for (let k = 0; k < this.sources.length; k++) {
      const s = this.sources[k];
      this.acc[k] += dt * rate * (k === 0 ? 1 : 0.55);
      while (this.acc[k] >= 1) {
        this.acc[k] -= 1;
        const o = this.spec;
        o.x = s.x + r.float(-0.06, 0.06); o.y = s.y + r.float(0, 0.05); o.z = s.z + r.float(-0.06, 0.06);
        o.vx = r.float(-0.05, 0.05); o.vy = r.float(0.5, 0.72); o.vz = r.float(-0.05, 0.05);
        o.life = r.float(4.6, 6.4) * (1 - wind * 0.3);
        // data: the puff's own phase (its start size and when it turns to the shade tone follow from it)
        o.data = r.next() * 6.28;
        o.size = 0.17 + 0.07 * frac(o.data * 7.13);
        this.ps.emit(o);
      }
    }
    this.ps.update(dt, this.step);
  }

  /** per-puff step (bound once in the constructor, so the frame loop allocates nothing) */
  _step(p, i, dt2) {
    const f = p.age / p.life;
    const ph = p.data;
    // drift with the wind, more as the puff rises, with a slow wobble
    const t = this.t;
    p.vx += (this.wx * Math.min(1, f * 2.2) - p.vx) * dt2 * 0.9 + Math.sin(t * 1.1 + ph) * 0.05 * dt2;
    p.vz += (this.wz * Math.min(1, f * 2.2) - p.vz) * dt2 * 0.9 + Math.cos(t * 0.9 + ph) * 0.05 * dt2;
    p.vy *= 1 - dt2 * 0.1;
    // puffs spread out and swell as they climb
    p.vx += (this.rng.next() - 0.5) * dt2 * 0.7 * f;
    p.vz += (this.rng.next() - 0.5) * dt2 * 0.7 * f;
    p.size = (0.17 + 0.07 * frac(ph * 7.13)) * (1 + 1.5 * Math.min(1, f * 1.4));
    const ps = this.ps;
    ps.r[i] = f > 0.32 + 0.28 * frac(ph * 3.71) ? 1 : 0; // tone: light, then shade
    ps.g[i] = f < 0.5 ? 1 : f < 0.72 ? 0.5 : 0.25; // coverage: solid, 50%, 25% dither
    ps.b[i] = Math.max(0, 1 - f * 4.5); // warmth as it leaves the chimney
    return true;
  }
}
