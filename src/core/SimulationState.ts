import type { MapId } from '../arena/maps';
import type { PlayerId } from '../config/gameConfig';

export type FighterArchetype = 'paladin' | 'silva' | 'brute';

/**
 * Pure, JSON-serializable simulation snapshot produced at 60 Hz.
 * Ready to be sent over WebRTC (PeerJS) by the host in Phase 6.
 */
export interface FighterSimSnapshot {
  readonly id: PlayerId;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly facingAngle: number;
  readonly speed: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly guarding: boolean;
  readonly earthshatterCd: number;
  readonly boltCd: number;
  readonly pulseCd: number;
  readonly statusText: string;
  readonly activeState: string;
  readonly moveSeq: number;
  readonly lastMove: 'light' | 'heavy' | 'block' | 'dodge' | 'slide' | 'power' | 'spin' | 'cast_bolt' | 'pulse' | null;
}

export interface MatchSimSnapshot {
  readonly tick: number;
  readonly elapsed: number;
  readonly mapId: MapId;
  readonly p1Archetype: FighterArchetype;
  readonly p2Archetype: FighterArchetype;
  readonly koWinner: 'p1' | 'p2' | null;
  readonly lastGuestInputSeq: number;
  readonly hostFps?: number;
  readonly p1: FighterSimSnapshot;
  readonly p2: FighterSimSnapshot;
}
