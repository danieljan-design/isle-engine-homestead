import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { defineRamp, ramp, rampTones } from '../../engine/palette.js';
import { Builder, at, boxC, vary } from '../../engine/geo.js';
import { vnoise } from '../../engine/noise.js';

// Buildings kit: the module's own colour ramps, its materials and a few modelling helpers that every
// building file shares (a transform-stack builder, beams, roof slopes, windows, doors, flower boxes).

// ---------------------------------------------------------------------------------------------
// colour ramps (all prefixed bld.)

const R = (name, def) => defineRamp(`bld.${name}`, def);

// Round B (Nov 6): one weathered warm-wood family, olive-grey stone, one terracotta roof family with umber darks,
// muted paints, and plaster whose bottom tones are warm umber and mauve: at night (see nightShade below) unlit
// walls fall onto them, so they stay warm and dark instead of going cold and pale.
R('plaster', {
  spring: ['#604036', '#56603d', '#6b724e', '#888d68', '#a6a582', '#c2bc9c', '#d6ceb2'],
  summer: ['#604036', '#56603d', '#6b724e', '#888d68', '#a6a582', '#c2bc9c', '#d6ceb2'],
  autumn: ['#62413a', '#5c5f40', '#707150', '#8c8b6c', '#aaa586', '#c4baa0', '#d6cbb0'],
  winter: ['#5c4242', '#5a6250', '#6c7462', '#8b9182', '#aaab9e', '#c7c5b9', '#d8d6cc'],
});
R('timber', ['#2a2122', '#33261f', '#433026', '#55392b', '#684834']);
R('wood', ['#2e2420', '#3e2c24', '#53392a', '#6a4a32', '#82593b', '#966c48']);
R('woodWarm', ['#32251f', '#47312a', '#5c4333', '#70492f', '#85583a', '#9a6a45']);
R('woodGrey', ['#2c2626', '#403530', '#574a3e', '#6e5d4b', '#85725c', '#9a866c']);
R('roof', {
  spring: ['#2e2220', '#45302a', '#5f3a2c', '#7a4430', '#924d34', '#a5643f'],
  summer: ['#2e2220', '#45302a', '#5f3a2c', '#7a4430', '#924d34', '#a5643f'],
  autumn: ['#302220', '#4a302a', '#663c2c', '#82472f', '#9b5334', '#b06a40'],
  winter: ['#2f2526', '#46332e', '#5e3d32', '#784836', '#8f553c', '#a26a4a'],
});
R('lichen', {
  spring: ['#3a2a22', '#55402e', '#74583b', '#8e6c46', '#a07a50'],
  summer: ['#3a2a22', '#55402e', '#74583b', '#8e6c46', '#a07a50'],
  autumn: ['#3c2a20', '#58402c', '#785a38', '#927044', '#a6804e'],
  winter: ['#3a3032', '#524540', '#6a5c50', '#82735f', '#998b72'],
});
R('moss', {
  spring: ['#27321f', '#384a27', '#4f6430', '#687d3a', '#87984a'],
  summer: ['#252f1f', '#354526', '#4a5c2e', '#617337', '#7d8c45'],
  autumn: ['#2d2e1e', '#424224', '#5a582b', '#747032', '#8f883d'],
  winter: ['#2c3230', '#3d4540', '#4f5a50', '#636e60', '#7a8474'],
});
R('stone', ['#283937', '#2f4238', '#465c45', '#5c6647', '#7a7d5e', '#9a9775']);
R('stoneWarm', ['#2e3532', '#3e4a40', '#56604c', '#6e7357', '#8a8a6a', '#a6a283']);
R('shutter', {
  spring: ['#22302d', '#2f4440', '#3d5751', '#4f6b60', '#65806f', '#7f9784'],
  summer: ['#22302d', '#2f4440', '#3d5751', '#4f6b60', '#65806f', '#7f9784'],
  autumn: ['#22302d', '#2f4440', '#3d5751', '#4f6b60', '#65806f', '#7f9784'],
  winter: ['#24302f', '#324442', '#405654', '#526a64', '#687f76', '#80958a'],
});
R('glass', ['#1a1b24', '#262833', '#363944', '#4b4d55']);
R('glint', ['#4d5866', '#6e7c8a', '#95a3ae', '#c2ccd2']);
R('curtain', ['#5e4a3c', '#8d7056', '#bb9a74', '#dfc49a']);
R('iron', ['#1d1e22', '#26272d', '#33353c', '#45474f']);
R('interior', ['#1a1210', '#221814', '#2c1f18', '#38281e']);
R('lamp', ['#7a4c1c', '#b8782c', '#eab04a', '#ffe08c']);
R('soil', ['#2b1e1e', '#3d2823', '#4d3226', '#5e3e2d']);
R('leaf', {
  spring: ['#1d2f26', '#2a4a30', '#3d6a37', '#578b42', '#78a752'],
  summer: ['#1d2c25', '#28442e', '#375f34', '#4d7a3c', '#689548'],
  autumn: ['#2e2a1c', '#47401f', '#645726', '#80702f', '#9c873c'],
  winter: ['#2a2826', '#3a3632', '#4b453e', '#5d564c', '#6f675a'],
});
R('petalRed', {
  spring: ['#5a2224', '#88342f', '#ad4a3a', '#c4684c'],
  summer: ['#5a2224', '#88342f', '#ad4a3a', '#c4684c'],
  autumn: ['#5a2a1c', '#874020', '#a9602e', '#c08048'],
  winter: ['#3a2e2c', '#4b3d38', '#5d4c44', '#6f5c52'],
});
R('petalPink', {
  spring: ['#58303e', '#83495e', '#a8687e', '#c08c98'],
  summer: ['#58303e', '#83495e', '#a8687e', '#c08c98'],
  autumn: ['#5a2c34', '#86444a', '#a8645c', '#c08670'],
  winter: ['#3b3034', '#4c3e42', '#5e4e50', '#706060'],
});
R('petalWhite', {
  spring: ['#6c6e6c', '#94958c', '#b9b6a4', '#d2ccb6'],
  summer: ['#6c6e6c', '#94958c', '#b9b6a4', '#d2ccb6'],
  autumn: ['#757062', '#9b9382', '#bcb29c', '#d0c5ac'],
  winter: ['#55524e', '#67635c', '#79746a', '#8b8578'],
});
R('petalYellow', {
  spring: ['#6e5420', '#9c7a2c', '#c09a40', '#d6b65c'],
  summer: ['#6e5420', '#9c7a2c', '#c09a40', '#d6b65c'],
  autumn: ['#704618', '#9c6424', '#bc842e', '#d09e48'],
  winter: ['#4a4236', '#5c5242', '#6e624e', '#80725a'],
});
R('petalBlue', {
  spring: ['#34345a', '#4a4e86', '#6670a6', '#8890c0'],
  summer: ['#34345a', '#4a4e86', '#6670a6', '#8890c0'],
  autumn: ['#3a2c54', '#584080', '#745c9a', '#9280b0'],
  winter: ['#363440', '#46434e', '#56525c', '#66626a'],
});
R('hay', ['#4e3e24', '#6e5a32', '#8f7842', '#ad9454', '#c4aa68', '#d4bc7e']);
R('thatch', ['#3a2e25', '#5e4a34', '#8f7248', '#bc935c', '#d2aa74', '#dcb984']);
R('sack', ['#463728', '#67533e', '#8b7354', '#a68d68', '#bea682']);
R('rope', ['#45372a', '#6a5638', '#8f764c', '#ab9060']);
R('honey', ['#5a2c0a', '#8a4a0e', '#bf7416', '#e6a42c', '#f7cf5e']);
// hive paints: low-saturation, close tones (cream, sage, a dusty blue and ochre); no candy stripes
R('paintBlue', ['#3a4450', '#4f5d6a', '#677785', '#8292a0', '#9fadb8']);
R('paintYellow', ['#5a4a30', '#7a6540', '#9a8252', '#b59c66', '#c9b27c']);
R('paintMint', ['#454d3c', '#5c6650', '#757f66', '#8f987c', '#a8af94']); // sage, leaning olive (blue-grey in shade otherwise)
R('paintCream', ['#55443c', '#6e665a', '#8a8473', '#a8a08b', '#c2b9a1', '#d2c9b0']);
R('paintRed', ['#3a1a1a', '#592822', '#78382c', '#964c38', '#b0664a', '#c6845e']);
R('board', ['#5c5a58', '#7f7b72', '#a59d8a', '#c6bda2', '#ddd3b6', '#ece4c8']);
R('cap', ['#2a2122', '#3b2d27', '#4f3c31', '#64503f', '#7a6450', '#8e7760']);
R('shingle', {
  spring: ['#27221f', '#3b322d', '#54473d', '#6e5c4c', '#88735d', '#a08a70'],
  summer: ['#27221f', '#3b322d', '#54473d', '#6e5c4c', '#88735d', '#a08a70'],
  autumn: ['#29221e', '#3e322b', '#58473a', '#725d49', '#8c745a', '#a48b6c'],
  winter: ['#2a2629', '#3c3536', '#524843', '#6a5d54', '#837466', '#9b8b7a'],
});
R('pot', ['#47231c', '#663324', '#86462f', '#a35b3c', '#b87250']);
R('egg', ['#857462', '#b9a78e', '#e1d3ba', '#f6eedc']);
R('water', ['#0e1a20', '#152630', '#1d3440', '#284650']);
R('seedling', {
  spring: ['#1e3a22', '#2c5a2c', '#447e36', '#5f9a44', '#7cb256'],
  summer: ['#1e3a22', '#2c5a2c', '#447e36', '#5f9a44', '#7cb256'],
  autumn: ['#2e3a1e', '#465a28', '#627834', '#7c9440', '#98ac52'],
  winter: ['#1e3428', '#2a4a34', '#3c6440', '#527e4c', '#6c985c'],
});
R('canvas', ['#5f5a52', '#8a8274', '#b2a994', '#cfc4ac', '#e0d6bf']);
R('zinc', ['#262d33', '#353f45', '#48565c', '#5f7174', '#7a8d8c', '#98aaa6']);
// chicken wire and cold-frame glass: sparse dots in close, dark olive-grey tones (never brighter than the lawn)
R('wire', ['#262d27', '#323b31', '#3f493b', '#4c5747']);
R('pane', ['#2a353a', '#36464c', '#46585e', '#586c70']);
R('ash', ['#4a4c54', '#6e7078', '#9496a0', '#bcbec6', '#dcdee4']);

