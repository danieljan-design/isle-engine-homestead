import * as THREE from 'three';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The high top-down view: an orthographic camera at a fixed tilt that snaps to whole art pixels.
 * Rendering from the snapped spot keeps still things from shimmering; the leftover fraction of a
 * pixel goes to the upscale pass, so the camera still glides smoothly.
 *
 * Set goals (goal.target, goal.azimuth, goal.ppu) and the rig eases towards them.
 */
export class CameraRig {
  /** the rig the light follows (the last one made; env.js reads its azimuth so the sun stays upper-left on screen) */
  static active = null;

  constructor() {
    CameraRig.active = this;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 900);
    this.camera.layers.set(0);
    this.target = new THREE.Vector3(0, 0, 0);
    this.azimuth = 45; // degrees; 45 = looking from the south-east towards the north-west
    this.elevation = 30; // degrees above the ground plane
    this.ppu = 20; // art pixels per world unit (metre). Bigger = closer.
    this.goal = { target: new THREE.Vector3(), azimuth: 45, ppu: 20, elevation: 30 };
    this.ease = { target: 6, azimuth: 7, ppu: 6 };
    this.dist = 300;
    this.snap = true;
    this.minPPU = 3;
    this.maxPPU = 48;
    // outputs for the engine
    this.pixOrigin = new THREE.Vector2();
    this.shift = new THREE.Vector2();
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this._snapped = new THREE.Vector3();
  }

  /** Jump straight to the goals (no easing). */
  cut() {
    this.target.copy(this.goal.target);
    this.azimuth = this.goal.azimuth;
    this.ppu = this.goal.ppu;
    this.elevation = this.goal.elevation;
  }

  update(dt) {
    const k = (rate) => 1 - Math.exp(-rate * dt);
    this.target.lerp(this.goal.target, k(this.ease.target));
    let da = ((this.goal.azimuth - this.azimuth + 540) % 360) - 180;
    this.azimuth += da * k(this.ease.azimuth);
    if (Math.abs(da) < 0.01) this.azimuth = this.goal.azimuth;
    this.goal.ppu = THREE.MathUtils.clamp(this.goal.ppu, this.minPPU, this.maxPPU);
    // zoom eases in log space so it feels even
    const lp = Math.log(this.ppu) + (Math.log(this.goal.ppu) - Math.log(this.ppu)) * k(this.ease.ppu);
    this.ppu = Math.exp(lp);
    if (Math.abs(this.ppu - this.goal.ppu) < 0.002) this.ppu = this.goal.ppu;
    this.elevation += (this.goal.elevation - this.elevation) * k(4);
  }

  /**
   * Ground directions of the screen for a camera at azimuth az (degrees), written into
   * `out` = { lx, lz, fx, fz }: screen-left (lx, lz) and away from the camera, i.e. screen-up (fx, fz).
   * Allocation-free; env.js uses it to keep the key light in the upper-left of the screen.
   */
  static screenAxes(az, out) {
    const a = az * DEG;
    out.lx = -Math.cos(a);
    out.lz = Math.sin(a);
    out.fx = -Math.sin(a);
    out.fz = -Math.cos(a);
    return out;
  }

  /** Screen-aligned ground directions (for panning and for walking relative to the view). */
  groundAxes() {
    const a = this.azimuth * DEG;
    // forward on the ground = away from the camera
    const fwd = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
    const right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    return { fwd, right };
  }

  /**
   * Point the camera for a low-res target of w x h art pixels (including the margin).
   * Fills pixOrigin (world-locked whole-pixel offset) and shift (sub-pixel remainder + margin).
   */
  apply(w, h, margin) {
    const a = this.azimuth * DEG;
    const e = this.elevation * DEG;
    const off = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    this.forward.copy(off).multiplyScalar(-1);
    this.right.crossVectors(this.forward, UP).normalize();
    this.up.crossVectors(this.right, this.forward).normalize();

    const texel = 1 / this.ppu;
    const tx = this.target.dot(this.right) / texel;
    const ty = this.target.dot(this.up) / texel;
    const sx = this.snap ? Math.round(tx) : tx;
    const sy = this.snap ? Math.round(ty) : ty;
    this._snapped
      .copy(this.target)
      .addScaledVector(this.right, (sx - tx) * texel)
      .addScaledVector(this.up, (sy - ty) * texel);

    const cam = this.camera;
    cam.position.copy(this._snapped).addScaledVector(off, this.dist);
    cam.up.copy(UP);
    cam.lookAt(this._snapped);
    const hw = (w / 2) * texel;
    const hh = (h / 2) * texel;
    cam.left = -hw;
    cam.right = hw;
    cam.top = hh;
    cam.bottom = -hh;
    cam.near = 1;
    cam.far = this.dist * 2 + 200;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);

    this.pixOrigin.set(sx, sy);
    this.shift.set(margin + (tx - sx), margin + (ty - sy));
  }

  /** World point -> output pixel (CSS px, top-left origin) for HUD markers. */
  project(p, cssW, cssH) {
    const v = p.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * cssW, y: (-v.y * 0.5 + 0.5) * cssH, z: v.z };
  }

  /** Ray from a CSS pixel into the world (for clicking things). */
  ray(cssX, cssY, cssW, cssH) {
    const ndc = new THREE.Vector2((cssX / cssW) * 2 - 1, -(cssY / cssH) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    return rc.ray;
  }
}
