import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PointLight,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { COMBAT_TIMINGS, GAME_CHARACTERS } from '../config/gameConfig';
import type { CharacterRig } from '../characters/CharacterRig';
import { CombatVfxPool } from '../vfx/CombatVfxPool';
import { EarthshatterVfx } from '../vfx/EarthshatterVfx';

export interface FighterStats {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  guarding: boolean;
  perfectGuardTimer: number;
  dodgeIFrameTimer: number;
  earthshatterCd: number;
  boltCd: number;
  pulseCd: number;
  hitFlashTimer: number;
  blockFlashTimer: number;
  statusText: string;
  statusTimer: number;
}

interface Telegraph {
  kind: 'earthshatter' | 'pulse' | 'power';
  owner: 'p1' | 'p2';
  mesh: Mesh;
  mat: MeshBasicMaterial;
  innerMesh?: Mesh;
  innerMat?: MeshBasicMaterial;
  swordAura?: Mesh;
  swordAuraMat?: MeshBasicMaterial;
  x: number;
  z: number;
  y: number;
  radius: number;
  elapsed: number;
  windup: number;
  triggered: boolean;
}

interface Shockwave {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  elapsed: number;
  duration: number;
  maxRadius: number;
}

interface IceSpikeAnim {
  mesh: Mesh;
  targetHeight: number;
  delay: number;
}

interface CrackDecal {
  group: Group;
  mat: MeshBasicMaterial;
  spikeMat?: MeshBasicMaterial;
  spikes?: IceSpikeAnim[];
  elapsed: number;
  duration: number;
  spin?: boolean;
}

interface Projectile {
  owner: 'p1' | 'p2';
  mesh: Mesh;
  trail: Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  damage: number;
  deflected: boolean;
}

/**
 * Lightweight, mobile-friendly combat controller implementing:
 * - Warrior (P1): Earthshatter (telegraphed crack + shockwave) & Sword Guard (0.15s perfect deflect)
 * - Sorceress (P2): Crimson Bolt (curved readable projectile) & Telekinetic Pulse (knockback wave)
 * - Shared HP, stamina, cooldowns, 0.20s dodge i-frames, single-hit-per-attack enforcement.
 */
export interface CombatImpactEvent {
  readonly kind: 'earthshatter' | 'pulse' | 'bolt' | 'ankh' | 'parry' | 'block' | 'slash' | 'silva_slash' | 'roar' | 'aegis' | 'frost_surge';
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export class CombatSystem {
  readonly group = new Group();
  readonly p1: FighterStats;
  readonly p2: FighterStats;
  koWinner: 'p1' | 'p2' | null = null;
  elapsedSeconds = 0;
  p1Archetype: 'paladin' | 'silva' | 'brute' = 'paladin';
  p2Archetype: 'paladin' | 'silva' | 'brute' = 'brute';
  onWindup: ((event: { kind: 'earthshatter' | 'bolt' | 'ankh'; x: number; y: number; z: number }) => void) | null = null;
  onImpact: ((event: CombatImpactEvent) => void) | null = null;
  onKO: ((winner: 'p1' | 'p2', loser: 'p1' | 'p2') => void) | null = null;

  private readonly telegraphs: Telegraph[] = [];
  private readonly waves: Shockwave[] = [];
  private readonly cracks: CrackDecal[] = [];
  private readonly projectiles: Projectile[] = [];

  private readonly ringGeo = new RingGeometry(0.84, 1.0, 40);
  private readonly boltGeo = new OctahedronGeometry(0.32, 0);
  private readonly trailGeo = new SphereGeometry(0.22, 10, 8);
  private readonly flashLight = new PointLight('#ffaa55', 0, 14, 1.8);
  private readonly swordPosScratch = new Vector3();
  readonly earthVfx: EarthshatterVfx;
  readonly vfx: CombatVfxPool;
  private p1QuickSlashCd = 0;
  private p2QuickSlashCd = 0;
  private p1PowerCd = 0;
  private p2PowerCd = 0;
  private readonly pendingSlashes: { owner: 'p1' | 'p2'; timer: number; groundY: number }[] = [];
  private readonly pendingCasts: { kind: 'bolt' | 'mandala'; owner: 'p1' | 'p2'; timer: number; groundY: number }[] = [];

  constructor() {
    this.group.name = 'combat_fx';
    this.p1 = this.makeStats();
    this.p2 = this.makeStats();
    const isMobile = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);
    this.earthVfx = new EarthshatterVfx(isMobile);
    this.vfx = new CombatVfxPool(isMobile);
    this.group.add(this.flashLight, this.earthVfx.group, this.vfx.group);
  }

  private flareLight(x: number, y: number, z: number, color: string, intensity = 16): void {
    this.flashLight.color.set(color);
    this.flashLight.position.set(x, y + 0.8, z);
    this.flashLight.intensity = intensity;
  }

  private spawnSlashArc(rig: CharacterRig, groundY: number, color: string, scale = 1.0): void {
    const colorA = color === '#ffcf54' ? '#fff4cc' : '#ffffff';
    this.vfx.spawnSlash(rig.root.position.x, groundY + 1.12, rig.root.position.z, rig.locomotion.facingAngle, colorA, color, scale);
  }

  /** Fast melee sword slash with wind-up -> exact contact-frame damage (supports both slots). */
  triggerQuickSlash(attacker: CharacterRig, _target: CharacterRig, groundY: number, owner: 'p1' | 'p2' = 'p1'): boolean {
    const stats = owner === 'p1' ? this.p1 : this.p2;
    const cd = owner === 'p1' ? this.p1QuickSlashCd : this.p2QuickSlashCd;
    if (cd > 0 || stats.guarding || this.koWinner) return false;
    if (owner === 'p1') this.p1QuickSlashCd = 0.68;
    else this.p2QuickSlashCd = 0.68;
    attacker.triggerMove('light');
    // Delay hit & arc VFX to match the fast strike contact frame of the shaped slash clip!
    this.pendingSlashes.push({ owner, timer: 0.24, groundY });
    this.setBanner(stats, 'SLASH');
    return true;
  }

