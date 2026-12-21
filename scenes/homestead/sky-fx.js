import * as THREE from 'three';
import { ramp } from '../../engine/palette.js';
import { Rng, clamp, smoothstep } from '../../engine/noise.js';
import { SKY_GLSL, shared } from './sky-glsl.js';

// Sky effects: the storm's pixel lightning bolt (with a flash of light where it strikes) and the
// rainbow after rain. Both are drawn in world space so the farm in front of them stays in front.

// ---------------------------------------------------------------------------------------------
// lightning

const BOLT_VERT = /* glsl */ `
in float aBright;
out float vBright;
void main() {
  vBright = aBright;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;
const BOLT_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform sampler2D uPalette;
uniform float uSeason;
uniform float uPass;
uniform float uBoltRamp;
uniform float uK;
in float vBright;
${SKY_GLSL}
void main() {
  if (uPass > 0.5 || uK < 0.01) discard;
  float tone = vBright > 0.75 ? 3.0 : 2.0;
  vec3 col = skPal(uBoltRamp, tone, skSeason()) * (1.1 + 0.9 * vBright) * uK;
  oColor = vec4(col, (0.25 + 0.45 * vBright) * uK);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

export class Lightning {
  constructor({ scene, engine, L, seed = 91 }) {
    this.L = L;
    this.rng = new Rng(seed);
    this.max = 220; // segments
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(this.max * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.bright = new THREE.BufferAttribute(new Float32Array(this.max * 4), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('aBright', this.bright);
    const idx = [];
    for (let i = 0; i < this.max; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BOLT_VERT,
      fragmentShader: BOLT_FRAG,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: { ...shared('uPalette', 'uSeason', 'uPass'), uBoltRamp: { value: ramp('sky.bolt') }, uK: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'sky:bolt';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.light = engine.addLight({ pos: [0, -999, 0], radius: 11, color: '#d6e2ff', intensity: 0, night: false });
    this.t = 9;
    this.foot = new THREE.Vector3();
  }

  /** a bolt somewhere in the far part of the view (upper screen), never through the middle */
  strike(view) {
    const r = this.rng;
    const { T, right, fg, HW, HH, sinE, cosE, ppu } = view;
    const fwd = new THREE.Vector3(fg.x * cosE, -sinE, fg.z * cosE); // view direction (down and away)
    const up = new THREE.Vector3(fg.x * sinE, cosE, fg.z * sinE);
    const side = r.chance(0.5) ? -1 : 1;
    const sx = side * HW * r.float(0.4, 0.85);
    const sy = HH * r.float(-0.55, 0.3);
    // march along the view ray through (sx, sy) until it meets the ground (or the cloud sea)
    const o = new THREE.Vector3().copy(T).addScaledVector(right, sx).addScaledVector(up, sy).addScaledVector(fwd, -120);
    const p = new THREE.Vector3();
    let hit = false;
    for (let s = 0; s < 420; s += 1.5) {
      p.copy(o).addScaledVector(fwd, s);
      const inside = this.L.edgeDist(p.x, p.z) > 0;
      const gy = inside ? this.L.height(p.x, p.z) : -49;
      if (p.y <= gy) { p.y = gy; hit = true; break; }
    }
    if (!hit) return;
    this.foot.copy(p);
    // from the foot straight up past the top of the screen, as a jagged walk in screen space
    const top = (HH - sy) / cosE + 12;
    const px = 1 / ppu;
    const P = this.pos.array, Bv = this.bright.array;
    let seg = 0;
    const quad = (x0, y0, z0, x1, y1, z1, w, b) => {
      if (seg >= this.max) return;
      const o4 = seg * 12;
      const hw = (w * px) / 2;
      P[o4] = x0 - right.x * hw; P[o4 + 1] = y0; P[o4 + 2] = z0 - right.z * hw;
      P[o4 + 3] = x0 + right.x * hw; P[o4 + 4] = y0; P[o4 + 5] = z0 + right.z * hw;
      P[o4 + 6] = x1 + right.x * hw; P[o4 + 7] = y1; P[o4 + 8] = z1 + right.z * hw;
      P[o4 + 9] = x1 - right.x * hw; P[o4 + 10] = y1; P[o4 + 11] = z1 - right.z * hw;
      for (let k = 0; k < 4; k++) Bv[seg * 4 + k] = b;
      seg++;
    };
    const walk = (x, y, z, h, w, b, branches) => {
      let cx = x, cy = y, cz = z;
      const steps = Math.max(4, Math.round((h * ppu) / r.float(5, 9)));
      const dy = h / steps;
      for (let i = 0; i < steps; i++) {
        const jx = (r.chance(0.5) ? -1 : 1) * r.float(1.5, 5) * px;
        const nx = cx + right.x * jx, nz = cz + right.z * jx, ny = cy - dy;
        quad(cx, cy, cz, nx, ny, nz, w, b);
        if (branches > 0 && i > 2 && i < steps - 4 && r.chance(0.1)) {
          const bs = r.int(3, 7);
          let bx = nx, by = ny, bz = nz;
          const dir = r.chance(0.5) ? -1 : 1;
          for (let k = 0; k < bs; k++) {
            const jx2 = dir * r.float(2, 5) * px;
            const ex = bx + right.x * jx2, ez = bz + right.z * jx2, ey = by - dy * r.float(0.5, 0.9);
            quad(bx, by, bz, ex, ey, ez, 1, b * 0.55);
            bx = ex; by = ey; bz = ez;
          }
          branches--;
        }
        cx = nx; cy = ny; cz = nz;
      }
      return { x: cx, y: cy, z: cz };
    };
    // walk down from the top so the bolt ends exactly at the foot
    const end = walk(p.x, p.y + top, p.z, top, 2, 1, 3);
    // shift the whole bolt so its last point lands on the foot
    const ex = p.x - end.x, ez = p.z - end.z, ey = p.y - end.y;
    for (let i = 0; i < seg * 4; i++) {
      P[i * 3] += ex; P[i * 3 + 1] += ey; P[i * 3 + 2] += ez;
    }
    this.pos.needsUpdate = true;
    this.bright.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, seg * 6);
    this.mesh.visible = true;
    this.t = 0;
    this.light.pos.copy(p).add(new THREE.Vector3(0, 1.5, 0));
  }

  update(dt) {
    this.t += dt;
    const t = this.t;
    // on, a blink off, on again and fade
    let k = 0;
    if (t < 0.07) k = 1;
    else if (t < 0.11) k = 0.15;
    else if (t < 0.34) k = 1 - (t - 0.11) / 0.23;
    this.material.uniforms.uK.value = k;
    this.mesh.visible = k > 0.01;
    this.light.intensity = k * 2.2;
  }
}

// ---------------------------------------------------------------------------------------------
// rainbow

const BOW_VERT = /* glsl */ `
in vec2 aUv; // x angle 0..1 along the arc, y 0 outer .. 1 inner edge
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;
const BOW_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform sampler2D uPalette;
uniform float uSeason;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform float uBowRamp;
uniform float uK;
uniform vec3 uTint;
in vec2 vUv;
${SKY_GLSL}
void main() {
  if (uPass > 0.5 || uK < 0.01) discard;
  float band = clamp(floor(vUv.y * 6.0), 0.0, 5.0);
  // fade towards the feet, thin at the band edges, always see-through (pixel stipple)
  float ends = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
  float a = uK * ends * 0.56;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (skBayer(pix) >= a) discard;
  vec3 col = skPal(uBowRamp, band, skSeason()) * uTint;
  oColor = vec4(col, 0.12 * uK);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

export class Rainbow {
  constructor({ scene }) {
    // a unit arc in the xy plane (radius 1, band from 0.92 to 1.0), placed and scaled each frame
    const seg = 96;
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const a = Math.PI * (0.12 + 0.76 * u);
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(c, s, 0, c * 0.9, s * 0.9, 0);
      uv.push(u, 0, u, 1);
      if (i < seg) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BOW_VERT,
      fragmentShader: BOW_FRAG,
      side: THREE.DoubleSide,
      uniforms: { ...shared('uPalette', 'uSeason', 'uPass', 'uPixOrigin'), uBowRamp: { value: ramp('sky.rainbow') }, uK: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'sky:rainbow';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.k = 0;
    this.forced = null; // true / false from setRainbow, null = automatic
    this.auto = 0; // seconds of automatic rainbow left
    this.rainTime = 0;
    this._m = new THREE.Matrix4();
    this._up = new THREE.Vector3();
    this._back = new THREE.Vector3();
    this._c = new THREE.Vector3();
    this._sx = new THREE.Vector3();
    this._sy = new THREE.Vector3();
  }

  set(on) {
    this.forced = on === null || on === undefined ? null : !!on;
  }

  update(dt, { wet, day, bright, snap }) {
    // after a real shower (a quarter of a minute or more), when the sun comes back out in the
    // daytime: a rainbow for a while
    if (this.rainTime > 15 && wet < 0.3 && bright > 0.6 && day > 0.5) { this.auto = 70; this.rainTime = 0; }
    if (wet > 0.55) this.rainTime = (this.rainTime || 0) + dt;
    else if (bright < 0.4) this.rainTime = Math.max(0, (this.rainTime || 0) - dt * 0.5); // it turned to snow or fog instead
    this.auto = Math.max(0, this.auto - dt * (bright < 0.3 ? 4 : 1)); // the weather turned: it goes sooner
    const goal = this.forced === null ? (this.auto > 0 ? smoothstep(0, 12, this.auto) * day * smoothstep(0.3, 0.7, bright) : 0) : this.forced ? 1 : 0;
    this.k += (goal - this.k) * (snap ? 1 : 1 - Math.exp(-dt / 1.6));
    if (Math.abs(goal - this.k) < 0.002) this.k = goal;
  }

  /** place it in the far part of the view, facing the camera, on the side away from the sun */
  sync(view, sunDir, tint) {
    const k = this.k;
    this.mesh.visible = k > 0.01;
    this.material.uniforms.uK.value = k;
    if (!this.mesh.visible) return;
    const { T, right, fg, HW, HH, sinE, cosE, ppu } = view;
    const up = this._up.set(fg.x * sinE, cosE, fg.z * sinE);
    const back = this._back.set(-fg.x * cosE, sinE, -fg.z * cosE); // towards the camera
    const sunSide = Math.sign(sunDir.x * right.x + sunDir.z * right.z) || 1;
    // a big arc over the far half of the view: centred below the bottom of the screen, its top in
    // the upper third, clear of the middle. Close up it hangs in the rain in front of the far
    // hills (see-through); zoomed out it stands behind the island.
    const wide = ppu < 8;
    const R = HH * 2.05;
    const cx = -sunSide * HW * 0.1;
    const cy = -HH * 1.33;
    const depth = -160; // in front of the focus plane: it hangs in the rain between us and the land
    const c = this._c.copy(T).addScaledVector(right, cx).addScaledVector(up, cy).addScaledVector(back, -depth);
    const bandW = (15 / ppu) / R; // about 15 art pixels wide
    // basis: x along the screen's right, y up the screen, z towards the camera
    const sx = this._sx.copy(right).multiplyScalar(R), syv = this._sy.copy(up).multiplyScalar(R);
    this._m.makeBasis(sx, syv, back).setPosition(c);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrix.copy(this._m);
    this.mesh.matrixWorld.copy(this._m);
    // the unit arc's band is 0.1 wide: scale it to bandW
    const pa = this.mesh.geometry.attributes.position;
    if (this._bandW !== bandW) {
      this._bandW = bandW;
      for (let i = 0; i < pa.count; i += 2) {
        const x = pa.getX(i), y = pa.getY(i);
        pa.setXYZ(i + 1, x * (1 - bandW), y * (1 - bandW), 0);
      }
      pa.needsUpdate = true;
    }
    this.material.uniforms.uTint.value.copy(tint);
  }
}
