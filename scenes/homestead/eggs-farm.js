import * as THREE from 'three';
import { at, box, boxC, cyl, cone, blob } from '../../engine/geo.js';
import { EBuilder, Glows, lin, ease, easeOut, back, clamp, TAU, setShadow } from './eggs-kit.js';

// Easter eggs around the farm: the golden egg in the coop nest box, the wishing well, the snowman,
// the mill mouse and the cat's ball of yarn. Each builder returns { id, name, hint, where, how, update }
// or null when what it needs is missing.

const V3 = THREE.Vector3;

/** a smooth egg shape: radius r, a little pointed at the top */
export function eggGeo(r, tall = 1.28, seg = 10) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / r;
    const k = 1 - 0.16 * Math.max(0, y);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * tall, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
const ell = (rx, ry, rz, seg = 10) => new THREE.SphereGeometry(1, seg, Math.max(5, seg - 3)).scale(rx, ry, rz);

// ======================================================================================================
// 1. the golden egg: now and then, at first light, the hens leave one in the nest box

export function goldenEgg(K) {
  const { scene, world, M, fx, L } = K;
  let home = null;
  const coopG = scene.getObjectByName('buildings:coop');
  if (coopG) {
    coopG.updateMatrixWorld(true);
    // the nest box (buildings-farm.js): inside x 1.0..1.46, straw top at y 1.09, between two white eggs
    home = coopG.localToWorld(new V3(1.24, 1.125, -0.065));
  } else if (K.modules.buildings?.coopNest) {
    const n = K.modules.buildings.coopNest, S = L.SITES.coop, th = -(S.ry || 0);
    home = new V3(n.x - Math.cos(th) * 0.72, L.height(S.x, S.z) + 0.02 + 1.125, n.z + Math.sin(th) * 0.72);
  }
  if (!home) return null;

  const b = new EBuilder();
  b.add(eggGeo(0.058), M.gold, null, 0.04, 0);
  const egg = b.make('eggs:golden-egg');
  setShadow(egg, false);
  egg.position.copy(home);
  egg.visible = false;
  scene.add(egg);
  const light = K.light({ pos: home.clone(), radius: 2.0, color: '#ffd36a', intensity: 0 });
  const RISE = 0.95, BIG = 2.8; // it floats up in front of the dark roof, where the gold reads best

  const st = { present: false, inDawn: false, missed: 0, show: null, hintT: 1.5 };
  world.on((type, d) => {
    if (type !== 'building' || d?.id !== 'coop-nest' || st.show) return;
    if (!K.isDawn()) return;
    if (st.present) {
      st.present = false;
      st.missed = 0;
      st.show = { t: 0, found: false };
      egg.visible = true;
      egg.position.copy(home);
      egg.scale.setScalar(1);
      light.on = true;
      K.emit('golden-egg', 'glint', home);
    } else st.missed++;
  });

  return {
    id: 'golden-egg',
    name: 'the golden egg',
    hint: 'The hens are at their most generous at first light.',
    where: 'coop nest box (east side of the coop)',
    how: 'Check the nest box at dawn (05:00 to 08:45). About every other dawn, and always the dawn after an empty check.',
    anchor: home,
    /** test hook: lay the egg now */
    force() {
      st.present = true;
      st.inDawn = true;
    },
    update(dt) {
      const d = K.isDawn();
      if (d && !st.inDawn) st.present = st.missed > 0 || K.rng.next() < 0.55;
      if (!d) st.present = false;
      st.inDawn = d;
      // a faint glint over the box while a golden egg is waiting
      if (st.present && !st.show && (st.hintT -= dt) <= 0) {
        st.hintT = 2.2 + Math.random() * 1.8;
        fx.spark(home.x + (Math.random() - 0.5) * 0.3, home.y + 0.12, home.z + (Math.random() - 0.5) * 0.3, { size: 2, glow: 0.8, life: 0.7, vy: 0.12, color: '#ffe9a0' });
      }
      const s = st.show;
      if (!s) return;
      s.t += dt;
      const t = s.t;
      let y = 0, sc = 1;
      if (t < 0.35) {
        y = 0;
      } else if (t < 1.15) {
        const u = (t - 0.35) / 0.8;
        y = RISE * easeOut(u);
        sc = 1 + (BIG - 1) * ease(u);
      } else if (t < 2.75) {
        y = RISE + Math.sin((t - 1.15) * 3.2) * 0.035;
        sc = BIG;
      } else {
        const u = clamp((t - 2.75) / 0.3);
        y = RISE;
        sc = BIG * (1 + 0.25 * Math.sin(u * Math.PI)) * (1 - u);
      }
      egg.position.set(home.x, home.y + y, home.z);
      egg.scale.setScalar(Math.max(0.001, sc));
      egg.rotation.y += dt * (t < 2.75 ? 2.4 : 6);
      light.pos.set(home.x, home.y + y + 0.15, home.z);
      light.intensity = 0.65 * clamp(t / 0.6) * (1 - clamp((t - 2.75) / 0.4)) * (0.85 + 0.15 * Math.sin(t * 9));
      if (t > 0.4 && t < 2.75 && Math.random() < dt * 9) {
        const a = Math.random() * TAU, r = 0.16 + Math.random() * 0.1;
        fx.spark(home.x + Math.cos(a) * r, home.y + y + (Math.random() - 0.3) * 0.2, home.z + Math.sin(a) * r, { size: Math.random() < 0.3 ? 3 : 2, glow: 1.2, life: 0.6, vy: 0.2, color: Math.random() < 0.5 ? '#fff2b0' : '#ffd25a' });
      }
      if (!s.found && t > 1.2) {
        s.found = true;
        K.found('golden-egg');
      }
      if (t >= 2.75 && !s.pop) {
        s.pop = true;
      }
      if (t > 3.05) {
        fx.burst(home.x, home.y + RISE, home.z, 14, { speed: 1.1, up: 0.5, life: 0.8, size: 2, glow: 1.3, colors: ['#fff2b0', '#ffd25a', '#ffe9a0'] });
        K.emit('golden-egg', 'pop', egg.position);
        egg.visible = false;
        light.on = false;
        st.show = null;
      }
    },
  };
}

