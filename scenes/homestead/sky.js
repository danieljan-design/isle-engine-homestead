import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { hexToLinear } from '../../engine/palette.js';
import { smoothstep, clamp } from '../../engine/noise.js';
import './sky-ramps.js';
import { IslandClouds, CloudSea, CLOUD_U } from './sky-clouds.js';
import { SkyParticles } from './sky-precip.js';
import { MistBanks } from './sky-mist.js';
import { Lightning, Rainbow } from './sky-fx.js';

// Sky and weather: island-height clouds, the cloud sea under the island, rain, snow, mist banks,
// storm lightning, season air (petals, pollen, leaves) and the rainbow. Everything that falls or
// drifts spawns around the view, so the cost stays flat wherever the camera goes.
//
// Returns { clouds, cloudSea, particles, mist, lightning, rainbow, setRainbow(on), state }.

const DEG = Math.PI / 180;
const MIST_MID = new THREE.Vector3(...hexToLinear('#b9c2ce'));
// fog at night: a moonlit blue-grey, between the night's slate-teal and the day fog's pale blue-grey (see post())
const NIGHT_MIST = new THREE.Vector3(...hexToLinear('#4a5a66'));

export async function build(ctx) {
  const { scene, rig, env, engine, layout: L } = ctx;
  const t0 = performance.now();

  const clouds = new IslandClouds({ scene, L });
  // where the river leaves the island the water module drops its edge waterfall: keep a heap of
  // cloud right under it, so it pours into the cloud sea
  const falls = [];
  {
    const R = L.RIVER_OUT;
    for (let i = 0; i < R.length - 1; i++) {
      const [ax, az] = R[i], [bx, bz] = R[i + 1];
      if (L.edgeDist(ax, az) > 0 && L.edgeDist(bx, bz) <= 0) {
        let lo = 0, hi = 1;
        for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (L.edgeDist(ax + (bx - ax) * m, az + (bz - az) * m) > 0) lo = m; else hi = m; }
        falls.push({ x: ax + (bx - ax) * lo + 3, z: az + (bz - az) * lo + 2 });
      }
    }
  }
  const sea = new CloudSea({ scene, anchors: falls });
  const air = new SkyParticles({ scene, L, flora: ctx.modules?.flora });
  const mist = new MistBanks({ scene, L, trees: ctx.modules?.flora?.trees });
  const bolt = new Lightning({ scene, engine, L });
  const bow = new Rainbow({ scene });

  // ---- per-frame view and weather state (reused objects, no allocations per frame) ----
  const view = { T: new THREE.Vector3(), right: new THREE.Vector3(), fg: new THREE.Vector3(), HW: 20, HH: 12, ppu: 18, wind: new THREE.Vector2(1, 0), active: true, sinE: 0.5, cosE: 0.866 };
  const W = { coverage: 0.22, land: 0, grey: 0, scale: 1, rain: 0, snow: 0, storm: 0, fog: 0, clear: 1, cloudy: 0, wet: 0, day: 1 };
  const AIR = { view, wind: env.wind, windStrength: 0.3, time: 0, area: 1, rain: 0, snow: 0, storm: 0, petals: 0, pollen: 0, leaves: 0, flurry: 0, sun: 1 };

  function readView() {
    const a = rig.azimuth * DEG;
    const e = rig.elevation * DEG;
    view.T.copy(rig.target);
    view.right.set(Math.cos(a), 0, -Math.sin(a));
    view.fg.set(-Math.sin(a), 0, -Math.cos(a));
    view.sinE = Math.sin(e);
    view.cosE = Math.cos(e);
    view.ppu = rig.ppu;
    view.HW = engine.low.w / 2 / rig.ppu;
    view.HH = engine.low.h / 2 / rig.ppu;
    view.active = rig.ppu > 7;
    view.wind.copy(env.wind);
  }

  function readWeather() {
    const w = env.weights;
    W.clear = w.clear; W.cloudy = w.cloudy; W.rain = w.rain; W.storm = w.storm; W.fog = w.fog; W.snow = w.snow;
    // ring clouds (beside and below the island, the whole-island view) by coverage; the low clouds that drift over
    // the island only come with grey skies: none when it is clear or foggy, one or two small ones over a close view.
    // Round F: none in snowfall either (a grey-blue cloud over the snow read as a big flat blob, darker than the
    // ground it crossed); the snow itself carries that weather, and the ring clouds still show in the overview
    W.coverage = 0.22 * w.clear + 0.6 * w.cloudy + 0.75 * w.rain + 0.9 * w.storm + 0.1 * w.fog + 0.55 * w.snow;
    W.land = 0.22 * w.cloudy + 0.3 * w.rain + 0.4 * w.storm;
    W.grey = 0.36 * w.cloudy + 1.05 * w.rain + 1.85 * w.storm + 0.55 * w.fog + 0.5 * w.snow;
    W.scale = 1 + 0.06 * w.cloudy + 0.2 * w.rain + 0.3 * w.storm + 0.1 * w.snow;
    W.wet = w.rain + w.storm;
    const h = env.hour;
    W.day = smoothstep(5.6, 7.2, h) * (1 - smoothstep(18.4, 19.8, h));
  }

  function readAir() {
    AIR.windStrength = env.windStrength;
    AIR.time = env.time;
    AIR.area = (engine.low.w * engine.low.h) / (804 * 454);
    AIR.rain = W.rain + 1.5 * W.storm;
    AIR.snow = W.snow;
    AIR.storm = W.storm;
    const dry = clamp(1 - AIR.rain - AIR.snow);
    AIR.petals = env.seasonWeight(0) * dry * (0.35 + 0.65 * W.day);
    AIR.pollen = env.seasonWeight(1) * dry * W.day * (W.clear + 0.4 * W.cloudy);
    AIR.leaves = env.seasonWeight(2) * (1 - 0.6 * AIR.snow) * (0.55 + 0.45 * Math.min(1, env.windStrength * 1.5));
    AIR.flurry = env.seasonWeight(3) * clamp(1 - AIR.snow - AIR.rain);
    AIR.sun = U.uSunAmt.value * W.day * W.clear;
    // season air is a close-up detail: thin it out as the camera pulls back
    const near = smoothstep(6, 13, rig.ppu);
    AIR.petals *= near;
    AIR.pollen *= near;
    AIR.leaves *= 0.3 + 0.7 * near;
  }

  /** how much low mist: dawn, fog, after rain, a little at night */
  function mistAmount() {
    const h = env.hour;
    const dawn = smoothstep(4.4, 5.9, h) * (1 - smoothstep(7.2, 9.0, h));
    const night = Math.max(smoothstep(18.8, 20.8, h), 1 - smoothstep(3.6, 5.0, h));
    return clamp(Math.max(dawn * 0.62, night * 0.25) + W.fog * 0.7 + W.rain * 0.28 + W.storm * 0.08 + W.snow * 0.14 + W.cloudy * 0.05);
  }

  readView();
  readWeather();
  readAir();
  const lastT = new THREE.Vector3().copy(rig.target);
  let lastWet = W.wet, lastBright = W.clear + W.cloudy;
  let lastPPU = rig.ppu, lastAz = rig.azimuth;
  const mistTint = new THREE.Vector3();
  const shadowDrift = new THREE.Vector2(U.uCloudOffset.value.x, U.uCloudOffset.value.y);
  // the cloud shadows on the ground drift with our clouds (post() writes U.uCloudOffset), not with env's
  env.cloudOffsetOwned = true;
  const bowTint = new THREE.Vector3();

  // Is the whole view the island's top? Every screen column whose top and bottom rays both land on the island's
  // ground is covered between them (rays down a column are parallel and the island's top is a height
  // field), so sampling the top and bottom edges of the view is enough. Samples every ~2 m, a 2 m margin round the
  // view and 1.5 m inside the rim keep it conservative. Recomputed only when the view moves.
  // Pre-capture fix (Nov 8): when only some columns fail (the play spawn at px 2, whose left corners reach the west
  // rim, so the sea may show there), the sea is drawn in those columns only, give or take one sample step (the shader
  // drops its other pixels before any work, uSeaClip in low-res pixels): the island covers the rest. Every column is
  // tested now, so a result is kept while the view only slides less than SEA_SLACK m (the 2 m margin covers that, and
  // the clip is shifted and widened to match): a pan or the follow camera retests every few frames, not every frame.
  const SEA_SLACK = 0.5;
  const seaKey = { x: NaN, z: NaN, y: NaN, ppu: 0, az: 0, w: 0, h: 0, hidden: false, lo: 0, hi: 0 };
  function rayLands(sx, sy) {
    // the ray through screen point (sx, sy) (metres from the target, right and up): y falls by sinE per metre along
    // it while the ground point moves cosE away from the camera
    const { T, right, fg, sinE, cosE } = view;
    for (let y = 46; y >= 0; y -= 0.75) {
      const D = (sy - cosE * (y - T.y)) / sinE;
      const x = T.x + right.x * sx + fg.x * D, z = T.z + right.z * sx + fg.z * D;
      // (the ground alone: a ray over a pond or the river lands on the bed a little further on, still the island)
      if (L.height(x, z) >= y) return L.edgeDist(x, z) > 1.5;
    }
    return false;
  }
  /** true when the island covers the whole view; otherwise sets the sea's column clip (clip: a Vector2, low-res px) */
  function seaHidden(clip) {
    clip.set(-1e9, 1e9);
    if (rig.ppu < 7) return false;
    const k = seaKey, T = rig.target;
    const slid = Math.hypot(T.x - k.x, T.y - k.y, T.z - k.z);
    if (!(slid < SEA_SLACK && k.ppu === rig.ppu && k.az === rig.azimuth && k.w === engine.low.w && k.h === engine.low.h)) {
      k.x = T.x; k.z = T.z; k.y = T.y; k.ppu = rig.ppu; k.az = rig.azimuth; k.w = engine.low.w; k.h = engine.low.h;
      const hw = view.HW + 2, hh = view.HH + 2;
      const n = Math.max(8, Math.ceil((2 * hw) / 2));
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i <= n; i++) {
        const sx = -hw + (2 * hw * i) / n;
        if (!rayLands(sx, hh) || !rayLands(sx, -hh)) {
          lo = Math.min(lo, sx);
          hi = sx;
        }
      }
      k.hidden = lo > hi;
      // (a column between a failing and a passing sample may show the sea too: one sample step either side)
      const st = (2 * hw) / n;
      k.lo = lo - st;
      k.hi = hi + st;
    }
    if (k.hidden) return true;
    // the tested columns as they sit now: shifted by how far the view slid across the screen since the test, widened
    // by the slack and two pixels (the engine's sub-pixel shift)
    const dx = (T.x - k.x) * view.right.x + (T.z - k.z) * view.right.z;
    const c = engine.low.w / 2;
    clip.set(c + (k.lo - dx - SEA_SLACK) * rig.ppu - 2, c + (k.hi - dx + SEA_SLACK) * rig.ppu + 2);
    return false;
  }

  // the storm: env flashes the whole picture, we draw the bolt
  env.on((type) => {
    if (type === 'lightning') bolt.strike(view);
  });

  const api = {
    clouds,
    cloudSea: sea,
    particles: air,
    mist,
    lightning: bolt,
    rainbow: bow,
    /** turn the rainbow on or off (null = back to automatic: after rain in the daytime) */
    setRainbow(on) {
      bow.set(on);
    },
    /** throw a lightning bolt now (eggs, tests) */
    strike() {
      bolt.strike(view);
    },
    state: W,
    /** skip drawing the cloud sea while the island covers the whole view (false draws it always, for A/B checks) */
    seaSkip: true,
    update(dt) {
      readView();
      readWeather();
      // a jump of the camera (a cut, or a settle for a still) snaps the view fades instead of easing
      const moved = Math.hypot(rig.target.x - lastT.x, rig.target.z - lastT.z);
      const cut = moved > view.HW * 0.3 || Math.abs(Math.log(rig.ppu / lastPPU)) > 0.2 || Math.abs(rig.azimuth - lastAz) > 20;
      lastT.copy(rig.target);
      lastPPU = rig.ppu;
      lastAz = rig.azimuth;
      clouds.update(dt, { wind: env.wind, windStrength: env.windStrength, view, cut, scale: W.scale, land: W.land, viewOn: smoothstep(0.08, 0.2, W.land) });
      sea.update(dt, { wind: env.wind, windStrength: env.windStrength });
      readAir();
      air.update(dt, AIR);
      mist.update(dt, env.wind, env.windStrength);
      // cloud shadows on the ground drift with the wind at the clouds' speed
      const cs = (0.35 + 1.15 * env.windStrength) * U.uCloudScale.value;
      shadowDrift.x -= env.wind.x * cs * dt;
      shadowDrift.y -= env.wind.y * cs * dt;
      bolt.update(dt);
      // a camera cut or a jump in the weather (a still being set up) snaps the rainbow too
      const bright = W.clear + W.cloudy;
      const snap = cut || Math.abs(W.wet - lastWet) > 0.25 || Math.abs(bright - lastBright) > 0.25;
      lastWet = W.wet;
      lastBright = bright;
      bow.update(dt, { wet: W.wet, day: W.day * (1 - smoothstep(16.8, 18.2, env.hour) * 0.5), bright, snap });
    },
    post(post) {
      readView();
      readWeather();
      const h = env.hour;
      const night = clamp(1 - smoothstep(4.9, 6.5, h) + smoothstep(19.0, 20.6, h));
      CLOUD_U.uNight.value = night;
      CLOUD_U.uNightLift.value = 0.7 * U.uSnow.value;
      CLOUD_U.uSunset.value = Math.max(smoothstep(16.9, 18.3, h) * (1 - smoothstep(19.0, 19.9, h)), smoothstep(5.0, 5.9, h) * (1 - smoothstep(6.8, 7.8, h)));
      CLOUD_U.uFlash.value = post.flash || 0;
      // storm clouds hang lower and darker over everything
      const storm = W.storm, rain = W.rain;
      const dim = 1 - 0.16 * storm - 0.05 * rain;
      CLOUD_U.uGain.value.set(dim, dim, dim * 1.02);
      // the low clouds over the island in rain: about 1.2x the canopies under them (they sat at 1.4x, the palest
      // mass in a rain frame), still lighter than the ground
      clouds.gain.set(dim * (1 - 0.13 * rain), dim * (1 - 0.13 * rain), dim * 1.02 * (1 - 0.12 * rain));
      // the cloud sea at dawn about a tone lower (it was pale pink-white, lum 0.72-0.77, the brightest mass of the
      // dawn overview, about 2.7x the island; now about 0.62, its dots about 0.78): it stays the backdrop
      const dawn = smoothstep(4.7, 5.7, h) * (1 - smoothstep(7.4, 8.8, h));
      CLOUD_U.uSeaGain.value.setScalar(1 - 0.3 * dawn);
      // grey clouds by day get a broader shade side (lower right, a tone down), so rain and storm clouds read as
      // volumes with lit upper-left lobes and a darker base, not flat discs; at night they keep the reference's flat body
      clouds.material.uniforms.uShade.value.y = 0.16 + 0.12 * clamp(W.wet + 0.5 * W.cloudy) * (1 - night);
      clouds.material.uniforms.uShade.value.w = 0.1 + 0.08 * clamp(W.wet + 0.5 * W.cloudy) * (1 - night);
      if (post.skyTop) {
        const k = 1 - 0.34 * storm - 0.12 * rain;
        post.skyTop.multiplyScalar(k * 0.92 + 0.08);
        post.skyMid.multiplyScalar(k);
        post.skyBottom.multiplyScalar(k * 1.02);
      }

      U.uCloudOffset.value.copy(shadowDrift);
      // the cloud sea costs about 1 ms wherever it is drawn, even fully hidden behind the island (its fragment shader
      // writes gl_FragDepth, so nothing behind the island is rejected early): skip it when the island covers the view,
      // and draw it only in the columns where it can show when the island covers part of it
      const seaClip = sea.material.uniforms.uSeaClip.value;
      sea.mesh.visible = !(api.seaSkip && seaHidden(seaClip));
      if (!api.seaSkip) seaClip.set(-1e9, 1e9);
      // the clouds that frame the camera only come with cloudy skies
      clouds.sync({ view, coverage: W.coverage, land: W.land, grey: W.grey, scale: W.scale, viewOn: smoothstep(0.08, 0.2, W.land) });
      sea.setGrey(W.grey * 0.85);

      // particles take the light, but rain and snow never vanish at night
      const st = U.uSunTint.value, sh = U.uShadeTint.value;
      air.material.uniforms.uTint.value.set(Math.max(0.5, (st.x + sh.x) * 0.5), Math.max(0.55, (st.y + sh.y) * 0.5), Math.max(0.68, (st.z + sh.z) * 0.5));

      // Dawn: the mist banks carry the dawn mist (patchy, over open ground and water, a lift in the ground's own hue).
      // env.js keeps only a thin dawn height mist (a quarter of round D's 0.18; the cut that lived here moved into
      // env.js in round F), so nothing to do here.

      // Fog at night (pre-capture fix, Nov 8). The hour's fog colour at night is near black (#14222e, greyed), so the
      // fog weather's veil and distance fog only pressed the island a little darker and flatter: a click from a clear
      // night to fog barely changed the picture (farm board mean 0.197 against 0.203). Fog at night now lies in a
      // moonlit blue-grey (NIGHT_MIST): the veil lifts the island a little and greys it, the distance fog hazes the far
      // side, and the mist banks over the meadow and the water show as soft pale banks (more lift and more of their own
      // colour). Close views only: it fades out between ppu 9 and 4, so the whole-island view keeps its fog sea as it was
      const nf = W.fog * night * smoothstep(4, 9, rig.ppu);
      if (nf > 0.001 && post.fogColor) {
        post.fogColor.lerp(NIGHT_MIST, 0.6 * nf);
        post.veil = (post.veil ?? 0) + 0.03 * nf;
      }

      // mist banks in the colour of the hour's air
      const fc = post.fogColor;
      if (fc) {
        // between the hour's fog colour and the light: tone-on-tone with the distance fog, never pink
        const fl = (fc.x + fc.y + fc.z) / 3, ml = (MIST_MID.x + MIST_MID.y + MIST_MID.z) / 3;
        const k = fl / ml;
        mistTint.set(k * (0.6 + 0.4 * fc.x / Math.max(1e-4, fl)), k * (0.6 + 0.4 * fc.y / Math.max(1e-4, fl)), k * (0.6 + 0.4 * fc.z / Math.max(1e-4, fl)));
        mistTint.x = 0.55 * mistTint.x + 0.45 * (st.x + sh.x) * 0.5;
        mistTint.y = 0.55 * mistTint.y + 0.45 * (st.y + sh.y) * 0.5;
        mistTint.z = 0.55 * mistTint.z + 0.45 * (st.z + sh.z) * 0.5;
      }
      // zoomed far out the banks would read as specks: thin them. Each level lifts what is below by a tenth in its own
      // hue; the share of the mist colour stays thin at dawn and at night and grows in fog and rain
      const veil = 0.012 + 0.05 * W.fog + 0.025 * W.rain + 0.02 * W.storm + 0.015 * W.snow + 0.18 * nf;
      mist.set(mistAmount() * (0.45 + 0.55 * smoothstep(4, 10, rig.ppu)), mistTint, 0.1 + 0.15 * nf, veil);

      bowTint.set(0.45 + 0.55 * st.x, 0.45 + 0.55 * st.y, 0.45 + 0.55 * st.z).multiplyScalar(1 - 0.5 * night);
      bow.sync(view, U.uSunDir.value, bowTint);
    },
  };
  console.info(`[sky] built in ${Math.round(performance.now() - t0)} ms (${sea.count} sea puffs)`);
  return api;
}
