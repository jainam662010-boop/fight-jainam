import { Group } from 'three';
import { isInsideArena, type ArenaDefinition } from '../arena/config';
import type { MapId } from '../arena/maps';
import { CombatSystem, type FighterStats } from '../combat/CombatSystem';
import type { PlayerInputCommand } from '../core/InputCommand';
import { GuestPredictor, RemoteInterpolator } from '../core/NetReconciler';
import type { FighterArchetype, FighterSimSnapshot, MatchSimSnapshot } from '../core/SimulationState';
import { CHARACTER_SPECS, CharacterRig, type CharacterAudit, type CharacterId } from './CharacterRig';
import { LOCOMOTION_PROFILES, type LocomotionSnapshot, type LocomotionState } from './LocomotionController';

export interface CharacterStageSnapshot {
  readonly p1: LocomotionSnapshot;
  readonly p2: LocomotionSnapshot;
  readonly p1Audit: CharacterAudit;
  readonly p2Audit: CharacterAudit;
  readonly p1Combat: FighterStats;
  readonly p2Combat: FighterStats;
}

/**
 * Presentation & locomotion host for both characters (no combat, no damage,
 * no hit detection). Player controls whichever character is selected in the
 * developer dashboard (defaults to Guardian / p1).
 */
export class CharacterStage {
  readonly group = new Group();
  readonly p1: CharacterRig;
  readonly p2: CharacterRig;
  readonly combat = new CombatSystem();

  private arena: ArenaDefinition;
  private activeId: CharacterId = 'p1';
  private lastP1Snap: LocomotionSnapshot | null = null;
  private lastP2Snap: LocomotionSnapshot | null = null;
  private p1MoveSeq = 0;
  private p2MoveSeq = 0;
  private p1LastMove: FighterSimSnapshot['lastMove'] = null;
  private p2LastMove: FighterSimSnapshot['lastMove'] = null;
  private remoteP1MoveSeq = 0;
  private remoteP2MoveSeq = 0;
  private remoteP1Archetype: FighterArchetype = 'paladin';
  private remoteP2Archetype: FighterArchetype = 'brute';
  p2Archetype: FighterArchetype = 'brute';
  private remoteKoWinner: 'p1' | 'p2' | null = null;
  readonly guestPredictor = new GuestPredictor(LOCOMOTION_PROFILES.p2);
  readonly remoteOpponent = new RemoteInterpolator(0.1);
  onRemoteArchetypeChange: ((slot: 'p1' | 'p2', archetype: FighterArchetype) => void) | null = null;
  onRemoteMoveVfx: ((slot: 'p1' | 'p2', move: NonNullable<FighterSimSnapshot['lastMove']>) => void) | null = null;
  onRemoteKO: ((winner: 'p1' | 'p2') => void) | null = null;

  static modelPathFor(archetype: FighterArchetype): string {
    if (archetype === 'silva') return 'assets/models/characters/p3_fate_knight_packed.glb';
    if (archetype === 'brute') return 'assets/models/characters/p2_brute_packed.glb';
    return 'assets/models/characters/p1_paladin_packed.glb';
  }

  setSlotArchetype(slot: 'p1' | 'p2', archetype: FighterArchetype): Promise<CharacterAudit> {
    if (slot === 'p1') {
      this.combat.p1Archetype = archetype === 'silva' ? 'silva' : 'paladin';
      return this.p1.swapModel(CharacterStage.modelPathFor(archetype));
    }
    this.p2Archetype = archetype;
    return this.p2.swapModel(CharacterStage.modelPathFor(archetype));
  }

  private recordMove(id: 'p1' | 'p2', move: NonNullable<FighterSimSnapshot['lastMove']>): void {
    if (id === 'p1') {
      this.p1MoveSeq += 1;
      this.p1LastMove = move;
    } else {
      this.p2MoveSeq += 1;
      this.p2LastMove = move;
    }
  }