// ---------------------------------------------------------------------------------------------
// materials (shared option objects, so identical ones come out of the material cache)
//
// Seams and mortar run at about half strength (patternAmt 0.5: half a tone or so, broken up by the dither), soft
// things (thatch, hay, leaves) carry an outline weight under 0.8 so their sunlit rims stay clean, and the glass
// glows only a little: window light reads as the lamp pools on the walls and the ground, not as a bloom.

/** materials whose light level falls at night when no lamp reaches them (base lift, drop at full night) */
const NIGHT_DROP = [];
export function makeKit() {
  const M = {};
  const mk = (k, o) => (M[k] = makeMaterial(o));
  const mv = (k, o) => (M[k] = makeVaryingMaterial(o));
  mk('plaster', { ramp: 'bld.plaster', grain: 0.5, mottle: 0.6, mottleScale: 1.9, sunK: 0.72, skyK: 0.14, lift: 0.0 });
  mv('timber', { ramp: 'bld.timber', grain: 0.4, mottle: 0.3, mottleScale: 2.4, sunK: 0.55, skyK: 0.22, lift: 0.05 });
  // roof tiles (per-tile quads, tones per tile) and the smooth tile roof (pattern) share the terracotta family
  mv('tile', { ramp: 'bld.roof', ramp2: 'bld.lichen', grain: 0.75, mottle: 0.5, mottleScale: 2.6, sunK: 0.5, skyK: 0.2, lift: 0.0, speckle: 1.4 });
  mv('roof', { ramp: 'bld.roof', ramp2: 'bld.lichen', grain: 0.45, mottle: 0.6, mottleScale: 2.1, pattern: 'tiles', patternSize: [0.4, 0.26], patternAmt: 0.32, sunK: 0.5, skyK: 0.2, lift: 0.0 });
  mv('ridge', { ramp: 'bld.roof', grain: 0.35, mottle: 0.5, mottleScale: 2.0, sunK: 0.5, skyK: 0.25, lift: -0.04 });
  mk('stone', { ramp: 'bld.stone', grain: 0.45, mottle: 0.4, mottleScale: 1.3, pattern: 'stones', patternSize: [0.34, 0.34], patternAmt: 0.5, lift: 0.03 });
  mk('stoneSmall', { ramp: 'bld.stone', grain: 0.45, mottle: 0.4, mottleScale: 1.6, pattern: 'stones', patternSize: [0.26, 0.26], patternAmt: 0.5, lift: 0.04 });
  mk('stoneWarm', { ramp: 'bld.stoneWarm', grain: 0.45, mottle: 0.45, mottleScale: 1.2, pattern: 'stones', patternSize: [0.36, 0.36], patternAmt: 0.5, lift: 0.03 });
  mv('rock', { ramp: 'bld.stone', grain: 0.45, mottle: 0.3, mottleScale: 2.0, flat: true, lift: 0.03 });
  mk('deck', { ramp: 'bld.wood', grain: 0.35, mottle: 0.35, mottleScale: 1.4, pattern: 'planks', patternSize: [1.7, 0.2], patternAmt: 0.5, lift: 0.04 });
  mv('wood', { ramp: 'bld.wood', grain: 0.36, mottle: 0.3, mottleScale: 2.0, pattern: 'streaks', patternSize: [0.22, 1.2], patternAmt: 0.2, lift: 0.03 });
  mk('planks', { ramp: 'bld.woodWarm', grain: 0.35, mottle: 0.35, mottleScale: 1.5, pattern: 'planks', patternSize: [2.2, 0.2], patternAmt: 0.5, lift: 0.03 });
  mk('planksDark', { ramp: 'bld.wood', grain: 0.35, mottle: 0.3, mottleScale: 1.5, pattern: 'planks', patternSize: [2.0, 0.22], patternAmt: 0.45, lift: -0.05 });
  mv('warm', { ramp: 'bld.woodWarm', grain: 0.36, mottle: 0.3, mottleScale: 2.0, pattern: 'streaks', patternSize: [0.2, 1.0], patternAmt: 0.22, lift: 0.03 });
  // the coop's boards: the same warm wood, its own material so it can keep its local colour at night (see nightShade)
  mv('coopWall', { ramp: 'bld.woodWarm', grain: 0.36, mottle: 0.3, mottleScale: 2.0, pattern: 'streaks', patternSize: [0.2, 1.0], patternAmt: 0.22, lift: 0.031 });
  mv('grey', { ramp: 'bld.woodGrey', grain: 0.4, mottle: 0.35, mottleScale: 1.8, pattern: 'streaks', patternSize: [0.2, 1.0], patternAmt: 0.22 });
  mk('greyPlanks', { ramp: 'bld.woodGrey', grain: 0.36, mottle: 0.35, mottleScale: 1.5, pattern: 'planks', patternSize: [2.0, 0.2], patternAmt: 0.5 });
  mv('shutter', { ramp: 'bld.shutter', grain: 0.3, mottle: 0.3, mottleScale: 2.2, sunK: 0.5, skyK: 0.22, lift: 0.03 });
  mk('glass', { ramp: 'bld.glass', grain: 0.12, emissive: [1.05, 0.72, 0.36], emissiveDay: 0.5, emissiveNight: 1.0, glow: 0.1, snow: 0, wet: 0, sunK: 0.25, skyK: 0.3, speckle: 0 });
  mk('glint', { ramp: 'bld.glint', grain: 0.15, emissive: [0.9, 0.62, 0.3], emissiveDay: 0.05, emissiveNight: 0.9, glow: 0.1, snow: 0, wet: 0, sunK: 0.3, skyK: 0.45, lift: 0.1, speckle: 0 });
  mk('curtain', { ramp: 'bld.curtain', grain: 0.22, emissive: [0.55, 0.36, 0.17], emissiveDay: 0.2, emissiveNight: 0.75, glow: 0.04, snow: 0, wet: 0, lift: 0.05, speckle: 0.5 });
  mk('iron', { ramp: 'bld.iron', grain: 0.2, sunK: 0.55, skyK: 0.25, snow: 0.5 });
  mk('dark', { ramp: 'bld.interior', grain: 0.4, snow: 0, wet: 0, outline: 0.3, shadowRecv: 0.2, lift: -0.05 });
  mk('interior', { ramp: 'bld.interior', grain: 0.4, emissive: [0.55, 0.3, 0.12], emissiveDay: 0.04, emissiveNight: 0.7, glow: 0.06, snow: 0, wet: 0, outline: 0.3, shadowRecv: 0.2 });
  mk('lamp', { ramp: 'bld.lamp', grain: 0.1, emissive: [2.2, 1.45, 0.62], emissiveDay: 0.06, emissiveNight: 1.0, glow: 0.8, snow: 0, wet: 0, outline: 0.5, speckle: 0 });
  mk('soil', { ramp: 'bld.soil', grain: 0.6, mottle: 0.3, mottleScale: 3.0, outline: 0.4 });
  mv('leaf', { ramp: 'bld.leaf', grain: 0.5, mottle: 0.3, mottleScale: 3.0, wrap: 0.3, sunK: 0.55, skyK: 0.22, wind: 0.02, windHeight: 0.5, outline: 0.7, snow: 0.8 });
  for (const c of ['Red', 'Pink', 'White', 'Yellow', 'Blue']) {
    mv(`petal${c}`, { ramp: `bld.petal${c}`, grain: 0.3, wrap: 0.3, sunK: 0.5, skyK: 0.25, lift: 0.06, wind: 0.025, windHeight: 0.5, outline: 0.6, snow: 0.6 });
  }
  mk('hay', { ramp: 'bld.hay', grain: 0.55, mottle: 0.45, mottleScale: 2.5, pattern: 'streaks', patternSize: [0.12, 0.5], patternAmt: 0.6, wrap: 0.2, lift: -0.04, outline: 0.7 });
  mv('hayLoose', { ramp: 'bld.hay', grain: 0.6, mottle: 0.5, mottleScale: 3.0, wrap: 0.3, flat: true, outline: 0.6, lift: -0.08, sunK: 0.45 });
  // golden thatch: the warmest light mass on the shelter; short straw streaks, a soft outline
  mk('thatch', { ramp: 'bld.thatch', grain: 0.6, mottle: 0.7, mottleScale: 1.6, pattern: 'streaks', patternSize: [0.12, 0.4], patternAmt: 1.1, lift: -0.13, sunK: 0.5, skyK: 0.2, wrap: 0.15, outline: 0.7 });
  mv('sack', { ramp: 'bld.sack', grain: 0.45, mottle: 0.3, mottleScale: 3.0, wrap: 0.2, flat: true, outline: 0.7 });
  mk('rope', { ramp: 'bld.rope', grain: 0.4, snow: 0.3 });
  mk('honey', { ramp: 'bld.honey', grain: 0.2, emissive: [0.4, 0.2, 0.03], emissiveDay: 0.25, emissiveNight: 0.1, glow: 0.1, snow: 0, lift: 0.05 });
  mv('blue', { ramp: 'bld.paintBlue', grain: 0.3, mottle: 0.25, mottleScale: 2.5, pattern: 'planks', patternSize: [3.0, 0.18], patternAmt: 0.35, lift: 0.02 });
  mv('yellow', { ramp: 'bld.paintYellow', grain: 0.3, mottle: 0.25, mottleScale: 2.5, pattern: 'planks', patternSize: [3.0, 0.18], patternAmt: 0.35, lift: 0.02 });
  mv('mint', { ramp: 'bld.paintMint', grain: 0.3, mottle: 0.25, mottleScale: 2.5, pattern: 'planks', patternSize: [3.0, 0.18], patternAmt: 0.35, lift: 0.02 });
  // hive bodies: cream boxes, every other one blended a little towards sage (ramp2), close tones
  mv('hive', { ramp: 'bld.paintCream', ramp2: 'bld.paintMint', grain: 0.3, mottle: 0.3, mottleScale: 2.2, pattern: 'planks', patternSize: [3.0, 0.2], patternAmt: 0.3, lift: 0.04 });
  mv('cream', { ramp: 'bld.paintCream', grain: 0.3, mottle: 0.25, mottleScale: 2.5, lift: 0.04 });
  mv('redPaint', { ramp: 'bld.paintRed', grain: 0.35, mottle: 0.35, mottleScale: 1.6, pattern: 'planks', patternSize: [2.4, 0.2], patternAmt: 0.5 });
  mk('board', { ramp: 'bld.board', grain: 0.38, mottle: 0.45, mottleScale: 1.4, pattern: 'planks', patternSize: [4.0, 0.24], patternAmt: 0.5, sunK: 0.5, skyK: 0.2 });
  mv('cap', { ramp: 'bld.cap', grain: 0.45, mottle: 0.5, mottleScale: 1.6, pattern: 'tiles', patternSize: [0.3, 0.22], patternAmt: 0.35 });
  mv('shingle', { ramp: 'bld.shingle', ramp2: 'bld.moss', grain: 0.45, mottle: 0.6, mottleScale: 1.4, pattern: 'tiles', patternSize: [0.3, 0.22], patternAmt: 0.4 });
  mv('pot', { ramp: 'bld.pot', grain: 0.3, mottle: 0.3, mottleScale: 3.0 });
  mk('egg', { ramp: 'bld.egg', grain: 0.15, wrap: 0.3, lift: 0.06, snow: 0, speckle: 0.5 });
  mk('water', { ramp: 'bld.water', grain: 0.3, snow: 0, outline: 0.2, sunK: 0.3, skyK: 0.4, speckle: 0 });
  mv('seedling', { ramp: 'bld.seedling', grain: 0.4, wrap: 0.3, wind: 0.015, windHeight: 0.2, outline: 0.5, snow: 0 });
  mv('canvas', { ramp: 'bld.canvas', grain: 0.35, mottle: 0.3, mottleScale: 2.0, flat: true, doubleSide: true });
  mv('zinc', { ramp: 'bld.zinc', grain: 0.3, mottle: 0.35, mottleScale: 2.4, sunK: 0.55, skyK: 0.22 });
  M.wire = screenMaterial({ ramp: 'bld.wire', kind: 'mesh', lift: 0.0 });
  M.pane = screenMaterial({ ramp: 'bld.pane', kind: 'glass', lift: 0.04 });
  // unlit plaster, painted boards and hive paint fall about two tones at night onto their warm dark tones; the
  // coop's wood goes the other way (round C): a little lighter, so it sits on its warmer, more saturated tones and
  // stays red-brown under the moonlight, like the reference's coops, where it went grey umber
  NIGHT_DROP.length = 0;
  for (const [k, drop] of [['plaster', 0.24], ['board', 0.22], ['cream', 0.18], ['hive', 0.18], ['canvas', 0.12], ['coopWall', -0.07]]) {
    const m = M[k];
    if (m && !NIGHT_DROP.some((e) => e.m === m)) NIGHT_DROP.push({ m, lift: m.uniforms.uLift.value, drop });
  }
  return M;
}

