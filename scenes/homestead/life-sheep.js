import * as THREE from 'three';
import { RigDef, Pose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, dig, asPoint, siteToWorld, wob } from './life-kit.js';

// Sheep: five ewes grazing in the meadow, slowly wandering as a loose flock, an occasional bleat,
// lambs at foot in spring. They lie down at night near the shelter and crowd under it in the rain.

// Round B (Nov 6): about twice the old size (the references draw sheep 37-39 art px long at ppu 12), built as
// one round volume of fleece lumps, wider than tall, on short dark legs, with a dark slate face and a lighter
// muzzle. Rig units are scaled by about 2 at the root (ewes about 2.5 m nose to tail, 1.3 m to the back).
const EWE = [2.1, 2.3]; // root scale range for the ewes
const LAMB = 1.1;

function sheepRig(bank, lamb = false) {
  const def = new RigDef();
  const wool = bank.ref('meadow', 'life.wool', 'wool');
  const dark = bank.ref('meadow', 'life.sheepFace');
  const legs = bank.ref('meadow', 'life.sheepFace', 'box');
  // lambs: same build, longer legs for their size, bigger head (scaled down at the root)
  const L = lamb ? 1.35 : 1; // leg length factor
  const H = lamb ? 1.2 : 1; // head size factor
  const legTop = 0.2 * L;
  const lx = 0.15, fz = 0.24, bz = -0.24;
  def.bone('legFL', null, [lx, legTop, fz]);
  def.bone('legFR', null, [-lx, legTop, fz]);
  def.bone('legBL', null, [lx, legTop, bz]);
  def.bone('legBR', null, [-lx, legTop, bz]);
  const by = legTop - 0.2; // body offset so the wool sits on the legs
  def.bone('body', null, [0, 0.4 + by, 0]);
  def.bone('head', 'body', [0, 0.48 + by, 0.36]);
  def.bone('tail', 'body', [0, 0.47 + by, -0.47]);
  for (const [bn, x, z] of [['legFL', lx, fz], ['legFR', -lx, fz], ['legBL', lx, bz], ['legBR', -lx, bz]]) {
    def.part(bn, legs, [x, legTop / 2 + 0.01, z], [0.074, legTop + 0.04, 0.08], [0, 0, 0], 'legs');
  }
  // the fleece: a big round main lump with a back, a rump, shoulders, two flanks and a chest ruff, so the
  // outline has 3-4 lumps a side and the whole reads as one cloud, lit from above and the upper left
  def.part('body', wool, [0, 0.43 + by, -0.03], [0.37, 0.25, 0.43]);
  def.part('body', wool, [0.02, 0.58 + by, 0.03], [0.26, 0.1, 0.27], [0, 0.3, 0]);
  def.part('body', wool, [-0.03, 0.5 + by, -0.3], [0.28, 0.19, 0.18], [0, -0.4, 0]);
  def.part('body', wool, [0.0, 0.5 + by, 0.22], [0.31, 0.21, 0.18], [0, 0.15, 0]);
  def.part('body', wool, [0.24, 0.4 + by, 0.06], [0.15, 0.17, 0.25], [0, 0.2, 0]);
  def.part('body', wool, [-0.24, 0.41 + by, -0.1], [0.15, 0.17, 0.25], [0, -0.3, 0]);
  def.part('body', wool, [0, 0.44 + by, 0.34], [0.22, 0.2, 0.11]); // chest ruff
  def.part('tail', wool, [0, 0.47 + by, -0.5], [0.075, 0.085, 0.065]);
  // head: a long dark slate face with a lighter muzzle, held out in front of the chest so it shows when
  // grazing; ears out to the sides, a woolly cap
  def.part('head', dark, [0, 0.49 + by, 0.53], [0.11 * H, 0.12 * H, 0.17 * H], [0.55, 0, 0], null, 0.06);
  def.part('head', dark, [0, 0.42 + by, 0.635], [0.075 * H, 0.072 * H, 0.072 * H], [0.55, 0, 0], null, 0.42);
  def.part('head', dark, [0.13 * H, 0.55 + by, 0.44], [0.09 * H, 0.032, 0.046], [0, 0.25, 0.45]);
  def.part('head', dark, [-0.13 * H, 0.55 + by, 0.44], [0.09 * H, 0.032, 0.046], [0, -0.25, -0.45]);
  def.part('head', wool, [0, 0.58 + by, 0.42], [0.085 * H, 0.055 * H, 0.075 * H]); // a small tuft between the ears
  return def;
}

