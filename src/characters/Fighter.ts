import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { resolveAssetUrl } from '../assets/assetPaths';

export type FighterId = 'p1' | 'p2';
export type FighterAction = 'idle' | 'move' | 'light' | 'heavy' | 'block' | 'dodge' | 'hit' | 'ko';

export interface FighterSpec {
  readonly id: FighterId;
  readonly name: string;
  readonly modelPath: string;
  readonly accentColor: string;
  readonly armorColor: string;
  readonly targetHeight: number;
  readonly applyObsidianMaterial: boolean;
  /** Some exported GLBs are Z-up; auto-rotates if Z extent dominates Y extent. */
  readonly autoFixUpAxis: boolean;
}

export const FIGHTER_SPECS: Readonly<Record<FighterId, FighterSpec>> = {
  p1: {
    id: 'p1',
    name: 'Obsidian Knight',
    modelPath: 'assets/models/characters/fighter-1.glb',
    accentColor: '#67dcff',
    armorColor: '#1f2630',
    targetHeight: 2.35,
    applyObsidianMaterial: true,
    autoFixUpAxis: true,
  },
  p2: {
    id: 'p2',
    name: 'Sanctum Warden',
    modelPath: 'assets/models/characters/fighter-2.glb',
    accentColor: '#ffbe5c',
    armorColor: '#3a2d28',
    targetHeight: 2.35,
    applyObsidianMaterial: false,
    autoFixUpAxis: true,
  },
};

const ACTION_DURATIONS: Record<FighterAction, number> = {
  idle: 0,
  move: 0,
  light: 0.38,
  heavy: 0.62,
  block: 0.25,
  dodge: 0.36,
  hit: 0.28,
  ko: 1.0,
};

