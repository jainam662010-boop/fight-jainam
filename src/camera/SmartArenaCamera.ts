import { Vector3, type PerspectiveCamera } from 'three';
import type { MapId } from '../arena/maps';

export type LocalCameraSide = 'p1' | 'p2';

/**
 * Dynamic framing camera that keeps both fighters comfortably visible,
 * clamps safely away from arena walls/pillars so it never clips through scenery,
 * and supports flipped perspective for P2 online play.
 */
export class SmartArenaCamera {
  private readonly target = new Vector3(0, 1.35, 0);
  private readonly desiredPos = new Vector3();
  private readonly desiredTarget = new Vector3();
  private localSide: LocalCameraSide = 'p1';
  private initialized = false;

  setLocalSide(side: LocalCameraSide): void {
    this.localSide = side;
  }

  get baseYaw(): number {
    return this.localSide === 'p1' ? 0 : Math.PI;
  }

  reset(): void {
    this.initialized = false;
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
    const midX = (p1Pos.x + p2Pos.x) * 0.5;
    const midZ = (p1Pos.z + p2Pos.z) * 0.5;
    const separation = Math.hypot(p1Pos.x - p2Pos.x, p1Pos.z - p2Pos.z);

    // Keep distance generous when fighters spread out and tighter in close duels.
    const portraitBoost = safeAspect < 1 ? 1.35 : 1.0;
    const baseDist = mapId === 'frostspire' ? 14.5 : 15.8;
    const dist = Math.min(
      mapId === 'frostspire' ? 24.5 : 21.0,
      Math.max(baseDist, (baseDist * 0.68 + separation * 0.78) * portraitBoost),
    );
    const height = mapId === 'frostspire' ? 5.6 + dist * 0.24 : 5.4 + dist * 0.24;

    // On Sundered Sanctum, aim straight through the 60-deg pillar gap (PI/6).
    const baseAzimuth = mapId === 'war-arena' ? Math.PI / 6 : 0;
    const sideOffset = this.localSide === 'p2' ? Math.PI : 0;
    const az = baseAzimuth + sideOffset;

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

    camera.aspect = safeAspect;
    camera.fov = safeAspect < 1 ? 50 : mapId === 'war-arena' ? 44 : 42;
    camera.lookAt(this.target);
    camera.updateProjectionMatrix();
  }
}
