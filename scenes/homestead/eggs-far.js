import * as THREE from 'three';
import { at, box, boxC, cyl, blob, rock, tube } from '../../engine/geo.js';
import { EBuilder, lin, ease, easeOut, back, clamp, TAU, setShadow } from './eggs-kit.js';

// Easter eggs that reach far: the balloon only the summit telescope shows you, the bottle in the pond
// with a picture map to a buried chest, and the swing that lets seeds fly at sunset.

const V3 = THREE.Vector3;

// ======================================================================================================
// 10. the faraway balloon: look through the summit telescope

/** envelope gores: red and cream, per triangle (so every gore is a clean stripe) */
function envelopeGeo() {
  const prof = [[0.55, 0], [0.7, 0.42], [1.2, 1.2], [1.85, 2.2], [2.2, 3.1], [2.3, 3.8], [2.2, 4.5], [1.85, 5.1], [1.25, 5.55], [0.5, 5.82], [0.001, 5.88]];
  const G = 12, SEG = G * 2;
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), SEG).toNonIndexed();
  g.computeVertexNormals();
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const a = (Math.atan2(z, x) + TAU) % TAU;
    const gore = Math.floor((a / TAU) * G + 0.5) % G;
    const band = y > 3.35 && y < 3.95;
    for (let k = 0; k < 3; k++) {
      c[(i + k) * 3] = 0.5 + (gore % 2 ? 0.04 : 0) + (band ? -0.06 : 0);
      c[(i + k) * 3 + 1] = band ? 1 : gore % 2;
    }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