  /** Generic Crimson Bolt usable by EITHER p1 or p2 when their archetype is 'brute' — with real wind-up! */
  triggerCrimsonBoltFor(owner: 'p1' | 'p2', attacker: CharacterRig, target: CharacterRig): boolean {
    const stats = owner === 'p1' ? this.p1 : this.p2;
    if (stats.boltCd > 0 || this.koWinner) return false;
    stats.boltCd = COMBAT_TIMINGS.crimsonBoltCooldown;
    attacker.triggerMove('cast_bolt');
    const dx = target.root.position.x - attacker.root.position.x;
    const dz = target.root.position.z - attacker.root.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const ang = Math.atan2(dx / len, dz / len);
    attacker.locomotion.facingAngle = ang;

    // Immediate wind-up telegraph ring before bolt fires!
    const sx = attacker.root.position.x + Math.sin(ang) * 0.85;
    const sz = attacker.root.position.z + Math.cos(ang) * 0.85;
    const sy = attacker.root.position.y + 1.45;
    this.vfx.spawnRing(sx, sy, sz, '#ffd0d9', '#ff1f4b', 0.18, 1.15, COMBAT_TIMINGS.crimsonBoltWindup, 0.85, ang);
    this.flareLight(sx, sy, sz, '#ff2255', 14);
    this.onWindup?.({ kind: 'bolt', x: sx, y: sy, z: sz });
    this.pendingCasts.push({
      kind: 'bolt',
      owner,
      timer: COMBAT_TIMINGS.crimsonBoltWindup,
      groundY: attacker.root.position.y,
    });
    this.setBanner(stats, 'CHARGING BOLT');
    return true;
  }

  private spawnCrimsonBoltProjectile(owner: 'p1' | 'p2', attacker: CharacterRig, target: CharacterRig): void {
    const dx = target.root.position.x - attacker.root.position.x;
    const dz = target.root.position.z - attacker.root.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    const ang = Math.atan2(dirX, dirZ);
    attacker.locomotion.facingAngle = ang;

    const mat = new MeshBasicMaterial({ color: '#ff3355', transparent: true, opacity: 0.98 });
    const tmat = new MeshBasicMaterial({ color: '#ff758f', transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false });
    const mesh = new Mesh(this.boltGeo, mat);
    mesh.scale.set(0.8, 0.8, 1.75);
    const trail = new Mesh(this.trailGeo, tmat);
    const sx = attacker.root.position.x + dirX * 0.8;
    const sz = attacker.root.position.z + dirZ * 0.8;
    const sy = attacker.root.position.y + 1.45;
    mesh.position.set(sx, sy, sz);
    mesh.rotation.y = ang;
    trail.position.set(sx - dirX * 0.35, sy, sz - dirZ * 0.35);
    this.vfx.spawnRing(sx, sy, sz, '#ffd0d9', '#ff1f4b', 0.25, 1.35, 0.34, 0.88, ang);
    this.vfx.spawnShards(sx, sy, sz, '#ff4d6d', '#c80f32', 6, 0.55, attacker.root.position.y);
    this.group.add(mesh, trail);

    this.projectiles.push({
      owner,
      mesh,
      trail,
      x: sx,
      y: sy,
      z: sz,
      vx: dirX * 8.6,
      vz: dirZ * 8.6,
      life: 2.6,
      damage: COMBAT_TIMINGS.crimsonBoltDamage,
      deflected: false,
    });
    this.setBanner(owner === 'p1' ? this.p1 : this.p2, 'CRIMSON BOLT');
  }

  /** Generic Telekinetic Pulse usable by EITHER p1 or p2 when their archetype is 'brute'! */
  triggerPulseFor(owner: 'p1' | 'p2', attacker: CharacterRig, groundY: number): boolean {
    const stats = owner === 'p1' ? this.p1 : this.p2;
    if (stats.pulseCd > 0 || this.koWinner) return false;
    stats.pulseCd = COMBAT_TIMINGS.pulseCooldown;
    attacker.triggerMove('pulse');

    const radius = COMBAT_TIMINGS.pulseRadius;
    const mat = new MeshBasicMaterial({
      color: '#cc143c',
      transparent: true,
      opacity: 0.62,
      side: DoubleSide,
      depthWrite: false,
    });
    const mesh = new Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(attacker.root.position.x, groundY + 0.06, attacker.root.position.z);
    mesh.scale.setScalar(radius);
    this.group.add(mesh);
    this.telegraphs.push({
      kind: 'pulse',
      owner,
      mesh,
      mat,
      x: attacker.root.position.x,
      z: attacker.root.position.z,
      y: groundY,
      radius,
      elapsed: 0,
      windup: COMBAT_TIMINGS.pulseWindup,
      triggered: false,
    });
    this.setBanner(stats, 'CRIMSON PULSE');
    return true;
  }

  private makeStats(): FighterStats {
    return {
      hp: GAME_CHARACTERS.p1.maxHp,
      maxHp: GAME_CHARACTERS.p1.maxHp,
      stamina: GAME_CHARACTERS.p1.maxStamina,
      maxStamina: GAME_CHARACTERS.p1.maxStamina,
      guarding: false,
      perfectGuardTimer: 0,
      dodgeIFrameTimer: 0,
      earthshatterCd: 0,
      boltCd: 0,
      pulseCd: 0,
      hitFlashTimer: 0,
      blockFlashTimer: 0,
      statusText: '',
      statusTimer: 0,
    };
  }

