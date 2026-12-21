import * as THREE from 'three';

/**
 * Shared registry for a running scene: per-frame updaters, collision shapes, things you can
 * interact with, Easter eggs and sound zones. Scene modules fill it; the player, camera,
 * audio and HUD read it.
 */
export class World {
  constructor() {
    this.updaters = [];
    this.colliders = []; // { x, z, r } circles or { x, z, hw, hd, ry } boxes
    this.interactables = []; // { id, pos: Vector3, r, label, icon, onInteract(actor, world) }
    this.eggs = new Map(); // id -> { id, name, hint, found }
    this.zones = []; // sound zones: { kind, pos: Vector3, r, gain }
    this.events = new Set();
    this.heightAt = () => 0; // ground height (set by the terrain)
    this.surfaceAt = () => 'grass'; // 'grass' | 'dirt' | 'stone' | 'wood' | 'sand' | 'water' | 'snow'
    this.walkable = () => true; // can a character stand here (ignoring colliders)
    this.bounds = { x0: -100, x1: 100, z0: -100, z1: 100 };
    this.time = 0;
    this.actor = null; // the player character (if any): { pos: Vector3, kind }
    // walkable surfaces above the ground (dock, bridge, porch, stairs): fn(x, z) -> height or null
    this.surfaces = [];
  }

  /** add a walkable surface: fn(x, z) returns its height there, or null if (x, z) is off it */
  addSurface(fn) {
    this.surfaces.push(fn);
    return fn;
  }
  /** the surface a character stands on at (x, z): the highest surface within reach of the ground */
  standHeight(x, z, fromY = Infinity) {
    let h = this.heightAt(x, z);
    for (const s of this.surfaces) {
      const sh = s(x, z);
      if (sh !== null && sh !== undefined && sh <= fromY + 0.6 && sh > h) h = sh;
    }
    return h;
  }
  onSurface(x, z) {
    for (const s of this.surfaces) {
      const sh = s(x, z);
      if (sh !== null && sh !== undefined) return true;
    }
    return false;
  }

  onUpdate(fn) {
    this.updaters.push(fn);
    return fn;
  }
  update(dt, t, env) {
    this.time = t;
    for (const f of this.updaters) f(dt, t, env, this);
  }

  addCollider(c) {
    this.colliders.push(c);
    return c;
  }
  addInteractable(o) {
    const it = { r: 1.4, label: '', icon: 'hand', ...o };
    if (!(it.pos instanceof THREE.Vector3)) it.pos = new THREE.Vector3(...it.pos);
    this.interactables.push(it);
    return it;
  }
  addEgg(o) {
    this.eggs.set(o.id, { found: false, ...o });
  }
  /** mark an Easter egg found; emits 'egg' once */
  findEgg(id) {
    const e = this.eggs.get(id);
    if (!e || e.found) return false;
    e.found = true;
    this.emit('egg', e);
    return true;
  }
  addZone(z) {
    this.zones.push(z);
    return z;
  }

  on(fn) {
    this.events.add(fn);
    return () => this.events.delete(fn);
  }
  emit(type, data) {
    for (const f of this.events) f(type, data);
  }

  /** nearest interactable within reach of p (ground distance) */
  nearestInteractable(p, reach = 1.6) {
    let best = null;
    let bd = Infinity;
    for (const it of this.interactables) {
      if (it.enabled === false) continue;
      const d = Math.hypot(it.pos.x - p.x, it.pos.z - p.z) - it.r;
      if (d < reach && d < bd) {
        bd = d;
        best = it;
      }
    }
    return best;
  }

  /**
   * Move a circle of radius r from (x, z) towards (nx, nz), sliding along colliders and staying
   * on walkable ground. Returns the new { x, z }. Pass `out` (any object) to have it filled and
   * returned instead, so nothing is allocated (for per-frame movers).
   */
  move(x, z, nx, nz, r = 0.3, out = null) {
    let px = nx;
    let pz = nz;
    for (let iter = 0; iter < 3; iter++) {
      for (const c of this.colliders) {
        if (c.enabled === false) continue;
        if (c.r !== undefined) {
          const dx = px - c.x;
          const dz = pz - c.z;
          const d = Math.hypot(dx, dz);
          const min = c.r + r;
          if (d < min && d > 1e-6) {
            px = c.x + (dx / d) * min;
            pz = c.z + (dz / d) * min;
          }
        } else {
          // oriented box
          const cs = Math.cos(-(c.ry || 0));
          const sn = Math.sin(-(c.ry || 0));
          const lx = (px - c.x) * cs - (pz - c.z) * sn;
          const lz = (px - c.x) * sn + (pz - c.z) * cs;
          const qx = Math.max(-c.hw, Math.min(c.hw, lx));
          const qz = Math.max(-c.hd, Math.min(c.hd, lz));
          const dx = lx - qx;
          const dz = lz - qz;
          const d = Math.hypot(dx, dz);
          if (d < r) {
            let ox, oz;
            if (d > 1e-6) {
              ox = qx + (dx / d) * r;
              oz = qz + (dz / d) * r;
            } else {
              // inside: push out along the shallow axis
              const ex = c.hw - Math.abs(lx);
              const ez = c.hd - Math.abs(lz);
              ox = ex < ez ? Math.sign(lx || 1) * (c.hw + r) : lx;
              oz = ex < ez ? lz : Math.sign(lz || 1) * (c.hd + r);
            }
            const c2 = Math.cos(c.ry || 0);
            const s2 = Math.sin(c.ry || 0);
            px = c.x + ox * c2 - oz * s2;
            pz = c.z + ox * s2 + oz * c2;
          }
        }
      }
    }
    if (!this.walkable(px, pz)) {
      // try sliding along each axis
      if (this.walkable(px, z)) pz = z;
      else if (this.walkable(x, pz)) px = x;
      else {
        px = x;
        pz = z;
      }
    }
    const o = out || {};
    o.x = px;
    o.z = pz;
    return o;
  }
}
