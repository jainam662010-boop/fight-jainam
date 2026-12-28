import { describe, expect, it } from 'vitest';
import { FIXED_SIM_DT, FixedStepClock } from '../src/core/FixedStepClock';

describe('FixedStepClock', () => {
  it('steps at exact 60 Hz across variable frame times', () => {
    const clock = new FixedStepClock();
    const dts: number[] = [];

    // 100 ms / 16.6667 ms -> 6 ticks? Clamped maxSubSteps=5 so 5 ticks run first!
    const r1 = clock.advance(1 / 30, (dt) => dts.push(dt));
    expect(r1.steps).toBe(2);
    expect(r1.tick).toBe(2);
    expect(dts.every((d) => d === FIXED_SIM_DT)).toBe(true);

    const r2 = clock.advance(0.008, (dt) => dts.push(dt));
    expect(r2.steps).toBe(0);
    expect(r2.alpha).toBeGreaterThan(0.4);
    expect(r2.alpha).toBeLessThan(0.6);

    const r3 = clock.advance(0.01, (dt) => dts.push(dt));
    expect(r3.steps).toBe(1);
    expect(r3.tick).toBe(3);
  });

  it('clamps huge deltas to avoid spiral of death', () => {
    const clock = new FixedStepClock(FIXED_SIM_DT, 5, 0.1);
    let calls = 0;
    const res = clock.advance(5.0, () => {
      calls += 1;
    });
    expect(calls).toBe(5);
    expect(res.steps).toBe(5);
  });

  it('ignores non-finite and negative deltas', () => {
    const clock = new FixedStepClock();
    expect(clock.advance(NaN, () => {}).steps).toBe(0);
    expect(clock.advance(-1, () => {}).steps).toBe(0);
    expect(clock.tick).toBe(0);
  });
});