  constructor(initialArena: ArenaDefinition) {
    this.arena = initialArena;
    this.group.name = 'characters';
    this.p1 = new CharacterRig(CHARACTER_SPECS.p1);
    this.p2 = new CharacterRig(CHARACTER_SPECS.p2);
    this.group.add(this.p1.root, this.p2.root, this.combat.group);
    // 2-Player mode: both fighters stand face-to-face!
    this.p1.root.visible = true;
    this.p2.root.visible = true;
    this.resetPositions();
  }

  async loadModels(): Promise<void> {
    await Promise.all([this.p1.loadModel(), this.p2.loadModel()]);
  }

  setArena(arena: ArenaDefinition): void {
    this.arena = arena;
    this.resetPositions();
  }

  resetPositions(): void {
    const [s1, s2] = this.arena.spawnPoints;
    this.p1.reset(s1.position.x, this.arena.ice.topY, s1.position.z, s1.facing.x, s1.facing.z);
    this.p2.reset(s2.position.x, this.arena.ice.topY, s2.position.z, s2.facing.x, s2.facing.z);
    this.p1MoveSeq = 0;
    this.p2MoveSeq = 0;
    this.p1LastMove = null;
    this.p2LastMove = null;
    this.remoteP1MoveSeq = 0;
    this.remoteP2MoveSeq = 0;
    this.remoteKoWinner = null;
    this.guestPredictor.reset(s2.position.x, s2.position.z, s2.facing.x, s2.facing.z);
    this.remoteOpponent.reset();
  }

  private clampToArena(x: number, z: number): { x: number; z: number } {
    if (isInsideArena(x, z, this.arena.bounds)) return { x, z };
    const nx = x / this.arena.bounds.halfWidth;
    const nz = z / this.arena.bounds.halfDepth;
    const len = Math.hypot(nx, nz) || 1;
    return {
      x: (nx / len) * this.arena.bounds.halfWidth,
      z: (nz / len) * this.arena.bounds.halfDepth,
    };
  }

  /** Advance local P2 guest prediction by one fixed 60 Hz tick. */
  predictGuestStep(cmd: PlayerInputCommand, dt: number): void {
    this.guestPredictor.predict(cmd, dt, (x, z) => this.clampToArena(x, z));
  }

  /** Reconcile newly received host snapshot against guest pending inputs and buffer opponent pose. */
  receiveRemoteSnapshot(snapshot: MatchSimSnapshot): void {
    this.guestPredictor.reconcile(
      {
        x: snapshot.p2.x,
        z: snapshot.p2.z,
        vx: snapshot.p2.vx,
        vz: snapshot.p2.vz,
        facingAngle: snapshot.p2.facingAngle,
      },
      snapshot.lastGuestInputSeq ?? 0,
      (x, z) => this.clampToArena(x, z),
    );
    this.remoteOpponent.push({
      time: snapshot.elapsed,
      x: snapshot.p1.x,
      z: snapshot.p1.z,
      vx: snapshot.p1.vx,
      vz: snapshot.p1.vz,
      facingAngle: snapshot.p1.facingAngle,
      speed: snapshot.p1.speed,
    });
  }

  setActiveCharacter(id: CharacterId): void {
    this.activeId = id;
    this.p1.root.visible = true;
    this.p2.root.visible = true;
  }

  getActive(): CharacterRig {
    return this.activeId === 'p1' ? this.p1 : this.p2;
  }

  setSpeedScale(scale: number): void {
    this.p1.locomotion.setSpeedScale(scale);
    this.p2.locomotion.setSpeedScale(scale);
  }

  setForcedState(id: CharacterId, state: LocomotionState | null): void {
    const c = id === 'p1' ? this.p1 : this.p2;
    c.setForcedPreviewState(state);
  }

  triggerMove(move: 'light' | 'heavy' | 'block' | 'dodge' | 'power' | 'draw' | 'sheathe'): void {
    this.getActive().triggerMove(move);
  }

  setUseRawGlb(useRaw: boolean): void {
    this.p1.setUseRawGlb(useRaw);
    this.p2.setUseRawGlb(useRaw);
  }

