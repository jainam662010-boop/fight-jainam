import { describe, expect, it } from 'vitest';
import { BASE_DISTANCE, CAMERA_RIG, computeCameraPose } from '../src/camera/cameraRig';

describe('cameraRig', () => {
  it('uses the authored landscape pose at 16:9 and wider', () => {
    const wide = computeCameraPose(16 / 9);
    expect(wide.fov).toBe(CAMERA_RIG.fov);
    expect(wide.position[0]).toBeCloseTo(CAMERA_RIG.position[0], 4);
    expect(wide.position[1]).toBeCloseTo(CAMERA_RIG.position[1], 4);
    expect(wide.position[2]).toBeCloseTo(CAMERA_RIG.position[2], 4);
    expect(wide.target).toEqual(CAMERA_RIG.target);
  });

  it('pulls back and widens FOV on portrait phones while keeping the same target', () => {
    const portrait = computeCameraPose(390 / 844);
    const distance = Math.hypot(
      portrait.position[0] - portrait.target[0],
      portrait.position[1] - portrait.target[1],
      portrait.position[2] - portrait.target[2],
    );
    expect(portrait.fov).toBeGreaterThan(CAMERA_RIG.fov);
    expect(distance).toBeGreaterThan(BASE_DISTANCE);
    expect(portrait.target).toEqual(CAMERA_RIG.target);
  });

  it('handles degenerate aspect ratios safely', () => {
    const fallback = computeCameraPose(Number.NaN);
    expect(fallback.fov).toBe(CAMERA_RIG.fov);
  });
});

