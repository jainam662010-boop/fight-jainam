import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector3,
} from 'three';

function createGlowSpriteTex(): CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.28, 'rgba(255,248,220,0.9)');
  grad.addColorStop(0.62, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Freezes simulation briefly on heavy combat impact. Feed it raw dt. */
export class HitStop {
  private left = 0;
  hit(seconds: number): void {
    this.left = Math.max(this.left, seconds);
  }
  step(dt: number): number {
    if (this.left <= 0) return dt;
    this.left -= dt;
    return dt * 0.06;
  }
}

/** Trauma-based screen shake & subtle FOV punch layered on top of the camera. */
export class CameraFeel {
  private trauma = 0;
  private kick = 0;
  private time = 0;
  private offset = new Vector3();
  private savedQ = new Quaternion();
  private savedKick = 0;
  private applied = false;

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }
  punch(degrees: number): void {
    this.kick = Math.max(this.kick, degrees);
  }

  restore(cam: PerspectiveCamera): void {
    if (!this.applied) return;
    cam.position.sub(this.offset);
    cam.quaternion.copy(this.savedQ);
    cam.fov += this.savedKick;
    cam.updateProjectionMatrix();
    this.applied = false;
  }

  apply(cam: PerspectiveCamera, dt: number): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    this.kick *= Math.exp(-10 * dt);
    const s = this.trauma * this.trauma;
    const n = (f: number, p: number) => Math.sin(this.time * f + p);
    this.offset.set(n(47, 0), n(53, 2), n(41, 4)).multiplyScalar(0.16 * s);
    this.savedQ.copy(cam.quaternion);
    this.savedKick = this.kick;
    cam.position.add(this.offset);
    cam.rotateZ(n(37, 1) * 0.028 * s);
    cam.fov -= this.kick;
    cam.updateProjectionMatrix();
    this.applied = true;
  }
}

/**
 * Zero-allocation, mobile-friendly pooled particle system (single GPU Points buffer).
 * Reuses fixed slots across sparks, snow/rock debris, crimson embers, and footstep dust
 * so phones never stutter from BufferGeometry/Material GC spikes.
 */
export class Bursts {
  private readonly max = 320;
  private cursor = 0;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly grav: Float32Array;
  private readonly baseR: Float32Array;
  private readonly baseG: Float32Array;
  private readonly baseB: Float32Array;
  private readonly posAttr: BufferAttribute;
  private readonly colAttr: BufferAttribute;
  private readonly points: Points;

  constructor(private scene: Scene) {
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.age = new Float32Array(this.max);
    this.life = new Float32Array(this.max);
    this.grav = new Float32Array(this.max);
    this.baseR = new Float32Array(this.max);
    this.baseG = new Float32Array(this.max);
    this.baseB = new Float32Array(this.max);

    for (let i = 0; i < this.max; i += 1) {
      this.pos[i * 3 + 1] = -999;
      this.age[i] = 1;
      this.life[i] = 0;
    }

    const geo = new BufferGeometry();
    this.posAttr = new BufferAttribute(this.pos, 3);
    this.colAttr = new BufferAttribute(this.col, 3);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    const glowTex = createGlowSpriteTex();
    const mat = new PointsMaterial({
      size: 0.42,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.points = new Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  /** Move the pooled particle buffer to the active arena scene on map switch! */
  setScene(nextScene: Scene): void {
    if (this.scene === nextScene) return;
    this.scene.remove(this.points);
    nextScene.add(this.points);
    this.scene = nextScene;
  }

  spawn(at: Vector3, color: number, count = 24, speed = 3.2, _size = 0.09, life = 0.48, gravity = 9): void {
    const r = ((color >> 16) & 255) / 255;
    const g = ((color >> 8) & 255) / 255;
    const b = (color & 255) / 255;
    const n = Math.min(count, 64);

    for (let k = 0; k < n; k += 1) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.38 + Math.random() * 0.62);
      this.pos[i3] = at.x + (Math.random() - 0.5) * 0.18;
      this.pos[i3 + 1] = at.y + Math.random() * 0.12;
      this.pos[i3 + 2] = at.z + (Math.random() - 0.5) * 0.18;
      this.vel[i3] = Math.cos(a) * v;
      this.vel[i3 + 1] = Math.random() * v * 0.85 + 0.3;
      this.vel[i3 + 2] = Math.sin(a) * v;
      this.baseR[i] = r;
      this.baseG[i] = g;
      this.baseB[i] = b;
      this.col[i3] = r;
      this.col[i3 + 1] = g;
      this.col[i3 + 2] = b;
      this.age[i] = 0;
      this.life[i] = life * (0.7 + Math.random() * 0.5);
      this.grav[i] = gravity;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
  }

  update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.max; i += 1) {
      if (this.life[i]! <= 0) continue;
      dirty = true;
      const i3 = i * 3;
      this.age[i] = this.age[i]! + dt;
      if (this.age[i]! >= this.life[i]!) {
        this.life[i] = 0;
        this.pos[i3 + 1] = -999;
        continue;
      }
      this.vel[i3 + 1] = this.vel[i3 + 1]! - this.grav[i]! * dt;
      this.pos[i3] = this.pos[i3]! + this.vel[i3]! * dt;
      this.pos[i3 + 1] = this.pos[i3 + 1]! + this.vel[i3 + 1]! * dt;
      this.pos[i3 + 2] = this.pos[i3 + 2]! + this.vel[i3 + 2]! * dt;
      const fade = 1 - this.age[i]! / this.life[i]!;
      this.col[i3] = this.baseR[i]! * fade;
      this.col[i3 + 1] = this.baseG[i]! * fade;
      this.col[i3 + 2] = this.baseB[i]! * fade;
    }
    if (dirty) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    }
  }
}