/**
 * Night shade for the kit's pale materials: from dusk to dawn their light level falls (night 0..1, from the hour),
 * so walls no lamp reaches sit on their warm umber and mauve tones; lamp light (lampQ) still lifts the wall
 * round a lit window or lantern in stepped warm rings. Call once a frame (allocates nothing).
 */
export function nightShade(night) {
  for (const e of NIGHT_DROP) e.m.uniforms.uLift.value = e.lift - e.drop * night;
}

/** 0 by day .. 1 at night, eased over dusk (19.3-20.4 h) and dawn (4.6-5.6 h), like the engine's light keys */
export function nightAmount(h) {
  const s = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return h >= 12 ? s(19.0, 20.4, h) : 1 - s(4.6, 5.8, h);
}

// ---------------------------------------------------------------------------------------------
// see-through surfaces without transparency: chicken wire and glass as a sparse 25% dot lattice of single pixels
// in dark close tones. World-locked, so the pattern never crawls.

const SCREEN_VERT = /* glsl */ `
out vec3 vN;
out vec3 vW;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const SCREEN_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform sampler2D uPalette;
uniform float uSeason;
uniform vec2 uPixOrigin;
uniform float uPass;
uniform vec3 uSunDir;
uniform float uSunAmt;
uniform vec3 uSunTint;
uniform vec3 uShadeTint;
uniform float uSkyAmt;
uniform float uRampRow;
uniform float uTones;
uniform float uKind;
uniform float uLift;
uniform float uSnow;
uniform float uLamps;
in vec3 vN;
in vec3 vW;
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  // a sparse 25% dot lattice (every other pixel in both directions): the mesh or pane reads as a faint veil
  // over what is behind it, not as a bright grid; glass is offset by one pixel so the two never line up
  int ox = uKind < 0.5 ? 0 : 1;
  if (((pix.x + ox) & 1) != 0 || ((pix.y + ox) & 1) != 0) discard;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  // same light rule as makeMaterial (base + sky + sun), so mesh and glass sit in the scene by day and night
  float sun = max(dot(N, uSunDir), 0.0) * uSunAmt;
  float lv = 0.12 + 0.18 * uSkyAmt * (0.5 + 0.5 * N.y) + 0.42 * sun + uLift;
  // glass: a few brighter streaks where the sky reflects (by day only)
  if (uKind > 0.5) lv += step(0.86, fract((vW.x + vW.z) * 1.7 + vW.y * 0.9)) * 0.18 * uSunAmt * (1.0 - uLamps);
  int bi = (pix.y & 3) * 4 + (pix.x & 3);
  int bm[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  float bay = (float(bm[bi]) + 0.5) / 16.0;
  float t = min(floor(clamp(lv, 0.0, 1.0) * (uTones - 1.0) + bay), uTones - 1.0);
  int season = int(floor(mod(uSeason, 4.0)));
  vec3 col = texelFetch(uPalette, ivec2(int(t), int(uRampRow) * 4 + season), 0).rgb;
  if (uKind > 0.5 && uSnow > 0.3 && N.y > 0.5) col = mix(col, vec3(0.85, 0.88, 0.92), 0.6);
  col *= mix(uShadeTint, uSunTint, step(0.15, sun / max(uSunAmt, 1e-3)));
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  oColor = vec4(col, 0.0);
  oNormal = vec4(vn * 0.5 + 0.5, 0.0);
}
`;
const screenCache = new Map();
export function screenMaterial({ ramp: name, kind = 'mesh', lift = 0 }) {
  const key = `${name}|${kind}|${lift}`;
  if (screenCache.has(key)) return screenCache.get(key);
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SCREEN_VERT,
    fragmentShader: SCREEN_FRAG,
    uniforms: {
      uPalette: U.uPalette, uSeason: U.uSeason, uPixOrigin: U.uPixOrigin, uPass: U.uPass, uSunDir: U.uSunDir,
      uSunAmt: U.uSunAmt, uSunTint: U.uSunTint, uShadeTint: U.uShadeTint, uSkyAmt: U.uSkyAmt, uSnow: U.uSnow, uLamps: U.uLamps,
      uRampRow: { value: ramp(name) }, uTones: { value: rampTones(name) }, uKind: { value: kind === 'mesh' ? 0 : 1 }, uLift: { value: lift },
    },
    side: THREE.DoubleSide,
  });
  m.userData.isle = { ramp: name, screen: kind };
  screenCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------------------------
