import * as THREE from 'three';
import { hexToLinear } from './palette.js';
import { U } from './material.js';
import { CameraRig } from './camera.js';

// Time of day, weather and season. Everything eases, so switching from day to rain to night or from
// summer to winter blends over a few seconds instead of popping.

export const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];
export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'];

const lin = (hex) => new THREE.Vector3(...hexToLinear(hex));
const mul = (hex, k) => lin(hex).multiplyScalar(k);
const srgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

// Keyframes by hour. Tints multiply the ramp colours (1 = as painted). Sky colours are linear.
// toe: the sRGB colour the composite lifts the island's blacks towards (teal by night); knee: luminance where the
// composite's soft shoulder starts easing the whites; ink: outline strength (lighter at night, like the references).
// Dawn and dusk keep their greens: the hour shows in the light's height and shadow length, the tints stay within
// about 10% of the day's. Night is moonlit slate-teal, flat (shade about 0.85 of the lit side) and lifted.
const KEYS = [
  { h: 0.0, sun: [0.36, 0.53, 0.55], shade: [0.31, 0.45, 0.49], sunAmt: 0.36, sky: 0.74, top: '#070b1c', mid: '#0f1836', bot: '#1d2450', fog: '#14222e', stars: 1, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.93, toe: '#0f1e1e', knee: 0.6, ink: 0.55 },
  { h: 4.6, sun: [0.36, 0.53, 0.55], shade: [0.31, 0.45, 0.49], sunAmt: 0.36, sky: 0.74, top: '#070b1c', mid: '#0f1836', bot: '#1d2450', fog: '#14222e', stars: 1, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.93, toe: '#0f1e1e', knee: 0.6, ink: 0.55 },
  { h: 5.6, sun: [0.84, 0.76, 0.72], shade: [0.54, 0.58, 0.7], sunAmt: 0.62, sky: 0.82, top: '#2a3571', mid: '#a46f8f', bot: '#f0b48c', fog: '#8f8a98', stars: 0.25, lamps: 0.7, grade: [1.01, 0.99, 0.99], sat: 0.95, toe: '#11201d', knee: 0.55, ink: 0.75 },
  { h: 6.6, sun: [1.12, 0.98, 0.84], shade: [0.74, 0.78, 0.92], sunAmt: 0.9, sky: 0.94, top: '#4d72b8', mid: '#e5a98f', bot: '#ffd7a8', fog: '#cdbdb0', stars: 0, lamps: 0.15, grade: [1.01, 1.0, 0.99], sat: 1.04, toe: '#11201a', knee: 0.5, ink: 0.95 },
  { h: 8.5, sun: [1.08, 1.0, 0.9], shade: [0.82, 0.88, 1.02], sunAmt: 1, sky: 1, top: '#5f95d8', mid: '#a9cbeb', bot: '#e6eef3', fog: '#c6d6e6', stars: 0, lamps: 0, grade: [1.0, 1.0, 1.0], sat: 1.08, toe: '#11201a', knee: 0.5, ink: 1 },
  { h: 12.5, sun: [1.04, 1.01, 0.95], shade: [0.84, 0.9, 1.04], sunAmt: 1, sky: 1, top: '#4f8ad6', mid: '#9ac3ec', bot: '#dceaf4', fog: '#c0d4e8', stars: 0, lamps: 0, grade: [1.0, 1.0, 1.0], sat: 1.08, toe: '#11201a', knee: 0.5, ink: 1 },
  { h: 16.0, sun: [1.1, 1.0, 0.86], shade: [0.82, 0.86, 1.02], sunAmt: 1, sky: 1, top: '#5288d2', mid: '#a6c4e6', bot: '#efe6dc', fog: '#cfd3dc', stars: 0, lamps: 0, grade: [1.01, 1.0, 0.99], sat: 1.08, toe: '#11201a', knee: 0.5, ink: 1 },
  { h: 18.0, sun: [1.15, 1.0, 0.82], shade: [0.8, 0.84, 1.0], sunAmt: 0.95, sky: 0.98, top: '#4a63ad', mid: '#dc9c98', bot: '#ffc887', fog: '#d6b4a2', stars: 0, lamps: 0.25, grade: [1.01, 1.0, 0.98], sat: 1.06, toe: '#11201a', knee: 0.5, ink: 0.95 },
  { h: 19.3, sun: [1.04, 0.88, 0.76], shade: [0.68, 0.72, 0.86], sunAmt: 0.8, sky: 0.92, top: '#232d66', mid: '#7a4f86', bot: '#e18470', fog: '#86758a', stars: 0.2, lamps: 0.8, grade: [1.0, 0.99, 0.99], sat: 0.98, toe: '#11201d', knee: 0.55, ink: 0.8 },
  { h: 20.4, sun: [0.41, 0.54, 0.58], shade: [0.33, 0.46, 0.51], sunAmt: 0.4, sky: 0.75, top: '#0c1330', mid: '#1c2350', bot: '#38356a', fog: '#18232f', stars: 0.85, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.92, toe: '#0f1e1e', knee: 0.6, ink: 0.6 },
  { h: 24.0, sun: [0.36, 0.53, 0.55], shade: [0.31, 0.45, 0.49], sunAmt: 0.36, sky: 0.74, top: '#070b1c', mid: '#0f1836', bot: '#1d2450', fog: '#14222e', stars: 1, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.93, toe: '#0f1e1e', knee: 0.6, ink: 0.55 },
].map((k) => ({ ...k, sun: new THREE.Vector3(...k.sun), shade: new THREE.Vector3(...k.shade), top: lin(k.top), mid: lin(k.mid), bot: lin(k.bot), fog: lin(k.fog), grade: new THREE.Vector3(...k.grade), toe: srgb(k.toe) }));

