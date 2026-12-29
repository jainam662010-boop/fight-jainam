import type { PlayerInputCommand } from './InputCommand';
import { LocomotionController, type LocomotionProfile, type LocomotionSnapshot } from '../characters/LocomotionController';

export interface AuthFighterState {
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly facingAngle: number;
}

export interface ReconcileStats {
  readonly lastError: number;
  readonly maxError: number;
  readonly snaps: number;
  readonly replayedInputs: number;
}

const FIXED_DT = 1 / 60;
const SNAP_THRESHOLD = 1.8; // metres: blend smaller errors, snap only large desyncs
const MAX_PENDING = 240; // up to 4 seconds of unacknowledged 60 Hz inputs

/**
 * Fixed 60 Hz client-side predictor & rollback/replay reconciler for the guest.
 * Uses the exact same LocomotionController.step() as the host so movement matches
 * deterministically; small errors blend smoothly, only large errors snap.
 */
export class GuestPredictor {
  private readonly sim: LocomotionController;
  private readonly pending: PlayerInputCommand[] = [];
  private errX = 0;
  private errZ = 0;
  private _lastError = 0;
  private _maxError = 0;
  private _snaps = 0;
  private _replayed = 0;

  constructor(profile: LocomotionProfile) {
    this.sim = new LocomotionController(profile);
  }

  get state(): LocomotionController {
    return this.sim;
  }

  get stats(): ReconcileStats {
    return {
      lastError: this._lastError,
      maxError: this._maxError,
      snaps: this._snaps,
      replayedInputs: this._replayed,
    };
  }

  reset(x: number, z: number, facingX: number, facingZ: number): void {
    this.sim.reset(x, z, facingX, facingZ);
    this.pending.length = 0;
    this.errX = 0;
    this.errZ = 0;
    this._lastError = 0;
    this._maxError = 0;
    this._snaps = 0;
    this._replayed = 0;
  }

  /** Advance local prediction by one fixed 60 Hz tick and record the numbered input. */
  predict(cmd: PlayerInputCommand, dt = FIXED_DT, clamp?: (x: number, z: number) => { x: number; z: number }): LocomotionSnapshot {
    this.pending.push(cmd);
    if (this.pending.length > MAX_PENDING) {
      this.pending.shift();
    }
    const snap = this.sim.step({ moveX: cmd.moveX, moveZ: cmd.moveZ, run: cmd.run }, dt);
    if (clamp) {
      const c = clamp(this.sim.x, this.sim.z);
      this.sim.x = c.x;
      this.sim.z = c.z;
    }
    return snap;
  }

  /**
   * Reconcile against an authoritative host snapshot:
   * reset to host state, drop inputs <= lastInputSeq, replay only newer inputs.
   */
  reconcile(
    auth: AuthFighterState,
    lastInputSeq: number,
    clamp?: (x: number, z: number) => { x: number; z: number },
  ): void {
    // Preserve the currently displayed visual position (including any decaying offset)
    // so arriving snapshots never drop a half-blended correction and cause a micro-snap.
    const renderPrevX = this.sim.x + this.errX;
    const renderPrevZ = this.sim.z + this.errZ;

    // Drop acknowledged inputs
    while (this.pending.length > 0 && this.pending[0]!.seq <= lastInputSeq) {
      this.pending.shift();
    }

    // Reset to authoritative host state
    this.sim.x = auth.x;
    this.sim.z = auth.z;
    this.sim.vx = auth.vx;
    this.sim.vz = auth.vz;
    this.sim.facingAngle = auth.facingAngle;

    // Replay only unacknowledged inputs in order at fixed 60 Hz
    this._replayed = this.pending.length;
    for (let i = 0; i < this.pending.length; i += 1) {
      const c = this.pending[i]!;
      this.sim.step({ moveX: c.moveX, moveZ: c.moveZ, run: c.run }, FIXED_DT);
      if (clamp) {
        const clamped = clamp(this.sim.x, this.sim.z);
        this.sim.x = clamped.x;
        this.sim.z = clamped.z;
      }
    }

    // Measure correction delta against rendered position
    const dx = renderPrevX - this.sim.x;
    const dz = renderPrevZ - this.sim.z;
    const dist = Math.hypot(dx, dz);
    this._lastError = dist;
    if (dist > this._maxError) this._maxError = dist;

    if (dist > SNAP_THRESHOLD) {
      // Large error: snap immediately
      this.errX = 0;
      this.errZ = 0;
      this._snaps += 1;
    } else {
      // Small error: keep visual offset and decay smoothly
      this.errX = dx;
      this.errZ = dz;
    }
  }

