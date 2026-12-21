import * as THREE from 'three';

// Locomotion for the player characters: eased velocity from an input direction, collision through
// world.move(), feet on world.standHeight() (porch, dock, bridge, fence tops...), steps up and down,
// falls off edges, slower wading in shallow water, and pre-planned jump arcs (the cat).

const GRAVITY = 14;
const RAIL_SNAP = [0.03, -0.03, 0.06, -0.06, 0.09, -0.09, 0.12, -0.12];
const STONE_REACH = 0.36; // the stepping stones are 0.29-0.35 m across the top (props-water.js), centre to edge
const TAU = Math.PI * 2;
export const wrapAngle = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

function insideCollider(c, x, z, m) {
  if (c.r !== undefined) return Math.hypot(x - c.x, z - c.z) < c.r + m;
  const cs = Math.cos(-(c.ry || 0));
  const sn = Math.sin(-(c.ry || 0));
  const lx = (x - c.x) * cs - (z - c.z) * sn;
  const lz = (x - c.x) * sn + (z - c.z) * cs;
  return Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m;
}

export class Mover {
  constructor(ctx, opts = {}) {
    this.world = ctx.world;
    this.L = ctx.layout;
    Object.assign(this, {
      kind: 'farmer',
      radius: 0.24,
      walk: 1.5,
      run: 3.2,
      accel: 9,
      turnRate: 11,
      maxStep: 0.5, // tallest step taken by walking
      maxWade: 0.4, // deepest water it walks into (world.walkable stops at 0.35 anyway)
      wadeSlow: 1.4, // speed loss per metre of water depth
    }, opts);
    this.pos = new THREE.Vector3(); // feet (world); y is the smoothed visual height
    this.vel = new THREE.Vector3(); // horizontal velocity, m/s
    this.y = 0; // physical feet height
    this.vy = 0;
    this.facing = 0; // yaw: forward = (sin, 0, cos)
    this.turnVel = 0;
    this.speed = 0; // smoothed actual ground speed
    this.input = new THREE.Vector2(); // wanted direction on the ground (world x, z), length 0..1
    this.running = false;
    this.wade = 0; // water depth at the feet
    this.raised = false; // standing on a walkable thing above the ground
    this.air = null; // { plan } jump arc or { fall: true }
    this.airT = 0;
    this.lastLand = -1;
    this.events = []; // { type: 'jump' | 'land', ... } read and cleared by the owner
    this.frozen = 0; // seconds of no movement (gestures)
    this.perches = []; // surface fns on top of colliders (bench seats, crates): jumps may land on them
    this.rails = []; // the thin ones among them (fence and railing tops): walking on them keeps to the strip
    this.faceGoal = null; // yaw to turn to while standing (interactions)
    this.stones = []; // stepping stones [{ x, z }] (props): over deep water the crossing keeps to the stones
  }

  /**
   * would standing at (x, z) with the feet at height h put us in water deeper than we wade? Measured at the feet
   * (water level minus h), so it holds for every creature (the farmer's 0.4 m as well as the cat's 0.11 m), on
   * the ground and on anything sunk in the water, while decks and stones above the water stay fine. On the
   * stepping-stone crossing the walkable strip is wider than the stones, so over deep water we keep to them.
   */
  _tooDeep(x, z, h) {
    const lev = this.L.waterLevelAt?.(x, z);
    if (lev === null || lev === undefined) return false;
    if (lev - h > this.maxWade) return true;
    if (!this.stones.length || this.L.waterDepthAt(x, z) <= this.maxWade) return false;
    let crossing = false;
    for (const st of this.stones) {
      const d = Math.hypot(st.x - x, st.z - z);
      if (d < STONE_REACH) return false;
      if (d < 1.4) crossing = true;
    }
    return crossing;
  }

  place(x, z, yaw = this.facing) {
    this.pos.set(x, 0, z);
    this.y = this.world.standHeight(x, z);
    this.pos.y = this.y;
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.speed = 0;
    this.facing = yaw;
    this.air = null;
    this._updateWater();
  }

  get grounded() {
    return !this.air;
  }

