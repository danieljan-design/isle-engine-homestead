import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { defineRamp, ramp, rampLinear } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { Rng, clamp, smoothstep, lerp } from '../../engine/noise.js';
import { SHARED_UNIFORMS, SHADER_COMMON } from './water-surface.js';

// Falling water: a curved sheet per fall that hangs from the lip, keeps clear of the rock behind it
// (found by casting rays at the real terrain meshes) and lands in the pool below. The edge fall drops
// past the cliff and the underside and frays into strands, spray and mist above the cloud sea.

// pale grey cyan (the reference falls: base #79989d, light streaks #9bb8bc, flecks of teal and cream), the same by
// night; tone 2 (teal) only on thin threads and flecks, the top tone only on the lip
defineRamp('water.fall', {
  summer: ['#2c464c', '#43686b', '#66958f', '#7896a0', '#9cb6be', '#b4c9c6', '#d0dad4'],
  winter: ['#2e4752', '#4a6f7a', '#6a919a', '#7f99a6', '#a0b8c4', '#bccfd6', '#d4dee0'],
});
defineRamp('water.mist', ['#8ea3b0', '#acbfca', '#cbd8df', '#e7eef2']);

const G = 9.8;

// ---------------------------------------------------------------------------------------------
// triangles of the scene near a box (for rays)

export function collectTriangles(scene, box, skip = () => false) {
  const out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const m = new THREE.Matrix4(), im = new THREE.Matrix4();
  const wb = new THREE.Box3();
  const push = (pos, idx, mat, i0, i1, i2) => {
    a.fromBufferAttribute(pos, idx ? idx.getX(i0) : i0).applyMatrix4(mat);
    b.fromBufferAttribute(pos, idx ? idx.getX(i1) : i1).applyMatrix4(mat);
    c.fromBufferAttribute(pos, idx ? idx.getX(i2) : i2).applyMatrix4(mat);
    if (Math.max(a.x, b.x, c.x) < box.min.x || Math.min(a.x, b.x, c.x) > box.max.x) return;
    if (Math.max(a.y, b.y, c.y) < box.min.y || Math.min(a.y, b.y, c.y) > box.max.y) return;
    if (Math.max(a.z, b.z, c.z) < box.min.z || Math.min(a.z, b.z, c.z) > box.max.z) return;
    out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || skip(o) || !o.geometry?.attributes?.position) return;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const pos = g.attributes.position, idx = g.index;
    const n = idx ? idx.count : pos.count;
    const each = (mat) => {
      wb.copy(g.boundingBox).applyMatrix4(mat);
      if (!wb.intersectsBox(box)) return;
      for (let i = 0; i < n; i += 3) push(pos, idx, mat, i, i + 1, i + 2);
    };
    if (o.isInstancedMesh) {
      for (let k = 0; k < o.count; k++) {
        o.getMatrixAt(k, im);
        each(m.multiplyMatrices(o.matrixWorld, im));
      }
    } else each(o.matrixWorld);
  });
  return new Float32Array(out);
}

