import * as THREE from 'three';
import { instances } from '../../engine/geo.js';
import { Rng, vnoise, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';
import { STEPPING } from './terrain-surface.js';

// Paths: stepping stones on the yard paths (big flat two-tone slabs flush with the grass),
// stone stairs where the mountain trail (and the odd steep dirt path) climbs, flat stones set into
// the trail, and faint wheel ruts down the main dirt path.

const TAU = Math.PI * 2;

/** walk a polyline: returns a sampler s -> { x, z, dx, dz } and the length */
export function polySampler(pts) {
  const seg = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    seg.push({ a: pts[i], b: pts[i + 1], l, s0: acc });
    acc += l;
  }
  const at = (s) => {
    s = clamp(s, 0, acc);
    let k = seg.length - 1;
    for (let i = 0; i < seg.length; i++) if (s <= seg[i].s0 + seg[i].l) { k = i; break; }
    const g = seg[k];
    const t = g.l > 0 ? (s - g.s0) / g.l : 0;
    const dx = (g.b[0] - g.a[0]) / g.l, dz = (g.b[1] - g.a[1]) / g.l;
    // smooth the direction across corners
    let tx = dx, tz = dz;
    const blend = 0.8;
    if (k > 0 && s - g.s0 < blend) {
      const p = seg[k - 1];
      const u = 0.5 + 0.5 * ((s - g.s0) / blend);
      tx = lerp((p.b[0] - p.a[0]) / p.l, dx, u);
      tz = lerp((p.b[1] - p.a[1]) / p.l, dz, u);
    } else if (k < seg.length - 1 && g.s0 + g.l - s < blend) {
      const q = seg[k + 1];
      const u = 0.5 - 0.5 * ((g.s0 + g.l - s) / blend);
      tx = lerp(dx, (q.b[0] - q.a[0]) / q.l, u);
      tz = lerp(dz, (q.b[1] - q.a[1]) / q.l, u);
    }
    const tl = Math.hypot(tx, tz) || 1;
    return { x: g.a[0] + (g.b[0] - g.a[0]) * t, z: g.a[1] + (g.b[1] - g.a[1]) * t, dx: tx / tl, dz: tz / tl };
  };
  return { at, length: acc };
}

// ---- shapes ---------------------------------------------------------------------------------------

/**
 * A stepping stone: a big flat slab flush with the grass (top 4 cm proud), a blocky 8-sided outline, no bevel
 * or rim. Two flat tones: the half towards the west-north-west (where the light sits in the default view) on the
 * warm ramp, the rest on ramp2 (sage), split along the fan edges so the line is crisp. Units: plan radius ~1
 * (scaled per stone), y in metres.
 */
