import { defineRamp } from '../../engine/palette.js';

// Colour ramps for the ground, the island edge, rocks and paths (terrain module).
// Dark and cool to light and warm, one set per season where the season shows.
// Round B (Nov 6): set against the round A look (tone curve, close-tone speckle, camera-relative light). The lawn
// and meadow have seven tones so full shade lands two tones under full sun (tone 3 against tone 5); the engine
// speckle supplies the olive and khaki siblings, so the ramps stay plain. Rock, wall and underside are slate-teal,
// soil is umber, autumn is pale straw-olive. Round C (Nov 7): the lit spring and summer lawn and meadow tones are
// eased (about 8% darker, more olive) so they land on the reference's lawn together with flora's dark blade clumps.

// ---- ground (top surface splat) ----------------------------------------------------------------
// Round D (Nov 7): the two grass ramps are close-tone siblings, tone for tone at about the same value: terrain.lawn
// the green one, terrain.meadow the olive (autumn: straw and grey khaki). Every grass vertex takes mostly one of them
// (terrain-surface.js grassSplit, about a third olive on the lawn and half in the meadows) and the ground's random
// two-tone dither mixes neighbouring tones per pixel, so the lit lawn is the reference's fine olive, green and dark
// green mottle instead of one flat green.
//
// Round E (Nov 8): the ground's dither is wide and random everywhere (every pixel takes the tone under or over its
// light level, at least about 21% either way), so how busy a surface looks is set here, by how far apart the two
// tones are that its light level falls between. Every ground ramp now has eight tones, laid out by where the light
// lands (light level x 7; day figures for flat ground at about 10 h):
//   tones 6-7  sunlit ground (about 6.0)          tone 5  the penumbra and slopes turned from the sun (about 4.8)
//   tones 3-4  full shade (about 3.6)             tones 2-3  moonlit ground at night (about 3.0); dawn shade 3.3
// The grass ramps keep their three distinct lit tones (round D's 4, 5 and 6 are now 5, 6 and 7), so the lit lawn and
// meadow stay a busy close-tone mottle. Their shade tones 3 and 4 are a same-hue pair (about 8% apart, a deeper and
// more saturated green than round D's shade), so shade is a calm deep green with the speckle's soft checker instead
// of blue-grey static. Tone 2 sits well under tone 3 (about 0.38 of its luminance): the moonlit lawn mixes mostly
// tone 3 with about a fifth of tone 2, a visible night grain at the same night level as round D.
// The other ground layers (dirt, the trail and scree, shore, rock, forest litter) are close pairs throughout: lit
// 6-7, shade 3-4 and night 2-3 only a few percent apart, with one real step at tone 5 (the penumbra), so they read
// as calm fields with a fine grain, a darker shade and a dithered edge between, not as static.
// Round F (Nov 8): autumn shade and penumbra (tones 3-5 of both grass ramps) are a darker straw-olive, the lit straw's
// own hue, a little more saturated, instead of an olive green. Under the cool shade tint and the speckle's teal
// sibling the old green shade read as grey-sage static on the straw (the cool sibling at hue 136 against 76); now the
// tone, its olive, khaki and cool siblings stay within about 20-25 degrees of the straw (cool sibling about hue 80).
defineRamp('terrain.lawn', {
  spring: ['#17251d', '#18271d', '#1a2b1e', '#2c4924', '#2e4b25', '#456338', '#567540', '#617941'],
  summer: ['#16231c', '#17251d', '#19281e', '#2b4524', '#2d4726', '#44603a', '#537041', '#5f7440'],
  autumn: ['#3a3b2f', '#444636', '#4a4936', '#77723b', '#7e793e', '#9a9862', '#aaac76', '#b8ba7c'],
  winter: ['#283234', '#334040', '#3b4946', '#47574d', '#495b50', '#627263', '#768671', '#8b9a84'],
});
defineRamp('terrain.meadow', {
  spring: ['#17241d', '#19271d', '#1c2a1e', '#334626', '#354927', '#4e603a', '#5c6946', '#6a714b'],
  summer: ['#16221a', '#17241b', '#1a271d', '#314224', '#334426', '#4c5b38', '#596545', '#676c48'],
  autumn: ['#3b3b2d', '#4c4c38', '#524f39', '#78703e', '#807742', '#9d9663', '#ada67a', '#bcb680'],
  winter: ['#2b3537', '#374443', '#3e4b47', '#4d594f', '#505d52', '#6a7365', '#7f8773', '#949b87'],
});
// packed earth: close warm browns, a calm path with a fine grain, not a painted ribbon
defineRamp('terrain.dirt', {
  spring: ['#241b1a', '#30241f', '#3b2c23', '#423128', '#45342a', '#5c4734', '#614c39', '#654f3b'],
  summer: ['#241b1a', '#31251f', '#3c2d23', '#433228', '#46352a', '#5d4835', '#634d3a', '#67503c'],
  autumn: ['#261d1a', '#33271f', '#3f2f23', '#463428', '#49372a', '#624c37', '#69523c', '#6c543f'],
  winter: ['#282423', '#36302c', '#423b34', '#49423a', '#4c453d', '#645b50', '#6b6256', '#6f6558'],
});
// the mountain trail and the scree at the crag feet: grey-brown grit, a step lighter than the slate round it
defineRamp('terrain.trail', {
  summer: ['#252a2b', '#30373a', '#394142', '#3f4849', '#434b4c', '#5c615c', '#646861', '#676c64'],
  autumn: ['#29292a', '#353534', '#403f3c', '#474643', '#4a4946', '#636057', '#6a665d', '#6e6961'],
  winter: ['#2a3035', '#363e43', '#41494d', '#485155', '#4b5559', '#67706f', '#707877', '#737c7a'],
});
// pond and stream banks: muted olive-grey (no pale sand ring)
defineRamp('terrain.shore', {
  summer: ['#232a25', '#2d362e', '#343e32', '#3a4538', '#3d483b', '#505a46', '#565f4a', '#59624d'],
  autumn: ['#2c2c26', '#383730', '#424036', '#49473c', '#4c4a3f', '#605c4d', '#676252', '#6a6655'],
  winter: ['#2b3335', '#374041', '#414a4a', '#485252', '#4b5656', '#616a66', '#68716d', '#6c7570'],
});
// bare rock on the mountain slopes: slate, darker and bluer than the old concrete grey. Round F: unlike the flat
// ground layers, the mountain's faces turn through every light level (tones 2 to 7 side by side), so one big step at
// tone 5 printed broad bands of static across them. Tones 3 to 7 are now even steps (in linear light): a soft
// stipple gradient over the faces, the same darks, lit tops and night
defineRamp('terrain.rock', {
  spring: ['#1a2125', '#222a30', '#283238', '#2d373e', '#36454d', '#3d5059', '#445a64', '#4a626d'],
  summer: ['#1a2125', '#222a30', '#283238', '#2d373e', '#36454d', '#3d5059', '#445a64', '#4a626d'],
  autumn: ['#1f2529', '#283035', '#2f383c', '#343e43', '#3d484b', '#445052', '#4b5759', '#515e5f'],
  winter: ['#1f282f', '#29343c', '#313d44', '#36444b', '#404f56', '#49585f', '#506167', '#57686f'],
});
// the high snow patches on the ground (round F): eight tones by light level like the other layers, lilac and cream
// like the winter snow (the lit pair: lilac white 6, cream 7; tone 5 a darker blue-lilac for the penumbra and the
// patches' rim; the shade pair 3-4 blue-lilac; 2 a close step under 3, so moonlit snow is calm, not a dark grain).
// Values are set so they land on lilac and cream after the sun and shade tints.
defineRamp('terrain.snowcap', ['#4a536e', '#5d6684', '#8c91ae', '#9599b4', '#9ea1bb', '#a4abce', '#c3c3df', '#d0cdbe']);
// the snow caps on the high crags (round F, their own material in terrain.js): seven tones for the crag light, the
// lit top between lilac (5) and cream white (6), sides blue-lilac
defineRamp('terrain.cragcap', ['#565e7e', '#6f7795', '#8a8fae', '#9ea1bb', '#a4abce', '#c3c3df', '#d0cdbe']);
// forest floor: a mossy olive a touch under the lawn (lit floor about as bright as the lawn), needles in autumn
defineRamp('terrain.litter', {
  spring: ['#1a271f', '#223226', '#283a28', '#2d402d', '#2f442f', '#415631', '#495d34', '#4b6036'],
  summer: ['#1a261f', '#213025', '#273827', '#2c3e2c', '#2e422e', '#405230', '#475933', '#495c35'],
  autumn: ['#2c2620', '#3a3027', '#45382b', '#4d3e30', '#514232', '#695740', '#705e45', '#746147'],
  winter: ['#252b2d', '#30383a', '#394241', '#3f4948', '#434c4b', '#59625d', '#616963', '#646d67'],
});

