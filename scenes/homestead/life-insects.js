import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { ramp } from '../../engine/palette.js';
import { Dots, TAU, clamp, lerp, smooth, dig, asPoint, siteToWorld, randInRect, wob, lin } from './life-kit.js';

// Insects: bee swarms working between the hives and the lavender and flower patches, butterflies
// over the flowers, dragonflies darting over the pond, and fireflies drifting and blinking at night.
// All are pixel dots. Fireflies use their own shader: a bright 2 x 2 core and a dithered halo that
// adds light to whatever is behind it (like the reference), plus a touch of bloom.

const FF_VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
in float aGlow;
in float aShape;
out float vBright;
out float vSize;
out float vGlowK;
void main() {
  vBright = aGlow;
  vSize = aSize;
  vGlowK = aShape; // the life module passes the glow share in the (unused) shape slot
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize;
}
`;
const FF_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform sampler2D uPalette;
uniform float uRampFF;
uniform float uHalo;
in float vBright;
in float vSize;
in float vGlowK;
vec3 ff(int t) { return texelFetch(uPalette, ivec2(t, int(uRampFF) * 4 + 1), 0).rgb; }
void main() {
  if (uPass > 0.5) discard;
  float n = vSize;
  vec2 c = floor(gl_PointCoord * n) + 0.5 - n * 0.5; // pixel centre offset from the middle, in pixels
  float b = vBright;
  if (b < 0.02) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float r = length(c);
  float R = n * 0.5 * (0.55 + 0.45 * smoothstep(0.1, 0.6, b)); // the glow grows as it lights up
  float core = 1.0; // a 2 x 2 core on even sizes, one pixel at size 1
  vec3 col;
  float glow = 0.0;
  if (r < core) {
    // the bug: a pale, slightly cool white core (a dim green speck between blinks)
    col = mix(ff(1) * 0.6, ff(3), smoothstep(0.12, 0.6, b)) * (0.4 + 0.6 * b);
    if (r < 0.8) col *= 1.15;
    glow = vGlowK * b * b;
  } else {
    if (r >= R || b < 0.18) discard;
    // a filled disc of light, two greens in a checker, a touch brighter towards the middle
    float f = 1.0 - r / R;
    bool odd = ((pix.x + pix.y) & 1) == 1;
    vec3 a1 = ff(1), a2 = ff(2);
    col = (odd ? a1 * (0.55 + 0.45 * f) : mix(a1, a2, 0.4 + 0.6 * f)) * uHalo * smoothstep(0.18, 0.55, b);
  }
  oColor = vec4(col, glow);
  oNormal = vec4(0.0);
}
`;

