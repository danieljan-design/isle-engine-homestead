import * as THREE from 'three';
import { U, MAX_LIGHTS } from './material.js';
import { FULLSCREEN_VERT, GLOW_FRAG, BLUR_FRAG, DOWN_FRAG, COMPOSITE_FRAG, UPSCALE_FRAG } from './shaders.js';
import { hexToLinear } from './palette.js';

/** Objects on this layer cast shadows (obj.layers.enable(LAYER_SHADOW)). */
export const LAYER_SHADOW = 1;

export const defaultLook = () => ({
  pixelSize: 2, // CSS pixels per art pixel
  outline: 1.0, // outline strength (env's post.ink scales it: lighter at night)
  outlineMul: [0.62, 0.62, 0.68], // an outline pixel is this share of the surface's own colour (linear)
  inkFloor: [0.0103, 0.0194, 0.0194], // ...but never darker than this (linear, about sRGB #1a2626)
  outlineSoft: [0.8, 0.3], // weights under x are soft (foliage: no line on the sunlit rim); hard edges lose y there
  edgeWorld: 0.22, // depth jump (metres) that counts as an outline
  highlight: 0.1,
  glow: 1.0,
  glowSteps: [5, 0.35, 0.65, 2], // glow rings: levels (square-root steps), dithered seam lo..hi, first level drawn
  fogSteps: [6, 0.4, 0.6], // distance fog and mist: levels, dithered seam lo..hi (fraction of a level)
  // height mist (round F): full below mistHeight + mistRamp[0], gone above mistHeight + mistRamp[1] (metres); on the
  // island it is a thin continuous share of the fog colour, at most mistCap fog levels (half a step), never a flat
  // level with a contour edge over a hollow; the cloud sea keeps the full mist in the steps
  mistRamp: [-18, 6],
  mistCap: 0.5,
  tone: { toe: 0.42, shoulder: 0.5, range: 0.5, amount: 1 }, // island tone curve (toe colour and knee from env); range 0.5: white reaches about lum 0.75 (sheep tops, snow, straw)
  contrast: 1.0,
  saturation: 1.0,
  vignette: 0.1,
  levels: 0,
  dither: 0.6,
  shadowSize: 2048,
  waterFog: 0.3, // share of the distance fog on water pixels (the water flag, outline weight < 0)
  waterMist: 0, // share of the height mist on water pixels, as one flat level (0 = none)
});

/**
 * Isle renderer:
 *   1. shadow depth from the sun (or moon), fitted to the view and snapped to texels
 *   2. the world at art resolution into colour + glow, normals + outline weight, depth (MRT)
 *   3. glow blur at half and quarter size
 *   4. composite at art resolution: sky, outlines, crease light, mist and fog, glow rings, grade, island tone curve
 *   5. nearest-neighbour upscale to the canvas with the camera's sub-pixel shift
 */
