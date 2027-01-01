import { Group } from 'three';
import { isInsideArena, type ArenaDefinition } from '../arena/config';
import type { MapId } from '../arena/maps';
import { CombatSystem, type FighterStats } from '../combat/CombatSystem';
import { DEFAULT_FIGHTER_MIN_DISTANCE, separateFighters } from '../core/fighterCollision';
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
  private localGuestEchoSuppressUntil = new Map<string, number>();
  private lastGuestEarthOwner: 'p1' | 'p2' = 'p1';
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
      this.combat.p1Archetype = archetype;
      return this.p1.swapModel(CharacterStage.modelPathFor(archetype));
    }
    this.p2Archetype = archetype;
    this.combat.p2Archetype = archetype;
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

  /** Load only the currently visible fighter (used at boot so unseen models are never fetched/parsed early). */
  async loadVisibleModel(slot: 'p1' | 'p2'): Promise<void> {
    const path = CharacterStage.modelPathFor(slot === 'p1' ? this.combat.p1Archetype : this.p2Archetype);
    const rig = slot === 'p1' ? this.p1 : this.p2;
    if (rig.hasVisibleModelFor(path)) return;
    await rig.swapModel(path);
  }

  async loadModels(): Promise<void> {
    const expectedP1 = CharacterStage.modelPathFor(this.combat.p1Archetype);
    const expectedP2 = CharacterStage.modelPathFor(this.p2Archetype);
    const nextFrame = () => new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
      else setTimeout(resolve, 0);
    });
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // Stagger P1 & P2 GLB decoding across frames so the main thread stays responsive during load.
      let err1: unknown = null;
      let err2: unknown = null;
      if (!this.p1.hasVisibleModelFor(expectedP1)) {
        try {
          await this.p1.swapModel(expectedP1);
        } catch (err) {
          err1 = err;
        }
        await nextFrame();
      }
      if (!this.p2.hasVisibleModelFor(expectedP2)) {
        try {
          await this.p2.swapModel(expectedP2);
        } catch (err) {
          err2 = err;
        }
      }
      if (this.modelsReady) return;
      lastError = err1 ?? err2 ?? new Error('Both fighter models did not mount visibly after loading.');
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError ?? 'Fighter models failed to load.'));
  }

  get modelsReady(): boolean {
    return this.p1.hasVisibleModelFor(CharacterStage.modelPathFor(this.combat.p1Archetype)) &&
      this.p2.hasVisibleModelFor(CharacterStage.modelPathFor(this.p2Archetype));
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
    const sep = separateFighters(
      { x: this.p1.locomotion.x, z: this.p1.locomotion.z },
      { x: this.guestPredictor.state.x, z: this.guestPredictor.state.z },
      DEFAULT_FIGHTER_MIN_DISTANCE,
      (x, z) => this.clampToArena(x, z),
    );
    if (sep.separated) {
      this.guestPredictor.state.x = sep.b.x;
      this.guestPredictor.state.z = sep.b.z;
    }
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
    roundActive = true,
  ): CharacterStageSnapshot {
    // Dispatch moves strictly by EACH player's actual archetype (supports mirror matches & Brute on P1!)
    const dispatch = (
      slot: 'p1' | 'p2',
      rig: CharacterRig,
      foeRig: CharacterRig,
      arch: FighterArchetype,
      cmd: PlayerInputCommand,
    ): void => {
      const stats = slot === 'p1' ? this.combat.p1 : this.combat.p2;
      const colB = arch === 'silva' ? '#ffd06b' : arch === 'brute' ? '#ff2255' : '#5ec8ff';
      const colA = arch === 'silva' ? '#fff4cc' : arch === 'brute' ? '#ffd0d9' : '#ffffff';

      if (cmd.light) {
        rig.facePoint(foeRig.locomotion.x, foeRig.locomotion.z);
        if (arch === 'brute') {
          if (this.combat.triggerCrimsonBoltFor(slot, rig, foeRig)) this.recordMove(slot, 'cast_bolt');
        } else if (this.combat.triggerEarthshatter(rig, this.arena.ice.topY, slot)) {
          this.recordMove(slot, arch === 'silva' ? 'cast_bolt' : 'heavy');
        } else if (this.combat.triggerQuickSlash(rig, foeRig, this.arena.ice.topY, slot)) {
          this.recordMove(slot, 'light');
        }
      }
      if (cmd.heavy && arch === 'brute') {
        rig.facePoint(foeRig.locomotion.x, foeRig.locomotion.z);
        if (this.combat.triggerPulseFor(slot, rig, this.arena.ice.topY)) this.recordMove(slot, 'pulse');
      }
      if (arch !== 'brute') {
        if (cmd.guard && !stats.guarding) {
          rig.facePoint(foeRig.locomotion.x, foeRig.locomotion.z);
          this.combat.setGuard(true, slot);
          rig.triggerMove('block');
          this.recordMove(slot, 'block');
        } else if (!cmd.guard && stats.guarding) {
          this.combat.setGuard(false, slot);
        }
      }
      if (cmd.spin) {
        rig.facePoint(foeRig.locomotion.x, foeRig.locomotion.z);
        rig.triggerMove('spin');
        this.recordMove(slot, 'spin');
        this.combat.vfx.spawnSlash(rig.root.position.x, this.arena.ice.topY + 1.1, rig.root.position.z, rig.locomotion.facingAngle, colA, colB, 1.38);
      }
      if (cmd.power) {
        rig.facePoint(foeRig.locomotion.x, foeRig.locomotion.z);
        if (this.combat.triggerPowerBurst(slot, rig, foeRig, this.arena.ice.topY)) {
          this.recordMove(slot, 'power');
        }
      }
      if (cmd.roll && this.combat.notifyDodge(slot)) {
        rig.triggerMove('dodge');
        this.recordMove(slot, 'dodge');
        this.combat.vfx.spawnDashWake(rig.root.position.x, this.arena.ice.topY, rig.root.position.z, rig.locomotion.facingAngle, colA, colB);
      }
      if (cmd.slide && this.combat.notifyDodge(slot)) {
        rig.triggerMove('slide');
        this.recordMove(slot, 'slide');
        this.combat.vfx.spawnDashWake(rig.root.position.x, this.arena.ice.topY, rig.root.position.z, rig.locomotion.facingAngle, colA, colB);
      }
    };

    dispatch('p1', this.p1, this.p2, this.combat.p1Archetype, p1Cmd);
    dispatch('p2', this.p2, this.p1, this.p2Archetype, p2Cmd);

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
    // Keep a circular body-radius gap so fighters never walk inside or coincide with each other.
    const sep = separateFighters(
      { x: this.p1.locomotion.x, z: this.p1.locomotion.z },
      { x: this.p2.locomotion.x, z: this.p2.locomotion.z },
      DEFAULT_FIGHTER_MIN_DISTANCE,
      clamp,
    );
    if (sep.separated) {
      this.p1.locomotion.x = sep.a.x;
      this.p1.locomotion.z = sep.a.z;
      this.p2.locomotion.x = sep.b.x;
      this.p2.locomotion.z = sep.b.z;
      this.p1.root.position.set(sep.a.x, y, sep.a.z);
      this.p2.root.position.set(sep.b.x, y, sep.b.z);
    }
    this.combat.update(dt, this.p1, this.p2, roundActive);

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
  getSnapshot(tick: number, elapsed: number, mapId: MapId, lastGuestInputSeq = 0, hostFps?: number): MatchSimSnapshot {
    const r4 = (v: number) => Math.round(v * 10000) / 10000;
    const buildFighter = (
      id: 'p1' | 'p2',
      rig: CharacterRig,
      c: FighterStats,
      loc: LocomotionSnapshot | null,
    ): FighterSimSnapshot => ({
      id,
      x: r4(rig.locomotion.x),
      z: r4(rig.locomotion.z),
      vx: r4(rig.locomotion.vx),
      vz: r4(rig.locomotion.vz),
      facingAngle: r4(rig.locomotion.facingAngle),
      speed: r4(loc?.speed ?? 0),
      hp: c.hp,
      maxHp: c.maxHp,
      stamina: Math.round(c.stamina * 10) / 10,
      maxStamina: c.maxStamina,
      guarding: c.guarding,
      earthshatterCd: Math.round(c.earthshatterCd * 100) / 100,
      boltCd: Math.round(c.boltCd * 100) / 100,
      pulseCd: Math.round(c.pulseCd * 100) / 100,
      statusText: c.statusText,
      activeState: loc?.state ?? 'idle',
      moveSeq: id === 'p1' ? this.p1MoveSeq : this.p2MoveSeq,
      lastMove: id === 'p1' ? this.p1LastMove : this.p2LastMove,
    });

    return {
      tick,
      elapsed: r4(elapsed),
      mapId,
      p1Archetype: this.combat.p1Archetype,
      p2Archetype: this.p2Archetype,
      koWinner: this.combat.koWinner,
      lastGuestInputSeq,
      ...(hostFps !== undefined ? { hostFps: Math.round(hostFps) } : {}),
      p1: buildFighter('p1', this.p1, this.combat.p1, this.lastP1Snap),
      p2: buildFighter('p2', this.p2, this.combat.p2, this.lastP2Snap),
    };
  }

  /** Spawn matching visual VFX for a move immediately (used for both instant guest self-feedback and host snapshot replication). */
  private spawnMoveVfx(
    slot: 'p1' | 'p2',
    move: NonNullable<FighterSimSnapshot['lastMove']>,
  ): void {
    const rig = slot === 'p1' ? this.p1 : this.p2;
    const yTop = this.arena.ice.topY;
    const arch = slot === 'p1' ? this.combat.p1Archetype : this.p2Archetype;
    const colB = arch === 'silva' ? '#ffd06b' : arch === 'brute' ? '#ff2255' : '#5ec8ff';
    const colA = arch === 'silva' ? '#fff4cc' : arch === 'brute' ? '#ffd0d9' : '#ffffff';
    rig.triggerMove(move);
    if (move === 'light' || move === 'spin') {
      this.combat.vfx.spawnSlash(rig.root.position.x, yTop + 1.12, rig.root.position.z, rig.locomotion.facingAngle, colA, colB, 1.28);
    } else if (move === 'heavy' && arch !== 'brute') {
      if (arch === 'paladin') {
        this.lastGuestEarthOwner = slot;
        const fx = rig.root.position.x + Math.sin(rig.locomotion.facingAngle) * 1.15;
        const fz = rig.root.position.z + Math.cos(rig.locomotion.facingAngle) * 1.15;
        this.combat.earthVfx.triggerImpact(fx, yTop, fz, rig.locomotion.facingAngle, 3.6);
      } else {
        this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.08, rig.root.position.z, '#ffffff', colB, 0.5, 4.2, 0.65, 0.94);
        this.combat.vfx.spawnShards(rig.root.position.x, yTop + 0.35, rig.root.position.z, colA, colB, 14, 1.1, yTop);
      }
    } else if (move === 'cast_bolt') {
      if (arch === 'silva') {
        this.combat.vfx.spawnMandala(rig.root.position.x, yTop + 1.25, rig.root.position.z, rig.locomotion.facingAngle, '#fff4cc', '#ffd06b', 1.45, 0.8);
      }
      const fx = Math.sin(rig.locomotion.facingAngle);
      const fz = Math.cos(rig.locomotion.facingAngle);
      const bx = rig.root.position.x + fx * 0.9;
      const bz = rig.root.position.z + fz * 0.9;
      for (let step = 0; step < 3; step += 1) {
        this.combat.vfx.spawnRing(bx + fx * step * 1.4, yTop + 1.25, bz + fz * step * 1.4, colA, colB, 0.25, 1.35, 0.42 + step * 0.08, 0.92, rig.locomotion.facingAngle);
      }
      this.combat.vfx.spawnShards(bx, yTop + 1.15, bz, colA, colB, 10, 0.95, yTop);
    } else if (move === 'pulse') {
      this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.08, rig.root.position.z, '#ffd0d9', '#ff2255', 0.45, 4.4, 0.55, 0.95);
      this.combat.vfx.spawnSpireRing(rig.root.position.x, yTop, rig.root.position.z, '#ff4d6d', '#cc1138', 3.6);
      this.combat.vfx.spawnShards(rig.root.position.x, yTop + 0.35, rig.root.position.z, '#ff4d6d', '#aa0e2e', 14, 1.1, yTop);
    } else if (move === 'power') {
      this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.08, rig.root.position.z, colA, colB, 0.5, arch === 'brute' ? 4.8 : 4.6, 0.68, 0.95);
      if (arch === 'silva') {
        this.combat.vfx.spawnMandala(rig.root.position.x, yTop + 1.25, rig.root.position.z, rig.locomotion.facingAngle, '#fff4cc', '#ffd06b', 1.85, 0.9);
      } else if (arch === 'brute') {
        this.combat.vfx.spawnRing(rig.root.position.x, yTop + 0.16, rig.root.position.z, '#ffffff', '#ff2255', 0.35, 4.8 * 0.72, 0.48, 0.88);
      }
      this.combat.vfx.spawnShards(rig.root.position.x, yTop + 0.85, rig.root.position.z, colA, colB, 12, 0.95, yTop);
    } else if (move === 'dodge' || move === 'slide') {
      this.combat.vfx.spawnDashWake(rig.root.position.x, yTop, rig.root.position.z, rig.locomotion.facingAngle, colA, colB);
    }
    this.onRemoteMoveVfx?.(slot, move);
  }

  /** Instant 0ms local visual prediction on the guest for your own attacks/powers (suppresses duplicate host echo briefly). */
  playLocalGuestActionPreview(cmd: PlayerInputCommand): void {
    const arch = this.p2Archetype;
    const now = performance.now();
    const fire = (move: NonNullable<FighterSimSnapshot['lastMove']>) => {
      const until = this.localGuestEchoSuppressUntil.get(move) ?? 0;
      if (now < until) return;
      this.localGuestEchoSuppressUntil.set(move, now + 520);
      this.p2.facePoint(this.p1.locomotion.x, this.p1.locomotion.z);
      this.spawnMoveVfx('p2', move);
    };
    if (cmd.light) {
      if (arch === 'brute') fire('cast_bolt');
      else if (arch === 'silva') fire('cast_bolt');
      else fire(this.combat.p2.earthshatterCd <= 0 ? 'heavy' : 'light');
    }
    if (cmd.heavy && arch === 'brute') fire('pulse');
    if (cmd.power) fire('power');
    if (cmd.roll) fire('dodge');
    if (cmd.slide) fire('slide');
  }

  /** Smoothly apply an authoritative host snapshot on the guest client. */
  applyRemoteSnapshot(snapshot: MatchSimSnapshot, dt: number): void {
    this.combat.elapsedSeconds = snapshot.elapsed;
    // Always tick pooled VFX AND EarthshatterVfx on the guest so EVERY move animates cleanly!
    const earthHand = (this.lastGuestEarthOwner === 'p2' ? this.p2 : this.p1).sockets.handR;
    this.combat.earthVfx.update(dt, earthHand);
    this.combat.vfx.update(dt);
    if (snapshot.p1Archetype && snapshot.p1Archetype !== this.remoteP1Archetype) {
      this.remoteP1Archetype = snapshot.p1Archetype;
      this.combat.p1Archetype = snapshot.p1Archetype;
      this.onRemoteArchetypeChange?.('p1', snapshot.p1Archetype);
    }
    if (snapshot.p2Archetype && snapshot.p2Archetype !== this.remoteP2Archetype) {
      this.remoteP2Archetype = snapshot.p2Archetype;
      this.p2Archetype = snapshot.p2Archetype;
      this.combat.p2Archetype = snapshot.p2Archetype;
      this.onRemoteArchetypeChange?.('p2', snapshot.p2Archetype);
    }

    // Opponent (P1): interpolated smoothly with monotonic render clock (~100 ms behind).
    const opp = this.remoteOpponent.sample(dt);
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

    const applyMeta = (_rig: CharacterRig, c: FighterStats, f: FighterSimSnapshot): void => {
      const lastSeq = f.id === 'p1' ? this.remoteP1MoveSeq : this.remoteP2MoveSeq;
      if (f.moveSeq !== undefined && f.moveSeq > lastSeq && f.lastMove) {
        if (f.id === 'p1') this.remoteP1MoveSeq = f.moveSeq;
        else this.remoteP2MoveSeq = f.moveSeq;
        const suppressed =
          f.id === 'p2' && performance.now() < (this.localGuestEchoSuppressUntil.get(f.lastMove) ?? 0);
        if (!suppressed) {
          this.spawnMoveVfx(f.id, f.lastMove);
        }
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