function stepStoneGeo(seed) {
  const rng = new Rng(seed);
  const n = 8;
  const rad = [];
  const ang = [];
  for (let i = 0; i < n; i++) {
    ang.push(((i + rng.float(-0.22, 0.22)) / n) * TAU);
    rad.push(1 + (vnoise(Math.cos((i / n) * TAU) * 1.4 + seed, Math.sin((i / n) * TAU) * 1.4, 601) - 0.5) * 0.34 + rng.float(-0.05, 0.05));
  }
  const ring = (k, y) => rad.map((r, i) => [Math.cos(ang[i]) * r * k, y, Math.sin(ang[i]) * r * k]);
  const top = [rng.float(-0.08, 0.08), 0.06, rng.float(-0.08, 0.08)];
  const r1 = ring(1.0, 0.06);
  const r2 = ring(1.02, 0.03);
  const r3 = ring(1.04, -0.08);
  // which fan triangles are warm: the side facing (-0.94, -0.34) +- some, 35-60% of the stone
  const wa = Math.atan2(-0.34, -0.94) + rng.float(-0.6, 0.6);
  const wx = Math.cos(wa), wz = Math.sin(wa);
  const off = rng.float(-0.3, 0.15);
  const p = [], c = [];
  const push = (v, blend) => { p.push(...v); c.push(0.5, blend, 0); };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const mx = (r1[i][0] + r1[j][0]) / 2, mz = (r1[i][2] + r1[j][2]) / 2;
    const cool = (mx * wx + mz * wz) / Math.hypot(mx, mz) > off ? 0 : 1;
    push(top, cool); push(r1[j], cool); push(r1[i], cool);
    for (const [A, B] of [[r1, r2], [r2, r3]]) {
      push(A[i], cool); push(A[j], cool); push(B[i], cool);
      push(A[j], cool); push(B[j], cool); push(B[i], cool);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

/** a stair stone: a chunky block, top at y 0, front (riser) towards +z, chamfered top edges */
function stairGeo(seed) {
  const rng = new Rng(seed);
  const j = () => rng.float(-0.03, 0.03);
  const ch = 0.09;
  // corners: top inner ring (chamfered), top outer ring, bottom
  const P = (x, y, z) => [x + j(), y + (y > -0.05 ? j() * 0.5 : 0), z + j()];
  const T = [P(-0.5 + ch, 0, -0.5 + ch), P(0.5 - ch, 0, -0.5 + ch), P(0.5 - ch, 0, 0.5 - ch), P(-0.5 + ch, 0, 0.5 - ch)];
  const E = [P(-0.5, -ch, -0.5), P(0.5, -ch, -0.5), P(0.5, -ch, 0.5), P(-0.5, -ch, 0.5)];
  const Bt = [P(-0.5, -1, -0.5), P(0.5, -1, -0.5), P(0.5, -1, 0.5), P(-0.5, -1, 0.5)];
  const p = [];
  const quad = (a, b, c, d) => p.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad(T[0], T[3], T[2], T[1]); // top
  for (let i = 0; i < 4; i++) {
    const k = (i + 1) % 4;
    quad(T[i], T[k], E[k], E[i]); // chamfer
    quad(E[i], E[k], Bt[k], Bt[i]); // side
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  // the chamfer and sides are the dark rim, the top a little lighter
  const c = new Float32Array(p.length);
  const n = g.attributes.normal;
  for (let v = 0; v < p.length / 3; v++) c[v * 3] = 0.5 + (n.getY(v) > 0.9 ? 0.03 : -0.04);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

export function pathShapes() {
  return {
    step: [1, 2, 3, 4, 5, 6].map((k) => stepStoneGeo(k * 13)),
    stair: [1, 2, 3].map((k) => stairGeo(k * 7)),
  };
}

// ---- planning -------------------------------------------------------------------------------------

/**
 * Plan stepping stones, stairs, trail stones and ruts.
 * Returns { step: items, stair: items, trailStones: items, ruts: [[{x, z}...]...], stairs: [step boxes] }
 */
export function planPaths(occ, seed = 77) {
  const rng = new Rng(seed);
  const out = { step: [], stair: [], trailStones: [], ruts: [], stairs: [] };

  // -- stepping stones: one file with grass gaps on every path, like the reference (round C: the main path's
  //    double file and the branches made a patio of about 40 slabs in front of the cabin). A tidy row with a slight
  //    wobble, big flat slabs (about 15-17 x 8 art px at ppu 12) with about 0.25-0.4 m of grass between them; where
  //    paths meet, a stone keeps that gap to every stone of the other paths, so a junction stays a file
  for (const [name, a, b] of STEPPING) {
    const p = L.PATHS.find((q) => q.name === name);
    const sp = polySampler(p.pts);
    const end = Math.min(b, sp.length - 0.4);
    const wide = p.w >= 1.0;
    let k = 0;
    for (let s = a + 0.2; s < end; s += wide ? rng.float(1.64, 1.74) : rng.float(1.56, 1.66)) {
      const qq = sp.at(s);
      const nx = -qq.dz, nz = qq.dx;
      const off = (k % 2 ? -1 : 1) * (wide ? rng.float(0.05, 0.11) : rng.float(0.03, 0.08));
      const x = qq.x + nx * off, z = qq.z + nz * off;
      const r = rng.float(0.62, 0.72) * (wide ? 1.0 : 0.92);
      k++;
      if (out.step.some((o) => o.path !== name && Math.hypot(o.x - x, o.z - z) < o.r + r + 0.2)) continue;
      if (L.waterDepthAt(x, z) > 0) continue;
      // laid square to the path, a little off line
      const ry = Math.atan2(qq.dx, qq.dz) + rng.float(-0.15, 0.15);
      const it = { x, y: 0, z, r, ry, s: [r * rng.float(1.0, 1.1), 1, r * rng.float(0.95, 1.05)], light: rng.float(-0.04, 0.04), shape: rng.int(0, 5), path: name };
      out.step.push(it);
    }
  }

  // -- stairs: wherever a path climbs steeply
  const stairPaths = L.PATHS.map((p) => ({ p, min: p.kind === 'trail' ? 22 : 27 }));
  for (const { p, min } of stairPaths) {
    const sp = polySampler(p.pts);
    const ds = 0.05;
    const H = [];
    for (let s = 0; s <= sp.length; s += ds) {
      const q = sp.at(s);
      H.push(L.height(q.x, q.z));
    }
    const grade = (i) => {
      const a = Math.max(0, i - 12), b = Math.min(H.length - 1, i + 12);
      return (Math.atan2(Math.abs(H[b] - H[a]), (b - a) * ds) * 180) / Math.PI;
    };
    // steep runs
    let i = 0;
    while (i < H.length) {
      if (grade(i) < min) { i++; continue; }
      let j = i;
      while (j < H.length - 1 && grade(j) >= min - 4) j++;
      const s0 = Math.max(0, i * ds - 0.3), s1 = Math.min(sp.length, j * ds + 0.3);
      if (s1 - s0 > 0.9) buildRun(sp, H, ds, s0, s1, p, out, rng, occ);
      i = j + 1;
    }
  }
  finishStairs(out, rng);

  // -- flat stones set into the trail where there are no stairs
  {
    const p = L.PATHS.find((q) => q.name === 'trail');
    const sp = polySampler(p.pts);
    for (let s = 0.3; s < sp.length; s += rng.float(0.45, 0.8)) {
      const q = sp.at(s);
      const nx = -q.dz, nz = q.dx;
      const off = rng.float(-p.w * 0.7, p.w * 0.7);
      const x = q.x + nx * off, z = q.z + nz * off;
      if (L.waterDepthAt(x, z) > 0.01) continue;
      if (out.stairs.some((st) => Math.hypot(st.x - x, st.z - z) < st.hw + 0.4)) continue;
      const r = rng.float(0.12, 0.24);
      out.trailStones.push({ x, y: L.height(x, z) - r * 0.06, z, ry: rng.float(0, TAU), s: [r, r * 0.9, r * rng.float(0.7, 1)], light: rng.float(-0.06, 0.06), r, shape: rng.int(0, 2) });
    }
  }

  // -- wheel ruts down the main dirt path, beyond the stepping stones
  {
    const p = L.PATHS.find((q) => q.name === 'main');
    const sp = polySampler(p.pts);
    for (const side of [-1, 1]) {
      let run = [];
      for (let s = 20.5; s < sp.length - 1.5; s += 0.25) {
        const q = sp.at(s);
        const gap = vnoise(s * 0.22 + side * 7, 3, 611) - (vnoise(s * 1.6 + side * 3, 9, 615) < 0.45 ? 0.5 : 0);
        if (gap < 0.38) {
          if (run.length > 3) out.ruts.push(run);
          run = [];
          continue;
        }
        const off = side * (0.42 + (vnoise(s * 0.4, side * 5, 613) - 0.5) * 0.08);
        run.push({ x: q.x - q.dz * off, z: q.z + q.dx * off, dx: q.dx, dz: q.dz, w: 0.045 + 0.025 * smoothstep(0.36, 0.6, gap) });
      }
      if (run.length > 3) out.ruts.push(run);
    }
  }
  // the switchback hairpin's inside corner (round F; last, on its own random stream, so no other stone moves)
  fillHairpin(out, occ);
  return out;
}

/**
 * Round F: the summit switchback's hairpin. finishStairs trims the upper leg's treads where they overhang the lower
 * leg, and on the inside of the turn that left a pocket (about 0.25 x 0.2 m round -20.25, -48.9) where the landing
 * tread and the ground beside it sat 0.38-0.51 m under the upper leg's second tread: a walker cutting the corner 0.2-0.35 m
 * off the line climbed that in one step, at the cat's 0.38 m limit. Map the stand height round the hairpin on a 4 cm
 * grid and lay one small corner stone over every spot at the landing's level that sits more than 0.35 m under the
 * tread two risers up right beside it, at the height halfway between (26.72 m there, about 0.38 x 0.2 m), so the
 * inside of the turn climbs in risers like the flights round it. (Grading the ground could not do it: the height grid
 * is 0.5 m and the pocket 0.2 m, so lifting a grid point lifts the ground over the treads beside it.)
 */
function fillHairpin(out, occ) {
  const T = L.PATHS.find((p) => p.name === 'trail');
  const sec = (L.TRAIL_GRADES || []).find((g) => g.landing);
  if (!T || !sec || !out.stairs.length) return;
  const [cx, cz] = T.pts[Math.round((sec.landing[0] + sec.landing[1]) / 2)];
  const lp = [0, 0];
  // the tread holding a point (nearest centre, as stairSurface does for two) or null
  const treadAt = (x, z) => {
    let best = null, bd = Infinity;
    for (const st of out.stairs) {
      if (Math.abs(st.x - x) > st.r || Math.abs(st.z - z) > st.r) continue;
      treadLocal(st, x, z, lp);
      if (Math.abs(lp[0]) <= st.hw && Math.abs(lp[1]) <= st.hd) {
        const dd = lp[0] * lp[0] + lp[1] * lp[1];
        if (dd < bd) { bd = dd; best = st; }
      }
    }
    return best;
  };
  // the landing: the tread nearest the hairpin's apex; the pocket sits at its level beside the tread two risers up
  let land = null;
  for (const st of out.stairs) if (!land || Math.hypot(st.x - cx, st.z - cz) < Math.hypot(land.x - cx, land.z - cz)) land = st;
  const rh = land.rh;
  const surf = stairSurface(out.stairs);
  const d = 0.04, R = 1.6, n = Math.round((2 * R) / d) + 1;
  const H = new Float64Array(n * n), onT = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx - R + i * d, z = cz - R + j * d;
    const g = L.height(x, z), t = surf(x, z);
    H[j * n + i] = t !== null && t > g ? t : g;
    onT[j * n + i] = t !== null && t > g ? 1 : 0;
  }
  const cells = [];
  let high = null, lowT = Infinity;
  for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) {
    const h = H[j * n + i];
    if (h < land.y - 0.03 || h > land.y + rh * 0.8) continue;
    let hit = null;
    for (let b = -2; b <= 2 && !hit; b++) for (let a = -2; a <= 2 && !hit; a++) {
      const k = (j + b) * n + i + a;
      const dh = H[k] - h;
      if (!onT[k] || dh <= 0.35 || H[k] < land.y + rh * 1.6 || H[k] > land.y + rh * 2.4) continue;
      hit = treadAt(cx - R + (i + a) * d, cz - R + (j + b) * d);
    }
    if (!hit) continue;
    cells.push([cx - R + i * d, cz - R + j * d]);
    if (!high || hit.y > high.y) high = hit;
    // the lowest tread round the pocket (the lower leg's top can sit right beside it)
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
      const k = (j + b) * n + i + a;
      if (k >= 0 && k < n * n && onT[k]) lowT = Math.min(lowT, H[k]);
    }
  }
  if (!cells.length || !high) return;
  // one stone over the pocket, square to the high tread, a riser under it
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const [x, z] of cells) {
    treadLocal(high, x, z, lp);
    a0 = Math.min(a0, lp[0]); a1 = Math.max(a1, lp[0]); b0 = Math.min(b0, lp[1]); b1 = Math.max(b1, lp[1]);
  }
  const m = 0.03, la = (a0 + a1) / 2, lb = (b0 + b1) / 2;
  const c = Math.cos(high.ry), s = Math.sin(high.ry);
  const x = high.x + la * c + lb * s, z = high.z - la * s + lb * c;
  // halfway between the lowest tread beside the pocket and the high one, so every step round it is under 0.34 m
  const y = clamp((Math.min(lowT, land.y) + high.y) / 2, land.y + 0.05, high.y - 0.2);
  const hw = (a1 - a0) / 2 + m, hd = (b1 - b0) / 2 + m;
  if (hw > 0.6 || hd > 0.6) return; // a pocket, not a whole flank: never more than a small corner stone
  let lo = Infinity;
  for (const [px, pz] of cells) lo = Math.min(lo, L.height(px, pz));
  const hb = y - lo + 0.4;
  const rec = { x, z, y, ry: high.ry, hw, hd, r: Math.hypot(hw, hd), rh: high.rh, hb, corner: true };
  out.stairs.push(rec);
  if (occ) occ.add({ x, z, r: Math.max(hw, hd), kind: 'stair' });
  const rng = new Rng(4711);
  out.stair.push({ x, y: y + rng.float(-0.01, 0.01), z, ry: high.ry + rng.float(-0.05, 0.05), rz: 0, s: [hw * 2, hb, hd * 2], light: rng.float(-0.06, 0.04), shape: rng.int(0, 2) });
}