// ---- island edge and underside -----------------------------------------------------------------
// soil: umber under the grass, then a warmer umber band that dithers into the slate below (no bright rust band)
defineRamp('terrain.topsoil', ['#1e1716', '#271e1b', '#2e2420', '#352822', '#3d2d25', '#47342a']);
defineRamp('terrain.clay', ['#251c1b', '#2e221e', '#382822', '#422f27', '#4b352a', '#553c2f']);
defineRamp('terrain.stone', ['#19232a', '#1f2a31', '#253238', '#2b3a40', '#334449', '#3d5054']);
defineRamp('terrain.stonePale', ['#1b2629', '#22302f', '#2a3a36', '#32453d', '#3b4f44', '#465a4e']);
defineRamp('terrain.wallRock', ['#19232a', '#212c33', '#29363c', '#314248', '#3c5058', '#4a5f67']);
defineRamp('terrain.under', ['#172026', '#1b252b', '#212c32', '#27343a', '#2e3d43', '#36474c']);

// ---- rocks -------------------------------------------------------------------------------------
// crags and boulders: slate monoliths (lit tops about #4a626c), rust patches from terrain.rust. Round C: the low tones
// (shaded facets by day, everything by night) are darker and greyer, so the night slate is not a teal sheet
defineRamp('terrain.crag', {
  summer: ['#181e22', '#21262b', '#2a3036', '#343d44', '#3d4f59', '#4a6370', '#5a7480'],
  autumn: ['#1c2328', '#242c31', '#2c353a', '#354046', '#405056', '#4d6066', '#5c7177'],
  winter: ['#1d262e', '#252f38', '#2e3a43', '#37464f', '#43555f', '#526570', '#627782'],
});
defineRamp('terrain.rust', ['#261f1d', '#2e2522', '#382b25', '#433228', '#4f392c', '#5a4131', '#654937']);
defineRamp('terrain.boulder', {
  summer: ['#1e272d', '#283239', '#323e46', '#3d4c56', '#4a5c67', '#596d78'],
  autumn: ['#20272b', '#2a3135', '#343c41', '#3f484e', '#4c565c', '#5b656b'],
  winter: ['#20282f', '#2a333b', '#343f48', '#404c56', '#4e5b66', '#5e6c77'],
});
defineRamp('terrain.moss', {
  spring: ['#1b2a1f', '#243624', '#2f4529', '#3b552f', '#4a6535', '#5a743d'],
  summer: ['#1a271e', '#223322', '#2c4128', '#37502d', '#455f33', '#546d3b'],
  autumn: ['#2a2a1f', '#373625', '#46442d', '#555235', '#65603e', '#746e48'],
  winter: ['#2a3333', '#364140', '#44504c', '#535f59', '#646f67', '#757f76'],
});
defineRamp('terrain.pebble', ['#252a2b', '#30373a', '#3d4546', '#4c5352', '#5b615d', '#6a6e67']);