// ======================================================================================================
// 2. the wishing well: crank it on a clear night, a coin glints in the bucket and a star shoots away

export function wishingWell(K) {
  const { world, fx, L, scene } = K;
  const B = K.modules.buildings;
  const S = L.SITES.well;
  const w = B?.well || { x: S.x, y: L.height(S.x, S.z), z: S.z };
  const rim = new V3(w.x + 0.05, w.y + 1.08, w.z + 0.1);
  const heads = new Glows(scene, 8, 'eggs:star');
  const cWhite = lin('#fffbe8'), cWarm = lin('#ffe6a0'), cBlue = lin('#bcd2ff');
  const star = new V3();
  const dir = new V3();
  const tmp = new V3();
  let seq = null;
  world.on((type, d) => {
    if (type !== 'building' || d?.id !== 'well-crank' || seq) return;
    seq = { t: 0, night: K.isNight(), clear: K.clearSky(), glint: false, gest: false, found: false, trail: 0 };
  });

  return {
    id: 'wishing-well',
    name: 'the wishing well',
    hint: 'Make a wish at the well when the night sky is clear.',
    where: 'the well in the yard, east of the cabin',
    how: 'Turn the well crank at night (20:00 to 04:54) with a clear sky. When the bucket comes back up a coin glints and a star rises and shoots away.',
    anchor: rim,
    update(dt) {
      heads.begin();
      const s = seq;
      if (s) {
        s.t += dt;
        const t = s.t;
        // the bucket is back up about 5.1 s after the crank (buildings: 1.9 s down, 0.7 s, 2.5 s up)
        if (!s.glint && t > 5.15) {
          s.glint = true;
          if (s.night) {
            fx.spark(rim.x - 0.06, rim.y, rim.z + 0.05, { size: 3, glow: 1.6, life: 0.5, color: '#fff6c8' });
            fx.burst(rim.x, rim.y, rim.z, 6, { speed: 0.35, up: 0.25, life: 0.5, size: 1, glow: 1.1, color: '#ffe6a0' });
            K.emit('wishing-well', 'glint', rim);
          }
        }
        const wish = s.night && s.clear;
        if (wish && t > 5.6 && t < 6.75) {
          // the wish rises out of the bucket, twinkling
          const u = (t - 5.6) / 1.15;
          star.set(rim.x, rim.y + 0.1 + 2.7 * easeOut(u), rim.z);
          const tw = Math.sin(t * 22) > 0 ? 5 : 3;
          const v = K.view();
          tmp.copy(star).addScaledVector(v.off, 30);
          heads.add(tmp.x, tmp.y, tmp.z, tw, 2.2, cWhite, 2);
          heads.add(tmp.x, tmp.y, tmp.z, 1, 2.4, cWarm, 0);
          if (Math.random() < dt * 14) fx.spark(tmp.x + (Math.random() - 0.5) * 0.08, tmp.y - 0.1, tmp.z, { size: 1, glow: 0.9, life: 0.5, vy: -0.15, color: '#ffe6a0' });
          if (!s.gest && K.actor?.kind === 'farmer' && Math.hypot(K.actor.pos.x - w.x, K.actor.pos.z - w.z) < 3) {
            s.gest = true;
            K.actor.gesture?.('sky');
          }
          if (!s.whoosh) {
            s.whoosh = true;
            K.emit('wishing-well', 'rise', rim);
          }
        }
        if (wish && t >= 6.75 && t < 8.6) {
          // ...then shoots away across the sky, up and to the right of the view, a long glittering tail
          const v = K.view();
          if (!s.shot) {
            s.shot = true;
            dir.copy(v.right).multiplyScalar(0.84).addScaledVector(v.up, 0.54).normalize();
            s.from = star.clone().addScaledVector(v.off, 30);
            K.emit('wishing-well', 'whoosh', star);
          }
          const u = t - 6.75;
          const sp = 9 + 26 * u;
          tmp.copy(s.from).addScaledVector(dir, 9 * u + 13 * u * u);
          heads.add(tmp.x, tmp.y, tmp.z, Math.sin(t * 30) > 0 ? 5 : 4, 2.6, cWhite, 2);
          heads.add(tmp.x, tmp.y, tmp.z, 2, 2.6, cWarm, 0);
          s.trail += dt * (40 + sp * 2);
          while (s.trail >= 1) {
            s.trail -= 1;
            const k = Math.random();
            fx.spark(tmp.x - dir.x * k * 0.5, tmp.y - dir.y * k * 0.5, tmp.z - dir.z * k * 0.5, { size: k < 0.3 ? 2 : 1, shape: 0, glow: 1.5, life: 0.45 + Math.random() * 0.55, color: Math.random() < 0.6 ? '#ffe6a0' : '#bcd2ff' });
          }
          if (!s.found && u > 0.5) {
            s.found = true;
            K.found('wishing-well');
          }
        }
        if (t > 9) seq = null;
      }
      heads.end();
      void cBlue;
    },
  };
}