  _updateWater() {
    const w = this.world;
    const x = this.pos.x, z = this.pos.z;
    this.raised = w.onSurface(x, z) && this.y > w.heightAt(x, z) + 0.12;
    this.wade = this.raised || w.onSurface(x, z) ? 0 : Math.max(0, this.L.waterDepthAt(x, z));
  }

  /** world.move, except colliders we are standing on top of (bench seats, crates, logs) don't push us off */
  _collide(x, z, nx, nz) {
    const w = this.world;
    // world.move keeps us outside every collider, so being strictly inside one means we jumped on top of it;
    // colliders that know their top (fence rails, the porch railing) let us walk on over them from up there
    let off = null;
    for (const c of w.colliders) {
      if (c.enabled === false) continue;
      if (insideCollider(c, x, z, -0.01) || (c.top !== undefined && this.y > c.top - 0.1)) (off ||= []).push(c);
    }
    let prev = null;
    if (off) {
      prev = off.map((c) => c.enabled);
      for (const c of off) c.enabled = false;
    }
    let r;
    try {
      r = w.move(x, z, nx, nz, this.radius);
    } finally {
      if (off) off.forEach((c, i) => (prev[i] === undefined ? delete c.enabled : (c.enabled = prev[i])));
    }
    // a step too tall to walk up, or water too deep for this creature: slide along an axis or stop
    const ok = (px, pz) => {
      const h = w.standHeight(px, pz, this.y);
      if (h > this.y + this.maxStep) return false;
      return !this._tooDeep(px, pz, h);
    };
    if (!ok(r.x, r.z)) {
      if (ok(r.x, z)) r = { x: r.x, z };
      else if (ok(x, r.z)) r = { x, z: r.z };
      else r = { x, z };
    }
    // on a rail top: turning a corner or crossing a joint onto the next strip, step across to it instead of
    // dropping off (only sideways to the way we go, so walking straight off a rail still drops off)
    if (this.rails.length && !this.air && this._onRail(x, z) && !this._onRail(r.x, r.z)) {
      const mx = r.x - x, mz = r.z - z, ml = Math.hypot(mx, mz);
      if (ml > 1e-6) {
        for (const sd of RAIL_SNAP) {
          const qx = r.x - (mz / ml) * sd, qz = r.z + (mx / ml) * sd;
          if (this._onRail(qx, qz)) return { x: qx, z: qz };
        }
      }
    }
    return r;
  }

  /** standing level with (or a post's step from) one of the thin rail tops at (x, z) */
  _onRail(x, z) {
    for (const f of this.rails) {
      const h = f(x, z);
      if (h !== null && h !== undefined && Math.abs(h - this.y) < 0.3) return true;
    }
    return false;
  }

  /** is (x, z) somewhere a jump may land: walkable, clear of every collider (bar `ignore`) */
  landingOk(x, z, ignore = null) {
    const w = this.world;
    if (!w.onSurface(x, z)) {
      if (!w.walkable(x, z)) return false;
    }
    if (this._tooDeep(x, z, w.standHeight(x, z))) return false;
    for (const c of w.colliders) {
      if (c.enabled === false || (ignore && ignore.includes(c))) continue;
      if (insideCollider(c, x, z, this.radius * 0.8)) return false;
    }
    return true;
  }

  /** height of a perch (the top of a collider: bench seat, crate, log) at (x, z) within jumping range, or null */
  _perchAt(x, z, y0, maxUp) {
    for (const f of this.perches) {
      const h = f(x, z);
      if (h !== null && h !== undefined && h <= y0 + maxUp && h > this.world.heightAt(x, z) + 0.1) return h;
    }
    return null;
  }

