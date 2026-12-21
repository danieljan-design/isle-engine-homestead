import * as THREE from 'three';
import { RigDef, Pose, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, dig, asPoint, inRect, randInRect, wob, Dots, lin } from './life-kit.js';

// Birds: songbirds (sparrows and robins) that hop about the paths and fences of the farm and fly off
// when someone comes close; three gulls circling over the foot of the mountains; crows in the garden in
// autumn. Little birds roost (hide) at night and in the rain.

function perchRig(bank, group, kind) {
  const def = new RigDef();
  const crow = kind === 'crow';
  const back = bank.ref(group, crow ? 'life.crow' : 'life.sparrow');
  const breast = kind === 'robin' ? bank.ref(group, 'life.robin') : back;
  const dark = back; // beak, legs and tail: the back's ramp, pushed to its darkest tones
  const D = crow ? -0.12 : -0.42;
  const pale = kind === 'sparrow' ? 0.28 : 0; // a sparrow's buff breast: its own ramp, lighter
  def.bone('body', null, [0, 0.07, 0]);
  def.bone('head', 'body', [0, 0.1, 0.045]);
  def.bone('wingL', 'body', [0.035, 0.1, 0.01]);
  def.bone('wingR', 'body', [-0.035, 0.1, 0.01]);
  def.bone('legL', null, [0.016, 0.035, 0.005]);
  def.bone('legR', null, [-0.016, 0.035, 0.005]);
  def.part('legL', dark, [0.016, 0.02, 0.005], [0.017, 0.024, 0.017], [0, 0, 0], 'legs', D);
  def.part('legR', dark, [-0.016, 0.02, 0.005], [0.017, 0.024, 0.017], [0, 0, 0], 'legs', D);
  def.part('body', back, [0, 0.078, -0.008], [0.046, 0.043, 0.074]);
  def.part('body', breast, [0, 0.066, 0.032], [0.038, 0.034, 0.038], [0, 0, 0], null, pale);
  def.part('body', back, [0, 0.093, -0.098], [0.02, 0.008, 0.045], [-0.35, 0, 0], null, crow ? -0.1 : -0.22); // tail
  def.part('head', back, [0, 0.118, 0.058], [0.033, 0.032, 0.035], [0, 0, 0], null, kind === 'sparrow' ? -0.06 : 0);
  def.part('head', breast, [0, 0.1, 0.072], [0.024, 0.02, 0.02], [0, 0, 0], null, pale); // throat
  def.part('head', dark, [0, 0.114, 0.095], [0.012, 0.009, 0.02], [0.1, 0, 0], null, D); // beak
  // folded wings when perched, spread wings in flight
  def.part('wingL', back, [0.047, 0.09, -0.018], [0.017, 0.03, 0.062], [0.08, 0, 0], 'fold');
  def.part('wingR', back, [-0.047, 0.09, -0.018], [0.017, 0.03, 0.062], [0.08, 0, 0], 'fold');
  def.part('wingL', back, [0.105, 0.1, -0.005], [0.075, 0.011, 0.042], [0, 0, 0], 'spread');
  def.part('wingR', back, [-0.105, 0.1, -0.005], [0.075, 0.011, 0.042], [0, 0, 0], 'spread');
  return def;
}