// ======================================================================================================
// 3. the snowman: in winter, roll three snowballs by the cabin

export function snowman(K) {
  const { scene, world, M, fx, L } = K;
  const x = -13.25, z = -2.35;
  const y = L.height(x, z);
  const yaw = Math.PI / 4; // looks towards the default camera (south-east)
  const root = new THREE.Group();
  root.name = 'eggs:snowman';
  root.position.set(x, y, z);
  root.rotation.y = yaw;
  scene.add(root);

  const R0 = 0.4, R1 = 0.29, R2 = 0.205;
  const y0 = R0 * 0.86 - 0.02;
  const y1 = y0 + R0 * 0.86 + R1 * 0.78;
  const y2 = y1 + R1 * 0.9 + R2 * 0.85;
  const ball = (r, sq, seed) => blob(r, { detail: 2, lump: 0.05, seed, squash: sq });
  const parts = [];
  // base
  {
    const b = new EBuilder();
    b.add(ball(R0, 0.86, 3), M.snow, at(0, y0, 0), 0.02);
    // a few lumps of packed snow round the foot
    for (let i = 0; i < 5; i++) {
      const a = i * 1.37 + 0.4;
      b.add(ball(0.1 + (i % 2) * 0.04, 0.6, 10 + i), M.snow, at(Math.cos(a) * 0.38, 0.03, Math.sin(a) * 0.38), -0.02);
    }
    parts.push(b.make('eggs:snowman:base'));
  }
  // middle, buttons, stick arms
  {
    const b = new EBuilder();
    b.add(ball(R1, 0.9, 5), M.snow, at(0, 0, 0), 0.04);
    for (const [yy, s] of [[0.06, 1], [-0.1, 0.9]]) b.add(boxC(0.06 * s, 0.06 * s, 0.04), M.snow, at(0, yy, R1 - 0.01), -0.1, 1);
    for (const side of [-1, 1]) {
      const sx = side * (R1 - 0.04);
      b.add(new THREE.CylinderGeometry(0.022, 0.03, 0.5, 5).translate(0, 0.25, 0), M.twig, at(sx, 0.05, 0, 0, 1, 0, -side * 1.0), -0.02);
      b.add(new THREE.CylinderGeometry(0.016, 0.02, 0.16, 4).translate(0, 0.08, 0), M.twig, at(sx + side * 0.33, 0.27, 0, 0, 1, 0, -side * 0.25), 0.02);
    }
    const g = b.make('eggs:snowman:middle');
    g.position.y = y1;
    parts.push(g);
  }
  // head: coal eyes, carrot nose, a red scarf
  {
    const b = new EBuilder();
    b.add(ball(R2, 0.95, 8), M.snow, at(0, 0, 0), 0.06);
    for (const side of [-1, 1]) b.add(boxC(0.056, 0.06, 0.05), M.snow, at(side * 0.072, 0.06, R2 - 0.004), -0.2, 1);
    b.add(new THREE.ConeGeometry(0.036, 0.19, 6).rotateX(Math.PI / 2).translate(0, 0, 0.095), M.trim, at(0, -0.005, R2 - 0.03, 0.08), 0.05, 0);
    b.add(new THREE.TorusGeometry(0.17, 0.05, 5, 12).rotateX(Math.PI / 2), M.trim, at(0, -R2 * 0.78, 0), 0.02, 1);
    b.add(boxC(0.09, 0.22, 0.04), M.trim, at(0.11, -R2 * 0.78 - 0.11, 0.13, -0.5, 1, 0.1, 0.15), -0.04, 1);
    b.add(boxC(0.1, 0.03, 0.045), M.trim, at(0.11, -R2 * 0.78 - 0.225, 0.13, -0.5, 1, 0.1, 0.15), 0.08, 1);
    const g = b.make('eggs:snowman:head');
    g.position.y = y2;
    parts.push(g);
  }
  for (const p of parts) {
    p.visible = false;
    root.add(p);
  }
  const st = { stage: 0, pop: [-1, -1, -1], gone: 0, melt: 0 };
  const labels = ['Roll a snowball', 'Roll another snowball', 'Add a head'];
  world.addCollider({ x, z, r: 0.42 });
  const col = world.colliders[world.colliders.length - 1];
  col.enabled = false;
  const it = K.interact({
    id: 'eggs.snowman', pos: [x, y, z], r: 0.5, label: labels[0], who: ['farmer', 'camera'], promptH: 1.0, selfGesture: true,
    when: () => K.snowLying() && st.stage < 3 && st.melt === 0,
    onUse(actor) {
      if (actor?.kind === 'farmer') actor.gesture?.(st.stage < 2 ? 'pet' : 'reach');
      const i = st.stage;
      parts[i].visible = true;
      st.pop[i] = 0;
      st.stage++;
      col.enabled = true;
      it._eggs.base = labels[Math.min(2, st.stage)];
      it.label = it._eggs.base;
      const py = [y0, y1, y2][i] + y;
      for (let k = 0; k < 10; k++) fx.spark(x + (Math.random() - 0.5) * 0.7, py - 0.1 + Math.random() * 0.2, z + (Math.random() - 0.5) * 0.7, { size: 1, shape: 0, glow: 0, life: 0.6, vy: 0.5 + Math.random() * 0.5, vx: (Math.random() - 0.5) * 0.8, vz: (Math.random() - 0.5) * 0.8, gravity: 2.4, color: k % 2 ? '#e6edf5' : '#cad5e5' }, true);
      K.emit('snowman', 'snow', { x, y: py, z });
      if (st.stage === 3) {
        st.done = 0;
      }
    },
  });

  return {
    id: 'snowman',
    name: 'a snowy friend',
    hint: 'When snow lies deep, someone could use a friend by the cabin.',
    where: 'the yard east of the cabin porch',
    how: 'In winter (or whenever snow lies) stand by the patch east of the porch and press E three times: base, body, head.',
    anchor: new V3(x, y + 0.8, z),
    update(dt) {
      // pop each snowball in
      for (let i = 0; i < 3; i++) {
        if (st.pop[i] < 0) continue;
        st.pop[i] += dt;
        const u = clamp(st.pop[i] / 0.45);
        const s = Math.max(0.001, back(u));
        parts[i].scale.set(s, s, s);
        if (u >= 1) st.pop[i] = -1;
      }
      if (st.stage === 3 && st.done !== undefined) {
        st.done += dt;
        if (st.done > 0.6) {
          st.done = undefined;
          fx.burst(x, y + y2 + 0.1, z, 10, { speed: 0.9, up: 0.7, life: 0.9, size: 2, glow: 0.9, colors: ['#ffffff', '#dce8ff'] });
          K.found('snowman');
        }
      }
      // the snow goes: the snowman slumps and melts away
      if (st.stage > 0 && !K.snowLying()) {
        st.gone += dt;
        if (st.gone > 2.5) {
          st.melt += dt / 4;
          const m = clamp(st.melt);
          root.scale.set(1 + m * 0.25, Math.max(0.001, 1 - m), 1 + m * 0.25);
          if (m >= 1) {
            for (const p of parts) p.visible = false;
            root.scale.set(1, 1, 1);
            st.stage = 0;
            st.melt = 0;
            st.gone = 0;
            col.enabled = false;
            it._eggs.base = labels[0];
          }
        }
      } else st.gone = 0;
    },
    /** test hook */
    build3() {
      for (let i = st.stage; i < 3; i++) it.onInteract({ kind: 'camera' });
    },
  };
}

