import { describe, expect, it } from 'vitest';
import { DEFAULT_FIGHTER_MIN_DISTANCE, separateFighters } from '../src/core/fighterCollision';

describe('fighterCollision (body radius separation)', () => {
  it('separates overlapping fighters symmetrically to minDistance', () => {
    const res = separateFighters({ x: 0, z: 0 }, { x: 0.4, z: 0 }, 1.25);
    expect(res.separated).toBe(true);
    const dist = Math.hypot(res.b.x - res.a.x, res.b.z - res.a.z);
    expect(dist).toBeCloseTo(1.25, 4);
    expect(res.a.x).toBeLessThan(0);
    expect(res.b.x).toBeGreaterThan(0.4);
  });

  it('handles exact zero overlap without NaN', () => {
    const res = separateFighters({ x: 2, z: -1 }, { x: 2, z: -1 });
    expect(res.separated).toBe(true);
    const dist = Math.hypot(res.b.x - res.a.x, res.b.z - res.a.z);
    expect(dist).toBeCloseTo(DEFAULT_FIGHTER_MIN_DISTANCE, 4);
  });

  it('leaves sufficiently separated fighters untouched', () => {
    const res = separateFighters({ x: -3, z: 0 }, { x: 3, z: 0 }, 1.25);
    expect(res.separated).toBe(false);
    expect(res.a.x).toBe(-3);
    expect(res.b.x).toBe(3);
  });
});