/** one flight of stairs between s0 and s1 along a path */
function buildRun(sp, H, ds, s0, s1, p, out, rng, occ) {
  const hAt = (s) => {
    const i = clamp(Math.round(s / ds), 0, H.length - 1);
    return H[i];
  };
  const up = hAt(s1) > hAt(s0) ? 1 : -1;
  const rise = Math.abs(hAt(s1) - hAt(s0));
  const n = Math.max(2, Math.round(rise / 0.26));
  const rh = rise / n;
  // walk along s and cut a new step every time the ground rises (or falls) one riser
  const lo = Math.min(hAt(s0), hAt(s1));
  const steps = [];
  let cur = null;
  for (let s = s0; s <= s1 + 1e-6; s += ds) {
    const h = hAt(s);
    const lvl = clamp(Math.ceil((h - lo) / rh - 0.02), 0, n);
    if (!cur || cur.lvl !== lvl) {
      if (cur) cur.s1 = s;
      cur = { lvl, s0: s, s1: s };
      steps.push(cur);
    }
  }
  if (cur) cur.s1 = s1;
  const width = p.w * 2 + 0.25;
  const run = [];
  for (const st of steps) {
    let a = st.s0, b = st.s1;
    if (b - a < 0.24) {
      const m = (a + b) / 2;
      a = m - 0.12;
      b = m + 0.12;
    }
    const m = (a + b) / 2;
    const q = sp.at(m);
    const top = lo + st.lvl * rh;
    if (L.waterDepthAt(q.x, q.z) > 0.05) continue;
    const depth = b - a + 0.06;
    // local +z (the riser) faces downhill
    const fx = q.dx * -up, fz = q.dz * -up;
    const ry = Math.atan2(fx, fz);
    const hb = top - Math.min(hAt(a), hAt(b), top - rh) + rh + 0.4;
    // the stones are laid later (finishStairs), once bends and hairpins have trimmed the tread
    const rec = { x: q.x, z: q.z, y: top, ry, hw: width / 2, hd: depth / 2, r: Math.hypot(width / 2, depth / 2), rh, hb, steep: rise / Math.max(1e-3, s1 - s0) > 0.9 };
    run.push(rec);
    out.stairs.push(rec);
    if (occ) occ.add({ x: q.x, z: q.z, r: Math.max(width, depth) * 0.55, kind: 'stair' });
  }
  // bends (round C): a turning flight opens wedge gaps at the outer edge between treads, and a walker 0.35 m off the
  // centreline dropped into them (0.4-0.6 m steps back up). Deepen each tread by the wedge its turn opens there.
  // (the first and last treads keep their depth: the neighbour's extension covers that wedge, and a deeper end
  // tread would only hang over the bank where the trail turns off the flight)
  for (let k = 1; k < run.length - 1; k++) {
    let turn = 0;
    for (const j of [k - 1, k + 1]) if (run[j]) turn = Math.max(turn, Math.abs(angDiff(run[k].ry, run[j].ry)));
    if (turn < 0.03) continue;
    run[k].hd += run[k].hw * turn * 0.6 + 0.02;
    run[k].r = Math.hypot(run[k].hw, run[k].hd);
  }
}

