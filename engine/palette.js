import * as THREE from 'three';

// Colour ramps: the whole look is built from small hand-picked ramps, dark (shadow side, cooler)
// to light (sunlit, warmer), one set per season. Materials pick a tone from their ramp by light
// level with an ordered dither between neighbouring tones, which is what makes it read as pixel art.
//
// Ramps live in one texture: x = tone (0..7), y = ramp * 4 + season (0 spring, 1 summer, 2 autumn, 3 winter).
// Hex values are sRGB and come out unchanged under neutral light (the composite converts back to sRGB).
//
// Modules register their own ramps with defineRamp() before making materials, so nobody has to edit
// one shared list.
//
// Room for 1024 ramps: the texture is 8 x 4096 RGBA float (512 KB), well inside the 16384 texture limit
// of Apple GPUs. Shaders read it with texelFetch at int(rampIndex) * 4 + season and get the index from
// a float uniform or literal, so nothing packs a ramp index into 8 bits.

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const MAX_TONES = 8;
export const MAX_RAMPS = 1024;

const names = new Map(); // name -> index
const tones = []; // index -> tone count
const rows = []; // index -> [season][tone] = [r, g, b] linear

const data = new Float32Array(MAX_TONES * MAX_RAMPS * 4 * 4);
export const paletteTexture = new THREE.DataTexture(data, MAX_TONES, MAX_RAMPS * 4, THREE.RGBAFormat, THREE.FloatType);
paletteTexture.minFilter = paletteTexture.magFilter = THREE.NearestFilter;
paletteTexture.generateMipmaps = false;
paletteTexture.needsUpdate = true;

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
/** '#rrggbb' (sRGB) -> [r, g, b] linear. Parsed by hand so three's colour management can't convert it twice. */
export function hexToLinear(hex) {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.replace(/./g, (x) => x + x) : h, 16);
  return [toLinear(((v >> 16) & 255) / 255), toLinear(((v >> 8) & 255) / 255), toLinear((v & 255) / 255)];
}

/**
 * Register (or replace) a ramp. def is either one list of hex tones for every season, or an object
 * with spring / summer / autumn / winter lists (missing seasons fall back to summer). Returns the index.
 * Example: defineRamp('roofTile', ['#3a1a1a', '#5a2621', '#7c3626', '#9c4a2c', '#b9623a'])
 */
export function defineRamp(name, def) {
  const sets = Array.isArray(def) ? SEASONS.map(() => def) : SEASONS.map((s) => def[s] || def.all || def.summer || Object.values(def)[0]);
  const n = sets[0].length;
  if (n < 2 || n > MAX_TONES) throw new Error(`ramp ${name}: needs 2 to ${MAX_TONES} tones`);
  sets.forEach((s, i) => {
    if (s.length !== n) throw new Error(`ramp ${name}: season ${SEASONS[i]} has ${s.length} tones, expected ${n}`);
  });
  let idx = names.get(name);
  if (idx === undefined) {
    idx = rows.length;
    if (idx >= MAX_RAMPS) throw new Error(`ramp ${name}: too many ramps (the palette holds ${MAX_RAMPS})`);
    names.set(name, idx);
    rows.push(null);
    tones.push(n);
  }
  tones[idx] = n;
  rows[idx] = sets.map((s) => s.map(hexToLinear));
  rows[idx].forEach((set, season) => {
    for (let t = 0; t < MAX_TONES; t++) {
      const c = set[Math.min(t, n - 1)];
      const o = ((idx * 4 + season) * MAX_TONES + t) * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 1;
    }
  });
  paletteTexture.needsUpdate = true;
  return idx;
}

export function ramp(name) {
  const i = names.get(name);
  if (i === undefined) throw new Error(`unknown ramp "${name}"`);
  return i;
}
export const rampTones = (name) => tones[ramp(name)];
export const hasRamp = (name) => names.has(name);
export const rampNames = () => [...names.keys()];
/** sRGB hex of a ramp tone (for UI, particles, debugging). */
export function rampHex(name, tone, season = 1) {
  const set = rows[ramp(name)][season];
  const c = set[Math.max(0, Math.min(set.length - 1, tone))];
  const s = (v) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
  return '#' + [s(c[0]), s(c[1]), s(c[2])].map((v) => v.toString(16).padStart(2, '0')).join('');
}
/** linear [r, g, b] of a ramp tone */
export function rampLinear(name, tone, season = 1) {
  const set = rows[ramp(name)][season];
  return set[Math.max(0, Math.min(set.length - 1, tone))].slice();
}

