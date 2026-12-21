import * as THREE from 'three';
import { paletteTexture, ramp, rampTones } from './palette.js';

// One material type for the whole world. A surface is a colour ramp plus a few knobs; the shader
// works out a light level (sun, sky, shadow, lamps, texture) and picks a ramp tone with an ordered
// dither, so every surface comes out as clean pixel art with hand-picked colours.
//
// Shared uniforms (U) are written once a frame by the engine and the environment, so time of day,
// season, weather, wind and lamps reach every material at once.

export const MAX_LIGHTS = 24;

export const U = {
  uTime: { value: 0 },
  uPass: { value: 0 }, // 0 main, 1 shadow depth
  uPalette: { value: paletteTexture },
  uSeason: { value: 1 }, // 0 spring .. 3 winter, fractions blend (wraps)
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.45).normalize() },
  uSunAmt: { value: 1 }, // how much the sun (or moon) lights things
  uSunTint: { value: new THREE.Vector3(1, 1, 1) },
  uShadeTint: { value: new THREE.Vector3(1, 1, 1) },
  uSkyAmt: { value: 1 },
  uShadowMap: { value: null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
  uShadowTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },
  uShadowSoft: { value: 1.6 },
  uShadowSoftPx: { value: 5.5 }, // soft-shadow kernel radius in art pixels (penumbra band about 9 px)
  uLightPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, -999, 0, 1)) },
  uLightCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
  uLightCount: { value: 0 },
  uLamps: { value: 0 }, // 0 day .. 1 night (windows and lanterns)
  uSnow: { value: 0 }, // snow cover on top surfaces
  uNight: { value: 0 }, // 0 day .. 1 night by the clock (env; a stormy afternoon is not night)
  // snow at night (round F): x tones lower, y share of the surface's world mottle kept, z share of the speckle
  // siblings' strength kept, w a further dimming (lamp pools keep their tones)
  uSnowNight: { value: new THREE.Vector4(1.5, 0.3, 0.7, 0.88) },
  uWet: { value: 0 },
  uRain: { value: 0 },
  uWeatherDark: { value: 1 }, // the weather's darkening of the light: 1 clear, 0.92 cloudy / fog / snow, 0.8 rain, 0.66 storm (env; at night half as much)
  uWeatherGrey: { value: 0 }, // the weather's greying of the light: 0 clear, 0.25 cloudy, 0.4-0.45 snow / fog, 0.55 rain, 0.7 storm (env)
  uWind: { value: new THREE.Vector4(0.8, 0.6, 0.35, 0) }, // xy direction, z strength, w gust phase
  uPPU: { value: 20 }, // art pixels per world unit (zoom)
  uPixOrigin: { value: new THREE.Vector2() }, // integer pixel offset, keeps dither and grain locked to the world
  uCloudShadow: { value: 0.35 },
  uCloudOffset: { value: new THREE.Vector2() },
  uCloudScale: { value: 0.022 },
  uCamDir: { value: new THREE.Vector3(0, -0.5, -0.86) }, // direction the camera looks
  // lamp pools on the ground reach this much further along the view's depth (round E): the 30 degree tilt squashes a
  // round pool into a flat 2:1 ellipse on screen, while the references' lamp fields read round (1 = off)
  uLampStretch: { value: 1.3 },
};

const COMMON = /* glsl */ `
uniform float uTime;
uniform float uPass;
uniform vec4 uWind;
uniform float uPPU;
float iHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float iHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float iNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(iHash3(i), iHash3(i + vec3(1, 0, 0)), f.x), mix(iHash3(i + vec3(0, 1, 0)), iHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(iHash3(i + vec3(0, 0, 1)), iHash3(i + vec3(1, 0, 1)), f.x), mix(iHash3(i + vec3(0, 1, 1)), iHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float iNoise2(vec2 p) { return iNoise(vec3(p, 0.5)); }
float iFbm(vec2 p) { return iNoise2(p) * 0.55 + iNoise2(p * 2.07 + 3.1) * 0.3 + iNoise2(p * 4.3 + 7.7) * 0.15; }
`;

