import * as THREE from 'three';
import { RigDef, Pose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, dig, asPoint, inRect, randInRect, siteToWorld } from './life-kit.js';

// Chickens: six hens and a rooster. Four hens live in the run, two hens and the rooster range the
// yard by the coop. They wander, peck, scratch, flap and scatter from the player; at dusk they file
// out of the run gate, up the ramp and in through the pop hatch, and stay in at night; in the rain
// they huddle under the raised coop; the rooster comes out first at dawn and crows.
// Coop door, ramp, hatch, run and gate come from the buildings module's anchors when present.

// Round B (Nov 6): hens about 1.9x (9-10 art px at ppu 12, like the references' plump hens), the rooster 2x.
// Walk speed and stride grow with about the square root of the size, so they stay calm.
const HEN = { walk: 0.42, run: 2.2, r: 0.27, scale: 1.98, rooster: 2.35 };

function hensRig(bank, kind) {
  const def = new RigDef();
  const rooster = kind === 'rooster';
  const white = kind === 'white';
  const body = bank.ref('farm', white ? 'life.henWhite' : 'life.henBrown');
  // two-tone: the cream hens carry tan wings and tail, the tan hens a cream breast
  const patch = bank.ref('farm', white ? 'life.henBrown' : 'life.henWhite');
  const neckSet = rooster ? bank.ref('farm', 'life.gold') : body;
  const tailSet = rooster ? bank.ref('farm', 'life.featherDark') : white ? patch : body;
  const wingSet = white ? patch : body;
  const breast = rooster || white ? body : patch;
  const red = bank.ref('farm', 'life.comb');
  const yel = bank.ref('farm', 'life.beak');

  const Y = -0.026; // body sits low over short legs
  def.bone('legL', null, [0.045, 0.095, 0]);
  def.bone('legR', null, [-0.045, 0.095, 0]);
  def.bone('body', null, [0, 0.13 + Y, 0]);
  def.bone('wingL', 'body', [0.09, 0.25 + Y, 0.04]);
  def.bone('wingR', 'body', [-0.09, 0.25 + Y, 0.04]);
  def.bone('tail', 'body', [0, 0.25 + Y, -0.1]);
  def.bone('head', 'body', [0, 0.27 + Y, 0.085]);

  for (const [bn, sx] of [['legL', 1], ['legR', -1]]) {
    def.part(bn, yel, [sx * 0.045, 0.052, 0.005], [0.028, 0.055, 0.028], [0, 0, 0], 'legs');
    def.part(bn, yel, [sx * 0.045, 0.012, 0.035], [0.03, 0.014, 0.045], [0, 0, 0], 'legs');
  }
  def.part('body', body, [0, 0.205 + Y, -0.01], [0.105, 0.1, 0.148]);
  def.part('body', breast, [0, 0.215 + Y, 0.07], [0.088, 0.085, 0.07], [0, 0, 0], null, breast === body ? 0 : 0.04); // breast
  def.part('wingL', wingSet, [0.092, 0.218 + Y, -0.015], [0.036, 0.072, 0.114], [0.12, 0, 0], null, white ? 0.02 : -0.06);
  def.part('wingR', wingSet, [-0.092, 0.218 + Y, -0.015], [0.036, 0.072, 0.114], [0.12, 0, 0], null, white ? 0.02 : -0.06);
  if (rooster) {
    def.part('tail', tailSet, [0, 0.335 + Y, -0.15], [0.04, 0.12, 0.06], [-0.55, 0, 0]);
    def.part('tail', tailSet, [0, 0.3 + Y, -0.205], [0.034, 0.085, 0.06], [-1.15, 0, 0]);
    def.part('tail', tailSet, [0, 0.365 + Y, -0.115], [0.03, 0.09, 0.045], [-0.2, 0, 0]);
    def.part('body', neckSet, [0, 0.27 + Y, 0.055], [0.088, 0.072, 0.075]); // hackle cape
  } else {
    def.part('tail', tailSet, [0, 0.287 + Y, -0.128], [0.056, 0.086, 0.05], [-0.45, 0, 0]);
  }
  def.part('head', neckSet, [0, 0.3 + Y, 0.1], [0.05, 0.062, 0.05]); // neck
  def.part('head', rooster ? neckSet : body, [0, 0.345 + Y, 0.125], [0.05, 0.055, 0.058]);
  def.part('head', red, [0, 0.402 + Y, 0.12], rooster ? [0.028, 0.052, 0.07] : [0.024, 0.04, 0.056]);
  def.part('head', red, [0, 0.302 + Y, 0.17], rooster ? [0.022, 0.04, 0.022] : [0.02, 0.032, 0.02]);
  def.part('head', yel, [0, 0.34 + Y, 0.18], [0.02, 0.018, 0.034], [0.25, 0, 0]);
  return def;
}

