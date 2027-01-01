/**
 * Single source of truth for character stats, key bindings, animation clip names,
 * and combat timings. All character/input/combat systems should read from here.
 */

export type PlayerId = 'p1' | 'p2';

export type AnimationSlot =
  | 'idle'
  | 'walk'
  | 'run'
  | 'slash'
  | 'parry'
  | 'roll'
  | 'slide'
  | 'cast_bolt'
  | 'pulse'
  | 'roar'
  | 'hit'
  | 'death';

export interface PlayerKeyBindings {
  readonly up: readonly string[];
  readonly down: readonly string[];
  readonly left: readonly string[];
  readonly right: readonly string[];
  readonly run: readonly string[];
  readonly roll: readonly string[];
  readonly slide: readonly string[];
  readonly light: readonly string[];
  readonly heavy: readonly string[];
  readonly guard: readonly string[];
  readonly power: readonly string[];
}

export interface CharacterConfig {
  readonly id: PlayerId;
  readonly name: string;
  readonly title: string;
  readonly maxHp: number;
  readonly maxStamina: number;
  readonly staminaRegenPerSec: number;
  readonly guardDrainPerSec: number;
  readonly dodgeStaminaCost: number;
  readonly targetHeight: number;
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly acceleration: number;
  readonly deceleration: number;
  readonly turnRateRad: number;
  readonly accentColor: string;
  readonly keys: PlayerKeyBindings;
  readonly animations: Readonly<Partial<Record<AnimationSlot, string>>>;
}

export const COMBAT_TIMINGS = {
  minimumRoundSeconds: 60,
  perfectGuardWindow: 0.15,
  dodgeIFrameWindow: 0.22,
  inputBufferWindow: 0.15,
  earthshatterWindup: 0.85,
  earthshatterRecovery: 0.65,
  earthshatterCooldown: 5.0,
  earthshatterDamage: 22,
  earthshatterRadius: 3.8,
  crimsonBoltWindup: 0.55,
  crimsonBoltRecovery: 0.30,
  crimsonBoltCooldown: 1.8,
  crimsonBoltDamage: 14,
  pulseWindup: 0.75,
  pulseRecovery: 0.45,
  pulseCooldown: 4.0,
  pulseDamage: 16,
  pulseGuardedDamage: 8,
  pulseRadius: 4.2,
} as const;

export const GAME_CHARACTERS: Readonly<Record<PlayerId, CharacterConfig>> = {
  p1: {
    id: 'p1',
    name: 'Paladin',
    title: 'Great Sword Knight',
    maxHp: 100,
    maxStamina: 100,
    staminaRegenPerSec: 20,
    guardDrainPerSec: 14,
    dodgeStaminaCost: 18,
    targetHeight: 2.35,
    walkSpeed: 1.25,
    runSpeed: 3.80,
    acceleration: 8.0,
    deceleration: 9.0,
    turnRateRad: 6.4,
    accentColor: '#6be0ff',
    keys: {
      up: ['KeyW'],
      down: ['KeyS'],
      left: ['KeyA'],
      right: ['KeyD'],
      run: ['ShiftLeft'],
      roll: ['Space'],
      slide: [],
      light: ['KeyF'],
      heavy: ['KeyG'],
      guard: ['KeyG'],
      power: ['KeyQ'],
    },
    animations: {
      idle: 'idle',
      walk: 'walk',
      run: 'run',
      slash: 'slash',
      parry: 'parry',
      hit: 'hit',
      death: 'death',
    },
  },
  p2: {
    id: 'p2',
    name: 'Mutant Brute',
    title: 'Arena Challenger',
    maxHp: 100,
    maxStamina: 100,
    staminaRegenPerSec: 20,
    guardDrainPerSec: 14,
    dodgeStaminaCost: 18,
    targetHeight: 2.55,
    walkSpeed: 2.65,
    runSpeed: 4.80,
    acceleration: 9.0,
    deceleration: 9.5,
    turnRateRad: 6.8,
    accentColor: '#ffaa44',
    keys: {
      up: ['ArrowUp'],
      down: ['ArrowDown'],
      left: ['ArrowLeft'],
      right: ['ArrowRight'],
      run: ['ShiftRight'],
      roll: ['Enter', 'Numpad0'],
      slide: ['KeyL'],
      light: ['KeyJ', 'Numpad1'],
      heavy: ['KeyK', 'Numpad2'],
      guard: ['KeyO'],
      power: ['KeyE'],
    },
    animations: {
      idle: 'idle',
      walk: 'walk',
      run: 'run',
      cast_bolt: 'cast_bolt',
      pulse: 'pulse',
      roar: 'roar',
    },
  },
};