// ======================================================================================================
// 4. the mill mouse: around midnight a mouse slips out from a little gnawed notch under the windmill door

export function millMouse(K) {
  const { scene, world, M, fx, L } = K;
  const leaf = scene.getObjectByName('mill-door');
  const swingG = leaf?.parent;
  const dp = swingG?.parent;
  if (!dp) return null;
  dp.updateMatrixWorld(true);
  // the door pivot frame (buildings): origin at the hinge (door bottom left), +x along the door, +z out
  // of the wall. The mouse comes and goes at the threshold under the door's free (right) side, on the
  // door step, lit by the mill lantern; the sacks either side of the door never hide it.
  const NX = 0.7;
  const hole = new V3(NX, 0, 0.0).applyMatrix4(dp.matrixWorld);
  const out = new V3(0, 0, 1).transformDirection(dp.matrixWorld);
  out.y = 0;
  out.normalize();
  const yaw = Math.atan2(out.x, out.z);

  // the notch: a dark arch gnawed into the bottom of the door leaf (it swings with the door)
  {
    const b = new EBuilder();
    const g = new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
    b.add(g, M.hole, at(NX, 0.0, 0.066));
    const grp = b.make('eggs:mousehole', { castShadow: false });
    swingG.add(grp);
  }

  // the mouse (local +z forward, feet at y 0)
  const mouse = new THREE.Group();
  mouse.name = 'eggs:mouse';
  const body = new THREE.Group();
  mouse.add(body);
  {
    const b = new EBuilder();
    b.add(ell(0.062, 0.055, 0.095), M.mouse, at(0, 0.055, -0.01), 0.02, 0);
    b.add(ell(0.045, 0.042, 0.052), M.mouse, at(0, 0.075, 0.075), 0.06, 0);
    b.add(ell(0.02, 0.018, 0.03), M.mouse, at(0, 0.066, 0.122), 0.1, 0);
    b.add(ell(0.012, 0.012, 0.012), M.mouse, at(0, 0.068, 0.15), 0, 1);
    for (const s of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 8).rotateX(Math.PI / 2), M.mouse, at(s * 0.036, 0.118, 0.062, s * 0.25), 0.04, 0);
      b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.016, 8).rotateX(Math.PI / 2), M.mouse, at(s * 0.036, 0.118, 0.067, s * 0.25), 0, 1);
    }
    // tail: a pink line curling back along the ground
    for (let i = 0; i < 4; i++) b.add(boxC(0.038, 0.03, 0.06), M.mouse, at(Math.sin(i * 0.9) * 0.03, 0.02, -0.11 - i * 0.05, Math.sin(i * 0.9) * 0.4), -0.05, 1);
    const g = b.make('eggs:mouse:body');
    setShadow(g, false);
    body.add(g);
  }
  mouse.visible = false;
  mouse.scale.setScalar(1.3);
  scene.add(mouse);
  const eyes = new Glows(scene, 2, 'eggs:mouse-eyes');
  const eyeC = lin('#ffe9b0');

  const st = { mode: 'hidden', t: 0, cool: 0, seen: false, look: 0, catLook: false };
  const place = (d, turn = 0) => {
    mouse.position.set(hole.x + out.x * d, hole.y, hole.z + out.z * d);
    mouse.rotation.y = yaw + turn;
  };
  const camNear = () => K.mode === 'camera' && K.rig.ppu >= 15 && Math.hypot(K.rig.target.x - hole.x, K.rig.target.z - hole.z) < 7 && K.onScreen(hole, 0.55, 0.55);
  const show = () => {
    if (st.mode !== 'peek') return;
    st.mode = 'out';
    st.t = 0;
    K.emit('mill-mouse', 'squeak', hole);
    if (!st.seen) {
      st.seen = true;
      K.found('mill-mouse');
    }
  };
  const it = K.interact({
    id: 'eggs.mouse', pos: hole.clone(), r: 0.35, label: 'Peek at the mouse', who: ['farmer', 'cat', 'camera'], promptH: 0.6, selfGesture: true,
    labels: { cat: 'Sniff at the mouse' },
    when: () => st.mode === 'peek' || st.mode === 'out',
    onUse(actor) {
      if (actor?.kind === 'farmer') actor.gesture?.('pet');
      else if (actor?.kind === 'cat') actor.gesture?.('look');
      show();
    },
  });
  void it;

  return {
    id: 'mill-mouse',
    name: 'the mill mouse',
    hint: 'Someone small keeps late hours at the windmill.',
    where: 'a little gnawed notch at the bottom of the windmill door, on the door step',
    how: 'Around midnight (21:45 to 03:00) a mouse peeks out from under the windmill door. Walk up to it (or look closely in the free camera) and it pops out onto the step; get too close and it darts back in.',
    anchor: hole,
    update(dt) {
      st.t += dt;
      const night = K.isMidnight();
      const a = K.actor;
      const d = a ? Math.hypot(a.pos.x - hole.x, a.pos.z - hole.z) : Infinity;
      const cat = a?.kind === 'cat';
      if (st.mode === 'hidden') {
        mouse.visible = false;
        st.cool -= dt;
        if (night && st.cool <= 0 && d > 2.2) {
          st.mode = 'peek';
          st.t = 0;
        }
      }
      if (st.mode === 'peek') {
        // just the head out of the hole, looking about
        mouse.visible = true;
        const turn = Math.sin(st.t * 1.3) * 0.45 * (Math.sin(st.t * 0.37) > 0 ? 1 : 0);
        place(-0.11 + Math.min(1, st.t / 0.6) * 0.04, turn);
        body.rotation.x = 0;
        if (!night) {
          st.mode = 'hidden';
        } else if (d < (cat ? 4.2 : 3.4) || camNear()) show();
      } else if (st.mode === 'out') {
        // scamper out, sit up and nibble; whiskers twitching
        const u = clamp(st.t / 0.45);
        place(-0.07 + 0.36 * easeOut(u), Math.sin(st.t * 2.1) * 0.25 * (u >= 1 ? 1 : 0));
        body.rotation.x = u >= 1 ? -0.5 - Math.sin(st.t * 14) * 0.06 : 0;
        if (cat && !st.catLook && d < 4.5) {
          st.catLook = true;
          a.face?.(hole.x, hole.z);
          a.gesture?.('look');
        }
        if (st.t > 7 || d < (cat ? 1.6 : 1.05) || !night) {
          st.mode = 'flee';
          st.t = 0;
          K.emit('mill-mouse', 'squeak', hole);
        }
      } else if (st.mode === 'flee') {
        const u = clamp(st.t / 0.35);
        place(0.29 * (1 - u) - 0.16 * u, Math.PI);
        body.rotation.x = 0;
        if (u >= 1) {
          st.mode = 'hidden';
          st.cool = 14;
          st.catLook = false;
          mouse.visible = false;
        }
      }
      // two tiny eye glints in the dark
      eyes.begin();
      if (mouse.visible && K.isNight() && st.mode !== 'flee') {
        const sy = Math.sin(mouse.rotation.y), cy = Math.cos(mouse.rotation.y);
        const fx2 = mouse.position.x + sy * 0.14, fz2 = mouse.position.z + cy * 0.14;
        eyes.add(fx2 + cy * 0.032, mouse.position.y + 0.115, fz2 - sy * 0.032, 1, 0.5, eyeC, 0);
      }
      eyes.end();
      void fx;
    },
  };
}