// modelling helpers

const DEG = Math.PI / 180;
export { DEG };

/** a transform-stack wrapper around Builder: push/pop frames, add boxes and beams in the current frame */
export class Part {
  constructor(name = 'part') {
    this.name = name;
    this.b = new Builder();
    this.m = new THREE.Matrix4();
    this.st = [];
  }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
    this.st.push(this.m.clone());
    this.m.multiply(at(x, y, z, ry, s, rx, rz));
    return this;
  }
  pop() {
    this.m = this.st.pop();
    return this;
  }
  /** push a ready-made frame matrix (for structures hosted inside another's part) */
  pushMatrix(m) {
    this.st.push(this.m.clone());
    this.m.multiply(m);
    return this;
  }
  /** geometry at (x, y, z) with rotation (Y, then X, then Z) in the current frame */
  add(g, mat, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
    this.b.add(g, mat, this.m.clone().multiply(at(x, y, z, ry, s, rx, rz)));
    return this;
  }
  /** geometry with per-vertex variation computed in the part's space: fn(x, y, z) -> [light, blend] */
  addVar(g, mat, fn, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const n = g.index ? g.toNonIndexed() : g.clone();
    n.applyMatrix4(this.m.clone().multiply(at(x, y, z, ry, 1, rx, rz)));
    const p = n.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const [l, b] = fn(p.getX(i), p.getY(i), p.getZ(i));
      c[i * 3] = 0.5 + l;
      c[i * 3 + 1] = b;
    }
    n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.b.add(n, mat, null);
    return this;
  }
  /** axis-aligned box between two corners (current frame); light = tone shift for varying materials */
  cube(mat, x0, y0, z0, x1, y1, z1, light) {
    let g = boxC(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    if (light !== undefined) g = vary(g, light);
    return this.add(g, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  /** square-section beam from a to b ([x, y, z]); w across (local x), h up (local y) */
  beam(mat, a, b, w = 0.15, h = w, light, roll = 0) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const hor = Math.hypot(dx, dz);
    const yaw = hor < 1e-6 ? 0 : Math.atan2(dx, dz);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, dy / len)));
    let g = boxC(w, h, len);
    if (light !== undefined) g = vary(g, light);
    return this.add(g, mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, yaw, pitch, roll);
  }
  /** cylinder between two points */
  rod(mat, a, b, r = 0.05, seg = 6, light) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    let g = new THREE.CylinderGeometry(r, r, len, seg, 1).rotateX(Math.PI / 2);
    if (light !== undefined) g = vary(g, light);
    const hor = Math.hypot(dx, dz);
    const yaw = hor < 1e-6 ? 0 : Math.atan2(dx, dz);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, dy / len)));
    return this.add(g, mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, yaw, pitch, 0);
  }
  build(opts = {}) {
    return this.b.build({ name: this.name, ...opts });
  }
}

