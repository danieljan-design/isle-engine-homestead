import { defineRamp } from '../../engine/palette.js';

// The sky module's colour ramps (dark + cool to light + warm). Clouds use six tones laid out the
// same way in every ramp: 0-1 underside and rim, 2 shade, 3 body, 4 lit dots, 5 sunlit tops, so a
// cloud can blend between day, rain, storm and night ramps without its shading moving.

defineRamp('sky.cloud', {
  spring: ['#626b83', '#7c869e', '#9aa3b8', '#bcc4d3', '#e5e9ef', '#f9fafb'],
  summer: ['#606a84', '#7a859f', '#98a2b9', '#bac3d4', '#e4e9f0', '#f9fafc'],
  autumn: ['#686879', '#848396', '#a2a1b2', '#c2c0cc', '#e7e4e7', '#faf8f6'],
  winter: ['#5f6a83', '#7a859e', '#99a4b9', '#bdc6d5', '#e5eaf1', '#fafbfd'],
});
// the low clouds that drift over the island (cloudy, rain, storm, snow): about 1.5 tones under the far clouds, so a day
// cloud is about 1.5x the lawn instead of the brightest mass on screen
defineRamp('sky.cloudLow', {
  spring: ['#525b6e', '#5e677a', '#757e91', '#8f98a8', '#a7afbd', '#bcc2cc'],
  summer: ['#525b6e', '#5e677a', '#757e91', '#8f98a8', '#a7afbd', '#bcc2cc'],
  autumn: ['#585a68', '#64667a', '#7b7c8e', '#9496a4', '#abacb8', '#c0c0c8'],
  winter: ['#56607a', '#626c84', '#79839a', '#939cb0', '#abb3c3', '#c0c6d2'],
});
defineRamp('sky.cloudGrey', ['#3c4252', '#515868', '#697080', '#838a98', '#9fa5b1', '#bcc0c9']);
// (round F: the lit dots, tone 4, and tops a step lighter, about 1.4x the body like the reference's night cloud, so a
// storm cloud shows its lit upper-left lobes instead of reading as a flat slate disc)
defineRamp('sky.cloudStorm', ['#1d2129', '#282d36', '#353b45', '#434a55', '#606875', '#78808b']);
// moonlit: body and dots match the night cloud of the reference
defineRamp('sky.cloudNight', ['#111920', '#18232a', '#21303a', '#293c45', '#40535c', '#566a73']);

defineRamp('sky.mist', ['#7d8a9c', '#9ba6b6', '#b9c2ce', '#d6dce3', '#eef1f4']);
defineRamp('sky.rain', ['#526478', '#7489a0', '#9db3c6', '#c9d8e4']);
defineRamp('sky.snowflake', ['#a3b0c4', '#cad4e2', '#ecf1f7', '#ffffff']);
defineRamp('sky.petal', {
  spring: ['#b77088', '#dc93a8', '#f2bccb', '#fde6ec'],
  summer: ['#b77088', '#dc93a8', '#f2bccb', '#fde6ec'],
  autumn: ['#b77088', '#dc93a8', '#f2bccb', '#fde6ec'],
  winter: ['#b77088', '#dc93a8', '#f2bccb', '#fde6ec'],
});
defineRamp('sky.leaf', ['#7a2a1c', '#ab3f26', '#d4643a', '#eb9a42', '#f5cb5e']);
defineRamp('sky.pollen', ['#b8a35e', '#cdbd80', '#d9cd9c', '#e0d8b4']);
// muted, never neon: red, orange, yellow, green, blue, violet (outer to inner)
defineRamp('sky.rainbow', ['#cf6a5e', '#de9a58', '#e3cd72', '#86b878', '#6c96c8', '#8d79bd']);
defineRamp('sky.bolt', ['#7a8fd0', '#b4c4f2', '#e9efff', '#ffffff']);