const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** a point (x, z) in a tread's frame (the same frame as its stones: local x across the flight, z along it) */
function treadLocal(st, x, z, out) {
  const c = Math.cos(st.ry), s = Math.sin(st.ry);
  out[0] = (x - st.x) * c - (z - st.z) * s;
  out[1] = (x - st.x) * s + (z - st.z) * c;
  return out;
}

/**
 * After every flight is planned (round C): where a tread overlaps another flight's tread two or more risers below
 * (the switchback hairpins and tight bends), trim its width on that side, so its stones no longer cover the lower
 * flight and no side edge steps 0.4-0.6 m. Then lay the stones (two or three per tread, a little off line) and the
 * odd loose stone beside a flight.
 */
function finishStairs(out, rng) {
  const S = out.stairs;
  const lp = [0, 0];
  for (const T of S) {
    const ext = [-T.hw, T.hw];
    const lo = [];
    for (const U of S) {
      if (U === T || T.y - U.y < T.rh * 1.45 || Math.hypot(U.x - T.x, U.z - T.z) > T.r + U.r) continue;
      // only treads beside this one (another leg or flight); the same flight's lower treads lie ahead or behind
      treadLocal(T, U.x, U.z, lp);
      if (Math.abs(lp[0]) < Math.abs(lp[1]) * 1.3) continue;
      lo.push(U);
    }
    if (!lo.length) continue;
    // columns across the tread that sit over a lower tread
    const n = Math.ceil((T.hw * 2) / 0.04);
    const blocked = new Uint8Array(n + 1);
    const c = Math.cos(T.ry), s = Math.sin(T.ry);
    for (let i = 0; i <= n; i++) {
      const lx = -T.hw + (i / n) * T.hw * 2;
      for (let j = -2; j <= 2 && !blocked[i]; j++) {
        const lz = (j / 2) * T.hd;
        // back to world (the inverse of treadLocal)
        const x = T.x + lx * c + lz * s, z = T.z - lx * s + lz * c;
        for (const U of lo) {
          treadLocal(U, x, z, lp);
          if (Math.abs(lp[0]) <= U.hw + 0.05 && Math.abs(lp[1]) <= U.hd + 0.05) { blocked[i] = 1; break; }
        }
      }
    }
    if (!blocked.some((v) => v)) continue;
    // keep the free stretch that holds the centreline (or the widest one)
    let best = null;
    for (let i = 0; i <= n; ) {
      if (blocked[i]) { i++; continue; }
      let j = i;
      while (j < n && !blocked[j + 1]) j++;
      const a = -T.hw + (i / n) * T.hw * 2, b = -T.hw + (j / n) * T.hw * 2;
      const holds = a <= 0 && b >= 0;
      if (!best || (holds && !best.holds) || (holds === best.holds && b - a > best.b - best.a)) best = { a, b, holds };
      i = j + 1;
    }
    if (!best || best.b - best.a < 0.45) { T.drop = true; continue; }
    ext[0] = best.a + 0.03;
    ext[1] = best.b - 0.03;
    const mid = (ext[0] + ext[1]) / 2;
    T.cut = { mid, hw: (ext[1] - ext[0]) / 2 };
  }
  for (const T of S) {
    if (!T.cut) continue;
    const c = Math.cos(T.ry), s = Math.sin(T.ry);
    T.x += T.cut.mid * c;
    T.z -= T.cut.mid * s;
    T.hw = T.cut.hw;
    T.r = Math.hypot(T.hw, T.hd);
  }
  for (let i = S.length - 1; i >= 0; i--) if (S[i].drop) S.splice(i, 1);

  // stones
  for (const T of S) {
    const width = T.hw * 2, depth = T.hd * 2;
    const c = Math.cos(T.ry), s = Math.sin(T.ry);
    const ax = c, az = -s; // the stones' local x (across the flight) in world
    const fx = s, fz = c; // local z (along the flight)
    const r0 = rng.next();
    const parts = width > 1.3 && r0 < 0.35 ? [[-0.25, 0.5], [0.25, 0.5]] : width > 1.3 && r0 < 0.55 ? [[-0.34, 0.33], [0, 0.34], [0.34, 0.33]] : [[0, 1]];
    const lateral = rng.float(-0.1, 0.1) * Math.min(1, width / 1.6);
    for (const [o, wk] of parts) {
      const off = o * width + lateral;
      const al = rng.float(-0.03, 0.03);
      out.stair.push({
        x: T.x + ax * off + fx * al, y: T.y + rng.float(-0.025, 0.02), z: T.z + az * off + fz * al, ry: T.ry + rng.float(-0.09, 0.09),
        rz: rng.float(-0.03, 0.03), s: [(width * wk - (parts.length > 1 ? 0.04 : 0)) * rng.float(0.88, 1.0), T.hb, depth * rng.float(0.92, 1.05)], light: rng.float(-0.08, 0.06), shape: rng.int(0, 2),
      });
    }
    // a stone beside the flight now and then (never on another tread)
    if (rng.chance(T.steep ? 0.6 : 0.3)) {
      const off = (T.hw + rng.float(0.1, 0.3)) * (rng.chance(0.5) ? 1 : -1);
      const x = T.x + ax * off, z = T.z + az * off;
      const sc = [0.22, 0.2, 0.2].map((v) => v * rng.float(0.8, 1.5));
      const ry = rng.float(0, TAU), light = rng.float(-0.05, 0.05), shape = rng.int(0, 2);
      if (!S.some((U) => U !== T && treadLocal(U, x, z, lp) && Math.abs(lp[0]) <= U.hw + 0.25 && Math.abs(lp[1]) <= U.hd + 0.25)) {
        out.trailStones.push({ x, y: L.height(x, z) - 0.05, z, ry, s: sc, light, r: 0.25, shape, side: true });
      }
    }
  }
}