const VERT = /* glsl */ `
${COMMON}
uniform float uWindAmt;
uniform float uWindHeight;
uniform float uWindFlutter;
out vec3 vWorld;
out vec3 vNormalW;
out vec3 vLocal;
out vec3 vLocalN;
out vec2 vUv;
out vec3 vVar;
#ifdef ISLE_SPLAT
in vec4 aSplat;
out vec4 vSplat;
#endif
#ifdef ISLE_SPLAT2
in vec4 aSplat2;
out vec4 vSplat2;
#endif
#ifdef ISLE_WATER
in float aDepth;
in vec2 aFlow;
out float vDepth;
out vec2 vFlow;
#endif

void main() {
  vec3 pos = position;
  vec3 nrm = normal;
  vLocal = pos;
  vLocalN = nrm;
  vUv = uv;
  vec4 wp = vec4(pos, 1.0);
  vec3 root = vec3(0.0);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  nrm = mat3(instanceMatrix) * nrm;
  root = instanceMatrix[3].xyz;
#endif
  root = (modelMatrix * vec4(root, 1.0)).xyz;
  wp = modelMatrix * wp;
  vec3 nW = normalize(mat3(modelMatrix) * nrm);
#ifdef ISLE_WIND
  {
    float h = clamp((wp.y - root.y) / uWindHeight, 0.0, 1.5);
    float ph = dot(root.xz, vec2(0.37, 0.61));
    float gust = 0.55 + 0.45 * sin(uTime * 0.63 + ph * 0.11) * sin(uTime * 0.27 + ph * 0.047 + 1.3);
    float wave = sin(uTime * 1.9 + ph) * 0.55 + sin(uTime * 3.3 + ph * 1.7) * 0.25;
    float flutter = sin(uTime * 9.0 + dot(wp.xyz, vec3(3.1, 2.3, 2.7))) * uWindFlutter;
    float bend = uWindAmt * h * h * uWind.z * (gust + wave * 0.4) + flutter * h * uWind.z;
    wp.xz += normalize(uWind.xy + 1e-4) * bend;
    wp.y -= abs(bend) * 0.2 * h;
  }
#endif
  vWorld = wp.xyz;
  vNormalW = nW;
  vVar = vec3(0.5, 0.0, 0.0);
#ifdef USE_COLOR
  vVar = color.rgb;
#endif
#ifdef USE_INSTANCING_COLOR
  // per-instance variation adds to per-vertex variation
  vVar.x += instanceColor.x - 0.5;
  vVar.y = max(vVar.y, instanceColor.y);
  vVar.z = max(vVar.z, instanceColor.z);
#endif
#ifdef ISLE_SPLAT
  vSplat = aSplat;
#endif
#ifdef ISLE_SPLAT2
  vSplat2 = aSplat2;
#endif
#ifdef ISLE_WATER
  vDepth = aDepth;
  vFlow = aFlow;
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
${COMMON}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;

uniform sampler2D uPalette;
uniform float uSeason;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform vec3 uSunTint;
uniform vec3 uShadeTint;
uniform float uSkyAmt;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec2 uShadowTexel;
uniform float uShadowSoft;
uniform float uShadowSoftPx;
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec4 uLightCol[${MAX_LIGHTS}];
uniform int uLightCount;
uniform float uLamps;
uniform float uSnow;
uniform float uNight;
uniform vec4 uSnowNight;
uniform float uWet;
uniform float uRain;
uniform vec2 uPixOrigin;
uniform float uCloudShadow;
uniform vec2 uCloudOffset;
uniform float uCloudScale;
uniform vec3 uCamDir;
uniform float uLampStretch;

uniform float uRamp;
uniform float uRamp2;
uniform float uTones;
uniform float uTones2;
uniform float uLift;
uniform float uSunK;
uniform float uSkyK;
uniform float uWrap;
uniform float uGrain;
uniform float uMottle;
uniform float uMottleScale;
uniform float uDitherW;
#ifdef ISLE_DNOISE
uniform float uDitherNoise;
#endif
uniform float uOutlineW;
uniform vec3 uEmissive;
uniform float uEmissiveDay;
uniform float uEmissiveNight;
uniform float uGlow;
uniform float uSnowAffect;
uniform float uWetAffect;
uniform float uLeafCut;
uniform float uPattern;
uniform vec2 uPatternSize;
uniform float uPatternAmt;
uniform float uShadowRecv;
uniform float uLampK;
#ifdef ISLE_SPECK
uniform float uSpeckle;
// speckle poles: luminance-normalised linear colours the siblings lean towards (same value, other hue)
const vec3 SP_LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 SP_KHAKI = vec3(1.117, 1.008, 0.570); // khaki, sRGB #a39c78 (warm pole for greens, greys, creams)
const vec3 SP_TAN = vec3(1.555, 0.896, 0.390); // tan, sRGB #ab855a (warm pole for terracotta, wood, soil)
const vec3 SP_COOL = vec3(0.671, 1.081, 1.165); // teal grey, sRGB #7f9ea3
const vec3 SP_LILAC = vec3(1.025, 0.963, 1.297); // pale lilac, sRGB #b4afc8 (cool pole on snow)
// cheap 2D value noise for the speckle field (4 hashes)
float spNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iHash(i), iHash(i + vec2(1.0, 0.0)), f.x), mix(iHash(i + vec2(0.0, 1.0)), iHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
#endif
#ifdef ISLE_SPLAT
uniform vec4 uSplatRamps;
uniform vec4 uSplatTones;
in vec4 vSplat;
#endif
#ifdef ISLE_SPLAT2
uniform vec4 uSplatRamps2;
uniform vec4 uSplatTones2;
in vec4 vSplat2;
#endif
#ifdef ISLE_SPLATJIT
uniform float uSplatDither;
uniform float uSplatRag;
uniform float uSplatRagScale;
#endif
#ifdef ISLE_WATER
uniform float uDeepAt;
uniform float uFlowSpeed;
in float vDepth;
in vec2 vFlow;
#endif

in vec3 vWorld;
in vec3 vNormalW;
in vec3 vLocal;
in vec3 vLocalN;
in vec2 vUv;
in vec3 vVar;

float bayer4(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}

vec3 pal(float r, float tone, float season) {
  return texelFetch(uPalette, ivec2(int(tone), int(r) * 4 + int(season)), 0).rgb;
}

const vec2 POISSON[12] = vec2[12](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));

// Soft cast shadows: the 12 taps spread over a disc of uShadowSoftPx art pixels (so the penumbra is the same
// width on screen at every zoom), never narrower than the old uShadowSoft texels. n = normal for the offset,
// ng = the surface's own plane: each tap compares against that plane's depth at the tap (receiver-plane bias),
// so a wide kernel doesn't shade its own ground at low sun. Returns the lit fraction.
float shadowAt(vec3 wp, vec3 n, vec3 ng) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp + n * 0.06, 1.0);
  vec3 s = sc.xyz / sc.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  // rows of the orthographic shadow matrix: uv axes (a = uv per metre) and depth (b = depth per metre)
  vec3 r0 = vec3(uShadowMatrix[0][0], uShadowMatrix[1][0], uShadowMatrix[2][0]);
  vec3 r1 = vec3(uShadowMatrix[0][1], uShadowMatrix[1][1], uShadowMatrix[2][1]);
  vec3 r2 = vec3(uShadowMatrix[0][2], uShadowMatrix[1][2], uShadowMatrix[2][2]);
  float ia = inversesqrt(dot(r0, r0));
  float b = length(r2);
  float rad = max(uShadowSoftPx / (uPPU * ia), uShadowTexel.x * uShadowSoft);
  // depth slope of the receiving plane (metres of depth per metre across), capped for faces within 5 degrees of
  // the light direction (grazing walls and low-sun ground keep the right slope, so they don't speckle themselves)
  float ndl = max(-dot(ng, r2) / b, 0.08);
  vec2 gm = vec2(dot(ng, r0), dot(ng, r1)) * ia / ndl;
  gm *= min(1.0, 12.0 / max(length(gm), 1e-4));
  vec2 g = gm * b * ia;
  float bias = 0.0009;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 o = POISSON[i] * rad;
    sum += step(s.z + dot(g, o) - bias, texture(uShadowMap, s.xy + o).r);
  }
  return sum / 12.0;
}

// texture patterns in object space, metres; return a light offset in tones
float pattern(vec2 p, float kind) {
  float px = 1.0 / uPPU; // one art pixel in metres
  vec2 sz = uPatternSize;
  if (kind < 0.5) return 0.0;
  if (kind < 1.5) {
    // planks: horizontal boards, staggered seams, a dark line between boards
    float row = floor(p.y / sz.y);
    float fy = p.y - row * sz.y;
    float len = sz.x * (0.7 + 0.6 * iHash(vec2(row, 3.0)));
    float off = iHash(vec2(row, 7.0)) * len;
    float col = floor((p.x + off) / len);
    float fx = p.x + off - col * len;
    float seam = step(fy, px * 0.9) + step(fx, px * 0.9) * 0.8;
    float v = (iHash(vec2(row, col)) - 0.5) * 0.9;
    return v - seam * 1.6;
  }
  if (kind < 2.5) {
    // tiles / shingles: staggered rows, overlap shadow under each row, per-tile variation
    float row = floor(p.y / sz.y);
    float fy = p.y - row * sz.y;
    float off = mod(row, 2.0) * 0.5 * sz.x;
    float col = floor((p.x + off) / sz.x);
    float fx = p.x + off - col * sz.x;
    float h = iHash(vec2(row * 1.7, col));
    float under = step(fy, px * 1.2);
    float gap = step(fx, px * 0.8) * 0.6;
    float blot = iFbm(p * 0.9) - 0.5;
    return (h - 0.5) * 1.1 + blot * 1.4 - under * 1.4 - gap;
  }
  if (kind < 3.5) {
    // stones (rough voronoi): cells with dark mortar
    vec2 g = p / sz.x;
    vec2 i0 = floor(g);
    float d1 = 9.0, d2 = 9.0; vec2 best = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i0 + vec2(x, y);
      vec2 o = c + vec2(iHash(c), iHash(c + 17.3)) * 0.8 + 0.1;
      float d = length(g - o);
      if (d < d1) { d2 = d1; d1 = d; best = c; } else if (d < d2) { d2 = d; }
    }
    float edge = (d2 - d1) * sz.x * uPPU; // pixels to the cell border
    float mortar = 1.0 - step(1.1, edge);
    return (iHash(best) - 0.5) * 1.3 - mortar * 1.8 + (1.0 - smoothstep(0.0, 4.0, edge)) * -0.3;
  }
  if (kind < 4.5) {
    // log rows: rounded horizontal logs, light on top, dark underneath
    float row = floor(p.y / sz.y);
    float fy = (p.y - row * sz.y) / sz.y;
    float round_ = sin(fy * 3.14159);
    float gap = step(fy * sz.y, px * 1.1);
    return (round_ - 0.6) * 1.4 + (fy - 0.5) * 0.8 - gap * 1.6 + (iHash(vec2(row, floor(p.x / 0.7))) - 0.5) * 0.5;
  }
  if (kind < 5.5) {
    // thatch / straw / bark: vertical streaks
    float s = iNoise(vec3(p.x * 9.0 / sz.x, p.y * 1.3 / sz.y, 0.0));
    float s2 = iHash(vec2(floor(p.x * uPPU), floor(p.y * uPPU * 0.25)));
    return (s - 0.5) * 1.6 + (s2 - 0.5) * 0.8;
  }
  if (kind < 6.5) {
    // bricks
    float row = floor(p.y / sz.y);
    float fy = p.y - row * sz.y;
    float off = mod(row, 2.0) * 0.5 * sz.x;
    float col = floor((p.x + off) / sz.x);
    float fx = p.x + off - col * sz.x;
    float m = max(step(fy, px), step(fx, px));
    return (iHash(vec2(row, col)) - 0.5) * 0.9 - m * 1.7;
  }
  if (kind < 7.5) {
    // blocks: coarse cells, each its own tone, rows shifted (blocky dither of soil and stone cross-sections);
    // a few cells carry a one-pixel crack along their top
    vec2 g = p / sz;
    float row = floor(g.y);
    vec2 c = vec2(floor(g.x + iHash(vec2(row, 2.0)) * 7.0), row);
    float h = iHash(c * 1.37 + 5.1);
    float h2 = iHash(c * 2.11 + 9.7);
    float fy = (row + 1.0 - g.y) * sz.y * uPPU;
    return (h - 0.5) * 1.25 - step(fy, 1.0) * step(0.8, h2) * 1.1;
  }
  return 0.0;
}

#ifdef ISLE_CELLS
// leaf cells (option leafCells): the canopy surface is split into world-space cells (3D Voronoi, one cell =
// one leaf cluster); each cell is shaded as a small dome (lit top, dark underside) with a dark crescent along
// its lower rim, some cells use ramp2, and in spring some carry blossom pixels.
uniform float uCellSize;
uniform float uCellTilt;
uniform float uCellLine;
uniform float uCellVar;
uniform float uCellMix;
uniform float uCellCut;
uniform float uCellBloom;
uniform float uBloomRamp;
uniform float uCellCapLift;
uniform float uCellCapTop;
uniform float uCellMass;
uniform float uCellLime;
vec3 fcHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// nearest two feature points of a jittered 3D grid: x = d1, y = d2, z/w = cell hashes; off = p - centre
vec4 fcVoronoi(vec3 p, out vec3 off) {
  vec3 i0 = floor(p);
  vec3 f = p - i0;
  float d1 = 9.0, d2 = 9.0;
  vec3 best = vec3(0.0), bo = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(float(x), float(y), float(z));
    vec3 o = c + fcHash3(i0 + c) * 0.8 + 0.1 - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; d1 = d; best = i0 + c; bo = o; }
    else if (d < d2) { d2 = d; }
  }
  off = -bo;
  vec3 h = fcHash3(best + 7.31);
  return vec4(sqrt(d1), sqrt(d2), h.x, h.y);
}
#endif

void main() {
  vec3 N = normalize(vNormalW);
#ifdef ISLE_FLAT
  {
    vec3 fn = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    N = dot(fn, uCamDir) > 0.0 ? -fn : fn;
  }
#endif
#ifdef ISLE_DOUBLE
  if (!gl_FrontFacing) N = -N;
#endif
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  vec3 NG = N; // the surface's own normal (leaf cells tilt N below)

#ifdef ISLE_LEAF
  {
    // ragged leafy rims: drop pixels near the silhouette, more where the noise says so
    vec3 V = uPass > 0.5 ? -uSunDir : uCamDir;
    float facing = abs(dot(N, V));
    float h = uPass > 0.5 ? iHash3(floor(vWorld * 7.0)) : iHash(vec2(pix) + 0.5);
    float clump = iNoise(vWorld * 3.1);
    if (facing < uLeafCut * (0.45 + 0.9 * h) * (0.6 + 0.8 * clump)) discard;
  }
#endif
  if (uPass > 0.5) {
    oColor = vec4(0.0);
    oNormal = vec4(0.0);
    return;
  }

#ifdef ISLE_CELLS
  // ---- leaf cells ----
  vec3 N0 = N;
  float cellLv = 0.0;
  float cellAlt = 0.0;
  float cellBloom = 0.0;
  float cellCap = 0.0;
  float cellUp = 0.0;
  float cellShade = 0.0;
  float cellKeep = 0.0;
  float cellPocket = 0.0;
  {
    vec3 off;
    // cells about as tall as wide on screen (the 30 degree view squashes the crown's top faces), on a cell grid
    // turned off the world axes so the clusters never line up in rows along the crown
    vec3 cs = vec3(1.2, 1.05, 1.2) * uCellSize;
    const mat3 CELL_R = mat3(0.866, 0.2115, -0.453, 0.0, 0.906, 0.423, 0.5, -0.366, 0.785);
    vec4 cv = fcVoronoi(CELL_R * (vWorld / cs), off);
    off = (transpose(CELL_R) * off) * (cs / uCellSize);
    vec3 T = off - N * dot(off, N);
    float tl = length(T);
    // flat-topped clusters: the middle of a cell keeps the crown's normal, its rim rolls off
    N = normalize(N + T * uCellTilt * smoothstep(0.2, 0.65, tl));
    float edgePx = (cv.y - cv.x) * 0.5 * uCellSize * uPPU;
    // leafy rims at close zoom (round F): from about ppu 15 the edge of each cluster's gap turns ragged, 1-2 px leaf
    // tips from world-locked noise plus 2x2-pixel notches (edgeR, the gap only); below it nothing changes
    float rag = smoothstep(14.5, 17.5, uPPU);
    float leafN = 0.0;
    float edgeR = edgePx;
    if (rag > 0.0) {
      leafN = iNoise(vWorld * 7.0) - 0.5;
      edgeR += (leafN * 3.5 + (iHash(vec2(pix >> 1) * 0.83 + 1.7) - 0.5) * 2.5) * rag;
    }
    // "lower" = towards the bottom of the screen and away from the light (the light comes from the upper left)
    vec3 camR = normalize(cross(uCamDir, vec3(0.0, 1.0, 0.0)));
    vec3 scrDown = -cross(camR, uCamDir);
    vec3 dn = normalize(scrDown - uSunDir * 0.35);
    // cut: whole clusters near the silhouette drop out, so the crown's edge scallops at the cluster scale
    // (main pass only; the shadow keeps the full shape)
    if (uCellCut > 0.0 && abs(dot(N0, uCamDir)) < uCellCut * (0.4 + 0.8 * fract(cv.z * 3.17))) discard;
    float along = dot(T, dn);
    float side = along / max(tl, 1e-4);
    float lower = smoothstep(-0.05, 0.45, side) * smoothstep(0.05, 0.25, tl);
    // a gap along the lower rim of each cluster only (no hairline on top), 1-3 px, some clusters deeper
    // the crown's own light sets the gap: about one tone on the sunny half, two on the shade half, where the
    // gaps also widen into dark pockets under the clusters
    float massL = smoothstep(0.5, 0.85, dot(N0, uSunDir) * 0.5 + 0.5);
    float lineK = 0.5 + fract(cv.z * 7.13);
    // the sunny half keeps a real gap too, 2-5 px wide; the shade half's gaps are deeper and widen into dark
    // pockets. Round D: by day the crown is khaki caps over dark gaps (the reference's): the sunny half's gap
    // drops about two tones under its cap, the shade half's about three, and the edge is crisp (one pixel of
    // dither, not a ramp of mid greens). dayK fades this out at night, which keeps round C's matched night crowns.
    float dayK = smoothstep(0.36, 0.8, uSunAmt);
    // the crown's upward faces are foreshortened by the 30 degree view, so their gaps get wider in the world
    float upW = mix(1.0, 1.0 + 0.6 * dayK, smoothstep(0.4, 0.95, N0.y));
    // mass (round E): by day the crown is lit as one mass, like the reference's. Its lower third and the side turned
    // from the light sit in the crown's own shade (shadeK): there the gaps widen and deepen into dark pockets and the
    // caps compress towards mid green (after the light level, below), while the sunny half keeps khaki caps over
    // narrower gaps. 0 (pines) keeps round D's shading. Round F: the lower part is measured by the vertex's height in
    // the whole crown (flora writes it to vVar.z; 0 = none), so the crown's bottom sits in shade right across, sunny
    // side included, instead of following each cluster's own dome.
    float crownH = vVar.z > 0.05 ? (vVar.z - 0.55) / 0.45 : 1.0;
    float lowShade = max(smoothstep(0.75, 0.4, N0.y), smoothstep(0.55, 0.15, crownH));
    float sideShade = 1.0 - smoothstep(0.1, 0.55, dot(N0, uSunDir));
    float shadeK = uCellMass * dayK * max(lowShade, sideShade);
    // the dark pockets gather in the crown's lower part, less on its far side (the reference's crowns darken from the
    // bottom up more than from the side)
    float pocketK = uCellMass * dayK * mix(lowShade, max(lowShade, sideShade), 0.15);
    cellShade = shadeK;
    float w = (1.0 + 2.0 * lineK) * lower * mix(1.8, mix(1.3, mix(0.95, 0.7, uCellMass), dayK), massL) * upW * (1.0 + 0.8 * shadeK);
    float rim = (1.0 - smoothstep(mix(w * 0.6, w - 0.5, dayK), w + mix(0.6, 0.5, dayK), edgeR)) * step(0.05, lower);
    // (round F: by day the gaps on the sunny, unshaded part of the crown are a quarter shallower, so it reads lighter)
    cellLv = -rim * uCellLine * (1.0 + 0.4 * shadeK) * mix(1.0 + 0.3 * dayK, (0.62 + 0.2 * dayK) * mix(1.0, 0.75, dayK * (1.0 - shadeK)), massL) * (0.35 + 0.65 * lower) + (cv.w - 0.5) * uCellVar;
    // and at close zoom a few darker leaf flecks break up the big flat caps
    if (rag > 0.0) cellLv -= step(iHash3(floor(vWorld * 11.0)), 0.025 * rag) * step(2.5, edgePx) * (1.0 - rim) * uCellLine * mix(1.2, 0.75, massL);
    // on the shade half the lower part of each cluster turns from the light a little more (by day more again:
    // the dark pockets under the clusters)
    cellLv -= lower * (1.0 - rim) * (0.06 + 0.08 * dayK) * (1.0 - massL);
    // by day each cluster lifts towards the khaki cap tone, most on its upper, light-facing part, on the sunny half
    // only (round E: the shade half no longer lifts), so caps sit right over their gaps with few mid greens
    cellLv += (1.0 - rim) * (1.0 - 0.6 * lower) * massL * dayK * uCellCapLift;
    // the crown's underside and lower third sit in its own shade
    cellLv -= smoothstep(0.05, -0.6, N0.y) * 0.12 + shadeK * 0.05 * (1.0 - rim);
    cellAlt = step(cv.z, uCellMix);
    // lime on the sunny half: the lit flanks of most clusters, beside the khaki cap and clear of the gap (the
    // reference's lime flecks at cap edges); spring and summer only, it fades out cluster by cluster as autumn
    // comes (autumn crowns keep their own olive share). None in the crown's own shade.
    float limeK = uCellLime * (1.0 - smoothstep(1.2, 1.8, mod(uSeason, 4.0)));
    float flank = step(-0.55, side) * step(side, 0.35) * step(0.28, tl) * step(1.0, edgePx);
    float limeB = flank * step(rim, 0.3) * step(0.5, massL) * step(fract(cv.z * 3.71), limeK) * step(shadeK, 0.5);
    cellAlt = max(cellAlt, limeB);
    cellLv += limeB * 0.16; // the flank catches the light: bright lime at the cap's value, not mid green
    // the lit cap: the part of each cluster facing the light, on the sunny part of the crown only
    // (sparse highlight dots on its top tone, below)
    cellCap = step(0.4, -side) * step(0.25, tl) * (1.0 - rim) * step(0.65, massL);
    // the upper half of about a third of the clusters on the sunny half: the brightest caps, where capTop's highlight
    // goes (round E: only these, the reference's few pale caps; round F: none in the crown's own shade)
    cellUp = step(side, 0.15) * (1.0 - rim) * step(0.55, massL) * step(fract(cv.z * 5.37), 0.35) * step(shadeK, 0.5);
    // round F: a few clusters in the crown's own shade keep a lit cap (the reference's odd pale cap among the dark
    // pockets): their upper part lifts and skips the shade's compression
    float keepM = step(fract(cv.z * 4.19), 0.2) * step(side, -0.35);
    cellKeep = uCellMass * shadeK * keepM * (1.0 - rim);
    cellLv += cellKeep * 0.2;
    // and only the top of each other cluster there keeps a mid-green cap: its middle and lower part sink into the
    // dark pocket (the reference's small caps on a dark field; applied after the compression, below)
    cellPocket = pocketK * (1.0 - rim) * smoothstep(-0.55, -0.05, side) * smoothstep(0.05, 0.2, tl) * (1.0 - keepM);
    // spring blossom (round F): small 2-4 px clumps, picked on a 2x2 art-pixel grid, on the upper, light-facing part
    // of a share of the clusters (uCellBloom), so they read as blossom rather than 1 px static: a lit tone on top, a
    // shade tone under it (cellBloom 2 = lit, 1 = shade; the colour goes on below, a step lower where the crown is in
    // shade)
    if (uCellBloom > 0.0) {
      vec2 bq = vec2(pix >> 1);
      float hb = iHash(bq * 0.7071 + 3.17);
      float hs = fract(hb * 7.31 + cv.w);
      bool bTop = (pix.y & 1) == 1;
      bool bLeft = (pix.x & 1) == 0;
      float on = step(fract(cv.z * 13.71), uCellBloom) * step(along, 0.0) * step(-0.5, along) * step(0.75, edgePx) * step(rim, 0.05) * step(hb, 0.65);
      // shapes: a lit pair, a lit pair over one shade pixel, a full 2x2 (lit over shade), a lit-over-shade column
      float bp = hs < 0.2 ? (bTop ? 2.0 : 0.0)
               : hs < 0.45 ? (bTop ? 2.0 : (bLeft == (hs < 0.32) ? 1.0 : 0.0))
               : hs < 0.65 ? (bTop ? 2.0 : 1.0)
               : ((bLeft == (hs < 0.82)) ? (bTop ? 2.0 : 1.0) : 0.0);
      cellBloom = on * bp;
    }
  }
#endif

  // ---- light level, in [0, 1] ----
  float ndl = dot(N, uSunDir);
  float diff = clamp((ndl + uWrap) / (1.0 + uWrap), 0.0, 1.0);
  // cast shadows: a soft kernel, then three levels (shaded, half, lit) with an ordered dither across the soft band,
  // so a penumbra is a band of checker-dithered steps in the surface's own tones and the light tint dithers with it
  float shF = ndl + uWrap > 0.0 ? shadowAt(vWorld, N, NG) : 1.0; // faces turned from the light skip the taps
  float sh = mix(1.0, floor(smoothstep(0.1, 0.9, shF) * 2.0 + bayer4(pix + ivec2(3, 1))) * 0.5, uShadowRecv);
  // drifting cloud shadows
  float cl = iFbm(vWorld.xz * uCloudScale + uCloudOffset);
  float cloudK = 1.0 - uCloudShadow * smoothstep(0.52, 0.62, cl);
  sh *= cloudK;
  float sun = diff * sh * uSunAmt;
  float sky = (0.5 + 0.5 * N.y) * uSkyAmt;
  float lv = 0.16 + uSkyK * sky + uSunK * sun + uLift + (vVar.x - 0.5);
#ifdef ISLE_CELLS
  lv += cellLv;
  // mass (round E): in the crown's own shade the bright caps compress (dark ones keep their level); round F: towards
  // the grey-green tone 2 (the reference's #364c36 mid greens in shade, not tone 3's yellow-green), except the few
  // caps that stay lit, and the body of each cluster below its cap sinks into the dark pocket (cellPocket)
  lv -= cellShade * (1.0 - cellKeep) * max(0.0, lv - 0.36) * 0.85 + cellPocket * 0.3;
#endif

  // point lights: lanterns, windows, fire, fireflies. On the ground (upward faces) the falloff counts the offset along
  // the view's depth only 1 / uLampStretch as much (round E), so a pool reaches further towards and away from the
  // camera and reads round on screen like the references' broad lamp fields, not as a flat ellipse. Walls are as
  // before. Outside a light's reach no square root is taken.
  vec3 lampCol = vec3(0.0);
  float lampI = 0.0;
  vec2 camF = normalize(uCamDir.xz + vec2(1e-5, 0.0));
  float lampSq = smoothstep(0.55, 0.85, N.y) * (1.0 - 1.0 / (uLampStretch * uLampStretch));
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i].xyz - vWorld;
    float r = uLightPos[i].w;
    float dd = dot(L, L);
    float ad = dot(L.xz, camF);
    float de2 = dd - ad * ad * lampSq;
    if (de2 < r * r) {
      float att = 1.0 - sqrt(de2) / r;
      att *= att;
      float d = sqrt(dd);
      float nl = clamp(dot(N, L / max(d, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
      float k = att * nl * uLightCol[i].w;
      lampCol += uLightCol[i].rgb * k;
      lampI += k;
    }
  }
  lampI *= uLampK;
  float lampQ = floor(clamp(lampI, 0.0, 1.5) * 4.0 + bayer4(pix + 2)) / 4.0; // banded, dithered pools

  // ---- texture: per-pixel grain, world patches, patterns ----
  float grain = iHash(vec2(pix) * 1.0001 + 0.37) - 0.5;
  float mott = uMottle > 0.0 ? iFbm(vWorld.xz * uMottleScale + vWorld.y * uMottleScale * 0.7) - 0.5 : 0.0;
  float pat = 0.0;
#ifdef ISLE_PATTERN
  {
    vec3 an = abs(vLocalN);
    vec2 pp = an.y > max(an.x, an.z) ? vLocal.xz : (an.x > an.z ? vLocal.zy : vLocal.xy);
    pat = pattern(pp, uPattern) * uPatternAmt;
  }
#endif

  // ---- which ramp ----
  float rampI = uRamp;
  float tones = uTones;
#ifdef ISLE_SPLAT
  {
    float jn = iFbm(vWorld.xz * 0.45) - 0.5;
    float jb = bayer4(pix + 1) - 0.5;
    vec4 w = vSplat + vec4(jn, -jn * 0.7, jn * 0.5, -jn * 0.3) * 0.35 + jb * 0.12;
#ifdef ISLE_SPLATJIT
    // per-layer ordered dither and ragged world noise, so layer borders break up into dithered clumps
    vec3 rp = vWorld * uSplatRagScale;
    w += (vec4(bayer4(pix + ivec2(1, 0)), bayer4(pix + ivec2(2, 3)), bayer4(pix + ivec2(3, 1)), bayer4(pix + ivec2(0, 2))) - 0.5) * uSplatDither;
    w += (vec4(iNoise(rp), iNoise(rp + 17.1), iNoise(rp + 31.7), iNoise(rp + 47.3)) - 0.5) * uSplatRag;
#endif
    rampI = uSplatRamps.x; tones = uSplatTones.x; float m = w.x;
    if (w.y > m) { m = w.y; rampI = uSplatRamps.y; tones = uSplatTones.y; }
    if (w.z > m) { m = w.z; rampI = uSplatRamps.z; tones = uSplatTones.z; }
    if (w.w > m) { m = w.w; rampI = uSplatRamps.w; tones = uSplatTones.w; }
#ifdef ISLE_SPLAT2
    {
      // second set of four layers (aSplat2), same rules
      vec4 w2 = vSplat2 + vec4(-jn * 0.5, jn * 0.6, -jn * 0.4, jn * 0.8) * 0.35 + jb * 0.12;
#ifdef ISLE_SPLATJIT
      w2 += (vec4(bayer4(pix + ivec2(1, 3)), bayer4(pix + ivec2(3, 2)), bayer4(pix + ivec2(2, 0)), bayer4(pix + ivec2(0, 1))) - 0.5) * uSplatDither;
      w2 += (vec4(iNoise(rp + 61.3), iNoise(rp + 73.9), iNoise(rp + 89.1), iNoise(rp + 97.7)) - 0.5) * uSplatRag;
#endif
      if (w2.x > m) { m = w2.x; rampI = uSplatRamps2.x; tones = uSplatTones2.x; }
      if (w2.y > m) { m = w2.y; rampI = uSplatRamps2.y; tones = uSplatTones2.y; }
      if (w2.z > m) { m = w2.z; rampI = uSplatRamps2.z; tones = uSplatTones2.z; }
      if (w2.w > m) { m = w2.w; rampI = uSplatRamps2.w; tones = uSplatTones2.w; }
    }
#endif
  }
#else
  if (vVar.y > 0.001) {
    float jn = iFbm(vWorld.xz * 0.7 + 11.0);
    if (vVar.y + (jn - 0.5) * 0.3 + (bayer4(pix) - 0.5) * 0.1 > 0.5) { rampI = uRamp2; tones = uTones2; }
  }
#endif
#ifdef ISLE_CELLS
  if (cellAlt > 0.5) { rampI = uRamp2; tones = uTones2; }
#endif

  // water: depth sets the tone, flowing ripples, foam on the shore
  float foam = 0.0;
#ifdef ISLE_WATER
  {
    float dk = clamp(vDepth / uDeepAt, 0.0, 1.0);
    lv = 0.92 - dk * 0.62 + (sun - 0.5 * uSunAmt) * 0.25;
    vec2 fl = vFlow;
    float sp = length(fl);
    vec2 dir = sp > 1e-3 ? fl / sp : vec2(1.0, 0.0);
    vec2 q = vec2(dot(vWorld.xz, dir), dot(vWorld.xz, vec2(-dir.y, dir.x)));
    float ripple = iNoise(vec3(q.x * 1.3 - uTime * (0.35 + sp * uFlowSpeed), q.y * 3.2, uTime * 0.15));
    lv += (step(0.68, ripple) * 0.11 - step(ripple, 0.28) * 0.07);
    float shore = 0.14 + 0.05 * sin(uTime * 1.3 + vWorld.x * 1.9 + vWorld.z * 1.4);
    foam = 1.0 - smoothstep(shore * 0.55, shore, vDepth);
    float glint = step(0.996, iHash(vec2(pix / 2) + floor(uTime * 3.0))) * sun;
    lv += glint * 0.6;
    // rain rings
    vec2 cell = floor(vWorld.xz * 1.7);
    vec2 loc = fract(vWorld.xz * 1.7) - 0.5;
    float sd = iHash(cell + 3.1);
    float tt = fract(uTime * 0.9 + sd);
    float rr = abs(length(loc - (vec2(iHash(cell + 5.0), iHash(cell + 8.0)) - 0.5) * 0.4) - tt * 0.42);
    foam = max(foam, (1.0 - smoothstep(0.0, 0.045, rr)) * (1.0 - tt) * step(sd, uRain * 1.1) * uRain);
  }
#endif

  // wet surfaces darken a little
  lv -= uWet * uWetAffect * 0.07;

  float t = clamp(lv, 0.0, 1.0) * (tones - 1.0);
#ifdef ISLE_SPECK
  // the close-tone speckle carries the surface texture, so value grain and mottle are calmer
  float spk = min(uSpeckle, 1.0);
  t += grain * uGrain * (1.0 - 0.45 * spk) + mott * uMottle * (1.0 - 0.3 * spk) + pat + lampQ * 2.4;
#else
  t += grain * uGrain + mott * uMottle + pat + lampQ * 2.4;
#endif
  t = clamp(t, 0.0, tones - 1.0);
  float base = floor(t);
  float f = t - base;
  float fs = smoothstep(0.5 - uDitherW, 0.5 + uDitherW, f);
#ifdef ISLE_DNOISE
  // break the ordered dither's regular grid with world-locked per-pixel noise (organic ground speckle)
  float dth = mix(bayer4(pix), iHash(vec2(pix) * 0.7071 + 13.17), uDitherNoise);
  float tone = min(base + step(dth, fs), tones - 1.0);
#else
  float tone = min(base + step(bayer4(pix), fs), tones - 1.0);
#endif

  // season (fractions spread across the island as patches, so changes sweep in)
  float s0 = floor(mod(uSeason, 4.0));
  float sb = fract(uSeason);
  float season = s0;
  if (sb > 0.001 && sb > iFbm(vWorld.xz * 0.06 + 31.0) * 0.9 + 0.05) season = mod(s0 + 1.0, 4.0);

  vec3 col = pal(rampI, tone, season);
  vec3 spSrc = vec3(rampI, tone, season); // ramp, tone, season of col (the speckle's next tone comes from it)
  float spSnow = 0.0; // snow cover: lilac and cream siblings, evenly spread
#ifdef ISLE_CELLS
  if (uCellCapTop > 0.5) {
    // capTop (round D): the light tops out at the khaki cap tone, so a sunlit crown top never turns into a pale field
    // with a checker. Round E: the top tone shows only on the brightest caps (cellUp), as the reference's pale caps:
    // solid with sparse darker dots at their heart, 25% dots towards their edge; every other cap stays khaki
    if (tone > tones - 2.5) {
      float ct = tones - 2.0;
      if (cellUp > 0.5 && t > tones - 1.7) {
        // (round F: from about ppu 15 the dots go, pixel by pixel: big close-up caps read solid instead of as a checker)
        bool ev = ((pix.x | pix.y) & 1) == 0 && iHash(vec2(pix) * 0.61 + 2.3) >= smoothstep(14.5, 17.5, uPPU);
        ct = t > tones - 1.45 ? (ev ? tones - 2.0 : tones - 1.0) : (ev ? tones - 1.0 : tones - 2.0);
      }
      col = pal(rampI, ct, season);
      spSrc = vec3(rampI, ct, season);
    }
  } else if (cellCap > 0.5 && tone > tones - 2.5 && tone < tones - 1.5 && ((pix.x | pix.y) & 1) == 0) {
    // lit caps: the second-lightest tone gets sparse 25% dots of the top tone (the pale khaki highlight)
    col = pal(rampI, tone + 1.0, season);
    spSrc = vec3(rampI, tone + 1.0, season);
  }
  if (cellBloom > 0.5 && season < 0.5) {
    // spring blossom (round F): two tones of the bloom ramp, one step lower where the crown is in shade
    float bt = cellBloom - 1.0 + step(0.45 * (tones - 1.0), t);
    col = pal(uBloomRamp, bt, 0.0);
    spSrc = vec3(uBloomRamp, bt, 0.0);
  }
#endif

  // snow cover on upward faces
#ifndef ISLE_WATER
  if (uSnow > 0.001 && uSnowAffect > 0.0) {
    float up = smoothstep(0.25, 0.8, N.y);
    float sn2 = iFbm(vWorld.xz * 1.3) * 0.5 + iHash(vec2(pix)) * 0.15;
    if (up * uSnow * uSnowAffect > 0.18 + sn2 * 0.55) {
      // full sun lands on tone 4 (the top tone shows only through the speckle), shaded sides fall to the blue tones.
      // Round F: moonlit snow sat at twice a night's level with camouflage blotches, so at night (uNight) it lands
      // uSnowNight.x tones lower and keeps only uSnowNight.y of the surface's world mottle; lamp pools keep their
      // tones (the drop fades out across a pool's outer ring)
      float mT = mott * uMottle;
#ifdef ISLE_SPECK
      mT *= 1.0 - 0.3 * spk;
#endif
      float tS = t - mT * (1.0 - uSnowNight.y) * uNight;
      float drop = uSnowNight.x * uNight * (1.0 - clamp(lampQ * 2.0, 0.0, 1.0));
      float st = clamp(clamp(tS / max(tones - 1.0, 1.0), 0.0, 1.0) * 5.0 - drop, 0.0, 4.0);
      float sb2 = floor(st);
      // (a narrower dithered seam between snow tones at night: flatter moonlit fields, less checker)
      float seamN = 0.2 - 0.1 * uNight;
      float stone = min(sb2 + step(bayer4(pix), smoothstep(0.5 - seamN, 0.5 + seamN, st - sb2)), 4.0);
      // a further uSnowNight.w dimming at night keeps the moon's shadows (a deeper drop would flatten them on tone 0)
      col = pal(${'SNOW_RAMP'}, stone, season) * mix(1.0, uSnowNight.w, uNight * (1.0 - clamp(lampQ * 2.0, 0.0, 1.0)));
      spSrc = vec3(${'SNOW_RAMP'}, stone, season);
      spSnow = 1.0;
    }
  }
#endif
#ifdef ISLE_WATER
  if (foam > 0.45 + (bayer4(pix) - 0.5) * 0.3) {
    float ft = clamp(1.0 + sun * 2.0 + grain, 0.0, 3.0);
    col = pal(${'FOAM_RAMP'}, floor(ft), season);
  }
#endif

#ifdef ISLE_SPECK
  {
    // close-tone speckle: per art pixel a stable, world-locked pick among siblings of the tone at about its value
    // that differ in hue: teal (cool), olive (warm, greyer, a touch darker), the tone itself, a touch lighter, and
    // a light khaki at the next tone's value (no lift past the top tone). Ragged 1-3 px clumps and checker
    // patches, dark siblings next to dark, light next to light. Lit pixels lean light and warm (about 5% teal, 15% olive, 48% tone, 18% lighter,
    // 14% khaki), shaded ones cool; the material's mottle shifts the mix in big soft patches.
    float litC = diff * mix(1.0, shF, uShadowRecv) * cloudK;
    // a soft field over ~7 px patches, broken into ordered-dither checkers where it crosses a sibling boundary
    float sn = 0.5 + (spNoise(vec2(pix) * 0.15) - 0.5) * 0.8 + (bayer4(pix + ivec2(2, 1)) - 0.5) * 0.34 + (iHash(vec2(pix) * 0.917 + 4.1) - 0.5) * 0.16;
    // Round F, snow at night: the mottle shifts the mix only uSnowNight.y as much, the snow's extra contrast (1.5x by
    // day) goes and the siblings keep uSnowNight.z of their strength, so moonlit snow is calm, not camouflage blotches
    float spNightK = uNight * spSnow;
    sn += (smoothstep(0.1, 0.6, litC) - 0.5) * 0.2 * (1.0 - spSnow) + mott * 0.3 * mix(1.0, uSnowNight.y, spNightK);
    sn = mix(sn, 0.5 + (sn - 0.5) * mix(1.5, 1.0, uNight), spSnow);
    float spS = uSpeckle * mix(1.0, uSnowNight.z, spNightK);
    float y = max(dot(col, SP_LUMA), 1e-5);
    float k = min(spS, 1.0);
    // warm hues (terracotta, wood, soil) lean to tan and barely cool; the rest to khaki; siblings keep most chroma
    float wh = clamp((col.r - col.g) / max(col.r + col.g + col.b, 1e-5) * 3.0, 0.0, 1.0);
    vec3 warm = mix(SP_KHAKI, SP_TAN, wh) * y;
    vec3 chroma = col - vec3(y);
    if (sn < 0.26) col = mix(col, mix(SP_COOL, SP_LILAC, spSnow) * y, (0.32 + 0.4 * spSnow) * spS * (1.0 - 0.75 * wh));
    else if (sn < 0.42) col = (mix(col, warm, 0.4 * spS) + chroma * (0.06 * spS)) * (1.0 - 0.15 * k);
    else if (sn > 0.84) {
      float yn = dot(pal(spSrc.x, min(spSrc.y + 1.0, 7.0), spSrc.z), SP_LUMA);
      col = (mix(col, warm, 0.5 * spS) + chroma * (0.075 * spS)) * (1.0 + (max(yn / y, 1.0) - 1.0) * k);
    } else if (sn > 0.7) col *= 1.0 + 0.12 * k;
  }
#endif

  // light colour: warm sun on lit faces, cooler sky in shade; lamps warm things up at night.
  // The switch sits at 0.15 of full sun: under the camera-relative key light the lit walls people see (facing the
  // screen's lower left) get only 0.2-0.5 of it, and low-sun ground 0.1-0.3, so a higher switch turned them cool.
  float litMask = step(0.15, sun / max(uSunAmt, 1e-3) * step(0.02, uSunAmt));
  vec3 tint = mix(uShadeTint, uSunTint, litMask);
  vec3 lampC = lampI > 1e-4 ? lampCol / max(lampI / uLampK, 1e-4) : vec3(0.0);
  // lamp light goes on after the night tint (round D): the outer rings add the lamp's colour to the moonlit tint as
  // before; on the ground (upward faces) the core band (lampQ over 1: the 1.25 and 1.5 steps) takes one brighter
  // light level and the pixel's own ramp tone flat (no speckle siblings), so a lantern pool's core is one pale lit
  // tone like the references' (#aab359 on the lawn), while walls, the rings and the rest of the frame stay as they were
  float lampCore = clamp((lampQ - 1.0) * 4.0, 0.0, 1.0) * smoothstep(0.55, 0.85, N.y);
#ifndef ISLE_WATER
  if (lampCore > 0.0) col = mix(col, pal(spSrc.x, spSrc.y, spSrc.z), lampCore);
#endif
  col *= tint + lampC * mix(lampQ * 1.35, 2.625, lampCore);

  // emissive (windows, lanterns, embers)
  float em = uEmissiveDay + uEmissiveNight * uLamps;
  col += uEmissive * em;
  float glow = uGlow * em;

#ifdef ISLE_CELLS
  vec3 vn = normalize((viewMatrix * vec4(N0, 0.0)).xyz);
#else
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
#endif
  oColor = vec4(col, glow);
  oNormal = vec4(vn * 0.5 + 0.5, uOutlineW);
}
`;