export class IsleEngine {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false }));
    r.setPixelRatio(1);
    r.autoClear = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    this.look = defaultLook();
    this.margin = 2;
    this.out = { w: 2, h: 2, ps: 2, cssW: 1, cssH: 1 };
    this.low = { w: 2, h: 2 };
    this.lights = [];
    this.stats = { ms: 0, calls: 0, tris: 0, lights: 0 };
    this._projV = new THREE.Vector3(); // scratch for project()

    this.shadowCam = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 700);
    this.shadowCam.layers.set(LAYER_SHADOW);
    this._shadowBias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

    this._quadScene = new THREE.Scene();
    this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this._quad = new THREE.Mesh(tri);
    this._quad.frustumCulled = false;
    this._quadScene.add(this._quad);

    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    const v2 = () => ({ value: new THREE.Vector2() });
    const v3 = () => ({ value: new THREE.Vector3() });
    this.mGlow = mk(GLOW_FRAG, { tColor: { value: null }, uSrc: v2() });
    this.mBlur = mk(BLUR_FRAG, { tSrc: { value: null }, uDir: v2(), uSize: v2() });
    this.mDown = mk(DOWN_FRAG, { tSrc: { value: null }, uSize: v2() });
    this.mComposite = mk(COMPOSITE_FRAG, {
      tColor: { value: null }, tNormal: { value: null }, tDepth: { value: null }, tGlowA: { value: null }, tGlowB: { value: null },
      uRes: v2(), uPixOrigin: v2(), uDepthRange: { value: 1 }, uEdgeWorld: { value: 0.3 }, uOutline: { value: 0.8 },
      uOutlineMul: v3(), uInkFloor: v3(), uOutlineSoft: v2(), uSunView: v3(), uHighlight: { value: 0.1 }, uGlow: { value: 1 },
      uGlowQ: { value: new THREE.Vector4() },
      uSkyTop: v3(), uSkyMid: v3(), uSkyBottom: v3(), uStars: { value: 0 }, uTime: { value: 0 },
      uFogColor: v3(), uFog: { value: 0 }, uFogNear: { value: 0 }, uFogFar: { value: 1 }, uFogStep: v3(), uVeil: { value: 0 },
      uMist: { value: 0 }, uMistHeight: { value: 4 }, uMistRamp: v2(), uMistCap: { value: 0.08 },
      uWaterFog: { value: 0.3 }, uWaterMist: { value: 0 },
      uInvViewProj: { value: new THREE.Matrix4() }, uFlash: { value: 0 }, uContrast: { value: 1 }, uSaturation: { value: 1 },
      uGrade: { value: new THREE.Vector3(1, 1, 1) }, uTone: { value: new THREE.Vector4() }, uToeColor: v3(),
      uVignette: { value: 0 }, uLevels: { value: 0 }, uDither: { value: 0.6 },
      uMoon: { value: 0 }, uMoonPos: { value: new THREE.Vector2(0.8, 0.82) },
    });
    this._toeDefault = new THREE.Vector3(0.067, 0.122, 0.114);
    this.mUpscale = mk(UPSCALE_FRAG, { tPix: { value: null }, uPixel: { value: 2 }, uShift: v2(), uLow: v2() });
    this._dummy = new THREE.DataTexture(new Float32Array([1, 1, 1, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    this._dummy.needsUpdate = true;
    U.uShadowMap.value = this._dummy;
    this._allocShadow();
  }

  // ---- sizing --------------------------------------------------------------------------------

  /** Size the output to the canvas' CSS box at the device pixel ratio. */
  fitCanvas(cssW, cssH, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
    const ps = Math.max(1, Math.round(this.look.pixelSize * dpr));
    this.setOutput(Math.round(cssW * dpr), Math.round(cssH * dpr), ps, cssW, cssH);
  }

  /** Output w x h device pixels, ps device pixels per art pixel. */
  setOutput(w, h, ps, cssW = w, cssH = h) {
    const same = this.out.w === w && this.out.h === h && this.out.ps === ps;
    this.out = { w, h, ps, cssW, cssH };
    if (same && this.rtScene) return;
    this.renderer.setSize(w, h, false);
    const m = this.margin;
    const lw = Math.ceil(w / ps) + m * 2;
    const lh = Math.ceil(h / ps) + m * 2;
    this.low = { w: lw + (lw & 1), h: lh + (lh & 1) };
    this._alloc();
  }

  _alloc() {
    const { w, h } = this.low;
    [this.rtScene, this.rtGlowA, this.rtGlowT, this.rtGlowB, this.rtGlowT2, this.rtPix].forEach((t) => t && t.dispose());
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { ...near, count: 2, type: THREE.HalfFloatType, depthBuffer: true, depthTexture });
    const lin = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.HalfFloatType, depthBuffer: false };
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    const qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
    this.rtGlowA = new THREE.WebGLRenderTarget(hw, hh, lin);
    this.rtGlowT = new THREE.WebGLRenderTarget(hw, hh, lin);
    this.rtGlowB = new THREE.WebGLRenderTarget(qw, qh, lin);
    this.rtGlowT2 = new THREE.WebGLRenderTarget(qw, qh, lin);
    this.rtPix = new THREE.WebGLRenderTarget(w, h, { ...near, depthBuffer: false });
  }

  _allocShadow() {
    const s = this.look.shadowSize;
    if (this.rtShadow && this.rtShadow.width === s) return;
    this.rtShadow && this.rtShadow.dispose();
    const dt = new THREE.DepthTexture(s, s, THREE.FloatType);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.rtShadow = new THREE.WebGLRenderTarget(s, s, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, depthTexture: dt, generateMipmaps: false });
    U.uShadowTexel.value.set(1 / s, 1 / s);
  }

  // ---- lights ----------------------------------------------------------------------------------

  /**
   * addLight({ pos: Vector3, radius: 4, color: '#ffb35c', intensity: 1, flicker: 0.2, night: true })
   * Returns the light; change .pos / .intensity / .on whenever you like.
   */
  addLight(o) {
    const l = {
      pos: o.pos instanceof THREE.Vector3 ? o.pos : new THREE.Vector3(...(o.pos || [0, 0, 0])),
      radius: o.radius ?? 4,
      color: hexToLinear(o.color || '#ffb35c'),
      intensity: o.intensity ?? 1,
      flicker: o.flicker ?? 0,
      night: o.night ?? true,
      on: o.on ?? true,
      seed: Math.random() * 100,
    };
    this.lights.push(l);
    return l;
  }
  removeLight(l) {
    const i = this.lights.indexOf(l);
    if (i >= 0) this.lights.splice(i, 1);
  }

  _updateLights(center, viewR, t) {
    const lamps = U.uLamps.value;
    const picked = [];
    for (const l of this.lights) {
      if (!l.on) continue;
      let k = l.intensity * (l.night ? lamps : 1);
      if (k < 0.01) continue;
      if (l.flicker > 0) k *= 1 - l.flicker * (0.5 + 0.5 * Math.sin(t * 13.1 + l.seed) * Math.sin(t * 7.3 + l.seed * 2.1));
      const d = Math.hypot(l.pos.x - center.x, l.pos.z - center.z) - l.radius;
      if (d > viewR) continue;
      picked.push({ l, k, d });
    }
    picked.sort((a, b) => a.d - b.d);
    const n = Math.min(MAX_LIGHTS, picked.length);
    for (let i = 0; i < n; i++) {
      const { l, k } = picked[i];
      U.uLightPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.radius);
      U.uLightCol.value[i].set(l.color[0], l.color[1], l.color[2], k);
    }
    U.uLightCount.value = n;
    this.stats.lights = n;
  }

  // ---- frame -----------------------------------------------------------------------------------

  _pass(material, target) {
    this._quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this._quadScene, this._quadCam);
  }

  _fitShadow(rig) {
    const cam = this.shadowCam;
    const sun = U.uSunDir.value;
    const { w, h } = this.low;
    const hw = w / 2 / rig.ppu;
    const hh = h / 2 / rig.ppu / Math.sin((rig.elevation * Math.PI) / 180);
    const R = Math.min(260, Math.hypot(hw, hh) + 4);
    const c = rig._snapped;
    cam.position.copy(c).addScaledVector(sun, 320);
    cam.up.set(0, 1, 0);
    if (Math.abs(sun.y) > 0.999) cam.up.set(0, 0, -1);
    cam.lookAt(c);
    cam.updateMatrixWorld(true);
    // snap the centre to whole shadow texels so shadows don't crawl as the camera moves
    const texel = (2 * R) / this.look.shadowSize;
    const inv = cam.matrixWorldInverse;
    const p = c.clone().applyMatrix4(inv);
    const sx = Math.round(p.x / texel) * texel - p.x;
    const sy = Math.round(p.y / texel) * texel - p.y;
    cam.left = -R + sx;
    cam.right = R + sx;
    cam.top = R + sy;
    cam.bottom = -R + sy;
    cam.near = 1;
    cam.far = 700;
    cam.updateProjectionMatrix();
    U.uShadowMatrix.value.multiplyMatrices(this._shadowBias, cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    return R;
  }

  /** Render one frame of scene through the camera rig, with env.post settings. */
  render(scene, rig, post = {}, time = 0) {
    const t0 = performance.now();
    const r = this.renderer;
    const L = this.look;
    const { w, h } = this.low;
    rig.apply(w, h, this.margin);
    const cam = rig.camera;

    U.uTime.value = time;
    U.uPPU.value = rig.ppu;
    U.uPixOrigin.value.copy(rig.pixOrigin);
    U.uCamDir.value.copy(rig.forward);

    const viewR = Math.hypot(w / rig.ppu, h / rig.ppu / Math.sin((rig.elevation * Math.PI) / 180)) * 0.6;
    this._updateLights(rig._snapped, viewR, time);

    // 1. shadows
    this._allocShadow();
    if (L.shadowSize > 0) {
      this._fitShadow(rig);
      U.uPass.value = 1;
      // never sample the depth texture we are drawing into
      U.uShadowMap.value = this._dummy;
      r.setRenderTarget(this.rtShadow);
      r.setClearColor(0x000000, 1);
      r.clear(true, true, false);
      r.render(scene, this.shadowCam);
      U.uPass.value = 0;
      U.uShadowMap.value = this.rtShadow.depthTexture;
      U.uShadowOn.value = 1;
    } else U.uShadowOn.value = 0;

    // 2. world
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(scene, cam);
    this.stats.calls = r.info.render.calls;
    this.stats.tris = r.info.render.triangles;

    // 3. glow
    this.mGlow.uniforms.tColor.value = this.rtScene.textures[0];
    this.mGlow.uniforms.uSrc.value.set(w, h);
    this._pass(this.mGlow, this.rtGlowA);
    const blur = (src, tmp, sw, sh) => {
      this.mBlur.uniforms.uSize.value.set(sw, sh);
      this.mBlur.uniforms.tSrc.value = src.texture;
      this.mBlur.uniforms.uDir.value.set(1, 0);
      this._pass(this.mBlur, tmp);
      this.mBlur.uniforms.tSrc.value = tmp.texture;
      this.mBlur.uniforms.uDir.value.set(0, 1);
      this._pass(this.mBlur, src);
    };
    blur(this.rtGlowA, this.rtGlowT, this.rtGlowA.width, this.rtGlowA.height);
    this.mDown.uniforms.tSrc.value = this.rtGlowA.texture;
    this.mDown.uniforms.uSize.value.set(this.rtGlowB.width, this.rtGlowB.height);
    this._pass(this.mDown, this.rtGlowB);
    blur(this.rtGlowB, this.rtGlowT2, this.rtGlowB.width, this.rtGlowB.height);

    // 4. composite
    const cu = this.mComposite.uniforms;
    cu.tColor.value = this.rtScene.textures[0];
    cu.tNormal.value = this.rtScene.textures[1];
    cu.tDepth.value = this.rtScene.depthTexture;
    cu.tGlowA.value = this.rtGlowA.texture;
    cu.tGlowB.value = this.rtGlowB.texture;
    cu.uRes.value.set(w, h);
    cu.uPixOrigin.value.copy(rig.pixOrigin);
    cu.uDepthRange.value = cam.far - cam.near;
    cu.uEdgeWorld.value = L.edgeWorld;
    cu.uOutline.value = L.outline * (post.ink ?? 1);
    cu.uOutlineMul.value.set(...L.outlineMul);
    cu.uInkFloor.value.set(...L.inkFloor);
    cu.uOutlineSoft.value.set(...L.outlineSoft);
    // the key light in view space, for the light-aware outlines
    cu.uSunView.value.copy(U.uSunDir.value).transformDirection(cam.matrixWorldInverse);
    cu.uHighlight.value = L.highlight;
    cu.uGlow.value = L.glow;
    const gs = L.glowSteps;
    if (gs) cu.uGlowQ.value.set(gs[0], gs[1], gs[2], gs[3]);
    else cu.uGlowQ.value.set(0, 0, 0, 0);
    cu.uTime.value = time;
    if (post.skyTop) cu.uSkyTop.value.copy(post.skyTop);
    if (post.skyMid) cu.uSkyMid.value.copy(post.skyMid);
    if (post.skyBottom) cu.uSkyBottom.value.copy(post.skyBottom);
    cu.uStars.value = post.stars ?? 0;
    if (post.fogColor) cu.uFogColor.value.copy(post.fogColor);
    cu.uFog.value = post.fog ?? 0;
    // fog grows with distance from the camera's focus plane, in metres along the view
    cu.uFogNear.value = rig.dist - 20;
    cu.uFogFar.value = rig.dist + 160;
    cu.uFogStep.value.set(...L.fogSteps);
    cu.uVeil.value = post.veil ?? 0;
    cu.uMist.value = post.mist ?? 0;
    cu.uMistHeight.value = post.mistHeight ?? 4;
    cu.uMistRamp.value.set(L.mistRamp[0], L.mistRamp[1]);
    cu.uMistCap.value = L.mistCap / L.fogSteps[0];
    cu.uWaterFog.value = L.waterFog;
    cu.uWaterMist.value = L.waterMist;
    cu.uInvViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    cu.uFlash.value = post.flash ?? 0;
    cu.uContrast.value = L.contrast;
    cu.uSaturation.value = L.saturation * (post.saturation ?? 1);
    if (post.grade) cu.uGrade.value.copy(post.grade);
    const T = L.tone;
    cu.uTone.value.set(T.toe, post.knee ?? T.shoulder, T.range, T.amount);
    cu.uToeColor.value.copy(post.toe || this._toeDefault);
    cu.uVignette.value = L.vignette;
    cu.uLevels.value = L.levels;
    cu.uDither.value = L.dither;
    cu.uMoon.value = post.moon ?? 0;
    if (post.moonPos) cu.uMoonPos.value.copy(post.moonPos);
    this._pass(this.mComposite, this.rtPix);

    // 5. upscale to the canvas
    const uu = this.mUpscale.uniforms;
    uu.tPix.value = this.rtPix.texture;
    uu.uPixel.value = this.out.ps;
    uu.uShift.value.copy(rig.shift);
    uu.uLow.value.set(w, h);
    r.setRenderTarget(null);
    r.setViewport(0, 0, this.out.w, this.out.h);
    this._pass(this.mUpscale, null);
    this.stats.ms = performance.now() - t0;
  }

  // ---- helpers for the HUD and clicking ---------------------------------------------------------

  /**
   * World point -> CSS pixel (top-left origin) on the canvas: { x, y, z } (z = NDC depth).
   * Pass `out` (any object) to have it filled and returned instead: then nothing is allocated, so it
   * is safe to call every frame. p can be a Vector3 or any { x, y, z }.
   */
  project(p, rig, out) {
    const v = this._projV.set(p.x, p.y, p.z).project(rig.camera);
    const lx = (v.x * 0.5 + 0.5) * this.low.w - rig.shift.x;
    const ly = (v.y * 0.5 + 0.5) * this.low.h - rig.shift.y;
    const k = this.out.ps * (this.out.cssW / this.out.w);
    const o = out || {};
    o.x = lx * k;
    o.y = this.out.cssH - ly * k;
    o.z = v.z;
    return o;
  }

  /** CSS pixel -> world ray. */
  ray(cssX, cssY, rig) {
    const k = this.out.ps * (this.out.cssW / this.out.w);
    const lx = cssX / k + rig.shift.x;
    const ly = (this.out.cssH - cssY) / k + rig.shift.y;
    const ndc = new THREE.Vector2((lx / this.low.w) * 2 - 1, (ly / this.low.h) * 2 - 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, rig.camera);
    return rc;
  }
}