// What each weather does (blended by weight). Overcast light is diffuse rather than dim: the sun term stays at
// half or more, the shade side moves towards the lit side (see apply), and `dark` carries the dimming.
// veil: a flat share of the fog colour over everything (fog weather veils the trees as well as the ground).
// veilN: the veil at night (round F). Rain and storm keep half of theirs: over a moonlit night the dark fog colour
// pressed everything into one flat sheet (rain night edge 0.31 -> 0.33, storm night 0.28 -> 0.31, against clear
// nights at 0.31-0.39); fog and snow keep their full veil, it is what makes them read as fog and snow.
// mist: the height mist (composite). Round F cut it (fog 0.22 -> 0.1, rain and storm 0.05 -> 0.02, snow 0.12 -> 0.06):
// it drew a flat fog level with a contour edge over every hollow; the veil, the distance fog and the sky module's
// mist banks carry the weather, and on the island the composite keeps the mist to a thin, capped share.
const W = {
  clear: { sun: 1, sky: 1, cloud: 0.18, wet: 0, rain: 0, snowFall: 0, fog: 0.04, mist: 0.0, veil: 0, veilN: 0, wind: 0.32, grey: 0, dark: 1 },
  cloudy: { sun: 0.78, sky: 1.0, cloud: 0.62, wet: 0, rain: 0, snowFall: 0, fog: 0.1, mist: 0.05, veil: 0, veilN: 0, wind: 0.5, grey: 0.25, dark: 0.92 },
  rain: { sun: 0.52, sky: 1.06, cloud: 0.2, wet: 1, rain: 1, snowFall: 0, fog: 0.2, mist: 0.02, veil: 0.08, veilN: 0.04, wind: 0.65, grey: 0.55, dark: 0.8 },
  storm: { sun: 0.42, sky: 1.04, cloud: 0.2, wet: 1, rain: 1.4, snowFall: 0, fog: 0.26, mist: 0.02, veil: 0.1, veilN: 0.05, wind: 1.0, grey: 0.7, dark: 0.66 },
  fog: { sun: 0.55, sky: 1.0, cloud: 0.0, wet: 0.25, rain: 0, snowFall: 0, fog: 0.5, mist: 0.1, veil: 0.15, veilN: 0.15, wind: 0.12, grey: 0.45, dark: 0.92 },
  snow: { sun: 0.55, sky: 1.0, cloud: 0.3, wet: 0, rain: 0, snowFall: 1, fog: 0.22, mist: 0.06, veil: 0.06, veilN: 0.06, wind: 0.42, grey: 0.4, dark: 0.92 },
};

