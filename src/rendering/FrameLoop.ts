export type FrameCallback = (
  elapsedSeconds: number,
  deltaSeconds: number,
  rawDeltaSeconds: number,
) => void;

/**
 * requestAnimationFrame driver. Rendering uses real frame deltas while
 * atmospheric motion integrates clamped deltas, so motion speed does not
 * change with refresh rate. There is no fixed-timestep simulation yet: this
 * milestone is arena-only and adds no gameplay systems.
 */
export class FrameLoop {
  private rafId = 0;
  private running = false;
  private lastNow = 0;
  private elapsed = 0;

  constructor(private readonly callback: FrameCallback) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastNow = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  get isRunning(): boolean {
    return this.running;
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;

    const rawDelta = (now - this.lastNow) / 1000;
    this.lastNow = now;

    // Clamp hitches so atmosphere and future simulation systems never jump.
    const delta = Math.min(Math.max(rawDelta, 0), 0.1);
    this.elapsed += delta;

    this.callback(this.elapsed, delta, rawDelta);
    this.rafId = requestAnimationFrame(this.tick);
  };
}
