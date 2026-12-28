import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Points,
  PointsMaterial,
  Vector3,
} from 'three';
import { isInsideArena, type ArenaDefinition } from '../arena/config';
import { Fighter, FIGHTER_SPECS } from '../characters/Fighter';

export type RoundPhase = 'fighting' | 'p1-win' | 'p2-win';

export interface CombatSnapshot {
  readonly p1Hp: number;
  readonly p1MaxHp: number;
  readonly p1Stamina: number;
  readonly p2Hp: number;
  readonly p2MaxHp: number;
  readonly p2Stamina: number;
  readonly p1Wins: number;
  readonly p2Wins: number;
  readonly phase: RoundPhase;
  readonly p1ModelReady: boolean;
  readonly p2ModelReady: boolean;
}

export interface VirtualInput {
  moveX: number;
  moveZ: number;
  block: boolean;
}

interface Spark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const MOVE_SPEED = 5.4;
const DODGE_SPEED = 11.5;
const MIN_SEPARATION = 1.45;
const LIGHT_RANGE = 2.65;
const HEAVY_RANGE = 3.15;

export class CombatController {
  readonly group = new Group();
  readonly p1: Fighter;
  readonly p2: Fighter;

  phase: RoundPhase = 'fighting';
  p1Wins = 0;
  p2Wins = 0;
  screenShake = 0;

  private arena: ArenaDefinition;
  private hitStop = 0;
  private aiTimer = 0.6;
  private aiStrafeDir = 1;
  private aiBlocking = false;
  private keys = new Set<string>();
  private touch: VirtualInput = { moveX: 0, moveZ: 0, block: false };