export function farBalloon(K) {
  const { scene, rig, M, fx, L } = K;
  const P = K.modules.props;
  const tel = P?.anchors?.telescope || P?.telescope;
  if (!tel) return null;
  const dir = Array.isArray(tel.dir) ? tel.dir : [0.62, -0.78];
  const base = new V3(tel.x + dir[0] * 80, tel.y + 6.5, tel.z + dir[1] * 80);

  const balloon = new THREE.Group();
  balloon.name = 'eggs:balloon';
  {
    const b = new EBuilder();
    b.add(envelopeGeo(), M.gore, at(0, 1.7, 0));
    // a teal crown cap and the skirt at the mouth
    b.add(new THREE.CylinderGeometry(0.62, 0.56, 0.25, 12, 1, true), M.gore2, at(0, 1.6, 0), 0.0, 1);
    // ropes to the basket
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + Math.PI / 4;
      const top = new V3(Math.cos(a) * 0.58, 1.6, Math.sin(a) * 0.58), bot = new V3(Math.cos(a) * 0.4, 0.7, Math.sin(a) * 0.4);
      b.add(tube([top, top.clone().lerp(bot, 0.5), bot], 0.03, 3), M.basket, null, -0.1, 1);
    }
    // basket: wicker with a dark rim, a burner frame above it
    b.add(box(0.85, 0.7, 0.85), M.basket, at(0, 0, 0), 0.02, 0);
    b.add(boxC(0.95, 0.09, 0.95), M.basket, at(0, 0.7, 0), -0.12, 0);
    b.add(boxC(0.3, 0.16, 0.3), M.basket, at(0, 1.38, 0), 0, 1);
    for (const s of [-1, 1]) b.add(boxC(0.04, 0.5, 0.04), M.basket, at(s * 0.14, 1.1, 0), 0, 1);
    // sandbags on the rim
    for (const [x, z] of [[0.45, 0.2], [-0.45, -0.1], [0.1, 0.45]]) b.add(blob(0.09, { detail: 0, seed: 3, squash: 1.2 }), M.basket, at(x, 0.58, z), 0.08, 0);
    balloon.add(b.make('eggs:balloon:body'));
    const f = new EBuilder();
    f.add(new THREE.ConeGeometry(0.11, 0.42, 6).translate(0, 0.21, 0), M.flame, at(0, 1.47, 0));
    const flame = f.make('eggs:balloon:flame', { castShadow: false });
    balloon.add(flame);
    balloon.userData.flame = flame;
  }
  balloon.position.copy(base);
  scene.add(balloon);
  const flame = balloon.userData.flame;
  const light = K.light({ pos: base.clone(), radius: 5, color: '#ffb060', intensity: 0.8, night: true, on: true });

  const st = { seq: null, seen: 0, found: false };
  const find = () => {
    if (st.found) return;
    st.found = true;
    K.found('far-balloon');
  };
  const it = K.interact({
    id: 'eggs.telescope', pos: [tel.x, tel.y, tel.z], r: 0.55, label: 'Look through the telescope', who: ['farmer', 'camera'], promptH: 1.45, selfGesture: true,
    when: () => !st.seq,
    onUse(actor, kind) {
      const ctl = K.controls;
      if (!ctl?.setMode) return;
      if (kind === 'farmer') {
        actor.face?.(tel.x + dir[0], tel.z + dir[1]);
        actor.gesture?.('look', { dur: 3 });
      }
      const prev = K.mode;
      const prevPPU = rig.goal.ppu;
      ctl.setMode('camera');
      rig.ease.target = 0.85;
      rig.goal.target.copy(balloon.position);
      rig.goal.target.y += 2.2;
      rig.goal.ppu = 22;
      st.seq = { t: 0, prev, prevPPU };
      K.emit('far-balloon', 'look', balloon.position);
    },
  });
  void it;

  return {
    id: 'far-balloon',
    name: 'the faraway balloon',
    hint: 'The brass telescope on the summit is pointed at something.',
    where: 'far off the north-east of the island, beyond the mountains (shown by the summit telescope)',
    how: 'Climb the trail to the summit and look through the telescope (E as the farmer, or click it in the free camera). The view glides out to a hot air balloon and back. Spotting it up close in the free camera counts too.',
    anchor: balloon.position,
    update(dt, t) {
      // a slow drift round its spot; the burner breathes at night
      balloon.position.set(base.x + Math.sin(t * 0.021) * 9, base.y + Math.sin(t * 0.05) * 0.7, base.z + Math.cos(t * 0.017) * 6);
      balloon.rotation.y = t * 0.03;
      const night = K.isNight() || K.env.hour < 6.2 || K.env.hour > 19.2;
      flame.visible = night || Math.sin(t * 0.4) > 0.75;
      flame.scale.set(1, 0.8 + 0.3 * Math.sin(t * 9) * Math.sin(t * 5.3), 1);
      light.pos.set(balloon.position.x, balloon.position.y + 1.6, balloon.position.z);
      const s = st.seq;
      if (s) {
        s.t += dt;
        if (K.mode !== 'camera') {
          st.seq = null; // the player took over
        } else {
          rig.goal.target.set(balloon.position.x, balloon.position.y + 2.2, balloon.position.z);
          if (s.t > 2.4) find();
          if (s.t > 8.5) {
            const ctl = K.controls;
            st.seq = null;
            if (s.prev !== 'camera') ctl?.setMode(s.prev);
            else {
              rig.ease.target = 1.2;
              rig.goal.target.set(tel.x, tel.y, tel.z);
              rig.goal.ppu = s.prevPPU;
            }
          }
        }
      }
      // spotted up close in the free camera
      if (!st.found && !s && K.mode === 'camera' && rig.ppu >= 10) {
        if (K.onScreen(balloon.position, 0.45, 0.5)) st.seen += dt;
        else st.seen = Math.max(0, st.seen - dt);
        if (st.seen > 1.2) find();
      }
      void fx;
      void L;
    },
  };
}

// ======================================================================================================
// 11. the bottle in the pond: a picture map to a buried chest by the bridge

