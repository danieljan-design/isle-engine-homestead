// Post passes. The world renders at the art resolution (one texel = one art pixel); these passes add
// the sky, outlines, glow, fog and grade there, then the upscale blows it up with crisp nearest sampling.

export const FULLSCREEN_VERT = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// half-res pass: keep only what glows (colour x glow alpha)
export const GLOW_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 uSrc;
void main() {
  ivec2 m = ivec2(uSrc) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  vec3 c = vec3(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec4 s = texelFetch(tColor, min(p + ivec2(x, y), m), 0);
    c += s.rgb * clamp(s.a, 0.0, 4.0);
  }
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;

export const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uDir;
uniform vec2 uSize;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 px = uDir / uSize;
  vec3 c = texture2D(tSrc, uv).rgb * 0.2270270270;
  c += texture2D(tSrc, uv + px * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, uv - px * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, uv + px * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tSrc, uv - px * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`;

export const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uSize;
void main() { gl_FragColor = vec4(texture2D(tSrc, gl_FragCoord.xy / uSize).rgb, 1.0); }
`;

export const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tGlowA;
uniform sampler2D tGlowB;
uniform vec2 uRes;
uniform vec2 uPixOrigin;
uniform float uDepthRange;
uniform float uEdgeWorld;
uniform float uOutline;
uniform vec3 uOutlineMul;
uniform vec3 uInkFloor;
uniform vec2 uOutlineSoft;
uniform vec3 uSunView;
uniform float uHighlight;
uniform float uGlow;
uniform vec4 uGlowQ;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyBottom;
uniform float uStars;
uniform float uTime;
uniform vec3 uFogColor;
uniform float uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogStep;
uniform float uVeil;
uniform float uMist;
uniform float uMistHeight;
uniform vec2 uMistRamp;
uniform float uMistCap;
uniform float uWaterFog;
uniform float uWaterMist;
uniform mat4 uInvViewProj;
uniform float uFlash;
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uGrade;
uniform vec4 uTone;
uniform vec3 uToeColor;
uniform float uVignette;
uniform float uLevels;
uniform float uDither;
uniform float uMoon;
uniform vec2 uMoonPos;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float bayer(ivec2 p) {
  int i = (p.y & 3) * 4 + (p.x & 3);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
// flat steps with a narrow dithered seam: x in level units; most of each level is one flat value and only the
// fraction between lo and hi dithers (with Bayer) into the next, so gradients read as painted one-tone steps
float stepSeam(float x, float lo, float hi, ivec2 wp) {
  float b = floor(x);
  return b + step(bayer(wp), smoothstep(lo, hi, x - b));
}
// the same with a seam about as wide on screen whatever the gradient (fog and mist): hw is the seam's half width in
// level units round mid, taken from how fast x changes per pixel, so a slow gradient over a big area (dawn mist on
// a flat floor, fog across a crown) steps cleanly instead of printing a wide 50 % checker near a level's middle
float stepSeamW(float x, float mid, float hw, ivec2 wp) {
  float b = floor(x);
  return b + step(bayer(wp), smoothstep(mid - hw, mid + hw, x - b));
}
float depthAt(ivec2 p) { return texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uRes) - 1), 0).r; }
vec4 normalAt(ivec2 p) { vec4 n = texelFetch(tNormal, clamp(p, ivec2(0), ivec2(uRes) - 1), 0); return vec4(n.xyz * 2.0 - 1.0, n.a); }

vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