  reset(): void {
    Object.assign(this.p1, this.makeStats());
    Object.assign(this.p2, this.makeStats());
    this.koWinner = null;
    this.elapsedSeconds = 0;
    this.p1QuickSlashCd = 0;
    this.p2QuickSlashCd = 0;
    this.p1PowerCd = 0;
    this.p2PowerCd = 0;
    this.pendingSlashes.length = 0;
    this.pendingCasts.length = 0;
    this.flashLight.intensity = 0;
    this.earthVfx.reset();
    this.vfx.reset();
    for (const t of this.telegraphs) {
      this.group.remove(t.mesh);
      t.mat.dispose();
      if (t.innerMesh) this.group.remove(t.innerMesh);
      t.innerMat?.dispose();
      if (t.swordAura) this.group.remove(t.swordAura);
      t.swordAuraMat?.dispose();
    }
    for (const w of this.waves) {
      this.group.remove(w.mesh);
      w.mat.dispose();
    }
    for (const c of this.cracks) {
      this.group.remove(c.group);
      c.mat.dispose();
      c.spikeMat?.dispose();
    }
    for (const p of this.projectiles) {
      this.group.remove(p.mesh, p.trail);
      (p.mesh.material as MeshBasicMaterial).dispose();
      (p.trail.material as MeshBasicMaterial).dispose();
    }
    this.telegraphs.length = 0;
    this.waves.length = 0;
    this.cracks.length = 0;
    this.projectiles.length = 0;
  }

  private setBanner(stats: FighterStats, text: string): void {
    stats.statusText = text;
    stats.statusTimer = 0.85;
  }

  /** Spawn a glowing Doctor Strange / Doctor Fate rotating sacred mandala ring. */
  private spawnFateMandala(x: number, y: number, z: number, facingAngle: number, radius = 1.65): void {
    this.vfx.spawnMandala(x, y, z, facingAngle, '#fff4cc', '#e5a42c', radius, 0.85);
  }

  /** Trigger Earthshatter (Paladin) or Ankh Mandala Volley (Silva Stone) for either slot. */
  triggerEarthshatter(rig: CharacterRig, groundY: number, owner: 'p1' | 'p2' = 'p1'): boolean {
    const stats = owner === 'p1' ? this.p1 : this.p2;
    const arch = owner === 'p1' ? this.p1Archetype : this.p2Archetype;
    if (stats.earthshatterCd > 0 || stats.guarding) return false;
    stats.earthshatterCd = COMBAT_TIMINGS.earthshatterCooldown;

    if (arch === 'silva') {
      rig.triggerMove('cast_bolt');
      const ang = rig.locomotion.facingAngle;
      const mx = rig.root.position.x + Math.sin(ang) * 1.4;
      const mz = rig.root.position.z + Math.cos(ang) * 1.4;
      // Wind-up sacred mandala before projectile launches!
      this.spawnFateMandala(mx, groundY + 1.35, mz, ang, 1.35);
      this.flareLight(mx, groundY + 1.2, mz, '#ffcf54', 14);
      this.onWindup?.({ kind: 'ankh', x: mx, y: groundY + 1.2, z: mz });
      this.pendingCasts.push({ kind: 'mandala', owner, timer: 0.42, groundY });
      this.setBanner(stats, 'CHARGING ANKH');
      return true;
    }

    rig.triggerMove('heavy');

    const radius = COMBAT_TIMINGS.earthshatterRadius;
    const fx = rig.root.position.x + Math.sin(rig.locomotion.facingAngle) * 1.15;
    const fz = rig.root.position.z + Math.cos(rig.locomotion.facingAngle) * 1.15;
    // Pooled GLSL-shader Earthshatter wind-up (frost aura + glowing ring)
    this.earthVfx.startWindup(fx, groundY, fz, radius, COMBAT_TIMINGS.earthshatterWindup);
    rig.sockets.handR.getWorldPosition(this.swordPosScratch);

    const dummyMat = new MeshBasicMaterial({ visible: false });
    const dummyMesh = new Mesh(this.ringGeo, dummyMat);
    dummyMesh.visible = false;
    this.telegraphs.push({
      kind: 'earthshatter',
      owner,
      mesh: dummyMesh,
      mat: dummyMat,
      x: fx,
      z: fz,
      y: groundY,
      radius,
      elapsed: 0,
      windup: COMBAT_TIMINGS.earthshatterWindup,
      triggered: false,
    });
    this.onWindup?.({ kind: 'earthshatter', x: this.swordPosScratch.x, y: this.swordPosScratch.y, z: this.swordPosScratch.z });
    this.setBanner(stats, 'EARTHSHATTER');
    return true;
  }

  /** Toggle Sword Guard for either slot (0.15s perfect-guard window on raise). */
  setGuard(active: boolean, owner: 'p1' | 'p2' = 'p1'): void {
    const stats = owner === 'p1' ? this.p1 : this.p2;
    if (active && !stats.guarding && stats.stamina > 8) {
      stats.guarding = true;
      stats.perfectGuardTimer = COMBAT_TIMINGS.perfectGuardWindow;
    } else if (!active) {
      stats.guarding = false;
    }
  }

