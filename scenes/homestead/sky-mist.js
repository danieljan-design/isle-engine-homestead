import * as THREE from 'three';
import { ramp } from '../../engine/palette.js';
import { smoothstep, clamp } from '../../engine/noise.js';
import { SKY_GLSL, shared } from './sky-glsl.js';

// Low mist banks: two thin sheets that hug the valley floor and the water. A bank is the ground or water under it one
// step lighter in its own hue (a share of the colour below, in one or two levels with a narrow dithered seam between
// them, the way the references step their gradients), plus a thin share of the hour's mist colour that grows in fog
// and rain. Not a blend towards one fixed pale grey (round E): that lifted dark ground by two or three tones and
// greyed it, where a share of the colour below lifts it by about one step in every light. It blends over the colour
// target only: normals, outline weights, the water flag and glow stay as they are. Banks drift with the wind, with
// clear air between them, keep to open ground (none under the tree canopies or in the woods), are thickest at dawn,
// in fog and after rain, and gone at midday. (The flat grey-taupe sheet over the dawn woods floor of round D was
// env's dawn height mist in the composite; env.js keeps only a quarter of it, round F.)

const VERT = /* glsl */ `
in float aMask;
in float aLayer;
out vec3 vWorld;
out float vMask;
flat out float vLayer;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vMask = aMask;
  vLayer = aLayer;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform sampler2D uPalette;
uniform float uSeason;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform float uMistRamp;
uniform float uAmt;
uniform vec2 uDrift;
uniform vec3 uTint;
uniform float uLift;  // share of the colour below added per level (one step lighter in its own hue)
uniform float uVeil;  // share of the mist colour added per level
in vec3 vWorld;
in float vMask;
flat in float vLayer;
${SKY_GLSL}
void main() {
  if (uPass > 0.5) discard;
  float m = vMask * uAmt;
  if (m < 0.02) discard;
  vec2 p = vWorld.xz;
  // big slow banks with clear air between them, frayed by smaller wisps moving a little faster
  float banks = skFbm(p * vec2(0.03, 0.045) + uDrift * (1.0 + vLayer * 0.3) + vec2(vLayer * 5.1, vLayer * 2.3));
  float wisps = skFbm(p * 0.14 - uDrift * 1.7 + vec2(3.7, 1.1 + vLayer));
  float n = banks * 0.8 + wisps * 0.3 - 0.06 * vLayer;
  // more mist = the banks spread (lower threshold), with clear air between them, never a sheet over the frame
  float cov = smoothstep(0.74 - 0.1 * m, 0.88 - 0.08 * m, n);
  // flat levels: the low layer lifts up to two steps, the upper one. Where the ground mask thins (slopes, high
  // ground, under the trees) the levels fade out with it, so no stray level-one patches are left there
  float lv = cov * (vLayer > 0.5 ? 1.0 : 2.0) * min(1.0, 0.35 + m * 1.3) * smoothstep(0.05, 0.45, vMask);
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  ivec2 off = ivec2(int(vLayer) * 2 + 1, int(vLayer) * 3);
  float b = floor(lv);
  float q = b + step(skBayer(pix + off), smoothstep(0.42, 0.58, lv - b));
  if (q < 0.5) discard;
  vec3 col = skPal(uMistRamp, 2.0, skSeason()) * uTint;
  // blended (one, src alpha): colour = below * (1 + q lift) + q veil * mist; the normal target gets (0, 0, 0, 1),
  // so it keeps what is below
  oColor = vec4(col * (q * uVeil), 1.0 + q * uLift);
  oNormal = vec4(0.0, 0.0, 0.0, 1.0);
}
`;

