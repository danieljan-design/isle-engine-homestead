import * as THREE from 'three';
import { RigDef, Pose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, dig, asPoint, wob, lifeMaterial } from './life-kit.js';

// Wild visitors: a fox that comes to the edge of the south-west woods at dawn and dusk, sits and
// looks about, sniffs along the edge and slips back into the trees; and an owl that sits on the big
// oak's swing branch at night, turns its head, blinks its glowing eyes and hoots.

// Round B (Nov 6): the fox and the owl grow with the rest of the size family (fox 1.6x, owl 1.5x).
const FOX = 1.7, OWL = 2.0;

function foxRig(bank) {
  const def = new RigDef();
  const fur = bank.ref('woods', 'life.fox');
  const white = bank.ref('woods', 'life.henWhite');
  const dark = bank.ref('woods', 'life.sheepFace', 'box');
  const ear = bank.ref('woods', 'life.fox', 'box');
  const lx = 0.068, fz = 0.17, bz = -0.16, top = 0.21;
  for (const [n, x, z] of [['legFL', lx, fz], ['legFR', -lx, fz], ['legBL', lx, bz], ['legBR', -lx, bz]]) {
    def.bone(n, null, [x, top, z]);
    def.part(n, dark, [x, top / 2, z], [0.05, top + 0.02, 0.055], [0, 0, 0], 'legs');
  }
  def.bone('body', null, [0, 0.27, 0]);
  def.bone('tail', 'body', [0, 0.32, -0.2]);
  def.bone('head', 'body', [0, 0.34, 0.19]);
  def.part('body', fur, [0, 0.29, -0.01], [0.098, 0.098, 0.23]);
  def.part('body', fur, [0, 0.3, 0.13], [0.088, 0.096, 0.09]);
  def.part('tail', fur, [0, 0.27, -0.4], [0.072, 0.072, 0.19], [0.32, 0, 0]);
  def.part('tail', white, [0, 0.205, -0.575], [0.045, 0.045, 0.055], [0.32, 0, 0]);
  def.part('head', white, [0, 0.31, 0.24], [0.06, 0.06, 0.05]); // throat
  def.part('head', fur, [0, 0.39, 0.28], [0.082, 0.072, 0.088]);
  def.part('head', white, [0, 0.36, 0.33], [0.066, 0.038, 0.052]); // cheeks
  def.part('head', fur, [0, 0.37, 0.375], [0.034, 0.03, 0.06]); // snout
  def.part('head', dark, [0, 0.375, 0.43], [0.032, 0.03, 0.028]); // nose
  def.part('head', ear, [0.046, 0.465, 0.265], [0.042, 0.075, 0.028], [0, 0, -0.2]);
  def.part('head', ear, [-0.046, 0.465, 0.265], [0.042, 0.075, 0.028], [0, 0, 0.2]);
  return def;
}

