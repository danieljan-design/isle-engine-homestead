import * as THREE from 'three';
import * as L from './layout.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { groundFor } from '../../engine/ground.js';
import { makeKit, Part, nightShade, nightAmount } from './buildings-kit.js';
import { buildCabin, CABIN } from './buildings-cabin.js';
import { buildMill, MILL } from './buildings-mill.js';
import { buildCoop, buildRun, buildApiary, buildWell, buildColdFrame, buildShelter, COOP_SCALE, WELL_SCALE } from './buildings-farm.js';
import { Smoke } from './buildings-fx.js';

// Buildings module: the cabin (hero farmhouse), the windmill, the chicken coop and run, the apiary,
// the well, the cold frame and the sheep shelter. Static parts are merged per material in each
// structure's own frame (so wood grain and tile courses follow the building); moving parts (doors,
// sails, the well crank, the coop hatch and nest lid) are small separate pivots. Chimney smoke is ours.
//
// Returns { anchors, windows, update } and the anchors again at the top level. All anchor positions are
// world-space THREE.Vector3 (some carry extra fields, e.g. hives[i].entrance, porch.floorY).
// porch.railY / porch.rails / porch.railTop: the railing's top rail is a walkable strip (railTop is its
// surface fn, already registered) and its colliders carry top, so the cat can hop up and walk along it.
// coop.under: [{ x, z }] dry spots under the raised coop; shelter.spots: [{ x, z }] under the shelter roof.