export class MistBanks {
  constructor({ scene, L, trees = [] }) {
    const x0 = -66, x1 = 68, z0 = -36, z1 = 60, step = 2;
    const nx = Math.round((x1 - x0) / step) + 1, nz = Math.round((z1 - z0) / step) + 1;
    const layers = [0.45, 1.5];
    const pos = [], mask = [], layer = [], idx = [];
    // canopy cover on the grid: the trees flora exposes (x, z, canopy radius r), and the woods and pine planting zones
    const cover = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      cover[j * nx + i] = Math.max(L.zones?.woods?.(x, z) ?? 0, L.zones?.pine?.(x, z) ?? 0);
    }
    for (const t of Array.isArray(trees) ? trees : []) {
      if (typeof t?.x !== 'number' || typeof t?.z !== 'number') continue;
      const r = (t.r ?? 3) * (t.kind === 'pine' ? 0.8 : 1);
      const i0 = Math.max(0, Math.floor((t.x - r - 2 - x0) / step)), i1 = Math.min(nx - 1, Math.ceil((t.x + r + 2 - x0) / step));
      const j0 = Math.max(0, Math.floor((t.z - r - 2 - z0) / step)), j1 = Math.min(nz - 1, Math.ceil((t.z + r + 2 - z0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(x0 + i * step - t.x, z0 + j * step - t.z);
        const k = 1 - smoothstep(r * 0.75, r + 1.5, d);
        if (k > cover[j * nx + i]) cover[j * nx + i] = k;
      }
    }
    let base = 0;
    for (let li = 0; li < layers.length; li++) {
      const keep = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = x0 + i * step, z = z0 + j * step;
        const inside = L.edgeDist(x, z);
        const gh = L.height(x, z);
        const w = L.waterLevelAt(x, z);
        const top = w !== null && w > gh ? w : gh;
        // valley floor and water: the mist pools in the low ground and over the pond and river
        let m = (1 - smoothstep(6.5, 11.5, gh)) * smoothstep(0.5, 6, inside);
        if (w !== null) m = Math.min(1, m + 0.35);
        const r = L.riverInfo(x, z);
        if (r.d < r.w + 4) m = Math.min(1, m + 0.25 * (1 - r.d / (r.w + 4)));
        m *= 1 - smoothstep(26, 38, L.slopeAt(x, z));
        // mist lies over open ground: none under the canopies and in the woods (the shaded floor there would read as
        // a flat pale sheet between the trunks)
        m *= 1 - 0.95 * cover[j * nx + i];
        pos.push(x, top + layers[li], z);
        mask.push(clamp(m));
        layer.push(li);
        keep[j * nx + i] = m > 0.01 ? 1 : 0;
      }
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        if (!(keep[a] || keep[b] || keep[c] || keep[d])) continue;
        idx.push(base + a, base + c, base + b, base + b, base + c, base + d);
      }
      base += nx * nz;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aMask', new THREE.Float32BufferAttribute(mask, 1));
    g.setAttribute('aLayer', new THREE.Float32BufferAttribute(layer, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      // colour = src + below * src alpha (src alpha 1 + q lift: the colour targets are half float, so no clamp);
      // the alpha channels (glow, outline weight and the water flag) are kept
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.SrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: {
        ...shared('uPalette', 'uSeason', 'uPass', 'uPixOrigin'),
        uMistRamp: { value: ramp('sky.mist') },
        uAmt: { value: 0 },
        uDrift: { value: new THREE.Vector2() },
        uTint: { value: new THREE.Vector3(1, 1, 1) },
        uLift: { value: 0.1 },
        uVeil: { value: 0.012 },
      },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'sky:mist';
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.drift = new THREE.Vector2(3.1, 7.7);
  }

  update(dt, wind, windStrength) {
    const sp = (0.25 + 0.6 * windStrength) * 0.038; // metres per second in noise units
    this.drift.x -= wind.x * sp * dt;
    this.drift.y -= wind.y * sp * dt;
    this.material.uniforms.uDrift.value.copy(this.drift);
  }

  /** amount 0..1, a linear tint (the fog colour of the hour), and per level the share of the colour below that is
   *  added (lift) and the share of the mist colour (veil) */
  set(amount, tint, lift = 0.1, veil = 0.012) {
    const u = this.material.uniforms;
    u.uAmt.value = amount;
    u.uTint.value.copy(tint);
    u.uLift.value = lift;
    u.uVeil.value = veil;
    this.mesh.visible = amount > 0.015;
  }
}
