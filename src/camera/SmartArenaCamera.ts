import { Vector3, type PerspectiveCamera } from 'three';
import type { MapId } from '../arena/maps';

export type LocalCameraSide = 'p1' | 'p2';
export type CameraMode = 'behind' | 'side';

/**
 * Third-person duel camera with two modes:
 * - 'behind' (default): Fixed cinematic camera behind the local player looking toward the opponent.
 * - 'side': Classic wide arena view keeping both fighters visible.
 */
export class SmartArenaCamera {
  private readonly target = new Vector3(0, 1.35, 0);
  private readonly desiredPos = new Vector3();
  private readonly desiredTarget = new Vector3();
  private localSide: LocalCameraSide = 'p1';
  private mode: CameraMode = 'behind';
  private currentYaw = 0;
  private initialized = false;
  private powerCineTimer = 0;
  private powerCineDuration = 0.72;
  private powerCineCaster: LocalCameraSide = 'p1';

  setLocalSide(side: LocalCameraSide): void {
    this.localSide = side;
    this.initialized = false;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.initialized = false;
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
    this.powerCineTimer = 0;
  }

  /** Brief heroic low-angle push-in on signature power uses (visual only; never blocks controls!). */
  triggerPowerCinematic(caster: LocalCameraSide, duration = 0.72): void {
    this.powerCineCaster = caster;
    this.powerCineDuration = Math.max(0.25, duration);
    this.powerCineTimer = this.powerCineDuration;
  }

  get isPowerCinematicActive(): boolean {
    return this.powerCineTimer > 0;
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

    // Power-use heroic low-angle push-in (purely visual; smoothly returns to normal combat view).
    if (this.powerCineTimer > 0) {
      this.powerCineTimer = Math.max(0, this.powerCineTimer - Math.min(dt, 0.1));
      const caster = this.powerCineCaster === 'p1' ? p1Pos : p2Pos;
      const foe = this.powerCineCaster === 'p1' ? p2Pos : p1Pos;
      const dx = foe.x - caster.x;
      const dz = foe.z - caster.z;
      const len = Math.hypot(dx, dz) || 1;
      const fx = dx / len;
      const fz = dz / len;
      const rx = -fz;
      const rz = fx;
      const phase = 1 - this.powerCineTimer / this.powerCineDuration;
      const arc = Math.sin(phase * Math.PI) * 1.1;
      const dist = safeAspect < 1 ? 4.8 : 4.1;
      this.desiredPos.set(
        caster.x - fx * dist + rx * (1.85 + arc),
        caster.y + 1.55,
        caster.z - fz * dist + rz * (1.85 + arc),
      );
      const maxR = mapId === 'war-arena' ? 11.4 : 15.8;
      const pr = Math.hypot(this.desiredPos.x, this.desiredPos.z);
      if (pr > maxR) {
        this.desiredPos.x = (this.desiredPos.x / pr) * maxR;
        this.desiredPos.z = (this.desiredPos.z / pr) * maxR;
      }
      this.desiredTarget.set(
        caster.x * 0.72 + foe.x * 0.28,
        caster.y + 1.32,
        caster.z * 0.72 + foe.z * 0.28,
      );
      const k = 1 - Math.exp(-9.5 * Math.min(dt, 0.1));
      this.target.lerp(this.desiredTarget, k);
      camera.position.lerp(this.desiredPos, k);
      camera.lookAt(this.target);
      return;
    }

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
      this.currentYaw = Math.atan2(-fx, -fz);

      if (!this.initialized) {
        this.target.copy(this.desiredTarget);
        camera.position.copy(this.desiredPos);
        this.initialized = true;
      } else {
        const k = 1 - Math.exp(-7.5 * Math.min(dt, 0.1));
        this.target.lerp(this.desiredTarget, k);
        camera.position.lerp(this.desiredPos, k);
      }

      const targetFov = safeAspect < 1 ? 58 : safeAspect > 2.0 ? 56 : 52;
      if (Math.abs(camera.aspect - safeAspect) > 0.001 || camera.fov !== targetFov) {
        camera.aspect = safeAspect;
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(this.target);
      return;
    }

    // Classic side arena camera (keeps both fighters framed from a distance).
    const midX = (p1Pos.x + p2Pos.x) * 0.5;
    const midZ = (p1Pos.z + p2Pos.z) * 0.5;
    const separation = Math.hypot(p1Pos.x - p2Pos.x, p1Pos.z - p2Pos.z);
    const portraitBoost = safeAspect < 1 ? 1.35 : 1.0;
    const baseDist = mapId === 'frostspire' ? 14.5 : 15.8;
    const dist = Math.min(
      mapId === 'frostspire' ? 24.5 : 21.0,
      Math.max(baseDist, (baseDist * 0.68 + separation * 0.78) * portraitBoost),
    );
    const height = mapId === 'frostspire' ? 5.6 + dist * 0.24 : 5.4 + dist * 0.24;
    const baseAzimuth = mapId === 'war-arena' ? Math.PI / 6 : 0;
    const sideOffset = this.localSide === 'p2' ? Math.PI : 0;
    const az = baseAzimuth + sideOffset;
    this.currentYaw = az;

    const clampedMidX = Math.max(-5.5, Math.min(5.5, midX * 0.55));
    const clampedMidZ = Math.max(-3.5, Math.min(3.5, midZ * 0.45));
    this.desiredTarget.set(clampedMidX, 1.35, clampedMidZ);
    this.desiredPos.set(
      clampedMidX + Math.sin(az) * dist,
      Math.max(4.5, height),
      clampedMidZ + Math.cos(az) * dist,
    );

    if (!this.initialized) {
      this.target.copy(this.desiredTarget);
      camera.position.copy(this.desiredPos);
      this.initialized = true;
    } else {
      const k = 1 - Math.exp(-5.5 * Math.min(dt, 0.1));
      this.target.lerp(this.desiredTarget, k);
      camera.position.lerp(this.desiredPos, k);
    }
    const targetFov = safeAspect < 1 ? 50 : mapId === 'war-arena' ? 44 : 42;
    if (Math.abs(camera.aspect - safeAspect) > 0.001 || camera.fov !== targetFov) {
      camera.aspect = safeAspect;
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(this.target);
  }
}