// ======================================================================================================
// 5. the ball of yarn: a knitting basket by the hay bales, one red ball fallen out onto the coop path.
//    Only the cat can play with it.

export function yarnBall(K) {
  const { scene, world, M, fx, L } = K;
  const hx = -22.95, hz = 5.5; // on the bare dirt of the coop path, where the grass can't hide it
  const R = 0.1;
  const home = new V3(hx, L.height(hx, hz) + R, hz);
  // the basket it fell out of, at the path's edge: wicker, a blue ball and a cream one, two needles
  {
    const bx = -22.5, bz = 6.18, by = L.height(bx, bz);
    const b = new EBuilder();
    b.add(new THREE.CylinderGeometry(0.2, 0.16, 0.2, 12).translate(0, 0.1, 0), M.basket, null, 0.02, 0);
    b.add(new THREE.TorusGeometry(0.2, 0.025, 4, 12).rotateX(Math.PI / 2), M.basket, at(0, 0.2, 0), -0.1, 0);
    b.add(ell(0.1, 0.09, 0.1), M.gnomeA, at(-0.06, 0.2, 0.02), 0.06, 0);
    b.add(ell(0.09, 0.085, 0.09), M.yarn, at(0.07, 0.19, -0.04), 0.1, 1);
    for (const [x, rz] of [[0.0, 0.5], [0.05, 0.35]]) b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.38, 4).translate(0, 0.19, 0), M.twig, at(x, 0.15, -0.02, 0.6, 1, -0.4, rz), 0.15, 1);
    const g = b.make('eggs:yarn:basket');
    g.position.set(bx, by - 0.01, bz);
    g.rotation.y = 0.4;
    scene.add(g);
    world.addCollider({ x: bx, z: bz, r: 0.2 });
  }
  const ball = new THREE.Group();
  ball.name = 'eggs:yarn';
  const spin = new THREE.Group();
  ball.add(spin);
  {
    const b = new EBuilder();
    const g = new THREE.SphereGeometry(R, 12, 9);
    // wound thread: a few bands of darker grooves and pale strands, per vertex
    const p = g.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / R, y = p.getY(i) / R, z = p.getZ(i) / R;
      const s1 = Math.sin((x * 0.8 + y * 0.6) * 9), s2 = Math.sin((z * 0.7 - y * 0.7) * 8);
      c[i * 3] = 0.5 + (s1 > 0.55 ? -0.18 : 0) + (s2 > 0.7 ? 0.1 : 0);
      c[i * 3 + 1] = s2 > 0.92 ? 1 : 0;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    b.add(g, M.yarn, null);
    spin.add(b.make('eggs:yarn:ball'));
  }
  // the loose end trailing on the ground (it turns with the roll, never spins)
  const tail = new THREE.Group();
  {
    const b = new EBuilder();
    for (let i = 0; i < 5; i++) b.add(boxC(0.045, 0.012, 0.075), M.yarn, at(Math.sin(i * 1.1) * 0.035, -R + 0.008, -R - 0.03 - i * 0.07, Math.sin(i * 1.1) * 0.5), -0.06, 0);
    const g = b.make('eggs:yarn:tail');
    setShadow(g, false);
    tail.add(g);
  }
  ball.add(tail);
  ball.position.copy(home);
  scene.add(ball);

  const st = { roll: null, heading: 0.6, bats: 0, idle: 0 };
  const it = K.interact({
    id: 'eggs.yarn', pos: home.clone(), r: 0.25, label: 'Bat the yarn', who: ['cat'], promptH: 0.55,
    onUse(actor) {
      const p = ball.position;
      let ax = p.x - actor.pos.x, az = p.z - actor.pos.z;
      const l = Math.hypot(ax, az) || 1;
      ax /= l;
      az /= l;
      // a little sideways each time, and back towards home if it wandered off
      const j = (Math.random() - 0.5) * 1.0;
      let dx = ax * Math.cos(j) - az * Math.sin(j), dz = ax * Math.sin(j) + az * Math.cos(j);
      const away = Math.hypot(p.x - hx, p.z - hz);
      if (away > 2.2) {
        dx = (hx - p.x) / away;
        dz = (hz - p.z) / away;
      }
      const dist = 0.7 + Math.random() * 0.5;
      let tx = p.x + dx * dist, tz = p.z + dz * dist;
      const m = world.move(p.x, p.z, tx, tz, 0.1);
      tx = m.x;
      tz = m.z;
      if (L.waterDepthAt(tx, tz) > 0.02 || L.edgeDist(tx, tz) < 1.5) {
        tx = p.x;
        tz = p.z;
      }
      st.roll = { t: 0, dur: 0.9, x0: p.x, z0: p.z, x1: tx, z1: tz };
      st.heading = Math.atan2(tx - p.x, tz - p.z);
      st.bats++;
      st.idle = 0;
      fx.burst(p.x, p.y, p.z, 4, { speed: 0.4, up: 0.3, life: 0.4, size: 1, glow: 0.4, color: '#ffd2d8' });
      K.emit('yarn', 'bat', p);
      if (st.bats === 1) K.found('yarn');
    },
  });
  const axis = new V3();
  const q = new THREE.Quaternion();

  return {
    id: 'yarn',
    name: 'the ball of yarn',
    hint: 'Someone dropped their knitting by the hay. Only a paw will do.',
    where: 'on the coop path by the hay bales, next to a knitting basket',
    how: 'Play as the cat, walk up to the red ball and press E. The farmer cannot use it.',
    anchor: home,
    update(dt) {
      const r = st.roll;
      if (r) {
        r.t += dt;
        const u = easeOut(clamp(r.t / r.dur));
        const px = ball.position.x, pz = ball.position.z;
        const nx = r.x0 + (r.x1 - r.x0) * u, nz = r.z0 + (r.z1 - r.z0) * u;
        const step = Math.hypot(nx - px, nz - pz);
        if (step > 1e-5) {
          axis.set(nz - pz, 0, -(nx - px)).normalize();
          q.setFromAxisAngle(axis, step / R);
          spin.quaternion.premultiply(q);
        }
        ball.position.set(nx, L.height(nx, nz) + R, nz);
        tail.rotation.y = st.heading;
        if (r.t >= r.dur) st.roll = null;
      } else {
        st.idle += dt;
      }
      it.pos.copy(ball.position);
    },
  };
}
