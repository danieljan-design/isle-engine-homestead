import { defineRamp } from '../../engine/palette.js';

// Colour ramps for the plants (flora module). Dark + cool to light + warm, one list per season.
// Leaves: summer is olive with pale khaki tops, spring is fresh yellow-green, autumn turns, and the
// winter row is dead brown (only seen for the moment the last leaves fall).

const R = (name, def) => defineRamp(`flora.${name}`, def);

// ---- deciduous leaves -------------------------------------------------------------------------
// Summer canopies are olive-green with pale khaki cluster caps (the top tone is the brightest caps' highlight)
// and a dark green floor that never goes near-black (round E: tone 0 of spring and summer is darker and greener,
// so the gaps and the crown's shaded lower third land on the reference's #1d3426 after the tone curve). Round F:
// summer tone 3 is a greyer mid green (towards the reference's #364c36).
// ramp2 (the *Lime ramps) is a share of clusters with lime at the cap edges in spring and summer, and the
// olive-ochre clusters that mix into the rust crowns in autumn. Autumn is muted rust and olive, never candy orange.
R('oak', {
  spring: ['#17271d', '#26392d', '#384f33', '#4f6740', '#687f4c', '#879c5e', '#a8b47f'],
  summer: ['#15251b', '#22362b', '#324831', '#4d5e40', '#5b723d', '#7a8059', '#9a9772'],
  autumn: ['#1f1e1c', '#2c2521', '#3e2e24', '#563c2a', '#6a4e38', '#7a5b3d', '#8c6d4a'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
R('oakLime', {
  spring: ['#17271d', '#283e2d', '#3c5532', '#55703b', '#6f8b45', '#90a956', '#b2c07c'],
  summer: ['#15251b', '#22362b', '#344a2a', '#4c6635', '#5f7c3f', '#758f4f', '#8b9a68'],
  autumn: ['#1e1f1c', '#2a2c25', '#374538', '#4c4e36', '#5e5c3c', '#706d47', '#847f56'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
// oakOlive: a third of the oaks (summer and spring like the oak; olive-ochre in autumn)
R('oakOlive', {
  spring: ['#17271d', '#26392d', '#384f33', '#4f6740', '#687f4c', '#879c5e', '#a8b47f'],
  summer: ['#15251b', '#22362b', '#324831', '#4d5e40', '#5b723d', '#7a8059', '#9a9772'],
  autumn: ['#1e1f1c', '#2a2c25', '#3a3d2e', '#4c4e36', '#5e5c3c', '#6f6c46', '#827e55'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
// beech: a little deeper and bluer, copper-brown in autumn
R('beech', {
  spring: ['#17271d', '#24392e', '#344d36', '#4a6442', '#627c4e', '#7f9660', '#a2ae82'],
  summer: ['#15251b', '#21362d', '#2e4732', '#475841', '#56703e', '#768158', '#929470'],
  autumn: ['#1f1d1c', '#2d2421', '#402c24', '#5a3a2a', '#6c4632', '#7e553a', '#916747'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
R('beechLime', {
  spring: ['#17271d', '#263f2d', '#385733', '#50733b', '#6a8f45', '#8bab56', '#afc27c'],
  summer: ['#15251b', '#21362d', '#30482b', '#4a6436', '#5c7a3f', '#728c4e', '#899866'],
  autumn: ['#1e1f1c', '#2a2c25', '#374538', '#4c4e36', '#5e5c3c', '#706d47', '#847f56'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
// maple: the rust accent of autumn
R('maple', {
  spring: ['#17271d', '#273b2d', '#3a5033', '#51683f', '#6a814b', '#88a05c', '#abb880'],
  summer: ['#15251b', '#22362b', '#33492f', '#4e5f41', '#5d743e', '#7d8458', '#9c9a72'],
  autumn: ['#211c1c', '#33221f', '#4a2b23', '#62362a', '#764232', '#88503a', '#9b6346'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
R('mapleLime', {
  spring: ['#17271d', '#293f2d', '#3e5832', '#58743b', '#739045', '#94ae57', '#b6c57c'],
  summer: ['#15251b', '#22362b', '#344b2a', '#4e6935', '#617e3f', '#77914f', '#8e9b69'],
  autumn: ['#201e1c', '#2e2822', '#45342a', '#5a4430', '#6c5538', '#7d6542', '#90774f'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
// birch: light and airy, soft gold in autumn
R('birchLeaf', {
  spring: ['#17271d', '#2a432e', '#3d5c34', '#56783d', '#719447', '#92ac5a', '#b4c67f'],
  summer: ['#15251b', '#23392d', '#304f33', '#496143', '#56743d', '#788255', '#999671'],
  autumn: ['#22211c', '#332f22', '#4a4128', '#60542f', '#756637', '#877740', '#9a894e'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
// apple: rounder orchard canopies, a little warmer
R('appleLeaf', {
  spring: ['#17271d', '#273c2d', '#395334', '#4f6b3f', '#68844b', '#869e5c', '#a9b780'],
  summer: ['#15251b', '#22362c', '#334a2f', '#4f6042', '#59723d', '#7c8359', '#9b9872'],
  autumn: ['#22201b', '#342d21', '#4a3f28', '#605230', '#746538', '#867642', '#998850'],
  winter: ['#2a2321', '#352a24', '#45352a', '#574330', '#6a5238', '#7c6142', '#8e714d'],
});
// spring blossom (leaf shader, round F): small clumps in two tones, a lit tone over a shade tone (1 and 2 on a lit
// crown, 0 and 1 in its shade), muted and never near-white
R('bloomWhite', ['#7a7470', '#a29a8e', '#c6bda9', '#d6cdb8']);
R('bloomPink', ['#7e5a68', '#a8808c', '#cfa9b1', '#dcbcc1']);
// apples: green in spring (hidden in the leaves), red in summer and autumn
R('apple', {
  spring: ['#28432e', '#3a5a33', '#526f39', '#6c8341', '#8a9a55'],
  summer: ['#4a1418', '#7e1d1f', '#b02f27', '#d6503a', '#ee8a62'],
  autumn: ['#4e1716', '#87231d', '#b93a24', '#dc6233', '#f09858'],
  winter: ['#3d2420', '#5a3027', '#78402e', '#945336', '#ad6a43'],
});

// ---- bark ---------------------------------------------------------------------------------------
// charcoal and dark slate with warm brown streaks; the root flares are warm red-brown
R('bark', {
  spring: ['#1c272c', '#232829', '#272728', '#312824', '#3c2e27', '#47332b'],
  summer: ['#1c272c', '#232829', '#272728', '#312824', '#3c2e27', '#47332b'],
  autumn: ['#1c272c', '#232829', '#272728', '#312824', '#3c2e27', '#47332b'],
  // bare winter limbs a warm grey-brown, never darker than #3b2f2c (round F), so a tree reads as a soft shape on the
  // snow, not a black scribble; the top tones are the twigs' haze (thin branch ends lift onto them)
  winter: ['#3b2f2c', '#44372f', '#4f4036', '#5c4b40', '#8d8382', '#a59c9b'],
});
R('barkRoot', ['#2a221f', '#312823', '#3d2c24', '#47332b', '#56392b', '#64432f']);
// fine twigs (only seen bare, late autumn to early spring): a soft warm grey haze rather than near-black
// scribbles; in winter a grey-brown haze about one tone under the snow (round F), so the bare woods read as soft
// crowns of twigs, not a net of dark lines
R('twig', {
  spring: ['#2c2a2a', '#36322f', '#413a35', '#4c433c', '#584d44'],
  summer: ['#2c2a2a', '#36322f', '#413a35', '#4c433c', '#584d44'],
  autumn: ['#2e2b2a', '#383330', '#433c36', '#4f453d', '#5b4f46'],
  winter: ['#a39a9a', '#ada4a3', '#b6adab', '#bfb6b3', '#c7bfbb'],
});
R('birchBark', ['#5b5d66', '#8a8b91', '#b3b2b0', '#d2cfc6', '#e9e5da', '#f6f3ea']);
R('birchMark', ['#141418', '#1d1d22', '#28282d', '#35353a', '#45444a', '#56555a']);
R('pineBark', ['#1e2427', '#272526', '#312724', '#3d2d27', '#4b352b']);
R('appleBark', {
  spring: ['#1e2629', '#262728', '#2e2826', '#3a2d27', '#47352c', '#56402f'],
  summer: ['#1e2629', '#262728', '#2e2826', '#3a2d27', '#47352c', '#56402f'],
  autumn: ['#1e2629', '#262728', '#2e2826', '#3a2d27', '#47352c', '#56402f'],
  winter: ['#3b302c', '#443730', '#4f4036', '#5c4b40', '#8d8382', '#a59c9b'],
});

// ---- conifers -----------------------------------------------------------------------------------
// big shingled cones: slate-green tier tops over blue-teal gaps, never near-black
R('pine', {
  spring: ['#1b272d', '#1d302b', '#233b2f', '#2d4a33', '#395a38', '#4a6a40', '#5f7b4b'],
  summer: ['#1b262d', '#1c2f2a', '#22392e', '#2b4732', '#375636', '#47663e', '#5b7748'],
  autumn: ['#1b262d', '#1d2f2a', '#23392d', '#2c4631', '#385434', '#48633b', '#5d7445'],
  winter: ['#1c272f', '#1e2f2e', '#243a31', '#2d4634', '#38533a', '#475f43', '#5b704f'],
});
R('spruce', {
  spring: ['#1a262e', '#1c2e2e', '#223a33', '#2a4738', '#34553d', '#446447', '#577654'],
  summer: ['#1a262e', '#1c2d2d', '#213832', '#294537', '#33533b', '#436244', '#557350'],
  autumn: ['#1a262e', '#1c2d2d', '#213731', '#294436', '#33513a', '#435f43', '#57714e'],
  winter: ['#1b2730', '#1d2e30', '#233935', '#2b4539', '#35523f', '#455f49', '#5a7057'],
});

// ---- ground cover -------------------------------------------------------------------------------
// grass blades: dark green strokes a little darker than the lawn (never near-black), sunlit olive-khaki
// tips (bladeDry in summer), and in autumn dry olive stalks (round E: olive, not dark blue-green, like the
// reference meadow's sprigs, with fewer hard dark lines on the straw), pale straw and rust litter strokes
R('blade', {
  spring: ['#21341f', '#293f27', '#31492b', '#3b5430', '#466035'],
  summer: ['#22341f', '#2a3f27', '#324a2b', '#3c5530', '#476034'],
  autumn: ['#3a3c2a', '#464730', '#535337', '#605f3f', '#6e6b47'],
  winter: ['#2f332d', '#3a3e35', '#474a3e', '#555748', '#646553'],
});
// lawn blades (round C): the reference's dark Y and V strokes, clearly darker than the lawn (lum about 0.17-0.24
// lit), never near-black; the meadow and tall grass keep the lighter 'blade' ramp above
R('bladeDark', {
  spring: ['#162821', '#1a2e23', '#1f3425', '#243a27', '#2c432b'],
  summer: ['#152620', '#192c22', '#1d3224', '#223826', '#2a4129'],
  // round E: in autumn the strokes turn to the reference's warm brown sprigs over the straw (not dark teal)
  autumn: ['#3c3023', '#4a3c2a', '#594931', '#695739', '#796542'],
  winter: ['#2a2f2b', '#343832', '#3f423a', '#4b4d43', '#58594e'],
});
R('bladeLight', {
  spring: ['#2f4a2b', '#3c5a31', '#4b6b37', '#5c7d3e', '#6e8f47'],
  summer: ['#2d4429', '#3a5530', '#486636', '#57773d', '#678746'],
  autumn: ['#6e6c52', '#7f7d5d', '#8a8966', '#a59e6a', '#b8b577'],
  winter: ['#454840', '#56584d', '#66675a', '#777767', '#888776'],
});
R('bladeDry', {
  spring: ['#3f5232', '#4f633a', '#5f7343', '#70834c', '#829556'],
  summer: ['#4a5a36', '#5c6a44', '#6d7a4c', '#788255', '#8a8a60'],
  autumn: ['#3a2a22', '#4c3528', '#5c4332', '#6a4b36', '#7a5a40'],
  winter: ['#4a4038', '#5a4e44', '#6a5c50', '#7a6c5e', '#8a7c6c'],
});
// autumn weeds (round D): umber stalks and rust-brown leaves (the reference meadow's rust sprigs); they only
// show in autumn, so the other rows are just quiet greens. Round E: the stalks a step lighter
R('weedStem', {
  spring: ['#1f301f', '#283b25', '#31472b', '#3b5331', '#465f37'],
  summer: ['#1f301f', '#283b25', '#31472b', '#3b5331', '#465f37'],
  autumn: ['#3b2d1f', '#4a3724', '#59442b', '#6a5233', '#7b603c'],
  winter: ['#2e2a24', '#3a352d', '#474137', '#554e42', '#635b4d'],
});
R('weedRust', {
  spring: ['#24381f', '#2f4626', '#3b552d', '#486434', '#56733c', '#64823f'],
  summer: ['#24381f', '#2f4626', '#3b552d', '#486434', '#56733c', '#64823f'],
  autumn: ['#3f2a1b', '#553722', '#6c472c', '#865a39', '#9e6d47', '#b5815a'],
  winter: ['#3a2f26', '#4a3c30', '#5a4a3b', '#6a5847', '#7a6653', '#8a745f'],
});
R('clover', {
  spring: ['#1f3a25', '#2c5230', '#3e6c38', '#558841', '#70a24d'],
  summer: ['#1c3323', '#28472c', '#386134', '#4b7a3c', '#639246'],
  autumn: ['#2c3020', '#3e4526', '#555c2d', '#6c7235', '#858940'],
  winter: ['#343d36', '#465046', '#5a6556', '#6f7966', '#868f79'],
});
R('stem', {
  spring: ['#1f321f', '#283d25', '#324b2b', '#3e5a32', '#4b6838'],
  summer: ['#1e301f', '#263b25', '#30482b', '#3b5631', '#476337'],
  autumn: ['#272116', '#3a2f1b', '#4f4020', '#655227', '#7c6530'],
  winter: ['#2e2c26', '#3e3b31', '#514c3e', '#655e4b', '#7a7059'],
});
// wildflowers: muted mid values (terracotta, cream, peach-ochre, dusty mauve, dusty blue, old rose);
// in autumn most fade to seed heads
R('fRed', {
  spring: ['#4a2420', '#6f382b', '#924932', '#a85a3c'],
  summer: ['#4a2420', '#6f382b', '#924932', '#a85a3c'],
  autumn: ['#3c2219', '#5a311f', '#704027', '#86532f'],
  winter: ['#3c2219', '#5a311f', '#704027', '#86532f'],
});
R('fWhite', {
  spring: ['#6b6457', '#8f8673', '#b5ac89', '#c8bf9c'],
  summer: ['#6b6457', '#8f8673', '#b5ac89', '#c8bf9c'],
  autumn: ['#5e584c', '#7a7262', '#968c76', '#aea489'],
  winter: ['#5e584c', '#7a7262', '#968c76', '#aea489'],
});
R('fYellow', {
  spring: ['#5e4528', '#8c6e4c', '#b08a55', '#c49a62'],
  summer: ['#5e4528', '#8c6e4c', '#b08a55', '#c49a62'],
  autumn: ['#54412a', '#776040', '#94784f', '#a8895b'],
  winter: ['#54412a', '#776040', '#94784f', '#a8895b'],
});
R('fViolet', {
  spring: ['#3e3a4c', '#544d5c', '#736870', '#8a8098'],
  summer: ['#3e3a4c', '#544d5c', '#736870', '#8a8098'],
  autumn: ['#3c3640', '#4f4750', '#655a62', '#7a6e76'],
  winter: ['#4a3d3a', '#62524b', '#7c6a5f', '#968375'],
});
R('fPink', {
  spring: ['#4e2a34', '#6e3d48', '#8f5a62', '#a8737a'],
  summer: ['#4e2a34', '#6e3d48', '#8f5a62', '#a8737a'],
  autumn: ['#4a2c2c', '#633d3a', '#7c5149', '#94665a'],
  winter: ['#4a3d3a', '#62524b', '#7c6a5f', '#968375'],
});
R('fBlue', {
  spring: ['#323a52', '#46506c', '#5f6a88', '#7a84a0'],
  summer: ['#323a52', '#46506c', '#5f6a88', '#7a84a0'],
  autumn: ['#363648', '#4a4a5e', '#5f5e74', '#76748a'],
  winter: ['#4a3d3a', '#62524b', '#7c6a5f', '#968375'],
});
// lavender (Noxe lavender #B08CFF at the top of the flower spikes)
R('lavender', {
  spring: ['#2c2c3c', '#3f3c58', '#585180', '#7462a6', '#8f78c4', '#a68fd8'],
  summer: ['#2a2244', '#3f3268', '#5a4492', '#7a5ec0', '#9877e4', '#b08cff'],
  autumn: ['#2f2a36', '#433a4c', '#5b4f66', '#76667f', '#8f7e96', '#a796aa'],
  winter: ['#2f2e33', '#423f45', '#58555a', '#6f6b6f', '#878384', '#a19c9a'],
});
R('lavLeaf', {
  spring: ['#1c2a26', '#283a32', '#374d3f', '#48604c', '#5d755d', '#768c71'],
  summer: ['#1b2725', '#27372f', '#36493b', '#475c48', '#5a7058', '#71866b'],
  autumn: ['#232622', '#32362d', '#444939', '#575c46', '#6c7054', '#838665'],
  winter: ['#262a29', '#353a37', '#474c47', '#5a5f58', '#6f736a', '#86897f'],
});
// sunflowers
R('sunPetal', ['#7a4a14', '#b8761c', '#e2a428', '#f6cc45', '#fde27c']);
R('sunDisk', ['#1c1210', '#2c1c14', '#3e2a18', '#55391e']);
R('sunLeaf', {
  spring: ['#15291b', '#1f3b22', '#2c512a', '#3c6832', '#51803b'],
  summer: ['#14271a', '#1d3821', '#2a4d29', '#3a6431', '#4f7b3a'],
  autumn: ['#2a2416', '#3e351b', '#564a21', '#6e5f29', '#887532'],
  winter: ['#2e2c26', '#3e3b31', '#514c3e', '#655e4b', '#7a7059'],
});
// bushes and hedges
R('bush', {
  spring: ['#152820', '#1e3a28', '#2c522f', '#406c35', '#5b883c', '#7ea04a'],
  summer: ['#12211d', '#1a3024', '#26442b', '#365a31', '#4c7037', '#6a8448'],
  autumn: ['#22201c', '#342b22', '#4a3829', '#604830', '#745a38', '#866b44'],
  winter: ['#1f2121', '#2b2c2a', '#3a3a35', '#4b4a42', '#5e5b50', '#72705f'],
});
R('hedge', {
  spring: ['#12241e', '#193426', '#24492d', '#336133', '#487a3a', '#64934a'],
  summer: ['#0f1e1b', '#152b22', '#1f3c29', '#2c512f', '#3e6635', '#577a43'],
  autumn: ['#151f1a', '#1c2c20', '#283c26', '#374e2c', '#4a6233', '#62763f'],
  winter: ['#152020', '#1c2b28', '#26392f', '#324736', '#41573e', '#54684a'],
});
// summer blossom on the shrubs (spring a little paler)
R('bushBloom', {
  spring: ['#6e6a5e', '#938c78', '#b8b096', '#cfc8ac'],
  summer: ['#6b6457', '#8f8673', '#b5ac89', '#c8bf9c'],
  autumn: ['#6b6457', '#8f8673', '#b5ac89', '#c8bf9c'],
  winter: ['#6b6457', '#8f8673', '#b5ac89', '#c8bf9c'],
});
R('bushBloomRed', {
  spring: ['#4e2622', '#723a2d', '#944b34', '#a95c3e'],
  summer: ['#4a2420', '#6f382b', '#924932', '#a85a3c'],
  autumn: ['#4a2420', '#6f382b', '#924932', '#a85a3c'],
  winter: ['#4a2420', '#6f382b', '#924932', '#a85a3c'],
});
// berries: muted red in summer
R('berry', {
  spring: ['#cfc8bd', '#ddd7cc', '#e8e3d9', '#f0ece4'],
  summer: ['#3a1a1a', '#5a2522', '#7a3328', '#924932'],
  autumn: ['#1f1a30', '#2e2446', '#443564', '#5c4a82'],
  winter: ['#3a1a1a', '#5a2522', '#7a3328', '#924932'],
});
// woodland floor
R('fern', {
  spring: ['#1e3122', '#253f27', '#2f522d', '#3d6533', '#4f7a3b', '#658e45'],
  summer: ['#1c2e20', '#223a25', '#2b4a2b', '#375c31', '#467037', '#58843f'],
  autumn: ['#2a1d14', '#432a18', '#633c1c', '#875322', '#a86c2b', '#c48b3c'],
  winter: ['#2b2420', '#3a3029', '#4c3e33', '#5f4d3d', '#735e48', '#877055'],
});
R('moss', {
  spring: ['#1f3021', '#283f25', '#34552b', '#456b32', '#5a8139', '#709444'],
  summer: ['#1d2c1f', '#253923', '#304b29', '#3f602f', '#527535', '#68893f'],
  autumn: ['#232a1a', '#313b1f', '#435026', '#58662d', '#6f7c35', '#879141'],
  winter: ['#283230', '#36423c', '#475447', '#596653', '#6e7a63', '#868f78'],
});
R('logWood', ['#1e1719', '#2d2120', '#3d2c26', '#50392d', '#654735', '#7b5a42']);
R('logEnd', ['#3c2a22', '#5c4230', '#7d5c3f', '#a07c55', '#bf9c6e', '#d8bb8a']);
R('mushCap', ['#3c1014', '#6e1a1c', '#a42a24', '#d0432f', '#ea7a52']);
R('mushStem', ['#6f6658', '#968c7a', '#bcb29c', '#ddd4bb']);
R('mushBrown', ['#2a1c16', '#43301f', '#604528', '#7f5d34', '#9c7742']);
R('fallenLeaf', {
  spring: ['#2a2016', '#3e2e1a', '#55401f', '#6d5326', '#86672e'],
  summer: ['#2a2016', '#3e2e1a', '#55401f', '#6d5326', '#86672e'],
  autumn: ['#3a1c14', '#5e2c18', '#8a4320', '#b45f2a', '#d6843a'],
  winter: ['#2e2622', '#3e332c', '#504337', '#635342', '#77644f'],
});
