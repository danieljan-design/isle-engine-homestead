import * as THREE from 'three';

// Controls for the homestead: play the farmer, the cat, or fly a free camera.
//
//   WASD / arrows  move (relative to the screen: W walks up the screen), pan in camera mode
//   Shift          run (pan faster)          E      use the nearest thing (it.onInteract)
//   Space          jump (cat)                1 2 3  farmer / cat / free camera, Tab cycles
//   [ ]            rotate the view 90 deg    wheel, + -  zoom
//   camera mode:   left-drag pans, a click on something uses it
//
// The interface app.js and the HUD read: { mode, setMode, onModeChange, init, update, player }.

const MODES = ['farmer', 'cat', 'camera'];
const DEG = Math.PI / 180;
const FOCUS = { farmer: 0.72, cat: 0.34 };
const MOVE_KEYS = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

function typing(e) {
  const t = e.target;
  return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
}

export function makeControls(ctx, chars, hooks = {}) {
  const { engine, rig, world, env, params } = ctx;
  const { farmer, cat } = chars;
  const byMode = { farmer, cat };
  const keys = new Set();
  const listeners = new Set();
  // play zoom per mode (round B, Daniel's call, Nov 6): the references' scale, about ppu 12 for the farmer and a
  // little closer for the cat. The wheel and + / - stay free; each mode remembers its own zoom (the free camera
  // keeps whatever zoom it was entered with until you zoom it).
  const zoom = { farmer: 12, cat: 15, camera: null };
  const lead = new THREE.Vector3();
  const goalLead = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const camY = { v: 0 };
  let app = null;
  let scripted = null; // debugWalk: { dx, dz, t, run }
  let auto = null; // walk up to something, then do it: { ch, x, z, stop, t, then }
  let queue = { jump: false, use: false };
  let drag = null;

  const controls = {
    mode: 'farmer',
    player: farmer.actor,
    /** the interactable the player would use with E right now (for HUD prompts), or null */
    nearest: null,
    characters: { farmer: farmer.actor, cat: cat.actor },
    /** internal handles for tests and the review harness */
    _dbg: { farmer, cat },

    setMode(name) {
      if (!MODES.includes(name)) return;
      const prev = controls.mode;
      controls.mode = name;
      const ch = byMode[name] || null;
      farmer.state.active = name === 'farmer';
      cat.state.active = name === 'cat';
      controls.player = ch ? ch.actor : null;
      world.actor = controls.player;
      for (const c of [farmer, cat]) {
        c.mover.input.set(0, 0);
        c.mover.running = false;
      }
      scripted = null;
      auto = null;
      if (ch) {
        if (zoom[name]) rig.goal.ppu = zoom[name];
        lead.set(0, 0, 0);
        camY.v = ch.mover.pos.y;
        rig.goal.target.set(ch.mover.pos.x, camY.v + FOCUS[name], ch.mover.pos.z);
        rig.ease.target = 4.5;
        if (name === 'cat' && prev !== 'cat') hooks.onTakeCat?.();
      } else {
        if (zoom.camera && prev !== name) rig.goal.ppu = zoom.camera;
        rig.ease.target = 6;
      }
      if (prev !== name) for (const fn of listeners) fn(name, prev);
    },
    onModeChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    init(a) {
      app = a;
      const canvas = engine.canvas;
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', () => {
        keys.clear();
        app.keys?.clear?.();
      });
      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', () => (drag = null));
      // start: ?mode=..., or the free camera when the URL places the camera, else the farmer
      const p = params || new URLSearchParams(location.search);
      if (p.has('ppu')) {
        const v = parseFloat(p.get('ppu'));
        zoom.farmer = zoom.cat = v;
      }
      const m = p.get('mode');
      if (MODES.includes(m)) controls.setMode(m);
      else if (p.has('x') || p.has('z')) controls.setMode('camera');
      else controls.setMode('farmer');
      if (controls.mode !== 'camera') rig.cut();
    },

    update(dt) {
      const a = rig.azimuth * DEG;
      fwd.set(-Math.sin(a), 0, -Math.cos(a));
      right.set(Math.cos(a), 0, -Math.sin(a));
      // keyboard direction on the screen
      let ix = 0, iy = 0;
      for (const k of keys) {
        const d = MOVE_KEYS[k];
        if (d) {
          ix += d[0];
          iy += d[1];
        }
      }
      ix = Math.sign(ix);
      iy = Math.sign(iy);
      const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
      let wx = fwd.x * iy + right.x * ix;
      let wz = fwd.z * iy + right.z * ix;
      let run = shift;
      const l = Math.hypot(wx, wz);
      if (l > 1) {
        wx /= l;
        wz /= l;
      }
      const ch = byMode[controls.mode] || null;
      if (l > 0) auto = null;
      if (scripted) {
        const s = Math.hypot(scripted.dx, scripted.dz) || 1;
        wx = scripted.dx / s;
        wz = scripted.dz / s;
        run = scripted.run;
        scripted.t -= dt;
        if (scripted.t <= 0) scripted = null;
      } else if (auto && ch && auto.ch === ch) {
        const m = ch.mover;
        const dx = auto.x - m.pos.x, dz = auto.z - m.pos.z;
        const d = Math.hypot(dx, dz);
        auto.t -= dt;
        if (d <= auto.stop || auto.t <= 0) {
          const f = auto.then;
          auto = null;
          f?.();
        } else {
          const k = Math.min(1, (d - auto.stop) / 0.25 + 0.35);
          wx = (dx / d) * k;
          wz = (dz / d) * k;
          run = false;
        }
      }
      if (ch) {
        ch.mover.input.set(wx, wz);
        ch.mover.running = run;
      }
      if (queue.jump && controls.mode === 'cat') cat.jump();
      if (queue.use) use();
      queue.jump = queue.use = false;

      hooks.beforeUpdate?.(dt, controls.mode);
      farmer.update(dt, env);
      cat.update(dt, env);
      hooks.afterUpdate?.(dt, controls.mode);

      controls.nearest = ch && !(ch === farmer && farmer.sitting) ? pick(ch) : null;

      // camera
      if (ch) {
        const m = ch.mover;
        // look ahead of the walk by the same share of the frame at any zoom: about 1 m walking and up to
        // 2.3 m running at ppu 12 (the old cap of 1.4 m was sized for the ppu 20 frame)
        const zk = 20 / Math.max(8, rig.ppu);
        goalLead.set(m.vel.x, 0, m.vel.z).multiplyScalar(0.42 * zk);
        if (goalLead.length() > 1.4 * zk) goalLead.setLength(1.4 * zk);
        lead.lerp(goalLead, 1 - Math.exp(-dt * 1.4));
        const standY = m.air ? camY.v : m.pos.y;
        camY.v += (standY - camY.v) * (1 - Math.exp(-dt * 3.5));
        rig.goal.target.set(m.pos.x + lead.x, camY.v + FOCUS[controls.mode], m.pos.z + lead.z);
      } else if (ix || iy) {
        const sp = (60 / rig.ppu) * dt * (shift ? 2.5 : 1);
        const g = rig.goal.target;
        g.addScaledVector(fwd, sp * iy).addScaledVector(right, sp * ix);
        const b = world.bounds;
        g.x = Math.min(b.x1, Math.max(b.x0, g.x));
        g.z = Math.min(b.z1, Math.max(b.z0, g.z));
        g.y += (world.heightAt(g.x, g.z) - g.y) * (1 - Math.exp(-dt * 3));
      }
    },

    /** scripted walk for tests: world direction (dx, dz) for `seconds` (simulation time) */
    debugWalk(dx, dz, seconds = 1, run = false) {
      scripted = { dx, dz, t: seconds, run };
      return true;
    },
    /** put a character somewhere (default: the one you play) */
    teleport(x, z, kind = controls.mode, yaw) {
      const ch = byMode[kind];
      if (!ch) return false;
      ch.standUp?.();
      ch.mover.place(x, z, yaw ?? ch.mover.facing);
      if (kind === controls.mode) {
        camY.v = ch.mover.pos.y;
        lead.set(0, 0, 0);
        rig.goal.target.set(x, camY.v + FOCUS[kind], z);
        rig.cut();
      }
      return true;
    },
    /** E: use the nearest thing */
    use,
    /** walk the played character to (x, z), then call then() */
    approach(ch, x, z, stop, then, t = 1.8) {
      auto = { ch, x, z, stop, then, t };
    },
    jump() {
      return controls.mode === 'cat' ? cat.jump() : false;
    },
  };

  function reachOf(ch) {
    return ch.kind === 'cat' ? 1.2 : 1.45;
  }
  /** what E would use: the other character when it is right there, else the nearest thing */
  function pick(ch) {
    const other = ch === farmer ? cat : farmer;
    const op = other.mover.pos, p = ch.mover.pos;
    const it = world.interactables.find((i) => i.id === `chars.${other.kind}` && i.enabled !== false);
    if (it && Math.hypot(op.x - p.x, op.z - p.z) < 1.1) return it;
    return world.nearestInteractable(p, reachOf(ch));
  }

  function use() {
    const ch = byMode[controls.mode];
    if (!ch) return;
    if (ch === farmer && farmer.sitting) return;
    const it = pick(ch);
    if (!it) {
      ch.actor.gesture(ch.kind === 'cat' ? 'meow' : 'wave');
      if (ch.kind === 'cat') world.emit('meow', { x: ch.mover.pos.x, z: ch.mover.pos.z });
      return;
    }
    ch.actor.face(it.pos.x, it.pos.z);
    if (!it.selfGesture) ch.actor.gesture(it.gesture || (ch.kind === 'cat' ? 'headbutt' : 'reach'));
    try {
      it.onInteract?.(ch.actor, world);
    } catch (e) {
      console.error(`[characters] interactable "${it.id}" failed:`, e);
    }
    world.emit('interact', { kind: ch.kind, id: it.id });
  }

  // ---- input ------------------------------------------------------------------------------------
  function onKeyDown(e) {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    keys.add(e.code);
    app?.keys?.add?.(e.code);
    switch (e.code) {
      case 'Digit1':
      case 'Numpad1':
        controls.setMode('farmer');
        break;
      case 'Digit2':
      case 'Numpad2':
        controls.setMode('cat');
        break;
      case 'Digit3':
      case 'Numpad3':
        controls.setMode('camera');
        break;
      case 'Tab':
        e.preventDefault();
        controls.setMode(MODES[(MODES.indexOf(controls.mode) + 1) % MODES.length]);
        break;
      case 'BracketLeft':
        rig.goal.azimuth = (((rig.goal.azimuth - 90) % 360) + 360) % 360;
        break;
      case 'BracketRight':
        rig.goal.azimuth = (rig.goal.azimuth + 90) % 360;
        break;
      case 'Equal':
      case 'NumpadAdd':
        zoomBy(1.15);
        break;
      case 'Minus':
      case 'NumpadSubtract':
        zoomBy(1 / 1.15);
        break;
      case 'KeyE':
        if (!e.repeat) queue.use = true;
        break;
      case 'Space':
        e.preventDefault();
        if (!e.repeat) queue.jump = true;
        break;
      default:
        if (e.code.startsWith('Arrow')) e.preventDefault();
    }
  }
  function onKeyUp(e) {
    keys.delete(e.code);
    app?.keys?.delete?.(e.code);
  }
  function zoomBy(k) {
    const min = controls.mode === 'camera' ? 3 : 9;
    rig.goal.ppu = Math.min(46, Math.max(min, rig.goal.ppu * k));
    zoom[controls.mode] = rig.goal.ppu;
  }
  function onWheel(e) {
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.0015));
  }
  function onPointerDown(e) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false };
    try {
      engine.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // synthetic or already-released pointers can't be captured; dragging still works
    }
  }
  function onPointerMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) drag.moved = true;
    if (controls.mode !== 'camera' || !drag.moved) return;
    const k = engine.look.pixelSize / rig.ppu;
    const s = Math.sin(rig.elevation * DEG);
    const a = rig.azimuth * DEG;
    const g = rig.goal.target;
    g.x += -dx * k * Math.cos(a) + ((dy * k) / s) * -Math.sin(a);
    g.z += -dx * k * -Math.sin(a) + ((dy * k) / s) * -Math.cos(a);
    rig.target.x = g.x;
    rig.target.z = g.z;
  }
  function onPointerUp(e) {
    const d = drag;
    drag = null;
    if (!d || d.moved || performance.now() - d.t > 600) return;
    if (controls.mode === 'camera') clickPick(e.clientX, e.clientY);
  }
  /** free camera: click something to use it */
  function clickPick(cx, cy) {
    const r = engine.canvas.getBoundingClientRect();
    const x = cx - r.left, y = cy - r.top;
    let best = null, bd = Infinity;
    for (const it of world.interactables) {
      if (it.enabled === false) continue;
      const p = engine.project(it.pos, rig);
      if (p.z > 1 || p.z < -1) continue;
      const lim = Math.max(26, (it.r ?? 1) * rig.ppu * engine.look.pixelSize * 0.8);
      const d = Math.hypot(p.x - x, p.y - y) / lim;
      if (d < 1 && d < bd) {
        bd = d;
        best = it;
      }
    }
    if (!best) return;
    try {
      best.onInteract?.({ kind: 'camera', pos: best.pos.clone() }, world);
    } catch (err) {
      console.error(`[characters] interactable "${best.id}" failed:`, err);
    }
    world.emit('interact', { kind: 'camera', id: best.id });
  }

  return controls;
}
