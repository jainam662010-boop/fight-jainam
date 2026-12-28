/**
 * Windowed frame-rate tracker. Averages over ~0.5 s windows so the HUD number
 * is stable and headless/browser tests can read a meaningful value.
 */
export class FrameStatsTracker {
  private windowFrames = 0;
  private windowSeconds = 0;
  private smoothedFps = 0;
  private smoothedFrameMs = 0;

  add(rawDeltaSeconds: number): void {
    if (!Number.isFinite(rawDeltaSeconds) || rawDeltaSeconds <= 0) return;
    // A tab resume or debugger pause should not be reported as a 2 fps frame.
    if (rawDeltaSeconds > 0.5) return;

    this.windowFrames += 1;
    this.windowSeconds += rawDeltaSeconds;

    if (this.windowSeconds >= 0.5) {
      const fps = this.windowFrames / this.windowSeconds;
      const frameMs = (this.windowSeconds / this.windowFrames) * 1000;
      this.smoothedFps = this.smoothedFps === 0 ? fps : this.smoothedFps * 0.55 + fps * 0.45;
      this.smoothedFrameMs = this.smoothedFrameMs === 0 ? frameMs : this.smoothedFrameMs * 0.55 + frameMs * 0.45;
      this.windowFrames = 0;
      this.windowSeconds = 0;
    }
  }

  get fps(): number {
    return this.smoothedFps;
  }

  get frameMs(): number {
    return this.smoothedFrameMs;
  }

  reset(): void {
    this.windowFrames = 0;
    this.windowSeconds = 0;
    this.smoothedFps = 0;
    this.smoothedFrameMs = 0;
  }
}