const _mv = { x: 0, z: 0 };

export function buildChickens(K) {
  const { L, world, rng, cond, bank } = K;
  const S = L.SITES;
  const height = (x, z, y = Infinity) => world.standHeight(x, z, y);

  // ---- where: coop ramp and hatch, run and gate, shelter spots under the coop, the yard ----
  const B = K.modules.buildings?.anchors || K.modules.buildings || {};
  const doorA = B.coopDoor || dig(B, ['coop.door', 'coop.rampFoot']);
  const coopC = asPoint(B.coop) || { x: S.coop.x, z: S.coop.z };
  const coopRy = typeof B.coop?.ry === 'number' ? B.coop.ry : S.coop.ry;
  const coopSite = { x: coopC.x, z: coopC.z, ry: coopRy };
  let door = asPoint(doorA);
  if (!door) {
    const [x, z] = siteToWorld(coopSite, -0.5, 2.0);
    door = { x, z };
  }
  let rampTop = asPoint(doorA?.top);
  if (!rampTop) {
    const [x, z] = siteToWorld(coopSite, -0.5, 0.82);
    rampTop = { x, z, y: height(x, z) + 0.55 };
  }
  door.y = height(door.x, door.z);
  if (typeof rampTop.y !== 'number') rampTop.y = door.y + 0.5;
  const hatchOpen = () => (typeof doorA?.isOpen === 'function' ? doorA.isOpen() : true);
  const runA = B.run;
  const runSite = runA && typeof runA.w === 'number' ? { x: runA.x, z: runA.z, w: runA.w, d: runA.d, ry: runA.ry ?? S.run.ry } : S.run;
  // the gate: a point just inside and just outside the fence
  let gate = asPoint(B.runGate || runA?.gate);
  if (!gate) {
    const [x, z] = siteToWorld(runSite, -2.6, -runSite.d / 2);
    gate = { x, z };
  }
  const toRun = (x, z) => {
    const c = Math.cos(-(runSite.ry || 0)), sn = Math.sin(-(runSite.ry || 0));
    return [(x - runSite.x) * c - (z - runSite.z) * sn, (x - runSite.x) * sn + (z - runSite.z) * c];
  };
  const [gu, gv] = toRun(gate.x, gate.z);
  const gateEdgeV = gv < 0 ? -runSite.d / 2 : runSite.d / 2;
  const [gix, giz] = siteToWorld(runSite, clamp(gu, -runSite.w / 2 + 0.5, runSite.w / 2 - 0.5), gateEdgeV - Math.sign(gateEdgeV) * 0.7);
  const [gox, goz] = siteToWorld(runSite, clamp(gu, -runSite.w / 2 + 0.5, runSite.w / 2 - 0.5), gateEdgeV + Math.sign(gateEdgeV) * 0.45);
  const gateIn = { x: gix, z: giz };
  const gateOut = { x: gox, z: goz };
  const inRun = (x, z) => inRect(runSite, x, z, -0.05);
  // under the raised coop (legs 0.55 m): out of the rain. The buildings module knows the dry spots
  // (B.coop.under); else along the front and the east side, so you can still see them from the usual view
  const under = Array.isArray(B.coop?.under) ? B.coop.under.map(asPoint).filter(Boolean) : [];
  // the coop's collider covers its whole footprint (the farmer can't get under it); a hen can, so it
  // walks freely on its last steps in, and while it is still under the floor on its way out. Its size comes
  // from that collider, so a rebuilt coop needs no change here.
  let CW = 1.2, CD = 0.95;
  {
    let bd = 1.6;
    for (const c of world.colliders) {
      if (c.hw === undefined || c.hw * c.hd < 0.5) continue;
      const d = Math.hypot(c.x - coopC.x, c.z - coopC.z);
      if (d < bd) {
        bd = d;
        CW = c.hw;
        CD = c.hd;
      }
    }
  }
  const underCoop = (x, z) => Math.hypot(x - coopC.x, z - coopC.z) < Math.max(CW, CD) + 0.75;
  const inCoopBox = (x, z) => {
    const dx = x - coopC.x, dz = z - coopC.z, cr = Math.cos(coopRy), sr = Math.sin(coopRy);
    return Math.abs(dx * cr + dz * sr) < CW && Math.abs(-dx * sr + dz * cr) < CD;
  };

  if (!under.length) {
    for (const [u, v] of [[0.05, 0.5], [0.42, 0.56], [0.78, 0.45], [0.82, 0.08], [0.8, -0.3], [-0.12, 0.3], [0.5, 0.18]]) {
      const [x, z] = siteToWorld(coopSite, u * CW / 1.2, v * CD / 0.95);
      under.push({ x, z });
    }
  }
  // the bigger hens need room: keep the dry spots at least a body apart
  for (let i = under.length - 1; i > 0; i--) if (under.slice(0, i).some((q) => Math.hypot(q.x - under[i].x, q.z - under[i].z) < 0.5)) under.splice(i, 1);
  // ...and where you can see them: under the bigger coop's floor a spot near the middle is hidden behind its
  // front, so slide each hidden one out towards the corner that faces the usual camera (+u, +v), staying a body
  // inside the edge
  {
    const cr = Math.cos(coopRy), sr = Math.sin(coopRy);
    for (const q of under) {
      const dx = q.x - coopC.x, dz = q.z - coopC.z;
      const u = dx * cr + dz * sr, v = -dx * sr + dz * cr;
      const cu = Math.max(u, CW - 0.38), cv = Math.max(v, CD - 0.38);
      for (let t = 0; t <= 1.001; t += 0.125) {
        const uu = lerp(u, cu, t), vv = lerp(v, cv, t);
        const [x, z] = siteToWorld(coopSite, uu, vv);
        if (t > 0.99 || !K.view.hidden(x, L.height(x, z), z, 0.3)) {
          q.x = x;
          q.z = z;
          break;
        }
      }
    }
  }

  const freeOfColliders = (x, z, r = 0.25) => {
    for (const c of world.colliders) {
      if (c.enabled === false) continue;
      if (c.r !== undefined) {
        if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false;
      } else {
        const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
        const lx = (x - c.x) * cs - (z - c.z) * sn;
        const lz = (x - c.x) * sn + (z - c.z) * cs;
        if (Math.abs(lx) < c.hw + r && Math.abs(lz) < c.hd + r) return false;
      }
    }
    return true;
  };
  // wander spots
  const runSpots = [];
  for (let i = 0; i < 700 && runSpots.length < 48; i++) {
    const [x, z] = randInRect(rng, runSite, 0.75);
    if (!freeOfColliders(x, z, 0.32)) continue;
    // the part of the run you can see from the usual view (a big tree can cover a corner)
    if (i < 600 && K.view.hidden(x, L.height(x, z), z, 0.6)) continue;
    runSpots.push([x, z]);
  }
  const yardC = siteToWorld(coopSite, CW + 2.4, 1.6);
  const yardSpots = [];
  for (let i = 0; i < 900 && yardSpots.length < 48; i++) {
    const a = rng.float(0, TAU), d = Math.sqrt(rng.next()) * 4.4;
    const x = yardC[0] + Math.cos(a) * d, z = yardC[1] + Math.sin(a) * d;
    if (inRect(runSite, x, z, 0.7)) continue;
    if (Math.hypot(x - coopC.x, z - coopC.z) < Math.max(CW, CD) + 0.9) continue;
    if (L.waterDepthAt(x, z) > 0.01 || L.edgeDist(x, z) < 3) continue;
    if (!world.walkable(x, z) || !freeOfColliders(x, z, 0.42)) continue;
    if (i < 700 && K.view.hidden(x, L.height(x, z), z, 0.6)) continue;
    yardSpots.push([x, z]);
  }
  if (!yardSpots.length) yardSpots.push(yardC);
  if (!runSpots.length) runSpots.push([runSite.x, runSite.z]);

  // ---- the flock ----
  const defs = { white: hensRig(bank, 'white'), brown: hensRig(bank, 'brown'), rooster: hensRig(bank, 'rooster') };
  const kinds = ['white', 'brown', 'white', 'brown', 'white', 'brown', 'rooster'];
  const birds = kinds.map((kind, i) => {
    const area = i < 4 ? 'run' : 'yard';
    const spots = area === 'run' ? runSpots : yardSpots;
    const sp = spots[(i * 7) % spots.length];
    const c = {
      i, kind, rooster: kind === 'rooster', area, spots,
      x: sp[0], z: sp[1], y: 0, h: rng.float(0, TAU), speed: 0,
      state: 'idle', t: 0, dur: rng.float(0.5, 3), tx: sp[0], tz: sp[1],
      route: [], ri: 0, purpose: null,
      step: rng.float(0, TAU), walkAmt: 0, bend: 0, look: 0, lookGoal: 0, flap: 0, hop: 0, sit: 0,
      inside: false,
      homeAt: kind === 'rooster' ? 19.3 : 18.85 + i * 0.07,
      exitAt: kind === 'rooster' ? 5.6 : 6.05 + i * 0.055,
      pecks: 0, stuck: 0, lastD: 0, checkT: 0,
      scale: kind === 'rooster' ? HEN.rooster : HEN.scale + rng.float(0, 0.15),
      light: rng.float(-0.05, 0.05),
      seed: rng.float(0, 100),
      underIdx: i % under.length,
      pos: new THREE.Vector3(),
    };
    c.pose = new Pose(defs[kind]);
    return c;
  });
  const rooster = birds[6];
  const crowTimes = [5.8, 6.05, 6.32, 6.62];
  let lastHour = cond.hour;

  const zone = world.addZone({ kind: 'chickens', pos: new THREE.Vector3(runSite.x, height(runSite.x, runSite.z), runSite.z), r: 8, gain: 1 });

  const dawnRooster = (c) => c.rooster && cond.between(5.6, 6.8);
  const isHomeTime = (c) => cond.between(c.homeAt, c.exitAt) && !dawnRooster(c);
  const isInsideTime = (c) => cond.between(c.homeAt + 0.4, c.exitAt) && !dawnRooster(c);
  const shelterWeather = () => cond.wet > 0.5;

  function setState(c, s, dur = 1) {
    c.state = s;
    c.t = 0;
    c.dur = dur;
  }
  /** walk a list of points; through the gate when crossing the run fence */
  function routeTo(c, target, purpose) {
    const pts = [];
    const fromRun = inRun(c.x, c.z);
    const toRunArea = purpose === 'return' || (purpose === 'wander' && c.area === 'run');
    const targetInRun = target ? inRun(target.x, target.z) : toRunArea;
    if (fromRun && !targetInRun) pts.push(gateIn, gateOut);
    if (!fromRun && targetInRun) pts.push(gateOut, gateIn);
    if (purpose === 'home') pts.push(door, rampTop);
    else if (target) pts.push(target);
    c.route = pts;
    c.ri = 0;
    c.purpose = purpose;
    c.stuck = 0;
    c.checkT = 0;
    setState(c, 'route', 90);
  }
  function pickWander(c) {
    const sp = c.spots[Math.floor(rng.next() * c.spots.length)];
    const dx = sp[0] - c.x, dz = sp[1] - c.z;
    const d = Math.hypot(dx, dz);
    const k = d > 3.0 ? 3.0 / d : 1; // short walks
    c.tx = c.x + dx * k;
    c.tz = c.z + dz * k;
  }
  function nextActivity(c) {
    // a run hen that ended up outside (after the rain) goes back in first
    if (c.area === 'run' && !inRun(c.x, c.z)) {
      const sp = runSpots[Math.floor(rng.next() * runSpots.length)];
      routeTo(c, { x: sp[0], z: sp[1] }, 'return');
      return;
    }
    const r = rng.next();
    if (r < 0.4) {
      pickWander(c);
      setState(c, 'walk', 12);
    } else if (r < 0.7) {
      c.pecks = 2 + Math.floor(rng.next() * 4);
      setState(c, 'peck', c.pecks * 0.62);
    } else if (r < 0.84) setState(c, 'scratch', 1.6 + rng.next() * 0.8);
    else if (r < 0.88) setState(c, 'flap', 0.9);
    else {
      c.lookGoal = rng.float(-0.9, 0.9);
      setState(c, 'idle', rng.float(1.2, 3.5));
    }
  }

  /** put every bird where it belongs for this hour and weather (after a time / weather jump) */
  function snap() {
    for (const c of birds) {
      c.inside = false;
      c.walkAmt = 0;
      c.flap = 0;
      c.hop = 0;
      c.sit = 0;
      c.route = [];
      if (isInsideTime(c)) {
        c.inside = true;
        setState(c, 'inside', 1);
      } else if (isHomeTime(c)) {
        // part way home: somewhere between its patch and the ramp
        const k = clamp(((cond.hour - c.homeAt + 24) % 24) / 0.4);
        const sp = c.spots[(c.i * 5) % c.spots.length];
        const via = c.area === 'run' ? gateIn : door;
        c.x = lerp(sp[0], via.x, k);
        c.z = lerp(sp[1], via.z, k);
        routeTo(c, null, 'home');
      } else if (shelterWeather()) {
        const u = under[c.underIdx];
        c.x = u.x + (rng.next() - 0.5) * 0.08;
        c.z = u.z + (rng.next() - 0.5) * 0.08;
        c.h = rng.float(0, TAU);
        c.sit = 1;
        setState(c, 'shelter', 9999);
      } else if (dawnRooster(c)) {
        c.x = door.x + 1.1;
        c.z = door.z + 0.8;
        c.h = headingTo(1, 1.2);
        setState(c, 'idle', 2);
      } else {
        const sp = c.spots[Math.floor(rng.next() * c.spots.length)];
        c.x = sp[0];
        c.z = sp[1];
        c.h = rng.float(0, TAU);
        setState(c, 'idle', rng.float(0.2, 2));
      }
      c.y = height(c.x, c.z);
    }
  }

  function moveToward(c, tx, tz, speed, dt, turn = 7, free = false) {
    const dx = tx - c.x, dz = tz - c.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.02) return d;
    c.h = turnTo(c.h, headingTo(dx, dz), turn * dt);
    // only walk when roughly facing the goal
    const face = Math.cos(angDiff(c.h, headingTo(dx, dz)));
    const v = speed * clamp(face * 1.4 - 0.2, 0, 1) * clamp(d / 0.25, 0.25, 1);
    const nx = c.x + Math.sin(c.h) * v * dt, nz = c.z + Math.cos(c.h) * v * dt;
    const m = free || inCoopBox(c.x, c.z) ? (_mv.x = nx, _mv.z = nz, _mv) : world.move(c.x, c.z, nx, nz, HEN.r, _mv);
    const moved = Math.hypot(m.x - c.x, m.z - c.z);
    c.x = m.x;
    c.z = m.z;
    c.speed = moved / Math.max(dt, 1e-4);
    return d;
  }
  /** height on the coop ramp (it is not a walkable surface for the player, so we lerp it) */
  function rampY(c) {
    const ax = door.x, az = door.z, bx = rampTop.x, bz = rampTop.z;
    const vx = bx - ax, vz = bz - az;
    const len2 = vx * vx + vz * vz;
    const t = clamp(((c.x - ax) * vx + (c.z - az) * vz) / len2);
    const px = ax + vx * t, pz = az + vz * t;
    if (Math.hypot(c.x - px, c.z - pz) > 0.4 || t <= 0) return null;
    return lerp(door.y, rampTop.y, t);
  }

  function update(dt) {
    if (cond.jump) snap();
    const hour = cond.hour;
    const actor = world.actor;
    // the rooster's dawn calls
    for (const ct of crowTimes) {
      const passed = lastHour < ct && hour >= ct && hour - lastHour < 0.5;
      if (passed && !rooster.inside && rooster.state !== 'crow' && rooster.state !== 'hop' && rooster.state !== 'flee') {
        // stop wherever he is (even on his way out), crow, then carry on
        rooster.resume = rooster.state === 'route' ? 'route' : null;
        setState(rooster, 'crow', 2.0);
        K.emit('rooster', rooster.pos);
      }
    }
    lastHour = hour;
    const open = hatchOpen();

    let outN = 0, sx = 0, sz = 0;
    for (const c of birds) {
      c.t += dt;
      const homeNow = isHomeTime(c);
      // daily schedule: out of the coop in the morning, home at dusk
      if (c.inside) {
        if (!homeNow && open) {
          c.inside = false;
          c.x = rampTop.x;
          c.z = rampTop.z;
          c.y = rampTop.y;
          c.h = headingTo(door.x - rampTop.x, door.z - rampTop.z);
          const sp = c.spots[Math.floor(rng.next() * c.spots.length)];
          c.route = [door];
          if (c.area === 'run') c.route.push(gateOut, gateIn);
          c.route.push({ x: sp[0], z: sp[1] });
          c.ri = 0;
          c.purpose = 'out';
          setState(c, 'route', 60);
        } else continue;
      } else if (homeNow && c.purpose !== 'home' && c.state !== 'hop' && c.state !== 'flee') {
        routeTo(c, null, 'home');
      }
      // shelter from rain
      const wantShelter = shelterWeather() && !homeNow;
      if (wantShelter && c.purpose !== 'shelter' && c.state !== 'shelter' && c.state !== 'flee' && c.state !== 'hop') routeTo(c, under[c.underIdx], 'shelter');
      if (!wantShelter && (c.state === 'shelter' || c.purpose === 'shelter')) {
        c.purpose = null;
        setState(c, 'idle', rng.float(0.5, 2));
      }

      // scatter from the player
      if (actor && c.state !== 'flee' && c.state !== 'hop' && c.purpose !== 'home') {
        const dx = c.x - actor.pos.x, dz = c.z - actor.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.9) {
          const a = Math.atan2(dx, dz) + rng.float(-0.6, 0.6);
          c.tx = c.x + Math.sin(a) * 3.2;
          c.tz = c.z + Math.cos(a) * 3.2;
          c.fleeFrom = c.state;
          setState(c, 'flee', 1.3);
          if (rng.next() < 0.5) K.emit('cluck', c.pos);
        }
      }

      c.speed = 0;
      let wantWalk = 0, wantBend = 0, wantFlap = 0, wantSit = 0;
      let ry = null;
      switch (c.state) {
        case 'idle':
          c.look += (c.lookGoal - c.look) * Math.min(1, dt * 5);
          if (c.t > c.dur) nextActivity(c);
          break;
        case 'walk': {
          const d = moveToward(c, c.tx, c.tz, HEN.walk, dt);
          wantWalk = 1;
          if (d < 0.1 || c.t > c.dur) {
            if (rng.next() < 0.6) {
              c.pecks = 1 + Math.floor(rng.next() * 3);
              setState(c, 'peck', c.pecks * 0.62);
            } else setState(c, 'idle', rng.float(0.4, 2));
          }
          break;
        }
        case 'peck':
          wantBend = 1;
          if (c.t > c.dur) setState(c, 'idle', rng.float(0.3, 1.5));
          break;
        case 'scratch':
          wantBend = 0.35;
          if (c.t > c.dur) {
            c.pecks = 2;
            setState(c, 'peck', 1.24);
          }
          break;
        case 'flap':
          wantFlap = 1;
          if (c.t > c.dur) setState(c, 'idle', rng.float(0.5, 1.5));
          break;
        case 'crow':
          if (c.t > c.dur) {
            if (c.resume === 'route') setState(c, 'route', 60);
            else setState(c, 'idle', rng.float(1.5, 3));
            c.resume = null;
          }
          break;
        case 'flee':
          moveToward(c, c.tx, c.tz, HEN.run, dt, 12);
          wantWalk = 1;
          wantFlap = 0.6;
          if (c.t > c.dur) {
            if (c.purpose) routeTo(c, c.purpose === 'shelter' ? under[c.underIdx] : c.route[c.route.length - 1], c.purpose);
            else setState(c, 'idle', rng.float(0.6, 1.4));
          }
          break;
        case 'route': {
          const wp = c.route[c.ri];
          if (!wp) {
            setState(c, 'idle', 1);
            c.purpose = null;
            break;
          }
          const onRampLeg = wp === rampTop || (c.ri > 0 && c.route[c.ri - 1] === rampTop) || (c.purpose === 'out' && c.ri === 0);
          // queue at the foot of the ramp if the hatch is shut
          if (c.purpose === 'home' && wp === rampTop && !open) {
            c.look += (Math.sin(c.t * 0.7 + c.seed) * 0.6 - c.look) * Math.min(1, dt * 2);
            if (c.t > 2 && rng.next() < dt * 0.3) wantBend = 1;
            break;
          }
          // the last few steps in under the coop (its collider would stop them at the edge)
          const ducking = c.purpose === 'shelter' && c.ri === c.route.length - 1 && underCoop(c.x, c.z);
          const d = moveToward(c, wp.x, wp.z, HEN.walk * 1.35, dt, 6, onRampLeg || ducking);
          wantWalk = 1;
          if (onRampLeg) {
            ry = rampY(c);
            // duck the head on the last stretch up to the pop hatch
            if (wp === rampTop && d < 0.7) wantBend = 0.55 * (1 - d / 0.7) + 0.2;
          }
          // stuck against a fence: flutter over it
          c.checkT += dt;
          if (c.checkT > 1.2) {
            c.stuck = c.lastD - d < 0.04 ? c.stuck + c.checkT : 0;
            c.lastD = d;
            c.checkT = 0;
          }
          if (c.stuck > 2.4) {
            c.stuck = 0;
            c.hopTo = { x: c.x + (wp.x - c.x) * Math.min(1, 1.4 / Math.max(d, 0.01)), z: c.z + (wp.z - c.z) * Math.min(1, 1.4 / Math.max(d, 0.01)) };
            setState(c, 'hop', 0.8);
          } else if (d < 0.12) {
            c.ri++;
            if (c.ri >= c.route.length) {
              if (c.purpose === 'home') {
                c.inside = true;
                setState(c, 'inside', 1);
              } else if (c.purpose === 'shelter') setState(c, 'shelter', 9999);
              else setState(c, 'idle', rng.float(0.5, 2));
              c.purpose = c.purpose === 'shelter' ? 'shelter' : null;
            }
          }
          break;
        }
        case 'hop': {
          moveToward(c, c.hopTo.x, c.hopTo.z, 2.0, dt, 20, true);
          wantFlap = 1;
          c.hop = Math.sin(clamp(c.t / c.dur) * Math.PI) * 0.6;
          if (c.t > c.dur) {
            c.hop = 0;
            setState(c, 'route', 90);
          }
          break;
        }
        case 'shelter':
          wantSit = c.t > 1.2 ? 1 : 0;
          c.look += (Math.sin(c.t * 0.3 + c.seed) * 0.5 - c.look) * Math.min(1, dt * 2);
          break;
      }
      if (c.inside) continue;
      // separation (not on the ramp, where they file in one by one)
      if (ry === null) {
        for (const o of birds) {
          if (o === c || o.inside) continue;
          const dx = c.x - o.x, dz = c.z - o.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < 0.3 && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            const push = (0.55 - d) * 0.5;
            c.x += (dx / d) * push * Math.min(1, dt * 6);
            c.z += (dz / d) * push * Math.min(1, dt * 6);
          }
        }
      }
      const k = Math.min(1, dt * 8);
      c.walkAmt += (wantWalk * clamp(c.speed / 0.25, 0, 1) - c.walkAmt) * k;
      c.bend += (wantBend - c.bend) * Math.min(1, dt * 6);
      c.flap += (wantFlap - c.flap) * Math.min(1, dt * 10);
      c.sit += (wantSit - c.sit) * Math.min(1, dt * 2.5);
      c.step += c.speed * dt * 15; // stride grows with the body
      if (c.state !== 'idle' && c.state !== 'shelter' && c.state !== 'route') c.look *= 1 - Math.min(1, dt * 4);
      if (c.state !== 'hop') c.hop *= 1 - Math.min(1, dt * 8);
      c.y = ry !== null ? ry : height(c.x, c.z, c.y + 0.3);
      c.pos.set(c.x, c.y, c.z);
      outN++;
      sx += c.x;
      sz += c.z;
    }
    if (outN) zone.pos.set(sx / outN, zone.pos.y, sz / outN);
    zone.gain = 0.25 + 0.75 * (outN / birds.length);
  }

  function draw(t) {
    for (const c of birds) {
      if (c.inside) continue;
      const P = c.pose;
      P.reset();
      const B = (n) => P.b(n);
      const ph = c.step;
      const w = c.walkAmt;
      // legs and gait; the head bobs forward and back with each step
      P.rx[B('legL')] = Math.sin(ph) * 0.7 * w;
      P.rx[B('legR')] = -Math.sin(ph) * 0.7 * w;
      P.oy[B('body')] = Math.abs(Math.cos(ph)) * 0.01 * w;
      P.oz[B('head')] = Math.sin(ph * 2) * 0.016 * w;
      // pecking: the body tips forward, the head stabs at the ground
      const tt = c.t;
      let peck = 0;
      if (c.state === 'peck') {
        const u = (tt % 0.62) / 0.62;
        peck = u < 0.2 ? smooth(u / 0.2) : u < 0.32 ? 1 : 1 - smooth((u - 0.32) / 0.45);
      }
      const bend = c.bend;
      P.rx[B('body')] = bend * 0.42 + c.flap * 0.1;
      P.rx[B('head')] = bend * (0.35 + peck * 0.8);
      P.oy[B('head')] = -bend * peck * 0.05;
      P.oz[B('head')] += bend * peck * 0.035;
      // scratching: kick one foot back then the other
      if (c.state === 'scratch') {
        const u = (tt * 2.6) % 2;
        const kick = Math.sin(clamp(u % 1) * Math.PI);
        P.rx[B(u < 1 ? 'legL' : 'legR')] = -0.95 * kick;
        P.oy[B('body')] += kick * 0.012;
      }
      // looking about
      P.ry[B('head')] = c.look;
      if (c.state === 'idle') P.rx[B('head')] += Math.sin(tt * 1.7 + c.seed) * 0.08;
      // wings
      const fl = c.flap;
      if (fl > 0.01) {
        const beat = 0.5 + 0.5 * Math.sin(t * 34 + c.seed);
        P.rz[B('wingL')] = fl * (0.25 + 1.05 * beat);
        P.rz[B('wingR')] = -fl * (0.25 + 1.05 * beat);
      }
      // crowing: chest out, head thrown back
      if (c.state === 'crow') {
        const k = Math.sin(clamp(tt / c.dur) * Math.PI);
        const call = smooth((tt - 0.35) / 0.25) * (1 - smooth((tt - 1.5) / 0.3));
        P.rx[B('body')] -= 0.22 * k;
        P.rx[B('head')] -= 0.75 * k;
        P.oy[B('head')] += 0.035 * k;
        P.rz[B('wingL')] += 0.2 * call * (0.6 + 0.4 * Math.sin(t * 40));
        P.rz[B('wingR')] -= 0.2 * call * (0.6 + 0.4 * Math.sin(t * 40));
      }
      // flap hop
      const y = c.y + c.hop + (c.state === 'flap' ? Math.sin(clamp(tt / c.dur) * Math.PI) * 0.09 : 0);
      // sitting (sheltering): settle down over the legs
      const sit = c.sit;
      if (sit > 0.02) {
        P.oy[B('body')] -= 0.095 * sit;
        P.oy[B('head')] -= 0.01 * sit;
        P.sx[B('body')] = 1 + 0.06 * sit;
        P.show('legs', sit < 0.6);
      } else P.show('legs', true);
      // climbing the ramp: lean into it
      const climb = c.state === 'route' && rampY(c) !== null ? -0.32 * Math.sign((c.route[c.ri] === rampTop ? 1 : -1)) : 0;
      P.setRoot(c.x, y, c.z, c.h, climb, 0, c.scale);
      P.emit(c.light, 0);
      K.shadows.add(c.x, c.y, c.z, 0.15 * c.scale, 0.2 * c.scale, c.h, 1 - c.hop * 0.9, 0.05 * c.scale);
    }
  }

  return {
    birds, door, under, update, draw, snap,
    anchors: birds.map((c) => ({ id: `chicken${c.i}`, kind: c.rooster ? 'rooster' : 'hen', pos: c.pos, get inside() { return c.inside; }, get state() { return c.state; } })),
  };
}