/** walkable surface for the stair treads: fn(x, z) -> tread height or null */
export function stairSurface(stairs) {
  const cell = 2;
  const hold = new Float64Array(8); // heights of the treads holding a point (reused, see below)
  const map = new Map();
  const key = (i, j) => i * 92821 + j;
  for (const st of stairs) {
    const i0 = Math.floor((st.x - st.r) / cell), i1 = Math.floor((st.x + st.r) / cell);
    const j0 = Math.floor((st.z - st.r) / cell), j1 = Math.floor((st.z + st.r) / cell);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = key(i, j);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(st);
    }
  }
  return (x, z) => {
    const list = map.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (!list) return null;
    // where two flights overlap at a bend (the switchback hairpins), stand on the tread whose centre is nearest:
    // the highest one there can sit two or three risers above the approach, a step too tall to walk up (judge, Nov 6)
    // (round C: the tread frame now matches the stones'; it was mirrored, so on diagonal flights the walkable box
    // lay along the path and a walker 0.35 m off the centreline fell between treads)
    // Round E: on the inside of a turning flight three or more treads overlap, and the nearest centre could be the
    // tread two risers up (the trail's point-12 corner: a 0.38-0.39 m step at 0.45 m off the centreline, the cat's
    // limit). Where three or more treads hold the point, stand on the middle one by height, one riser at a time.
    let best = null, bd = Infinity, n = 0;
    for (const st of list) {
      const c = Math.cos(st.ry), s = Math.sin(st.ry);
      const lx = (x - st.x) * c - (z - st.z) * s;
      const lz = (x - st.x) * s + (z - st.z) * c;
      if (Math.abs(lx) <= st.hw && Math.abs(lz) <= st.hd) {
        if (n < hold.length) hold[n] = st.y;
        n++;
        const d = lx * lx + lz * lz;
        if (d < bd) { bd = d; best = st.y; }
      }
    }
    if (n >= 3 && n <= hold.length) {
      // insertion sort of the few heights (no allocation), then the middle one
      for (let i = 1; i < n; i++) {
        const v = hold[i];
        let j = i - 1;
        while (j >= 0 && hold[j] > v) { hold[j + 1] = hold[j]; j--; }
        hold[j + 1] = v;
      }
      return hold[(n - 1) >> 1];
    }
    return best;
  };
}