// ---------------------------------------------------------------------------------------------
// Core ramps shared by every scene. Scene modules add their own.
// No near-black or pure white tones: the darkest sit at about lum 0.12-0.15, the brightest at about 0.87 (the
// composite's tone curve does the rest), so every surface stays in the references' soft, compressed range.

defineRamp('grass', {
  spring: ['#1b3027', '#26432d', '#345a33', '#457238', '#5a8a3e', '#76a248'],
  summer: ['#18271f', '#213628', '#2c4a2e', '#3a5e33', '#4c7239', '#638641'],
  autumn: ['#29291f', '#3b3b25', '#524f2a', '#6a6430', '#857b37', '#a19443'],
  winter: ['#2a3437', '#384545', '#4a5953', '#5e6f63', '#778876', '#94a38e'],
});
defineRamp('meadow', {
  spring: ['#1f3328', '#2c4a2f', '#3d6434', '#527d38', '#6b963f', '#8bae4b'],
  summer: ['#202f24', '#2d432a', '#3d5a2e', '#517134', '#6a873a', '#859c45'],
  autumn: ['#30301f', '#454224', '#5e5829', '#79712f', '#958a37', '#b0a146'],
  winter: ['#303b3d', '#40504d', '#536459', '#697a68', '#83937e', '#a0ad96'],
});
defineRamp('dirt', ['#3a2a25', '#56402f', '#735a3d', '#937650', '#b49568']);
defineRamp('path', ['#3a2f2a', '#51433a', '#6a5a4a', '#83725c', '#9c8a70']);
defineRamp('sand', ['#4f463d', '#6b604f', '#877a61', '#a29374', '#bcad8c']);
defineRamp('rock', ['#283135', '#3a4448', '#50595b', '#6b7170', '#8a8b83', '#a8a697']); // slate, not lavender
defineRamp('rockWarm', ['#2e2a2c', '#46403d', '#625a52', '#827768', '#a29581', '#c2b49c']);
defineRamp('snow', ['#5f6c86', '#77849f', '#919db5', '#acb6c9', '#c5ccd9', '#d8dde5']); // never pure white; lit snow sits on tone 4
defineRamp('soil', ['#2b1e1e', '#3d2823', '#53332a', '#6d4533', '#89593d']);
defineRamp('soilDark', ['#261c1d', '#2f2220', '#3d2a25', '#4f362c', '#634433']);
defineRamp('bark', ['#2a1f1e', '#3b2822', '#54382a', '#704c35', '#8c6342']);
// wood: weathered warm brown (lit planks land on #8a603f-#9c7049, about lum 0.41-0.47; seams no darker than #2e2420)
defineRamp('wood', ['#2e2420', '#3e2c24', '#55392a', '#6e4c33', '#8a603f', '#9c7049']);
defineRamp('woodLight', ['#4a3528', '#62452f', '#7a573b', '#916b47', '#a67d52']);
defineRamp('woodDark', ['#2c2423', '#34271f', '#433026', '#58402f']);
defineRamp('plaster', ['#6c6a62', '#8f8b7d', '#b0aa96', '#cbc4ab', '#dad1b8', '#e6dcc2']);
defineRamp('roofTile', ['#3a1a1a', '#5a2621', '#7c3626', '#9c4a2c', '#b9623a', '#d07f4e']);
defineRamp('stone', ['#2c3a33', '#3f4d42', '#566353', '#707a63', '#8b9075', '#a8a88a']); // olive grey, takes the landscape's green
defineRamp('metal', ['#202329', '#2b2e36', '#3c3f48', '#585a63']);
defineRamp('ink', ['#181d21', '#1e242a', '#272d34', '#31363f']);
defineRamp('cloud', ['#7b86a6', '#9aa5c0', '#b8c1d4', '#d2d9e6', '#e2e7ef']);
defineRamp('water', {
  spring: ['#17303a', '#1f3f4a', '#2a525a', '#37666b', '#4a7b7b', '#64928e'],
  summer: ['#162d3a', '#1d3c49', '#274f5b', '#33636c', '#45787d', '#5f9090'],
  autumn: ['#182c35', '#213a43', '#2c4c53', '#3a5f63', '#4d7373', '#678a86'],
  winter: ['#2a3c4a', '#38505e', '#4a6672', '#627e88', '#8199a0', '#a8bcc1'],
});
defineRamp('foam', ['#7aa4b0', '#a2c3c8', '#c4dbdb', '#dbeae8']);
defineRamp('white', ['#8e92a0', '#b2b5bf', '#cfd2d8', '#e2e4e8']);
