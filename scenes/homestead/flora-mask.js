import { clamp } from '../../engine/noise.js';

// Where small plants may grow: sampled once on a grid so scattering tens of thousands of tufts
// never calls the slow layout queries per point. Uses the terrain module's drawn height, ground
// kinds and rock occupancy when it is there, else the layout. (No three.js here, so it runs in node.)

const BARE = new Set(['rock', 'snow', 'dirt', 'trail', 'shore']);

export class GroundMask {
  constructor(L, step = 0.5, terrain = null) {
    const B = L.BOUNDS;
    this.L = L;
    this.step = step;
    this.x0 = B.x0;
    this.z0 = B.z0;
    this.nx = Math.ceil((B.x1 - B.x0) / step) + 1;
    this.nz = Math.ceil((B.z1 - B.z0) / step) + 1;
    const n = this.nx * this.nz;
    this.free = new Uint8Array(n); // 1 = small plants can grow here
    this.litter = new Uint8Array(n); // 1 = forest floor (fewer grass blades)
    this.path = new Float32Array(n); // distance past the path edge (m), clamped 0..4
    this.slope = new Float32Array(n);
    this.h = new Float32Array(n);
    const hAt = terrain?.heightAt || L.height;
    const occ = terrain?.occupied || null;
    // ground kinds from the terrain on a 1 m grid (the expensive query), nearest lookup
    const kstep = 1.0;
    const knx = Math.ceil((B.x1 - B.x0) / kstep) + 1;
    const knz = Math.ceil((B.z1 - B.z0) / kstep) + 1;
    const kinds = new Uint8Array(knx * knz); // 0 grass, 1 bare, 2 litter
    if (terrain?.groundKind) {
      for (let j = 0; j < knz; j++) {
        for (let i = 0; i < knx; i++) {
          const x = B.x0 + i * kstep, z = B.z0 + j * kstep;
          if (L.edgeDist(x, z) < 0.3) continue;
          const k = terrain.groundKind(x, z);
          kinds[j * knx + i] = BARE.has(k) ? 1 : k === 'litter' ? 2 : 0;
        }
      }
    }
    this.kindAt = (x, z) => {
      const i = Math.round((x - B.x0) / kstep), j = Math.round((z - B.z0) / kstep);
      if (i < 0 || j < 0 || i >= knx || j >= knz) return 1;
      return kinds[j * knx + i];
    };
    for (let j = 0; j < this.nz; j++) {
      const z = this.z0 + j * step;
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i * step;
        const k = j * this.nx + i;
        if (L.edgeDist(x, z) < 0.6) continue;
        const h = hAt(x, z);
        this.h[k] = h;
        const s = L.slopeAt(x, z);
        this.slope[k] = s;
        const p = L.pathAt(x, z);
        this.path[k] = clamp(p.d - p.w, 0, 4);
        if (p.d < p.w + 0.05) continue;
        if (L.waterLevelAt(x, z) !== null) continue;
        if (s > 40 || h > 21.5) continue;
        const kd = this.kindAt(x, z);
        if (kd === 1) continue;
        if (L.reserved(x, z, -0.35)) continue;
        if (occ && occ(x, z, 0.05)) continue;
        this.free[k] = 1;
        if (kd === 2) this.litter[k] = 1;
      }
    }
  }
  idx(x, z) {
    const i = Math.round((x - this.x0) / this.step);
    const j = Math.round((z - this.z0) / this.step);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }
  ok(x, z) {
    const k = this.idx(x, z);
    return k >= 0 && this.free[k] === 1;
  }
  isLitter(x, z) {
    const k = this.idx(x, z);
    return k >= 0 && this.litter[k] === 1;
  }
  heightAt(x, z) {
    const k = this.idx(x, z);
    return k >= 0 ? this.h[k] : 0;
  }
  pathDist(x, z) {
    const k = this.idx(x, z);
    return k >= 0 ? this.path[k] : 0;
  }
  slopeAt(x, z) {
    const k = this.idx(x, z);
    return k >= 0 ? this.slope[k] : 90;
  }
  /** mark a disc as blocked (under trunks, rocks, logs...) */
  block(x, z, r) {
    const s = this.step;
    for (let zz = z - r; zz <= z + r; zz += s) for (let xx = x - r; xx <= x + r; xx += s) {
      if ((xx - x) ** 2 + (zz - z) ** 2 > r * r) continue;
      const k = this.idx(xx, zz);
      if (k >= 0) this.free[k] = 0;
    }
  }
}
