/**
 * Pure, renderer-agnostic locomotion state machine.
 * Separated from Three.js playback so it can be reused directly in future
 * authoritative multiplayer simulation.
 */

import { GAME_CHARACTERS } from '../config/gameConfig';

export type LocomotionState = 'idle' | 'walk' | 'run' | 'turn' | 'stop' | 'return-to-idle';

export interface LocomotionProfile {
  readonly id: 'guardian' | 'ranger';
  readonly label: string;
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly acceleration: number;
  readonly deceleration: number;
  readonly turnRateRad: number;
  readonly cadenceHz: number;
  readonly strideLength: number;
  readonly bobAmplitude: number;
  readonly leanFactor: number;
}

export const LOCOMOTION_PROFILES: Readonly<Record<'p1' | 'p2', LocomotionProfile>> = {
  p1: {
    id: 'guardian',
    label: `${GAME_CHARACTERS.p1.name} (${GAME_CHARACTERS.p1.title})`,
    walkSpeed: GAME_CHARACTERS.p1.walkSpeed,
    runSpeed: GAME_CHARACTERS.p1.runSpeed,
    acceleration: GAME_CHARACTERS.p1.acceleration,
    deceleration: GAME_CHARACTERS.p1.deceleration,
    turnRateRad: GAME_CHARACTERS.p1.turnRateRad,
    cadenceHz: 1.45,
    strideLength: 1.67,
    bobAmplitude: 0.045,
    leanFactor: 0.0,
  },
  p2: {
    id: 'ranger',
    label: `${GAME_CHARACTERS.p2.name} (${GAME_CHARACTERS.p2.title})`,
    walkSpeed: GAME_CHARACTERS.p2.walkSpeed,
    runSpeed: GAME_CHARACTERS.p2.runSpeed,
    acceleration: GAME_CHARACTERS.p2.acceleration,
    deceleration: GAME_CHARACTERS.p2.deceleration,
    turnRateRad: GAME_CHARACTERS.p2.turnRateRad,
    cadenceHz: 2.15,
    strideLength: 1.76,
    bobAmplitude: 0.055,
    leanFactor: 0.16,
  },
};

export interface LocomotionInput {
  readonly moveX: number;
  readonly moveZ: number;
  readonly run: boolean;
}

export interface LocomotionSnapshot {
  readonly state: LocomotionState;
  readonly speed: number;
  readonly normalizedSpeed: number;
  readonly vx: number;
  readonly vz: number;
  readonly facingAngle: number;
  readonly angularVelocity: number;
  readonly cyclePhase: number;
  readonly leftFootContact: boolean;
  readonly rightFootContact: boolean;
  readonly stopTimer: number;
}

export class LocomotionController {
  readonly profile: LocomotionProfile;

  state: LocomotionState = 'idle';
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  facingAngle = 0;
  angularVelocity = 0;
  cyclePhase = 0;
  leftFootContact = true;
  rightFootContact = true;

  private stopTimer = 0;
  private returnTimer = 0;
  private speedScale = 1;

  constructor(profile: LocomotionProfile) {
    this.profile = profile;
  }

  setSpeedScale(scale: number): void {
    this.speedScale = Math.max(0.25, Math.min(2.5, scale));
  }

  reset(x: number, z: number, facingX: number, facingZ: number): void {
    this.x = x;
    this.z = z;
    this.vx = 0;
    this.vz = 0;
    this.facingAngle = Math.atan2(facingX, facingZ);
    this.angularVelocity = 0;
    this.cyclePhase = 0;
    this.leftFootContact = true;
    this.rightFootContact = true;
    this.state = 'idle';
    this.stopTimer = 0;
    this.returnTimer = 0;
  }

  step(input: LocomotionInput, delta: number): LocomotionSnapshot {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    const inputLen = Math.hypot(input.moveX, input.moveZ);
    const hasMove = inputLen > 0.08;

    const targetSpeed = hasMove
      ? (input.run ? this.profile.runSpeed : this.profile.walkSpeed) * this.speedScale * Math.min(inputLen, 1)
      : 0;
    const dirX = hasMove ? input.moveX / inputLen : 0;
    const dirZ = hasMove ? input.moveZ / inputLen : 0;

    let remaining = 0;
    if (hasMove) {
      const target = Math.atan2(dirX, dirZ);
      const diff = Math.atan2(Math.sin(target - this.facingAngle), Math.cos(target - this.facingAngle));
      const turn = diff * (1 - Math.exp(-this.profile.turnRateRad * dt));
      this.facingAngle += turn;
      this.angularVelocity = dt > 0 ? turn / dt : 0;
      remaining = diff - turn;
    } else {
      this.angularVelocity *= Math.exp(-10 * dt);
    }

    const accel = hasMove ? this.profile.acceleration : this.profile.deceleration;
    const align = Math.max(0, Math.cos(remaining)); // slow down for sharp turns
    let speed = Math.hypot(this.vx, this.vz);
    speed += (targetSpeed * align - speed) * (1 - Math.exp(-accel * dt));
    if (!hasMove && speed < 0.05) speed = 0;

    this.vx = Math.sin(this.facingAngle) * speed; // always move where he faces
    this.vz = Math.cos(this.facingAngle) * speed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Locomotion state transitions (idle -> walk/run -> stop -> return-to-idle)
    const wasMoving = this.state === 'walk' || this.state === 'run';
    if (hasMove) {
      this.stopTimer = 0;
      this.returnTimer = 0;
      this.state = input.run ? 'run' : 'walk';
    } else if (wasMoving && speed > 0.35) {
      this.state = 'stop';
      this.stopTimer = 0.28;
    } else if (this.state === 'stop') {
      this.stopTimer -= dt;
      if (this.stopTimer <= 0) {
        this.state = 'return-to-idle';
        this.returnTimer = 0.32;
      }
    } else if (this.state === 'return-to-idle') {
      this.returnTimer -= dt;
      if (this.returnTimer <= 0) this.state = 'idle';
    } else if (!hasMove) {
      this.state = 'idle';
    }

    // Drive foot cycle proportional to actual ground speed to minimize sliding
    const effectiveRate =
      speed > 0.05
        ? (speed / Math.max(this.profile.strideLength, 0.2)) * Math.PI * 2
        : 0;
    this.cyclePhase = (this.cyclePhase + effectiveRate * dt) % (Math.PI * 2);

    if (speed < 0.08) {
      this.leftFootContact = true;
      this.rightFootContact = true;
    } else {
      const s = Math.sin(this.cyclePhase);
      this.leftFootContact = s >= -0.15;
      this.rightFootContact = s <= 0.15;
    }

    return this.snapshot();
  }

  snapshot(): LocomotionSnapshot {
    const speed = Math.hypot(this.vx, this.vz);
    const maxSpd = Math.max(this.profile.runSpeed * this.speedScale, 0.1);
    return {
      state: this.state,
      speed,
      normalizedSpeed: Math.min(speed / maxSpd, 1),
      vx: this.vx,
      vz: this.vz,
      facingAngle: this.facingAngle,
      angularVelocity: this.angularVelocity,
      cyclePhase: this.cyclePhase,
      leftFootContact: this.leftFootContact,
      rightFootContact: this.rightFootContact,
      stopTimer: this.stopTimer,
    };
  }
}

