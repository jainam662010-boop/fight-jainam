import { Vector3, type PerspectiveCamera } from 'three';
import type { MapId } from '../arena/maps';

export type LocalCameraSide = 'p1' | 'p2';
export type CameraMode = 'behind' | 'side';

/**
 * Third-person duel camera with two modes:
 * - 'side' (default): Low, side-on framing keeps both fighters visible.
 * - 'behind': The original over-the-shoulder view, available with C.
 */
export class SmartArenaCamera {
  private readonly target = new Vector3(0, 1.35, 0);
  private readonly desiredPos = new Vector3();
  private readonly desiredTarget = new Vector3();
  private localSide: LocalCameraSide = 'p1';
  private mode: CameraMode = 'side';
  private currentYaw = 0;
  private initialized = false;

  setLocalSide(side: LocalCameraSide): void {
    this.localSide = side;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  toggleMode(): CameraMode {
    this.mode = this.mode === 'behind' ? 'side' : 'behind';
    this.initialized = false;
    return this.mode;
  }

  get currentMode(): CameraMode {
    return this.mode;
  }

  /** Yaw of the camera look direction so WASD / joystick always move relative to screen! */
  get baseYaw(): number {
    return this.currentYaw;
  }

  reset(): void {
    this.initialized = false;
  }

  private smoothYaw(targetYaw: number, dt: number): void {
    const diff = Math.atan2(Math.sin(targetYaw - this.currentYaw), Math.cos(targetYaw - this.currentYaw));
    this.currentYaw += diff * (1 - Math.exp(-7 * Math.min(dt, 0.1)));
  }

  private updateLens(camera: PerspectiveCamera, aspect: number, targetFov: number, dt: number): void {
    const k = 1 - Math.exp(-7 * Math.min(dt, 0.1));
    const fov = camera.fov + (targetFov - camera.fov) * k;
    if (Math.abs(camera.aspect - aspect) > 0.001 || Math.abs(camera.fov - fov) > 0.01) {
      camera.aspect = aspect;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  update(
    camera: PerspectiveCamera,
    p1Pos: Vector3,
    p2Pos: Vector3,
    mapId: MapId,
    aspect: number,
    dt: number,
  ): void {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;

    if (this.mode === 'behind') {
      const me = this.localSide === 'p1' ? p1Pos : p2Pos;
      const foe = this.localSide === 'p1' ? p2Pos : p1Pos;
      const dx = foe.x - me.x;
      const dz = foe.z - me.z;
      const len = Math.hypot(dx, dz) || 1;
      const fx = dx / len;
      const fz = dz / len;
      // Right vector for slight over-the-shoulder offset so your fighter doesn't block the enemy!
      const rx = -fz;
      const rz = fx;

      const backDist = safeAspect < 1 ? 6.2 : 5.4;
      const height = safeAspect < 1 ? 3.2 : 2.65;
      const shoulderOffset = 0.85;

      this.desiredPos.set(
        me.x - fx * backDist + rx * shoulderOffset,
        me.y + height,
        me.z - fz * backDist + rz * shoulderOffset,
      );

      // Clamp inside arena radius so behind-player camera never clips behind walls/pillars!
      const maxR = mapId === 'war-arena' ? 11.4 : 15.8;
      const pr = Math.hypot(this.desiredPos.x, this.desiredPos.z);
      if (pr > maxR) {
        this.desiredPos.x = (this.desiredPos.x / pr) * maxR;
        this.desiredPos.z = (this.desiredPos.z / pr) * maxR;
      }

      // Look ahead past your fighter straight at the opponent.
      this.desiredTarget.set(
        me.x * 0.25 + foe.x * 0.75,
        Math.max(1.25, foe.y + 1.35),
        me.z * 0.25 + foe.z * 0.75,
      );

      // Match camera yaw so forward input (W / joystick up) always runs straight toward foe!
      this.smoothYaw(Math.atan2(-fx, -fz), dt);

      if (!this.initialized) {
        this.target.copy(this.desiredTarget);
        camera.position.copy(this.desiredPos);
        this.initialized = true;
      } else {
        const k = 1 - Math.exp(-7.5 * Math.min(dt, 0.1));
        this.target.lerp(this.desiredTarget, k);
        camera.position.lerp(this.desiredPos, k);
      }

      const targetFov = safeAspect < 1 ? 58 : safeAspect > 2.0 ? 50 : 48;
      this.updateLens(camera, safeAspect, targetFov, dt);
      camera.lookAt(this.target);
      return;
    }

    // Classic side arena camera (keeps both fighters framed from a distance).
    const midX = (p1Pos.x + p2Pos.x) * 0.5;
    const midZ = (p1Pos.z + p2Pos.z) * 0.5;
    const separation = Math.hypot(p1Pos.x - p2Pos.x, p1Pos.z - p2Pos.z);
    const targetFov = 45;
    const horizontalHalfTangent = Math.tan((targetFov * Math.PI) / 360) * safeAspect;
    const span = separation + 2.4;
    const fitDistance = span / Math.max(0.2, horizontalHalfTangent * 2) * 1.08;
    const dist = Math.max(7.0, Math.min(mapId === 'war-arena' ? 22 : 24, fitDistance));
    // Arena 2's floor is raised; aim relative to the fighters' ground height
    // so their heads stay clear of the HUD in both desktop and wide-phone views.
    const targetY = (p1Pos.y + p2Pos.y) * 0.5 + 1.2;
    const height = targetY + Math.tan((12 * Math.PI) / 180) * dist;
    const az = 0;
    this.smoothYaw(az, dt);

    this.desiredTarget.set(midX, targetY, midZ);
    this.desiredPos.set(
      midX + Math.sin(az) * dist,
      height,
      midZ + Math.cos(az) * dist,
    );

    if (!this.initialized) {
      this.target.copy(this.desiredTarget);
      camera.position.copy(this.desiredPos);
      this.initialized = true;
    } else {
      const k = 1 - Math.exp(-6.5 * Math.min(dt, 0.1));
      this.target.lerp(this.desiredTarget, k);
      camera.position.lerp(this.desiredPos, k);
    }
    this.updateLens(camera, safeAspect, targetFov, dt);
    camera.lookAt(this.target);
  }
}