/** a box geometry with segments (for per-vertex variation across big faces) */
export const boxSeg = (w, h, d, sx = 1, sy = 1, sz = 1) => new THREE.BoxGeometry(w, h, d, sx, sy, sz);

/**
 * One slope of a gable roof whose ridge runs along x, in the part's current frame.
 * The top surface runs from the ridge line (z = 0, y = yTop) down to z = side * run. Returns the eave height.
 */
export function roofSlope(p, mat, { x0, x1, side = 1, yTop, run, pitch, thick = 0.16, light = 0, moss = null, segX = 10, segZ = 6 }) {
  const t = Math.tan(pitch);
  const yEave = yTop - run * t;
  const len = run / Math.cos(pitch);
  const n = [0, Math.cos(pitch), side * Math.sin(pitch)];
  const g = boxSeg(x1 - x0, thick, len, segX, 1, segZ);
  // box local: x along the ridge, y = slope normal, z downhill
  const cx = (x0 + x1) / 2;
  const mid = [cx, (yTop + yEave) / 2 - n[1] * thick * 0.5, (side * run) / 2 - n[2] * thick * 0.5];
  const yaw = side > 0 ? 0 : Math.PI;
  const fn = moss || (() => [light, 0]);
  p.addVar(g, mat, (x, y, z) => fn(x, y, z), mid[0], mid[1], mid[2], yaw, pitch, 0);
  return yEave;
}