vec3 skyColor(vec2 uv, ivec2 wp) {
  float y = uv.y;
  vec3 c = y > 0.5 ? mix(uSkyMid, uSkyTop, smoothstep(0.5, 1.0, y)) : mix(uSkyBottom, uSkyMid, smoothstep(0.0, 0.5, y));
  // dithered banding so the gradient reads as pixel art
  float b = bayer(wp);
  c += (b - 0.5) * 0.018;
  // stars
  vec2 sp = vec2(wp);
  float h = h2(floor(sp));
  if (h > 0.9965 && uStars > 0.0) {
    float tw = 0.6 + 0.4 * sin(uTime * (1.1 + fract(h * 97.0) * 2.7) + h * 400.0);
    c += vec3(0.75, 0.8, 1.0) * uStars * tw * (0.4 + 0.6 * smoothstep(0.25, 0.8, y));
  }
  // moon
  if (uMoon > 0.0) {
    vec2 mp = uMoonPos * uRes;
    float r = max(4.0, uRes.y * 0.022);
    float d = length(vec2(gl_FragCoord.xy) - mp);
    if (d < r) {
      float crater = step(0.72, h2(floor((gl_FragCoord.xy - mp) / 2.0) + 13.0)) * step(d, r - 1.5);
      c = mix(c, vec3(1.0, 0.96, 0.84) * (1.2 - crater * 0.22 - smoothstep(r - 2.0, r, d) * 0.15), uMoon);
    } else {
      c += vec3(0.4, 0.45, 0.7) * uMoon * 0.22 * exp(-(d - r) / (r * 1.1));
    }
  }
  return c;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 wp = p + ivec2(uPixOrigin);
  vec2 uv = (vec2(p) + 0.5) / uRes;
  vec4 sc = texelFetch(tColor, p, 0);
  float d = depthAt(p);
  bool bg = d >= 0.99999;
  // water flag: a negative outline weight marks a water pixel (no outline, no height mist, a little fog);
  // sea flag: an outline weight of 2 + w marks the cloud sea (outline weight w, no distance fog, no tone curve)
  bool water = false;
  bool seaF = false;
  float emis = 0.0; // glow alpha of the surface itself (windows, lamps, fire, fireflies)
  vec3 c;
  if (bg) {
    c = skyColor(uv, wp);
  } else {
    c = sc.rgb;
    emis = sc.a;
    vec4 n = normalAt(p);
    water = n.a < 0.0;
    seaF = n.a > 1.5;
    float w = seaF ? n.a - 2.0 : max(n.a, 0.0);
    if (w > 0.01 && uOutline > 0.0) {
      // outline: this pixel is in front of a much farther neighbour -> darken it
      float thr = uEdgeWorld / uDepthRange;
      float e = 0.0;
      e = max(e, step(thr, depthAt(p + ivec2(1, 0)) - d));
      e = max(e, step(thr, depthAt(p - ivec2(1, 0)) - d));
      e = max(e, step(thr, depthAt(p + ivec2(0, 1)) - d));
      e = max(e, step(thr, depthAt(p - ivec2(0, 1)) - d));
      if (e > 0.0) {
        // selective and light: the sunlit rim of soft things (outline weight under uOutlineSoft.x: foliage, fleece)
        // keeps no line, hard things keep most of theirs, and the line is a darker shade of the surface itself,
        // never below the ink floor (so shade-side edges stay readable instead of going black)
        float k = uOutline * min(w * 1.4, 1.0);
        float lit = smoothstep(0.05, 0.5, dot(n.xyz, uSunView));
        float soft = 1.0 - smoothstep(uOutlineSoft.x, uOutlineSoft.x + 0.12, w);
        k *= 1.0 - lit * mix(uOutlineSoft.y, 1.0, soft);
        vec3 ink = max(c * uOutlineMul, min(c, uInkFloor));
        c = mix(c, ink, k);
      } else if (w > 0.75 && uHighlight > 0.0) {
        // crisp light on convex creases (roof ridges, eaves, plank edges)
        vec4 nu = normalAt(p + ivec2(0, 1));
        vec4 nl = normalAt(p - ivec2(1, 0));
        float crease = max(1.0 - dot(n.xyz, nu.xyz), 1.0 - dot(n.xyz, nl.xyz));
        float closer = step(depthAt(p + ivec2(0, 1)) - d, 0.0005) * step(depthAt(p - ivec2(1, 0)) - d, 0.0005);
        c *= 1.0 + uHighlight * step(0.35, crease) * closer;
      }
    }
  }

  // reconstruct the world position for height mist and distance fog
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 wpos = uInvViewProj * ndc;
  wpos /= wpos.w;
  // the cloud sea under the island gets no distance fog and keeps its own tones (no tone curve), so the
  // whole-island view shows it clean; the weather's height mist still veils it. Pixels with the sea flag are sea
  // outright, wherever their (flattened) depth puts them; the rest fall back to world height (sea fully below
  // y -46, island above -40). No height alone can tell them apart: a heap's flattened depth reads as high as
  // y -40.7 in the overview, and other pixels (outline weight 0) reach down to -47. sea = 1 on the island, 0 on the
  // cloud sea and the sky
  float sea = (bg || seaF) ? 0.0 : smoothstep(-46.0, -40.0, wpos.y);
  // distance fog and height mist in fog levels, worked out for every pixel (outside the branches below, so the
  // screen gradient fwidth() takes of it is defined everywhere)
  float fd = clamp((d * uDepthRange - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  // height mist over a broad band of heights (look.mistRamp: full from uMistHeight - 18 down, none from
  // uMistHeight + 6 up), so it changes over 24 m of height, never along a 1-2 m dip.
  // Round F: over the cloud sea (sea = 0) the mist comes in as fog levels, without its noise, so it lies as one flat
  // level (fog weather keeps the island floating in fog, no seam wandering across the sea); on the island it is a thin
  // continuous share of the fog colour (like the veil, at most look.mistCap = half a level), so it never draws a level
  // of its own. Stepped, it traced every hollow's height contour: a flat plateau with a crisp seam (a pale ellipse by
  // the hives in fog, a grey sheet over the low woods in rain and storm)
  float mistH = uMist * (1.0 - smoothstep(uMistHeight + uMistRamp.x, uMistHeight + uMistRamp.y, wpos.y));
  float mist = mistH * (0.75 + 0.5 * n2(wpos.xz * 0.06 + uTime * 0.02));
  float fogX = clamp(uFog * fd * sea + mistH * (1.0 - sea), 0.0, 0.92) * uFogStep.x;
  float mistV = min(mist * sea, uMistCap);
  float fogW = fwidth(fogX);
  if (!bg) {
    float q;
    if (water) {
      // water keeps its own two-tone dither readable: a share of the distance fog (look.waterFog) and of
      // the mist without its noise (look.waterMist, default none), in flat undithered steps, so no second
      // checker lands on top of it and a still pond takes one even level
      q = floor(clamp(uFog * fd * sea * uWaterFog + mistH * uWaterMist, 0.0, 0.92) * 6.0 + 0.5) / 6.0;
    } else {
      // distance fog and mist in flat steps with a narrow dithered seam between them: no regular dot screen,
      // and below about half a step (clear days at close range) nothing at all. The seam is about 2.5 px wide
      // on screen (from the gradient), never wider than look.fogSteps' lo..hi: a slow gradient over a big area
      // (dawn mist on the woods floor, fog across a crown) steps cleanly instead of printing a 50 % checker
      float hw = clamp(fogW * 1.25, 0.002, 0.5 * (uFogStep.z - uFogStep.y));
      q = stepSeamW(fogX, 0.5 * (uFogStep.y + uFogStep.z), hw, wp + 3) / uFogStep.x;
    }
    // fog weather: a flat veil over everything, trees included (one even level, nothing to dither), and the island's
    // continuous height mist with it (water keeps its own: look.waterMist, above)
    float v = 1.0 - (1.0 - uVeil) * (1.0 - (water ? 0.0 : mistV));
    q = v + (1.0 - v) * q;
    c = mix(c, uFogColor, q);
  }

  // glow (windows, lanterns, fire, fireflies) as discrete rings: the blurred glow's strength is cut into a few
  // levels (square-root steps) with a dithered seam between rings; levels under uGlowQ.w are dropped, so the
  // faint outer haze is gone and the outermost ring starts with a dithered edge instead of a smooth halo
  vec3 g = uGlow * (texture2D(tGlowA, uv).rgb + texture2D(tGlowB, uv).rgb * 0.8);
  float gl = max(g.r, max(g.g, g.b));
  if (uGlowQ.x > 0.5) {
    float k = stepSeam(sqrt(gl) * uGlowQ.x, uGlowQ.y, uGlowQ.z, wp + 1);
    float gq = k < uGlowQ.w - 0.5 ? 0.0 : k / uGlowQ.x;
    g *= gq * gq / max(gl, 1e-5);
    gl = gq * gq;
  }
  c += g;
  c += uFlash * (bg ? vec3(0.8, 0.85, 1.0) : vec3(0.3, 0.32, 0.4));

  c = toSRGB(clamp(c, 0.0, 4.0));
  c = min(c, vec3(1.0));
  c *= uGrade;
  float l = dot(c, LUMA);
  c = mix(vec3(l), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  vec2 q = uv - 0.5;
  q.x *= uRes.x / uRes.y;
  c *= 1.0 - uVignette * smoothstep(0.5, 1.1, length(q));
  c = clamp(c, 0.0, 1.0);

  // tone curve for the island (not the sky or the cloud sea): lift the blacks towards a teal floor, fading out
  // by the toe knee, and ease the whites above the shoulder knee; lights and their glow keep their punch
  if (uTone.w > 0.0 && sea > 0.0) {
    float L0 = dot(c, LUMA);
    float t = max(0.0, 1.0 - L0 / uTone.x);
    vec3 cT = c + uToeColor * (t * t);
    float L1 = dot(cT, LUMA);
    float over = max(0.0, L1 - uTone.y);
    float Ls = min(L1, uTone.y) + over / (1.0 + over / uTone.z);
    float keep = clamp(max(emis * 4.0, gl * 8.0), 0.0, 1.0);
    vec3 cS = cT * mix(Ls / max(L1, 1e-4), 1.0, keep);
    c = mix(c, clamp(cS, 0.0, 1.0), uTone.w * sea);
  }
  if (uLevels > 1.5) {
    float L = uLevels - 1.0;
    c = floor(c * L + 0.5 + (bayer(wp) - 0.5) * uDither) / L;
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

// Nearest-neighbour blow-up with a sub-pixel shift, so the camera glides smoothly while the art
// stays locked to whole pixels.
export const UPSCALE_FRAG = /* glsl */ `
uniform sampler2D tPix;
uniform float uPixel;
uniform vec2 uShift;
uniform vec2 uLow;
void main() {
  vec2 o = gl_FragCoord.xy / uPixel + uShift;
  ivec2 p = clamp(ivec2(floor(o)), ivec2(0), ivec2(uLow) - 1);
  gl_FragColor = vec4(texelFetch(tPix, p, 0).rgb, 1.0);
}
`;