  /** Trigger Crimson Bolt for P2 (wind-up 0.55s, recovery 0.30s, cooldown 1.8s). */
  triggerCrimsonBolt(p2: CharacterRig, p1: CharacterRig): boolean {
    if (this.p2.boltCd > 0) return false;
    this.p2.boltCd = COMBAT_TIMINGS.crimsonBoltCooldown;
    p2.triggerMove('cast_bolt');
    // Aim toward P1
    const dx = p1.root.position.x - p2.root.position.x;
    const dz = p1.root.position.z - p2.root.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    p2.locomotion.facingAngle = Math.atan2(dirX, dirZ);

    const mat = new MeshBasicMaterial({ color: '#ff3355', transparent: true, opacity: 0.98 });
    const tmat = new MeshBasicMaterial({ color: '#ff758f', transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false });
    const mesh = new Mesh(this.boltGeo, mat);
    mesh.scale.set(0.8, 0.8, 1.75);
    const trail = new Mesh(this.trailGeo, tmat);
    const sx = p2.root.position.x + dirX * 0.8;
    const sz = p2.root.position.z + dirZ * 0.8;
    const sy = p2.root.position.y + 1.45;
    mesh.position.set(sx, sy, sz);
    mesh.rotation.y = Math.atan2(dirX, dirZ);
    trail.position.set(sx - dirX * 0.35, sy, sz - dirZ * 0.35);
    this.vfx.spawnRing(sx, sy, sz, '#ffd0d9', '#ff1f4b', 0.25, 1.35, 0.34, 0.88, Math.atan2(dirX, dirZ));
    this.vfx.spawnShards(sx, sy, sz, '#ff4d6d', '#c80f32', 6, 0.55, p2.root.position.y);
    this.group.add(mesh, trail);

    this.projectiles.push({
      owner: 'p2',
      mesh,
      trail,
      x: sx,
      y: sy,
      z: sz,
      vx: dirX * 8.6,
      vz: dirZ * 8.6,
      life: 2.6,
      damage: COMBAT_TIMINGS.crimsonBoltDamage,
      deflected: false,
    });
    this.setBanner(this.p2, 'CRIMSON BOLT');
    return true;
  }

  /** Trigger Telekinetic Pulse for P2 (wind-up 0.75s, recovery 0.45s, cooldown 4.0s). */
  triggerPulse(p2: CharacterRig, groundY: number): boolean {
    if (this.p2.pulseCd > 0) return false;
    this.p2.pulseCd = COMBAT_TIMINGS.pulseCooldown;
    p2.triggerMove('pulse');

    const radius = COMBAT_TIMINGS.pulseRadius;
    const mat = new MeshBasicMaterial({
      color: '#cc143c',
      transparent: true,
      opacity: 0.62,
      side: DoubleSide,
      depthWrite: false,
    });
    const mesh = new Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(p2.root.position.x, groundY + 0.06, p2.root.position.z);
    mesh.scale.setScalar(radius);
    this.group.add(mesh);
    this.telegraphs.push({
      kind: 'pulse',
      owner: 'p2',
      mesh,
      mat,
      x: p2.root.position.x,
      z: p2.root.position.z,
      y: groundY,
      radius,
      elapsed: 0,
      windup: COMBAT_TIMINGS.pulseWindup,
      triggered: false,
    });
    this.setBanner(this.p2, 'CRIMSON PULSE');
    return true;
  }

  /**
   * Real combat power burst for both fighters with readable wind-up telegraph (damage on contact frame!):
   * - Brute War Roar (E): 4.8m crimson shockwave, 14 dmg, heavy knockback, deep roar audio.
   * - Silva Aegis Burst (Q) / Paladin Frost Surge (Q): 4.6m mandala/frost wave, 14 dmg, knockback, resonant audio.
   */
  triggerPowerBurst(owner: 'p1' | 'p2', attackerRig: CharacterRig, _targetRig: CharacterRig, groundY: number): boolean {
    if (this.koWinner) return false;
    const attackerArch = owner === 'p1' ? this.p1Archetype : this.p2Archetype;
    const attackerStats = owner === 'p1' ? this.p1 : this.p2;
    if (owner === 'p1' ? this.p1PowerCd > 0 : this.p2PowerCd > 0) return false;
    if (owner === 'p1') this.p1PowerCd = 4.5;
    else this.p2PowerCd = 4.5;
    const radius = attackerArch === 'brute' ? 4.8 : 4.6;
    const isSilva = attackerArch === 'silva';
    const colB = attackerArch === 'brute' ? '#ff2255' : isSilva ? '#ffd06b' : '#5ec8ff';
    attackerRig.triggerMove('power');

    // Ground telegraph ring so the defender can read & react before the burst lands!
    const mat = new MeshBasicMaterial({
      color: colB,
      transparent: true,
      opacity: 0.45,
      side: DoubleSide,
      depthWrite: false,
    });
    const mesh = new Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(attackerRig.root.position.x, groundY + 0.06, attackerRig.root.position.z);
    mesh.scale.setScalar(radius);
    this.group.add(mesh);
    this.telegraphs.push({
      kind: 'power',
      owner,
      mesh,
      mat,
      x: attackerRig.root.position.x,
      z: attackerRig.root.position.z,
      y: groundY,
      radius,
      elapsed: 0,
      windup: 0.38,
      triggered: false,
    });
    this.setBanner(attackerStats, attackerArch === 'brute' ? 'ROAR WIND-UP' : isSilva ? 'AEGIS CHARGE' : 'SURGE CHARGE');
    return true;
  }

  /** Notify combat system when a player starts a roll/slide for the 0.20s dodge window. */
  notifyDodge(id: 'p1' | 'p2'): boolean {
    const s = id === 'p1' ? this.p1 : this.p2;
    const cost = GAME_CHARACTERS[id].dodgeStaminaCost;
    if (s.stamina < cost) return false;
    s.stamina = Math.max(0, s.stamina - cost);
    s.dodgeIFrameTimer = COMBAT_TIMINGS.dodgeIFrameWindow;
    return true;
  }

  private spawnShockwave(x: number, y: number, z: number, color: string, maxRadius: number): void {
    const core = color === '#ffcf54' ? '#fff4cc' : '#ffffff';
    this.vfx.spawnRing(x, y + 0.08, z, core, color, 0.45, maxRadius, 0.46, 0.92);
  }

