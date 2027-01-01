import {
  AxesHelper,
  Bone,
  Box3,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  SkeletonHelper,
  SkinnedMesh,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { resolveAssetUrl } from '../assets/assetPaths';
import { COMBAT_TIMINGS, GAME_CHARACTERS } from '../config/gameConfig';
import { AnimationPlayer, CAST_BOLT_SWING, HEAVY_SLAM_SWING, SLASH_SWING } from './AnimationPlayer';
import {
  LOCOMOTION_PROFILES,
  LocomotionController,
  type LocomotionInput,
  type LocomotionSnapshot,
  type LocomotionState,
} from './LocomotionController';

export type CharacterId = 'p1' | 'p2';

export interface CharacterAudit {
  readonly id: CharacterId;
  readonly label: string;
  readonly modelPath: string;
  readonly loaded: boolean;
  readonly hasSkeleton: boolean;
  readonly boneCount: number;
  readonly skinnedMeshCount: number;
  readonly clipNames: readonly string[];
  readonly triangleCount: number;
  readonly targetHeight: number;
}

export interface GripTransform {
  x: number;
  y: number;
  z: number;
  rx: number; // degrees
  ry: number;
  rz: number;
}

export const DEFAULT_GRIPS: Readonly<Record<CharacterId, GripTransform>> = {
  // Hand_R bone local space: grip offset seats the leather wrap inside the palm.
  p1: { x: 0.0, y: 0.06, z: 0.02, rx: 90, ry: 0, rz: 12 },
  p2: { x: 0.0, y: 0.04, z: 0.03, rx: 86, ry: -8, rz: 10 },
};

export interface CharacterSpec {
  readonly id: CharacterId;
  readonly label: string;
  readonly modelPath: string;
  readonly fbxClips?: Readonly<Record<string, string>>;
  readonly accentColor: string;
  readonly baseColor: string;
  readonly targetHeight: number;
  readonly applyObsidianPlate: boolean;
}

export const SILVA_STONE_SPEC: CharacterSpec = {
  id: 'p1',
  label: 'Silva Stone (Fate Knight)',
  modelPath: 'assets/models/characters/p3_fate_knight_packed.glb',
  accentColor: '#ffd06b',
  baseColor: '#2d3748',
  targetHeight: GAME_CHARACTERS.p1.targetHeight,
  applyObsidianPlate: false,
};

export const CHARACTER_SPECS: Readonly<Record<CharacterId, CharacterSpec>> = {
  p1: {
    id: 'p1',
    label: `${GAME_CHARACTERS.p1.name} (player_1)`,
    modelPath: 'assets/models/characters/p1_paladin_packed.glb',
    accentColor: GAME_CHARACTERS.p1.accentColor,
    baseColor: '#253547',
    targetHeight: GAME_CHARACTERS.p1.targetHeight,
    applyObsidianPlate: false,
  },
  p2: {
    id: 'p2',
    label: `${GAME_CHARACTERS.p2.name} (player_2)`,
    modelPath: 'assets/models/characters/p2_brute_packed.glb',
    accentColor: GAME_CHARACTERS.p2.accentColor,
    baseColor: '#3a2b24',
    targetHeight: GAME_CHARACTERS.p2.targetHeight,
    applyObsidianPlate: false,
  },
};

const glbBufferCache = new Map<string, Promise<ArrayBuffer>>();
const glbLoadMetrics = new Map<string, { bytes: number; ms: number }>();

/**
 * Fetch and cache a character GLB ArrayBuffer once in memory so switching
 * between Paladin and Silva Stone parses locally with zero network wait.
 */
export async function preloadCharacterGlb(
  relPath: string,
  baseUrl: string = import.meta.env.BASE_URL,
  onBytes?: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const url = resolveAssetUrl(relPath, baseUrl);
  const cached = glbBufferCache.get(url);
  if (cached) return cached;

  const promise = (async () => {
    const t0 = performance.now();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
    const total = Number(res.headers.get('content-length') || 0);
    let buf: ArrayBuffer;
    if (res.body && onBytes && total > 0) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onBytes(received, total);
      }
      const merged = new Uint8Array(received);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.byteLength;
      }
      buf = merged.buffer;
    } else {
      buf = await res.arrayBuffer();
      if (onBytes) onBytes(buf.byteLength, total || buf.byteLength);
    }
    glbLoadMetrics.set(relPath, { bytes: buf.byteLength, ms: Math.round(performance.now() - t0) });
    return buf;
  })();

  glbBufferCache.set(url, promise);
  promise.catch(() => {
    glbBufferCache.delete(url);
  });
  return promise;
}

export function getGlbLoadMetrics(): Readonly<Record<string, { bytes: number; ms: number }>> {
  return Object.fromEntries(glbLoadMetrics.entries());
}

