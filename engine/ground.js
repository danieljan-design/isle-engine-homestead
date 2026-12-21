import * as THREE from 'three';
import { U } from './material.js';

// Ground pools: soft, dithered contact shadows on the ground under buildings, props, characters and creatures,
// so things sit on the lawn instead of floating on it (the references put a dark pool under everything, at every
// hour). One instanced mesh per scene, one draw call. It is drawn after the opaque world as a multiply on the
// colour target only: normals, outline weights, the water flag and glow stay as they are, and it never casts
// into the shadow map.
//
//   import { groundFor } from '../../engine/ground.js';
//   const ground = groundFor(ctx);                                   // ctx (or app): { scene, world }
//   ground.add({ x, z, rx: 0.6, rz: 0.4 });                          // a prop: static, set once
//   ground.add({ x, z, rx: 3.4, rz: 2.6, ry, box: true, lean: 0.25 }); // a building footprint
//   const pool = ground.add({ x, z, rx: 0.32, rz: 0.24 });           // a mover...
//   pool.move(x, z, ry);                                             // ...updated every frame, no allocation
//   pool.remove();
//
// Options: x, z (centre, metres), y (ground height; default world.heightAt, the highest of the centre and the
// four extents, so a pool on a slope is never buried), rx, rz (half sizes, metres), ry (turn about y, radians),
// strength (0..1, default 1), lean (metres the pool slides away from the key light, so it falls to the screen's
// lower right; more by day), box (true = a rounded box for footprints, else an ellipse), solid and depth (below).
// The pools' depth follows the light: uStrength = 0.32 + 0.3 * sunAmt (a linear multiply of about 0.4 by day, so
// about 0.65x the lit lawn after the composite's tone curve), softer at night and under cloud but never gone (it is
// ambient occlusion as much as sun). life's creature pools are these pools (life-kit.js PoolShadows, DeepPools).
// Profiles: the default is soft (a flat core inside 45% of the radius with a deeper centre, the rest dithered out).
// solid (0..0.95, default 0 = the soft profile): one flat core out to that share of the radius, then a 50% and a
// 25% dithered ring (the inner 60% of the rest, then the outer 40%), with a touch more green and blue kept so a
// big pool reads as shade on the grass, not grey: the references' solid pool under a sheep (solid 0.8).
// depth (default 1, up to 2): scales how dark the pool is past strength 1, e.g. 1.16 for the sheep (a linear
// multiply of about 0.28 by day). Both work in the same single draw call.

const VERT = /* glsl */ `
in vec4 aPool;
out vec2 vUv;
out vec3 vPool;
uniform vec3 uSunDir;
uniform float uSunAmt;
void main() {
  vUv = uv * 2.0 - 1.0;
  vPool = aPool.xzw; // strength x depth, roundness, solid share
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  // lean: slide away from the light (towards the screen's lower right), further by day
  vec2 lh = uSunDir.xz;
  float ll = length(lh);
  if (ll > 1e-3 && aPool.y != 0.0) wp.xz -= lh / ll * aPool.y * (0.35 + 0.65 * clamp(uSunAmt, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform float uStrength;
in vec2 vUv;
in vec3 vPool;
float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
void main() {
  if (uPass > 0.5) discard;
  // ellipse (vPool.y = 2) or rounded box (higher exponent)
  vec2 a = abs(vUv);
  float e = vPool.y;
  float d = e > 2.5 ? pow(pow(a.x, e) + pow(a.y, e), 1.0 / e) : length(vUv);
  if (d > 1.0) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float solid = vPool.z;
  if (solid > 0.0) {
    // solid profile: one flat core out to the solid share of the radius, then a 50 % and a 25 % dithered ring,
    // one depth, keeping a little more green and blue so it reads as shade on the grass, not grey
    float cov = d < solid ? 1.0 : (d < solid + 0.6 * (1.0 - solid) ? 0.5 : 0.25);
    if (bayer4(pix) > cov) discard;
    float s = min(uStrength * vPool.x, 0.9);
    oColor = vec4(1.0 - s * vec3(1.0, 0.94, 0.88), 1.0);
  } else {
    // dithered soft rim over the outer half, a flat core, and a deeper centre: two tones, no smooth gradient
    float f = 1.0 - smoothstep(0.45, 1.0, d);
    if (bayer4(pix) > f * 1.08) discard;
    float k = 1.0 - min(uStrength * vPool.x, 0.9) * (0.75 + 0.25 * step(d, 0.42));
    oColor = vec4(k, k, k, 1.0);
  }
  oNormal = vec4(1.0);
}
`;

const _m = new THREE.Matrix4();