function mapGeo(M) {
  // in map space: x right, y up, the sheet faces +z. 1.9 x 1.35 m. Pictures only.
  const b = new EBuilder();
  const W = 1.9, H = 1.35;
  b.add(boxC(W, H, 0.03), M.paper, null, 0.04, 0);
  for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.065, 0.065, W + 0.06, 8).rotateZ(Math.PI / 2), M.paper, at(0, s * (H / 2 + 0.02), 0.01), -0.06, 0);
  // inked frame
  const z = 0.02;
  const line = (x0, y0, x1, y1, w = 0.06) => {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
    b.add(boxC(l, w, 0.01), M.paper, at((x0 + x1) / 2, (y0 + y1) / 2, z, 0, 1, 0, Math.atan2(dy, dx)), 0, 1);
  };
  const iw = W / 2 - 0.1, ih = H / 2 - 0.09;
  line(-iw, -ih, iw, -ih);
  line(-iw, ih, iw, ih);
  line(-iw, -ih, -iw, ih);
  line(iw, -ih, iw, ih);
  // the pond, the dock, the river running down to the right, the bridge over it
  const pond = new THREE.CircleGeometry(0.21, 16).scale(1.3, 0.82, 1);
  b.add(pond, M.mapInk, at(-0.42, 0.22, z + 0.005), 0.02, 0);
  b.add(boxC(0.2, 0.06, 0.01), M.paper, at(-0.72, 0.2, z + 0.01), 0, 1);
  const riv = [[-0.2, 0.14], [0.0, 0.02], [0.18, -0.1], [0.34, -0.16], [0.52, -0.24], [0.7, -0.36], [0.84, -0.5]];
  for (let i = 0; i < riv.length - 1; i++) {
    const [x0, y0] = riv[i], [x1, y1] = riv[i + 1];
    const l = Math.hypot(x1 - x0, y1 - y0);
    b.add(boxC(l + 0.03, 0.07 + i * 0.006, 0.01), M.mapInk, at((x0 + x1) / 2, (y0 + y1) / 2, z + 0.004, 0, 1, 0, Math.atan2(y1 - y0, x1 - x0)), -0.04, 0);
  }
  for (const o of [-0.05, 0.05]) b.add(boxC(0.05, 0.22, 0.01), M.paper, at(0.43 + o, -0.2 + o * 0.45, z + 0.012, 0, 1, 0, 0.42), 0, 1);
  // mountains along the top left, the oak and woods on the hill above the bridge
  for (const [x, y, s] of [[-0.68, 0.47, 1], [-0.5, 0.49, 1.25], [-0.31, 0.46, 0.9]]) {
    const tri = new THREE.CircleGeometry(0.09 * s, 3).rotateZ(Math.PI / 2);
    b.add(tri, M.paper, at(x, y, z + 0.006), -0.1, 1);
  }
  for (const [x, y, r] of [[0.33, 0.27, 0.085], [0.47, 0.33, 0.07], [0.58, 0.24, 0.06], [-0.05, 0.42, 0.05]]) {
    b.add(new THREE.CircleGeometry(r, 10), M.mapInk, at(x, y, z + 0.006), 0.04, 1);
    b.add(boxC(0.025, 0.06, 0.01), M.paper, at(x, y - r - 0.02, z + 0.004), 0, 1);
  }
  // the way: dots from the dock round the pond, along the river, over the bridge, to the mark
  const way = [[-0.66, 0.14], [-0.56, 0.06], [-0.43, 0.02], [-0.3, 0.0], [-0.17, -0.06], [-0.04, -0.14], [0.09, -0.21], [0.22, -0.28], [0.34, -0.31], [0.46, -0.27], [0.53, -0.18], [0.6, -0.1]];
  for (const [x, y] of way) b.add(boxC(0.045, 0.045, 0.01), M.paper, at(x, y, z + 0.01), -0.05, 1);
  const g = b.make('eggs:map:sheet', { castShadow: false });
  // the mark: a red five-point star
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.07 : 0.165, a = Math.PI / 2 + (i / 10) * TAU;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const mark = new EBuilder();
  mark.add(new THREE.ShapeGeometry(s), M.mapMark, at(0.7, -0.08, z + 0.016));
  const mg = mark.make('eggs:map:mark', { castShadow: false });
  const out = new THREE.Group();
  out.add(g, mg);
  return out;
}