  setDebugOptions(opts: {
    showSkeleton: boolean;
    showCollision: boolean;
    showFootMarkers: boolean;
    showWeaponProp: boolean;
  }): void {
    this.p1.setDebugOptions(opts);
    this.p2.setDebugOptions(opts);
  }

  /**
   * Advance the authoritative simulation by one fixed 60 Hz tick driven purely by
   * PlayerInputCommands so local play and WebRTC online play execute the same code path.
   */
  stepSimulation(
    p1Cmd: PlayerInputCommand,
    p2Cmd: PlayerInputCommand,
    time: number,
    dt: number,
  ): CharacterStageSnapshot {
    // Player 1 discrete actions (attacks always face the opponent; dodge cancels recovery)
    if (p1Cmd.light) {
      this.p1.facePoint(this.p2.locomotion.x, this.p2.locomotion.z);
      if (this.combat.triggerEarthshatter(this.p1, this.arena.ice.topY)) {
        this.recordMove('p1', this.combat.p1Archetype === 'silva' ? 'cast_bolt' : 'heavy');
      } else if (this.combat.triggerQuickSlash(this.p1, this.p2, this.arena.ice.topY)) {
        this.recordMove('p1', 'light');
      }
    }
    if (p1Cmd.guard && !this.combat.p1.guarding) {
      this.p1.facePoint(this.p2.locomotion.x, this.p2.locomotion.z);
      this.combat.setGuard(true);
      this.p1.triggerMove('block');
      this.recordMove('p1', 'block');
    } else if (!p1Cmd.guard && this.combat.p1.guarding) {
      this.combat.setGuard(false);
    }
    if (p1Cmd.spin) {
      this.p1.facePoint(this.p2.locomotion.x, this.p2.locomotion.z);
      this.p1.triggerMove('spin');
      this.recordMove('p1', 'spin');
      const colB = this.combat.p1Archetype === 'silva' ? '#ffd06b' : '#5ec8ff';
      this.combat.vfx.spawnSlash(this.p1.root.position.x, this.arena.ice.topY + 1.1, this.p1.root.position.z, this.p1.locomotion.facingAngle, '#ffffff', colB, 1.38);
    }
    if (p1Cmd.power) {
      this.p1.facePoint(this.p2.locomotion.x, this.p2.locomotion.z);
      if (this.combat.triggerPowerBurst('p1', this.p1, this.p2, this.arena.ice.topY)) {
        this.recordMove('p1', 'power');
      }
    }
    if (p1Cmd.roll && this.combat.notifyDodge('p1')) {
      this.p1.triggerMove('dodge');
      this.recordMove('p1', 'dodge');
      const colB = this.combat.p1Archetype === 'silva' ? '#ffd06b' : '#5ec8ff';
      this.combat.vfx.spawnDashWake(this.p1.root.position.x, this.arena.ice.topY, this.p1.root.position.z, this.p1.locomotion.facingAngle, '#ffffff', colB);
    }
    if (p1Cmd.slide && this.combat.notifyDodge('p1')) {
      this.p1.triggerMove('slide');
      this.recordMove('p1', 'slide');
      const colB = this.combat.p1Archetype === 'silva' ? '#ffd06b' : '#5ec8ff';
      this.combat.vfx.spawnDashWake(this.p1.root.position.x, this.arena.ice.topY, this.p1.root.position.z, this.p1.locomotion.facingAngle, '#ffffff', colB);
    }

    // Player 2 discrete actions (attacks always face the opponent; dodge cancels recovery)
    if (p2Cmd.light) {
      this.p2.facePoint(this.p1.locomotion.x, this.p1.locomotion.z);
      if (this.combat.triggerCrimsonBolt(this.p2, this.p1)) {
        this.recordMove('p2', 'cast_bolt');
      }
    }
    if (p2Cmd.heavy) {
      this.p2.facePoint(this.p1.locomotion.x, this.p1.locomotion.z);
      if (this.combat.triggerPulse(this.p2, this.arena.ice.topY)) {
        this.recordMove('p2', 'pulse');
      }
    }
    if (p2Cmd.spin) {
      this.p2.facePoint(this.p1.locomotion.x, this.p1.locomotion.z);
      this.p2.triggerMove('spin');
      this.recordMove('p2', 'spin');
      this.combat.vfx.spawnSlash(this.p2.root.position.x, this.arena.ice.topY + 1.15, this.p2.root.position.z, this.p2.locomotion.facingAngle, '#ffd0d9', '#ff2255', 1.42);
    }
    if (p2Cmd.power) {
      this.p2.facePoint(this.p1.locomotion.x, this.p1.locomotion.z);
      if (this.combat.triggerPowerBurst('p2', this.p2, this.p1, this.arena.ice.topY)) {
        this.recordMove('p2', 'power');
      }
    }
    if (p2Cmd.roll && this.combat.notifyDodge('p2')) {
      this.p2.triggerMove('dodge');
      this.recordMove('p2', 'dodge');
      this.combat.vfx.spawnDashWake(this.p2.root.position.x, this.arena.ice.topY, this.p2.root.position.z, this.p2.locomotion.facingAngle, '#ffd0d9', '#ff2255');
    }
    if (p2Cmd.slide && this.combat.notifyDodge('p2')) {
      this.p2.triggerMove('slide');
      this.recordMove('p2', 'slide');
      this.combat.vfx.spawnDashWake(this.p2.root.position.x, this.arena.ice.topY, this.p2.root.position.z, this.p2.locomotion.facingAngle, '#ffd0d9', '#ff2255');
    }

    const clamp = (x: number, z: number) => {
      if (isInsideArena(x, z, this.arena.bounds)) return { x, z };
      const nx = x / this.arena.bounds.halfWidth;
      const nz = z / this.arena.bounds.halfDepth;
      const len = Math.hypot(nx, nz) || 1;
      return {
        x: (nx / len) * this.arena.bounds.halfWidth,
        z: (nz / len) * this.arena.bounds.halfDepth,
      };
    };

    const y = this.arena.ice.topY;
    const p1Snap = this.p1.update({ moveX: p1Cmd.moveX, moveZ: p1Cmd.moveZ, run: p1Cmd.run }, y, time, dt, clamp);
    const p2Snap = this.p2.update({ moveX: p2Cmd.moveX, moveZ: p2Cmd.moveZ, run: p2Cmd.run }, y, time, dt, clamp);
    this.combat.update(dt, this.p1, this.p2);

    this.lastP1Snap = p1Snap;
    this.lastP2Snap = p2Snap;

    return {
      p1: p1Snap,
      p2: p2Snap,
      p1Audit: this.p1.audit,
      p2Audit: this.p2.audit,
      p1Combat: this.combat.p1,
      p2Combat: this.combat.p2,
    };
  }