  /** Smooth visual position to render (decays small reconciliation offsets smoothly). */
  getRenderPosition(dt: number): { x: number; z: number; facingAngle: number } {
    const decay = Math.exp(-14 * Math.min(Math.max(dt, 0), 0.1));
    this.errX *= decay;
    this.errZ *= decay;
    if (Math.abs(this.errX) < 0.002) this.errX = 0;
    if (Math.abs(this.errZ) < 0.002) this.errZ = 0;
    return {
      x: this.sim.x + this.errX,
      z: this.sim.z + this.errZ,
      facingAngle: this.sim.facingAngle,
    };
  }
}

export interface TimedPose {
  readonly time: number;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly facingAngle: number;
  readonly speed: number;
}

/**
 * Buffers authoritative opponent snapshots and interpolates ~100 ms in the past
 * so remote movement stays silky smooth even under jitter and packet loss.
 */
export class RemoteInterpolator {
  private readonly buffer: TimedPose[] = [];
  private readonly delaySec: number;
  private renderClock: number | null = null;

  constructor(delaySec = 0.1) {
    this.delaySec = delaySec;
  }

  reset(): void {
    this.buffer.length = 0;
    this.renderClock = null;
  }

  push(pose: TimedPose): void {
    if (this.buffer.length > 0 && pose.time <= this.buffer[this.buffer.length - 1]!.time) {
      return;
    }
    this.buffer.push(pose);
    if (this.buffer.length > 60) {
      this.buffer.shift();
    }
  }

  /** Advance monotonic interpolation clock by dt so jitter/bursts never teleport the opponent. */
  sample(dt = 0): TimedPose | null {
    if (this.buffer.length === 0) return null;
    if (this.buffer.length === 1) {
      this.renderClock = this.buffer[0]!.time;
      return this.buffer[0]!;
    }
    const latest = this.buffer[this.buffer.length - 1]!;
    const targetTime = latest.time - this.delaySec;

    if (dt > 0) {
      if (this.renderClock === null || Math.abs(targetTime - this.renderClock) > 0.6) {
        this.renderClock = targetTime;
      } else {
        this.renderClock += Math.min(dt, 0.1);
        // Gentle drift correction toward target delay without stalling/jumping on burst packets.
        const drift = targetTime - this.renderClock;
        this.renderClock += drift * Math.min(1, dt * 3.0);
      }
    } else {
      this.renderClock = targetTime;
    }

    const renderTime = this.renderClock;
    if (renderTime <= this.buffer[0]!.time) return this.buffer[0]!;

    for (let i = 0; i < this.buffer.length - 1; i += 1) {
      const a = this.buffer[i]!;
      const b = this.buffer[i + 1]!;
      if (renderTime >= a.time && renderTime <= b.time) {
        const span = Math.max(b.time - a.time, 0.0001);
        const t = (renderTime - a.time) / span;
        const diff = Math.atan2(
          Math.sin(b.facingAngle - a.facingAngle),
          Math.cos(b.facingAngle - a.facingAngle),
        );
        return {
          time: renderTime,
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          vx: a.vx + (b.vx - a.vx) * t,
          vz: a.vz + (b.vz - a.vz) * t,
          facingAngle: a.facingAngle + diff * t,
          speed: a.speed + (b.speed - a.speed) * t,
        };
      }
    }
    return latest;
  }
}