  private applyDamage(
    target: FighterStats,
    amount: number,
    label: string,
    targetRig?: CharacterRig,
    attackerRig?: CharacterRig,
    targetId?: 'p1' | 'p2',
    attackerId?: 'p1' | 'p2',
  ): void {
    if (this.koWinner) return;
    if (target.dodgeIFrameTimer > 0) {
      this.setBanner(target, 'DODGED!');
      return;
    }
    const damageLimit = this.elapsedSeconds < COMBAT_TIMINGS.minimumRoundSeconds
      ? Math.max(0, target.hp - 1)
      : target.hp;
    const appliedDamage = Math.min(amount, damageLimit);
    target.hp = Math.max(0, target.hp - appliedDamage);
    target.hitFlashTimer = 0.22;
    const minimumRoundActive = this.elapsedSeconds < COMBAT_TIMINGS.minimumRoundSeconds;
    this.setBanner(target, target.hp <= 0 ? 'K.O.!' : appliedDamage < amount && minimumRoundActive ? 'FINAL BLOW AT 1:00' : label);
    if (target.hp <= 0 && targetId && attackerId) {
      this.koWinner = attackerId;
      targetRig?.playDeath();
      attackerRig?.playVictory();
      this.onKO?.(attackerId, targetId);
    } else if (!target.guarding) {
      targetRig?.playHitReaction();
    }
  }

  update(delta: number, p1Rig: CharacterRig, p2Rig: CharacterRig, roundActive = true): void {
    const dt = Math.min(delta, 0.1);
    if (roundActive) this.elapsedSeconds += dt;
    const earthTelegraph = this.telegraphs.find((t) => t.kind === 'earthshatter');
    const earthHand = (earthTelegraph?.owner === 'p2' ? p2Rig : p1Rig).sockets.handR;
    this.earthVfx.update(dt, earthHand);
    this.vfx.update(dt);
    this.p1QuickSlashCd = Math.max(0, this.p1QuickSlashCd - dt);
    this.p2QuickSlashCd = Math.max(0, this.p2QuickSlashCd - dt);
    this.p1PowerCd = Math.max(0, this.p1PowerCd - dt);
    this.p2PowerCd = Math.max(0, this.p2PowerCd - dt);
    for (let i = this.pendingSlashes.length - 1; i >= 0; i -= 1) {
      const ps = this.pendingSlashes[i]!;
      ps.timer -= dt;
      if (ps.timer <= 0) {
        const { owner, groundY } = ps;
        this.pendingSlashes.splice(i, 1);
        if (!this.koWinner) {
          const atkRig = owner === 'p1' ? p1Rig : p2Rig;
          const defRig = owner === 'p1' ? p2Rig : p1Rig;
          const defStats = owner === 'p1' ? this.p2 : this.p1;
          const defId = owner === 'p1' ? 'p2' : 'p1';
          const atkArch = owner === 'p1' ? this.p1Archetype : this.p2Archetype;
          if (atkArch === 'silva') {
            // Distinct Dr. Fate / Steel Magic dual crescent + mini golden Mandala + gold/cyan shards!
            this.vfx.spawnSlash(atkRig.root.position.x, groundY + 1.12, atkRig.root.position.z, atkRig.locomotion.facingAngle, '#fff4cc', '#ffd06b', 1.32, 0.18);
            this.vfx.spawnSlash(atkRig.root.position.x, groundY + 1.24, atkRig.root.position.z, atkRig.locomotion.facingAngle, '#e8fbff', '#5eeaff', 1.05, -0.2);
            this.spawnFateMandala(
              atkRig.root.position.x + Math.sin(atkRig.locomotion.facingAngle) * 1.45,
              groundY + 1.15,
              atkRig.root.position.z + Math.cos(atkRig.locomotion.facingAngle) * 1.45,
              atkRig.locomotion.facingAngle,
              0.82,
            );
          } else {
            this.spawnSlashArc(atkRig, groundY, '#5ec8ff', 1.22);
          }
          const dx = defRig.root.position.x - atkRig.root.position.x;
          const dz = defRig.root.position.z - atkRig.root.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 3.7) {
            const nx = dist > 0.01 ? dx / dist : Math.sin(atkRig.locomotion.facingAngle);
            const nz = dist > 0.01 ? dz / dist : Math.cos(atkRig.locomotion.facingAngle);
            defRig.applyKnockback(nx * 4.8, nz * 4.8);
            this.applyDamage(defStats, 12, '-12 SLASH', defRig, atkRig, defId, owner);
            const hitColor = atkArch === 'silva' ? '#ffd06b' : '#7beeff';
            this.vfx.spawnShards(defRig.root.position.x, groundY + 1.0, defRig.root.position.z, '#ffffff', hitColor, 10, 0.9, groundY);
            this.flareLight(defRig.root.position.x, groundY + 0.9, defRig.root.position.z, hitColor, 18);
            this.onImpact?.({ kind: atkArch === 'silva' ? 'silva_slash' : 'slash', x: defRig.root.position.x, y: groundY + 1.0, z: defRig.root.position.z });
          }
        }
      }
    }
    for (let i = this.pendingCasts.length - 1; i >= 0; i -= 1) {
      const pc = this.pendingCasts[i]!;
      pc.timer -= dt;
      if (pc.timer <= 0) {
        this.pendingCasts.splice(i, 1);
        if (this.koWinner) continue;
        const atkRig = pc.owner === 'p1' ? p1Rig : p2Rig;
        const defRig = pc.owner === 'p1' ? p2Rig : p1Rig;
        if (pc.kind === 'bolt') {
          this.spawnCrimsonBoltProjectile(pc.owner, atkRig, defRig);
        } else {
          const ang = atkRig.locomotion.facingAngle;
          const fx = Math.sin(ang);
          const fz = Math.cos(ang);
          const mx = atkRig.root.position.x + fx * 1.4;
          const mz = atkRig.root.position.z + fz * 1.4;
          this.spawnFateMandala(mx, pc.groundY + 1.35, mz, ang, 1.55);
          this.spawnShockwave(atkRig.root.position.x, pc.groundY, atkRig.root.position.z, '#ffcf54', 3.4);
          this.flareLight(mx, pc.groundY + 1.2, mz, '#ffcf54', 24);
          const bMat = new MeshBasicMaterial({ color: '#ffdd66' });
          const tMat = new MeshBasicMaterial({ color: '#5eeaff', transparent: true, opacity: 0.72, blending: AdditiveBlending, depthWrite: false });
          const mesh = new Mesh(this.boltGeo, bMat);
          mesh.scale.set(0.85, 0.85, 1.85);
          const trail = new Mesh(this.trailGeo, tMat);
          mesh.position.set(mx, pc.groundY + 1.25, mz);
          trail.position.copy(mesh.position);
          this.group.add(mesh, trail);
          this.projectiles.push({
            owner: pc.owner,
            mesh,
            trail,
            x: mx,
            y: pc.groundY + 1.25,
            z: mz,
            vx: fx * 13.5,
            vz: fz * 13.5,
            damage: 24,
            life: 2.2,
            deflected: false,
          });
          this.setBanner(pc.owner === 'p1' ? this.p1 : this.p2, 'ANKH MANDALA!');
        }
      }
    }
    if (this.flashLight.intensity > 0.1) {
      this.flashLight.intensity *= Math.exp(-14 * dt);
    } else {
      this.flashLight.intensity = 0;
    }

