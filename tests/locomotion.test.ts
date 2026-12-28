import { describe, expect, it } from 'vitest';
import { LOCOMOTION_PROFILES, LocomotionController } from '../src/characters/LocomotionController';

describe('LocomotionController', () => {
  it('gives the guardian a heavier, slower movement profile than the ranger', () => {
    expect(LOCOMOTION_PROFILES.p1.walkSpeed).toBeLessThan(LOCOMOTION_PROFILES.p2.walkSpeed);
    expect(LOCOMOTION_PROFILES.p1.runSpeed).toBeLessThan(LOCOMOTION_PROFILES.p2.runSpeed);
    expect(LOCOMOTION_PROFILES.p1.acceleration).toBeLessThan(LOCOMOTION_PROFILES.p2.acceleration);
    expect(LOCOMOTION_PROFILES.p1.turnRateRad).toBeLessThan(LOCOMOTION_PROFILES.p2.turnRateRad);
  });

  it('transitions smoothly through idle -> walk -> run -> stop -> return-to-idle', () => {
    const ctrl = new LocomotionController(LOCOMOTION_PROFILES.p1);
    ctrl.reset(0, 0, 1, 0);
    expect(ctrl.snapshot().state).toBe('idle');

    // Accelerate into walk
    for (let i = 0; i < 15; i += 1) ctrl.step({ moveX: 1, moveZ: 0, run: false }, 0.05);
    expect(ctrl.snapshot().state).toBe('walk');
    expect(ctrl.snapshot().speed).toBeGreaterThan(1.1);

    // Accelerate into run
    for (let i = 0; i < 15; i += 1) ctrl.step({ moveX: 1, moveZ: 0, run: true }, 0.05);
    expect(ctrl.snapshot().state).toBe('run');

    // Release input -> stop -> return-to-idle -> idle
    const stopped = ctrl.step({ moveX: 0, moveZ: 0, run: false }, 0.05);
    expect(stopped.state).toBe('stop');

    for (let i = 0; i < 20; i += 1) ctrl.step({ moveX: 0, moveZ: 0, run: false }, 0.05);
    expect(ctrl.snapshot().state).toBe('idle');
    expect(ctrl.snapshot().speed).toBe(0);
  });

  it('advances foot-contact cycle only while moving', () => {
    const ctrl = new LocomotionController(LOCOMOTION_PROFILES.p2);
    ctrl.reset(0, 0, 0, 1);
    ctrl.step({ moveX: 0, moveZ: 0, run: false }, 0.1);
    expect(ctrl.cyclePhase).toBe(0);
    expect(ctrl.leftFootContact).toBe(true);
    expect(ctrl.rightFootContact).toBe(true);

    ctrl.step({ moveX: 0, moveZ: 1, run: true }, 0.1);
    expect(ctrl.cyclePhase).toBeGreaterThan(0);
  });
});

