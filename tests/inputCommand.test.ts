import { describe, expect, it } from 'vitest';
import { createEmptyCommand, sanitizeCommand } from '../src/core/InputCommand';

describe('InputCommand', () => {
  it('creates a zeroed command', () => {
    const cmd = createEmptyCommand(7);
    expect(cmd.seq).toBe(7);
    expect(cmd.moveX).toBe(0);
    expect(cmd.moveZ).toBe(0);
    expect(cmd.light).toBe(false);
    expect(cmd.guard).toBe(false);
  });

  it('normalizes diagonal movement vectors to unit length', () => {
    const cmd = sanitizeCommand({ seq: 1, moveX: 1, moveZ: 1 });
    expect(Math.hypot(cmd.moveX, cmd.moveZ)).toBeCloseTo(1, 5);
  });

  it('clamps invalid or NaN movement values safely', () => {
    const cmd = sanitizeCommand({ seq: -5, moveX: NaN, moveZ: Infinity });
    expect(cmd.seq).toBe(0);
    expect(cmd.moveX).toBe(0);
    expect(cmd.moveZ).toBe(0);
  });
});