class Pool {
  constructor(g, i, o) {
    this.g = g;
    this.i = i;
    this.x = o.x ?? 0;
    this.z = o.z ?? 0;
    this.y = o.y;
    this.rx = o.rx ?? 0.5;
    this.rz = o.rz ?? this.rx;
    this.ry = o.ry ?? 0;
    this.strength = o.strength ?? 1;
    this.lean = o.lean ?? 0;
    this.round = o.box ? 5 : 2;
    this.solid = o.solid ?? 0;
    this.depth = o.depth ?? 1;
    this.alive = true;
  }
  /** change any of { x, z, y, rx, rz, ry, strength, lean, solid, depth } */
  set(o) {
    if (!this.alive) return this;
    for (const k of ['x', 'z', 'y', 'rx', 'rz', 'ry', 'strength', 'lean', 'solid', 'depth']) if (o[k] !== undefined) this[k] = o[k];
    this.g._write(this);
    return this;
  }
  /** per-frame update for movers (no allocation): y defaults to the ground height */
  move(x, z, ry = this.ry, y = undefined, strength = this.strength) {
    if (!this.alive) return this;
    this.x = x;
    this.z = z;
    this.ry = ry;
    this.y = y;
    this.strength = strength;
    this.g._write(this);
    return this;
  }
  remove() {
    if (this.alive) this.g._remove(this);
  }
}

export class GroundPools {
  constructor(scene, world = null, cap = 1024) {
    this.world = world;
    this.cap = cap;
    this.pools = [];
    const geom = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.uStrength = { value: 0.5 };
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uPass: U.uPass, uPixOrigin: U.uPixOrigin, uSunDir: U.uSunDir, uSunAmt: U.uSunAmt, uStrength: this.uStrength },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      // pulled towards the camera in depth so the ground mesh (coarser than the height grid) never hides it
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = (this.mesh = new THREE.InstancedMesh(geom, mat, cap));
    mesh.name = 'engine:groundPools';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.aPool = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.aPool.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('aPool', this.aPool);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false; // pools spread over the island; one small draw call either way
    mesh.renderOrder = -1;
    mesh.onBeforeRender = () => {
      this.uStrength.value = 0.32 + 0.3 * THREE.MathUtils.clamp(U.uSunAmt.value, 0, 1);
    };
    scene.add(mesh);
  }

  get count() {
    return this.pools.length;
  }

  /** add a pool (see the options at the top of this file); returns a handle with set(), move(), remove() */
  add(o = {}) {
    if (this.pools.length >= this.cap) {
      console.warn('[ground] pool cap reached');
      const dead = new Pool(this, -1, o);
      dead.alive = false;
      return dead;
    }
    const p = new Pool(this, this.pools.length, o);
    this.pools.push(p);
    this._write(p);
    return p;
  }

  _height(p) {
    if (p.y !== undefined && p.y !== null) return p.y;
    const h = this.world?.heightAt;
    if (!h) return 0;
    // the highest of the centre and the four extents, so a flat pool on a slope never sinks into the ground
    const c = Math.cos(p.ry), s = Math.sin(p.ry);
    let y = h(p.x, p.z);
    y = Math.max(y, h(p.x + c * p.rx, p.z - s * p.rx), h(p.x - c * p.rx, p.z + s * p.rx));
    y = Math.max(y, h(p.x + s * p.rz, p.z + c * p.rz), h(p.x - s * p.rz, p.z - c * p.rz));
    return y;
  }

  _write(p) {
    if (p.i < 0) return;
    const c = Math.cos(p.ry), s = Math.sin(p.ry);
    const y = this._height(p) + 0.03;
    // rotation about y by ry, scaled to the half sizes (the quad is 2 x 2)
    _m.set(c * p.rx, 0, s * p.rz, p.x, 0, 1, 0, y, -s * p.rx, 0, c * p.rz, p.z, 0, 0, 0, 1);
    _m.toArray(this.mesh.instanceMatrix.array, p.i * 16);
    const a = this.aPool.array;
    a[p.i * 4] = THREE.MathUtils.clamp(p.strength, 0, 1) * THREE.MathUtils.clamp(p.depth, 0, 2);
    a[p.i * 4 + 1] = p.lean;
    a[p.i * 4 + 2] = p.round;
    a[p.i * 4 + 3] = THREE.MathUtils.clamp(p.solid, 0, 0.95);
    this._dirty();
  }

  _remove(p) {
    const last = this.pools.pop();
    if (last !== p) {
      // move the last pool into the freed slot
      last.i = p.i;
      this.pools[p.i] = last;
      this._write(last);
    }
    p.alive = false;
    p.i = -1;
    this._dirty();
  }

  _dirty() {
    const m = this.mesh;
    m.count = this.pools.length;
    m.visible = m.count > 0;
    m.instanceMatrix.needsUpdate = true;
    this.aPool.needsUpdate = true;
  }
}

/** The scene's ground pools (made on first use and added to the scene). ctx: a module ctx or the app. */
export function groundFor(ctx) {
  const scene = ctx.scene;
  if (!scene.userData.isleGround) scene.userData.isleGround = new GroundPools(scene, ctx.world || null);
  return scene.userData.isleGround;
}