// ---- paths -------------------------------------------------------------------------------------
// stepping stones: two flat tones per stone, warm salmon-tan where the sun catches it, sage-khaki in the other half
defineRamp('terrain.stepWarm', ['#3a3228', '#5b4b3a', '#7f6649', '#a47e56', '#b3885b', '#bf9262']);
defineRamp('terrain.stepCool', ['#35332f', '#555149', '#73705d', '#918d6d', '#9d9874', '#a7a27c']);
defineRamp('terrain.stair', ['#232a2c', '#2f373a', '#3c4547', '#4b5453', '#5b6360', '#6c726c']);

// ---- edge life: roots, vines, islet trees --------------------------------------------------------
defineRamp('terrain.root', ['#1e1817', '#2a201c', '#372a23', '#47352a', '#584232']);
defineRamp('terrain.vine', {
  spring: ['#17281f', '#203a27', '#2b4e2d', '#3b6332', '#4f7a38'],
  summer: ['#16261e', '#1f3524', '#2a482b', '#385d30', '#4a7136'],
  autumn: ['#2a1f18', '#43291b', '#5f3a20', '#7c5026', '#956430'],
  winter: ['#22282a', '#2f3636', '#3e4744', '#505a53', '#666f65'],
});
defineRamp('terrain.isletLeaf', {
  spring: ['#1b382b', '#265035', '#386c39', '#548f3f', '#7aa64b', '#9cbd66'],
  summer: ['#192f28', '#224330', '#2f5a34', '#447238', '#5e8a41', '#7f9e55'],
  autumn: ['#3a2220', '#5a3122', '#804624', '#a5602b', '#bf7c38', '#cf9a52'],
  winter: ['#2c3238', '#3c444a', '#4f5a5e', '#68746f', '#86928a', '#a7b0a6'],
});
defineRamp('terrain.isletBark', ['#231c1c', '#33261f', '#463427', '#5a4230', '#6c5039']);

export const TERRAIN_RAMPS = true;
