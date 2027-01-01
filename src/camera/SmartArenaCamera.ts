import { Vector3, type PerspectiveCamera } from 'three';
import type { MapId } from '../arena/maps';

export type LocalCameraSide = 'p1' | 'p2';
export type CameraMode = 'behind' | 'side';

/**
 * Third-person duel camera with two modes:
 * - 'side' (default): Stable broadcast framing keeps both fighters visible while moving.
 * - 'behind': The closer over-the-shoulder option, available with C.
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
    return this.mode;
  }

  /** Continue the live camera from a cinematic pose without a hard cut. */
  seedPose(camera: PerspectiveCamera, lookAt: Vector3): void {
    this.target.copy(lookAt);
    const direction = camera.getWorldDirection(new Vector3());
    this.currentYaw = Math.atan2(-direction.x, -direction.z);
    this.initialized = true;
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

      const isWidePhone = safeAspect > 1.9;
      const backDist = safeAspect < 1 ? 7.4 : isWidePhone ? 5.9 : 6.1;
      const height = safeAspect < 1 ? 3.3 : isWidePhone ? 3.1 : 2.95;
      // Offset comfortably to the right so your fighter frames the left third while the
      // opponent stays completely clear of your sword/head AND clear of phone touch buttons!
      const shoulderOffset = safeAspect < 1 ? 1.15 : 1.75;

      this.desiredPos.set(
        me.x - fx * backDist + rx * shoulderOffset,
        me.y + height,
        me.z - fz * backDist + rz * shoulderOffset,
      );

      // Keep camera inside the open inner ring so foreground ruin blocks never clip into view!
      const maxR = mapId === 'war-arena' ? 10.6 : 11.4;
      const pr = Math.hypot(this.desiredPos.x, this.desiredPos.z);
      if (pr > maxR) {
        this.desiredPos.x = (this.desiredPos.x / pr) * maxR;
        this.desiredPos.z = (this.desiredPos.z / pr) * maxR;
      }

      // Frame from boots to horizon, keeping the opponent centered & crisp.
      const avgY = (me.y + foe.y) * 0.5;
      this.desiredTarget.set(
        me.x * 0.36 + foe.x * 0.64,
        Math.max(1.1, avgY + 1.12),
        me.z * 0.36 + foe.z * 0.64,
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

      const targetFov = safeAspect < 1 ? 58 : isWidePhone ? 51 : 48;
      this.updateLens(camera, safeAspect, targetFov, dt);
      camera.lookAt(this.target);
      return;
    }

    // Side arena duel camera: frames both fighters inside the central ~62% of the screen
    // so neither fighter is hidden behind touch buttons or clipped under the top Fight HUD.
    const midX = (p1Pos.x + p2Pos.x) * 0.5;
    const midZ = (p1Pos.z + p2Pos.z) * 0.5;
    const separation = Math.hypot(p1Pos.x - p2Pos.x, p1Pos.z - p2Pos.z);
    const isWidePhone = safeAspect > 1.9;
    const targetFov = isWidePhone ? 46 : 44;
    const horizontalHalfTangent = Math.tan((targetFov * Math.PI) / 360) * safeAspect;
    const margin = isWidePhone ? 8.8 : 5.6;
    const span = separation + margin;
    const fitDistance = span / Math.max(0.2, horizontalHalfTangent * 2);
    const maxDist = mapId === 'war-arena' ? 22 : 25;
    const dist = Math.max(10.8, Math.min(maxDist, fitDistance));

    const avgY = (p1Pos.y + p2Pos.y) * 0.5;
    const targetY = avgY + 1.05;
    const height = avgY + Math.max(2.7, Math.tan((10.5 * Math.PI) / 180) * dist + 1.1);
    // Align slightly off-center (3/4 broadcast angle) through open pillar gaps for richer 3D depth.
    const baseAz = mapId === 'war-arena' ? Math.PI / 6 : 0.16;
    const az = baseAz + (this.localSide === 'p2' ? Math.PI : 0);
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