const PATTERNS = { none: 0, planks: 1, tiles: 2, stones: 3, logs: 4, streaks: 5, bricks: 6, blocks: 7 };

const DEFAULTS = {
  ramp: 'stone',
  ramp2: null,
  lift: 0, // shifts the light level (+ brighter)
  sunK: 0.5, // how much direct sun adds
  skyK: 0.2, // how much the sky dome adds (tops brighter than sides)
  wrap: 0.0, // soft light wrap (foliage)
  grain: 0.55, // per-pixel speckle, in tones
  mottle: 0.0, // world-space patches, in tones
  mottleScale: 0.8,
  ditherW: 0.2, // width of the dithered band between tones (0 = hard bands)
  ditherNoise: 0, // 0 = ordered (Bayer) dither, towards 1 = noise dither (breaks the regular grid)
  speckle: 1, // close-tone hue speckle (0 = off, 1 = the reference look, up to 2 = stronger); off on water
  outline: 1.0, // outline weight in the composite (0 = never outlined)
  emissive: null,
  emissiveDay: 0,
  emissiveNight: 0,
  glow: 0,
  snow: 1, // takes snow
  wet: 1,
  leafCut: 0, // ragged leafy rims (0 = off)
  pattern: 'none',
  patternSize: [0.9, 0.2],
  patternAmt: 1,
  shadowRecv: 1,
  lampK: 1,
  wind: 0, // sway amount
  windHeight: 1, // height over which sway grows
  flutter: 0,
  flat: false, // faceted (face normals)
  doubleSide: false,
  splat: null, // ['grass', 'dirt', 'rock', 'snow'] with an aSplat attribute
  splat2: null, // four more ramps with an aSplat2 attribute (needs splat)
  splatDither: 0, // per-layer ordered dither on splat borders (weight units, 0 = off)
  splatRag: 0, // per-layer ragged world noise on splat borders (weight units, 0 = off)
  splatRagScale: 2.6, // ragged noise frequency (1 / metres)
  water: false,
  deepAt: 1.6,
  flowSpeed: 0.6,
  // leaf-cell canopy shading (foliage): null = off, or { size (m), tilt, line, var, mix, cut, bloom, bloomRamp, capLift, capTop, mass, lime }
  leafCells: null,
};
// capLift: by day the light-facing part of each cluster on the crown's sunny half lifts by this much (light level);
// capTop: 1 = khaki caps over dark gaps, the top tone only on the brightest caps (no pale checker fields);
// mass (round E, 0..1): by day the crown's lower third and the side turned from the light sit in its own shade
// (wider, deeper gaps, caps compressed towards mid green; also narrows the sunny half's gaps). Round F: the lower part
// also comes from the vertex colour's z (the vertex's height in its whole crown, 0.55 + 0.45 h; 0 = none), and a few
// shaded caps stay lit while the rest sink into dark pockets;
// lime: share of clusters with a lime flank on the sunny half (spring and summer)
const CELL_DEFAULTS = { size: 0.42, tilt: 1.6, line: 0.34, var: 0.08, mix: 0.4, cut: 0, bloom: 0, bloomRamp: 'white', capLift: 0, capTop: 0, mass: 0, lime: 0.5 };