export function bottleMap(K) {
  const { scene, world, M, fx, L, rig } = K;
  const P = K.modules.props;
  const dockEnd = P?.anchors?.dockEnd || P?.dockEnd || { x: 3.8, y: L.POND.level + 0.5, z: 8.8 };
  const level = L.POND.level;
  const home = new V3(5.25, level, 9.55);

  // the bottle (round F): 0.38 m of pale sea glass with a cork (local +x towards the cork), floating high, about
  // three quarters above the water, so it reads as a 4-5 px bottle at the play zoom (ppu 12): lighter than the pond,
  // a lit highlight along its top, the rolled map inside as a paler band, a tan cork, and a darker water ring round
  // it (flagged as water, like the ducks')
  const BR = 0.085; // body radius
  const bottle = new THREE.Group();
  bottle.name = 'eggs:bottle';
  {
    const b = new EBuilder();
    b.add(new THREE.CylinderGeometry(BR, BR, 0.2, 10).rotateZ(Math.PI / 2), M.bottle, at(-0.07, 0, 0), 0.18, 0); // body
    b.add(new THREE.CylinderGeometry(0.042, BR, 0.06, 10).rotateZ(-Math.PI / 2), M.bottle, at(0.06, 0, 0), 0.2, 0); // shoulder
    b.add(new THREE.CylinderGeometry(0.042, 0.042, 0.07, 8).rotateZ(Math.PI / 2), M.bottle, at(0.125, 0, 0), 0.24, 0); // neck
    b.add(new THREE.CylinderGeometry(0.047, 0.044, 0.06, 8).rotateZ(-Math.PI / 2), M.bottle, at(0.18, 0, 0), 0.1, 1); // cork
    // the rolled map inside shows as a paler band through the glass
    b.add(new THREE.CylinderGeometry(BR + 0.003, BR + 0.003, 0.07, 10).rotateZ(Math.PI / 2), M.bottle, at(-0.085, 0, 0), 0.3, 0);
    // the lit glass highlight along the top
    b.add(boxC(0.18, 0.02, 0.07), M.bottle, at(-0.05, BR + 0.004, -0.01), 0.5, 0);
    bottle.add(b.make('eggs:bottle:glass'));
  }
  bottle.position.copy(home);
  scene.add(bottle);
  const ring = new THREE.Group();
  ring.name = 'eggs:bottle:ring';
  {
    const b = new EBuilder();
    b.add(new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2), M.waterRing, at(0, 0, 0, 0, [0.3, 1, 0.19]));
    ring.add(b.make('eggs:bottle:ring', { castShadow: false }));
  }
  ring.position.set(home.x, level + 0.006, home.z);
  scene.add(ring);

  // the map (shown floating, facing the camera, when the bottle is opened)
  const map = new THREE.Group();
  map.name = 'eggs:map';
  const sheet = mapGeo(M);
  map.add(sheet);
  map.visible = false;
  scene.add(map);

  // the dig spot by the bridge, on the north bank east of it, and the chest under it
  const dx = 38.4, dz = 15.6;
  const dy = L.height(dx, dz);
  const dig = new THREE.Group();
  dig.name = 'eggs:dig';
  dig.position.set(dx, dy, dz);
  {
    const b = new EBuilder();
    b.add(blob(0.24, { detail: 1, lump: 0.25, seed: 5, squash: 0.32 }), M.soil, at(0, 0.0, 0), 0.04, 0);
    for (const [x, z, r] of [[0.22, 0.12, 0.05], [-0.2, 0.15, 0.04], [0.05, -0.22, 0.045]]) b.add(rock(r, 30 + x * 10, 0.7), M.soil, at(x, 0.01, z), 0.06, 1);
    // a cross of sticks pushed into the mound (a marker, not a letter: two sticks leaning)
    b.add(boxC(0.03, 0.34, 0.03), M.soil, at(-0.04, 0.16, 0, 0.3, 1, 0, 0.32), -0.1, 1);
    dig.add(b.make('eggs:dig:mound'));
  }
  const hole = new THREE.Group();
  {
    const b = new EBuilder();
    b.add(new THREE.CylinderGeometry(0.31, 0.27, 0.02, 12), M.hole, at(0, 0.005, 0));
    b.add(blob(0.22, { detail: 1, lump: 0.3, seed: 9, squash: 0.45 }), M.soil, at(0.42, 0.0, -0.16), 0.0, 0);
    hole.add(b.make('eggs:dig:hole', { castShadow: false }));
  }
  hole.visible = false;
  dig.add(hole);
  dig.visible = false;
  scene.add(dig);
  // the chest: planks with iron bands, a round lid, coins inside
  const chest = new THREE.Group();
  const lid = new THREE.Group();
  {
    const b = new EBuilder();
    b.add(box(0.42, 0.24, 0.3), M.chest, null, 0.0, 0);
    for (const x of [-0.13, 0.13]) b.add(box(0.035, 0.25, 0.31), M.chest, at(x, 0, 0), -0.05, 1);
    b.add(boxC(0.07, 0.08, 0.02), M.gold, at(0, 0.18, 0.155), 0, 0);
    for (let i = 0; i < 6; i++) b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.016, 8), M.gold, at(-0.12 + i * 0.05, 0.245 + (i % 2) * 0.01, -0.02 + (i % 3) * 0.04, 0, 1, 0.2 * (i % 2), 0), 0.05 * (i % 3), 0);
    chest.add(b.make('eggs:chest:body'));
    const l = new EBuilder();
    l.add(new THREE.CylinderGeometry(0.15, 0.15, 0.42, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0, 0.15), M.chest, null, 0.06, 0);
    for (const x of [-0.13, 0.13]) l.add(new THREE.CylinderGeometry(0.155, 0.155, 0.035, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(x, 0, 0.15), M.chest, null, -0.05, 1);
    lid.add(l.make('eggs:chest:lid'));
    lid.position.set(0, 0.24, -0.15);
    chest.add(lid);
  }
  chest.visible = false;
  chest.scale.setScalar(1.3); // chunky enough to read in the long grass
  chest.rotation.y = Math.PI / 4 - 0.25;
  dig.add(chest);
  const glow = K.light({ pos: new V3(dx, dy + 0.5, dz), radius: 2.6, color: '#ffd36a', intensity: 0 });

  const st = { stage: 0, mapT: -1, digT: -1, sparkT: 0, found: false, splashed: false, day: K.day, from: new V3() };
  const freeze = () => K.env.seasonWeight(3) > 0.55;
  const bottleIt = K.interact({
    id: 'eggs.bottle', pos: home.clone(), r: 0.45, label: 'Fish out the bottle', labels: { camera: 'Open the bottle' }, who: ['farmer', 'camera'], promptH: 0.7, selfGesture: true,
    when: () => st.stage === 0,
    onUse(actor, kind) {
      if (kind === 'farmer') actor.gesture?.('pet');
      st.stage = 1;
      st.mapT = 0;
      const p = bottle.position;
      for (let i = 0; i < 12; i++) fx.spark(p.x, level + 0.02, p.z, { size: 1, shape: 0, glow: 0, life: 0.5, vx: (Math.random() - 0.5) * 1.2, vy: 1 + Math.random(), vz: (Math.random() - 0.5) * 1.2, gravity: 6, color: i % 2 ? '#cfe3e3' : '#f1f8f6' }, true);
      K.emit('bottle', 'splash', p);
      bottle.visible = false;
      // the map opens above whoever fished it out
      const a = K.actor;
      if (a) st.from.set(a.pos.x, a.pos.y + 2.25, a.pos.z);
      else st.from.set(p.x, level + 2.0, p.z);
      dig.visible = true;
    },
  });
  const digIt = K.interact({
    id: 'eggs.dig', pos: [dx, dy, dz], r: 0.4, label: 'Dig here', who: ['farmer', 'cat', 'camera'], promptH: 0.7, selfGesture: true,
    when: () => st.stage === 1,
    onUse(actor, kind) {
      if (kind === 'farmer') actor.gesture?.('pet');
      else if (kind === 'cat') actor.gesture?.('look');
      st.stage = 2;
      st.digT = 0;
      K.emit('treasure', 'dig', dig.position);
    },
  });
  void digIt;

  return {
    id: 'treasure',
    name: 'the buried treasure',
    hint: 'Something is bobbing in the pond, just past the end of the dock.',
    where: 'the bottle floats in the pond off the end of the dock; the chest is buried on the north bank east of the river bridge',
    how: 'Stand at the end of the dock and fish out the bottle (E). A picture map opens: pond, river, bridge and a red star. Go to the star (just east of the bridge, north bank) and dig (farmer or cat).',
    anchor: home,
    /** test hooks */
    open() {
      bottleIt.onInteract({ kind: 'camera' });
    },
    dig() {
      if (st.stage === 1) digIt.onInteract({ kind: 'camera' });
    },
    update(dt, t) {
      // bob and drift on the pond (stuck fast in the winter ice)
      if (st.stage === 0) {
        const fr = freeze();
        const k = fr ? 0 : 1;
        // a slow bob, axis a little over the water (on the winter ice it rests on its side)
        bottle.position.set(home.x + Math.sin(t * 0.13) * 0.18 * k, level + (fr ? BR * 0.85 : 0.045 + Math.sin(t * 1.2) * 0.014), home.z + Math.cos(t * 0.11) * 0.12 * k);
        bottle.rotation.set(Math.sin(t * 0.9) * 0.14 * k, 0.5 + Math.sin(t * 0.05) * 0.6 * k, Math.sin(t * 1.1 + 1) * 0.06 * k);
        bottleIt.pos.copy(bottle.position);
        // the darker ring stays on the water under it (none on the ice)
        ring.visible = bottle.visible && !fr;
        ring.position.set(bottle.position.x, level + 0.006, bottle.position.z);
        ring.rotation.y = bottle.rotation.y;
        // a glint off the glass now and then (it catches the eye from the dock)
        if ((st.sparkT -= dt) <= 0) {
          st.sparkT = 2.5 + Math.random() * 2.5;
          fx.spark(bottle.position.x, bottle.position.y + BR + 0.02, bottle.position.z, { size: 2, glow: 0.9, life: 0.45, color: '#e8fff4' });
        }
      } else ring.visible = false;
      // the map: unrolls, hangs there a while (camera-facing), rolls up again
      if (st.mapT >= 0) {
        st.mapT += dt;
        const u = st.mapT;
        const open = u < 0.6 ? easeOut(u / 0.6) : u < 7.6 ? 1 : 1 - clamp((u - 7.6) / 0.45);
        map.visible = open > 0.01;
        const v = K.view();
        map.position.copy(st.from).addScaledVector(v.off, 6);
        map.position.y += 0.15 * (1 - open);
        K.billboard(map);
        sheet.scale.set(0.92 + 0.08 * open, Math.max(0.03, open), 1);
        if (u > 8.1) {
          st.mapT = -1;
          map.visible = false;
        }
      }
      // the spot sparkles until it is dug
      if (st.stage === 1 && Math.random() < dt * 2.4) {
        fx.spark(dx + (Math.random() - 0.5) * 0.4, dy + 0.08 + Math.random() * 0.15, dz + (Math.random() - 0.5) * 0.4, { size: Math.random() < 0.3 ? 2 : 1, glow: 1.1, life: 0.9, vy: 0.3, color: Math.random() < 0.5 ? '#ffe9a0' : '#fff6d0' });
      }
      // digging: dirt flies, the chest rises, the lid opens on a glint of gold
      if (st.digT >= 0) {
        st.digT += dt;
        const u = st.digT;
        if (u < 0.9 && Math.random() < dt * 30) {
          fx.spark(dx + (Math.random() - 0.5) * 0.2, dy + 0.05, dz + (Math.random() - 0.5) * 0.2, { size: 1, shape: 0, glow: 0, life: 0.55, vx: (Math.random() - 0.5) * 1.4, vy: 1.2 + Math.random() * 1.0, vz: (Math.random() - 0.5) * 1.4, gravity: 7, color: Math.random() < 0.5 ? '#5a3f2e' : '#704f3a' }, true);
        }
        if (u > 0.8) {
          dig.children[0].visible = false;
          hole.visible = true;
          chest.visible = true;
          const r = clamp((u - 0.8) / 0.7);
          chest.position.y = -0.34 + 0.36 * back(r);
        }
        const o = clamp((u - 1.7) / 0.5);
        lid.rotation.x = -1.9 * easeOut(o);
        glow.on = u > 1.7 && u < 30;
        glow.intensity = 1.1 * o * (0.85 + 0.15 * Math.sin(u * 7));
        if (u > 1.8 && u < 4 && Math.random() < dt * 10) fx.spark(dx + (Math.random() - 0.5) * 0.25, dy + 0.3 + Math.random() * 0.1, dz + (Math.random() - 0.5) * 0.25, { size: Math.random() < 0.4 ? 2 : 1, glow: 1.3, life: 0.7, vy: 0.5, color: Math.random() < 0.5 ? '#ffe28a' : '#fff6c8' });
        if (u > 1.95 && !st.found) {
          st.found = true;
          K.found('treasure');
          K.emit('treasure', 'chime', dig.position);
        }
        if (u > 30) {
          // the chest settles back into the ground; a fresh bottle drifts in on a later day
          const s = clamp((u - 30) / 1.5);
          chest.position.y = 0.02 - 0.4 * s;
          if (s >= 1) {
            st.digT = -1;
            chest.visible = false;
            glow.on = false;
            st.stage = 3;
            st.day = K.day;
          }
        }
      }
      if (st.stage === 3 && K.day !== st.day) {
        st.stage = 0;
        bottle.visible = true;
        dig.visible = false;
        dig.children[0].visible = true;
        hole.visible = false;
        lid.rotation.x = 0;
      }
      void rig;
      void world;
    },
  };
}