  /**
   * Plan a jump in direction (dx, dz) up to `reach` metres: up onto the first low thing in the way
   * (up to `maxUp` above us), onto the top of something we know (perches), or as far as free ground
   * goes. Never through things whose height we don't know (walls, railings, fences without a top).
   */
  planJump(dx, dz, reach = 1.2, maxUp = 1.25) {
    const w = this.world;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const x0 = this.pos.x, z0 = this.pos.z, y0 = this.y;
    // standing on top of something: its own collider doesn't stop us jumping off it
    const under = w.colliders.filter((c) => c.enabled !== false && insideCollider(c, x0, z0, -0.01));
    const free = (x, z) => this._perchAt(x, z, y0, maxUp) !== null || this.landingOk(x, z, under);
    let best = null;
    let lastFree = null;
    for (let d = 0.12; d <= reach + 1e-6; d += 0.04) {
      const x = x0 + dx * d, z = z0 + dz * d;
      if (!free(x, z)) {
        // in the way: if it is something with a top we know (a crate, a bench), jump onto that top
        const blockers = w.colliders.filter((c) => c.enabled !== false && !under.includes(c) && insideCollider(c, x, z, this.radius * 0.8));
        for (let e = d + 0.04; e <= Math.min(reach + 0.3, d + 0.7); e += 0.04) {
          const px = x0 + dx * e, pz = z0 + dz * e;
          if (!blockers.some((c) => insideCollider(c, px, pz, 0.02))) continue;
          const h = this._perchAt(px, pz, y0, maxUp);
          if (h === null || Math.abs(h - y0) < 0.06) continue;
          const f = Math.min(e + 0.1, d + 0.75);
          const qh = this._perchAt(x0 + dx * f, z0 + dz * f, y0, maxUp);
          best = qh !== null && Math.abs(qh - h) < 0.05 ? { x: x0 + dx * f, z: z0 + dz * f, y: qh } : { x: px, z: pz, y: h };
          break;
        }
        break; // otherwise a wall, a railing, deep water, the rim: stop short of it
      }
      const sh = w.standHeight(x, z, y0 + maxUp - 0.6);
      if (w.onSurface(x, z) && sh > y0 + 0.15 && sh <= y0 + maxUp) {
        // up onto a raised thing (porch, dock, bench): land a little past its edge if that is clear too
        const e = Math.min(reach, d + 0.08);
        const ex = x0 + dx * e, ez = z0 + dz * e;
        const eh = w.standHeight(ex, ez, y0 + maxUp - 0.6);
        best = Math.abs(eh - sh) < 0.05 && w.onSurface(ex, ez) && free(ex, ez) ? { x: ex, z: ez, y: eh } : { x, z, y: sh };
        break;
      }
      lastFree = { x, z, y: sh };
    }
    if (!best) best = lastFree;
    if (!best) best = { x: x0, z: z0, y: y0 }; // nowhere to go: hop on the spot
    const dist = Math.hypot(best.x - x0, best.z - z0);
    const rise = best.y - y0;
    const H = 0.14 + dist * 0.12 + Math.max(0, rise) * 0.62;
    const T = 0.3 + dist * 0.12 + Math.abs(rise) * 0.16;
    return { x0, z0, y0, x1: best.x, z1: best.z, y1: best.y, H, T, dist, rise };
  }

  /** start a planned jump (after any crouch the animator wants) */
  jump(plan) {
    this.air = { plan };
    this.airT = 0;
    this.vel.set((plan.x1 - plan.x0) / plan.T, 0, (plan.z1 - plan.z0) / plan.T);
    this.faceGoal = null;
    this.facing = Math.atan2(plan.x1 - plan.x0, plan.z1 - plan.z0) || this.facing;
    this.events.push({ type: 'jump', x: plan.x0, z: plan.z0 });
  }