// How a grey weather lands on the island at night (round F): its dimming (`dark`), its cut of the key light (`sun`)
// and its greying of the light, the picture's saturation and the outlines (`grey`) come in at these shares of their
// day strength, and the shade side moves towards the lit side only `diffuse` as much as by day, so a rainy night
// keeps a clear night's moonlit modelling (shade about 0.85 of the lit side) instead of one flat dark sheet (rain at
// night: edge 0.279 -> 0.31, and 0.33 with W.veilN). The sky, stars, moon and fog colour keep the full weather. All 1 gives back the day
// rules at night. grey stays 1: at 0.5 the cloudy night board's saturation moved away from ref1's (0.39 -> 0.40
// against 0.37) for no gain in texture.
export const NIGHT_WEATHER = { dark: 0.5, sun: 0.5, grey: 1, diffuse: 0 };

// The key light (see docs/ARCHITECTURE.md, "Light and image"). It is camera-relative: its ground direction sits
// between screen-left and screen-up (`side` degrees up from screen-left), so the light always comes from the
// upper left of the screen and cast shadows fall to the lower right, whichever way the camera faces. The hour sets
// only the height: low and long at dawn and dusk, `sunPeak` at noon; the moon takes over around 20 h and 5 h
// with no jump in direction.
export const LIGHT = {
  sunPeak: 55, // degrees above the ground at noon
  sunLow: 6, // floor at sunrise and sunset
  side: [10, 24], // degrees from screen-left towards screen-up: low sun, high sun (ref1 morning measures about 18)
  moonEl: [24, 42], // the moon's height: rising and setting, at its highest
  moonSide: 26,
};

const smooth = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const _ax = { lx: -1, lz: 0, fx: 0, fz: -1 };