// ======================================================================================================
// 12. the sunset swing: push the swing as the sun goes down and seeds float away into the evening

export function sunsetSwing(K) {
  const { world, fx, env } = K;
  const P = K.modules.props;
  const seat = P?.anchors?.swingSeat || P?.swingSeat;
  if (!seat) return null;
  const st = { emit: 0, foundT: -1, small: 0 };
  const kinds = [
    { cols: ['#f4a0b8', '#ffd0dc', '#e888a8'], glow: 0.28, shape: 0 },
    { cols: ['#fff6e0', '#ffe8b0', '#ffffff'], glow: 0.6, shape: 2 },
    { cols: ['#e8a040', '#d06a28', '#f2c25a'], glow: 0.2, shape: 0 },
    { cols: ['#e6f0ff', '#ffffff', '#cfe0ff'], glow: 0.8, shape: 2 },
  ];
  world.on((type, d) => {
    if (type !== 'props' || d?.id !== 'swing' || !d.push) return;
    if (K.isSunset() && !K.rainy()) {
      st.emit = 2.4;
      st.foundT = 0;
      K.emit('sunset-swing', 'whoosh', seat);
    } else st.small = 0.25;
  });
  const seed = (k, n) => {
    const s = kinds[Math.max(0, Math.min(3, env.seasonIndex))];
    for (let i = 0; i < n; i++) {
      const w = env.wind;
      fx.spark(seat.x + (Math.random() - 0.5) * 1.2, seat.y + 0.1 + Math.random() * 0.6, seat.z + (Math.random() - 0.5) * 1.2, {
        size: Math.random() < 0.25 ? 2 : 1,
        shape: s.shape,
        glow: s.glow * k,
        life: 5.5 + Math.random() * 3.5,
        vx: -0.55 + w.x * 0.35 + (Math.random() - 0.5) * 0.4,
        vy: 0.35 + Math.random() * 0.45,
        vz: -0.2 + w.y * 0.35 + (Math.random() - 0.5) * 0.4,
        drag: 0.15,
        gravity: -0.02,
        color: s.cols[i % 3],
      });
    }
  };
  return {
    id: 'sunset-swing',
    name: 'the sunset swing',
    hint: 'Give the old swing a push while the sun goes down.',
    where: 'the swing under the big oak on the east hill',
    how: 'Push the swing (E) at sunset (17:12 to 19:54) when it is not raining. Seeds or petals (snow glitter in winter) lift off the hill and float away into the evening.',
    anchor: new V3(seat.x, seat.y, seat.z),
    update(dt) {
      if (st.emit > 0) {
        st.emit -= dt;
        if (Math.random() < dt * 22) seed(1, 1);
      }
      if (st.small > 0) {
        st.small -= dt;
        if (Math.random() < dt * 10) seed(0.4, 1);
      }
      if (st.foundT >= 0) {
        st.foundT += dt;
        if (st.foundT > 1.6) {
          st.foundT = -1;
          K.found('sunset-swing');
        }
      }
    },
  };
}