// Gulls (round F). The old 3D flock read as pale slivers on the rock at the play zoom: a thin wing seen along its
// span is a line. A far bird is drawn the way pixel art draws one instead: a screen-facing sprite in art pixels, an M
// while it glides and a V / A on the wing beat, so it reads at any heading and from every azimuth. Rows top to
// bottom: 'b' body (cream), 'w' upper wing (light), 'g' grey under-wing, 'k' dark wingtip, '.' empty; the first 'b'
// is the origin (x right, y up). Three sizes by zoom: tiny (under ppu 8), small (13 px wide, about a metre at the
// play zoom), large (19-21 px from ppu 17); the wrists carry a light-over-grey band two rows deep, so the M has mass
// against the speckled slate.
const GULL_COLS = ['#ddd9c8', '#bec4bf', '#959ea2', '#3e434a'].map((c) => lin(c));
function gullGlyph(rows) {
  let ox = 0, oy = 0;
  rows.some((r, j) => {
    const i = r.indexOf('b');
    if (i < 0) return false;
    ox = i;
    oy = j;
    return true;
  });
  const pts = [];
  rows.forEach((r, j) => {
    for (let i = 0; i < r.length; i++) {
      const k = 'bwgk'.indexOf(r[i]);
      if (k >= 0) pts.push(i - ox, oy - j, k);
    }
  });
  return pts;
}
const GULL = {
  tiny: { glide: gullGlyph(['wbw']), up: gullGlyph(['w.w', '.b.']), down: gullGlyph(['.b.', 'w.w']) },
  small: {
    glide: gullGlyph(['.www.....www.', 'wgggw...wgggw', 'k...gwbwg...k']),
    up: gullGlyph(['k...........k', '.wg.......gw.', '..wg.....gw..', '...wwwbwww...']),
    down: gullGlyph(['....wwbww....', '..wwgg.ggww..', '.wg.......gw.', 'k...........k']),
  },
  large: {
    glide: gullGlyph(['...wwww.......wwww...', '.wwggggw.....wggggww.', 'wgg....gw...wg....ggw', 'k.......gwbwg.......k', 'k.........g.........k']),
    up: gullGlyph(['k.................k', '.ww.............ww.', '..gww.........wwg..', '....gww.....wwg....', '......gwwbwwg......']),
    down: gullGlyph(['......wwwbwww......', '....wwggg.gggww....', '..wwg.........gww..', '.wg.............gw.', 'kk...............kk']),
  },
};