/** ridge cap: a row of short half-round tiles along x */
export function ridgeCap(p, mat, { x0, x1, y, z = 0, r = 0.11, step = 0.38, rng }) {
  const n = Math.max(1, Math.round((x1 - x0) / step));
  const s = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const g = new THREE.CylinderGeometry(r, r * 1.08, s * 1.06, 7, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
    const l = rng ? rng.float(-0.1, 0.08) : 0;
    p.add(vary(g, l), mat, x0 + s * (i + 0.5), y, z);
  }
}

/**
 * A window in a wall frame (wall surface at z = 0, outward +z). Centre u, sill height y0, size w x h.
 * Returns { glass centre (part space), normal } for lights.
 */
export function windowUnit(p, M, { u, y0, w = 0.9, h = 1.05, panes = [2, 2], frame = 0.1, shutters = true, shutterW = 1, box = true, curtains = true, sill = true, rng, flowers = null, out = 0 }) {
  const z0 = out; // wall surface
  const gz = z0 + 0.03;
  // glass (lit at night) and a dark reveal behind the frame
  p.cube(M.glass, u - w / 2, y0, z0 - 0.02, u + w / 2, y0 + h, gz);
  // curtains: two soft cream strips at the sides of the glass
  if (curtains) {
    const cw = w * 0.17;
    p.cube(M.curtain, u - w / 2, y0 + h * 0.08, gz, u - w / 2 + cw, y0 + h, gz + 0.012);
    p.cube(M.curtain, u + w / 2 - cw, y0 + h * 0.08, gz, u + w / 2, y0 + h, gz + 0.012);
    p.cube(M.curtain, u - w / 2, y0 + h - 0.12, gz, u + w / 2, y0 + h, gz + 0.014);
  }
  const [nx, ny] = panes;
  const pw = w / nx, ph = h / ny;
  // frame and mullions (dark timber)
  const fz = gz + 0.06;
  p.cube(M.timber, u - w / 2 - frame, y0 - frame * 0.4, z0, u - w / 2, y0 + h + frame, fz, 0.0);
  p.cube(M.timber, u + w / 2, y0 - frame * 0.4, z0, u + w / 2 + frame, y0 + h + frame, fz, 0.0);
  p.cube(M.timber, u - w / 2, y0 + h, z0, u + w / 2, y0 + h + frame, fz, 0.06);
  // mullions about one art pixel at the play zoom (0.08 m), so they never flicker away
  for (let i = 1; i < nx; i++) p.cube(M.timber, u - w / 2 + pw * i - 0.04, y0, gz, u - w / 2 + pw * i + 0.04, y0 + h, gz + 0.045, 0.06);
  for (let j = 1; j < ny; j++) p.cube(M.timber, u - w / 2, y0 + ph * j - 0.04, gz, u + w / 2, y0 + ph * j + 0.04, gz + 0.045, 0.08);
  // sill: a lighter timber ledge that sticks out
  if (sill) p.cube(M.wood, u - w / 2 - frame - 0.06, y0 - 0.11, z0, u + w / 2 + frame + 0.06, y0, z0 + 0.18, 0.1);
  // shutters, open flat against the wall either side: one ledged panel each, a single batten, close tones
  if (shutters) {
    const sw = (w / 2 + 0.04) * shutterW;
    for (const sgn of [-1, 1]) {
      const a = u + sgn * (w / 2 + frame + 0.02);
      const b = a + sgn * sw;
      const x0 = Math.min(a, b), x1 = Math.max(a, b);
      const l = rng ? rng.float(-0.04, 0.04) : 0;
      const xm = (x0 + x1) / 2;
      p.cube(M.shutter, x0, y0 - 0.04, z0, xm, y0 + h + 0.04, z0 + 0.05, l + 0.03);
      p.cube(M.shutter, xm, y0 - 0.04, z0, x1, y0 + h + 0.04, z0 + 0.05, l - 0.02);
      p.cube(M.shutter, x0 - 0.01, y0 + h * 0.45, z0, x1 + 0.01, y0 + h * 0.45 + 0.08, z0 + 0.075, l - 0.05);
    }
  }
  // flower box under the sill
  if (box) flowerBox(p, M, { u, y: y0 - 0.38, z: z0, len: w + 0.28, rng, kinds: flowers });
  return { u, y: y0 + h * 0.5, z: gz };
}