/** nearest hit distance of a ray against triangles facing the ray (or Infinity) */
function rayHit(T, ox, oy, oz, dx, dy, dz) {
  let best = Infinity;
  for (let i = 0; i < T.length; i += 9) {
    const e1x = T[i + 3] - T[i], e1y = T[i + 4] - T[i + 1], e1z = T[i + 5] - T[i + 2];
    const e2x = T[i + 6] - T[i], e2y = T[i + 7] - T[i + 1], e2z = T[i + 8] - T[i + 2];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) continue;
    const inv = 1 / det;
    const tx = ox - T[i], ty = oy - T[i + 1], tz = oz - T[i + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 0 && t < best) best = t;
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// sheet geometry

/**
 * spec: { x, z (lip centre), dx, dz (downstream), w0, w1 (half widths to the right / left of the flow),
 *   top, bottom, kind (0 small, 1 edge), v0 (speed over the lip), margin, bulge, spread, tris, reach }
 * Returns { geometry, impact: { x, z, y }, rows } in world space.
 */
export function buildSheet(spec) {
  const { x, z, dx, dz, top, bottom, kind } = spec;
  const tx = -dz, tz = dx; // lateral (left of the flow)
  const drop = top - bottom;
  const width = spec.w0 + spec.w1;
  const nc = Math.max(4, Math.ceil(width / 0.18) + 1);
  const vs = [0, 0.02, 0.06, 0.12, 0.2, 0.3, 0.45, 0.62, 0.82, 1.05, 1.32, 1.65, 2.0, 2.5];
  const stepBig = kind === 1 ? 1.6 : 0.6;
  while (vs[vs.length - 1] < drop) vs.push(Math.min(drop, vs[vs.length - 1] + stepBig * (kind === 1 ? clamp(vs[vs.length - 1] / 8, 0.6, 1.6) : 1)));
  vs[vs.length - 1] = drop;
  if (kind === 0) vs.push(drop + 0.35); // into the pool
  const nr = vs.length;
  const R0 = spec.reach ?? 4;
  const off = new Float32Array(nc * nr);
  for (let j = 0; j < nc; j++) {
    const u = j / (nc - 1);
    const o = -spec.w0 + width * u;
    let prev = 0;
    for (let i = 0; i < nr; i++) {
      const v = vs[i];
      const y = top - Math.min(v, drop);
      const bx = x + tx * o, bz = z + tz * o;
      const xb = spec.v0 * Math.sqrt((2 * Math.max(v, 0)) / G);
      let xf = -1;
      if (spec.tris && v > 0.01) {
        // check a little above and below the row too, so the sheet clears ledges between rows
        for (const yy of [y + 0.15, y, y - 0.15]) {
          const hit = rayHit(spec.tris, bx + dx * R0, yy, bz + dz * R0, -dx, 0, -dz);
          if (hit < Infinity) xf = Math.max(xf, R0 - hit);
        }
      }
      let xo = Math.max(xb, xf + spec.margin * smoothstep(0.0, 0.25, v));
      xo = Math.max(xo, prev); // water never runs back into the cliff
      off[i * nc + j] = xo;
      prev = xo;
    }
  }
  // smooth across the columns so one ledge doesn't dent the sheet
  const sm = off.slice();
  for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) {
    let s = 0, n = 0;
    for (let k = -2; k <= 2; k++) {
      const jj = clamp(j + k, 0, nc - 1);
      s += off[i * nc + jj];
      n++;
    }
    sm[i * nc + j] = Math.max(off[i * nc + j], s / n);
  }
  const pos = [], fall = [];
  for (let i = 0; i < nr; i++) {
    const v = vs[i];
    for (let j = 0; j < nc; j++) {
      const u = j / (nc - 1);
      const k = clamp(v / Math.max(drop, 0.1));
      const o = (-spec.w0 + width * u) * (1 + spec.spread * k) * (1 - (kind === 0 ? 0.06 * smoothstep(0, 0.4, k) : 0));
      const bul = spec.bulge * (1 - (2 * u - 1) ** 2) * smoothstep(0.0, 0.3, v);
      const xo = sm[i * nc + j] + bul;
      pos.push(x + tx * o + dx * xo, top - v, z + tz * o + dz * xo);
      fall.push(u, v, drop, kind);
    }
  }
  const idx = [];
  for (let i = 0; i < nr - 1; i++) for (let j = 0; j < nc - 1; j++) {
    const a = i * nc + j, b = a + 1, c = a + nc, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFall', new THREE.Float32BufferAttribute(fall, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  // make the normals face downstream (outwards)
  const nrm = g.attributes.normal;
  let flip = 0;
  for (let i = 0; i < nrm.count; i++) flip += nrm.getX(i) * dx + nrm.getZ(i) * dz;
  if (flip < 0) for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
  g.computeBoundingSphere();
  // where it lands: the middle of the bottom row at the pool level
  const mid = Math.floor(nc / 2);
  const ri = kind === 0 ? nr - 2 : nr - 1;
  const ix = pos[(ri * nc + mid) * 3], iz = pos[(ri * nc + mid) * 3 + 2];
  // the lip line (top row) and the sheet surface rows, for spray
  const rows = vs.map((v, i) => ({ v, y: top - v, x: pos[(i * nc + mid) * 3], z: pos[(i * nc + mid) * 3 + 2] }));
  return { geometry: g, impact: { x: ix, z: iz, y: bottom }, rows, nc, nr, width };
}

// ---------------------------------------------------------------------------------------------
// the falling-water shader

const FALL_VERT = /* glsl */ `
in vec4 aFall;
out vec3 vWorld;
out vec3 vN;
out vec4 vFall;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vFall = aFall;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FALL_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${SHARED_UNIFORMS}
uniform float uRampFall;
uniform float uRampFoam;
uniform float uRampIce;
uniform float uFreeze;
uniform float uNight;
in vec3 vWorld;
in vec3 vN;
in vec4 vFall;
${SHADER_COMMON}

void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  float u = vFall.x, v = vFall.y, drop = vFall.z, kind = vFall.w;
  float t = uTime;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  float season = seasonAt(vWorld.xz);
  float uw = max(fwidth(u), 1e-4);
  float vw = max(fwidth(v), 1e-4); // (both before any discard: derivatives need the whole pixel quad)

  // winter: the sides freeze into ice, a thin flow keeps running down the middle
  float iceSide = step(1.0 - uFreeze * 0.72 + (iNoise2(vec2(u * 6.0, v * 0.7)) - 0.5) * 0.2, abs(u - 0.5) * 2.0);

  // columns are screen columns: every streak is exactly one art pixel wide
  float cx = float(pix.x);
  float wav = kind < 0.5 ? floor(1.3 * sin(float(pix.y) * 0.055 + cx * 0.11 + t * 1.1) + 0.5) : 0.0;
  float col = cx + wav;
  float h1 = iHash(vec2(col, 1.7));
  float h2 = iHash(vec2(col, 4.1));
  float h3 = iHash(vec2(col, 8.3));
  float fallPx = uPPU * 0.866;
  float spd = (kind > 0.5 ? 4.4 : 2.8) * fallPx * (0.85 + 0.3 * h1) * (1.0 - iceSide);
  float yy = float(pix.y) + t * spd;

  // ragged edges (round F): a river fall is no pasted card. Both sides wobble in and out by 0-4 px along the fall
  // (the wobble runs down with the water, a little slower), along stretches a thin stream runs beside the sheet
  // with a one-pixel gap, the lip is broken by 1-2 px notches where the water starts lower (the rock of the brink
  // shows), and the foot frays into strands of different lengths over the churn on the water
  float vPx = v / vw;                       // screen pixels down from the lip
  float sideL = u / uw, sideR = (1.0 - u) / uw;
  float edgeIn = min(sideL, sideR);         // pixels in from the (ragged) side
  float notch = 0.0;
  if (kind < 0.5) {
    float ys = float(pix.y) + t * spd * 0.4;
    float rL = max(0.0, floor(smoothstep(0.28, 0.72, iNoise2(vec2(ys * 0.11, 3.1))) * 3.4 + iNoise2(vec2(ys * 0.33, 5.7)) * 1.6 - 0.5));
    float rR = max(0.0, floor(smoothstep(0.28, 0.72, iNoise2(vec2(ys * 0.11, 8.3))) * 3.4 + iNoise2(vec2(ys * 0.33, 1.9)) * 1.6 - 0.5));
    // (the sheet's sides tuck about 0.25 m into the banks, where the rock in front hides them behind its own straight
    // edge: the ragged edge starts that far in, so it shows)
    float inset = 0.26 * uPPU;
    float eL = sideL - rL - inset, eR = sideR - rR - inset;
    if (eL < 0.0 || eR < 0.0) discard;
    // the side streams: two pixels wide, then a one-pixel gap to the sheet
    float gL = step(0.52, iNoise2(vec2(ys * 0.045, 12.7))), gR = step(0.52, iNoise2(vec2(ys * 0.045, 4.4)));
    if ((gL > 0.5 && eL >= 2.0 && eL < 3.0) || (gR > 0.5 && eR >= 2.0 && eR < 3.0)) discard;
    edgeIn = min(eL, eR);
    float nh = iHash(vec2(floor(cx * 0.5), 9.7));
    notch = nh < 0.3 ? 1.0 : nh < 0.38 ? 2.0 : 0.0;
    if (vPx < notch) discard;
    float h4 = iHash(vec2(cx, 11.9));
    float strandEnd = drop - 0.34 * h4 * h4 * min(1.0, drop * 0.3) + 0.03 * sin(t * 1.3 + h4 * 6.28);
    if (v > strandEnd && v < drop + 0.02) discard;
  }
  // light and mid columns alternate (with the odd pair swapped), like threads in the sheet
  float light = abs(mod(col, 2.0) - step(0.8, iHash(vec2(floor(col / 2.0), 6.1))));
  // long streaks run down every column
  float period = mix(18.0, 46.0, h2);
  float duty = mix(0.55, 0.86, h3);
  float q = fract((yy + h1 * 61.0) / period);
  float dash = step(q, duty);
  // short bright runs and single-pixel teal flecks travel down with the water (no vertical runs)
  float run = step(0.84, iHash(vec2(col, floor((yy + h2 * 17.0) / 9.0))));
  float fleck = step(0.85, iHash(vec2(col, floor(yy + h3 * 13.0)))) * (1.0 - light);

  // light
  float sh = shadowAt(vWorld, N, N);
  // falling water holds the sky: in shade it keeps its tones (the camera-relative light puts the island's shadow over
  // the edge fall from most angles) and only takes half the cool shade tint
  float shade = 1.0 - step(0.5, sh) * step(0.02, uSunAmt);

  float tone = light > 0.5 ? 4.0 - (1.0 - dash) : 3.0;
  tone += light * run;
  if (fleck > 0.5) tone = 2.0;
  if (kind < 0.5) {
    // the river falls run in slow meanders: pale ribbons winding down over the grey cyan sheet, thin teal threads
    float yy2 = float(pix.y) + t * 2.2 * fallPx * (1.0 - iceSide);
    float wx = cx + 6.5 * sin(yy2 * 0.105 + cx * 0.06) + 2.4 * sin(yy2 * 0.23 + cx * 0.14 + 1.3);
    float fr2 = fract(wx / 11.0);
    float ribbon = step(fr2, 0.22);
    float thread = step(abs(fr2 - 0.58), 0.05) * step(0.45, iNoise2(vec2(cx * 0.15, yy2 * 0.04)));
    tone = 3.0 + ribbon * (1.0 + step(0.88, iHash(vec2(floor(wx / 11.0), floor(yy2 / 5.0)))));
    if (thread > 0.5) tone = 2.0;
    if (fleck > 0.5 && ribbon < 0.5) tone = 2.0;
  }
  // the lip: the water bends over the edge in a light band with drips hanging from it
  // (river falls, round F: most columns only a pixel or so, some long drips, so the lip is no even pale band)
  float lipLen = (kind > 0.5 ? 0.1 + 0.42 * h2 * h2 * 1.6 : 0.04 + 0.5 * h2 * h2 * h2) + 0.05 * sin(t * 2.0 + h1 * 6.0);
  float lip = step(v, lipLen);
  // the crest: one pale pixel along the (notched) top of the river falls, a hair at the brink of the edge fall
  float brink = kind < 0.5 ? step(vPx - notch, 1.0) * step(0.35, h2) : step(v, 0.045);
  // where it lands: the streaks break up into teal and pale dots, a checker that thins out downwards (no white bar)
  float footTop = drop - 0.3 - 0.25 * h3 * min(1.0, drop * 0.25);
  float foot = kind < 0.5 ? step(footTop, v) : 0.0;
  float footK = clamp((v - footTop) / 0.45, 0.0, 1.0);
  // a dark one-pixel rim down both (ragged) sides
  float rim = kind < 0.5 ? step(edgeIn, 1.0) : step(min(u, 1.0 - u), 1.15 * uw);
  // sunlit cream flecks near the top
  float cream = step(0.965, iHash(vec2(col, floor(yy)))) * step(v, min(drop * 0.3, 1.6)) * light;

  // the edge fall frays into strands as it falls
  if (kind > 0.5) {
    float fray = smoothstep(drop * 0.45, drop * 0.98, v + (h1 - 0.5) * drop * 0.22);
    float strand = iHash(vec2(col, floor((yy - t * spd * 0.35) / 23.0)));
    if (fray > strand + 0.02) discard;
    if (fray > strand - 0.07) tone -= 1.0;
    tone -= fray * 0.7;
  }

  float tq = clamp(tone, 0.0, 6.0);
  float base = floor(tq);
  float fr = tq - base;
  float tn = min(base + step(bay, floor(fr * 4.0 + 0.5) / 4.0 - 0.01), 6.0);
  vec3 c = pal(uRampFall, tn, season);
  if (cream > 0.5) c = pal(uRampFall, 6.0, season);
  if (lip > 0.5) c = pal(uRampFall, brink > 0.5 ? 6.0 : 5.0, season);
  if (foot > 0.5) {
    bool pale = ((pix.x + pix.y) & 1) == 0 && bay < 1.0 - 0.55 * footK;
    c = pal(uRampFall, pale ? 4.0 : 2.0 + step(bay, 0.5), season);
  }
  if (rim > 0.5) c = pal(uRampFall, 0.0 + light, season);
  if (iceSide > 0.5) {
    // still ice: the streak pattern frozen in place, pale and glassy
    float it = clamp(2.5 + light * 1.2 + dash * 0.6 - shade, 0.0, 5.0);
    c = pal(uRampIce, floor(it + step(bay, fract(it))), season);
    if (rim > 0.5) c = pal(uRampIce, 0.0, season);
  }

  vec3 tint = mix(uSunTint, uShadeTint, shade * 0.5);
  // falls keep their pale grey cyan at night (the palest large thing in the night frame, like the references): a
  // near-neutral gain instead of the moon tint, so they never turn blue
  c *= mix(tint, vec3(0.86, 0.9, 0.9), uNight);

  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(c, 0.0);
  oNormal = vec4(vn * 0.5 + 0.5, 0.3);
}
`;

export function makeFallMaterial() {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FALL_VERT,
    fragmentShader: FALL_FRAG,
    uniforms: {
      ...U,
      uRampFall: { value: ramp('water.fall') },
      uRampFoam: { value: ramp('water.foam') },
      uRampIce: { value: ramp('water.ice') },
      uFreeze: { value: 0 },
      uNight: { value: 0 },
    },
    side: THREE.DoubleSide,
  });
  m.name = 'water:fall';
  return m;
}