export class Env {
  constructor() {
    this.hour = 16.0;
    this.running = false; // let the day run
    this.dayMinutes = 20; // one full day in real minutes when running
    this.season = 1; // goal season 0..3
    this.seasonValue = 1; // eased, continuous
    this.weather = 'clear';
    this.weights = Object.fromEntries(WEATHERS.map((w) => [w, w === 'clear' ? 1 : 0]));
    this.snowCover = 0; // builds up while it snows, melts after
    this.night = 0; // 0 day .. 1 night by the clock (apply() writes it and U.uNight)
    this.wetness = 0;
    this.flash = 0;
    this.nextBolt = 6;
    this.time = 0;
    this.wind = new THREE.Vector2(0.8, 0.55).normalize();
    this.windStrength = 0.32;
    this.listeners = new Set();
    this.sunDir = new THREE.Vector3();
    this.moonScreen = new THREE.Vector2(0.18, 0.84); // upper left, where the moonlight comes from
    this.view = null; // a CameraRig the light follows (default: the active rig)
    this.post = {};
    // true when a scene module drives U.uCloudOffset (the cloud-shadow drift); apply() then leaves it alone
    this.cloudOffsetOwned = false;
    // goHour() time-lapse in progress: { from, to, d, t, dur } (d = signed hours to go), else null
    this.hourTween = null;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(type, data) {
    for (const f of this.listeners) f(type, data);
  }

  /** jump the clock to hour h (cancels a goHour time-lapse) */
  setHour(h) {
    this.hourTween = null;
    this._setHour(h);
  }
  _setHour(h) {
    this.hour = ((h % 24) + 24) % 24;
  }
  /**
   * Ease the clock to `hour` over `seconds` (a calm time-lapse), the short way round the clock;
   * advanced by update(). A later setHour() or goHour() cancels it. Without seconds it takes
   * 1.2 s plus 0.2 s per hour to go, at most 3.2 s.
   */
  goHour(hour, seconds) {
    if (!Number.isFinite(hour)) return;
    const to = ((hour % 24) + 24) % 24;
    let d = (((to - this.hour) % 24) + 24) % 24;
    if (d > 12) d -= 24;
    const dur = seconds ?? Math.min(3.2, 1.2 + Math.abs(d) * 0.2);
    if (!(dur > 0) || Math.abs(d) < 1e-4) {
      this.setHour(to);
      return;
    }
    this.hourTween = { from: this.hour, to, d, t: 0, dur };
  }
  /** the hour the clock is heading for: the end of a goHour time-lapse, else the hour now */
  get hourGoal() {
    return this.hourTween ? this.hourTween.to : this.hour;
  }
  setWeather(w) {
    if (!WEATHERS.includes(w)) return;
    if (w === 'rain' && Math.round(this.seasonValue) % 4 === 3) w = 'snow'; // winter rain falls as snow
    this.weather = w;
    this.emit('weather', w);
  }
  setSeason(s, instant = false) {
    this.season = ((s % 4) + 4) % 4;
    if (instant) this.seasonValue = this.season;
    this.emit('season', this.season);
  }
  /** jump everything to its goal (no easing): for stills and exports */
  settle() {
    if (this.hourTween) this.setHour(this.hourTween.to);
    for (const w of WEATHERS) this.weights[w] = w === this.weather ? 1 : 0;
    this.seasonValue = this.season;
    const winter = this.season === 3;
    this.snowCover = winter ? 1 : this.weather === 'snow' ? 0.9 : 0;
    this.wetness = this.weather === 'rain' || this.weather === 'storm' ? 1 : 0;
  }

  get seasonIndex() {
    return Math.round(this.seasonValue) % 4;
  }
  get isNight() {
    return this.hour < 5.8 || this.hour > 19.8;
  }

  update(dt) {
    this.time += dt;
    const tw = this.hourTween;
    if (tw) {
      // a goHour time-lapse drives the clock (smoothstep ease); the running day carries on after it
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      if (k >= 1) this.setHour(tw.to);
      else this._setHour(tw.from + tw.d * k * k * (3 - 2 * k));
    } else if (this.running) this._setHour(this.hour + (dt * 24) / (this.dayMinutes * 60));
    // weather weights ease
    const kw = 1 - Math.exp(-dt / 2.2);
    for (const w of WEATHERS) this.weights[w] += ((w === this.weather ? 1 : 0) - this.weights[w]) * kw;
    // season eases forward (always the short way round the year)
    let ds = ((this.season - this.seasonValue + 6) % 4) - 2;
    if (Math.abs(ds) > 1e-3) {
      const step = Math.sign(ds) * Math.min(Math.abs(ds), dt / 3.5);
      this.seasonValue = (this.seasonValue + step + 4) % 4;
    } else this.seasonValue = this.season;

    const mix = this.mixWeather();
    const winter = this.seasonWeight(3);
    const snowGoal = Math.max(winter * 0.95, mix.snowFall > 0.3 ? 0.95 : 0);
    const rate = snowGoal > this.snowCover ? dt / 25 : dt / 12;
    this.snowCover += Math.sign(snowGoal - this.snowCover) * Math.min(Math.abs(snowGoal - this.snowCover), rate);
    const wetGoal = Math.min(1, mix.wet);
    this.wetness += (wetGoal - this.wetness) * (1 - Math.exp(-dt / (wetGoal > this.wetness ? 6 : 20)));

    // lightning
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.weights.storm > 0.6) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.flash = 1;
        this.nextBolt = 5 + Math.random() * 9;
        this.emit('lightning', 1);
      }
    }
    this.windStrength = mix.wind;
    this.wind.set(Math.cos(this.time * 0.013) * 0.8 + 0.2, Math.sin(this.time * 0.011) * 0.6 + 0.5).normalize();
  }

  /** 0..1 weight of a season in the current blend */
  seasonWeight(s) {
    const d = Math.abs(((this.seasonValue - s + 6) % 4) - 2);
    return Math.max(0, 1 - d);
  }

  mixWeather() {
    const out = {};
    for (const k of Object.keys(W.clear)) {
      out[k] = 0;
      for (const w of WEATHERS) out[k] += W[w][k] * this.weights[w];
    }
    return out;
  }

  keyAt(h) {
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const t = THREE.MathUtils.clamp((h - a.h) / (b.h - a.h), 0, 1);
    const s = t * t * (3 - 2 * t);
    const L = (x, y) => x + (y - x) * s;
    const V = (x, y) => x.clone().lerp(y, s);
    return {
      sun: V(a.sun, b.sun), shade: V(a.shade, b.shade), sunAmt: L(a.sunAmt, b.sunAmt), sky: L(a.sky, b.sky),
      top: V(a.top, b.top), mid: V(a.mid, b.mid), bot: V(a.bot, b.bot), fog: V(a.fog, b.fog),
      stars: L(a.stars, b.stars), lamps: L(a.lamps, b.lamps), grade: V(a.grade, b.grade), sat: L(a.sat, b.sat),
      toe: V(a.toe, b.toe), knee: L(a.knee, b.knee), ink: L(a.ink, b.ink),
    };
  }

  /** The camera azimuth the light follows: env.view (a CameraRig) if set, else the active rig, else 45. */
  get viewAzimuth() {
    const r = this.view || CameraRig.active;
    return r ? r.azimuth : 45;
  }

  /**
   * Direction towards the key light (the sun by day, the moon by night) for hour h, seen from a camera at
   * azimuth az (degrees, default the active rig's). Camera-relative: always from the upper left of the screen.
   * Fills `out` when given (no allocation).
   */
  lightDir(h, az = this.viewAzimuth, out = new THREE.Vector3()) {
    const DEG = Math.PI / 180;
    const td = THREE.MathUtils.clamp((h - 5.2) / 15.0, 0, 1); // 0 sunrise .. 1 sunset
    const hh = h < 12 ? h + 24 : h;
    const tn = THREE.MathUtils.clamp((hh - 20.2) / 9.0, 0, 1); // 0 moonrise .. 1 moonset
    const arc = Math.sin(td * Math.PI);
    const elSun = Math.max(LIGHT.sunLow, arc * LIGHT.sunPeak);
    const sideSun = LIGHT.side[0] + (LIGHT.side[1] - LIGHT.side[0]) * arc;
    const elMoon = LIGHT.moonEl[0] + (LIGHT.moonEl[1] - LIGHT.moonEl[0]) * Math.sin(tn * Math.PI);
    // the moon takes over around sunset and sunrise; both share the screen side, so only the height eases
    const wm = Math.max(smooth(19.9, 20.5, h), 1 - smooth(4.9, 5.5, h));
    const el = (elSun + (elMoon - elSun) * wm) * DEG;
    const side = (sideSun + (LIGHT.moonSide - sideSun) * wm) * DEG;
    const a = CameraRig.screenAxes(az, _ax);
    const hx = a.lx * Math.cos(side) + a.fx * Math.sin(side);
    const hz = a.lz * Math.cos(side) + a.fz * Math.sin(side);
    return out.set(hx * Math.cos(el), Math.sin(el), hz * Math.cos(el)).normalize();
  }

  /** Write the shared material uniforms and the composite settings. */
  apply(post) {
    const k = this.keyAt(this.hour);
    const m = this.mixWeather();
    this.lightDir(this.hour, this.viewAzimuth, this.sunDir);
    U.uSunDir.value.copy(this.sunDir);
    // night by the clock (0 day .. 1 night, the sky and water modules' curve): a stormy afternoon is not night
    const h = this.hour;
    const night = THREE.MathUtils.clamp(1 - smooth(4.9, 6.4, h) + smooth(19.0, 20.5, h), 0, 1);
    this.night = night;
    U.uNight.value = night;
    const grey = m.grey;
    // a weather effect of size x by day comes in at `share` of it at night (NIGHT_WEATHER)
    const atNight = (x, share) => x * (1 - night + share * night);
    const dark = 1 - atNight(1 - m.dark, NIGHT_WEATHER.dark);
    const greyL = atNight(grey, NIGHT_WEATHER.grey); // the weather's greying of the island's light and colour
    const greyV = (v) => {
      const l = (v.x + v.y + v.z) / 3;
      return v.clone().lerp(new THREE.Vector3(l, l, l * 1.04), greyL).multiplyScalar(dark);
    };
    // overcast light is diffuse: the shade side comes up towards the lit side as the sky greys (by day; at night the
    // shade keeps its ratio to the moonlit side)
    const shade = k.shade.clone().lerp(k.sun.clone().multiplyScalar(0.9), atNight(Math.min(1, grey * 0.8), NIGHT_WEATHER.diffuse));
    U.uSunTint.value.copy(greyV(k.sun));
    U.uShadeTint.value.copy(greyV(shade));
    U.uSunAmt.value = k.sunAmt * (1 - atNight(1 - m.sun, NIGHT_WEATHER.sun));
    U.uSkyAmt.value = k.sky * m.sky;
    U.uLamps.value = Math.max(k.lamps, Math.min(0.6, (m.grey - 0.3) * 1.2));
    U.uSnow.value = this.snowCover;
    U.uWet.value = this.wetness;
    U.uRain.value = Math.min(1, m.rain);
    U.uWeatherDark.value = dark;
    U.uWeatherGrey.value = m.grey;
    U.uCloudShadow.value = m.cloud * Math.min(1, k.sunAmt * 1.2);
    U.uWind.value.set(this.wind.x, this.wind.y, this.windStrength, this.time);
    if (!this.cloudOffsetOwned) U.uCloudOffset.value.set(this.time * 0.011 * this.wind.x, this.time * 0.011 * this.wind.y);
    U.uSeason.value = this.seasonValue;

    const skyGrey = (v) => v.clone().lerp(new THREE.Vector3(1, 1, 1).multiplyScalar((v.x + v.y + v.z) / 3 * 1.05), grey * 0.85).multiplyScalar(0.55 + 0.45 * m.dark);
    post.skyTop = skyGrey(k.top);
    post.skyMid = skyGrey(k.mid);
    post.skyBottom = skyGrey(k.bot);
    post.stars = k.stars * (1 - Math.min(1, grey * 1.3));
    post.fogColor = skyGrey(k.fog).multiplyScalar(1 - 0.22 * grey); // overcast air is a darker grey, not a pale wash
    post.fog = m.fog;
    // height mist: the weather's (W.mist) plus a thin dawn term, a quarter of round D's 0.18 (round E cut it in sky.js,
    // round F moved the cut here): the sky module's mist banks carry the dawn mist, patchy, over open ground and water
    post.mist = m.mist + (h > 4.8 && h < 8.2 ? 0.045 * Math.sin(((h - 4.8) / 3.4) * Math.PI) : 0);
    post.grade = k.grade;
    post.saturation = k.sat * (1 - greyL * 0.18);
    post.flash = this.flash * this.weights.storm;
    post.moon = this.hour < 5.4 || this.hour > 19.6 ? Math.min(1, Math.min(Math.abs(this.hour - 5.4), Math.abs(this.hour - 19.6)) * 2) * (1 - grey) : 0;
    post.lamps = U.uLamps.value;
    // light and image (composite): a flat fog veil (W.veilN at night), the black lift colour, the whites' knee,
    // outline strength, and the moon disc on the same side of the screen as the moonlight
    post.veil = m.veil + (m.veilN - m.veil) * night;
    post.toe = k.toe;
    // snow lies: a higher knee so snowfields aren't grey. Autumn days are high-key like ref3's pale straw meadow
    // (round D: the autumn-sheep board's p90 0.651 -> 0.681 against 0.697, mean 0.500 -> 0.515 against 0.521), so
    // their knee sits 0.06 higher by day; nights and the other seasons keep theirs
    const dayK = THREE.MathUtils.clamp((k.sunAmt - 0.5) / 0.4, 0, 1);
    post.knee = k.knee + 0.06 * this.snowCover + 0.06 * this.seasonWeight(2) * dayK;
    post.ink = k.ink * (1 - 0.25 * greyL);
    post.moonPos = this.moonScreen;
    this.post = post;
    return post;
  }
}