/** a window box with soil, leafy clumps and flower heads (in a wall frame: wall at z); parts sized to 1-2 art px */
export function flowerBox(p, M, { u, y, z, len = 1.1, depth = 0.26, height = 0.26, rng, kinds = null }) {
  const x0 = u - len / 2, x1 = u + len / 2;
  p.cube(M.warm, x0, y, z, x1, y + height, z + depth, 0.0);
  p.cube(M.warm, x0 - 0.02, y + height - 0.06, z - 0.0, x1 + 0.02, y + height, z + depth + 0.03, 0.12);
  // two brackets under it
  p.cube(M.timber, x0 + 0.1, y - 0.14, z, x0 + 0.18, y, z + depth * 0.8, 0.0);
  p.cube(M.timber, x1 - 0.18, y - 0.14, z, x1 - 0.1, y, z + depth * 0.8, 0.0);
  p.cube(M.soil, x0 + 0.03, y + height - 0.07, z + 0.03, x1 - 0.03, y + height - 0.01, z + depth - 0.02);
  const list = kinds || ['petalRed', 'petalPink', 'petalWhite'];
  const n = Math.max(3, Math.round(len / 0.17));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const lx = x0 + 0.08 + t * (len - 0.16) + (rng ? rng.float(-0.03, 0.03) : 0);
    const lz = z + depth * (0.4 + (rng ? rng.float(0, 0.3) : 0.15));
    const lh = y + height + (rng ? rng.float(0.02, 0.08) : 0.05);
    const lg = new THREE.IcosahedronGeometry(rng ? rng.float(0.1, 0.13) : 0.11, 0).scale(1.2, 0.8, 1);
    p.add(vary(lg, rng ? rng.float(-0.1, 0.08) : 0), M.leaf, lx, lh, lz);
  }
  // blooms in small drifts of one colour (two or three per drift), not a confetti mix
  const fl = Math.max(3, Math.round(len / 0.16));
  let k = list[0];
  for (let i = 0; i < fl; i++) {
    if (i % 3 === 0) k = list[rng ? Math.floor(rng.next() * list.length) : (i / 3) % list.length];
    const t = (i + 0.5) / fl;
    const lx = x0 + 0.07 + t * (len - 0.14) + (rng ? rng.float(-0.03, 0.03) : 0);
    const lz = z + depth * (0.35 + (rng ? rng.float(0, 0.4) : 0.2));
    const lh = y + height + (rng ? rng.float(0.1, 0.18) : 0.13);
    const g = new THREE.IcosahedronGeometry(rng ? rng.float(0.065, 0.08) : 0.07, 0);
    p.add(vary(g, rng ? rng.float(-0.05, 0.08) : 0), M[k], lx, lh, lz);
  }
}

/** vertical boards (a door leaf or a shutter-like panel) from u0..u1, y0..y1, front at z1 */
export function boards(p, mat, { u0, u1, y0, y1, z0, z1, n, rng, inset = 0.012 }) {
  const w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const l = (rng ? rng.float(-0.07, 0.07) : 0) + (i % 2 ? -0.03 : 0.03);
    const dz = rng ? rng.float(0, 0.012) : 0;
    p.cube(mat, u0 + w * i + inset * 0.5, y0, z0, u0 + w * (i + 1) - inset * 0.5, y1, z1 - dz, l);
  }
}

/** a hollyhock: a tall stem with flowers up its top half and broad leaves at the foot */
export function hollyhock(p, M, x, z, { h = 1.5, kind = 'petalPink', rng, y = 0 }) {
  const lean = rng ? rng.float(-0.06, 0.06) : 0;
  p.beam(M.leaf, [x, y, z], [x + lean, y + h, z + lean * 0.5], 0.045, 0.045, -0.08);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.2 + (rng ? rng.float(0, 1) : 0);
    p.add(vary(new THREE.IcosahedronGeometry(rng ? rng.float(0.11, 0.15) : 0.13, 0).scale(1.2, 0.7, 1.2), rng ? rng.float(-0.12, 0.06) : 0), M.leaf, x + Math.cos(a) * 0.12, y + 0.12 + i * 0.12, z + Math.sin(a) * 0.12);
  }
  const n = Math.round(h * 4.5);
  for (let i = 0; i < n; i++) {
    const t = 0.42 + (0.58 * i) / n;
    const a = i * 2.4;
    const r = (1 - t) * 0.09 + 0.03;
    const s = i === n - 1 ? 0.045 : rng ? rng.float(0.06, 0.082) : 0.07;
    p.add(vary(new THREE.IcosahedronGeometry(s, 0), rng ? rng.float(-0.06, 0.1) : 0), M[i === n - 1 ? 'leaf' : kind], x + lean * t + Math.cos(a) * r, y + h * t, z + lean * 0.5 * t + Math.sin(a) * r);
  }
}

