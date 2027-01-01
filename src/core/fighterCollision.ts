export interface BodyPos {
  x: number;
  z: number;
}

export const DEFAULT_FIGHTER_MIN_DISTANCE = 1.25;

/**
 * Enforces a circular body-radius separation between two fighters so their
 * meshes never walk inside or coincide with each other.
 */
export function separateFighters(
  a: BodyPos,
  b: BodyPos,
  minDistance: number = DEFAULT_FIGHTER_MIN_DISTANCE,
  clamp?: (x: number, z: number) => BodyPos,
): { a: BodyPos; b: BodyPos; separated: boolean } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= minDistance) {
    return { a: { x: a.x, z: a.z }, b: { x: b.x, z: b.z }, separated: false };
  }
  const nx = dist > 1e-5 ? dx / dist : 1;
  const nz = dist > 1e-5 ? dz / dist : 0;
  const push = (minDistance - dist) * 0.5;
  const nextA = clamp ? clamp(a.x - nx * push, a.z - nz * push) : { x: a.x - nx * push, z: a.z - nz * push };
  const nextB = clamp ? clamp(b.x + nx * push, b.z + nz * push) : { x: b.x + nx * push, z: b.z + nz * push };
  return { a: nextA, b: nextB, separated: true };
}