function createContactShadowTex(): CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 6, 14, 0.56)');
  grad.addColorStop(0.55, 'rgba(0, 6, 14, 0.25)');
  grad.addColorStop(1, 'rgba(0, 6, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildWeaponProp(id: CharacterId, accent: string): Group {
  const prop = new Group();
  prop.name = id === 'p1' ? 'prop_guardian_greatsword' : 'prop_ranger_blade';

  const steelMat = new MeshStandardMaterial({ color: '#c4d0dc', roughness: 0.25, metalness: 0.9 });
  const guardMat = new MeshStandardMaterial({ color: id === 'p1' ? '#2c3645' : '#9c7944', roughness: 0.36, metalness: 0.85 });
  const edgeMat = new MeshStandardMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.5,
  });

  if (id === 'p1') {
    const blade = new Mesh(new BoxGeometry(0.11, 1.38, 0.03), steelMat);
    blade.position.y = 0.82;
    blade.castShadow = true;
    const guard = new Mesh(new BoxGeometry(0.42, 0.07, 0.09), guardMat);
    guard.position.y = 0.12;
    const hilt = new Mesh(new CylinderGeometry(0.032, 0.036, 0.34, 8), guardMat);
    hilt.position.y = -0.06;
    const fuller = new Mesh(new BoxGeometry(0.03, 1.0, 0.038), edgeMat);
    fuller.position.y = 0.72;
    prop.add(blade, guard, hilt, fuller);
  } else {
    const blade = new Mesh(new BoxGeometry(0.075, 1.02, 0.022), steelMat);
    blade.position.y = 0.62;
    blade.castShadow = true;
    const guard = new Mesh(new BoxGeometry(0.28, 0.05, 0.065), guardMat);
    guard.position.y = 0.1;
    const hilt = new Mesh(new CylinderGeometry(0.026, 0.028, 0.26, 8), guardMat);
    hilt.position.y = -0.04;
    const tip = new Mesh(new ConeGeometry(0.042, 0.18, 4), edgeMat);
    tip.position.y = 1.22;
    prop.add(blade, guard, hilt, tip);
  }
  return prop;
}

export class CharacterRig {
  readonly spec: CharacterSpec;
  readonly root = new Group();
  readonly bodyPivot = new Group();
  readonly locomotion: LocomotionController;
  readonly player = new AnimationPlayer();

  // Named attachment sockets for future authored props/weapons
  readonly sockets: Readonly<Record<'handR' | 'handL' | 'back' | 'head', Group>>;

  private glbGroup: Group | null = null;
  private mountedModelPath: string | null = null;
  private modelLoadGen = 0;
  private pendingModelLoad: Promise<CharacterAudit> | null = null;
  private pendingSwapPath: string | null = null;
  private originalGlbGroup: Group | null = null;
  private showingOriginal = false;
  private useRawGlb = true;
  private actionState: 'light' | 'heavy' | 'block' | 'dodge' | null = null;
  private actionTimer = 0;
  private actionDuration = 0;
  // 150ms input buffer so pressing Roll/Slide slightly before previous move ends fires seamlessly!
  private bufferedMove: 'dodge' | 'slide' | 'light' | 'heavy' | 'cast_bolt' | 'pulse' | 'power' | null = null;
  private bufferTimer = 0;
  private skeletonHelper: SkeletonHelper | null = null;
  private readonly collisionHelper: Mesh;
  private readonly leftFootMarker: Mesh;
  private readonly rightFootMarker: Mesh;
  private readonly leftFootMat: MeshBasicMaterial;
  private readonly rightFootMat: MeshBasicMaterial;
  private readonly weaponProp: Group;
  private readonly scabbardProp: Group;
  private readonly gripGizmo: AxesHelper;
  private readonly handPreviewLight: PointLight;
  gripTransform: GripTransform;
  private handBoneRef: Object3D | null = null;
  swordDrawn = true;
  private drawTransitionTimer = 0;
  private drawTargetState: 'draw' | 'sheathe' | null = null;
  private drawSwapped = false;
  private readonly powerRing: Mesh;
  private readonly powerRingMat: MeshBasicMaterial;
  private powerTimer = 0;
  private readonly baseRingMat: MeshBasicMaterial;

  private forcedState: LocomotionState | null = null;
  private auditState: CharacterAudit;
  private readonly ownedMaterials: Material[] = [];
  private readonly ownedTextures: CanvasTexture[] = [];
  private readonly ownedGeometries: Array<{ dispose(): void }> = [];