    for (const s of [this.p1, this.p2]) {
      s.earthshatterCd = Math.max(0, s.earthshatterCd - dt);
      s.boltCd = Math.max(0, s.boltCd - dt);
      s.pulseCd = Math.max(0, s.pulseCd - dt);
      s.perfectGuardTimer = Math.max(0, s.perfectGuardTimer - dt);
      s.dodgeIFrameTimer = Math.max(0, s.dodgeIFrameTimer - dt);
      s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
      s.blockFlashTimer = Math.max(0, s.blockFlashTimer - dt);
      if (s.statusTimer > 0) {
        s.statusTimer -= dt;
        if (s.statusTimer <= 0) s.statusText = '';
      }
      if (s.guarding) {
        s.stamina = Math.max(0, s.stamina - GAME_CHARACTERS.p1.guardDrainPerSec * dt);
        if (s.stamina <= 0) s.guarding = false;
      } else {
        s.stamina = Math.min(s.maxStamina, s.stamina + GAME_CHARACTERS.p1.staminaRegenPerSec * dt);
      }
    }

    // Telegraphs -> exact impact events!
    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const t = this.telegraphs[i]!;
      t.elapsed += dt;
      const p = Math.min(1, t.elapsed / t.windup);
      t.mat.opacity = 0.28 + p * 0.68;
      if (t.innerMesh && t.innerMat) {
        t.innerMesh.scale.setScalar(t.radius * (0.14 + p * 0.86));
        t.innerMat.opacity = 0.14 + p * 0.42;
      }
      if (t.swordAura && t.swordAuraMat) {
        const auraRig = t.owner === 'p1' ? p1Rig : p2Rig;
        auraRig.sockets.handR.getWorldPosition(this.swordPosScratch);
        t.swordAura.position.copy(this.swordPosScratch);
        t.swordAura.rotation.y += dt * (4 + p * 10);
        t.swordAura.rotation.x += dt * 3;
        t.swordAura.scale.setScalar(0.32 + p * 0.68 + Math.sin(t.elapsed * 28) * 0.06);
        t.swordAuraMat.opacity = 0.48 + p * 0.48;
      }
      if (t.elapsed >= t.windup && !t.triggered) {
        t.triggered = true;
        if (t.kind === 'earthshatter') {
          const atkRig = t.owner === 'p1' ? p1Rig : p2Rig;
          const defRig = t.owner === 'p1' ? p2Rig : p1Rig;
          const defStats = t.owner === 'p1' ? this.p2 : this.p1;
          const defId = t.owner === 'p1' ? 'p2' : 'p1';
          this.earthVfx.triggerImpact(t.x, t.y, t.z, atkRig.locomotion.facingAngle, t.radius);
          this.flareLight(t.x, t.y, t.z, '#dff8ff', 44);
          this.onImpact?.({ kind: 'earthshatter', x: t.x, y: t.y + 0.1, z: t.z });
          const dx = defRig.root.position.x - t.x;
          const dz = defRig.root.position.z - t.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= t.radius && !this.koWinner) {
            const nx = dist > 0.01 ? dx / dist : 1;
            const nz = dist > 0.01 ? dz / dist : 0;
            defRig.applyKnockback(nx * 6.5, nz * 6.5);
            this.applyDamage(defStats, COMBAT_TIMINGS.earthshatterDamage, `-${COMBAT_TIMINGS.earthshatterDamage} SHATTER`, defRig, atkRig, defId, t.owner);
          }
        } else if (t.kind === 'power') {
          const atkRig = t.owner === 'p1' ? p1Rig : p2Rig;
          const defRig = t.owner === 'p1' ? p2Rig : p1Rig;
          const atkStats = t.owner === 'p1' ? this.p1 : this.p2;
          const defStats = t.owner === 'p1' ? this.p2 : this.p1;
          const defId = t.owner === 'p1' ? 'p2' : 'p1';
          const atkArch = t.owner === 'p1' ? this.p1Archetype : this.p2Archetype;
          const isSilva = atkArch === 'silva';
          const colB = atkArch === 'brute' ? '#ff2255' : isSilva ? '#ffd06b' : '#5ec8ff';
          const colA = atkArch === 'brute' ? '#ffd0d9' : '#ffffff';
          this.vfx.spawnRing(t.x, t.y + 0.08, t.z, colA, colB, 0.5, t.radius, 0.68, 0.95);
          if (isSilva) {
            this.vfx.spawnMandala(t.x, t.y + 1.25, t.z, atkRig.locomotion.facingAngle, '#fff4cc', '#ffd06b', 1.9, 0.95);
          } else if (atkArch === 'brute') {
            this.vfx.spawnRing(t.x, t.y + 0.16, t.z, '#ffffff', '#ff2255', 0.35, t.radius * 0.72, 0.48, 0.88);
          }
          this.vfx.spawnShards(t.x, t.y + 0.8, t.z, colA, colB, 12, 1.05, t.y);
          this.flareLight(t.x, t.y + 1.1, t.z, colB, 30);
          this.onImpact?.({ kind: atkArch === 'brute' ? 'roar' : isSilva ? 'aegis' : 'frost_surge', x: t.x, y: t.y + 1.0, z: t.z });
          const dx = defRig.root.position.x - t.x;
          const dz = defRig.root.position.z - t.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= t.radius && !this.koWinner) {
            const nx = dist > 0.01 ? dx / dist : 1;
            const nz = dist > 0.01 ? dz / dist : 0;
            defRig.applyKnockback(nx * 9.0, nz * 9.0);
            this.applyDamage(
              defStats,
              14,
              atkArch === 'brute' ? '-14 ROAR!' : isSilva ? '-14 AEGIS' : '-14 SURGE',
              defRig,
              atkRig,
              defId,
              t.owner,
            );
          }
          this.setBanner(atkStats, atkArch === 'brute' ? 'WAR ROAR!' : isSilva ? 'AEGIS BURST!' : 'FROST SURGE!');
        } else {
          const atkRig = t.owner === 'p1' ? p1Rig : p2Rig;
          const defRig = t.owner === 'p1' ? p2Rig : p1Rig;
          const defStats = t.owner === 'p1' ? this.p2 : this.p1;
          const defId = t.owner === 'p1' ? 'p2' : 'p1';
          this.spawnShockwave(t.x, t.y, t.z, '#ff2b55', t.radius * 1.25);
          this.spawnShockwave(t.x, t.y + 0.05, t.z, '#ff8aa3', t.radius * 1.65);
          this.spawnShockwave(t.x, t.y + 0.12, t.z, '#d9123a', t.radius * 2.05);
          this.vfx.spawnSpireRing(t.x, t.y, t.z, '#ff4d6d', '#cc1138', t.radius);
          this.vfx.spawnShards(t.x, t.y + 0.35, t.z, '#ff4d6d', '#aa0e2e', 16, 1.25, t.y);
          this.flareLight(t.x, t.y, t.z, '#ff2255', 32);
          this.onImpact?.({ kind: 'pulse', x: t.x, y: t.y + 0.25, z: t.z });
          const dx = defRig.root.position.x - t.x;
          const dz = defRig.root.position.z - t.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= t.radius && !this.koWinner) {
            const dmg = defStats.guarding ? COMBAT_TIMINGS.pulseGuardedDamage : COMBAT_TIMINGS.pulseDamage;
            const nx = dist > 0.01 ? dx / dist : 1;
            const nz = dist > 0.01 ? dz / dist : 0;
            defRig.applyKnockback(nx * 8.0, nz * 8.0);
            this.applyDamage(defStats, dmg, defStats.guarding ? `BLOCKED -${dmg}` : `-${dmg} PULSE`, defRig, atkRig, defId, t.owner);
          }
        }
        this.group.remove(t.mesh);
        t.mat.dispose();
        if (t.innerMesh) this.group.remove(t.innerMesh);
        t.innerMat?.dispose();
        if (t.swordAura) this.group.remove(t.swordAura);
        t.swordAuraMat?.dispose();
        this.telegraphs.splice(i, 1);
      }
    }

    // Shockwaves
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]!;
      w.elapsed += dt;
      const p = w.elapsed / w.duration;
      if (p >= 1) {
        this.group.remove(w.mesh);
        w.mat.dispose();
        this.waves.splice(i, 1);
      } else {
        w.mesh.scale.setScalar(0.5 + p * w.maxRadius);
        w.mat.opacity = (1 - p) * 0.9;
      }
    }

    // Branching cracks & erupting ice spikes fade out cleanly
    for (let i = this.cracks.length - 1; i >= 0; i--) {
      const c = this.cracks[i]!;
      c.elapsed += dt;
      if (c.elapsed >= c.duration) {
        this.group.remove(c.group);
        c.mat.dispose();
        c.spikeMat?.dispose();
        this.cracks.splice(i, 1);
      } else {
        const lifeFrac = c.elapsed / c.duration;
        if (c.spin) {
          c.group.children.forEach((child, idx) => {
            child.rotation.z += (idx % 2 === 0 ? 1 : -1.4) * dt * 2.8;
          });
        }
        if (c.spikes && c.spikeMat) {
          for (const sp of c.spikes) {
            const localT = c.elapsed - sp.delay;
            if (localT <= 0) {
              sp.mesh.scale.y = 0.01;
              sp.mesh.position.y = 0.01;
            } else if (localT < 0.16) {
              // Fast snap eruption upward
              const rise = 1 - Math.pow(1 - localT / 0.16, 3);
              const h = Math.max(0.01, sp.targetHeight * rise);
              sp.mesh.scale.y = h;
              sp.mesh.position.y = h * 0.45;
            } else {
              // Hold briefly, then slowly sink as frost fades out
              const sink = Math.max(0, (lifeFrac - 0.52) / 0.48);
              const h = Math.max(0.01, sp.targetHeight * (1 - sink * 0.65));
              sp.mesh.scale.y = h;
              sp.mesh.position.y = h * 0.45;
            }
          }
          c.spikeMat.opacity = lifeFrac < 0.55 ? 0.92 : (1 - (lifeFrac - 0.55) / 0.45) * 0.92;
        }
        c.mat.opacity = (1 - lifeFrac) * 0.92;
      }
    }

    // Crimson Bolt projectiles (block, perfect-deflect, dodge!)
    const forward = new Vector3();
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i]!;
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, pr.y, pr.z);
      pr.trail.position.set(pr.x - pr.vx * 0.045, pr.y, pr.z - pr.vz * 0.045);

      const targetId: 'p1' | 'p2' = pr.owner === 'p2' ? 'p1' : 'p2';
      const attackerId: 'p1' | 'p2' = pr.owner;
      const atkRig = attackerId === 'p1' ? p1Rig : p2Rig;
      const targetRig = targetId === 'p1' ? p1Rig : p2Rig;
      const targetStats = targetId === 'p1' ? this.p1 : this.p2;
      const defenderArch = targetId === 'p1' ? this.p1Archetype : this.p2Archetype;
      const attackerArch = attackerId === 'p1' ? this.p1Archetype : this.p2Archetype;
      const dist = Math.hypot(targetRig.root.position.x - pr.x, targetRig.root.position.z - pr.z);
      let remove = pr.life <= 0;

      if (dist < 0.88) {
        const boltColA = attackerArch === 'silva' ? '#fff4cc' : '#ffd0d9';
        const boltColB = attackerArch === 'silva' ? '#ffd06b' : '#ff2255';
        if (targetStats.dodgeIFrameTimer > 0) {
          this.setBanner(targetStats, 'DODGED!');
        } else if (defenderArch !== 'brute' && targetStats.guarding) {
          // Check front-facing angle for Sword Guard (works symmetrically for BOTH p1 and p2!)
          forward.set(Math.sin(targetRig.locomotion.facingAngle), 0, Math.cos(targetRig.locomotion.facingAngle));
          const incX = -pr.vx;
          const incZ = -pr.vz;
          const incLen = Math.hypot(incX, incZ) || 1;
          const dot = (forward.x * incX + forward.z * incZ) / incLen;
          if (dot > 0.2) {
            targetStats.blockFlashTimer = 0.25;
            if (targetStats.perfectGuardTimer > 0) {
              // Perfect parry DEFLECTS the bolt back at the attacker with spinning barrier mandala!
              pr.owner = targetId;
              pr.deflected = true;
              pr.vx = -pr.vx * 1.25;
              pr.vz = -pr.vz * 1.25;
              pr.life = 2.0;
              (pr.mesh.material as MeshBasicMaterial).color.set('#7beeff');
              this.vfx.spawnMandala(
                pr.x,
                pr.y,
                pr.z,
                targetRig.locomotion.facingAngle,
                defenderArch === 'silva' ? '#fff4cc' : '#ffffff',
                defenderArch === 'silva' ? '#ffd06b' : '#5ec8ff',
                1.15,
                0.52,
              );
              this.vfx.spawnShards(pr.x, pr.y, pr.z, '#dff8ff', '#5ec8ff', 10, 1.0, targetRig.root.position.y);
              this.setBanner(targetStats, 'PARRY DEFLECT!');
              this.onImpact?.({ kind: 'parry', x: pr.x, y: pr.y, z: pr.z });
            } else {
              targetStats.stamina = Math.max(0, targetStats.stamina - 22);
              targetRig.playBlockReaction();
              this.vfx.spawnRing(pr.x, pr.y, pr.z, '#d0d8e4', '#587898', 0.30, 1.05, 0.24, 0.72, targetRig.locomotion.facingAngle);
              this.vfx.spawnShards(pr.x, pr.y, pr.z, '#b8c8dc', '#4a6b8a', 4, 0.55, targetRig.root.position.y);
              this.setBanner(targetStats, 'BLOCKED!');
              this.onImpact?.({ kind: 'block', x: pr.x, y: pr.y, z: pr.z });
              remove = true;
            }
          } else {
            this.vfx.spawnRing(pr.x, pr.y, pr.z, boltColA, boltColB, 0.3, 1.6, 0.38, 0.9);
            this.vfx.spawnShards(pr.x, pr.y, pr.z, boltColA, boltColB, 10, 0.9, targetRig.root.position.y);
            this.applyDamage(targetStats, pr.damage, `-${pr.damage} BOLT`, targetRig, atkRig, targetId, attackerId);
            this.onImpact?.({ kind: attackerArch === 'silva' ? 'ankh' : 'bolt', x: pr.x, y: pr.y, z: pr.z });
            remove = true;
          }
        } else {
          this.vfx.spawnRing(pr.x, pr.y, pr.z, boltColA, boltColB, 0.35, 1.85, 0.42, 0.94);
          this.vfx.spawnShards(pr.x, pr.y, pr.z, boltColA, boltColB, 12, 1.0, targetRig.root.position.y);
          this.applyDamage(targetStats, pr.damage, pr.deflected ? '-14 DEFLECT HIT' : `-${pr.damage} BOLT`, targetRig, atkRig, targetId, attackerId);
          this.onImpact?.({ kind: attackerArch === 'silva' ? 'ankh' : 'bolt', x: pr.x, y: pr.y, z: pr.z });
          remove = true;
        }
      }

      if (remove) {
        this.group.remove(pr.mesh, pr.trail);
        (pr.mesh.material as MeshBasicMaterial).dispose();
        (pr.trail.material as MeshBasicMaterial).dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }
}
