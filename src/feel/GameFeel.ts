import {
  BufferAttribute,
  BufferGeometry,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Quaternion,
  Scene,
  Vector3,
} from 'three';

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

/** Lightweight particle burst pool (snow chips, parry sparks, earthshatter debris). */
export class Bursts {
  private live: { pts: Points; vel: Float32Array; age: number; life: number; g: number }[] = [];
  constructor(private readonly scene: Scene) {}

  spawn(at: Vector3, color: number, count = 24, speed = 3.2, size = 0.09, life = 0.48, gravity = 9): void {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      pos.set([at.x, at.y, at.z], i * 3);
      vel.set([Math.cos(a) * v, Math.random() * v * 0.85, Math.sin(a) * v], i * 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    const mat = new PointsMaterial({ color, size, transparent: true, depthWrite: false });
    const pts = new Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.live.push({ pts, vel, age: 0, life, g: gravity });
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i]!;
      const attr = b.pts.geometry.getAttribute('position') as BufferAttribute;
      const a = attr.array as Float32Array;
      b.age += dt;
      for (let j = 0; j < a.length; j += 3) {
        b.vel[j + 1] = b.vel[j + 1]! - b.g * dt;
        a[j] = a[j]! + b.vel[j]! * dt;
        a[j + 1] = a[j + 1]! + b.vel[j + 1]! * dt;
        a[j + 2] = a[j + 2]! + b.vel[j + 2]! * dt;
      }
      attr.needsUpdate = true;
      (b.pts.material as PointsMaterial).opacity = Math.max(0, 1 - b.age / b.life);
      if (b.age >= b.life) {
        this.scene.remove(b.pts);
        b.pts.geometry.dispose();
        (b.pts.material as PointsMaterial).dispose();
        this.live.splice(i, 1);
      }
    }
  }
}
