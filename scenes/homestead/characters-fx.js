import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { U } from '../../engine/material.js';

// Little pixel effects around the characters: dust from footsteps on paths, splashes and ripple
// rings when wading, snow puffs, breath clouds on cold days, and a tiny pixel heart when someone
// gets petted. Two particle systems (lit and glowing), a few hundred particles at most.

const UP = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();

const HEART = ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'];

export function makeFx(ctx) {
  const { scene, rig } = ctx;
  const lit = new Particles({ capacity: 360, lit: 1, name: 'chars:fx' });
  const glow = new Particles({ capacity: 96, lit: 0, name: 'chars:glow' });
  scene.add(lit.points, glow.points);
  const rnd = (a, b) => a + Math.random() * (b - a);

  const DUST = { dirt: ['#7d6a52', '#968266'], path: ['#83725c', '#9c8a70'], sand: ['#9a8b6e', '#b3a383'], stone: ['#8b857e', '#a8a094'] };

  function camAxes() {
    const a = (rig.azimuth * Math.PI) / 180;
    const e = (rig.elevation * Math.PI) / 180;
    _fwd.set(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
    _right.crossVectors(_fwd, UP).normalize();
    _up.crossVectors(_right, _fwd).normalize();
  }

  return {
    lit,
    glow,
    /** footstep: dust on dirt and sand, splashes in water, puffs in snow */
    step(surface, x, y, z, run = 0, wade = 0, vel = null, scale = 1) {
      const vx = vel ? vel.x : 0, vz = vel ? vel.z : 0;
      if (surface === 'water' || wade > 0.04) {
        const n = Math.round((3 + run * 3) * scale);
        const wy = y + Math.max(0.02, wade);
        for (let i = 0; i < n; i++) {
          lit.emit({ x: x + rnd(-0.08, 0.08), y: wy, z: z + rnd(-0.08, 0.08), vx: rnd(-0.5, 0.5) + vx * 0.2, vy: rnd(1.0, 1.7) * (0.7 + run * 0.4), vz: rnd(-0.5, 0.5) + vz * 0.2, gravity: 7.5, drag: 1, life: rnd(0.3, 0.5), size: 1, color: i % 3 ? '#cfe3e3' : '#f1f8f6' });
        }
        return;
      }
      if (U.uSnow.value > 0.5 && (surface === 'grass' || surface === 'dirt' || surface === 'snow')) {
        const n = Math.round((1 + run * 2) * scale);
        for (let i = 0; i < n; i++) lit.emit({ x: x + rnd(-0.06, 0.06), y: y + 0.03, z: z + rnd(-0.06, 0.06), vx: rnd(-0.35, 0.35) - vx * 0.1, vy: rnd(0.35, 0.7), vz: rnd(-0.35, 0.35) - vz * 0.1, gravity: 2.5, drag: 2.5, life: rnd(0.3, 0.55), size: 1, color: i % 2 ? '#e8eef5' : '#cdd7e6' });
        return;
      }
      const cols = DUST[surface];
      if (!cols || U.uWet.value > 0.6) return;
      const n = run > 0.5 ? Math.round(rnd(1.5, 3.5) * scale) : Math.random() < 0.35 * scale ? 1 : 0;
      for (let i = 0; i < n; i++) {
        lit.emit({ x: x + rnd(-0.07, 0.07), y: y + 0.03, z: z + rnd(-0.07, 0.07), vx: rnd(-0.3, 0.3) - vx * 0.12, vy: rnd(0.25, 0.55), vz: rnd(-0.3, 0.3) - vz * 0.12, gravity: 0.8, drag: 3, life: rnd(0.35, 0.65), size: 1, color: cols[i % 2] });
      }
    },
    /** a ring of foam dots spreading on the water (wading) */
    ripple(x, y, z) {
      const n = 10;
      const a0 = Math.random() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * Math.PI * 2;
        lit.emit({ x: x + Math.cos(a) * 0.12, y: y + 0.01, z: z + Math.sin(a) * 0.12, vx: Math.cos(a) * 0.55, vz: Math.sin(a) * 0.55, drag: 3.2, life: 0.55, size: 1, color: '#cfe3e3' });
      }
    },
    /** a small puff of breath drifting forward and up */
    breath(x, y, z, vx = 0, vz = 0, scale = 1) {
      const n = Math.max(1, Math.round(3 * scale));
      for (let i = 0; i < n; i++) {
        lit.emit({ x: x + rnd(-0.03, 0.03), y: y + rnd(-0.02, 0.02), z: z + rnd(-0.03, 0.03), vx: vx + rnd(-0.06, 0.06), vy: rnd(0.12, 0.25), vz: vz + rnd(-0.06, 0.06), gravity: -0.08, drag: 1.6, life: rnd(0.6, 0.95) * scale, size: 1, color: i % 2 ? '#e6ecf2' : '#c9d2dc' });
      }
    },
    /** a pixel heart rising above (x, y, z) */
    heart(x, y, z) {
      camAxes();
      const texel = 1 / rig.ppu;
      _p.set(x, y, z);
      // lock the heart to whole art pixels so it draws crisp
      const tx = _p.dot(_right) / texel, ty = _p.dot(_up) / texel;
      _p.addScaledVector(_right, (Math.round(tx) - tx) * texel).addScaledVector(_up, (Math.round(ty) - ty) * texel);
      for (let r = 0; r < HEART.length; r++) {
        for (let c = 0; c < HEART[r].length; c++) {
          if (HEART[r][c] !== 'X') continue;
          const hi = (r === 1 && c === 1) || (r === 2 && c === 1);
          const ox = (c - 2) * texel, oy = (2 - r) * texel;
          glow.emit({
            x: _p.x + _right.x * ox + _up.x * oy,
            y: _p.y + _right.y * ox + _up.y * oy,
            z: _p.z + _right.z * ox + _up.z * oy,
            vy: 0.32,
            life: 1.5,
            size: 1,
            glow: 0.35,
            color: hi ? '#ffd2d8' : r >= 3 ? '#c23a52' : '#ec5d74',
          });
        }
      }
    },
    update(dt) {
      lit.update(dt);
      glow.update(dt);
    },
  };
}