/** rut ribbons as one geometry (sits just above the drawn ground) */
export function rutGeometry(ruts, meshHeight) {
  const p = [];
  const nrm = [];
  for (const run of ruts) {
    for (let i = 0; i < run.length - 1; i++) {
      const A = run[i], B = run[i + 1];
      const pa = [A.x + A.dz * A.w, A.z - A.dx * A.w], pb = [A.x - A.dz * A.w, A.z + A.dx * A.w];
      const pc = [B.x + B.dz * B.w, B.z - B.dx * B.w], pd = [B.x - B.dz * B.w, B.z + B.dx * B.w];
      const y = (q) => meshHeight(q[0], q[1]) + 0.016;
      const v = [[pa[0], y(pa), pa[1]], [pb[0], y(pb), pb[1]], [pc[0], y(pc), pc[1]], [pd[0], y(pd), pd[1]]];
      p.push(...v[0], ...v[1], ...v[2], ...v[1], ...v[3], ...v[2]);
      for (let k = 0; k < 6; k++) nrm.push(0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

export function buildPathMeshes(plan, shapes, M, meshHeight) {
  const g = new THREE.Group();
  g.name = 'terrain:paths';
  // stepping stones sit on the drawn ground, tilted with it
  for (const it of plan.step) {
    const h = meshHeight(it.x, it.z);
    it.y = h - 0.025;
    const n = L.normalAt(it.x, it.z, 0.3);
    it.rx = Math.atan2(n[2], n[1]) * 0.8;
    it.rz = -Math.atan2(n[0], n[1]) * 0.8;
  }
  for (let i = 0; i < shapes.step.length; i++) {
    const items = plan.step.filter((it) => it.shape % shapes.step.length === i);
    if (items.length) g.add(instances(shapes.step[i], M.step, items, { name: `terrain:stepStone${i}`, castShadow: false }));
  }
  for (let i = 0; i < shapes.stair.length; i++) {
    const items = plan.stair.filter((it) => it.shape % shapes.stair.length === i);
    if (items.length) g.add(instances(shapes.stair[i], M.stair, items, { name: `terrain:stair${i}` }));
  }
  if (plan.ruts.length) {
    const m = new THREE.Mesh(rutGeometry(plan.ruts, meshHeight), M.rut);
    m.name = 'terrain:ruts';
    g.add(m);
  }
  return g;
}