const _mv = { x: 0, z: 0 };

export function buildSheep(K) {
  const { L, world, rng, cond, bank } = K;
  const S = L.SITES;
  const site = S.sheep;
  const height = (x, z) => world.standHeight(x, z);

  // shelter spots (under the roof) and the night bed next to it
  const shA = dig(K.modules, ['buildings.anchors.shelter', 'props.anchors.shelter', 'buildings.shelter']);
  let shelterSpots = dig(shA, ['spots', 'under', 'inside']);
  shelterSpots = Array.isArray(shelterSpots) && shelterSpots.length ? shelterSpots.map(asPoint).filter(Boolean) : null;
  if (!shelterSpots) {
    shelterSpots = [];
    for (let i = 0; i < 8; i++) {
      const [x, z] = siteToWorld(S.shelter, ((i % 4) - 1.5) * 0.9, (Math.floor(i / 4) - 0.5) * 1.0);
      shelterSpots.push({ x, z });
    }
  }
  // under the roof they face out of the open front
  const shC = asPoint(shA) || { x: S.shelter.x, z: S.shelter.z };
  const shF = asPoint(shA?.front) || (() => { const [x, z] = siteToWorld(S.shelter, 0, 2.2); return { x, z }; })();
  const shelterFace = headingTo(shF.x - shC.x, shF.z - shC.z);
  const okGround = (x, z) => L.edgeDist(x, z) > 4.5 && L.waterDepthAt(x, z) < 0.01 && L.slopeAt(x, z) < 24 && world.walkable(x, z) && !K.view.inBush(x, z, 1.1);
  // grazing spots: open grass you can see (not behind a canopy from the usual view), well inside the
  // paddock fence (props puts it about 13.4 m out, with open gates where the paths cross)
  const inPaddock = (x, z) => Math.hypot(x - site.x, z - site.z) < site.r - 1.7;
  const okGraze = (x, z) => inPaddock(x, z) && okGround(x, z) && !K.view.hidden(x, world.heightAt(x, z), z, 1.2);
  const bedSpots = [];
  for (let i = 0; i < 300 && bedSpots.length < 10; i++) {
    const a = rng.next() * TAU, r = rng.float(3.6, 6.4);
    const x = S.shelter.x + Math.cos(a) * r, z = S.shelter.z + Math.sin(a) * r;
    // inside the fence (a sheep lying down is 2.4 m long now), clear of the others
    if (Math.hypot(x - site.x, z - site.z) > site.r - 0.4) continue;
    if (okGround(x, z) && (i > 220 || !K.view.hidden(x, world.heightAt(x, z), z, 0.8)) && !bedSpots.some((b) => Math.hypot(b.x - x, b.z - z) < 2.4)) bedSpots.push({ x, z });
  }
  while (bedSpots.length < 8) bedSpots.push({ x: site.x + bedSpots.length * 2.2 - 6, z: site.z });

  const ewe = sheepRig(bank, false);
  const lambDef = sheepRig(bank, true);
  // flock centre drifts slowly around the meadow
  const flock = { x: site.x, z: site.z, tx: site.x, tz: site.z, t: 0 };
  const pickFlockGoal = () => {
    for (let i = 0; i < 30; i++) {
      const a = rng.next() * TAU, r = Math.sqrt(rng.next()) * site.r * 0.7;
      const x = site.x + Math.cos(a) * r, z = site.z + Math.sin(a) * r;
      if (okGraze(x, z)) {
        flock.tx = x;
        flock.tz = z;
        return;
      }
    }
  };
  pickFlockGoal();
  flock.x = flock.tx;
  flock.z = flock.tz;
  const mkSheep = (i, lamb) => ({
    i,
    lamb,
    x: site.x,
    z: site.z,
    y: 0,
    h: rng.float(0, TAU),
    pose: new Pose(lamb ? lambDef : ewe),
    pos: new THREE.Vector3(),
    state: 'graze',
    t: 0,
    dur: rng.float(3, 10),
    tx: 0,
    tz: 0,
    graze: 1,
    lie: 0,
    walk: 0,
    step: rng.float(0, TAU),
    look: 0,
    lookGoal: 0,
    bleat: -9,
    pronk: 0,
    speed: 0,
    off: [rng.float(-6.2, 6.2), rng.float(-5.2, 5.2)],
    scale: lamb ? LAMB : rng.float(EWE[0], EWE[1]),
    light: rng.float(-0.04, 0.05),
    seed: rng.float(0, 60),
    bed: null,
  });
  const ewes = [0, 1, 2, 3, 4].map((i) => mkSheep(i, false));
  const lambs = [0, 1].map((i) => {
    const l = mkSheep(5 + i, true);
    l.mother = ewes[i * 2];
    return l;
  });
  const all = [...ewes, ...lambs];
  // under the roof: the sheep face out of the open side, so they pack side by side across it, as many as fit
  // (about 1.8 m a sheep; the shelter's own spot columns give the count), with the heads just out in the open.
  // The rest wait just outside, on the sides the usual camera (azimuth 45, from the south-east) can see, so the
  // rain flock stays in view whichever way the open side faces (round C). Each faces out from the shed.
  const fdx = shF.x - shC.x, fdz = shF.z - shC.z, fl = Math.hypot(fdx, fdz) || 1;
  const ux = fdx / fl, uz = fdz / fl; // out of the open side
  const ax = -uz, az = ux; // across it
  let aMin = Infinity, aMax = -Infinity, lMin = Infinity, lMax = -Infinity;
  for (const p of shelterSpots) {
    const a = (p.x - shC.x) * ax + (p.z - shC.z) * az, l = (p.x - shC.x) * ux + (p.z - shC.z) * uz;
    aMin = Math.min(aMin, a);
    aMax = Math.max(aMax, a);
    lMin = Math.min(lMin, l);
    lMax = Math.max(lMax, l);
  }
  const toW = (a, l) => ({ x: shC.x + ax * a + ux * l, z: shC.z + az * a + uz * l });
  const aMid = (aMax + aMin) / 2, lMid = (lMax + lMin) / 2;
  // the shed's footprint in this frame: the spots sit about 0.8 m in from its walls
  const hA = (aMax - aMin) / 2 + 0.8, hL = (lMax - lMin) / 2 + 0.8;
  const inShed = (a, l, m) => Math.abs(a - aMid) < hA + m && Math.abs(l - lMid) < hL + m;
  const roof = [];
  {
    const n = Math.max(1, Math.min(4, Math.floor((aMax - aMin) / 1.75 + 1e-6) + 1));
    const l = lMax - 0.3;
    for (let i = 0; i < n; i++) roof.push({ ...toW(aMid + (i - (n - 1) / 2) * 1.8, l), h: shelterFace });
  }
  // the camera's ground direction at azimuth 45, and whether the shed hides a spot from it
  const CX = Math.SQRT1_2, CZ = Math.SQRT1_2;
  const cA = CX * ax + CZ * az, cL = CX * ux + CZ * uz;
  const seen = (a, l) => {
    for (let t = 0.3; t < 5; t += 0.25) if (inShed(a + cA * t, l + cL * t, 0.2)) return false;
    return true;
  };
  const clear = (x, z) => {
    for (const c of world.colliders) {
      if (c.enabled === false) continue;
      if (c.r !== undefined) {
        if (Math.hypot(x - c.x, z - c.z) < c.r + 0.9) return false;
        continue;
      }
      const cs = Math.cos(-(c.ry || 0)), sn = Math.sin(-(c.ry || 0));
      const lx = (x - c.x) * cs - (z - c.z) * sn, lz = (x - c.x) * sn + (z - c.z) * cs;
      if (Math.abs(lx) < c.hw + 0.9 && Math.abs(lz) < c.hd + 0.9) return false;
    }
    return true;
  };
  const cands = [];
  for (const out of [1.5, 2.6]) {
    for (let k = -2; k <= 2; k++) {
      // in front of the open side, beside either end wall, and along the closed side
      cands.push([aMid + k * 1.9, lMid + hL + out, 0, 1]);
      cands.push([aMid + hA + out, lMid + k * 1.9, 1, 0]);
      cands.push([aMid - hA - out, lMid + k * 1.9, -1, 0]);
      cands.push([aMid + k * 1.9, lMid - hL - out, 0, -1]);
    }
  }
  const scored = [];
  for (const [a, l, na, nl] of cands) {
    const p = toW(a, l);
    if (!okGround(p.x, p.z) || !clear(p.x, p.z)) continue;
    // seen from the usual view first, then the easy walk from the open side, then close to the shed
    const score = (seen(a, l) ? 10 : 0) + (l - lMid) * 0.35 - Math.max(Math.abs(a - aMid) - hA, Math.abs(l - lMid) - hL) * 0.6;
    scored.push({ ...p, h: headingTo(ax * na + ux * nl, az * na + uz * nl), score, side: nl > 0.5 ? 'open' : 'wall', a, l });
  }
  scored.sort((p, q) => q.score - p.score);
  const lee = [];
  for (const p of scored) if (lee.length < 6 && !lee.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2.0)) lee.push(p);
  if (!lee.length) for (const [side, out] of [[-1.7, 1.4], [1.7, 1.4], [0, 2.3]]) lee.push({ ...toW(aMid + side, lMax + out), h: shelterFace, side: 'open' });
  // walking round to a wall-side spot: first to the corner of the open side nearest it
  const viaFor = (p) => {
    if (p.side === 'open') return null;
    const sa = p.a >= aMid ? 1 : -1;
    return toW(aMid + sa * (hA + 1.7), lMid + hL + 1.7);
  };
  ewes.forEach((s, i) => {
    s.x = site.x + s.off[0];
    s.z = site.z + s.off[1];
    s.bed = bedSpots[i % bedSpots.length];
    s.shelter = i < roof.length ? roof[i] : lee[(i - roof.length) % lee.length];
    s.via = null;
  });
  lambs.forEach((l, i) => {
    // a lamb sleeps tucked in beside its mother, and shelters at her head, just out in front of her
    l.bed = { x: l.mother.bed.x + 1.2, z: l.mother.bed.z + 0.5 };
    const m = l.mother.shelter, fx = Math.sin(m.h), fz = Math.cos(m.h);
    l.shelter = { x: m.x + fx * 1.7 + fz * 0.5, z: m.z + fz * 1.7 - fx * 0.5, h: m.h, side: m.side, a: m.a, l: m.l };
    l.via = null;
  });
  const zone = world.addZone({ kind: 'sheep', pos: new THREE.Vector3(site.x, height(site.x, site.z), site.z), r: 12, gain: 1 });
  let nextBleat = rng.float(6, 14);

  const sheepMode = () => (cond.wet > 0.5 ? 'shelter' : cond.night ? 'sleep' : 'graze');
  let mode = sheepMode();
  const lambsOut = () => cond.spring;

  function snap() {
    mode = sheepMode();
    for (const s of all) {
      if (s.lamb) {
        const m = s.mother;
        s.x = m.x + Math.sin(m.h + 2.2) * 1.25;
        s.z = m.z + Math.cos(m.h + 2.2) * 1.25;
      } else if (mode === 'shelter') {
        s.x = s.shelter.x;
        s.z = s.shelter.z;
      } else if (mode === 'sleep') {
        s.x = s.bed.x;
        s.z = s.bed.z;
      } else {
        s.x = flock.x + s.off[0];
        s.z = flock.z + s.off[1];
        for (let k = 0; k < 12 && !okGraze(s.x, s.z); k++) {
          s.x = flock.x + rng.float(-7, 7);
          s.z = flock.z + rng.float(-6, 6);
        }
      }
      if (s.lamb && mode !== 'graze') {
        const m = s.mother;
        s.x = (mode === 'shelter' ? s.shelter.x : m.x + 1.2);
        s.z = (mode === 'shelter' ? s.shelter.z : m.z + 0.5);
      }
      s.h = mode === 'shelter' ? (s.shelter.h ?? shelterFace) + rng.float(-0.5, 0.5) : rng.float(0, TAU);
      s.via = null; // placed at its spot: no walk round the shed
      s.lie = mode === 'sleep' ? 1 : 0;
      s.graze = mode === 'graze' ? 1 : 0;
      s.walk = 0;
      s.state = mode === 'graze' ? 'graze' : 'rest';
      s.t = 0;
      s.dur = rng.float(2, 9);
      s.y = height(s.x, s.z);
    }
  }

  function walkTo(s, tx, tz, speed, dt) {
    const dx = tx - s.x, dz = tz - s.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      s.speed = 0;
      return d;
    }
    s.h = turnTo(s.h, headingTo(dx, dz), dt * (s.lamb ? 1.8 : 1.3));
    const face = Math.cos(angDiff(s.h, headingTo(dx, dz)));
    const v = speed * clamp(face * 1.5 - 0.3) * clamp(d / 0.6, 0.3, 1);
    const m = world.move(s.x, s.z, s.x + Math.sin(s.h) * v * dt, s.z + Math.cos(s.h) * v * dt, s.lamb ? 0.38 : 0.8, _mv);
    s.speed = Math.hypot(m.x - s.x, m.z - s.z) / Math.max(dt, 1e-4);
    s.x = m.x;
    s.z = m.z;
    return d;
  }

  function update(dt, time) {
    if (cond.jump) snap();
    const m = sheepMode();
    if (m !== mode) {
      mode = m;
      for (const s of all) {
        s.state = mode === 'graze' ? 'graze' : 'go';
        // a wall-side shelter spot seen from the open side's half of the field: walk round the corner first
        s.via = null;
        if (mode === 'shelter' && s.shelter.side === 'wall') {
          const l = (s.x - shC.x) * ux + (s.z - shC.z) * uz;
          if (l > lMid - hL * 0.5) s.via = viaFor(s.shelter);
        }
        s.t = 0;
        s.dur = rng.float(1, 6);
      }
    }
    // the flock wanders
    flock.t -= dt;
    if (flock.t < 0) {
      flock.t = rng.float(40, 80);
      pickFlockGoal();
    }
    flock.x += (flock.tx - flock.x) * Math.min(1, dt * 0.02);
    flock.z += (flock.tz - flock.z) * Math.min(1, dt * 0.02);

    const actor = world.actor;
    for (const s of all) {
      s.t += dt;
      let wantGraze = 0, wantLie = 0, moving = false;
      if (mode === 'graze') {
        if (s.lamb) {
          // stay at mum's side; skip about now and then
          const mo = s.mother;
          const side = Math.sin(time * 0.07 + s.seed) > 0 ? 1 : -1;
          const tx = mo.x + Math.sin(mo.h + side * 1.9) * 1.45, tz = mo.z + Math.cos(mo.h + side * 1.9) * 1.45;
          const d = Math.hypot(tx - s.x, tz - s.z);
          if (d > 0.5 || s.state === 'walk') {
            s.state = d > 0.3 ? 'walk' : 'graze';
            walkTo(s, tx, tz, d > 2.5 ? 1.25 : 0.55, dt);
            moving = true;
          } else {
            wantGraze = mo.graze > 0.5 ? 1 : 0;
            s.h = turnTo(s.h, mo.h, dt * 0.6);
          }
          if (s.pronk <= 0 && rng.next() < dt / 14) s.pronk = 0.55;
          wantLie = mo.lie > 0.5 ? 1 : 0;
        } else {
          switch (s.state) {
            case 'graze':
              wantGraze = 1;
              if (s.t > s.dur) {
                const r = rng.next();
                if (r < 0.55) {
                  for (let k = 0; k < 8; k++) {
                    s.tx = flock.x + s.off[0] + rng.float(-1.8, 1.8) * (1 + k * 0.3);
                    s.tz = flock.z + s.off[1] + rng.float(-1.8, 1.8) * (1 + k * 0.3);
                    if (okGraze(s.tx, s.tz)) break;
                    if (k === 7) {
                      // nothing good near: drift back towards the middle of the paddock
                      s.tx = lerp(s.x, site.x, 0.25) + rng.float(-1, 1);
                      s.tz = lerp(s.z, site.z, 0.25) + rng.float(-1, 1);
                    }
                  }
                  s.state = 'walk';
                  s.dur = 20;
                } else if (r < 0.8) {
                  s.state = 'look';
                  s.lookGoal = rng.float(-0.8, 0.8);
                  s.dur = rng.float(2, 5);
                } else if (r < 0.9 && cond.hour > 11 && cond.hour < 17) {
                  s.state = 'lie';
                  s.dur = rng.float(20, 45);
                } else {
                  s.state = 'graze';
                  s.dur = rng.float(4, 10);
                }
                s.t = 0;
              }
              break;
            case 'walk': {
              const d = walkTo(s, s.tx, s.tz, 0.36, dt);
              moving = true;
              if (d < 0.25 || s.t > s.dur) {
                s.state = 'graze';
                s.t = 0;
                s.dur = rng.float(5, 14);
              }
              break;
            }
            case 'look':
              s.look += (s.lookGoal - s.look) * Math.min(1, dt * 1.5);
              if (s.t > s.dur) {
                s.state = 'graze';
                s.t = 0;
                s.dur = rng.float(4, 12);
              }
              break;
            case 'lie':
              wantLie = 1;
              if (s.t > s.dur) {
                s.state = 'graze';
                s.t = 0;
                s.dur = rng.float(3, 8);
              }
              break;
            default:
              s.state = 'graze';
          }
        }
        // step aside when the player walks into the flock
        if (actor) {
          const dx = s.x - actor.pos.x, dz = s.z - actor.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 2.1 && !s.lamb) {
            s.state = 'walk';
            s.t = 0;
            s.dur = 6;
            s.tx = s.x + (dx / Math.max(d, 0.01)) * 2.8;
            s.tz = s.z + (dz / Math.max(d, 0.01)) * 2.8;
            if (!inPaddock(s.tx, s.tz)) {
              s.tx = lerp(s.x, site.x, 0.3);
              s.tz = lerp(s.z, site.z, 0.3);
            }
          }
        }
      } else {
        // walk to the bed or under the shelter, then settle
        let goal = mode === 'shelter' ? s.shelter : s.bed;
        if (mode === 'shelter' && s.via) {
          if (Math.hypot(s.via.x - s.x, s.via.z - s.z) < 0.7) s.via = null;
          else goal = s.via;
        }
        const d = Math.hypot(goal.x - s.x, goal.z - s.z) + (goal === s.via ? 1 : 0);
        if (d > 0.3) {
          walkTo(s, goal.x, goal.z, mode === 'shelter' ? 0.65 : 0.38, dt);
          moving = true;
        } else {
          if (mode === 'shelter') s.h = turnTo(s.h, s.shelter.h ?? shelterFace, dt * 0.8);
          wantLie = mode === 'sleep' ? 1 : 0;
        }
      }
      // separation
      for (const o of all) {
        if (o === s) continue;
        const dx = s.x - o.x, dz = s.z - o.z;
        const min = (s.lamb && o.lamb ? 0.95 : s.lamb || o.lamb ? 1.25 : 2.0) * (mode === 'shelter' ? 0.8 : 1);
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const k = (min - d) * Math.min(1, dt * 2);
          s.x += (dx / d) * k;
          s.z += (dz / d) * k;
        }
      }
      if (!moving) s.speed = 0;
      s.walk += ((moving ? clamp(s.speed / 0.25) : 0) - s.walk) * Math.min(1, dt * 5);
      s.graze += (wantGraze - s.graze) * Math.min(1, dt * 2.2);
      s.lie += (wantLie - s.lie) * Math.min(1, dt * 0.9);
      s.step += s.speed * dt * (s.lamb ? 8.5 : 4.6); // stride grows with the body
      if (s.state !== 'look') s.look *= 1 - Math.min(1, dt * 1.5);
      if (s.pronk > 0) s.pronk -= dt;
      if (s.bleat > -9) s.bleat -= dt;
      s.y = height(s.x, s.z);
      s.pos.set(s.x, s.y, s.z);
    }
    // an occasional bleat
    nextBleat -= dt;
    if (nextBleat < 0) {
      nextBleat = rng.float(18, 40);
      const pool = all.filter((s) => (!s.lamb || lambsOut()) && s.lie < 0.5);
      if (pool.length && !cond.night) {
        const s = pool[Math.floor(rng.next() * pool.length)];
        s.bleat = 1.3;
        K.emit(s.lamb ? 'lamb' : 'sheep', s.pos);
      }
    }
    let cx = 0, cz = 0;
    for (const s of ewes) {
      cx += s.x;
      cz += s.z;
    }
    zone.pos.set(cx / ewes.length, zone.pos.y, cz / ewes.length);
    zone.gain = cond.night ? 0.25 : 1;
  }

  function draw(time) {
    const showLambs = lambsOut();
    for (const s of all) {
      if (s.lamb && !showLambs) continue;
      const P = s.pose;
      P.reset();
      const B = (n) => P.b(n);
      const w = s.walk;
      const ph = s.step;
      // diagonal pairs swing together
      const a = Math.sin(ph) * 0.42 * w;
      P.rx[B('legFL')] = a;
      P.rx[B('legBR')] = a;
      P.rx[B('legFR')] = -a;
      P.rx[B('legBL')] = -a;
      P.oy[B('body')] = Math.abs(Math.cos(ph)) * 0.012 * w;
      // grazing: head down to the grass, slow chewing
      const g = smooth(s.graze);
      const chew = Math.sin(time * 4.2 + s.seed) * 0.5 + 0.5;
      P.rx[B('head')] = g * 0.95 + (1 - g) * (Math.sin(time * 0.5 + s.seed) * 0.06 - 0.1);
      P.oy[B('head')] = -g * (0.15 + chew * 0.012);
      P.oz[B('head')] = g * 0.1;
      P.ry[B('head')] = s.look + g * wob(time * 0.25, s.seed) * 0.25;
      // bleat: head up, a little shake
      if (s.bleat > 0) {
        const k = Math.sin(clamp(1 - s.bleat / 1.3) * Math.PI);
        P.rx[B('head')] -= k * 0.5;
        P.oy[B('head')] += k * 0.04;
        P.ry[B('head')] += Math.sin(time * 28) * 0.06 * k;
      }
      P.rx[B('tail')] = Math.sin(time * 3 + s.seed) * 0.15;
      // lying down: fold the legs away and settle the body on the grass
      const lie = smooth(s.lie);
      let y = s.y;
      if (lie > 0.01) {
        const drop = (s.lamb ? 0.24 : 0.165) * lie;
        P.oy[B('body')] -= drop;
        P.show('legs', lie < 0.55);
        for (const n of ['legFL', 'legFR', 'legBL', 'legBR']) P.sy[B(n)] = 1 - lie * 0.7;
        P.rx[B('head')] = lerp(P.rx[B('head')], 0.15, lie);
        P.oy[B('head')] = lerp(P.oy[B('head')], 0.02, lie);
      } else P.show('legs', true);
      // lambs skip: a quick stiff-legged hop
      if (s.pronk > 0) y += Math.sin(clamp(1 - s.pronk / 0.55) * Math.PI) * 0.3;
      // stand along the slope
      const fx = Math.sin(s.h) * 0.75, fz = Math.cos(s.h) * 0.75;
      const pitch = Math.atan2(world.heightAt(s.x - fx, s.z - fz) - world.heightAt(s.x + fx, s.z + fz), 1.5) * 0.8;
      P.setRoot(s.x, y, s.z, s.h, pitch, 0, s.scale);
      P.emit(s.light + (s.lamb ? 0.04 : 0), 0);
      // a solid dark pool a little wider than the fleece, slid to the lower right like the references'
      // (life-kit DeepPools: a flat core with a narrow dithered rim, so it shows round the body)
      (K.deep || K.shadows).add(s.x, s.y, s.z, 0.5 * s.scale, 0.6 * s.scale, s.h, 1, 0.2 * s.scale);
    }
  }

  return {
    update,
    draw,
    snap,
    anchors: all.map((s) => ({ id: s.lamb ? `lamb${s.i - 5}` : `sheep${s.i}`, kind: s.lamb ? 'lamb' : 'sheep', pos: s.pos, get visible() { return !s.lamb || lambsOut(); } })),
  };
}
