/**
 * Pure camera-framing math for the single authored arena camera.
 *
 * Landscape 16:9 and wider keeps the designed pitch, target, and vertical
 * FOV. Narrower viewports ease the lens wider and dolly back along the same
 * sight line so the arena stays readable on tablets and portrait phones
 * without changing the scene composition.
 */

export interface CameraPose {
  readonly position: readonly [x: number, y: number, z: number];
  readonly target: readonly [x: number, y: number, z: number];
  readonly fov: number;
}

export const CAMERA_RIG = {
  position: [0, 8.4, 22.6] as const,
  target: [0, 1.7, -3.2] as const,
  fov: 42,
  near: 0.15,
  far: 760,
  /** Aspect at or above this uses the authored landscape pose. */
  landscapeAspect: 16 / 9,
  /** The lens eases from the authored FOV to this value as aspect narrows. */
  narrowFov: 50,
  /** Aspect range over which the lens widens; below it the FOV is held. */
  lensEaseRange: [1.5, 1.05] as const,
  /** Horizontal half-width we try to preserve at the look-at plane. */
  framedHalfWidth: 15.2,
  maxLandscapeDistance: 44,
  maxNarrowDistance: 60,
} as const;

const BASE_TARGET = CAMERA_RIG.target;
const BASE_OFFSET = [
  CAMERA_RIG.position[0] - BASE_TARGET[0],
  CAMERA_RIG.position[1] - BASE_TARGET[1],
  CAMERA_RIG.position[2] - BASE_TARGET[2],
] as const;
const BASE_DISTANCE = Math.hypot(...BASE_OFFSET);
const OFFSET_UNIT = [
  BASE_OFFSET[0] / BASE_DISTANCE,
  BASE_OFFSET[1] / BASE_DISTANCE,
  BASE_OFFSET[2] / BASE_DISTANCE,
] as const;

const DEG_TO_RAD = Math.PI / 180;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(Math.max((value - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

export function computeCameraPose(aspect: number): CameraPose {
  const safeAspect =
    Number.isFinite(aspect) && aspect > 0
      ? Math.min(Math.max(aspect, 0.42), 3.6)
      : CAMERA_RIG.landscapeAspect;

  let fov: number = CAMERA_RIG.fov;
  let distance: number = BASE_DISTANCE;

  if (safeAspect < CAMERA_RIG.landscapeAspect) {
    const [easeStart, easeEnd] = CAMERA_RIG.lensEaseRange;
    const ease = smoothstep(easeStart, easeEnd, safeAspect);
    fov = CAMERA_RIG.fov + (CAMERA_RIG.narrowFov - CAMERA_RIG.fov) * ease;

    const requiredDistance =
      CAMERA_RIG.framedHalfWidth / (Math.tan((fov * DEG_TO_RAD) / 2) * safeAspect);
    const maxDistance =
      safeAspect >= 1 ? CAMERA_RIG.maxLandscapeDistance : CAMERA_RIG.maxNarrowDistance;
    distance = Math.min(Math.max(BASE_DISTANCE, requiredDistance), maxDistance);
  }

  return {
    position: [
      BASE_TARGET[0] + OFFSET_UNIT[0] * distance,
      BASE_TARGET[1] + OFFSET_UNIT[1] * distance,
      BASE_TARGET[2] + OFFSET_UNIT[2] * distance,
    ],
    target: BASE_TARGET,
    fov,
  };
}

export { BASE_DISTANCE };
