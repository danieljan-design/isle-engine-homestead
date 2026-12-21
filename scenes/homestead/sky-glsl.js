import { U } from '../../engine/material.js';

// Shared GLSL and uniform helpers for the sky module's custom shaders (clouds, mist, rainbow, bolt).
// Rules (ARCHITECTURE.md): GLSL3, MRT out (colour + glow, view normal + outline weight), colours from
// ramps, world-locked ordered dither, nothing drawn in the shadow pass.

/** shared uniforms by reference */
export const shared = (...names) => Object.fromEntries(names.map((n) => [n, U[n]]));

export const SKY_GLSL = /* glsl */ `
float skBayer(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
float skHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float skHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skHash3(i), skHash3(i + vec3(1, 0, 0)), f.x), mix(skHash3(i + vec3(0, 1, 0)), skHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(skHash3(i + vec3(0, 0, 1)), skHash3(i + vec3(1, 0, 1)), f.x), mix(skHash3(i + vec3(0, 1, 1)), skHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float skFbm(vec2 p) { return skNoise(vec3(p, 0.5)) * 0.55 + skNoise(vec3(p * 2.07 + 3.1, 1.5)) * 0.3 + skNoise(vec3(p * 4.3 + 7.7, 2.5)) * 0.15; }
vec3 skPal(float r, float tone, int season) {
  return texelFetch(uPalette, ivec2(int(tone), int(r) * 4 + season), 0).rgb;
}
int skSeason() { return int(floor(mod(uSeason + 0.5, 4.0))); }
`;

/** island shadow lookups (declares the shadow uniforms itself) */
export const SKY_SHADOW_GLSL = /* glsl */ `
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec2 uShadowTexel;
const vec2 SK_POISSON[6] = vec2[6](vec2(-0.6, -0.4), vec2(0.7, -0.3), vec2(0.1, 0.8), vec2(-0.3, 0.3), vec2(0.4, 0.4), vec2(0.0, -0.8));
float skShadow(vec3 wp) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp, 1.0);
  vec3 s = sc.xyz / sc.w;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  float sum = 0.0;
  // clouds are soft: a wide footprint and a generous bias (no acne or stripes on the billows)
  for (int i = 0; i < 6; i++) sum += step(s.z - 0.006, texture(uShadowMap, s.xy + SK_POISSON[i] * uShadowTexel * 4.0).r);
  // fade out towards the edge of the shadow map so its border never shows
  float e = min(min(s.x, 1.0 - s.x), min(s.y, 1.0 - s.y));
  return mix(1.0, sum / 6.0, smoothstep(0.0, 0.12, e));
}
`;