  /** Produce a pure, JSON-serializable state snapshot for Phase 6 WebRTC replication. */
  getSnapshot(tick: number, elapsed: number, mapId: MapId, lastGuestInputSeq = 0): MatchSimSnapshot {
    const buildFighter = (
      id: 'p1' | 'p2',
      rig: CharacterRig,
      c: FighterStats,
      loc: LocomotionSnapshot | null,
    ): FighterSimSnapshot => ({
      id,
      x: rig.locomotion.x,
      z: rig.locomotion.z,
      vx: rig.locomotion.vx,
      vz: rig.locomotion.vz,
      facingAngle: rig.locomotion.facingAngle,
      speed: loc?.speed ?? 0,
      hp: c.hp,
      maxHp: c.maxHp,
      stamina: c.stamina,
      maxStamina: c.maxStamina,
      guarding: c.guarding,
      earthshatterCd: c.earthshatterCd,
      boltCd: c.boltCd,
      pulseCd: c.pulseCd,
      statusText: c.statusText,
      activeState: loc?.state ?? 'idle',
      moveSeq: id === 'p1' ? this.p1MoveSeq : this.p2MoveSeq,
      lastMove: id === 'p1' ? this.p1LastMove : this.p2LastMove,
    });

    return {
      tick,
      elapsed,
      mapId,
      p1Archetype: this.combat.p1Archetype,
      p2Archetype: this.p2Archetype,
      koWinner: this.combat.koWinner,
      lastGuestInputSeq,
      p1: buildFighter('p1', this.p1, this.combat.p1, this.lastP1Snap),
      p2: buildFighter('p2', this.p2, this.combat.p2, this.lastP2Snap),
    };
  }