export function buildInsects(K) {
  const { L, world, rng, cond, scene, rig } = K;
  const S = L.SITES;
  const height = (x, z) => world.heightAt(x, z);
  const dots = new Dots(scene, 360, { lit: 1, name: 'life:insects' });

  // ------------------------------------------------------------------ bees
  let hives = dig(K.modules, ['buildings.anchors.hives', 'props.anchors.hives', 'buildings.hives', 'props.hives', 'buildings.anchors.apiary.hives']);
  hives = Array.isArray(hives) && hives.length ? hives.map((h) => {
    const p = asPoint(h.entrance || h.door || h.pos || h);
    return p ? { x: p.x, z: p.z, y: p.y, ry: h.ry } : null;
  }).filter(Boolean) : null;
  if (!hives) {
    const a = S.apiary;
    hives = [];
    for (let i = 0; i < a.n; i++) {
      const [x, z] = siteToWorld(a, (i - (a.n - 1) / 2) * a.spacing, 0.42);
      hives.push({ x, z });
    }
  }
  for (const h of hives) if (typeof h.y !== 'number') h.y = height(h.x, h.z) + 0.22;
  // where they forage: the lavender field and flower patches near the apiary
  const flowers = [];
  for (let i = 0; i < 60; i++) {
    const [x, z] = randInRect(rng, S.lavender, 0.6);
    flowers.push({ x, z, y: height(x, z) + 0.45 });
  }
  for (let i = 0; i < 900 && flowers.length < 100; i++) {
    const a = rng.next() * TAU, r = rng.float(3, 18);
    const x = S.apiary.x + Math.cos(a) * r, z = S.apiary.z + Math.sin(a) * r;
    if (L.zones.flowers(x, z) > 0.5 && L.waterDepthAt(x, z) < 0.01) flowers.push({ x, z, y: height(x, z) + 0.3 });
  }
  const PER = 12; // bees per hive: the first 6 buzz about the door, the rest forage
  const NB = hives.length * PER;
  const bee = {
    hive: new Uint8Array(NB),
    mode: new Uint8Array(NB), // 0 in the hive, 1 guarding the door, 2 flying out, 3 on a flower, 4 flying home
    t: new Float32Array(NB),
    dur: new Float32Array(NB),
    x: new Float32Array(NB), y: new Float32Array(NB), z: new Float32Array(NB),
    ax: new Float32Array(NB), ay: new Float32Array(NB), az: new Float32Array(NB),
    cx: new Float32Array(NB), cy: new Float32Array(NB), cz: new Float32Array(NB),
    bx: new Float32Array(NB), by: new Float32Array(NB), bz: new Float32Array(NB),
    seed: new Float32Array(NB),
    dark: new Uint8Array(NB),
  };
  for (let i = 0; i < NB; i++) {
    bee.hive[i] = Math.floor(i / PER);
    bee.seed[i] = rng.float(0, 100);
    bee.dark[i] = rng.next() < 0.3 ? 1 : 0;
  }
  const isGuard = (i) => i % PER < 6;
  const cBee = lin('#e9b43a'), cBeeDark = lin('#4a3318');
  const beesOn = () => !cond.winter && cond.day > 0.75 && cond.fair > 0.55;
  function fly(i, tx, ty, tz, speed) {
    bee.ax[i] = bee.x[i];
    bee.ay[i] = bee.y[i];
    bee.az[i] = bee.z[i];
    bee.bx[i] = tx;
    bee.by[i] = ty;
    bee.bz[i] = tz;
    const dx = tx - bee.x[i], dz = tz - bee.z[i];
    const d = Math.hypot(dx, dz);
    const side = rng.float(-0.35, 0.35) * d;
    bee.cx[i] = (bee.x[i] + tx) / 2 - (dz / Math.max(d, 0.01)) * side;
    bee.cz[i] = (bee.z[i] + tz) / 2 + (dx / Math.max(d, 0.01)) * side;
    bee.cy[i] = Math.max(bee.y[i], ty) + 0.5 + d * 0.06;
    bee.t[i] = 0;
    bee.dur[i] = Math.max(0.6, d / speed);
  }
  function beeSnap() {
    const on = beesOn();
    for (let i = 0; i < NB; i++) {
      const h = hives[bee.hive[i]];
      bee.x[i] = h.x;
      bee.y[i] = h.y;
      bee.z[i] = h.z;
      bee.t[i] = rng.next() * 3;
      if (!on) {
        bee.mode[i] = 0;
        continue;
      }
      if (isGuard(i)) {
        bee.mode[i] = 1;
        bee.dur[i] = 999;
      } else {
        const f = flowers[Math.floor(rng.next() * flowers.length)];
        bee.mode[i] = 3;
        bee.bx[i] = f.x;
        bee.by[i] = f.y;
        bee.bz[i] = f.z;
        bee.x[i] = f.x;
        bee.y[i] = f.y;
        bee.z[i] = f.z;
        bee.dur[i] = rng.float(1, 5);
      }
    }
  }
  function beeUpdate(dt, time) {
    const on = beesOn();
    for (let i = 0; i < NB; i++) {
      const m = bee.mode[i];
      bee.t[i] += dt;
      const h = hives[bee.hive[i]];
      const s = bee.seed[i];
      if (m === 0) {
        if (on && bee.t[i] > (isGuard(i) ? 0.5 : 1 + (i % PER) * 1.3)) {
          if (isGuard(i)) {
            bee.mode[i] = 1;
            bee.t[i] = 0;
          } else {
            const f = flowers[Math.floor(rng.next() * flowers.length)];
            bee.mode[i] = 2;
            bee.x[i] = h.x;
            bee.y[i] = h.y;
            bee.z[i] = h.z;
            fly(i, f.x, f.y, f.z, rng.float(1.5, 2.3));
          }
        }
      } else if (m === 1) {
        // buzzing about the hive door
        const tt = time + s;
        bee.x[i] = h.x + Math.sin(tt * 1.9) * 0.32 + Math.sin(tt * 7.3) * 0.05;
        bee.z[i] = h.z + Math.cos(tt * 1.5 + s) * 0.28 + Math.cos(tt * 6.1) * 0.05;
        bee.y[i] = h.y + 0.12 + Math.sin(tt * 2.6) * 0.12 + Math.sin(tt * 9.1) * 0.03;
        if (!on) {
          bee.mode[i] = 0;
          bee.t[i] = 0;
        }
      } else if (m === 2 || m === 4) {
        const u = clamp(bee.t[i] / bee.dur[i]);
        const a = 1 - u;
        const wig = Math.sin(u * 24 + s) * 0.06;
        bee.x[i] = a * a * bee.ax[i] + 2 * a * u * bee.cx[i] + u * u * bee.bx[i] + wig;
        bee.y[i] = a * a * bee.ay[i] + 2 * a * u * bee.cy[i] + u * u * bee.by[i] + Math.sin(u * 17 + s) * 0.04;
        bee.z[i] = a * a * bee.az[i] + 2 * a * u * bee.cz[i] + u * u * bee.bz[i] - wig;
        if (u >= 1) {
          if (m === 2) {
            bee.mode[i] = 3;
            bee.t[i] = 0;
            bee.dur[i] = rng.float(2, 6);
          } else {
            bee.mode[i] = 0;
            bee.t[i] = 0;
          }
        }
      } else if (m === 3) {
        const tt = time * 1.0 + s;
        bee.x[i] = bee.bx[i] + Math.sin(tt * 3.1) * 0.06;
        bee.z[i] = bee.bz[i] + Math.cos(tt * 2.7) * 0.06;
        bee.y[i] = bee.by[i] + Math.sin(tt * 4.3) * 0.04;
        if (bee.t[i] > bee.dur[i] || !on) {
          if (on && rng.next() < 0.45) {
            // hop to a neighbouring flower
            const f = flowers[Math.floor(rng.next() * flowers.length)];
            const nx = bee.x[i] + clamp(f.x - bee.x[i], -2, 2), nz = bee.z[i] + clamp(f.z - bee.z[i], -2, 2);
            fly(i, nx, height(nx, nz) + 0.4, nz, 1.2);
            bee.mode[i] = 2;
          } else {
            fly(i, h.x, h.y, h.z, rng.float(1.6, 2.4));
            bee.mode[i] = 4;
          }
        }
      }
    }
  }
  function beeDraw(time) {
    for (let i = 0; i < NB; i++) {
      if (bee.mode[i] === 0) continue;
      // a bee is a pixel: amber, now and then its dark stripe catches the eye
      const dark = bee.dark[i] ^ (Math.sin(time * 7 + bee.seed[i] * 5) > 0.75 ? 1 : 0);
      dots.add(bee.x[i], bee.y[i], bee.z[i], 1, 0, dark ? cBeeDark : cBee);
    }
  }
  const beeZone = world.addZone({ kind: 'bees', pos: new THREE.Vector3(S.apiary.x, height(S.apiary.x, S.apiary.z) + 0.5, S.apiary.z), r: 9, gain: 1 });

  // ------------------------------------------------------------------ butterflies
  const bfColors = ['#fbf8ee', '#ffe259', '#ff9d33', '#95c6ff', '#fbf8ee', '#ebc7ff', '#ffe259'].map(lin);
  const bfHomes = [];
  const near = [[S.apiary.x + 4, S.apiary.z + 5, 3], [S.lavender.x, S.lavender.z, 3], [S.garden.x, S.garden.z, 2], [S.sheep.x, S.sheep.z, 3], [S.yard.x + 3, S.yard.z + 9, 1], [S.picnic.x, S.picnic.z + 2, 1]];
  for (const [cx, cz, n] of near) {
    for (let k = 0, tries = 0; k < n && tries < 300; tries++) {
      const a = rng.next() * TAU, r = rng.float(0, 7);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (L.waterDepthAt(x, z) > 0.01 || L.edgeDist(x, z) < 3) continue;
      if (tries < 200 && L.zones.flowers(x, z) < 0.35 && !(Math.abs(cx - S.lavender.x) < 1 || Math.abs(cx - S.garden.x) < 1)) continue;
      // in the open: not under a canopy and not hidden behind one from the usual view
      if (tries < 260 && (K.view.hidden(x, height(x, z), z, 0.8) || K.view.trees.some((t) => Math.hypot(t.x - x, t.z - z) < (t.r || 3) + 2.5))) continue;
      bfHomes.push({ x, z });
      k++;
    }
  }
  const bfs = bfHomes.map((h, i) => ({
    hx: h.x, hz: h.z,
    x: h.x, y: 0, z: h.z,
    seed: rng.float(0, 100),
    col: bfColors[i % bfColors.length],
    land: 0, // >0 while sitting on a flower
    next: rng.float(4, 12),
    lx: 0, lz: 0, ly: 0,
    speed: rng.float(0.8, 1.2),
  }));
  const bfOn = () => (cond.spring || cond.summer) && cond.day > 0.85 && cond.fair > 0.6;
  function bfUpdate(dt, time) {
    for (const b of bfs) {
      const t = time * 0.32 * b.speed + b.seed;
      if (b.land > 0) {
        b.land -= dt;
        continue;
      }
      b.x = b.hx + Math.sin(t * 0.9) * 2.4 + Math.sin(t * 2.3 + 1) * 0.7;
      b.z = b.hz + Math.cos(t * 0.7 + 2) * 2.0 + Math.cos(t * 2.9) * 0.6;
      b.y = height(b.x, b.z) + 0.55 + Math.sin(t * 1.7) * 0.3 + Math.sin(time * 9 + b.seed) * 0.04;
      b.next -= dt;
      if (b.next < 0) {
        b.next = rng.float(8, 18);
        b.land = rng.float(2.5, 6);
        b.y = height(b.x, b.z) + 0.3;
        // keep the flight path continuous after landing: shift the phase so it resumes here
        b.seed -= b.land * 0.32 * b.speed;
      }
    }
  }
  // pixel sprites (x right, y up, colour: 0 wing, 1 body)
  const BF = {
    open: [-2, 0, 0, -2, 1, 0, -1, 0, 0, -1, 1, 0, 1, 0, 0, 1, 1, 0, 2, 0, 0, 2, 1, 0, 0, 0, 1, 0, 1, 1],
    half: [-1, 1, 0, -1, 2, 0, 1, 1, 0, 1, 2, 0, 0, 0, 1, 0, 1, 1],
    shut: [0, 0, 1, 0, 1, 0, 0, 2, 0],
    openS: [-1, 0, 0, 1, 0, 0, 0, 0, 1],
    shutS: [0, 0, 0, 0, 1, 0],
  };
  const cBody = lin('#3a2a24');
  const bfCols = bfColors.map((c) => [c, cBody]);
  function bfDraw(time) {
    const small = rig.ppu < 15;
    for (let i = 0; i < bfs.length; i++) {
      const b = bfs[i];
      // wing beat: mostly open, a quick half / shut flick; slow and showy when sitting on a flower
      let st;
      if (b.land > 0) st = Math.sin(time * 1.6 + b.seed) > -0.4 ? 0 : 2;
      else st = [0, 0, 1, 2, 1][Math.floor(((time * 9 + b.seed) % 1) * 5)];
      const pts = small ? (st === 2 ? BF.shutS : BF.openS) : st === 0 ? BF.open : st === 1 ? BF.half : BF.shut;
      dots.sprite(b.x, b.y, b.z, pts, bfCols[i % bfCols.length], rig);
      // a speck of shadow on the grass below shows it is flying
    }
  }

  // ------------------------------------------------------------------ dragonflies
  const P = L.POND;
  const cr = Math.cos(P.rot), sr = Math.sin(P.rot);
  const pondPoint = () => {
    for (let i = 0; i < 20; i++) {
      const a = rng.next() * TAU, r = rng.float(0.55, 0.92);
      const u = Math.cos(a) * P.rx * r, v = Math.sin(a) * P.rz * r;
      const x = P.x + u * cr - v * sr, z = P.z + u * sr + v * cr;
      if (Math.abs(z - 8.8) < 1.4 && x < 4.6) continue; // the dock
      if (L.pondDist(x, z) < 0.98) return [x, z];
    }
    return [P.x, P.z];
  };
  const dfs = [0, 1, 2, 3].map((i) => {
    const [x, z] = pondPoint();
    return { x, z, y: P.level + 0.5, ax: x, az: z, ay: P.level + 0.5, bx: x, bz: z, by: P.level + 0.5, t: rng.next() * 2, dur: 1, dart: false, seed: rng.float(0, 9), col: lin(i % 2 ? '#2f74b4' : '#2c8b82') };
  });
  const cWing = lin('#cfe2ee');
  const dfOn = () => cond.summer && cond.day > 0.8 && cond.fair > 0.6;
  function dfUpdate(dt, time) {
    for (const d of dfs) {
      d.t += dt;
      if (d.t > d.dur) {
        d.t = 0;
        d.ax = d.x;
        d.ay = d.y;
        d.az = d.z;
        if (d.dart) {
          d.dart = false;
          d.dur = rng.float(1.2, 3.5);
          d.bx = d.x;
          d.by = d.y;
          d.bz = d.z;
        } else {
          d.dart = true;
          const [x, z] = rng.next() < 0.5 ? pondPoint() : [d.x + rng.float(-2.5, 2.5), d.z + rng.float(-2.5, 2.5)];
          const ok = L.pondDist(x, z) < 1.05;
          d.bx = ok ? x : d.x;
          d.bz = ok ? z : d.z;
          d.by = P.level + rng.float(0.3, 0.85);
          d.dur = rng.float(0.35, 0.6);
        }
      }
      const u = d.dart ? smooth(d.t / d.dur) : 1;
      d.x = lerp(d.ax, d.bx, u) + (d.dart ? 0 : Math.sin(time * 3 + d.seed) * 0.02);
      d.z = lerp(d.az, d.bz, u) + (d.dart ? 0 : Math.cos(time * 2.6 + d.seed) * 0.02);
      d.y = lerp(d.ay, d.by, u) + (d.dart ? 0 : Math.sin(time * 4.5 + d.seed) * 0.025);
    }
  }
  // dragonfly sprites: a long body (head dark, tail coloured) with pale wings either side
  const cHead = lin('#1d2a2e');
  const DF = {
    h: [1, 0, 2, 0, 0, 1, -1, 0, 1, -2, 0, 1, -3, 0, 1, 0, 1, 0, 1, 1, 0, 0, -1, 0, 1, -1, 0],
    v: [0, 1, 2, 0, 0, 1, 0, -1, 1, 0, -2, 1, -1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0],
    hNo: [1, 0, 2, 0, 0, 1, -1, 0, 1, -2, 0, 1, -3, 0, 1],
    vNo: [0, 1, 2, 0, 0, 1, 0, -1, 1, 0, -2, 1],
    tiny: [0, 0, 1, 1, 0, 1],
  };
  const flip = (a) => a.map((v, i) => (i % 3 === 0 ? -v : v));
  const DFm = { h: flip(DF.h), hNo: flip(DF.hNo) };
  const vflip = (a) => a.map((v, i) => (i % 3 === 1 ? -v : v));
  const DFv = { v: vflip(DF.v), vNo: vflip(DF.vNo) };
  function dfDraw(time) {
    for (const d of dfs) {
      const cols = d.cols || (d.cols = [cWing, d.col, cHead]);
      if (rig.ppu < 14) {
        dots.sprite(d.x, d.y, d.z, DF.tiny, cols, rig);
        continue;
      }
      // which way it points on screen (from its last dart)
      const hx = d.bx - d.ax, hz = d.bz - d.az;
      const sx = hx * rig.right.x + hz * rig.right.z, sy = hx * rig.up.x + hz * rig.up.z;
      const wings = Math.sin(time * 40 + d.seed) > -0.5;
      let pts;
      if (Math.abs(sx) >= Math.abs(sy)) pts = sx >= 0 ? (wings ? DF.h : DF.hNo) : wings ? DFm.h : DFm.hNo;
      else pts = sy >= 0 ? (wings ? DF.v : DF.vNo) : wings ? DFv.v : DFv.vNo;
      dots.sprite(d.x, d.y, d.z, pts, cols, rig);
    }
  }

  // ------------------------------------------------------------------ fireflies
  const ffHomes = [];
  const addHomes = (n, test, sample) => {
    for (let i = 0, k = 0; i < 4000 && k < n; i++) {
      const [x, z] = sample();
      if (L.edgeDist(x, z) < 2 || L.waterDepthAt(x, z) > 0.01) continue;
      if (!test(x, z)) continue;
      if (ffHomes.some((h) => Math.hypot(h.x - x, h.z - z) < 1.6)) continue;
      ffHomes.push({ x, z });
      k++;
    }
  };
  // round the pond
  addHomes(22, (x, z) => { const e = L.pondDist(x, z); return e > 1.04 && e < 1.5; }, () => {
    const a = rng.next() * TAU, r = rng.float(1.04, 1.5);
    return [P.x + Math.cos(a) * P.rx * r * cr - Math.sin(a) * P.rz * r * sr, P.z + Math.cos(a) * P.rx * r * sr + Math.sin(a) * P.rz * r * cr];
  });
  // the meadows (long grass)
  addHomes(26, (x, z) => L.zones.meadow(x, z) > 0.55 && L.height(x, z) < 9, () => [rng.float(-60, 60), rng.float(-20, 55)]);
  // the woods' edges
  addHomes(26, (x, z) => { const w = L.zones.woods(x, z); return w > 0.08 && w < 0.5; }, () => [rng.float(-65, 20), rng.float(-10, 58)]);
  const NF = ffHomes.length;
  const ffp = new Particles({ capacity: Math.max(1, NF), lit: 0, name: 'life:fireflies' });
  const uHalo = { value: 1 };
  ffp.points.material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FF_VERT,
    fragmentShader: FF_FRAG,
    uniforms: { uPass: K.U.uPass, uPixOrigin: K.U.uPixOrigin, uPalette: K.U.uPalette, uRampFF: { value: ramp('life.firefly') }, uHalo },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  ffp.points.renderOrder = 10;
  scene.add(ffp.points);
  const ff = ffHomes.map((h) => ({
    hx: h.x, hz: h.z, gy: height(h.x, h.z),
    seed: rng.float(0, 100),
    period: rng.float(3.4, 7.0),
    on: rng.float(1.3, 2.8),
    off: rng.float(0, 10),
    x: h.x, y: 0, z: h.z, b: 0,
  }));
  let ffLevel = 0; // 0 none .. 1 full night
  const ffGoal = () => ((cond.spring || cond.summer) && cond.rain < 0.4 && cond.snowing < 0.4 ? clamp(Math.max(smooth((cond.hour - 20.2) / 0.8), smooth((4.9 - cond.hour) / 0.8))) : 0);
  function ffUpdate(dt, time) {
    const g = ffGoal();
    ffLevel = cond.jump ? g : ffLevel + (g - ffLevel) * Math.min(1, dt * 0.5);
    const p = ffp;
    let n = 0;
    if (ffLevel > 0.01) {
      // round B (Nov 6): small soft dots. A 2 x 2 pale core in a dim olive-lime checker halo up close (about
      // 9 px at the play zoom, like the reference's), a plain core below ppu 8, and only a third of them
      // below ppu 6 (the whole-island view), so the meadow isn't dotted with lanterns.
      const ppu = rig.ppu;
      const size = ppu >= 16 ? 10 : ppu >= 10 ? 8 : ppu >= 8 ? 6 : 1; // halo diameter in art pixels
      const thin = ppu < 6;
      const gk = ppu >= 8 ? 0.55 : 0.22; // glow into the composite's rings: a small ring up close, next to none far out
      for (let i = 0; i < ff.length; i++) {
        const f = ff[i];
        if (thin && i % 3) continue;
        const t = time + f.seed;
        f.x = f.hx + wob(t * 0.11, f.seed) * 2.2;
        f.z = f.hz + wob(t * 0.1, f.seed + 4) * 2.2;
        f.y = height(f.x, f.z) + 0.55 + 0.45 * wob(t * 0.13, f.seed + 9) + Math.sin(t * 1.3) * 0.08;
        const u = (time + f.off) % f.period;
        f.b = smooth(u / 0.35) * (1 - smooth((u - f.on) / 0.45));
        // a faint glimmer between blinks so they never fully vanish
        const b = Math.max(f.b, 0.06) * ffLevel;
        p.x[n] = f.x;
        p.y[n] = f.y;
        p.z[n] = f.z;
        p.size[n] = size;
        p.glow[n] = b;
        p.shape[n] = gk;
        p.r[n] = 1;
        p.g[n] = 1;
        p.b[n] = 1;
        n++;
      }
    }
    p.count = n;
    p.flush();
    uHalo.value = 1;
  }

  // ------------------------------------------------------------------ wiring
  let lastSnap = -1;
  return {
    update(dt, time) {
      if (cond.jump && lastSnap !== time) {
        lastSnap = time;
        beeSnap();
      }
      beeUpdate(dt, time);
      if (bfOn()) bfUpdate(dt, time);
      if (dfOn()) dfUpdate(dt, time);
      ffUpdate(dt, time);
      beeZone.gain = beesOn() ? 1 : 0;
    },
    draw(time) {
      dots.begin();
      beeDraw(time);
      if (bfOn()) bfDraw(time);
      if (dfOn()) dfDraw(time);
      dots.end();
    },
    anchors: {
      hives,
      get bees() { return beesOn(); },
      butterflies: bfs,
      dragonflies: dfs,
      fireflies: ff,
      get fireflyLevel() { return ffLevel; },
    },
  };
}