const cache = new Map();

/**
 * makeMaterial({ ramp: 'roofTile', pattern: 'tiles', patternSize: [0.32, 0.24], grain: 0.5, ... })
 * Materials with the same options are shared.
 */
export function makeMaterial(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const key = JSON.stringify(o);
  if (cache.has(key)) return cache.get(key);

  const defines = {};
  if (o.wind > 0 || o.flutter > 0) defines.ISLE_WIND = '';
  if (o.leafCut > 0) defines.ISLE_LEAF = '';
  if (o.pattern !== 'none') defines.ISLE_PATTERN = '';
  if (o.flat) defines.ISLE_FLAT = '';
  if (o.doubleSide) defines.ISLE_DOUBLE = '';
  if (o.splat) defines.ISLE_SPLAT = '';
  if (o.splat && o.splat2) defines.ISLE_SPLAT2 = '';
  if (o.splat && (o.splatDither > 0 || o.splatRag > 0)) defines.ISLE_SPLATJIT = '';
  if (o.ditherNoise > 0) defines.ISLE_DNOISE = '';
  if (o.water) defines.ISLE_WATER = '';
  if (o.leafCells) defines.ISLE_CELLS = '';
  if (o.speckle > 0 && !o.water) defines.ISLE_SPECK = '';

  const own = {
    uRamp: { value: ramp(o.ramp) },
    uRamp2: { value: ramp(o.ramp2 || o.ramp) },
    uTones: { value: rampTones(o.ramp) },
    uTones2: { value: rampTones(o.ramp2 || o.ramp) },
    uLift: { value: o.lift },
    uSunK: { value: o.sunK },
    uSkyK: { value: o.skyK },
    uWrap: { value: o.wrap },
    uGrain: { value: o.grain },
    uMottle: { value: o.mottle },
    uMottleScale: { value: o.mottleScale },
    uDitherW: { value: o.ditherW },
    uDitherNoise: { value: o.ditherNoise },
    uSpeckle: { value: o.speckle },
    uOutlineW: { value: o.outline },
    uEmissive: { value: new THREE.Vector3(...(o.emissive || [0, 0, 0])) },
    uEmissiveDay: { value: o.emissiveDay },
    uEmissiveNight: { value: o.emissiveNight },
    uGlow: { value: o.glow },
    uSnowAffect: { value: o.snow },
    uWetAffect: { value: o.wet },
    uLeafCut: { value: o.leafCut },
    uPattern: { value: PATTERNS[o.pattern] ?? 0 },
    uPatternSize: { value: new THREE.Vector2(...o.patternSize) },
    uPatternAmt: { value: o.patternAmt },
    uShadowRecv: { value: o.shadowRecv },
    uLampK: { value: o.lampK },
    uWindAmt: { value: o.wind },
    uWindHeight: { value: o.windHeight },
    uWindFlutter: { value: o.flutter },
    uDeepAt: { value: o.deepAt },
    uFlowSpeed: { value: o.flowSpeed },
  };
  if (o.splat) {
    const s = [...o.splat, o.splat[0], o.splat[0], o.splat[0]].slice(0, 4);
    own.uSplatRamps = { value: new THREE.Vector4(...s.map((n) => ramp(n))) };
    own.uSplatTones = { value: new THREE.Vector4(...s.map((n) => rampTones(n))) };
    if (o.splat2) {
      const s2 = [...o.splat2, o.splat2[0], o.splat2[0], o.splat2[0]].slice(0, 4);
      own.uSplatRamps2 = { value: new THREE.Vector4(...s2.map((n) => ramp(n))) };
      own.uSplatTones2 = { value: new THREE.Vector4(...s2.map((n) => rampTones(n))) };
    }
    own.uSplatDither = { value: o.splatDither };
    own.uSplatRag = { value: o.splatRag };
    own.uSplatRagScale = { value: o.splatRagScale };
  }
  if (o.leafCells) {
    const c = { ...CELL_DEFAULTS, ...o.leafCells };
    own.uCellSize = { value: c.size };
    own.uCellTilt = { value: c.tilt };
    own.uCellLine = { value: c.line };
    own.uCellVar = { value: c.var };
    own.uCellMix = { value: c.mix };
    own.uCellCut = { value: c.cut };
    own.uCellBloom = { value: c.bloom };
    own.uBloomRamp = { value: ramp(c.bloomRamp) };
    own.uCellCapLift = { value: c.capLift };
    own.uCellCapTop = { value: c.capTop };
    own.uCellMass = { value: c.mass };
    own.uCellLime = { value: c.lime };
  }

  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG.replaceAll('SNOW_RAMP', `${ramp('snow')}.0`).replaceAll('FOAM_RAMP', `${ramp('foam')}.0`),
    uniforms: { ...U, ...own },
    defines,
    side: o.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: false,
  });
  m.userData.isle = o;
  cache.set(key, m);
  return m;
}

/** Same as makeMaterial but turns on per-vertex variation (geometry 'color' attribute: x light shift, y ramp2 blend). */
export function makeVaryingMaterial(opts = {}) {
  const m = makeMaterial({ ...opts, __varying: true });
  m.vertexColors = true;
  return m;
}