  private readonly sparkCount = 48;
  private readonly sparks: Spark[] = [];
  private readonly sparkGeo: BufferGeometry;
  private readonly sparkMat: PointsMaterial;
  private readonly sparkPoints: Points;
  private readonly tempDir = new Vector3();

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code) &&
      !(e.target instanceof HTMLInputElement)
    ) {
      e.preventDefault();
    }
    this.keys.add(code);

    if (this.phase !== 'fighting') {
      if (code === 'KeyR' || code === 'Enter') this.resetRound();
      return;
    }

    if (code === 'KeyJ' || code === 'Space') this.triggerLight('p1');
    else if (code === 'KeyK') this.triggerHeavy('p1');
    else if (code === 'KeyU') this.triggerDodge('p1');
    else if (code === 'KeyR') this.resetRound();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  constructor(initialArena: ArenaDefinition) {
    this.arena = initialArena;
    this.group.name = 'fighters-and-vfx';

    this.p1 = new Fighter(FIGHTER_SPECS.p1);
    this.p2 = new Fighter(FIGHTER_SPECS.p2);
    this.group.add(this.p1.root, this.p2.root);

    // Pooled spark burst points
    const positions = new Float32Array(this.sparkCount * 3);
    for (let i = 0; i < this.sparkCount; i += 1) {
      this.sparks.push({ active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
      positions[i * 3 + 1] = -100;
    }
    this.sparkGeo = new BufferGeometry();
    this.sparkGeo.setAttribute('position', new BufferAttribute(positions, 3));
    this.sparkMat = new PointsMaterial({
      color: new Color('#ffe9a6'),
      size: 0.24,
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    this.resetRound();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  async loadModels(): Promise<void> {
    await Promise.all([this.p1.loadModel(), this.p2.loadModel()]);
  }

  setArena(arena: ArenaDefinition): void {
    this.arena = arena;
    this.resetRound();
  }

  resetRound(): void {
    const [s1, s2] = this.arena.spawnPoints;
    this.p1.reset(s1.position.x, s1.position.y, s1.position.z, s1.facing.x, s1.facing.z);
    this.p2.reset(s2.position.x, s2.position.y, s2.position.z, s2.facing.x, s2.facing.z);
    this.phase = 'fighting';
    this.hitStop = 0;
    this.aiTimer = 0.7;
    this.aiBlocking = false;
  }

  setTouchInput(input: Partial<VirtualInput>): void {
    if (typeof input.moveX === 'number') this.touch.moveX = input.moveX;
    if (typeof input.moveZ === 'number') this.touch.moveZ = input.moveZ;
    if (typeof input.block === 'boolean') this.touch.block = input.block;
  }

  triggerLight(id: 'p1' | 'p2'): void {
    if (this.phase !== 'fighting') return;
    const f = id === 'p1' ? this.p1 : this.p2;
    f.startAction('light');
  }

  triggerHeavy(id: 'p1' | 'p2'): void {
    if (this.phase !== 'fighting') return;
    const f = id === 'p1' ? this.p1 : this.p2;
    f.startAction('heavy');
  }

  triggerDodge(id: 'p1' | 'p2'): void {
    if (this.phase !== 'fighting') return;
    const f = id === 'p1' ? this.p1 : this.p2;
    if (f.startAction('dodge')) {
      const other = id === 'p1' ? this.p2 : this.p1;
      const move = id === 'p1' ? this.readP1Move() : new Vector3(0, 0, 0);
      if (move.lengthSq() > 0.01) {
        move.normalize();
      } else {
        move.subVectors(f.position, other.position).setY(0).normalize();
      }
      f.velocity.copy(move).multiplyScalar(DODGE_SPEED);
    }
  }

  update(time: number, delta: number): void {
    this.screenShake = Math.max(0, this.screenShake - delta * 2.8);
    this.updateSparks(delta);

    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - delta);
      this.p1.updateVisuals(time, delta);
      this.p2.updateVisuals(time, delta);
      return;
    }

    if (this.phase === 'fighting') {
      this.stepFighter(this.p1, this.p2, delta, true);
      this.stepAi(delta);
      this.stepFighter(this.p2, this.p1, delta, false);
      this.resolveSeparation();
      this.resolveHits(this.p1, this.p2);
      this.resolveHits(this.p2, this.p1);

      if (this.p2.hp <= 0) {
        this.phase = 'p1-win';
        this.p1Wins += 1;
      } else if (this.p1.hp <= 0) {
        this.phase = 'p2-win';
        this.p2Wins += 1;
      }
    } else {
      this.p1.actionTimer += delta;
      this.p2.actionTimer += delta;
    }

    this.p1.updateVisuals(time, delta);
    this.p2.updateVisuals(time, delta);
  }

  getSnapshot(): CombatSnapshot {
    return {
      p1Hp: this.p1.hp,
      p1MaxHp: this.p1.maxHp,
      p1Stamina: this.p1.stamina,
      p2Hp: this.p2.hp,
      p2MaxHp: this.p2.maxHp,
      p2Stamina: this.p2.stamina,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      phase: this.phase,
      p1ModelReady: this.p1.glbLoaded,
      p2ModelReady: this.p2.glbLoaded,
    };
  }

  private readP1Move(): Vector3 {
    let x = this.touch.moveX;
    let z = this.touch.moveZ;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    return this.tempDir.set(x, 0, z);
  }

  private stepFighter(f: Fighter, other: Fighter, delta: number, isPlayer: boolean): void {
    // Regenerate stamina slowly when not attacking/blocking
    if (f.action === 'idle' || f.action === 'move') {
      f.stamina = Math.min(f.maxStamina, f.stamina + delta * 26);
    }

    // Face opponent smoothly
    const targetAngle = Math.atan2(other.position.x - f.position.x, other.position.z - f.position.z);
    if (f.action !== 'dodge' && f.action !== 'ko') {
      const diff = Math.atan2(Math.sin(targetAngle - f.facingAngle), Math.cos(targetAngle - f.facingAngle));
      f.facingAngle += diff * Math.min(1, delta * 12);
    }

    if (f.actionDuration > 0 && f.action !== 'block') {
      f.actionTimer += delta;
      if (f.action === 'dodge') {
        f.position.addScaledVector(f.velocity, delta);
        f.velocity.multiplyScalar(Math.pow(0.06, delta));
      }
      if (f.actionTimer >= f.actionDuration && f.action !== 'ko') {
        f.action = 'idle';
        f.actionTimer = 0;
        f.actionDuration = 0;
      }
    } else if (isPlayer) {
      const blocking =
        this.touch.block || this.keys.has('KeyL') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      if (blocking) {
        f.action = 'block';
        f.stamina = Math.max(0, f.stamina - delta * 8);
      } else {
        const move = this.readP1Move();
        if (move.lengthSq() > 0.04) {
          move.normalize();
          f.position.addScaledVector(move, MOVE_SPEED * delta);
          f.action = 'move';
        } else {
          f.action = 'idle';
        }
      }
    }

    this.clampToArena(f);
  }

  private stepAi(delta: number): void {
    const f = this.p2;
    const p = this.p1;
    if (f.action === 'light' || f.action === 'heavy' || f.action === 'dodge' || f.action === 'hit' || f.action === 'ko') {
      return;
    }

    const toPlayer = new Vector3().subVectors(p.position, f.position).setY(0);
    const dist = toPlayer.length();
    if (dist > 0.001) toPlayer.divideScalar(dist);

    this.aiTimer -= delta;
    if (this.aiTimer <= 0) {
      this.aiTimer = 0.45 + Math.random() * 0.55;
      this.aiBlocking = false;
      this.aiStrafeDir = Math.random() > 0.5 ? 1 : -1;

      if (p.action === 'heavy' && dist < 3.6 && Math.random() < 0.5) {
        this.aiBlocking = true;
      } else if (dist < 2.8 && Math.random() < 0.65) {
        if (Math.random() < 0.35) this.triggerHeavy('p2');
        else this.triggerLight('p2');
        return;
      } else if (dist < 2.2 && Math.random() < 0.28) {
        this.triggerDodge('p2');
        return;
      }
    }

    if (this.aiBlocking) {
      f.action = 'block';
      return;
    }

    if (dist > 2.55) {
      f.position.addScaledVector(toPlayer, MOVE_SPEED * 0.78 * delta);
      f.action = 'move';
    } else if (dist < 1.8) {
      f.position.addScaledVector(toPlayer, -MOVE_SPEED * 0.5 * delta);
      f.action = 'move';
    } else {
      // Orbit/strafe around player
      const strafe = new Vector3(-toPlayer.z * this.aiStrafeDir, 0, toPlayer.x * this.aiStrafeDir);
      f.position.addScaledVector(strafe, MOVE_SPEED * 0.48 * delta);
      f.action = 'move';
    }
  }

  private resolveSeparation(): void {
    const dx = this.p2.position.x - this.p1.position.x;
    const dz = this.p2.position.z - this.p1.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.001 && dist < MIN_SEPARATION) {
      const push = (MIN_SEPARATION - dist) * 0.5;
      const nx = dx / dist;
      const nz = dz / dist;
      this.p1.position.x -= nx * push;
      this.p1.position.z -= nz * push;
      this.p2.position.x += nx * push;
      this.p2.position.z += nz * push;
    }
  }

  private resolveHits(attacker: Fighter, defender: Fighter): void {
    if (attacker.attackHitDelivered) return;
    if (attacker.action !== 'light' && attacker.action !== 'heavy') return;

    const progress = attacker.actionTimer / Math.max(attacker.actionDuration, 0.001);
    const hitWindow = attacker.action === 'heavy' ? progress >= 0.42 && progress <= 0.72 : progress >= 0.3 && progress <= 0.65;
    if (!hitWindow) return;

    const dist = attacker.position.distanceTo(defender.position);
    const range = attacker.action === 'heavy' ? HEAVY_RANGE : LIGHT_RANGE;
    if (dist > range || defender.action === 'dodge') return;

    attacker.attackHitDelivered = true;
    const blocked = defender.action === 'block';
    const dmg = attacker.action === 'heavy' ? 22 : 12;
    defender.takeDamage(dmg, blocked);

    this.hitStop = attacker.action === 'heavy' ? 0.07 : 0.035;
    this.screenShake = blocked ? 0.14 : attacker.action === 'heavy' ? 0.45 : 0.22;

    const midX = (attacker.position.x + defender.position.x) * 0.5;
    const midY = attacker.position.y + 1.35;
    const midZ = (attacker.position.z + defender.position.z) * 0.5;
    this.spawnSparks(midX, midY, midZ, blocked ? '#8fe4ff' : '#ffd87a', attacker.action === 'heavy' ? 18 : 11);
  }

  private clampToArena(f: Fighter): void {
    f.position.y = this.arena.ice.topY;
    if (!isInsideArena(f.position.x, f.position.z, this.arena.bounds)) {
      const nx = f.position.x / this.arena.bounds.halfWidth;
      const nz = f.position.z / this.arena.bounds.halfDepth;
      const len = Math.hypot(nx, nz) || 1;
      f.position.x = (nx / len) * this.arena.bounds.halfWidth;
      f.position.z = (nz / len) * this.arena.bounds.halfDepth;
    }
  }

  private spawnSparks(x: number, y: number, z: number, colorHex: string, count: number): void {
    this.sparkMat.color.set(colorHex);
    let spawned = 0;
    for (let i = 0; i < this.sparks.length && spawned < count; i += 1) {
      const s = this.sparks[i]!;
      if (s.active) continue;
      const a = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 5.2;
      s.active = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = Math.cos(a) * spd;
      s.vy = 1.6 + Math.random() * 3.8;
      s.vz = Math.sin(a) * spd;
      s.life = 0;
      s.maxLife = 0.25 + Math.random() * 0.25;
      spawned += 1;
    }
  }

  private updateSparks(delta: number): void {
    const pos = this.sparkGeo.getAttribute('position') as BufferAttribute;
    let dirty = false;
    for (let i = 0; i < this.sparks.length; i += 1) {
      const s = this.sparks[i]!;
      if (!s.active) continue;
      dirty = true;
      s.life += delta;
      if (s.life >= s.maxLife) {
        s.active = false;
        pos.setXYZ(i, 0, -100, 0);
        continue;
      }
      s.vy -= 9.5 * delta;
      s.x += s.vx * delta;
      s.y += s.vy * delta;
      s.z += s.vz * delta;
      pos.setXYZ(i, s.x, s.y, s.z);
    }
    if (dirty) pos.needsUpdate = true;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.p1.dispose();
    this.p2.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
  }
}