  constructor(spec: CharacterSpec) {
    this.spec = spec;
    this.locomotion = new LocomotionController(LOCOMOTION_PROFILES[spec.id]);
    this.root.name = `character-${spec.id}`;
    this.bodyPivot.name = `character-${spec.id}-pivot`;
    this.root.add(this.bodyPivot);

    // Named attachment sockets
    const handR = new Group();
    handR.name = 'socket_hand_r';
    handR.position.set(0.42, 1.05, 0.22);
    handR.rotation.set(0.75, 0, -0.15);

    const handL = new Group();
    handL.name = 'socket_hand_l';
    handL.position.set(-0.42, 1.05, 0.22);

    const back = new Group();
    back.name = 'socket_back';
    back.position.set(0, 1.42, -0.26);
    back.rotation.set(0, 0, 0.55);

    const head = new Group();
    head.name = 'socket_head';
    head.position.set(0, 2.25, 0);

    this.sockets = { handR, handL, back, head };
    this.bodyPivot.add(handR, handL, back, head);

    // Lightweight visual weapon prop preview + dark leather scabbard + editable grip transform
    this.gripTransform = { ...DEFAULT_GRIPS[spec.id] };
    this.weaponProp = buildWeaponProp(spec.id, spec.accentColor);
    this.weaponProp.visible = false;
    handR.add(this.weaponProp);

    this.gripGizmo = new AxesHelper(0.38);
    this.gripGizmo.visible = false;
    handR.add(this.gripGizmo);

    this.handPreviewLight = new PointLight('#fff3df', 3.4, 7.5, 1.4);
    this.handPreviewLight.position.set(0.18, 0.22, 0.45);
    this.handPreviewLight.visible = false;
    handR.add(this.handPreviewLight);

    this.scabbardProp = new Group();
    this.scabbardProp.name = 'knight_back_scabbard';
    const scabLeather = new MeshStandardMaterial({ color: '#1e1815', roughness: 0.78, metalness: 0.1 });
    const scabBronze = new MeshStandardMaterial({ color: '#b58d4e', roughness: 0.32, metalness: 0.88 });
    const scabBody = new Mesh(new BoxGeometry(0.11, 1.18, 0.045), scabLeather);
    scabBody.position.y = 0.54;
    const scabLocket = new Mesh(new BoxGeometry(0.14, 0.1, 0.065), scabBronze);
    scabLocket.position.y = 1.08;
    const scabChape = new Mesh(new ConeGeometry(0.06, 0.18, 4), scabBronze);
    scabChape.position.y = -0.1;
    scabChape.rotation.x = Math.PI;
    this.scabbardProp.add(scabBody, scabLocket, scabChape);
    this.scabbardProp.visible = false;
    this.ownedMaterials.push(scabLeather, scabBronze);
    back.add(this.scabbardProp);

    // Ground contact shadow + accent ring
    const shadowTex = createContactShadowTex();
    this.ownedTextures.push(shadowTex);
    const shadowGeo = new PlaneGeometry(1.85, 1.85);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85 });
    const shadow = new Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.022;
    this.root.add(shadow);

    const ringGeo = new RingGeometry(0.62, 0.72, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.baseRingMat = new MeshBasicMaterial({
      color: new Color(spec.accentColor),
      transparent: true,
      opacity: 0.42,
      side: DoubleSide,
      depthWrite: false,
    });
    const ring = new Mesh(ringGeo, this.baseRingMat);
    ring.position.y = 0.028;
    this.root.add(ring);

    // Collision capsule helper (toggled from Dev Dashboard)
    const capGeo = new CapsuleGeometry(0.45, 1.4, 4, 12);
    const capMat = new MeshBasicMaterial({ color: '#7dff9e', wireframe: true, transparent: true, opacity: 0.6 });
    this.collisionHelper = new Mesh(capGeo, capMat);
    this.collisionHelper.position.y = 1.15;
    this.collisionHelper.visible = false;
    this.root.add(this.collisionHelper);

    // Foot-contact markers (toggled from Dev Dashboard)
    const footGeo = new RingGeometry(0.11, 0.19, 16);
    footGeo.rotateX(-Math.PI / 2);
    this.leftFootMat = new MeshBasicMaterial({ color: '#58ff96', side: DoubleSide, transparent: true, opacity: 0.9 });
    this.rightFootMat = new MeshBasicMaterial({ color: '#58ff96', side: DoubleSide, transparent: true, opacity: 0.9 });
    this.leftFootMarker = new Mesh(footGeo, this.leftFootMat);
    this.rightFootMarker = new Mesh(footGeo, this.rightFootMat);
    this.leftFootMarker.position.set(-0.22, 0.04, 0.04);
    this.rightFootMarker.position.set(0.22, 0.04, 0.04);
    this.leftFootMarker.visible = false;
    this.rightFootMarker.visible = false;
    this.root.add(this.leftFootMarker, this.rightFootMarker);

    // Expanding arcane power shockwave ring
    const pRingGeo = new RingGeometry(0.4, 0.72, 36);
    pRingGeo.rotateX(-Math.PI / 2);
    this.powerRingMat = new MeshBasicMaterial({
      color: new Color(spec.accentColor),
      transparent: true,
      opacity: 0,
      side: DoubleSide,
      depthWrite: false,
    });
    this.powerRing = new Mesh(pRingGeo, this.powerRingMat);
    this.powerRing.position.y = 0.08;
    this.powerRing.visible = false;
    this.root.add(this.powerRing);

    this.ownedGeometries.push(shadowGeo, ringGeo, capGeo, footGeo, pRingGeo);
    this.ownedMaterials.push(shadowMat, this.baseRingMat, capMat, this.leftFootMat, this.rightFootMat, this.powerRingMat);

    this.auditState = {
      id: spec.id,
      label: spec.label,
      modelPath: spec.modelPath,
      loaded: false,
      hasSkeleton: false,
      boneCount: 0,
      skinnedMeshCount: 0,
      clipNames: [],
      triangleCount: 0,
      targetHeight: spec.targetHeight,
    };
  }

  get audit(): CharacterAudit {
    return this.auditState;
  }

  get hasVisibleModel(): boolean {
    return Boolean(this.glbGroup?.visible && this.glbGroup.parent === this.bodyPivot && this.auditState.loaded);
  }

  hasVisibleModelFor(modelPath: string): boolean {
    return this.hasVisibleModel && this.mountedModelPath === modelPath;
  }

  async swapModel(modelPath: string, baseUrl: string = import.meta.env.BASE_URL): Promise<CharacterAudit> {
    if (this.spec.modelPath === modelPath && this.hasVisibleModel) {
      return this.auditState;
    }
    if (this.pendingSwapPath === modelPath && this.pendingModelLoad) return this.pendingModelLoad;
    const gen = ++this.modelLoadGen;
    this.pendingSwapPath = modelPath;
    this.actionState = null;
    this.actionTimer = 0;
    this.actionDuration = 0;
    this.bufferedMove = null;
    this.bufferTimer = 0;
    this.powerTimer = 0;
    this.drawTargetState = null;
    this.forcedState = null;
    const prevPath = this.spec.modelPath;
    (this.spec as { modelPath: string }).modelPath = modelPath;
    const task = this.loadModel(baseUrl, gen);
    this.pendingModelLoad = task;
    try {
      return await task;
    } catch (e) {
      if (gen === this.modelLoadGen) this.pendingSwapPath = null;
      (this.spec as { modelPath: string }).modelPath = prevPath;
      throw e;
    } finally {
      if (gen === this.modelLoadGen) {
        this.pendingSwapPath = null;
        this.pendingModelLoad = null;
      }
    }
  }

  async loadModel(baseUrl: string = import.meta.env.BASE_URL, generation?: number): Promise<CharacterAudit> {
    const gen = generation ?? ++this.modelLoadGen;
    const isFbx = this.spec.modelPath.toLowerCase().endsWith('.fbx');
    try {
      const url = resolveAssetUrl(this.spec.modelPath, baseUrl);
      let model: Group;
      let clips: import('three').AnimationClip[] = [];

      if (isFbx) {
        const fbxLoader = new FBXLoader();
        const baseObj = await fbxLoader.loadAsync(url);
        model = baseObj;
        const clipMap = this.spec.fbxClips;
        if (clipMap) {
          // Cache each unique FBX URL so shared clips (e.g. idle/parry, walk/run) download & parse ONCE!
          const cache = new Map<string, Promise<Group>>();
          cache.set(url, Promise.resolve(baseObj));
          const getFbx = (relPath: string): Promise<Group> => {
            const fullUrl = resolveAssetUrl(relPath, baseUrl);
            let p = cache.get(fullUrl);
            if (!p) {
              p = fbxLoader.loadAsync(fullUrl);
              cache.set(fullUrl, p);
            }
            return p;
          };
          const entries = Object.entries(clipMap);
          const loaded = await Promise.all(
            entries.map(async ([clipName, relPath]) => {
              const clipObj = await getFbx(relPath);
              return { clipName, raw: clipObj.animations[0] };
            }),
          );
          for (const { clipName, raw } of loaded) {
            if (raw) {
              const cloned = raw.clone();
              cloned.name = clipName;
              cloned.tracks = cloned.tracks.filter(
                (t) => !t.name.includes('Hips.position'),
              );
              clips.push(cloned);
            }
          }
        } else {
          clips = baseObj.animations;
        }
      } else {
        const loader = new GLTFLoader();
        let gltf: Awaited<ReturnType<GLTFLoader['loadAsync']>> | null = null;
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const buf = await preloadCharacterGlb(this.spec.modelPath, baseUrl);
            gltf = await loader.parseAsync(buf.slice(0), '');
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!gltf) throw lastErr ?? new Error(`Failed to load ${url}`);
        model = gltf.scene;
        // Strip horizontal root motion tracks while preserving vertical (Y) height on Dr Steel's
        // Armature.position so he never sinks into the floor during roll or loses natural bounce.
        const isDeletedRootTrack = (name: string): boolean => {
          const lower = name.toLowerCase();
          return (
            lower.includes('hips.position') ||
            lower.includes('pelvis.position') ||
            lower.includes('root.position')
          );
        };
        clips = gltf.animations.map((raw) => {
          const cloned = raw.clone();
          const clipIsRoll = cloned.name.toLowerCase().includes('roll');
          cloned.tracks = cloned.tracks
            .filter((t) => !isDeletedRootTrack(t.name))
            .map((t) => {
              if (!t.name.toLowerCase().includes('armature.position')) return t;
              const vals = t.values;
              if (vals.length < 3) return t;
              const x0 = vals[0]!;
              const y0 = vals[1]!;
              const z0 = vals[2]!;
              for (let i = 0; i < vals.length; i += 3) {
                vals[i] = x0; // lock horizontal X
                vals[i + 2] = z0; // lock horizontal Z
                if (clipIsRoll) {
                  // Gently lift the tuck/flip without flattening the crouch or dipping underground.
                  const dy = vals[i + 1]! - y0;
                  vals[i + 1] = dy < 0 ? y0 + dy * 0.12 : y0 + dy * 0.85;
                }
              }
              return t;
            });
          // Speed up Silva Stone's slow 2.40s roll to a crisp 1.37s full somersault (never truncated mid-air!)
          if (clipIsRoll && this.spec.modelPath.includes('p3_fate_knight_packed') && cloned.duration > 1.8) {
            const rollSpeed = 1.75;
            cloned.duration /= rollSpeed;
            for (const track of cloned.tracks) {
              for (let i = 0; i < track.times.length; i += 1) {
                track.times[i] = track.times[i]! / rollSpeed;
              }
            }
          }
          return cloned;
        });

        // Dr Steel / Silva Stone: replace the awkward run clip with a faster (1.65x) walk cycle.
        if (this.spec.modelPath.includes('p3_fate_knight_packed')) {
          const walkClip =
            clips.find((c) => c.name.toLowerCase() === 'walk') ??
            clips.find((c) => c.name.toLowerCase().includes('walk'));
          if (walkClip) {
            const speedFactor = 1.65;
            const fastRun = walkClip.clone();
            fastRun.name = 'run';
            fastRun.duration = walkClip.duration / speedFactor;
            for (const track of fastRun.tracks) {
              for (let i = 0; i < track.times.length; i += 1) {
                track.times[i] = track.times[i]! / speedFactor;
              }
            }
            const runIdx = clips.findIndex((c) => c.name.toLowerCase() === 'run');
            if (runIdx >= 0) clips[runIdx] = fastRun;
            else clips.push(fastRun);
          }
        }
      }

      // Discard stale model if a newer swapModel()/loadModel() started while downloading!
      // Guarantees we NEVER render 2 models stacked on the same fighter (3 models in 1 map).
      if (gen !== this.modelLoadGen) {
        return this.auditState;
      }

      let bones = 0;
      let skinned = 0;
      let tris = 0;
      model.traverse((node: Object3D) => {
        if (node instanceof Bone) bones += 1;
        if (node instanceof SkinnedMesh) skinned += 1;
        if (node instanceof Mesh) {
          node.castShadow = true;
          node.receiveShadow = true;
          // Prevent skinned meshes from vanishing when roll/slash/death animations move past bind bounds!
          node.frustumCulled = false;
          const idx = node.geometry.index;
          const pos = node.geometry.getAttribute('position');
          if (idx) tris += idx.count / 3;
          else if (pos) tris += pos.count / 3;
        }
      });

      this.normalizeModel(model);
      // Always remove any previous model & skeleton before mounting the new one.
      if (this.skeletonHelper) {
        this.skeletonHelper.parent?.remove(this.skeletonHelper);
        this.skeletonHelper.dispose();
        this.skeletonHelper = null;
      }
      if (this.glbGroup) {
        this.bodyPivot.remove(this.glbGroup);
        this.disposeObjectTree(this.glbGroup);
        this.glbGroup = null;
      }
      this.player.dispose();
      this.glbGroup = model;
      this.mountedModelPath = this.spec.modelPath;
      model.visible = true;
      this.bodyPivot.add(model);

      if (skinned > 0 || bones > 0) {
        // Attach scabbard to Chest bone & steel sword to Hand_R / weapon_r bone (no duplicate overlapping prop).
        this.handBoneRef = model.getObjectByName('Hand_R') ?? model.getObjectByName('weapon_r') ?? null;

        if (this.handBoneRef) {
          this.weaponProp.visible = false;
          this.handBoneRef.add(this.gripGizmo);
          this.handBoneRef.add(this.handPreviewLight);
          this.attachSwordToHand();
        }
        this.scabbardProp.visible = false;

        // Disable matrixAutoUpdate so SkeletonHelper stays locked to world bone positions (no double transform).
        this.skeletonHelper = new SkeletonHelper(model);
        this.skeletonHelper.matrixAutoUpdate = false;
        this.skeletonHelper.visible = false;
        this.root.parent?.add(this.skeletonHelper);
      }

      if (clips.some((c) => c.name.toLowerCase() === 'idle')) {
        this.player.setHoldIdleStance(true);
      }
      this.player.attach(model, clips);
      // Sample idle frame 0 and seat the lowest foot/toe bone flush onto the ground (eliminates floating!)
      this.player.update(0.001);
      model.updateMatrixWorld(true);
      this.seatFeetOnGround(model);

      this.auditState = {
        id: this.spec.id,
        label: this.spec.label,
        modelPath: this.spec.modelPath,
        loaded: true,
        hasSkeleton: bones > 0 || skinned > 0,
        boneCount: bones,
        skinnedMeshCount: skinned,
        clipNames: clips.map((a) => a.name),
        triangleCount: Math.round(tris),
        targetHeight: this.spec.targetHeight,
      };
    } catch (error) {
      console.error(`[Frostspire] Failed to load character GLB "${this.spec.id}" (${this.spec.modelPath}).`, error);
      throw error;
    }
    return this.auditState;
  }

  reset(x: number, y: number, z: number, facingX: number, facingZ: number): void {
    this.locomotion.reset(x, z, facingX, facingZ);
    this.root.position.set(x, y, z);
    this.root.rotation.y = this.locomotion.facingAngle;
    this.actionState = null;
    this.actionTimer = 0;
    this.actionDuration = 0;
    this.bufferedMove = null;
    this.bufferTimer = 0;
    this.powerTimer = 0;
    this.drawTargetState = null;
    this.forcedState = null;
  }

  applyGripTransform(grip: GripTransform): void {
    this.gripTransform = { ...grip };
    if (this.swordDrawn) {
      this.attachSwordToHand();
    }
  }

  setGripHelpers(showSocket: boolean, showHandLight: boolean): void {
    this.gripGizmo.visible = showSocket;
    this.handPreviewLight.visible = showHandLight;
  }

  private attachSwordToHand(): void {
    if (!this.handBoneRef) return;
    const g = this.gripTransform;
    const d2r = Math.PI / 180;
    this.weaponProp.position.set(g.x, g.y, g.z);
    this.weaponProp.rotation.set(g.rx * d2r, g.ry * d2r, g.rz * d2r);
    this.handBoneRef.add(this.weaponProp);
    this.swordDrawn = true;
  }

  private attachSwordToScabbard(): void {
    this.weaponProp.position.set(0, 1.05, 0);
    this.weaponProp.rotation.set(0, 0, 0);
    this.scabbardProp.add(this.weaponProp);
    this.swordDrawn = false;
  }

  facePoint(targetX: number, targetZ: number): void {
    const dx = targetX - this.locomotion.x;
    const dz = targetZ - this.locomotion.z;
    if (Math.hypot(dx, dz) > 0.05) {
      this.locomotion.facingAngle = Math.atan2(dx, dz);
      this.root.rotation.y = this.locomotion.facingAngle;
    }
  }

  applyKnockback(vx: number, vz: number): void {
    this.locomotion.vx += vx;
    this.locomotion.vz += vz;
  }

  playHitReaction(): void {
    // Always interrupt the active attack/power state so every hit visibly staggers the defender!
    this.bufferedMove = null;
    this.bufferTimer = 0;
    this.powerTimer = 0;
    this.actionTimer = 0;
    this.actionState = 'light';
    if (this.player.playClipOnce('hit', 0.06)) {
      this.actionDuration = Math.min(0.45, this.player.getClipDuration('hit') || 0.4);
    } else {
      // Missing 'hit' clip (Brute / Silva): do NOT fake an animation clip — still apply brief hit stagger.
      this.actionDuration = 0.28;
    }
  }

  playBlockReaction(): void {
    if (this.player.playClipOnce('parry', 0.05)) {
      this.actionState = 'block';
      this.actionTimer = 0;
      this.actionDuration = 0.22;
    }
  }

  playDeath(): void {
    this.bufferedMove = null;
    this.bufferTimer = 0;
    this.powerTimer = 0;
    this.actionState = 'heavy';
    this.actionTimer = 0;
    this.actionDuration = 99;
    this.player.playClipOnce('death', 0.12);
  }

  playVictory(): void {
    if (!this.player.playClipOnce('victory', 0.16)) {
      this.player.playClipOnce('roar', 0.16);
    }
  }

  /** Allow roll/slide to cancel an attack once past its hit moment (recovery phase). */
  canDodgeCancel(): boolean {
    if (!this.actionState) return true;
    if (this.actionState === 'dodge') return false;
    return this.actionDuration > 0 && this.actionTimer / this.actionDuration >= 0.45;
  }

  triggerMove(move: 'light' | 'heavy' | 'block' | 'dodge' | 'slide' | 'cast_bolt' | 'pulse' | 'power' | 'spin' | 'draw' | 'sheathe'): void {
    // Dodge-cancel out of attack recovery for crisp, responsive feel!
    if ((move === 'dodge' || move === 'slide') && this.actionState && this.actionState !== 'dodge') {
      if (this.canDodgeCancel()) {
        this.actionState = null;
        this.actionTimer = 0;
        this.actionDuration = 0;
      } else {
        this.bufferedMove = move;
        this.bufferTimer = COMBAT_TIMINGS.inputBufferWindow;
        return;
      }
    }
    // Input-buffer repeated Roll/Slide presses within 150ms instead of dropping them!
    if ((move === 'dodge' || move === 'slide') && this.actionState === 'dodge') {
      this.bufferedMove = move;
      this.bufferTimer = COMBAT_TIMINGS.inputBufferWindow;
      return;
    }
    // Input-buffer attack & power presses within 150ms while busy in another action!
    if (
      (move === 'light' || move === 'heavy' || move === 'cast_bolt' || move === 'pulse' || move === 'power') &&
      this.actionState &&
      this.actionDuration < 50
    ) {
      this.bufferedMove = move;
      this.bufferTimer = COMBAT_TIMINGS.inputBufferWindow;
      return;
    }
    if (move === 'spin') {
      this.player.playClip('combo_spin', 0.12);
      this.actionState = 'light';
      this.actionTimer = 0;
      this.actionDuration = 0.92;
      return;
    }
    if (move === 'draw') {
      this.attachSwordToScabbard();
      this.player.playClip('draw_sword', 0.14);
      this.drawTargetState = 'draw';
      this.drawTransitionTimer = 1.65;
      this.drawSwapped = false;
      this.actionState = null;
      return;
    }
    if (move === 'sheathe') {
      this.attachSwordToHand();
      this.player.playClip('sheathe_sword', 0.14);
      this.drawTargetState = 'sheathe';
      this.drawTransitionTimer = 1.65;
      this.drawSwapped = false;
      this.actionState = null;
      return;
    }
    if (move === 'power') {
      this.powerTimer = 0.9;
      if (!this.player.playClipOnce('roar', 0.12)) {
        this.player.playClip('power', 0.14);
      }
      this.actionState = null;
      return;
    }
    const clipMap: Record<string, string[]> = {
      light: ['slash', 'cast_bolt', 'attack_light'],
      heavy: ['slash', 'pulse', 'parry', 'attack_heavy'],
      block: ['parry', 'block'],
      dodge: ['roll'],
      slide: ['slide'],
      cast_bolt: ['cast_magic', 'cast_bolt'],
      pulse: ['pulse'],
      power: ['roar', 'slash'],
    };
    const candidates = clipMap[move] ?? [];
    let playedClip = '';
    const swingProfile =
      move === 'heavy' || move === 'pulse'
        ? HEAVY_SLAM_SWING
        : move === 'cast_bolt'
          ? CAST_BOLT_SWING
          : move === 'light'
            ? SLASH_SWING
            : null;
    if (this.player.hasAuthoredClips) {
      for (const c of candidates) {
        if (this.player.playClipOnce(c, 0.10, swingProfile)) {
          playedClip = c;
          break;
        }
      }
      // Do NOT freeze locomotion if this character lacks the requested action clip!
      if (!playedClip) return;
    }
    this.actionState = move === 'slide' ? 'dodge' : move === 'cast_bolt' || move === 'pulse' ? 'light' : move;
    this.actionTimer = 0;
    const clipDur = playedClip ? this.player.getClipDuration(playedClip) : 0;
    this.actionDuration =
      clipDur > 0.15
        ? move === 'dodge'
          ? clipDur
          : Math.min(clipDur, move === 'slide' ? 1.25 : 1.15)
        : move === 'slide'
          ? (this.spec.id === 'p1' ? 1.10 : 0.92)
          : move === 'dodge'
            ? (this.spec.id === 'p1' ? 1.20 : 0.92)
            : 0.72;
  }

  async loadOriginalComparisonModel(baseUrl: string = import.meta.env.BASE_URL): Promise<boolean> {
    if (this.spec.id !== 'p1' || this.originalGlbGroup) return Boolean(this.originalGlbGroup);
    const loader = new GLTFLoader();
    try {
      const url = resolveAssetUrl('assets/models/characters/fighter-1-animated.glb', baseUrl);
      const gltf = await loader.loadAsync(url);
      const model = gltf.scene;
      this.normalizeModel(model);
      model.visible = this.showingOriginal;
      this.bodyPivot.add(model);
      this.originalGlbGroup = model;
      return true;
    } catch {
      return false;
    }
  }

  setShowOriginalModel(showOriginal: boolean): void {
    this.showingOriginal = showOriginal;
    if (showOriginal && !this.originalGlbGroup) {
      void this.loadOriginalComparisonModel();
    }
    if (this.glbGroup) this.glbGroup.visible = this.useRawGlb && !showOriginal;
    if (this.originalGlbGroup) this.originalGlbGroup.visible = this.useRawGlb && showOriginal;
  }

  setUseRawGlb(useRaw: boolean): void {
    this.useRawGlb = useRaw;
    if (this.glbGroup) this.glbGroup.visible = useRaw && !this.showingOriginal;
    if (this.originalGlbGroup) this.originalGlbGroup.visible = useRaw && this.showingOriginal;
  }

  setForcedPreviewState(state: LocomotionState | null): void {
    this.forcedState = state;
    if (state) this.player.playState(state);
  }

  setDebugOptions(opts: {
    showSkeleton: boolean;
    showCollision: boolean;
    showFootMarkers: boolean;
    showWeaponProp: boolean;
  }): void {
    if (this.skeletonHelper) this.skeletonHelper.visible = opts.showSkeleton;
    this.collisionHelper.visible = opts.showCollision;
    this.leftFootMarker.visible = opts.showFootMarkers;
    this.rightFootMarker.visible = opts.showFootMarkers;
    this.weaponProp.visible = opts.showWeaponProp;
  }

  update(
    input: LocomotionInput,
    groundY: number,
    time: number,
    delta: number,
    clampFn: (x: number, z: number) => { x: number; z: number },
  ): LocomotionSnapshot {
    const locked = Boolean(this.actionState) || this.powerTimer > 0 || Boolean(this.drawTargetState);
    const snap = this.locomotion.step(locked ? { moveX: 0, moveZ: 0, run: false } : input, delta);
    if (this.actionState === 'dodge') {
      this.locomotion.vx = 0;
      this.locomotion.vz = 0;
    }

    // Game-controlled travel distance during in-place slide & roll (prevents double-motion!)
    if (this.actionState === 'dodge') {
      const burst = this.spec.id === 'p1' ? 4.2 : 5.4;
      const ease = Math.max(0.15, Math.sin(Math.min(1, this.actionTimer / Math.max(this.actionDuration, 0.01)) * Math.PI));
      this.locomotion.x += Math.sin(snap.facingAngle) * burst * ease * delta;
      this.locomotion.z += Math.cos(snap.facingAngle) * burst * ease * delta;
    }

    const clamped = clampFn(this.locomotion.x, this.locomotion.z);
    this.locomotion.x = clamped.x;
    this.locomotion.z = clamped.z;

    if (!locked) {
      if (this.forcedState) {
        this.player.playState(this.forcedState);
      } else {
        const { walkSpeed, runSpeed } = this.locomotion.profile;
        this.player.updateLocomotionBlend(snap.speed, walkSpeed, runSpeed, delta);
      }
      this.player.setDynamicSpeed(1);
    } else {
      this.player.setDynamicSpeed(1);
    }
    this.player.update(delta);

    this.root.position.set(clamped.x, groundY, clamped.z);
    this.root.rotation.y = snap.facingAngle;
    // Keep bodyPivot level so planted feet never tilt into or float above the ice!
    this.bodyPivot.rotation.x = 0;
    this.bodyPivot.rotation.z = 0;

    // Tick input buffer
    if (this.bufferTimer > 0) {
      this.bufferTimer = Math.max(0, this.bufferTimer - delta);
      if (!this.actionState && this.bufferedMove) {
        const nextMove = this.bufferedMove;
        this.bufferedMove = null;
        this.bufferTimer = 0;
        this.triggerMove(nextMove);
      } else if (this.bufferTimer <= 0) {
        this.bufferedMove = null;
      }
    }

    // Foot-contact marker visualization
    this.leftFootMat.color.set(snap.leftFootContact ? '#58ff96' : '#ffb84d');
    this.rightFootMat.color.set(snap.rightFootContact ? '#58ff96' : '#ffb84d');
    const strideOff = Math.sin(snap.cyclePhase) * 0.22 * snap.normalizedSpeed;
    this.leftFootMarker.position.z = strideOff;
    this.rightFootMarker.position.z = -strideOff;

    // Expanding power shockwave ring animation
    if (this.powerTimer > 0) {
      this.powerTimer = Math.max(0, this.powerTimer - delta);
      const pt = 1 - this.powerTimer / 0.9;
      this.powerRing.visible = true;
      this.powerRing.scale.setScalar(0.8 + pt * 9.5);
      this.powerRingMat.opacity = (1 - pt) * 0.85;
    } else {
      this.powerRing.visible = false;
    }

    // Update one-shot move timers (slash, heavy cleave, block, dodge roll)
    if (this.actionState) {
      this.actionTimer += delta;
      if (this.actionTimer >= this.actionDuration) {
        this.actionState = null;
        this.actionTimer = 0;
        this.actionDuration = 0;
      }
    }

    // Handle draw/sheathe transition swapping the sword between back scabbard and Hand_R bone!
    if (this.drawTargetState) {
      this.drawTransitionTimer = Math.max(0, this.drawTransitionTimer - delta);
      const progress = 1 - this.drawTransitionTimer / 1.65;
      if (!this.drawSwapped && progress >= 0.32) {
        this.drawSwapped = true;
        if (this.drawTargetState === 'draw') {
          this.attachSwordToHand();
          this.powerTimer = 0.55; // Subtle steel gleam pulse when blade clears scabbard
        } else {
          this.attachSwordToScabbard();
        }
      }
      if (this.drawTransitionTimer <= 0) {
        this.drawTargetState = null;
      }
    }

    const effectiveState = this.forcedState ?? snap.state;
    const status = this.player.getStatus();
    if (this.useRawGlb && !status.hasAuthoredClips) {
      this.applySubtleFallbackPose(effectiveState, snap, status.playing ? time : status.time);
    }

    return snap;
  }

  private applySubtleFallbackPose(state: LocomotionState, snap: LocomotionSnapshot, time: number): void {
    const p = this.bodyPivot;
    const idBias = this.spec.id === 'p1' ? 0 : 1.7;
    const prof = this.locomotion.profile;

    p.position.set(0, 0, 0);
    p.rotation.set(0, 0, 0);
    p.scale.set(1, 1, 1);

    if (state === 'idle' || state === 'return-to-idle') {
      const breath = Math.sin(time * (this.spec.id === 'p1' ? 1.8 : 2.3) + idBias);
      const shift = Math.sin(time * 0.72 + idBias) * 0.024;
      const headLook = Math.sin(time * 0.55 + idBias) * 0.06;
      p.position.set(shift, breath * 0.018, 0);
      p.scale.y = 1 + breath * 0.008;
      p.rotation.y = headLook;
    } else if (state === 'walk' || state === 'run') {
      const bob = Math.abs(Math.sin(snap.cyclePhase)) * prof.bobAmplitude * (state === 'run' ? 1.25 : 0.75);
      p.position.y = bob;
      p.rotation.x = prof.leanFactor * (state === 'run' ? 1.25 : 0.65);
      p.rotation.z = Math.sin(snap.cyclePhase) * (state === 'run' ? 0.045 : 0.025);
    } else if (state === 'turn') {
      p.rotation.z = Math.max(-0.12, Math.min(0.12, snap.angularVelocity * 0.025));
      p.position.y = Math.abs(Math.sin(time * 6)) * 0.025;
    } else if (state === 'stop') {
      p.rotation.x = -0.055;
      p.position.y = 0.012;
    }
  }

  private seatFeetOnGround(model: Group): void {
    const footNames = /toe|ball|foot/i;
    let lowestLocalFootY = Infinity;
    const tmp = new Vector3();
    const pivotWorldY = this.bodyPivot.getWorldPosition(new Vector3()).y;
    model.traverse((node) => {
      if (node instanceof Bone && footNames.test(node.name)) {
        node.getWorldPosition(tmp);
        const relY = tmp.y - pivotWorldY;
        if (relY < lowestLocalFootY) lowestLocalFootY = relY;
      }
    });
    // Bones sit slightly inside the boot sole (~0.04–0.08m above bottom of shoe); drop excess floating gap cleanly.
    if (Number.isFinite(lowestLocalFootY) && lowestLocalFootY > 0.08) {
      const drop = Math.min(0.22, lowestLocalFootY - 0.04);
      model.position.y -= drop;
    } else {
      // Slight universal grounding tuck so contact shadows kiss the boots on both arenas.
      model.position.y -= 0.03;
    }
    model.updateMatrixWorld(true);
  }

  private normalizeModel(model: Group): void {
    let box = new Box3().setFromObject(model);
    const size = new Vector3();
    box.getSize(size);
    if (size.z > size.y * 1.25 && size.z > size.x * 1.25) {
      model.rotation.x = -Math.PI / 2;
      model.updateMatrixWorld(true);
      box = new Box3().setFromObject(model);
      box.getSize(size);
    }

    const scale = this.spec.targetHeight / Math.max(size.y, 0.001);
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    box = new Box3().setFromObject(model);
    const center = new Vector3();
    box.getCenter(center);
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;

    model.traverse((node: Object3D) => {
      if (!(node instanceof Mesh)) return;
      node.castShadow = true;
      node.receiveShadow = true;
      if (this.spec.applyObsidianPlate) {
        const obsidian = new MeshStandardMaterial({
          name: 'ObsidianKnightMetalPlate',
          color: new Color(this.spec.baseColor),
          roughness: 0.3,
          metalness: 0.86,
          envMapIntensity: 1.15,
        });
        node.material = obsidian;
        this.ownedMaterials.push(obsidian);
      } else {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m instanceof MeshStandardMaterial) {
            m.roughness = 0.78;
            m.metalness = 0.14;
            m.envMapIntensity = 0.48;
          }
        }
      }
    });
  }

  private disposeObjectTree(obj: Object3D): void {
    const texKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const;
    const seenMat = new Set<Material>();
    obj.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      node.geometry?.dispose();
      const mats = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
      for (const m of mats) {
        if (seenMat.has(m)) continue;
        seenMat.add(m);
        for (const key of texKeys) {
          const tex = (m as unknown as Record<string, unknown>)[key];
          if (tex && typeof (tex as { dispose?: () => void }).dispose === 'function') {
            (tex as { dispose: () => void }).dispose();
          }
        }
        m.dispose();
      }
    });
  }

  dispose(): void {
    this.player.dispose();
    this.ownedGeometries.forEach((g) => g.dispose());
    this.ownedMaterials.forEach((m) => m.dispose());
    this.ownedTextures.forEach((t) => t.dispose());
    if (this.glbGroup) {
      this.disposeObjectTree(this.glbGroup);
      this.glbGroup = null;
    }
    if (this.originalGlbGroup) {
      this.disposeObjectTree(this.originalGlbGroup);
      this.originalGlbGroup = null;
    }
  }
}
