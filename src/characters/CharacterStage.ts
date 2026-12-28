import { Group } from 'three';
import { isInsideArena, type ArenaDefinition } from '../arena/config';
import { CombatSystem, type FighterStats } from '../combat/CombatSystem';
import { CHARACTER_SPECS, CharacterRig, type CharacterAudit, type CharacterId } from './CharacterRig';
import type { LocomotionSnapshot, LocomotionState } from './LocomotionController';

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
  private cameraYaw = 0;
  private readonly keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveZ = 0;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.repeat) return;

    // Player 1 — Frost Knight (WASD + Shift + F Earthshatter / Hold G Guard / C Slide / Space Roll)
    if (e.code === 'KeyF') {
      this.combat.triggerEarthshatter(this.p1, this.arena.ice.topY);
    } else if (e.code === 'KeyG') {
      this.combat.setGuard(true);
      this.p1.triggerMove('block');
    } else if (e.code === 'KeyT') this.p1.triggerMove('spin');
    else if (e.code === 'KeyQ') this.p1.triggerMove('power');
    else if (e.code === 'Space') {
      if (this.combat.notifyDodge('p1')) this.p1.triggerMove('dodge');
    } else if (e.code === 'KeyC') {
      if (this.combat.notifyDodge('p1')) this.p1.triggerMove('slide');
    }

    // Player 2 — Sorceress (Arrows + Shift + J Crimson Bolt / K Telekinetic Pulse / L Slide / Enter Roll)
    if (e.code === 'KeyJ' || e.code === 'Numpad1') {
      this.combat.triggerCrimsonBolt(this.p2, this.p1);
    } else if (e.code === 'KeyK' || e.code === 'Numpad2') {
      this.combat.triggerPulse(this.p2, this.arena.ice.topY);
    } else if (e.code === 'KeyU' || e.code === 'Numpad3') this.p2.triggerMove('spin');
    else if (e.code === 'KeyE') this.p2.triggerMove('power');
    else if (e.code === 'Enter' || e.code === 'Numpad0') {
      if (this.combat.notifyDodge('p2')) this.p2.triggerMove('dodge');
    } else if (e.code === 'KeyL') {
      if (this.combat.notifyDodge('p2')) this.p2.triggerMove('slide');
    }
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyG') this.combat.setGuard(false);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
  };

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

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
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
  }

  setActiveCharacter(id: CharacterId): void {
    this.activeId = id;
    this.p1.root.visible = true;
    this.p2.root.visible = true;
  }

  getActive(): CharacterRig {
    return this.activeId === 'p1' ? this.p1 : this.p2;
  }

  setTouchMove(x: number, z: number): void {
    this.touchMoveX = x;
    this.touchMoveZ = z;
  }

  setSpeedScale(scale: number): void {
    this.p1.locomotion.setSpeedScale(scale);
    this.p2.locomotion.setSpeedScale(scale);
  }

  setForcedState(id: CharacterId, state: LocomotionState | null): void {
    const c = id === 'p1' ? this.p1 : this.p2;
    c.setForcedPreviewState(state);
  }

  setCameraYaw(yaw: number): void {
    this.cameraYaw = yaw;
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

  update(time: number, delta: number): CharacterStageSnapshot {
    // Separate 2-Player movement inputs (P1: WASD, P2: Arrow Keys)
    let p1x = this.touchMoveX;
    let p1z = this.touchMoveZ;
    if (this.keys.has('KeyA')) p1x -= 1;
    if (this.keys.has('KeyD')) p1x += 1;
    if (this.keys.has('KeyW')) p1z -= 1;
    if (this.keys.has('KeyS')) p1z += 1;

    let p2x = 0;
    let p2z = 0;
    if (this.keys.has('ArrowLeft')) p2x -= 1;
    if (this.keys.has('ArrowRight')) p2x += 1;
    if (this.keys.has('ArrowUp')) p2z -= 1;
    if (this.keys.has('ArrowDown')) p2z += 1;

    const cos = Math.cos(this.cameraYaw);
    const sin = Math.sin(this.cameraYaw);
    const r1x = p1x * cos + p1z * sin;
    const r1z = -p1x * sin + p1z * cos;
    const r2x = p2x * cos + p2z * sin;
    const r2z = -p2x * sin + p2z * cos;
    // Separate sprint keys so P1 holding ShiftLeft doesn't force P2 to sprint!
    const p1Run = this.keys.has('ShiftLeft');
    const p2Run = this.keys.has('ShiftRight');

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
    const p1Snap = this.p1.update({ moveX: r1x, moveZ: r1z, run: p1Run }, y, time, delta, clamp);
    const p2Snap = this.p2.update({ moveX: r2x, moveZ: r2z, run: p2Run }, y, time, delta, clamp);
    this.combat.update(delta, this.p1, this.p2);

    return {
      p1: p1Snap,
      p2: p2Snap,
      p1Audit: this.p1.audit,
      p2Audit: this.p2.audit,
      p1Combat: this.combat.p1,
      p2Combat: this.combat.p2,
    };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.p1.dispose();
    this.p2.dispose();
  }
}