// ---------------------------------------------------------------------------------------------
// mist: camera-facing dithered blobs

const MIST_VERT = /* glsl */ `
uniform vec3 uCamDir;
in vec3 aCenter;
in vec2 aCorner;
in vec3 aMist; // radius, density, seed
out vec2 vC;
out vec3 vMist;
out vec3 vWorld;
void main() {
  vec3 r = normalize(cross(uCamDir, vec3(0.0, 1.0, 0.0)));
  vec3 up = normalize(cross(r, uCamDir));
  vec3 wp = aCenter + (r * aCorner.x + up * aCorner.y) * aMist.x;
  vC = aCorner;
  vMist = aMist;
  vWorld = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const MIST_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${SHARED_UNIFORMS}
uniform float uRampMist;
uniform float uNight;
in vec2 vC;
in vec3 vMist;
in vec3 vWorld;
${SHADER_COMMON}
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float r2 = dot(vC, vC);
  if (r2 > 1.0) discard;
  float n = iFbm(vC * 1.7 + vec2(vMist.z * 7.3, uTime * 0.05 + vMist.z * 3.0));
  float dens = pow(1.0 - r2, 0.7) * (0.6 + 1.3 * (n - 0.5)) * vMist.y * 1.5;
  dens *= smoothstep(-1.0, -0.3, vC.y);
  float b = bayer4(pix);
  // soft banks of spray: flat tones with a narrow dithered seam at the edge, not a full stipple gradient
  if (dens < 0.32 + (b - 0.5) * 0.16) discard;
  float tl = dens * 2.2;
  float tb = floor(tl);
  float tone = clamp(tb + step(b, smoothstep(0.42, 0.58, tl - tb)), 0.0, 2.0);
  vec3 c = pal(uRampMist, tone, 1.0);
  vec3 tint = mix(uShadeTint, uSunTint, 0.6);
  c *= mix(tint, vec3(0.46, 0.52, 0.54), uNight);
  oColor = vec4(c, 0.0);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

export class Mist {
  constructor(capacity = 32) {
    this.cap = capacity;
    this.items = [];
    const n = capacity * 4;
    this.aCenter = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aMist = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const corner = new Float32Array(n * 2);
    const idx = [];
    for (let i = 0; i < capacity; i++) {
      corner.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      const b = i * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aCenter', this.aCenter);
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    g.setAttribute('aMist', this.aMist);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: { ...U, uRampMist: { value: ramp('water.mist') }, uNight: { value: 0 } },
    });
    this.material.name = 'water:mist';
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'water:mist';
  }
  add(o) {
    if (this.items.length >= this.cap) return null;
    const it = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 1, dens: 1, seed: Math.random(), age: 0, life: 6, grow: 0, ...o };
    this.items.push(it);
    return it;
  }
  update(dt, respawn) {
    const C = this.aCenter.array, M = this.aMist.array;
    let n = 0;
    for (const it of this.items) {
      it.age += dt;
      if (it.age > it.life) respawn(it);
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.z += it.vz * dt;
      const k = it.age / it.life;
      const fade = smoothstep(0, 0.2, k) * (1 - smoothstep(0.65, 1, k));
      const r = it.r * (1 + it.grow * k), dn = it.dens * fade;
      for (let c = 0; c < 4; c++) {
        const o = (n * 4 + c) * 3;
        C[o] = it.x; C[o + 1] = it.y; C[o + 2] = it.z;
        M[o] = r; M[o + 1] = dn; M[o + 2] = it.seed;
      }
      n++;
    }
    this.aCenter.needsUpdate = true;
    this.aMist.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, n * 6);
  }
}

// ---------------------------------------------------------------------------------------------
// all the falls

/**
 * Build every fall: the two river falls and the edge fall. Needs the plan (lips, rim) and the body
 * grids (for the widths at the lips). Returns { meshes, falls, update(dt, env) }.
 */
export function buildFalls({ scene, L, plan, sample, surfaceMat, isMine }) {
  const rng = new Rng(4242);
  const mat = makeFallMaterial();
  const falls = [];
  const group = new THREE.Group();
  group.name = 'water:falls';

  // width of the wet channel along the lip line
  const lipWidth = (lip) => {
    const tx = -lip.dz, tz = lip.dx;
    const half = [0, 0];
    for (const [k, sgn] of [[0, -1], [1, 1]]) {
      let w = 0;
      for (let o = 0.05; o < 4; o += 0.05) {
        const px = lip.x + tx * o * sgn - lip.dx * 0.12, pz = lip.z + tz * o * sgn - lip.dz * 0.12;
        const s = sample(px, pz);
        if (!s || s.depth < 0.02) break;
        w = o;
      }
      half[k] = w;
    }
    return half;
  };

  const specs = [];
  for (const lip of plan.lips) {
    const [w0, w1] = lipWidth(lip);
    specs.push({ name: lip.name, lip, w0: Math.max(0.5, w0 + 0.06), w1: Math.max(0.5, w1 + 0.06), top: lip.top + 0.012, bottom: lip.bottom, kind: 0, v0: 0.85, margin: 0.16, bulge: 0.1, spread: 0.08, reach: 3.2 });
  }
  {
    const lip = plan.rim;
    const [w0, w1] = lipWidth(lip);
    specs.push({ name: 'edge', lip, w0: Math.max(0.6, w0 + 0.05), w1: Math.max(0.6, w1 + 0.05), top: lip.top + 0.012, bottom: -47, kind: 1, v0: 1.25, margin: 0.55, bulge: 0.75, spread: 0.18, reach: 9 });
  }

  for (const sp of specs) {
    const { lip } = sp;
    const box = new THREE.Box3(
      new THREE.Vector3(lip.x - 12, sp.bottom - 2, lip.z - 12),
      new THREE.Vector3(lip.x + 12, sp.top + 1.5, lip.z + 12),
    );
    const tris = collectTriangles(scene, box, isMine);
    const sh = buildSheet({ x: lip.x, z: lip.z, dx: lip.dx, dz: lip.dz, w0: sp.w0, w1: sp.w1, top: sp.top, bottom: sp.bottom, kind: sp.kind, v0: sp.v0, margin: sp.margin, bulge: sp.bulge, spread: sp.spread, tris, reach: sp.reach });
    const mesh = new THREE.Mesh(sh.geometry, mat);
    mesh.name = `water:fall:${sp.name}`;
    group.add(mesh);
    falls.push({ ...sp, ...sh, mesh, tx: -lip.dz, tz: lip.dx, tris: tris.length / 9 });
  }
  scene.add(group);

  // the surface shader foams at the lips and where the falls land
  const su = surfaceMat.uniforms;
  falls.forEach((f, i) => {
    su.uLips.value[i].set(f.lip.x, f.lip.z, Math.atan2(f.lip.dz, f.lip.dx), Math.max(f.w0, f.w1));
  });
  su.uLipCount.value = falls.length;
  let ni = 0;
  for (const f of falls) {
    if (f.kind !== 0) continue;
    su.uImpacts.value[ni++].set(f.impact.x, f.impact.z, Math.max(0.9, f.width * 0.55), 1);
  }
  su.uImpactCount.value = ni;

  // ---- spray and mist ----
  const spray = new Particles({ capacity: 900, lit: 0.85, name: 'water:spray' });
  scene.add(spray.points);
  const mist = new Mist(40);
  scene.add(mist.mesh);
  // spray: pale grey teal and teal, never the foam ramp's top tone (nothing at a fall's foot brighter than about #b3c9c4)
  const pale = rampLinear('water.foam', 2), mid = rampLinear('water.foam', 1), teal = rampLinear('water.fall', 3), blue = rampLinear('water.fall', 4);
  const edge = falls.find((f) => f.kind === 1);
  const small = falls.filter((f) => f.kind === 0);
  const respawn = (it) => {
    const f = it.fall;
    it.age = 0;
    if (f.kind === 1) {
      const k = rng.float(0.72, 1.0);
      const row = f.rows[Math.min(f.rows.length - 1, Math.floor(k * (f.rows.length - 1)))];
      it.x = row.x + f.lip.dx * rng.float(0.5, 2.5) + f.tx * rng.float(-1, 1) * f.width * 0.6;
      it.z = row.z + f.lip.dz * rng.float(0.5, 2.5) + f.tz * rng.float(-1, 1) * f.width * 0.6;
      it.y = row.y + rng.float(-2, 2);
      it.r = rng.float(2.2, 4.8) * (0.6 + k * 0.7);
      it.vx = f.lip.dx * rng.float(0.1, 0.5);
      it.vz = f.lip.dz * rng.float(0.1, 0.5);
      it.vy = -rng.float(0.3, 0.9);
      it.life = rng.float(7, 12);
      it.dens = rng.float(0.55, 0.85) * (0.5 + k * 0.6);
      it.grow = 0.5;
    } else {
      it.x = f.impact.x + f.lip.dx * rng.float(0.2, 1.1) + f.tx * rng.float(-0.5, 0.5) * f.width;
      it.z = f.impact.z + f.lip.dz * rng.float(0.2, 1.1) + f.tz * rng.float(-0.5, 0.5) * f.width;
      it.y = f.bottom + rng.float(0.25, 0.7);
      it.r = rng.float(0.55, 1.1) * Math.min(1.3, 0.6 + f.width * 0.25);
      it.vx = f.lip.dx * rng.float(0.05, 0.25);
      it.vz = f.lip.dz * rng.float(0.05, 0.25);
      it.vy = rng.float(0.05, 0.2);
      it.life = rng.float(4, 7);
      it.dens = rng.float(0.22, 0.42);
      it.grow = 0.4;
    }
  };
  // (round F: no mist banks at the river falls' feet: at the play zoom they read as a pale bar across the foot. The
  // foot is the sheet's own teal and pale checker, the churn on the water and the spray below)
  if (edge) for (let i = 0; i < 14; i++) {
    const it = mist.add({ fall: edge });
    respawn(it);
    it.age = rng.float(0, it.life);
  }

  const EM = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0, life: 1, size: 1, color: pale, data: 0, shape: 0, glow: 0 };
  const keep = (p) => !(p.data > -900 && p.y < p.data - 0.02);
  const update = (dt, env, freeze) => {
    mat.uniforms.uFreeze.value = freeze;
    const flow = 1 - freeze * 0.75;
    // spray at the foot of the small falls
    for (const f of small) {
      const rate = 46 * f.width * flow;
      let n = Math.floor(rate * dt + rng.next());
      while (n-- > 0) {
        const o = rng.float(-0.5, 0.5) * f.width * (0.25 + 0.75 * flow);
        const e = EM;
        e.x = f.impact.x + f.tx * o + f.lip.dx * rng.float(-0.1, 0.3);
        e.y = f.bottom + 0.04;
        e.z = f.impact.z + f.tz * o + f.lip.dz * rng.float(-0.1, 0.3);
        e.vx = f.lip.dx * rng.float(0.2, 1.3) + f.tx * rng.float(-0.4, 0.4);
        e.vy = rng.float(0.8, 2.6);
        e.vz = f.lip.dz * rng.float(0.2, 1.3) + f.tz * rng.float(-0.4, 0.4);
        e.gravity = 7.5; e.drag = 0.5; e.life = rng.float(0.35, 0.8); e.size = rng.chance(0.12) ? 2 : 1;
        e.color = rng.chance(0.4) ? pale : rng.chance(0.5) ? mid : teal; e.data = f.bottom;
        spray.emit(e);
      }
    }
    // the edge fall throws off spray as it frays
    if (edge) {
      let n = Math.floor(70 * dt * flow + rng.next());
      while (n-- > 0) {
        const k = rng.float(0.35, 1.0);
        const row = edge.rows[Math.min(edge.rows.length - 1, Math.floor(k * (edge.rows.length - 1)))];
        const o = rng.float(-0.55, 0.55) * edge.width * (1 + edge.spread * k);
        const e = EM;
        e.x = row.x + edge.tx * o + edge.lip.dx * rng.float(0.0, 0.5);
        e.y = row.y + rng.float(-1, 1);
        e.z = row.z + edge.tz * o + edge.lip.dz * rng.float(0.0, 0.5);
        e.vx = edge.lip.dx * rng.float(0.2, 1.4) + edge.tx * rng.float(-0.5, 0.5);
        e.vy = -rng.float(1.5, 4.5);
        e.vz = edge.lip.dz * rng.float(0.2, 1.4) + edge.tz * rng.float(-0.5, 0.5);
        e.gravity = 1.2; e.drag = 0.35; e.life = rng.float(1.2, 3.0); e.size = rng.chance(0.25) ? 2 : 1;
        e.color = rng.chance(0.5) ? pale : blue; e.data = -999;
        spray.emit(e);
      }
    }
    spray.update(dt, keep);
    mist.material.uniforms.uNight.value = mat.uniforms.uNight.value;
    mist.update(dt, respawn);
  };

  return { falls, mat, spray, mist, group, update };
}