export function buildBirds(K) {
  const { L, world, rng, cond, bank } = K;
  const S = L.SITES;
  const height = (x, z) => world.standHeight(x, z);

  // ------------------------------------------------------------------ songbirds
  // spots: along the farm paths, the garden edge, by the well and the picnic spot; plus any perches
  // (fence posts, rails) the props / buildings modules publish
  let perches = dig(K.modules, ['props.anchors.perches', 'props.anchors.fencePosts', 'buildings.anchors.perches', 'props.perches']);
  perches = Array.isArray(perches) ? perches.map(asPoint).filter((p) => p && typeof p.y === 'number') : [];
  // only the farm's posts (the paddock is too far to fly to and fro), in view, spaced out, and never so
  // many that the birds stop visiting the paths: a fixed shuffle (no draw on the shared rng), then the
  // first few a stride apart
  {
    const hash = (p) => {
      const v = Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const near = perches.filter((p) => Math.hypot(p.x - S.yard.x, p.z - S.yard.z) < 34 && !K.view.hidden(p.x, p.y, p.z, 0.1));
    near.sort((a, b) => hash(a) - hash(b));
    perches = [];
    for (const p of near) if (perches.length < 18 && perches.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 1.6)) perches.push(p);
  }
  // tree tops near the farm (flora): where a startled bird flies up to before coming back down
  let tops = Array.isArray(K.modules.flora?.perches) ? K.modules.flora.perches.map(asPoint).filter((p) => p && typeof p.y === 'number') : [];
  tops = tops.filter((p) => Math.hypot(p.x - S.yard.x, p.z - S.yard.z) < 38).map((p) => ({ x: p.x, z: p.z, y: p.y, perch: true, top: true }));
  const spots = [];
  for (const p of perches) spots.push({ x: p.x, z: p.z, y: p.y, perch: true });
  const farmPaths = L.PATHS.filter((p) => ['main', 'well', 'coop', 'north', 'oak', 'meadow'].includes(p.name));
  for (let i = 0; i < 1600 && spots.length < perches.length + 46; i++) {
    const p = farmPaths[Math.floor(rng.next() * farmPaths.length)];
    const k = Math.floor(rng.next() * (p.pts.length - 1));
    const t = rng.next();
    const [ax, az] = p.pts[k], [bx, bz] = p.pts[k + 1];
    const side = rng.float(-1, 1) * p.w * 0.75; // on the path itself: in the long grass a little bird vanishes
    const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
    const x = ax + dx * t - (dz / d) * side, z = az + dz * t + (dx / d) * side;
    if (Math.hypot(x - S.yard.x, z - S.yard.z) > 34) continue;
    if (L.waterDepthAt(x, z) > 0.01 || !world.walkable(x, z) || L.edgeDist(x, z) < 4) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 1.4)) continue;
    if (i < 1200 && K.view.hidden(x, L.height(x, z), z, 0.15)) continue;
    spots.push({ x, z, y: null, perch: false });
  }
  const kinds = ['sparrow', 'sparrow', 'robin', 'sparrow', 'robin', 'sparrow'];
  const defs = { sparrow: perchRig(bank, 'birds', 'sparrow'), robin: perchRig(bank, 'birds', 'robin'), crow: perchRig(bank, 'garden', 'crow') };
  const mkBird = (kind, i, scale) => ({
    kind, i, scale,
    x: 0, y: 0, z: 0, h: rng.float(0, TAU),
    state: 'away', t: rng.next() * 5, dur: 1,
    ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, arc: 1,
    spot: null,
    look: 0, peck: 0, hop: 0, flap: 0,
    seed: rng.float(0, 50),
    pos: new THREE.Vector3(),
    pose: new Pose(defs[kind]),
  });
  // round B (Nov 6): songbirds 1.3x with the size family (about 3-4 art px at ppu 12; any bigger and they read
  // as hens), crows 1.5x
  const songs = kinds.map((k, i) => mkBird(k, i, k === 'robin' ? 1.95 : 1.9));
  const songOn = () => cond.day > 0.6 && cond.wet < 0.45;
  const freeSpot = (avoid, minD = 0, high = false) => {
    if (high && tops.length) {
      for (let i = 0; i < 12; i++) {
        const s = tops[Math.floor(rng.next() * tops.length)];
        const d = avoid ? Math.hypot(s.x - avoid.x, s.z - avoid.z) : 10;
        if (d > minD && d < 22 && !songs.some((b) => b.spot === s)) return s;
      }
    }
    for (let i = 0; i < 30; i++) {
      const s = spots[Math.floor(rng.next() * spots.length)];
      if (avoid && Math.hypot(s.x - avoid.x, s.z - avoid.z) < minD) continue;
      if (songs.some((b) => b.spot === s)) continue;
      return s;
    }
    return spots[Math.floor(rng.next() * spots.length)];
  };
  const spotY = (s) => (s.perch ? s.y : height(s.x, s.z));
  function flyTo(b, x, y, z, landing = true) {
    b.ax = b.x;
    b.ay = b.y;
    b.az = b.z;
    b.bx = x;
    b.by = y;
    b.bz = z;
    const d = Math.hypot(x - b.x, z - b.z);
    b.dur = 0.6 + d / 4.2;
    b.arc = Math.min(4, 0.8 + d * 0.15);
    b.t = 0;
    b.state = landing ? 'fly' : 'leave';
    b.h = headingTo(x - b.x, z - b.z);
  }
  function arrive(b) {
    // fly in from somewhere off to the side
    const s = freeSpot();
    b.spot = s;
    const a = rng.next() * TAU;
    b.x = s.x + Math.cos(a) * 14;
    b.z = s.z + Math.sin(a) * 14;
    b.y = spotY(s) + 7;
    flyTo(b, s.x, spotY(s), s.z, true);
  }
  function songSnap() {
    const on = songOn();
    for (const b of songs) {
      if (!on) {
        b.state = 'away';
        b.t = rng.next() * 4;
        continue;
      }
      const s = freeSpot();
      b.spot = s;
      b.x = s.x;
      b.z = s.z;
      b.y = spotY(s);
      b.state = 'ground';
      b.t = 0;
      b.dur = rng.float(0.4, 2);
      b.sub = 'look';
    }
  }
  function songUpdate(dt) {
    const on = songOn();
    const actor = world.actor;
    for (const b of songs) {
      b.t += dt;
      if (b.state === 'away') {
        if (on && b.t > 2 + b.i * 1.7) arrive(b);
      } else if (b.state === 'fly' || b.state === 'leave') {
        const u = clamp(b.t / b.dur);
        b.x = lerp(b.ax, b.bx, u);
        b.z = lerp(b.az, b.bz, u);
        b.y = lerp(b.ay, b.by, smooth(u)) + Math.sin(u * Math.PI) * b.arc;
        b.flap = 1;
        if (u >= 1) {
          if (b.state === 'leave') {
            b.state = 'away';
            b.t = 0;
          } else {
            b.state = 'ground';
            b.t = 0;
            b.dur = rng.float(0.5, 1.5);
            b.sub = 'look';
            b.h += rng.float(-1, 1);
          }
        }
      } else {
        // on the ground (or a post): hop, peck, look about
        b.flap = 0;
        if (!on) {
          const a = rng.next() * TAU;
          flyTo(b, b.x + Math.cos(a) * 16, b.y + 8, b.z + Math.sin(a) * 16, false);
          b.spot = null;
          continue;
        }
        let spooked = false;
        if (actor) {
          const d = Math.hypot(actor.pos.x - b.x, actor.pos.z - b.z);
          if (d < 2.6) spooked = true;
        }
        if (spooked || (b.t > b.dur && rng.next() < (b.spot?.top ? 0.12 : 0.04))) {
          // startled birds go up into a tree; from a tree they come back down to the paths
          const s = freeSpot(actor ? actor.pos : b, 7, spooked && !b.spot?.top && rng.next() < 0.7);
          b.spot = s;
          flyTo(b, s.x, spotY(s), s.z, true);
          if (spooked) K.emit('chirp', b.pos);
          continue;
        }
        if (b.t > b.dur) {
          const r = rng.next();
          b.t = 0;
          if (r < 0.4 && !b.spot?.perch) {
            b.sub = 'hop';
            b.dur = 0.2;
            b.h += rng.float(-0.9, 0.9);
            b.ax = b.x;
            b.az = b.z;
            const step = rng.float(0.1, 0.2);
            const nx = b.x + Math.sin(b.h) * step, nz = b.z + Math.cos(b.h) * step;
            // keep near the spot
            const s = b.spot || { x: b.x, z: b.z };
            const k = Math.hypot(nx - s.x, nz - s.z) > 1.2 ? 0 : 1;
            b.bx = k ? nx : b.x;
            b.bz = k ? nz : b.z;
            if (!k) b.h += Math.PI;
          } else if (r < 0.7) {
            b.sub = 'peck';
            b.dur = rng.float(0.25, 0.5);
          } else {
            b.sub = 'look';
            b.dur = rng.float(0.5, 2.2);
            b.lookGoal = rng.float(-1, 1);
            if (rng.next() < 0.07) K.emit('chirp', b.pos);
          }
        }
        if (b.sub === 'hop') {
          const u = clamp(b.t / b.dur);
          b.x = lerp(b.ax, b.bx, u);
          b.z = lerp(b.az, b.bz, u);
          b.hop = Math.sin(u * Math.PI) * 0.09;
        } else b.hop = 0;
        b.y = b.spot?.perch ? b.spot.y : height(b.x, b.z);
        b.peck = b.sub === 'peck' ? Math.sin(clamp(b.t / b.dur) * Math.PI) : 0;
        if (b.sub === 'look') b.look += ((b.lookGoal || 0) - b.look) * Math.min(1, dt * 10);
      }
      b.pos.set(b.x, b.y, b.z);
    }
  }
  function drawPerchBird(b, time) {
    const P = b.pose;
    P.reset();
    const B = (n) => P.b(n);
    const flying = b.state === 'fly' || b.state === 'leave';
    P.show('fold', !flying);
    P.show('spread', flying);
    P.show('legs', !flying);
    let pitch = 0;
    if (flying) {
      const beat = Math.sin(time * (b.kind === 'crow' ? 16 : 30) + b.seed);
      const u = clamp(b.t / b.dur);
      const glide = b.kind === 'crow' && u > 0.25 && u < 0.75 ? 0.3 : 1;
      P.rz[B('wingL')] = beat * 0.9 * glide + 0.1;
      P.rz[B('wingR')] = -beat * 0.9 * glide - 0.1;
      pitch = Math.cos(u * Math.PI) * -0.25;
    } else {
      P.rx[B('head')] = b.peck * 0.9;
      P.oy[B('head')] = -b.peck * 0.035;
      P.ry[B('head')] = b.look;
      P.rx[B('body')] = b.peck * 0.35;
      if (b.kind === 'crow' && b.caw > 0) {
        const k = Math.sin(clamp(1 - b.caw / 0.8) * Math.PI);
        P.rx[B('head')] -= k * 0.4;
        P.rx[B('body')] -= k * 0.2;
      }
      if (b.kind === 'crow' && b.walk) {
        P.rx[B('legL')] = Math.sin(b.step) * 0.6 * b.walk;
        P.rx[B('legR')] = -Math.sin(b.step) * 0.6 * b.walk;
      }
    }
    P.setRoot(b.x, b.y + b.hop, b.z, b.h, pitch, 0, b.scale);
    P.emit(0, 0);
    if (!flying) {
      if (!b.spot?.perch) K.shadows.add(b.x, b.y, b.z, 0.07 * b.scale, 0.09 * b.scale, b.h, 0.9);
    }
    else {
      const gy = height(b.x, b.z);
      const k = clamp(1 - (b.y - gy) / 3);
      if (k > 0) K.shadows.add(b.x, gy, b.z, 0.07 * b.scale, 0.09 * b.scale, b.h, k * 0.8);
    }
  }

  // ------------------------------------------------------------------ crows (autumn, in the garden)
  const garden = S.garden;
  const crows = [0, 1, 2].map((i) => mkBird('crow', i, 2.8));
  for (const c of crows) {
    c.walk = 0;
    c.step = 0;
    c.caw = 0;
  }
  const crowOn = () => cond.autumn && cond.day > 0.6 && cond.wet < 0.5;
  function crowSnap() {
    for (const c of crows) {
      if (!crowOn()) {
        c.state = 'away';
        c.t = rng.next() * 5;
        continue;
      }
      const [x, z] = randInRect(rng, garden, 0.8);
      c.x = x;
      c.z = z;
      c.y = height(x, z);
      c.state = 'ground';
      c.sub = 'look';
      c.t = 0;
      c.dur = rng.float(0.5, 3);
    }
  }
  function crowUpdate(dt) {
    const on = crowOn();
    const actor = world.actor;
    for (const c of crows) {
      c.t += dt;
      if (c.caw > 0) c.caw -= dt;
      if (c.state === 'away') {
        if (on && c.t > 6 + c.i * 4) {
          const [x, z] = randInRect(rng, garden, 0.8);
          const a = rng.next() * TAU;
          c.x = x + Math.cos(a) * 20;
          c.z = z + Math.sin(a) * 20;
          c.y = height(x, z) + 9;
          flyTo(c, x, height(x, z), z, true);
          c.dur *= 1.4;
        }
      } else if (c.state === 'fly' || c.state === 'leave') {
        const u = clamp(c.t / c.dur);
        c.x = lerp(c.ax, c.bx, u);
        c.z = lerp(c.az, c.bz, u);
        c.y = lerp(c.ay, c.by, smooth(u)) + Math.sin(u * Math.PI) * c.arc;
        c.walk = 0;
        if (u >= 1) {
          if (c.state === 'leave') {
            c.state = 'away';
            c.t = 0;
          } else {
            c.state = 'ground';
            c.sub = 'look';
            c.t = 0;
            c.dur = 1;
          }
        }
      } else {
        let spooked = !on;
        if (actor && Math.hypot(actor.pos.x - c.x, actor.pos.z - c.z) < 3.8) spooked = true;
        if (spooked) {
          const a = actor ? Math.atan2(c.z - actor.pos.z, c.x - actor.pos.x) : rng.next() * TAU;
          flyTo(c, c.x + Math.cos(a) * 22, c.y + 10, c.z + Math.sin(a) * 22, false);
          c.dur *= 1.3;
          if (on) K.emit('caw', c.pos);
          continue;
        }
        if (c.t > c.dur) {
          c.t = 0;
          const r = rng.next();
          if (r < 0.45) {
            c.sub = 'walk';
            const [x, z] = randInRect(rng, garden, 0.8);
            const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
            const k = Math.min(1, 1.6 / Math.max(d, 0.01));
            c.bx = c.x + dx * k;
            c.bz = c.z + dz * k;
            c.dur = 8;
          } else if (r < 0.8) {
            c.sub = 'peck';
            c.dur = rng.float(0.8, 2.2);
          } else {
            c.sub = 'look';
            c.dur = rng.float(1, 3);
            c.lookGoal = rng.float(-0.9, 0.9);
            if (rng.next() < 0.45) {
              c.caw = 0.8;
              K.emit('caw', c.pos);
            }
          }
        }
        if (c.sub === 'walk') {
          const dx = c.bx - c.x, dz = c.bz - c.z, d = Math.hypot(dx, dz);
          c.h = turnTo(c.h, headingTo(dx, dz), dt * 5);
          const v = 0.35 * clamp(d / 0.1, 0.2, 1);
          c.x += Math.sin(c.h) * v * dt;
          c.z += Math.cos(c.h) * v * dt;
          c.walk = 1;
          c.step += v * dt * 30;
          if (d < 0.05) {
            c.sub = 'look';
            c.t = 0;
            c.dur = 0.8;
          }
        } else c.walk = 0;
        c.peck = c.sub === 'peck' ? Math.max(0, Math.sin(c.t * 9)) : 0;
        if (c.sub === 'look') c.look += ((c.lookGoal || 0) - c.look) * Math.min(1, dt * 6);
        c.hop = 0;
        c.y = height(c.x, c.z);
      }
      c.pos.set(c.x, c.y, c.z);
    }
  }

  // ------------------------------------------------------------------ gulls over the mountain foot
  // circle over the foot of the mountains, high enough to clear the slopes all the way round
  const FC = { x: -9, z: -28, r: 9, y: 0 };
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    for (const rr of [FC.r - 3, FC.r, FC.r + 3]) FC.y = Math.max(FC.y, L.height(FC.x + Math.cos(a) * rr, FC.z + Math.sin(a) * rr));
  }
  FC.y += 8;
  // three gulls, loosely together, each on its own ring and height (the draws are the old nine-bird flock's, in
  // the same order, so the shared random stream the fox and the owl build from stays as it was)
  const draws = Array.from({ length: 9 }, () => [rng.float(0, 30), rng.float(0, 0.2)]);
  const gulls = [0, 1, 2].map((i) => ({ i, seed: draws[i][0], a0: i * 0.6 + draws[i][1], dr: (i - 1) * 2.4, dy: [0.4, 1.3, 0][i], pos: new THREE.Vector3() }));
  const gullDots = new Dots(K.scene, 160, { lit: 1, name: 'life:gulls' });
  const flockOn = () => cond.day > 0.4 && cond.fair > 0.35;
  function gullsDraw(time) {
    gullDots.begin();
    if (flockOn()) {
      const rig = K.rig;
      const set = rig.ppu < 8 ? GULL.tiny : rig.ppu < 17 ? GULL.small : GULL.large;
      for (const g of gulls) {
        const a = time * 0.1 + g.a0 + wob(time * 0.06, g.seed) * 0.3;
        const r = FC.r + g.dr + wob(time * 0.08, g.seed + 3) * 2.2;
        const x = FC.x + Math.cos(a) * r, z = FC.z + Math.sin(a) * r;
        const y = FC.y + g.dy + wob(time * 0.11, g.seed + 7) * 1.5;
        // long glides (the M), now and then a few slow wing beats (V up, A down, the M between)
        let pts = set.glide;
        if ((time * 0.13 + g.seed) % 1 < 0.3) {
          const beat = Math.sin(time * 9.5 + g.seed);
          pts = beat > 0.45 ? set.up : beat < -0.45 ? set.down : set.glide;
        }
        gullDots.sprite(x, y, z, pts, GULL_COLS, rig);
        g.pos.set(x, y, z);
      }
    }
    gullDots.end();
  }

  // ------------------------------------------------------------------ wiring
  return {
    update(dt) {
      if (cond.jump) {
        songSnap();
        crowSnap();
      }
      songUpdate(dt);
      crowUpdate(dt);
    },
    draw(time) {
      for (const b of songs) if (b.state !== 'away') drawPerchBird(b, time);
      for (const c of crows) if (c.state !== 'away') drawPerchBird(c, time);
      gullsDraw(time);
    },
    anchors: {
      songbirds: songs.map((b) => ({ id: `songbird${b.i}`, kind: b.kind, pos: b.pos, get visible() { return b.state !== 'away'; } })),
      crows: crows.map((c) => ({ id: `crow${c.i}`, kind: 'crow', pos: c.pos, get visible() { return c.state !== 'away'; } })),
      flock: { kind: 'gull', center: new THREE.Vector3(FC.x, FC.y, FC.z), radius: FC.r, birds: gulls.map((g) => g.pos), get visible() { return flockOn(); } },
    },
  };
}
