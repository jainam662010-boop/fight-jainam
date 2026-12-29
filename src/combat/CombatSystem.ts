import {
  AdditiveBlending,
  CircleGeometry,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { COMBAT_TIMINGS, GAME_CHARACTERS } from '../config/gameConfig';
import type { CharacterRig } from '../characters/CharacterRig';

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
  kind: 'earthshatter' | 'pulse';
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
  readonly kind: 'earthshatter' | 'pulse' | 'bolt' | 'parry' | 'slash';
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export class CombatSystem {
  readonly group = new Group();
  readonly p1: FighterStats;
  readonly p2: FighterStats;
  koWinner: 'p1' | 'p2' | null = null;
  p1Archetype: 'paladin' | 'silva' = 'paladin';
  onWindup: ((event: { kind: 'earthshatter'; x: number; y: number; z: number }) => void) | null = null;
  onImpact: ((event: CombatImpactEvent) => void) | null = null;
  onKO: ((winner: 'p1' | 'p2', loser: 'p1' | 'p2') => void) | null = null;

  private readonly telegraphs: Telegraph[] = [];
  private readonly waves: Shockwave[] = [];
  private readonly cracks: CrackDecal[] = [];
  private readonly projectiles: Projectile[] = [];

  private readonly ringGeo = new RingGeometry(0.84, 1.0, 40);
  private readonly discGeo = new CircleGeometry(1.0, 32);
  private readonly spikeGeo = new ConeGeometry(0.2, 1.0, 5);
  private readonly frostAuraGeo = new OctahedronGeometry(0.42, 1);
  private readonly mandalaHexGeo = new RingGeometry(0.68, 0.78, 6);
  private readonly mandalaTriGeo = new RingGeometry(0.35, 0.48, 3);
  private readonly slashArcGeo = new RingGeometry(1.1, 2.35, 24, 1, -Math.PI * 0.42, Math.PI * 0.84);
  private readonly sphereGeo = new SphereGeometry(0.32, 14, 10);
  private readonly trailGeo = new SphereGeometry(0.22, 10, 8);
  private readonly crackBarGeo = new PlaneGeometry(1.0, 0.14);
  private readonly flashLight = new PointLight('#ffaa55', 0, 14, 1.8);
  private readonly swordPosScratch = new Vector3();
  private quickSlashCd = 0;
  private pendingSlash: { timer: number; groundY: number } | null = null;

  constructor() {
    this.group.name = 'combat_fx';
    this.p1 = this.makeStats();
    this.p2 = this.makeStats();
    this.group.add(this.flashLight);
  }

  private flareLight(x: number, y: number, z: number, color: string, intensity = 16): void {
    this.flashLight.color.set(color);
    this.flashLight.position.set(x, y + 0.8, z);
    this.flashLight.intensity = intensity;
  }

  private spawnSlashArc(rig: CharacterRig, groundY: number, color: string, scale = 1.0): void {
    const mat = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new Mesh(this.slashArcGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rig.locomotion.facingAngle - Math.PI / 2;
    mesh.position.set(rig.root.position.x, groundY + 1.12, rig.root.position.z);
    mesh.scale.setScalar(scale);
    this.group.add(mesh);
    this.waves.push({ mesh, mat, elapsed: 0, duration: 0.24, maxRadius: scale * 1.35 });
  }

  /** Fast melee sword slash with wind-up -> exact contact-frame damage. */
  triggerQuickSlash(p1: CharacterRig, _p2: CharacterRig, groundY: number): boolean {
    if (this.quickSlashCd > 0 || this.p1.guarding || this.koWinner) return false;
    this.quickSlashCd = 0.68;
    p1.triggerMove('light');
    // Delay hit & arc VFX to match the fast strike contact frame of the shaped slash clip!
    this.pendingSlash = { timer: 0.24, groundY };
    this.setBanner(this.p1, 'SLASH');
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
    this.quickSlashCd = 0;
    this.pendingSlash = null;
    this.flashLight.intensity = 0;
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
    const g = new Group();
    g.position.set(x, y, z);
    g.rotation.y = facingAngle;
    const mat = new MeshBasicMaterial({
      color: '#ffd055',
      transparent: true,
      opacity: 0.92,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const outer = new Mesh(this.ringGeo, mat);
    outer.scale.setScalar(radius);
    const inner = new Mesh(this.ringGeo, mat);
    inner.scale.setScalar(radius * 0.62);
    const hex = new Mesh(this.mandalaHexGeo, mat);
    hex.scale.setScalar(radius);
    const tri = new Mesh(this.mandalaTriGeo, mat);
    tri.scale.setScalar(radius);
    g.add(outer, inner, hex, tri);
    this.group.add(g);
    this.cracks.push({ group: g, mat, elapsed: 0, duration: 0.92, spin: true });
  }

  /** Trigger Earthshatter (Paladin) or Doctor Strange / Steel Magic Mandala Volley (Silva Stone)! */
  triggerEarthshatter(rig: CharacterRig, groundY: number): boolean {
    if (this.p1.earthshatterCd > 0 || this.p1.guarding) return false;
    this.p1.earthshatterCd = COMBAT_TIMINGS.earthshatterCooldown;

    if (this.p1Archetype === 'silva') {
      rig.triggerMove('cast_bolt');
      const ang = rig.locomotion.facingAngle;
      const fx = Math.sin(ang);
      const fz = Math.cos(ang);
      const mx = rig.root.position.x + fx * 1.4;
      const mz = rig.root.position.z + fz * 1.4;
      this.spawnFateMandala(mx, groundY + 1.35, mz, ang, 1.45);
      this.spawnShockwave(rig.root.position.x, groundY, rig.root.position.z, '#ffcf54', 3.4);
      this.flareLight(mx, groundY + 1.2, mz, '#ffcf54', 24);
      // Launch golden Steel Magic Ankh bolt straight ahead!
      const bMat = new MeshBasicMaterial({ color: '#ffdd66' });
      const tMat = new MeshBasicMaterial({ color: '#8beeff', transparent: true, opacity: 0.72, blending: AdditiveBlending, depthWrite: false });
      const mesh = new Mesh(this.sphereGeo, bMat);
      const trail = new Mesh(this.trailGeo, tMat);
      mesh.position.set(mx, groundY + 1.25, mz);
      trail.position.copy(mesh.position);
      this.group.add(mesh, trail);
      this.projectiles.push({
        owner: 'p1',
        mesh,
        trail,
        x: mx,
        y: groundY + 1.25,
        z: mz,
        vx: fx * 13.5,
        vz: fz * 13.5,
        damage: 24,
        life: 2.2,
        deflected: false,
      });
      this.setBanner(this.p1, 'ANKH MANDALA!');
      return true;
    }

    rig.triggerMove('heavy');

    const radius = COMBAT_TIMINGS.earthshatterRadius;
    const fx = rig.root.position.x + Math.sin(rig.locomotion.facingAngle) * 1.15;
    const fz = rig.root.position.z + Math.cos(rig.locomotion.facingAngle) * 1.15;
    // Glowing frost-charged ground telegraph ring + expanding inner charge disc
    const mat = new MeshBasicMaterial({
      color: '#7beeff',
      transparent: true,
      opacity: 0.45,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(fx, groundY + 0.05, fz);
    mesh.scale.setScalar(radius);

    const innerMat = new MeshBasicMaterial({
      color: '#e0f8ff',
      transparent: true,
      opacity: 0.24,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const innerMesh = new Mesh(this.discGeo, innerMat);
    innerMesh.rotation.x = -Math.PI / 2;
    innerMesh.position.set(fx, groundY + 0.04, fz);
    innerMesh.scale.setScalar(radius * 0.15);

    // Frost aura gathering around Paladin's sword hand during wind-up
    const swordAuraMat = new MeshBasicMaterial({
      color: '#9cf2ff',
      transparent: true,
      opacity: 0.72,
      wireframe: false,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const swordAura = new Mesh(this.frostAuraGeo, swordAuraMat);
    rig.sockets.handR.getWorldPosition(this.swordPosScratch);
    swordAura.position.copy(this.swordPosScratch);
    swordAura.scale.setScalar(0.35);

    this.group.add(mesh, innerMesh, swordAura);
    this.telegraphs.push({
      kind: 'earthshatter',
      owner: 'p1',
      mesh,
      mat,
      innerMesh,
      innerMat,
      swordAura,
      swordAuraMat,
      x: fx,
      z: fz,
      y: groundY,
      radius,
      elapsed: 0,
      windup: COMBAT_TIMINGS.earthshatterWindup,
      triggered: false,
    });
    this.onWindup?.({ kind: 'earthshatter', x: this.swordPosScratch.x, y: this.swordPosScratch.y, z: this.swordPosScratch.z });
    this.setBanner(this.p1, 'EARTHSHATTER');
    return true;
  }

  /** Toggle Sword Guard for P1 (0.15s perfect-guard window on raise). */
  setGuard(active: boolean): void {
    if (active && !this.p1.guarding && this.p1.stamina > 8) {
      this.p1.guarding = true;
      this.p1.perfectGuardTimer = COMBAT_TIMINGS.perfectGuardWindow;
    } else if (!active) {
      this.p1.guarding = false;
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

    const mat = new MeshBasicMaterial({ color: '#c80f32', transparent: true, opacity: 0.96 });
    const tmat = new MeshBasicMaterial({ color: '#ff3355', transparent: true, opacity: 0.55 });
    const mesh = new Mesh(this.sphereGeo, mat);
    const trail = new Mesh(this.trailGeo, tmat);
    const sx = p2.root.position.x + dirX * 0.8;
    const sz = p2.root.position.z + dirZ * 0.8;
    const sy = p2.root.position.y + 1.45;
    mesh.position.set(sx, sy, sz);
    trail.position.set(sx - dirX * 0.35, sy, sz - dirZ * 0.35);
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
    const mat = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: DoubleSide,
      depthWrite: false,
    });
    const mesh = new Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.08, z);
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.waves.push({ mesh, mat, elapsed: 0, duration: 0.45, maxRadius });
  }

  private spawnBranchingCrack(x: number, y: number, z: number): void {
    const g = new Group();
    g.position.set(x, y + 0.04, z);
    const mat = new MeshBasicMaterial({
      color: '#9cf2ff',
      transparent: true,
      opacity: 0.92,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const spikeMat = new MeshBasicMaterial({
      color: '#c8f6ff',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const spikes: IceSpikeAnim[] = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + (i % 2) * 0.2;
      const bar = new Mesh(this.crackBarGeo, mat);
      const len = 1.9 + (i % 3) * 0.72;
      bar.scale.set(len, 1, 1);
      bar.rotation.x = -Math.PI / 2;
      bar.rotation.z = ang;
      bar.position.set(Math.cos(ang) * len * 0.48, 0, Math.sin(ang) * len * 0.48);
      g.add(bar);

      // Erupting 3D jagged ice spikes along each crack branch (inner -> outer wave!)
      for (let s = 0; s < 3; s++) {
        const dist = 0.55 + s * (len * 0.34);
        const h = (1.15 - s * 0.22) * (0.9 + ((i + s) % 3) * 0.18);
        const spike = new Mesh(this.spikeGeo, spikeMat);
        spike.position.set(Math.cos(ang) * dist, 0.01, Math.sin(ang) * dist);
        spike.rotation.z = (s % 2 === 0 ? 1 : -1) * 0.18;
        spike.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.14;
        spike.scale.set(0.68 + s * 0.1, 0.02, 0.68 + s * 0.1);
        g.add(spike);
        spikes.push({ mesh: spike, targetHeight: h, delay: s * 0.055 + (i % 2) * 0.02 });
      }
    }
    this.group.add(g);
    this.cracks.push({ group: g, mat, spikeMat, spikes, elapsed: 0, duration: 2.35 });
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
    target.hp = Math.max(0, target.hp - amount);
    target.hitFlashTimer = 0.22;
    this.setBanner(target, target.hp <= 0 ? 'K.O.!' : label);
    if (target.hp <= 0 && targetId && attackerId) {
      this.koWinner = attackerId;
      targetRig?.playDeath();
      attackerRig?.playVictory();
      this.onKO?.(attackerId, targetId);
    } else if (!target.guarding) {
      targetRig?.playHitReaction();
    }
  }

  update(delta: number, p1Rig: CharacterRig, p2Rig: CharacterRig): void {
    const dt = Math.min(delta, 0.1);
    this.quickSlashCd = Math.max(0, this.quickSlashCd - dt);
    if (this.pendingSlash) {
      this.pendingSlash.timer -= dt;
      if (this.pendingSlash.timer <= 0) {
        const { groundY } = this.pendingSlash;
        this.pendingSlash = null;
        if (!this.koWinner) {
          if (this.p1Archetype === 'silva') {
            // Distinct Dr. Fate / Steel Magic dual crescent + mini golden Mandala on every slash!
            this.spawnSlashArc(p1Rig, groundY, '#ffcf54', 1.25);
            this.spawnSlashArc(p1Rig, groundY + 0.14, '#7beeff', 0.95);
            this.spawnFateMandala(
              p1Rig.root.position.x + Math.sin(p1Rig.locomotion.facingAngle) * 1.45,
              groundY + 1.15,
              p1Rig.root.position.z + Math.cos(p1Rig.locomotion.facingAngle) * 1.45,
              p1Rig.locomotion.facingAngle,
              0.78,
            );
          } else {
            this.spawnSlashArc(p1Rig, groundY, '#ffe4a8', 1.15);
          }
          const dx = p2Rig.root.position.x - p1Rig.root.position.x;
          const dz = p2Rig.root.position.z - p1Rig.root.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 3.7) {
            const nx = dist > 0.01 ? dx / dist : Math.sin(p1Rig.locomotion.facingAngle);
            const nz = dist > 0.01 ? dz / dist : Math.cos(p1Rig.locomotion.facingAngle);
            p2Rig.applyKnockback(nx * 4.8, nz * 4.8);
            this.applyDamage(this.p2, 12, '-12 SLASH', p2Rig, p1Rig, 'p2', 'p1');
            this.flareLight(p2Rig.root.position.x, groundY + 0.9, p2Rig.root.position.z, '#ffdd88', 16);
            this.onImpact?.({ kind: 'slash', x: p2Rig.root.position.x, y: groundY + 1.0, z: p2Rig.root.position.z });
          }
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
        p1Rig.sockets.handR.getWorldPosition(this.swordPosScratch);
        t.swordAura.position.copy(this.swordPosScratch);
        t.swordAura.rotation.y += dt * (4 + p * 10);
        t.swordAura.rotation.x += dt * 3;
        t.swordAura.scale.setScalar(0.32 + p * 0.68 + Math.sin(t.elapsed * 28) * 0.06);
        t.swordAuraMat.opacity = 0.48 + p * 0.48;
      }
      if (t.elapsed >= t.windup && !t.triggered) {
        t.triggered = true;
        if (t.kind === 'earthshatter') {
          this.spawnBranchingCrack(t.x, t.y, t.z);
          this.spawnShockwave(t.x, t.y, t.z, '#ffffff', t.radius * 1.18);
          this.spawnShockwave(t.x, t.y + 0.04, t.z, '#8beeff', t.radius * 1.56);
          this.spawnShockwave(t.x, t.y + 0.09, t.z, '#dff8ff', t.radius * 1.95);
          this.spawnSlashArc(p1Rig, t.y, '#c8f6ff', 1.5);
          this.flareLight(t.x, t.y, t.z, '#dff8ff', 44);
          this.onImpact?.({ kind: 'earthshatter', x: t.x, y: t.y + 0.1, z: t.z });
          const dx = p2Rig.root.position.x - t.x;
          const dz = p2Rig.root.position.z - t.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= t.radius && !this.koWinner) {
            const nx = dist > 0.01 ? dx / dist : 1;
            const nz = dist > 0.01 ? dz / dist : 0;
            p2Rig.applyKnockback(nx * 6.5, nz * 6.5);
            this.applyDamage(this.p2, COMBAT_TIMINGS.earthshatterDamage, `-${COMBAT_TIMINGS.earthshatterDamage} SHATTER`, p2Rig, p1Rig, 'p2', 'p1');
          }
        } else {
          this.spawnShockwave(t.x, t.y, t.z, '#ff2b55', t.radius * 1.12);
          this.spawnShockwave(t.x, t.y + 0.05, t.z, '#ff9bb0', t.radius * 1.45);
          this.spawnShockwave(t.x, t.y + 0.12, t.z, '#ff1a40', t.radius * 1.9);
          this.flareLight(t.x, t.y, t.z, '#ff2255', 26);
          this.onImpact?.({ kind: 'pulse', x: t.x, y: t.y + 0.25, z: t.z });
          const dx = p1Rig.root.position.x - t.x;
          const dz = p1Rig.root.position.z - t.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= t.radius && !this.koWinner) {
            const dmg = this.p1.guarding ? COMBAT_TIMINGS.pulseGuardedDamage : COMBAT_TIMINGS.pulseDamage;
            const nx = dist > 0.01 ? dx / dist : 1;
            const nz = dist > 0.01 ? dz / dist : 0;
            p1Rig.applyKnockback(nx * 8.0, nz * 8.0);
            this.applyDamage(this.p1, dmg, this.p1.guarding ? `BLOCKED -${dmg}` : `-${dmg} PULSE`, p1Rig, p2Rig, 'p1', 'p2');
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

      const targetRig = pr.owner === 'p2' ? p1Rig : p2Rig;
      const targetStats = pr.owner === 'p2' ? this.p1 : this.p2;
      const dist = Math.hypot(targetRig.root.position.x - pr.x, targetRig.root.position.z - pr.z);
      let remove = pr.life <= 0;

      if (dist < 0.88) {
        if (targetStats.dodgeIFrameTimer > 0) {
          this.setBanner(targetStats, 'DODGED!');
        } else if (pr.owner === 'p2' && targetStats.guarding) {
          // Check front-facing angle for Sword Guard
          forward.set(Math.sin(targetRig.locomotion.facingAngle), 0, Math.cos(targetRig.locomotion.facingAngle));
          const incX = -pr.vx;
          const incZ = -pr.vz;
          const incLen = Math.hypot(incX, incZ) || 1;
          const dot = (forward.x * incX + forward.z * incZ) / incLen;
          if (dot > 0.2) {
            targetStats.blockFlashTimer = 0.25;
            if (targetStats.perfectGuardTimer > 0) {
              // Perfect parry DEFLECTS the bolt back at P2!
              pr.owner = 'p1';
              pr.deflected = true;
              pr.vx = -pr.vx * 1.25;
              pr.vz = -pr.vz * 1.25;
              pr.life = 2.0;
              (pr.mesh.material as MeshBasicMaterial).color.set('#7beeff');
              this.setBanner(targetStats, 'PARRY DEFLECT!');
              this.onImpact?.({ kind: 'parry', x: pr.x, y: pr.y, z: pr.z });
            } else {
              targetStats.stamina = Math.max(0, targetStats.stamina - 22);
              this.setBanner(targetStats, 'BLOCKED!');
              this.onImpact?.({ kind: 'parry', x: pr.x, y: pr.y, z: pr.z });
              remove = true;
            }
          } else {
            this.applyDamage(targetStats, pr.damage, `-${pr.damage} BOLT`, targetRig, p2Rig, 'p1', 'p2');
            this.onImpact?.({ kind: 'bolt', x: pr.x, y: pr.y, z: pr.z });
            remove = true;
          }
        } else {
          const targetId = pr.owner === 'p1' ? 'p2' : 'p1';
          const attackerId = pr.owner;
          const atkRig = attackerId === 'p1' ? p1Rig : p2Rig;
          this.applyDamage(targetStats, pr.damage, pr.deflected ? '-14 DEFLECT HIT' : `-${pr.damage} BOLT`, targetRig, atkRig, targetId, attackerId);
          this.onImpact?.({ kind: 'bolt', x: pr.x, y: pr.y, z: pr.z });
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