  update(dt) {
    const w = this.world;
    this.frozen = Math.max(0, this.frozen - dt);
    const x = this.pos.x, z = this.pos.z;

    // ---- in the air: a planned arc, or a fall
    if (this.air) {
      this.airT += dt;
      const a = this.air;
      if (a.plan) {
        const p = a.plan;
        const s = Math.min(1, this.airT / p.T);
        this.pos.x = p.x0 + (p.x1 - p.x0) * s;
        this.pos.z = p.z0 + (p.z1 - p.z0) * s;
        this.y = p.y0 + (p.y1 - p.y0) * s + 4 * p.H * s * (1 - s);
        this.vy = ((p.y1 - p.y0) + 4 * p.H * (1 - 2 * s)) / p.T;
        if (s >= 1) {
          this.y = w.standHeight(this.pos.x, this.pos.z, p.y1 + 0.05);
          this._land(this.vy);
        }
      } else {
        // falling (walked off an edge): keep drifting, gravity pulls
        const nx = x + this.vel.x * dt, nz = z + this.vel.z * dt;
        const r = this._collide(x, z, nx, nz);
        this.pos.x = r.x;
        this.pos.z = r.z;
        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;
        const floor = w.standHeight(this.pos.x, this.pos.z, this.y + 0.3);
        if (this.y <= floor) {
          this.y = floor;
          this._land(this.vy);
        }
      }
      this.pos.y = this.y;
      this.speed = Math.hypot(this.vel.x, this.vel.z);
      this._updateWater();
      return;
    }

    // ---- on the ground
    this._updateWater();
    let max = this.running ? this.run : this.walk;
    if (this.wade > 0.03) max *= Math.max(0.35, 1 - this.wade * this.wadeSlow);
    const inp = this.frozen > 0 ? 0 : Math.min(1, this.input.length());
    const tx = inp > 0 ? (this.input.x / Math.max(1e-6, this.input.length())) * inp * max : 0;
    const tz = inp > 0 ? (this.input.y / Math.max(1e-6, this.input.length())) * inp * max : 0;
    const k = 1 - Math.exp(-this.accel * dt * (inp > 0 ? 1 : 1.6));
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    if (inp === 0 && Math.hypot(this.vel.x, this.vel.z) < 0.03) this.vel.set(0, 0, 0);

    const nx = x + this.vel.x * dt, nz = z + this.vel.z * dt;
    let moved = 0;
    if (nx !== x || nz !== z) {
      const r = this._collide(x, z, nx, nz);
      moved = Math.hypot(r.x - x, r.z - z);
      this.pos.x = r.x;
      this.pos.z = r.z;
    }
    // ground speed from what really happened (walking into a wall stops the legs)
    const sp = moved / Math.max(dt, 1e-4);
    this.speed += (sp - this.speed) * (1 - Math.exp(-dt * 14));
    if (moved < 1e-5 && inp === 0) this.speed *= 1 - Math.min(1, dt * 10);
    if (sp < Math.hypot(this.vel.x, this.vel.z) * 0.5 && moved < 1e-4) {
      // pushing against something: let the velocity die so we don't moonwalk
      this.vel.multiplyScalar(1 - Math.min(1, dt * 12));
    }

    // feet height: snap to steps and slopes, fall off edges
    const floor = w.standHeight(this.pos.x, this.pos.z, this.y);
    if (floor < this.y - 0.34) {
      this.air = { fall: true };
      this.airT = 0;
      this.vy = 0;
    } else {
      this.y = floor;
    }
    // smooth the visual height over steps (porch boards, stairs), follow slopes exactly
    const dy = this.y - this.pos.y;
    if (Math.abs(dy) > 0.035) this.pos.y += dy * (1 - Math.exp(-dt * 22));
    else this.pos.y = this.y;

    // facing: turn towards where we go (or a goal while standing)
    let goal = null;
    if (inp > 0 && Math.hypot(this.vel.x, this.vel.z) > 0.12) goal = Math.atan2(this.vel.x, this.vel.z);
    else if (this.faceGoal !== null) goal = this.faceGoal;
    if (goal !== null) {
      const d = wrapAngle(goal - this.facing);
      const stepA = Math.sign(d) * Math.min(Math.abs(d), this.turnRate * dt * (0.35 + 0.65 * Math.min(1, Math.abs(d))));
      this.facing = wrapAngle(this.facing + stepA);
      this.turnVel += (stepA / dt - this.turnVel) * (1 - Math.exp(-dt * 10));
      if (this.faceGoal !== null && Math.abs(d) < 0.02) this.faceGoal = null;
    } else this.turnVel *= 1 - Math.min(1, dt * 8);
    this._updateWater();
  }

  _land(vy) {
    this.air = null;
    this.lastLand = this.world.time;
    this.vy = 0;
    if (!this.input.lengthSq()) this.vel.multiplyScalar(0.25);
    this.events.push({ type: 'land', x: this.pos.x, z: this.pos.z, speed: Math.abs(vy) });
  }
}