/** a small round shrub of leaf clusters, optionally with flower dots */
export function shrub(p, M, x, z, { s = 1, rng, y = 0, flowers = null, n = 6 }) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rng ? rng.float(0, 0.8) : 0);
    const r = i === 0 ? 0 : 0.2 * s;
    const up = i === 0 ? 0.3 * s : 0.16 * s + (rng ? rng.float(0, 0.1) : 0) * s;
    const g = new THREE.IcosahedronGeometry((rng ? rng.float(0.17, 0.25) : 0.2) * s, 1);
    p.add(vary(g, (rng ? rng.float(-0.12, 0.08) : 0) + (up - 0.2 * s) * 0.4), M.leaf, x + Math.cos(a) * r, y + up, z + Math.sin(a) * r);
  }
  if (flowers) {
    for (let i = 0; i < 7; i++) {
      const a = rng ? rng.float(0, Math.PI * 2) : i;
      const r = (rng ? rng.float(0.12, 0.3) : 0.2) * s;
      p.add(vary(new THREE.IcosahedronGeometry(0.055 * s, 0), 0.05), M[flowers], x + Math.cos(a) * r, y + 0.3 * s + (rng ? rng.float(0, 0.16) : 0.08) * s, z + Math.sin(a) * r);
    }
  }
}

/**
 * A gable slope laid with tiles (ridge along x), in the part's current frame: staggered courses, each tile a flat
 * quad with its own tone. Round C: the mottling is per tile (2-6 px at ppu 12, like the reference's roof), not
 * noise blotches: every tile picks a close tone of its own (dark, mid, light) over a weak large-scale drift, and
 * lichen lands tile by tile (a little likelier in loose patches). A one-pixel lip at each tile's lower edge sits a
 * shade darker, so the courses keep a faint row rhythm. Tiles are top faces only, tilted a little so each course's
 * lower edge sits proud of the next: no thin front faces, so no row of dark dots under every course. Underneath,
 * a slab of the same material closes the roof. lichen (0..1, default off): about half that share of tiles goes on
 * ramp2; the speckle already gives the tiles tan siblings.
 */
export function tiledSlope(p, mat, { x0, x1, side = 1, yTop, run, pitch, thick = 0.16, rng, tile = 0.41, course = 0.27, tt = 0.04, seed = 1, lichen = 0, dark = 0 }) {
  const Ls = run / Math.cos(pitch);
  const yaw = side > 0 ? 0 : Math.PI;
  const cx = (x0 + x1) / 2;
  // the slope frame: x along the ridge, z down the slope, y = out of the roof (0 = the tile bed)
  p.push(cx, yTop - tt * 1.2, 0, yaw, pitch);
  const W = x1 - x0;
  p.add(vary(boxSeg(W, thick, Ls, 1, 1, 1).translate(0, -thick / 2 - 0.012, Ls / 2), dark - 0.06, 0), mat);
  const n1 = (x, s) => vnoise(x / 1.6 + seed * 3.1, s / 1.3 + seed * 1.7, 101 + seed);
  const n2 = (x, s) => vnoise(x / 1.1 + 7 + seed, s / 0.9 + 3, 211 + seed);
  const hash = (a, b, k) => {
    const v = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7 + k * 19.3) * 43758.5453;
    return v - Math.floor(v);
  };
  const nc = Math.ceil(Ls / course);
  const ov = Math.min(0.09, course * 0.33);
  const lip = Math.min(0.085, course * 0.32); // about one art pixel at the play zoom
  for (let i = 0; i < nc; i++) {
    const s0 = i * course;
    const s1 = Math.min(Ls, s0 + course);
    const off = i % 2 ? tile * 0.5 : 0;
    const len = s1 - s0 + ov;
    const d = Math.atan2(tt, len);
    let j = 0;
    for (let u = -W / 2 - off; u < W / 2; u += tile, j++) {
      const a = Math.max(-W / 2, u), b = Math.min(W / 2, u + tile);
      if (b - a < 0.05) continue;
      const xm = (a + b) / 2;
      const wx = side > 0 ? xm : -xm;
      const h1 = hash(i, j, 1), h2 = hash(i, j, 2);
      // round D: a few deep tiles (about 1 in 8, a tone and a half under the mid) like the reference's dark
      // red-umber tiles; the roof's p10 was 0.299 against its 0.273
      let l = (h1 < 0.13 ? -0.3 : h1 < 0.29 ? -0.17 : h1 < 0.5 ? -0.045 : h1 < 0.84 ? 0.02 : 0.075) + (n1(wx, s0) - 0.5) * 0.12 + (rng ? rng.float(-0.03, 0.03) : 0);
      if (i === nc - 1) l -= 0.04;
      const li = lichen > 0 && h2 < lichen * 0.5 * (0.35 + 1.3 * n2(wx, s0)) ? 1 : 0;
      const w = b - a;
      if (len - lip > 0.06) {
        // the tile face and its darker lip, in one tilted plane (downhill is +z in this frame)
        p.add(vary(new THREE.PlaneGeometry(w, len - lip).rotateX(-Math.PI / 2).translate(0, 0, -lip / 2), l + dark, li), mat, xm, tt * 0.5, s0 - ov + len / 2, 0, -d);
        p.add(vary(new THREE.PlaneGeometry(w, lip).rotateX(-Math.PI / 2).translate(0, 0, len / 2 - lip / 2), l + dark - 0.12, li), mat, xm, tt * 0.5, s0 - ov + len / 2, 0, -d);
      } else {
        p.add(vary(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2), l + dark, li), mat, xm, tt * 0.5, s0 - ov + len / 2, 0, -d);
      }
    }
  }
  p.pop();
  return yTop - run * Math.tan(pitch);
}