function owlRig(bank) {
  const def = new RigDef();
  const o = bank.ref('oak', 'life.owl');
  const ob = bank.ref('oak', 'life.owl', 'box');
  const face = bank.ref('oak', 'life.henWhite');
  const eye = bank.own('oak', 'owlEye', lifeMaterial('life.owlEye'), 'box');
  const yel = bank.ref('oak', 'life.beak', 'box');
  def.bone('body', null, [0, 0.06, 0]);
  def.bone('head', 'body', [0, 0.25, 0]);
  def.bone('wingL', 'body', [0.07, 0.22, 0]);
  def.bone('wingR', 'body', [-0.07, 0.22, 0]);
  def.part('body', yel, [0.03, 0.012, 0.035], [0.035, 0.025, 0.045]);
  def.part('body', yel, [-0.03, 0.012, 0.035], [0.035, 0.025, 0.045]);
  def.part('body', o, [0, 0.15, 0], [0.1, 0.13, 0.09]);
  def.part('body', face, [0, 0.13, 0.042], [0.076, 0.098, 0.058]); // pale belly
  def.part('body', ob, [0, 0.05, -0.075], [0.06, 0.07, 0.03], [-0.25, 0, 0]);
  def.part('wingL', o, [0.088, 0.15, -0.012], [0.034, 0.1, 0.078], [0, 0, 0], 'fold');
  def.part('wingR', o, [-0.088, 0.15, -0.012], [0.034, 0.1, 0.078], [0, 0, 0], 'fold');
  def.part('wingL', o, [0.25, 0.22, -0.01], [0.2, 0.022, 0.085], [0, 0, 0], 'spread');
  def.part('wingR', o, [-0.25, 0.22, -0.01], [0.2, 0.022, 0.085], [0, 0, 0], 'spread');
  def.part('head', o, [0, 0.31, 0.0], [0.096, 0.082, 0.086]);
  def.part('head', face, [0, 0.3, 0.052], [0.078, 0.064, 0.042]);
  def.part('head', eye, [0.034, 0.31, 0.092], [0.036, 0.036, 0.02], [0, 0, 0], 'eyes');
  def.part('head', eye, [-0.034, 0.31, 0.092], [0.036, 0.036, 0.02], [0, 0, 0], 'eyes');
  def.part('head', yel, [0, 0.282, 0.1], [0.02, 0.028, 0.02]);
  def.part('head', ob, [0.058, 0.38, 0.0], [0.026, 0.055, 0.026], [0, 0, -0.35]);
  def.part('head', ob, [-0.058, 0.38, 0.0], [0.026, 0.055, 0.026], [0, 0, 0.35]);
  return def;
}

