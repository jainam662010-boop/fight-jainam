import { describe, expect, it } from 'vitest';
import { ARENA, isInsideArena } from '../src/arena/config';

describe('arena config', () => {
  it('defines two symmetric spawn points inside the playable bounds', () => {
    expect(ARENA.spawnPoints).toHaveLength(2);
    const [p1, p2] = ARENA.spawnPoints;

    expect(isInsideArena(p1.position.x, p1.position.z)).toBe(true);
    expect(isInsideArena(p2.position.x, p2.position.z)).toBe(true);
    expect(p1.position.x).toBeLessThan(0);
    expect(p2.position.x).toBeGreaterThan(0);
    expect(p1.position.y).toBeCloseTo(ARENA.ice.topY, 5);
    expect(p2.position.y).toBeCloseTo(ARENA.ice.topY, 5);
  });

  it('keeps both spawn points outside the reserved center clear zone', () => {
    for (const spawn of ARENA.spawnPoints) {
      const dist = Math.hypot(spawn.position.x - ARENA.center.x, spawn.position.z - ARENA.center.z);
      expect(dist).toBeGreaterThan(ARENA.centerClearRadius);
    }
  });

  it('classifies points inside and outside the arena ellipse', () => {
    expect(isInsideArena(0, 0)).toBe(true);
    expect(isInsideArena(ARENA.bounds.halfWidth, 0)).toBe(true);
    expect(isInsideArena(ARENA.bounds.halfWidth + 0.1, 0)).toBe(false);
    expect(isInsideArena(0, ARENA.bounds.halfDepth + 0.1)).toBe(false);
  });

  it('keeps playable bounds inside the rendered ice sheet', () => {
    expect(ARENA.bounds.halfWidth).toBeLessThan(ARENA.ice.radiusX - ARENA.ice.edgeJitter);
    expect(ARENA.bounds.halfDepth).toBeLessThan(ARENA.ice.radiusZ - ARENA.ice.edgeJitter);
  });
});