export async function build(ctx) {
  const { engine, scene, world, env } = ctx;
  const S = L.SITES;
  const M = makeKit();
  const pools = groundFor(ctx); // soft contact pools under every building (engine/ground.js)
  const anchors = {};
  const windows = [];
  const tweens = [];

  // ---- helpers ----------------------------------------------------------------------------------
  /** a structure's frame: group at (x, y, z) turned by the layout's ry (layout ry = -three rotation.y) */
  const frame = (site, y, name) => {
    const g = new THREE.Group();
    g.name = `buildings:${name}`;
    g.position.set(site.x, y, site.z);
    g.rotation.y = -(site.ry || 0);
    g.updateMatrixWorld(true);
    scene.add(g);
    const th = -(site.ry || 0), c = Math.cos(th), s = Math.sin(th);
    const toW = (lx, lz) => [site.x + lx * c + lz * s, site.z - lx * s + lz * c];
    const ground = (lx, lz) => {
      const [x, z] = toW(lx, lz);
      return L.height(x, z) - y;
    };
    return { g, toW, ground, site, y };
  };
  /**
   * a structure hosted inside another's merged part (fewer draw calls): its frame relative to the host.
   * k scales the structure's frame (built at its base size, shown k times bigger): ground() answers in the
   * frame's own units, toW() maps them to the world, and k is kept for colliders.
   */
  const hosted = (F, site, yOff = 0, name = 'hosted', k = 1) => {
    const y = L.height(site.x, site.z) + yOff;
    const th = -(site.ry || 0);
    const W = new THREE.Matrix4().makeRotationY(th).scale(new THREE.Vector3(k, k, k)).setPosition(site.x, y, site.z);
    const S = F.g.matrixWorld.clone().invert().multiply(W);
    const c = Math.cos(th), sn = Math.sin(th);
    const toW = (lx, lz) => [site.x + k * (lx * c + lz * sn), site.z + k * (-lx * sn + lz * c)];
    const ground = (lx, lz) => {
      const [x, z] = toW(lx, lz);
      return (L.height(x, z) - y) / k;
    };
    const g = new THREE.Group();
    g.name = `buildings:${name}`;
    g.matrixAutoUpdate = false;
    g.matrix.copy(S);
    F.g.add(g);
    g.updateMatrixWorld(true);
    return { S, toW, ground, site, y, g, k };
  };
  const toWorld = (g, v) => v.clone().applyMatrix4(g.matrixWorld);
  const dirWorld = (g, v) => v.clone().transformDirection(g.matrixWorld);
  /** add a built Part; see-through, glowing and tiny-detail materials never cast shadows */
  const NO_SHADOW = /petal|curtain|glass|lamp|interior|soil|seedling|water|egg|honey|pane|wire/;
  const addPart = (parent, part, opts = {}) => {
    const grp = part.build({ name: part.name, ...opts });
    grp.traverse((o) => {
      const r = o.material?.userData?.isle?.ramp || '';
      if (o.isMesh && (o.material?.userData?.isle?.screen || NO_SHADOW.test(r))) o.layers.disable(LAYER_SHADOW);
    });
    parent.add(grp);
    return grp;
  };
  /** colliders given in a frame's local space -> world (sizes scaled by the frame's k) */
  const colliders = (F, list) => {
    const k = F.k || 1;
    for (const c0 of list) {
      const [x, z] = F.toW(c0.x, c0.z);
      const c = c0.r !== undefined ? world.addCollider({ x, z, r: c0.r * k }) : world.addCollider({ x, z, hw: c0.hw * k, hd: c0.hd * k, ry: F.site.ry || 0 });
      if (c0.top !== undefined) c.top = c0.top;
    }
  };
  // boost scales the light's linear colour past 1 (see props-fire.js): lamp pools reach lime-yellow cores
  const lamps = []; // boosted lanterns: they ease off on snow, where the same pool reads as a big pale disc
  const lightAt = (pos, o = {}) => {
    const { boost = 1, ...rest } = o;
    const l = engine.addLight({ pos, radius: 4.4, color: '#ffc46e', intensity: 1.0, flicker: 0.04, ...rest });
    if (boost !== 1) {
      lamps.push({ l, base: l.color.slice(), boost, I: l.intensity, R: l.radius });
      l.color = l.color.map((c) => c * boost);
    }
    return l;
  };
  let lastSnow = -1;
  /**
   * Window glow: every window is listed (and its glass is emissive), but lights are pooled per wall:
   * windows on the same side within `merge` metres share one light, attic and tiny windows get none.
   * Keeps the island well under the engine's 24-light budget.
   */
  const winLights = (F, list, building, { merge = 3.2, minDot = 0.95, ...o } = {}) => {
    const groups = [];
    for (const w of list) {
      const pos = toWorld(F.g, w.pos);
      const n = dirWorld(F.g, w.normal);
      windows.push({ building, pos, normal: n, w: w.w, h: w.h });
      if (w.attic || w.noLight) continue;
      const gr = groups.find((q) => q.n.dot(n) > minDot && q.pos.distanceTo(pos) < merge);
      if (gr) {
        gr.pos.lerp(pos, 1 / (gr.k + 1));
        gr.n.add(n).normalize();
        gr.k++;
      } else groups.push({ pos: pos.clone(), n: n.clone(), k: 1 });
    }
    // the light sits just outside the glass, so the wall round each window steps up in warm rings (round C: a
    // little tighter, so the porch and lawn round a lit cabin stay darker at night, like the reference)
    for (const q of groups) {
      lightAt(q.pos.clone().addScaledVector(q.n, 0.45).add(new THREE.Vector3(0, -0.25, 0)), { radius: q.k > 1 ? 4.1 : 3.6, intensity: 1.35, color: '#ffcf80', ...o });
    }
  };
  const ease = (obj, key, rate = 4) => (dt) => {
    obj[key] += (obj[key + 'Goal'] - obj[key]) * (1 - Math.exp(-dt * rate));
  };

  // ---- cabin ------------------------------------------------------------------------------------
  let cabinHost = null;
  {
    const site = S.cabin;
    const F = frame(site, L.height(site.x, site.z), 'cabin');
    const { g, y: y0 } = F;
    const c = buildCabin(M);
    cabinHost = { F, part: c.part };
    const rot = addPart(g, c.rotPart);
    rot.rotation.y = -Math.PI / 2;
    const pivot = new THREE.Group();
    pivot.position.copy(c.door.hinge);
    addPart(pivot, c.doorPart);
    g.add(pivot);
    g.updateMatrixWorld(true);

    colliders(F, c.colliders);
    const P = c.porch;
    const railY = y0 + P.railTop;
    const rail = (x0, z0, x1, z1) => colliders(F, [{ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: Math.abs(x1 - x0) / 2 + 0.06, hd: Math.abs(z1 - z0) / 2 + 0.06, top: railY }]);
    rail(P.x0, P.z1 - 0.08, P.steps.x0, P.z1 - 0.08);
    rail(P.steps.x1, P.z1 - 0.08, P.x1, P.z1 - 0.08);
    rail(P.x0 + 0.08, P.z0, P.x0 + 0.08, P.z1);
    rail(P.x1 - 0.08, P.z0, P.x1 - 0.08, P.z1);
    world.addSurface((x, z) => {
      const lx = x - site.x, lz = z - site.z;
      if (lx > P.x0 && lx < P.x1 && lz > P.z0 - 0.05 && lz < P.z1) return y0 + P.y;
      if (lx > P.steps.x0 && lx < P.steps.x1) {
        for (const [ty, a, b] of P.steps.treads) if (lz >= a && lz < b + 0.02) return y0 + ty;
      }
      return null;
    });
    // the railing's top rail (0.1 m wide) and its post caps: a thin walkable strip the cat can hop onto
    const railSegs = P.rails.map(([a, b]) => [...F.toW(a[0], a[1]), ...F.toW(b[0], b[1])]);
    const railPosts = P.posts.map(([x, z]) => F.toW(x, z));
    const capY = y0 + P.postTop;
    const rb = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const [x, z] of railPosts) {
      rb.x0 = Math.min(rb.x0, x - 0.2);
      rb.x1 = Math.max(rb.x1, x + 0.2);
      rb.z0 = Math.min(rb.z0, z - 0.2);
      rb.z1 = Math.max(rb.z1, z + 0.2);
    }
    const railTop = (x, z) => {
      if (x < rb.x0 || x > rb.x1 || z < rb.z0 || z > rb.z1) return null;
      for (const [px, pz] of railPosts) if ((x - px) ** 2 + (z - pz) ** 2 <= 0.0081) return capY;
      for (const [ax, az, bx, bz] of railSegs) {
        const vx = bx - ax, vz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
        if ((x - ax - vx * t) ** 2 + (z - az - vz * t) ** 2 <= 0.0025) return railY;
      }
      return null;
    };
    railTop.tag = 'porchRail';
    world.addSurface(railTop);

    winLights(F, c.windows, 'cabin');
    anchors.lantern = toWorld(g, c.lantern);
    // round C: a tighter pool (radius about a quarter smaller), the core as bright as before. Round E: intensity 6.5
    // -> 5.8, so with the engine's ground-pool stretch (uLampStretch) the core on the porch floor stays the size it was
    // instead of turning the planks in front of the door bright orange (porch mean 0.501 against 0.498 before)
    lightAt(anchors.lantern, { radius: 2.8, color: '#ffd98a', intensity: 5.8, flicker: 0.08, boost: 1.3 });
    anchors.chimney = c.chimney.map((v) => toWorld(g, v));
    anchors.chimneyTop = anchors.chimney[0];

    const doorPos = toWorld(g, new THREE.Vector3(CABIN.DOOR_U, P.y, CABIN.HD + 0.55));
    doorPos.out = new THREE.Vector3(0, 0, 1);
    anchors.cabinDoor = doorPos;
    const porch = toWorld(g, new THREE.Vector3(P.bench.x, P.y, (P.z0 + P.z1) / 2));
    porch.floorY = y0 + P.y;
    porch.rect = { x0: site.x + P.x0, x1: site.x + P.x1, z0: site.z + P.z0, z1: site.z + P.z1 };
    porch.steps = toWorld(g, new THREE.Vector3(CABIN.DOOR_U, 0, P.z1 + 0.45));
    porch.railY = railY;
    porch.capY = capY;
    porch.rails = railSegs.map(([ax, az, bx, bz]) => ({ a: [ax, az], b: [bx, bz], y: railY }));
    porch.railTop = railTop;
    // the porch bench's spot (props stands its bench here): world centre, floor height, yaw (three.js), length
    {
      const [bx, bz] = F.toW(P.bench.x, P.bench.z);
      porch.bench = { x: bx, y: y0 + P.y, z: bz, ry: -(site.ry || 0) + P.bench.ry, len: P.bench.len };
    }
    anchors.porch = porch;
    anchors.porchFloorY = y0 + P.y;
    anchors.cabin = { x: site.x, y: y0, z: site.z, w: 2 * CABIN.HW, d: 2 * CABIN.HD, ridgeY: y0 + c.yTop, eaveY: y0 + c.yEave };
    // a soft pool round the footprint (falls to the screen's lower right by day), a darker band under the porch
    {
      const [px, pz] = F.toW(0, (P.z0 + P.z1) / 2);
      pools.add({ x: site.x, z: site.z, rx: CABIN.HW + 0.35, rz: CABIN.HD + 0.35, ry: -(site.ry || 0), box: true, lean: 0.25 });
      pools.add({ x: px, z: pz, rx: (P.x1 - P.x0) / 2 + 0.3, rz: (P.z1 - P.z0) / 2 + 0.3, ry: -(site.ry || 0), box: true, lean: 0.2, strength: 0.8 });
      for (const k of c.colliders.slice(1)) {
        const [bx, bz] = F.toW(k.x, k.z);
        pools.add({ x: bx, z: bz, rx: 0.55, rz: 0.45, lean: 0.12, strength: 0.9 });
      }
    }

    const door = { open: 0, openGoal: 0 };
    tweens.push(ease(door, 'open', 4), () => (pivot.rotation.y = door.open * 1.75));
    let doorLight = null;
    world.addInteractable({
      id: 'cabin-door', pos: doorPos, r: 0.9, label: 'Open the door', icon: 'door', promptH: 2.15, // over the door head, clear of the farmer
      onInteract() {
        door.openGoal = door.openGoal > 0.5 ? 0 : 1;
        this.label = door.openGoal > 0.5 ? 'Close the door' : 'Open the door';
        // warm light spills out of the open door at night
        if (!doorLight) doorLight = lightAt(toWorld(g, new THREE.Vector3(CABIN.DOOR_U, CABIN.FOOT + 0.9, CABIN.HD + 0.6)), { radius: 4.2, intensity: 0.0 });
        doorLight.intensity = door.openGoal > 0.5 ? 0.9 : 0;
        world.emit('building', { id: 'cabin-door', open: door.openGoal > 0.5 });
      },
    });
    world.addInteractable({
      id: 'porch', pos: porch, r: 1.2, label: 'Sit on the porch', icon: 'sit',
      onInteract(actor) {
        world.emit('building', { id: 'porch', sit: true, pos: porch, actor });
      },
    });
  }

  // ---- windmill ---------------------------------------------------------------------------------
  {
    const site = S.windmill;
    const F = frame(site, L.height(site.x, site.z), 'windmill');
    const { g } = F;
    const m = buildMill(M);
    addPart(g, m.part);
    // door pivot: follow the door face (yaw and lean), then swing about its own vertical
    const dp = new THREE.Group();
    dp.position.copy(m.door.hinge);
    dp.rotation.set(m.door.tilt, m.door.ry, 0, 'YXZ');
    const swing = new THREE.Group();
    dp.add(swing);
    addPart(swing, m.doorPart);
    g.add(dp);
    // sails on a tilted shaft
    const tilt = new THREE.Group();
    tilt.position.copy(m.hub);
    tilt.rotation.x = -MILL.TILT;
    const spin = new THREE.Group();
    tilt.add(spin);
    addPart(spin, m.sailPart);
    g.add(tilt);
    g.updateMatrixWorld(true);
    colliders(F, m.colliders);
    // round C: the mill's lights reach only the wall round each window and the door, so the tower body stays dark
    winLights(F, m.windows, 'windmill', { intensity: 0.85, merge: 2.6, minDot: 0.6, radius: 2.7 });
    const lan = toWorld(g, m.lantern);
    // the mill lantern hangs close to the plaster: a small pool round the door, not a wash over the whole body
    lightAt(lan, { radius: 1.9, color: '#ffd98a', intensity: 4.2, flicker: 0.08, boost: 1.15 });
    const doorFront = toWorld(g, m.doorFront);
    anchors.millDoor = doorFront;
    anchors.millHub = toWorld(g, m.hub);
    anchors.windmill = { x: site.x, y: F.y, z: site.z, hub: anchors.millHub, sailRadius: MILL.SAIL };
    pools.add({ x: site.x, z: site.z, rx: MILL.R_BASE + 0.4, rz: MILL.R_BASE + 0.4, lean: 0.4 });
    world.addZone({ kind: 'windmill', pos: anchors.millHub.clone(), r: 14, gain: 0.8 });

    const sail = { angle: 0.4, speed: 0.6 };
    tweens.push((dt) => {
      const goal = 0.16 + env.windStrength * 1.3;
      sail.speed += (goal - sail.speed) * (1 - Math.exp(-dt * 0.35));
      sail.angle = (sail.angle + sail.speed * dt) % (Math.PI * 2);
      spin.rotation.z = sail.angle;
    });
    anchors.millSails = spin;
    const md = { open: 0, openGoal: 0 };
    tweens.push(ease(md, 'open', 3.5), () => (swing.rotation.y = -md.open * 1.6));
    world.addInteractable({
      id: 'mill-door', pos: doorFront, r: 0.9, label: 'Open the mill door', icon: 'door',
      onInteract() {
        md.openGoal = md.openGoal > 0.5 ? 0 : 1;
        this.label = md.openGoal > 0.5 ? 'Close the mill door' : 'Open the mill door';
        world.emit('building', { id: 'mill-door', open: md.openGoal > 0.5 });
      },
    });
  }

  // ---- chicken run and coop (the coop is merged into the run's part) ------------------------------
  {
    const site = S.run;
    const FR = frame(site, L.height(site.x, site.z), 'run');
    const runPart = new Part('run');
    const r = buildRun(M, FR.ground, { w: site.w, d: site.d, gateU: -2.6 }, runPart);
    FR.g.updateMatrixWorld(true);
    colliders(FR, r.colliders);
    anchors.runGate = toWorld(FR.g, r.gate);
    for (const [u, v, rx, rz] of [[r.feeder.x, r.feeder.z, 0.8, 0.35], [r.dish.x, r.dish.z, 0.38, 0.38]]) {
      const [x, z] = FR.toW(u, v);
      pools.add({ x, z, rx, rz, ry: -(site.ry || 0), lean: 0.12, strength: 0.8 });
    }
    anchors.run = { x: site.x, z: site.z, w: site.w, d: site.d, ry: site.ry, gate: anchors.runGate };

    const cs = S.coop;
    const F = hosted(FR, cs, 0.02, 'coop', COOP_SCALE);
    const { g } = F;
    runPart.pushMatrix(F.S);
    const c = buildCoop(M, F.ground, runPart);
    runPart.pop();
    addPart(FR.g, runPart);
    // pop hatch slides up in its guides
    const hatch = new THREE.Group();
    hatch.position.copy(c.hatch.pos);
    addPart(hatch, c.hatchPart, { castShadow: false });
    g.add(hatch);
    // nest box lid lifts on its hinge
    const lid = new THREE.Group();
    lid.position.copy(c.lid.pos);
    addPart(lid, c.lidPart, { castShadow: false });
    g.add(lid);
    FR.g.updateMatrixWorld(true);
    colliders(F, c.colliders);
    const rampFoot = toWorld(g, c.rampFoot);
    rampFoot.top = toWorld(g, c.rampTop);
    rampFoot.hatch = toWorld(g, c.hatch.pos.clone().add(new THREE.Vector3(0, 0.15, 0)));
    anchors.coopDoor = rampFoot;
    const nest = toWorld(g, c.nest);
    nest.y = L.height(nest.x, nest.z);
    anchors.coopNest = nest;
    // the coop lantern (round C): warms the boards round it at night, with a small, faint pool below
    anchors.coopLantern = toWorld(g, c.lantern);
    lightAt(anchors.coopLantern, { radius: 3.0, color: '#ffd98a', intensity: 1.6, flicker: 0.06, boost: 1.15 });
    anchors.coop = { x: cs.x, y: F.y, z: cs.z, ry: cs.ry, scale: COOP_SCALE, floorY: F.y + c.size.floorY * COOP_SCALE, under: c.under.map(([u, v]) => { const [x, z] = F.toW(u, v); return { x, z }; }) };
    // pools: a soft one round the footprint, a deeper one in the shade under the raised floor
    {
      const k = COOP_SCALE, [nx, nz] = F.toW(c.size.hw + 0.23, 0);
      pools.add({ x: cs.x, z: cs.z, rx: c.size.hw * k + 0.4, rz: c.size.hd * k + 0.4, ry: -(cs.ry || 0), box: true, lean: 0.35 });
      pools.add({ x: cs.x, z: cs.z, rx: c.size.hw * k - 0.05, rz: c.size.hd * k - 0.05, ry: -(cs.ry || 0), box: true, lean: 0.12, strength: 1 });
      pools.add({ x: nx, z: nz, rx: 0.5, rz: 0.85, ry: -(cs.ry || 0), box: true, lean: 0.15, strength: 0.7 });
      const [rx0, rz0] = [anchors.coopDoor.x, anchors.coopDoor.z];
      pools.add({ x: rx0, z: rz0, rx: 0.4, rz: 0.3, ry: -(cs.ry || 0), lean: 0.1, strength: 0.5 });
    }

    const hs = { open: 1, openGoal: 1 };
    tweens.push(ease(hs, 'open', 3), () => (hatch.position.y = c.hatch.pos.y + hs.open * c.hatch.h * 0.95));
    anchors.coopDoor.isOpen = () => hs.openGoal > 0.5;
    world.addInteractable({
      id: 'coop-door', pos: rampFoot, r: 0.8, label: 'Close the hatch', icon: 'hand',
      onInteract() {
        hs.openGoal = hs.openGoal > 0.5 ? 0 : 1;
        this.label = hs.openGoal > 0.5 ? 'Close the hatch' : 'Open the hatch';
        world.emit('building', { id: 'coop-door', open: hs.openGoal > 0.5 });
      },
    });
    const ls = { open: 0, openGoal: 0, timer: 0 };
    tweens.push(ease(ls, 'open', 4), (dt) => {
      lid.rotation.z = ls.open * 1.1;
      if (ls.timer > 0 && (ls.timer -= dt) <= 0) ls.openGoal = 0;
    });
    world.addInteractable({
      id: 'coop-nest', pos: nest, r: 0.8, label: 'Check for eggs', icon: 'hand',
      onInteract() {
        ls.openGoal = 1;
        ls.timer = 3.2;
        world.emit('building', { id: 'coop-nest', open: true });
      },
    });
  }

  // ---- apiary -----------------------------------------------------------------------------------
  {
    const site = S.apiary;
    const F = frame(site, L.height(site.x, site.z), 'apiary');
    // clear(lx, lz, m): is the local spot at least m metres outside every path?
    const clear = (lx, lz, m) => {
      const [x, z] = F.toW(lx, lz);
      const q = L.pathAt(x, z);
      return q.d - q.w > m;
    };
    const a = buildApiary(M, F.ground, { n: site.n, spacing: site.spacing, back: -0.7, clear });
    addPart(F.g, a.part);
    F.g.updateMatrixWorld(true);
    anchors.hives = a.hives.map((h, i) => {
      const v = toWorld(F.g, h.centre);
      v.entrance = toWorld(F.g, h.entrance);
      v.top = v.y + 0.35;
      v.ry = -(site.ry || 0) + h.ry;
      world.addCollider({ x: v.x, z: v.z, r: a.hiveR });
      pools.add({ x: v.x, z: v.z, rx: a.hiveR + 0.08, rz: a.hiveR, ry: v.ry, box: true, lean: 0.3 });
      world.addInteractable({
        id: `hive-${i}`, pos: v.entrance.clone(), r: 0.75, label: 'Listen to the bees', icon: 'hand',
        onInteract() {
          world.emit('building', { id: `hive-${i}`, hive: i, pos: v });
        },
      });
      return v;
    });
    anchors.honeyBench = toWorld(F.g, a.bench);
    const [bx, bz] = F.toW(a.bench.x, a.bench.z);
    world.addCollider({ x: bx, z: bz, hw: 0.78, hd: 0.3, ry: (site.ry || 0) + 0.25 });
    pools.add({ x: bx, z: bz, rx: 0.85, rz: 0.4, ry: -(site.ry || 0) - 0.25, box: true, lean: 0.2, strength: 0.8 });
  }

  // ---- well ---------------------------------------------------------------------------------------
  {
    const site = S.well;
    const F = hosted(cabinHost.F, site, 0, 'well', WELL_SCALE);
    const { g } = F;
    cabinHost.part.pushMatrix(F.S);
    const w = buildWell(M, F.ground, cabinHost.part);
    cabinHost.part.pop();
    const crank = new THREE.Group();
    crank.position.copy(w.crank);
    addPart(crank, w.crankPart, { castShadow: false });
    g.add(crank);
    const rope = new THREE.Group();
    rope.position.copy(w.ropeTop);
    addPart(rope, w.ropePart, { castShadow: false });
    g.add(rope);
    const bucket = new THREE.Group();
    addPart(bucket, w.bucketPart);
    g.add(bucket);
    g.updateMatrixWorld(true);
    colliders(F, w.colliders);
    const crankPos = toWorld(g, new THREE.Vector3(w.crank.x + 0.45, 0, w.crank.z));
    crankPos.y = L.height(crankPos.x, crankPos.z);
    anchors.wellCrank = crankPos;
    anchors.well = { x: site.x, y: F.y, z: site.z, r: w.radius * WELL_SCALE };
    pools.add({ x: site.x, z: site.z, rx: w.radius * WELL_SCALE + 0.22, rz: w.radius * WELL_SCALE + 0.18, lean: 0.3 });
    // crank sequence: lower the bucket, pause, wind it back up
    const st = { depth: 0, phase: 0, t: 0 };
    const MAXD = 1.05;
    tweens.push((dt) => {
      if (st.phase === 1) {
        st.depth = Math.min(MAXD, st.depth + dt * 0.55);
        crank.rotation.x -= dt * 3.2;
        if (st.depth >= MAXD) { st.phase = 2; st.t = 0.7; }
      } else if (st.phase === 2) {
        if ((st.t -= dt) <= 0) st.phase = 3;
      } else if (st.phase === 3) {
        st.depth = Math.max(0, st.depth - dt * 0.42);
        crank.rotation.x += dt * 2.5;
        if (st.depth <= 0) st.phase = 0;
      }
      const len = w.bucketHang + st.depth;
      rope.scale.y = len;
      bucket.position.set(w.ropeTop.x, w.ropeTop.y - len, w.ropeTop.z);
    });
    world.addInteractable({
      id: 'well-crank', pos: crankPos, r: 0.8, label: 'Turn the crank', icon: 'hand',
      onInteract() {
        if (st.phase === 0) st.phase = 1;
        world.emit('building', { id: 'well-crank' });
      },
    });
  }

  // ---- cold frame -------------------------------------------------------------------------------
  {
    const site = S.coldframe;
    const F = hosted(cabinHost.F, site, 0, 'coldframe');
    cabinHost.part.pushMatrix(F.S);
    const cf = buildColdFrame(M, F.ground, cabinHost.part);
    cabinHost.part.pop();
    colliders(F, cf.colliders);
    anchors.coldframe = new THREE.Vector3(site.x, F.y, site.z);
    pools.add({ x: site.x, z: site.z, rx: 1.2, rz: 0.72, ry: -(site.ry || 0), box: true, lean: 0.18, strength: 0.85 });
  }
  // the cabin's merged part now holds the well and the cold frame too
  addPart(cabinHost.F.g, cabinHost.part);
  cabinHost.F.g.updateMatrixWorld(true);

  // ---- sheep shelter ----------------------------------------------------------------------------
  {
    const site = S.shelter;
    const F = frame(site, L.height(site.x, site.z), 'shelter');
    const sh = buildShelter(M, F.ground);
    addPart(F.g, sh.part);
    F.g.updateMatrixWorld(true);
    colliders(F, sh.colliders);
    // round C: the shelter opens to the front (local +z, towards the usual camera), so sheltering sheep face out of
    // it in view; its back (the paddock side) is open too, so the flock walks straight in. Only the ends are walls.
    anchors.shelter = toWorld(F.g, new THREE.Vector3(0, 0, 0));
    anchors.shelter.front = toWorld(F.g, new THREE.Vector3(0, 0, sh.size.hd + 1.4));
    anchors.shelter.ry = -(site.ry || 0);
    anchors.shelter.open = 'front'; // the side the sheep face out of (front points out of it); the back is open too
    anchors.shelter.size = { w: 2 * sh.size.hw, d: 2 * sh.size.hd, top: F.y + sh.size.back + 0.7 };
    anchors.shelter.spots = sh.spots.map(([u, v]) => { const [x, z] = F.toW(u, v); return { x, z }; });
    anchors.shelter.floorY = F.y + sh.size.floor;
    anchors.shelter.trough = (() => { const [x, z] = F.toW(sh.trough.x, sh.trough.z); return { x, y: L.height(x, z) + 0.4, z }; })();
    // the raised plank floor is walkable (sheep step up onto it)
    {
      const { hw, hd, floor } = sh.size;
      const th = -(site.ry || 0), c = Math.cos(th), sn = Math.sin(th);
      const fy = F.y + floor;
      world.addSurface((x, z) => {
        const dx = x - site.x, dz = z - site.z;
        const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
        return Math.abs(lx) < hw - 0.06 && Math.abs(lz) < hd - 0.06 ? fy : null;
      });
    }
    // pools: round the footprint (a cool shadow beside it by day), darker under the roof, under the trough
    pools.add({ x: site.x, z: site.z, rx: sh.size.hw + 0.5, rz: sh.size.hd + 0.5, ry: -(site.ry || 0), box: true, lean: 0.45 });
    pools.add({ x: site.x, z: site.z, rx: sh.size.hw - 0.25, rz: sh.size.hd - 0.2, ry: -(site.ry || 0), box: true, lean: 0.1, strength: 0.7 });
    {
      const [tx, tz] = F.toW(sh.trough.x, sh.trough.z);
      pools.add({ x: tx, z: tz, rx: 0.4, rz: 0.9, ry: -(site.ry || 0), box: true, lean: 0.15, strength: 0.8 });
      const [bx, bz] = F.toW(sh.size.hw + 0.42, 0);
      pools.add({ x: bx, z: bz, rx: 0.42, rz: 1.15, ry: -(site.ry || 0), box: true, lean: 0.2, strength: 0.8 });
    }
  }

  // ---- chimney smoke ----------------------------------------------------------------------------
  const smoke = new Smoke(scene, anchors.chimney);
  smoke.warm(env, 7);

  const api = {
    anchors,
    windows,
    ...anchors,
    update(dt, t) {
      nightShade(nightAmount(env.hour));
      const snow = Math.min(1, env.snowCover || 0);
      if (Math.abs(snow - lastSnow) > 0.01) {
        lastSnow = snow;
        for (const m of lamps) {
          const b = 1 + (m.boost - 1) * (1 - snow);
          m.l.intensity = m.I * (1 - 0.55 * snow);
          m.l.radius = m.R * (1 - 0.22 * snow);
          for (let j = 0; j < 3; j++) m.l.color[j] = m.base[j] * b;
        }
      }
      for (const f of tweens) f(dt, t);
      smoke.update(dt, env);
    },
  };
  return api;
}
