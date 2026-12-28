/**
 * Deterministic fixed-timestep accumulator targeting 60 Hz simulation ticks.
 * Clamps frame deltas so tab switches and slow software WebGL never cause a spiral of death.
 */
export const FIXED_SIM_HZ = 60;
export const FIXED_SIM_DT = 1 / FIXED_SIM_HZ;

export interface FixedStepResult {
  readonly steps: number;
  readonly dt: number;
  readonly alpha: number;
  readonly tick: number;
}

export class FixedStepClock {
  private accumulator = 0;
  private tickCount = 0;

  constructor(
    readonly fixedDt: number = FIXED_SIM_DT,
    private readonly maxSubSteps: number = 5,
    private readonly maxFrameDt: number = 0.1,
  ) {}

  get tick(): number {
    return this.tickCount;
  }

  /** Advance accumulator and invoke `stepFn` once per fixed simulation tick. */
  advance(rawDt: number, stepFn: (fixedDt: number, tick: number) => void): FixedStepResult {
    const safeDt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, this.maxFrameDt) : 0;
    this.accumulator += safeDt;

    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSubSteps) {
      this.accumulator -= this.fixedDt;
      this.tickCount += 1;
      stepFn(this.fixedDt, this.tickCount);
      steps += 1;
    }

    // If capped by maxSubSteps, drop excess backlog so simulation stays responsive.
    if (steps === this.maxSubSteps && this.accumulator > this.fixedDt) {
      this.accumulator = this.accumulator % this.fixedDt;
    }

    return {
      steps,
      dt: this.fixedDt,
      alpha: this.accumulator / this.fixedDt,
      tick: this.tickCount,
    };
  }

  reset(): void {
    this.accumulator = 0;
    this.tickCount = 0;
  }
}