function createShadowDiscTexture(): CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 6, 14, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 6, 14, 0.28)');
  grad.addColorStop(1, 'rgba(0, 6, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Wraps a fighter's transform, procedural silhouette fallback, async GLB model
 * swap, ground ring, contact shadow, glowing slash arc, and hit/block VFX.
 */
export class Fighter {
  readonly root = new Group();
  readonly bodyPivot = new Group();
  readonly spec: FighterSpec;

  position = new Vector3();
  velocity = new Vector3();
  facingAngle = 0;

  hp = 100;
  readonly maxHp = 100;
  stamina = 100;
  readonly maxStamina = 100;

  action: FighterAction = 'idle';
  actionTimer = 0;
  actionDuration = 0;
  attackHitDelivered = false;
  hitFlash = 0;
  glbLoaded = false;

  private readonly fallbackGroup: Group;
  private glbGroup: Group | null = null;
  private readonly ringMat: MeshBasicMaterial;
  private readonly slashArc: Mesh;
  private readonly slashMat: MeshBasicMaterial;
  private readonly shieldBubble: Mesh;
  private readonly shieldMat: MeshBasicMaterial;
  private readonly hitMaterials: MeshStandardMaterial[] = [];
  private readonly ownedMaterials: Material[] = [];
  private readonly ownedTextures: CanvasTexture[] = [];
  private readonly ownedGeometries: Array<{ dispose(): void }> = [];

  constructor(spec: FighterSpec) {
    this.spec = spec;
    this.root.name = `fighter-${spec.id}`;
    this.bodyPivot.name = `fighter-${spec.id}-pivot`;
    this.root.add(this.bodyPivot);

    // Contact shadow + accent base ring for crisp readability
    const shadowTex = createShadowDiscTexture();
    this.ownedTextures.push(shadowTex);
    const shadowGeo = new PlaneGeometry(1.9, 1.9);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    const shadowMesh = new Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.025;
    this.root.add(shadowMesh);

    const ringGeo = new RingGeometry(0.68, 0.82, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new MeshBasicMaterial({
      color: new Color(spec.accentColor),
      transparent: true,
      opacity: 0.55,
      side: DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new Mesh(ringGeo, this.ringMat);
    ringMesh.position.y = 0.032;
    this.root.add(ringMesh);

    // Slash arc VFX shown during light/heavy swings
    const slashGeo = new TorusGeometry(1.25, 0.09, 6, 20, Math.PI * 0.78);
    slashGeo.rotateX(Math.PI / 2);
    this.slashMat = new MeshBasicMaterial({
      color: new Color(spec.accentColor),
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });
    this.slashArc = new Mesh(slashGeo, this.slashMat);
    this.slashArc.position.set(0, 1.28, 0.45);
    this.slashArc.visible = false;
    this.root.add(this.slashArc);

    // Subtle guard shield ring shown when blocking
    const shieldGeo = new RingGeometry(0.45, 0.72, 24);
    this.shieldMat = new MeshBasicMaterial({
      color: new Color(spec.accentColor),
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });
    this.shieldBubble = new Mesh(shieldGeo, this.shieldMat);
    this.shieldBubble.position.set(0, 1.25, 0.82);
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    this.ownedGeometries.push(shadowGeo, ringGeo, slashGeo, shieldGeo);
    this.ownedMaterials.push(shadowMat, this.ringMat, this.slashMat, this.shieldMat);

    // Instant stylized stand-in visible until the GLB finishes loading
    this.fallbackGroup = this.buildFallbackSilhouette();
    this.bodyPivot.add(this.fallbackGroup);
  }

  async loadModel(baseUrl: string = import.meta.env.BASE_URL): Promise<boolean> {
    const loader = new GLTFLoader();
    try {
      const url = resolveAssetUrl(this.spec.modelPath, baseUrl);
      const gltf = await loader.loadAsync(url);
      const model = gltf.scene;
      this.normalizeModel(model);
      this.bodyPivot.remove(this.fallbackGroup);
      this.glbGroup = model;
      this.bodyPivot.add(model);
      this.glbLoaded = true;
      return true;
    } catch (error) {
      console.warn(`[Frostspire] Fighter "${this.spec.id}" GLB failed to load; using fallback rig.`, error);
      return false;
    }
  }

  reset(x: number, y: number, z: number, facingX: number, facingZ: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.facingAngle = Math.atan2(facingX, facingZ);
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.action = 'idle';
    this.actionTimer = 0;
    this.actionDuration = 0;
    this.attackHitDelivered = false;
    this.hitFlash = 0;
    this.syncTransform(0);
  }

  startAction(next: FighterAction): boolean {
    if (this.action === 'ko') return false;
    if (next === 'light' || next === 'heavy' || next === 'dodge') {
      if (this.action === 'light' || this.action === 'heavy' || this.action === 'dodge' || this.action === 'hit') {
        return false;
      }
      const cost = next === 'heavy' ? 24 : next === 'dodge' ? 20 : 12;
      if (this.stamina < cost) return false;
      this.stamina = Math.max(0, this.stamina - cost);
    }
    this.action = next;
    this.actionTimer = 0;
    this.actionDuration = ACTION_DURATIONS[next];
    this.attackHitDelivered = false;
    return true;
  }

  takeDamage(amount: number, blocked: boolean): void {
    if (this.action === 'ko') return;
    const actual = blocked ? Math.round(amount * 0.28) : amount;
    this.hp = Math.max(0, this.hp - actual);
    this.hitFlash = blocked ? 0.45 : 1.0;

    if (this.hp <= 0) {
      this.action = 'ko';
      this.actionTimer = 0;
      this.actionDuration = ACTION_DURATIONS.ko;
    } else if (!blocked) {
      this.action = 'hit';
      this.actionTimer = 0;
      this.actionDuration = ACTION_DURATIONS.hit;
    }
  }

  updateVisuals(time: number, delta: number): void {
    this.hitFlash = Math.max(0, this.hitFlash - delta * 3.8);

    // Subtle emissive hit flash on armored materials
    for (const mat of this.hitMaterials) {
      mat.emissiveIntensity = this.hitFlash > 0.05 ? this.hitFlash * 1.4 : mat.userData.baseEmissive ?? 0.08;
      if (this.hitFlash > 0.05) {
        mat.emissive.set('#ffffff');
      } else {
        mat.emissive.set(mat.userData.baseEmissiveColor ?? this.spec.accentColor);
      }
    }

    this.syncTransform(time);
  }

  private syncTransform(time: number): void {
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facingAngle;

    const p = this.bodyPivot;
    p.position.set(0, 0, 0);
    p.rotation.set(0, 0, 0);
    p.scale.set(1, 1, 1);

    this.slashArc.visible = false;
    this.shieldBubble.visible = false;
    this.ringMat.opacity = this.action === 'ko' ? 0.16 : 0.48 + Math.sin(time * 2.5) * 0.1;

    const t = this.actionDuration > 0 ? Math.min(this.actionTimer / this.actionDuration, 1) : 0;

    switch (this.action) {
      case 'idle': {
        const breathe = Math.sin(time * 2.4 + (this.spec.id === 'p1' ? 0 : 1.7));
        p.position.y = breathe * 0.035;
        p.scale.y = 1 + breathe * 0.015;
        break;
      }
      case 'move': {
        const stride = Math.sin(time * 12);
        p.position.y = Math.abs(stride) * 0.09;
        p.rotation.x = 0.14;
        p.rotation.z = stride * 0.055;
        break;
      }
      case 'light': {
        const swing = Math.sin(t * Math.PI);
        p.position.z = swing * 0.42;
        p.rotation.y = (t - 0.5) * 1.45;
        p.rotation.x = swing * 0.2;
        if (t > 0.22 && t < 0.8) {
          this.slashArc.visible = true;
          this.slashArc.rotation.y = -0.9 + t * 2.4;
          this.slashArc.scale.setScalar(1.0);
          this.slashMat.opacity = Math.sin(((t - 0.22) / 0.58) * Math.PI) * 0.85;
        }
        break;
      }
      case 'heavy': {
        if (t < 0.35) {
          const windup = t / 0.35;
          p.position.z = -windup * 0.28;
          p.rotation.y = -windup * 0.8;
          p.rotation.x = -windup * 0.16;
        } else {
          const k = (t - 0.35) / 0.65;
          const slam = Math.sin(k * Math.PI);
          p.position.z = slam * 0.72;
          p.rotation.y = -0.8 + k * 2.2;
          p.rotation.x = slam * 0.34;
          this.slashArc.visible = true;
          this.slashArc.rotation.y = -1.2 + k * 3.0;
          this.slashArc.scale.setScalar(1.38);
          this.slashMat.opacity = slam * 0.95;
        }
        break;
      }
      case 'block': {
        p.rotation.x = -0.08;
        p.position.z = -0.1;
        this.shieldBubble.visible = true;
        this.shieldMat.opacity = 0.42 + Math.sin(time * 8) * 0.08;
        break;
      }
      case 'dodge': {
        const arc = Math.sin(t * Math.PI);
        p.position.y = arc * 0.35;
        p.rotation.y = t * Math.PI * 2;
        p.rotation.x = 0.22 * arc;
        break;
      }
      case 'hit': {
        const recoil = Math.sin(t * Math.PI);
        p.position.z = -recoil * 0.28;
        p.rotation.x = -recoil * 0.28;
        break;
      }
      case 'ko': {
        const fall = Math.min(t * 1.4, 1);
        const eased = fall * fall * (3 - 2 * fall);
        p.rotation.x = -eased * (Math.PI / 2 - 0.1);
        p.position.y = eased * 0.28;
        break;
      }
    }
  }

  private normalizeModel(model: Group): void {
    // Some GLBs from Blender/trimesh arrive Z-up; detect by comparing extents.
    let box = new Box3().setFromObject(model);
    let size = new Vector3();
    box.getSize(size);

    if (this.spec.autoFixUpAxis && size.z > size.y * 1.25 && size.z > size.x * 1.25) {
      model.rotation.x = -Math.PI / 2;
      model.updateMatrixWorld(true);
      box = new Box3().setFromObject(model);
      box.getSize(size);
    }

    const height = Math.max(size.y, 0.001);
    const scale = this.spec.targetHeight / height;
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    box = new Box3().setFromObject(model);
    const center = new Vector3();
    box.getCenter(center);

    // Center horizontally and place feet cleanly at y = 0.
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;

    // Apply stylized PBR obsidian armor material for the untextured knight GLB.
    model.traverse((node: Object3D) => {
      if (!(node instanceof Mesh)) return;
      node.castShadow = true;
      node.receiveShadow = true;

      if (this.spec.applyObsidianMaterial) {
        const obsidian = new MeshStandardMaterial({
          name: 'ObsidianKnightMetalPlate',
          color: new Color('#2a3442'),
          roughness: 0.30,
          metalness: 0.86,
          emissive: new Color(this.spec.accentColor),
          emissiveIntensity: 0.04,
          envMapIntensity: 1.15,
        });
        obsidian.userData.baseEmissive = 0.04;
        obsidian.userData.baseEmissiveColor = this.spec.accentColor;
        node.material = obsidian;
        this.hitMaterials.push(obsidian);
        this.ownedMaterials.push(obsidian);
      } else {
        // Keep embedded leather/cloth/cloak textures readable with matte response.
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m instanceof MeshStandardMaterial) {
            m.roughness = 0.78;
            m.metalness = 0.14;
            m.envMapIntensity = 0.48;
            m.emissive = new Color('#ffcf99');
            m.emissiveIntensity = 0.02;
            m.userData.baseEmissive = 0.02;
            m.userData.baseEmissiveColor = '#ffcf99';
            this.hitMaterials.push(m);
          }
        }
      }
    });
  }

  private buildFallbackSilhouette(): Group {
    const g = new Group();
    const armorMat = new MeshStandardMaterial({
      color: new Color(this.spec.armorColor),
      roughness: 0.38,
      metalness: 0.78,
      emissive: new Color(this.spec.accentColor),
      emissiveIntensity: 0.08,
    });
    armorMat.userData.baseEmissive = 0.08;
    armorMat.userData.baseEmissiveColor = this.spec.accentColor;
    const accentMat = new MeshStandardMaterial({
      color: new Color(this.spec.accentColor),
      emissive: new Color(this.spec.accentColor),
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.3,
    });
    this.hitMaterials.push(armorMat);
    this.ownedMaterials.push(armorMat, accentMat);

    const torso = new Mesh(new CapsuleGeometry(0.32, 0.72, 4, 10), armorMat);
    torso.position.y = 1.25;
    torso.castShadow = true;
    g.add(torso);

    const helm = new Mesh(new ConeGeometry(0.24, 0.48, 8), armorMat);
    helm.position.y = 2.02;
    helm.castShadow = true;
    g.add(helm);

    const visor = new Mesh(new BoxGeometry(0.24, 0.06, 0.22), accentMat);
    visor.position.set(0, 1.94, 0.14);
    g.add(visor);

    const blade = new Mesh(new BoxGeometry(0.08, 1.35, 0.04), accentMat);
    blade.position.set(0.46, 1.25, 0.38);
    blade.rotation.x = 0.65;
    blade.castShadow = true;
    g.add(blade);

    return g;
  }

  dispose(): void {
    this.ownedGeometries.forEach((g) => g.dispose());
    this.ownedMaterials.forEach((m) => m.dispose());
    this.ownedTextures.forEach((t) => t.dispose());
    if (this.glbGroup) {
      this.glbGroup.traverse((node: Object3D) => {
        if (node instanceof Mesh) {
          node.geometry?.dispose();
        }
      });
    }
  }
}