export function buildWild(K) {
  const { L, world, rng, cond, bank } = K;
  // ray from a point towards the default camera: does it hit leaves (flora meshes)?
  const ray = new THREE.Raycaster();
  const camDir = new THREE.Vector3(Math.sin(Math.PI / 4) * Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), Math.cos(Math.PI / 4) * Math.cos(Math.PI / 6));
  const leafMeshes = [], barkMeshes = [];
  K.scene.traverse((o) => {
    if (!(o.isMesh || o.isInstancedMesh) || !/flora/i.test(o.name)) return;
    if (/lea(f|ves)|canopy|crown/i.test(o.name)) leafMeshes.push(o);
    if (/bark|trunk/i.test(o.name)) barkMeshes.push(o);
  });
  const leafy = (x, y, z) => {
    if (!leafMeshes.length) return false;
    ray.set(new THREE.Vector3(x, y, z), camDir);
    ray.far = 14;
    return ray.intersectObjects(leafMeshes, false).length > 0;
  };
  const S = L.SITES;
  const height = (x, z) => world.heightAt(x, z);

  // ------------------------------------------------------------------ fox
  // den inside the south-west woods, a few lookout points along their edge facing the farm
  const W = L.zones.woods;
  const C = { x: -36, z: 32 };
  let den = null;
  for (let i = 0; i < 400 && !den; i++) {
    const a = rng.next() * TAU, r = rng.float(0, 9);
    const x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
    if (W(x, z) > 0.75 && L.edgeDist(x, z) > 5 && world.walkable(x, z)) den = { x, z };
  }
  den ||= { x: C.x - 3, z: C.z + 2 };
  const edge = [];
  for (const deg of [-150, -122, -95, -68, -40, -12]) {
    const a = (deg * Math.PI) / 180;
    let last = null;
    for (let r = 3; r < 26; r += 0.5) {
      const x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
      if (W(x, z) < 0.12) {
        last = { x, z };
        break;
      }
    }
    if (last && world.walkable(last.x, last.z) && L.waterDepthAt(last.x, last.z) < 0.01 && L.edgeDist(last.x, last.z) > 4) {
      // step out past the canopies until the fox can be seen from the usual view
      for (let k = 0; k < 8 && K.view.hidden(last.x, L.height(last.x, last.z), last.z, 0.4); k++) {
        last.x += Math.cos(a) * 0.8;
        last.z += Math.sin(a) * 0.8;
      }
      edge.push(last);
    }
  }
  if (edge.length < 2) edge.push({ x: C.x + 10, z: C.z - 6 }, { x: C.x + 12, z: C.z - 1 });
  const foxDef = foxRig(bank);
  const fox = {
    x: den.x, z: den.z, y: 0, h: 0,
    pose: new Pose(foxDef), pos: new THREE.Vector3(),
    plan: [], step: 0, state: 'hidden', t: 0, dur: 30,
    walk: 0, phase: 0, sit: 0, sniff: 0, look: 0, lookGoal: 0, speed: 0, run: false,
  };
  const foxWindow = () => cond.between(5.15, 7.4) || cond.between(18.3, 20.6);
  const foxOk = () => foxWindow() && cond.wet < 0.5;
  function planOuting() {
    const i = Math.floor(rng.next() * edge.length);
    const j = Math.min(edge.length - 1, i + 1);
    const a = edge[i], b = edge[j === i ? Math.max(0, i - 1) : j];
    fox.plan = [
      { x: a.x, z: a.z, act: 'sit', dur: rng.float(6, 11) },
      { x: lerp(a.x, b.x, 0.5), z: lerp(a.z, b.z, 0.5), act: 'sniff', dur: rng.float(3, 5) },
      { x: b.x, z: b.z, act: 'sit', dur: rng.float(4, 8) },
      { x: den.x, z: den.z, act: 'hide', dur: 0 },
    ];
    fox.step = 0;
  }
  function foxSnap() {
    if (foxOk()) {
      planOuting();
      const p = fox.plan[0];
      fox.x = p.x;
      fox.z = p.z;
      fox.state = 'act';
      fox.t = rng.float(0, 3);
      fox.dur = p.dur;
      fox.h = headingTo(p.x - den.x, p.z - den.z);
      fox.sit = 1;
    } else {
      fox.state = 'hidden';
      fox.t = 0;
      fox.dur = rng.float(4, 12);
    }
  }
  function foxUpdate(dt) {
    fox.t += dt;
    const actor = world.actor;
    if (fox.state !== 'hidden' && actor && Math.hypot(actor.pos.x - fox.x, actor.pos.z - fox.z) < 6 && !fox.run) {
      // spotted: dash back to the den
      fox.run = true;
      fox.plan = [{ x: den.x, z: den.z, act: 'hide', dur: 0 }];
      fox.step = 0;
      fox.state = 'go';
    }
    if (fox.state === 'hidden') {
      fox.sit = 0;
      if (fox.t > fox.dur && foxOk()) {
        fox.x = den.x;
        fox.z = den.z;
        fox.run = false;
        planOuting();
        fox.state = 'go';
        fox.t = 0;
        K.emit('fox', fox.pos);
      }
    } else if (fox.state === 'go') {
      const p = fox.plan[fox.step];
      const dx = p.x - fox.x, dz = p.z - fox.z, d = Math.hypot(dx, dz);
      fox.h = turnTo(fox.h, headingTo(dx, dz), dt * 4);
      const sp = fox.run ? 3.6 : 1.3;
      const face = Math.cos(angDiff(fox.h, headingTo(dx, dz)));
      const v = sp * clamp(face * 1.5 - 0.3) * clamp(d / 0.4, 0.3, 1);
      fox.x += Math.sin(fox.h) * v * dt;
      fox.z += Math.cos(fox.h) * v * dt;
      fox.speed = v;
      fox.sit += (0 - fox.sit) * Math.min(1, dt * 6);
      fox.sniff += (0 - fox.sniff) * Math.min(1, dt * 4);
      if (d < 0.18) {
        if (p.act === 'hide') {
          fox.state = 'hidden';
          fox.t = 0;
          fox.dur = rng.float(25, 50);
        } else {
          fox.state = 'act';
          fox.t = 0;
          fox.dur = p.dur;
          fox.lookGoal = rng.float(-0.7, 0.7);
          // sit facing out of the woods
          fox.faceH = headingTo(p.x - den.x, p.z - den.z) + rng.float(-0.6, 0.6);
        }
      }
    } else if (fox.state === 'act') {
      const p = fox.plan[fox.step];
      fox.speed = 0;
      if (fox.faceH !== undefined) fox.h = turnTo(fox.h, fox.faceH, dt * 2);
      if (p.act === 'sit') fox.sit += (1 - fox.sit) * Math.min(1, dt * 3);
      if (p.act === 'sniff') fox.sniff += (1 - fox.sniff) * Math.min(1, dt * 4);
      if (Math.floor(fox.t / 2.2) !== Math.floor((fox.t - dt) / 2.2)) fox.lookGoal = rng.float(-0.9, 0.9);
      fox.look += (fox.lookGoal - fox.look) * Math.min(1, dt * 3);
      if (fox.t > fox.dur || !foxOk()) {
        fox.step = foxOk() ? Math.min(fox.plan.length - 1, fox.step + 1) : fox.plan.length - 1;
        if (!foxOk()) fox.plan[fox.step] = { x: den.x, z: den.z, act: 'hide', dur: 0 };
        fox.state = 'go';
        fox.t = 0;
      }
    }
    fox.walk += (clamp(fox.speed / 0.5) - fox.walk) * Math.min(1, dt * 6);
    fox.phase += fox.speed * dt * (fox.run ? 3.6 : 5.8); // stride grows with the body (1.6x in round B)
    fox.y = height(fox.x, fox.z);
    fox.pos.set(fox.x, fox.y, fox.z);
  }
  function foxDraw(time) {
    if (fox.state === 'hidden') return;
    const P = fox.pose;
    P.reset();
    const B = (n) => P.b(n);
    const w = fox.walk, ph = fox.phase;
    const amp = fox.run ? 0.75 : 0.5;
    if (fox.run) {
      // bounding gallop: front pair and back pair
      P.rx[B('legFL')] = P.rx[B('legFR')] = Math.sin(ph) * amp * w;
      P.rx[B('legBL')] = P.rx[B('legBR')] = Math.sin(ph + 2.4) * amp * w;
    } else {
      P.rx[B('legFL')] = P.rx[B('legBR')] = Math.sin(ph) * amp * w;
      P.rx[B('legFR')] = P.rx[B('legBL')] = -Math.sin(ph) * amp * w;
    }
    P.oy[B('body')] = Math.abs(Math.sin(ph)) * 0.015 * w;
    P.rx[B('tail')] = -0.1 + Math.sin(time * 1.4) * 0.06 - w * 0.15;
    P.ry[B('tail')] = Math.sin(time * 1.1) * 0.12;
    // sitting: haunches down, chest up, tail curled round
    const s = smooth(fox.sit);
    P.rx[B('body')] = -0.55 * s;
    P.oy[B('body')] -= 0.06 * s;
    P.oz[B('body')] -= 0.06 * s;
    P.rx[B('legBL')] += -1.2 * s;
    P.rx[B('legBR')] += -1.2 * s;
    P.sy[B('legBL')] = P.sy[B('legBR')] = 1 - 0.45 * s;
    P.rx[B('legFL')] += 0.45 * s;
    P.rx[B('legFR')] += 0.45 * s;
    P.rx[B('head')] = 0.5 * s + fox.sniff * 0.95 + Math.sin(time * 6) * 0.05 * fox.sniff;
    P.oy[B('head')] = -fox.sniff * 0.08;
    P.ry[B('head')] = fox.look * (1 - fox.sniff);
    // sitting, the tail lies on the ground curled round the feet
    P.rx[B('tail')] += s * 0.95;
    P.ry[B('tail')] += s * 1.25;
    P.oy[B('tail')] -= s * 0.05;
    P.setRoot(fox.x, fox.y, fox.z, fox.h, 0, 0, FOX);
    P.emit(0, 0);
    K.shadows.add(fox.x, fox.y, fox.z, 0.16 * FOX, 0.3 * FOX, fox.h, 1, 0.05 * FOX);
  }

  // ------------------------------------------------------------------ owl
  const perchA = dig(K.modules, ['flora.anchors.owlPerch', 'flora.owlPerch', 'flora.anchors.oak.perch', 'flora.anchors.oakBranch', 'flora.oakBranch', 'props.anchors.swingBranch']);
  // a point, or a branch given as two ends (sit a little way out from the trunk)
  let perch = asPoint(perchA);
  if (!perch && perchA) {
    const a = asPoint(perchA.from || perchA.start || perchA.a || perchA.base || perchA.root);
    const b = asPoint(perchA.to || perchA.end || perchA.b || perchA.tip);
    if (a && b && typeof a.y === 'number' && typeof b.y === 'number') perch = { x: lerp(a.x, b.x, 0.55), y: lerp(a.y, b.y, 0.55) + (perchA.r || perchA.radius || 0.08), z: lerp(a.z, b.z, 0.55) };
  }
  if (!perch || typeof perch.y !== 'number') {
    const t = 0.42;
    const x = lerp(S.oak.x, S.swing.x, t), z = lerp(S.oak.z, S.swing.z, t);
    perch = { x, z, y: height(S.swing.x, S.swing.z) + 4.8 + 0.08 };
  }
  // flora picks a branch-top spot that shows from the usual view (clear); with an older perch, its head
  // could sit in the canopy's lower leaves: walk out along the branch (finding its top with a ray onto
  // the bark) until the owl's head is clear of leaves from the view
  const oak = K.modules.flora?.oakBranch;
  if (!perchA?.clear && oak && Array.isArray(oak.dir) && barkMeshes.length) {
    const tx = S.oak.x, tz = S.oak.z;
    const d0 = Math.hypot(perch.x - tx, perch.z - tz);
    for (let d = d0; d < d0 + 1.6; d += 0.1) {
      const x = tx + oak.dir[0] * d, z = tz + oak.dir[1] * d;
      ray.set(new THREE.Vector3(x, perch.y + 1.5, z), new THREE.Vector3(0, -1, 0));
      ray.far = 3;
      const hit = ray.intersectObjects(barkMeshes, false)[0];
      if (!hit) continue;
      const y = hit.point.y;
      if (!leafy(x, y + 0.4, z) && !leafy(x, y + 0.2, z)) {
        perch.x = x;
        perch.y = y;
        perch.z = z;
        break;
      }
    }
  }
  const owlDef = owlRig(bank);
  const owl = {
    pose: new Pose(owlDef), pos: new THREE.Vector3(perch.x, perch.y, perch.z),
    state: 'away', t: 0, dur: 1, x: perch.x, y: perch.y, z: perch.z, ax: 0, ay: 0, az: 0,
    look: 0, lookGoal: 0, nextLook: 2, blink: 0, nextBlink: 3, hoot: 0, nextHoot: rng.float(6, 14),
    h: headingTo(1, 1),
  };
  const owlTime = () => cond.hour > 20.15 || cond.hour < 5.25;
  const roost = { x: S.birches.x, z: S.birches.z }; // where it spends the day
  function owlSnap() {
    if (owlTime()) {
      owl.state = 'perch';
      owl.x = perch.x;
      owl.y = perch.y;
      owl.z = perch.z;
    } else owl.state = 'away';
    owl.t = 0;
  }
  function owlFly(fromX, fromY, fromZ, toX, toY, toZ, state, dur) {
    owl.ax = fromX;
    owl.ay = fromY;
    owl.az = fromZ;
    owl.bx = toX;
    owl.by = toY;
    owl.bz = toZ;
    owl.state = state;
    owl.t = 0;
    owl.dur = dur;
    owl.h = headingTo(toX - fromX, toZ - fromZ);
  }
  function owlUpdate(dt) {
    owl.t += dt;
    const on = owlTime();
    if (owl.state === 'away' && on) {
      owlFly(roost.x, perch.y + 6, roost.z, perch.x, perch.y, perch.z, 'in', 5);
    } else if (owl.state === 'perch' && !on) {
      owlFly(perch.x, perch.y, perch.z, roost.x, perch.y + 7, roost.z, 'out', 5);
    } else if (owl.state === 'in' || owl.state === 'out') {
      const u = clamp(owl.t / owl.dur);
      owl.x = lerp(owl.ax, owl.bx, u);
      owl.z = lerp(owl.az, owl.bz, u);
      owl.y = lerp(owl.ay, owl.by, owl.state === 'in' ? smooth(u) : u * u) + Math.sin(u * Math.PI) * 0.8;
      if (u >= 1) {
        if (owl.state === 'in') {
          owl.state = 'perch';
          owl.h = headingTo(1, 1);
        } else owl.state = 'away';
        owl.t = 0;
      }
    } else if (owl.state === 'perch') {
      owl.nextLook -= dt;
      if (owl.nextLook < 0) {
        owl.nextLook = rng.float(2.5, 7);
        owl.lookGoal = rng.next() < 0.3 ? 0 : rng.float(-1.7, 1.7);
      }
      owl.look += (owl.lookGoal - owl.look) * Math.min(1, dt * 3.5);
      owl.nextBlink -= dt;
      if (owl.nextBlink < 0) {
        owl.nextBlink = rng.float(2.5, 6.5);
        owl.blink = 0.16;
      }
      if (owl.blink > 0) owl.blink -= dt;
      owl.nextHoot -= dt;
      if (owl.nextHoot < 0) {
        owl.nextHoot = rng.float(18, 45);
        owl.hoot = 1.2;
        K.emit('owl', owl.pos);
      }
      if (owl.hoot > 0) owl.hoot -= dt;
      owl.x = perch.x;
      owl.y = perch.y;
      owl.z = perch.z;
    }
    owl.pos.set(owl.x, owl.y, owl.z);
  }
  function owlDraw(time) {
    if (owl.state === 'away') return;
    const P = owl.pose;
    P.reset();
    const B = (n) => P.b(n);
    const flying = owl.state !== 'perch';
    P.show('fold', !flying);
    P.show('spread', flying);
    P.show('eyes', flying || owl.blink <= 0);
    if (flying) {
      const beat = Math.sin(time * 9);
      P.rz[B('wingL')] = beat * 0.7;
      P.rz[B('wingR')] = -beat * 0.7;
    } else {
      P.ry[B('head')] = owl.look;
      P.rx[B('head')] = Math.sin(time * 0.7) * 0.05;
      if (owl.hoot > 0) {
        const k = Math.sin(clamp(1 - owl.hoot / 1.2) * Math.PI * 2);
        P.rx[B('head')] += Math.max(0, k) * 0.25;
        P.sx[B('body')] = 1 + Math.max(0, k) * 0.06;
      }
    }
    P.setRoot(owl.x, owl.y, owl.z, owl.h, flying ? 0.5 : 0, 0, OWL);
    P.emit(0, 0);
  }

  return {
    update(dt) {
      if (cond.jump) {
        foxSnap();
        owlSnap();
      }
      foxUpdate(dt);
      owlUpdate(dt);
    },
    draw(time) {
      foxDraw(time);
      owlDraw(time);
    },
    anchors: {
      fox: { pos: fox.pos, den, edge, get visible() { return fox.state !== 'hidden'; } },
      owl: { pos: owl.pos, perch, get visible() { return owl.state !== 'away'; } },
    },
  };
}