  /** Smoothly apply an authoritative host snapshot on the guest client. */
  applyRemoteSnapshot(snapshot: MatchSimSnapshot, dt: number): void {
    // Always tick pooled VFX on the guest so replicated attacks, bolts, pulses & roars animate cleanly!
    this.combat.vfx.update(dt);
    if (snapshot.p1Archetype && snapshot.p1Archetype !== this.remoteP1Archetype) {
      this.remoteP1Archetype = snapshot.p1Archetype;
      this.combat.p1Archetype = snapshot.p1Archetype === 'silva' ? 'silva' : 'paladin';
      this.onRemoteArchetypeChange?.('p1', snapshot.p1Archetype);
    }
    if (snapshot.p2Archetype && snapshot.p2Archetype !== this.remoteP2Archetype) {
      this.remoteP2Archetype = snapshot.p2Archetype;
      this.p2Archetype = snapshot.p2Archetype;
      this.onRemoteArchetypeChange?.('p2', snapshot.p2Archetype);
    }

    // Opponent (P1): interpolated ~100 ms in the past for smooth, jitter-free motion.
    const opp = this.remoteOpponent.sample();
    if (opp) {
      this.p1.locomotion.x = opp.x;
      this.p1.locomotion.z = opp.z;
      this.p1.locomotion.vx = opp.vx;
      this.p1.locomotion.vz = opp.vz;
      this.p1.locomotion.facingAngle = opp.facingAngle;
      this.p1.root.position.set(opp.x, this.arena.ice.topY, opp.z);
      this.p1.root.rotation.y = opp.facingAngle;
      const { walkSpeed, runSpeed } = this.p1.locomotion.profile;
      this.p1.player.updateLocomotionBlend(opp.speed, walkSpeed, runSpeed, dt);
      this.p1.player.update(dt);
    }

    // Local guest (P2): predicted at 60 Hz & reconciled with smooth small-error decay.
    const pred = this.guestPredictor.getRenderPosition(dt);
    const predSpeed = Math.hypot(this.guestPredictor.state.vx, this.guestPredictor.state.vz);
    this.p2.locomotion.x = pred.x;
    this.p2.locomotion.z = pred.z;
    this.p2.locomotion.vx = this.guestPredictor.state.vx;
    this.p2.locomotion.vz = this.guestPredictor.state.vz;
    this.p2.locomotion.facingAngle = pred.facingAngle;
    this.p2.root.position.set(pred.x, this.arena.ice.topY, pred.z);
    this.p2.root.rotation.y = pred.facingAngle;
    {
      const { walkSpeed, runSpeed } = this.p2.locomotion.profile;
      this.p2.player.updateLocomotionBlend(predSpeed, walkSpeed, runSpeed, dt);
      this.p2.player.update(dt);
    }

    const applyMeta = (rig: CharacterRig, c: FighterStats, f: FighterSimSnapshot): void => {
      const lastSeq = f.id === 'p1' ? this.remoteP1MoveSeq : this.remoteP2MoveSeq;
      if (f.moveSeq !== undefined && f.moveSeq > lastSeq && f.lastMove) {
        if (f.id === 'p1') this.remoteP1MoveSeq = f.moveSeq;
        else this.remoteP2MoveSeq = f.moveSeq;
        rig.triggerMove(f.lastMove);
        // Spawn matching visual VFX & sound on the guest client immediately!
        const yTop = this.arena.ice.topY;
        const arch = f.id === 'p1' ? this.combat.p1Archetype : this.p2Archetype;
        const colB = arch === 'silva' ? '#ffd06b' : arch === 'brute' ? '#ff2255' : '#5ec8ff';
        const colA = arch === 'silva' ? '#fff4cc' : arch === 'brute' ? '#ffd0d9' : '#ffffff';
        if (f.lastMove === 'light' || f.lastMove === 'spin') {
          this.combat.vfx.spawnSlash(rig.root.position.x, yTop + 1.12, rig.root.position.z, rig.locomotion.facingAngle, colA, colB, 1.28);
        } else if (f.lastMove === 'heavy' && arch !== 'brute') {
          this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.08, rig.root.position.z, '#ffffff', colB, 0.5, 4.2, 0.65, 0.94);
          this.combat.vfx.spawnShards(rig.root.position.x, yTop + 0.35, rig.root.position.z, colA, colB, 14, 1.1, yTop);
        } else if (f.lastMove === 'cast_bolt') {
          if (arch === 'silva') {
            this.combat.vfx.spawnMandala(rig.root.position.x, yTop + 1.25, rig.root.position.z, rig.locomotion.facingAngle, '#fff4cc', '#ffd06b', 1.45, 0.8);
          }
          this.combat.vfx.spawnRing(rig.root.position.x, yTop + 1.15, rig.root.position.z, colA, colB, 0.25, 1.6, 0.38, 0.9, rig.locomotion.facingAngle);
          this.combat.vfx.spawnShards(rig.root.position.x, yTop + 1.1, rig.root.position.z, colA, colB, 8, 0.85, yTop);
        } else if (f.lastMove === 'pulse') {
          this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.08, rig.root.position.z, '#ffd0d9', '#ff2255', 0.45, 4.4, 0.55, 0.95);
          this.combat.vfx.spawnSpireRing(rig.root.position.x, yTop, rig.root.position.z, '#ff4d6d', '#cc1138', 3.6);
          this.combat.vfx.spawnShards(rig.root.position.x, yTop + 0.35, rig.root.position.z, '#ff4d6d', '#aa0e2e', 14, 1.1, yTop);
        } else if (f.lastMove === 'power') {
          this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.08, rig.root.position.z, colA, colB, 0.5, 4.6, 0.68, 0.95);
          if (arch === 'silva') {
            this.combat.vfx.spawnMandala(rig.root.position.x, yTop + 1.25, rig.root.position.z, rig.locomotion.facingAngle, '#fff4cc', '#ffd06b', 1.85, 0.9);
          }
          this.combat.vfx.spawnShards(rig.root.position.x, yTop + 0.85, rig.root.position.z, colA, colB, 12, 0.95, yTop);
        } else if (f.lastMove === 'dodge' || f.lastMove === 'slide') {
          this.combat.vfx.spawnDashWake(rig.root.position.x, yTop, rig.root.position.z, rig.locomotion.facingAngle, colA, colB);
        }
        this.onRemoteMoveVfx?.(f.id, f.lastMove);
      }
      c.hp = f.hp;
      c.maxHp = f.maxHp;
      c.stamina = f.stamina;
      c.maxStamina = f.maxStamina;
      c.guarding = f.guarding;
      c.earthshatterCd = f.earthshatterCd;
      c.boltCd = f.boltCd;
      c.pulseCd = f.pulseCd;
      c.statusText = f.statusText;
    };
    applyMeta(this.p1, this.combat.p1, snapshot.p1);
    applyMeta(this.p2, this.combat.p2, snapshot.p2);
    if (snapshot.koWinner && snapshot.koWinner !== this.remoteKoWinner) {
      this.remoteKoWinner = snapshot.koWinner;
      this.combat.koWinner = snapshot.koWinner;
      const winnerRig = snapshot.koWinner === 'p1' ? this.p1 : this.p2;
      const loserRig = snapshot.koWinner === 'p1' ? this.p2 : this.p1;
      loserRig.playDeath();
      winnerRig.playVictory();
      this.onRemoteKO?.(snapshot.koWinner);
    } else if (!snapshot.koWinner && this.remoteKoWinner) {
      this.remoteKoWinner = null;
      this.combat.koWinner = null;
    }
  }

  dispose(): void {
    this.p1.dispose();
    this.p2.dispose();
  }
}

