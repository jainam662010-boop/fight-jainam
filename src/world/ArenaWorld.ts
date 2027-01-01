import { Group, Mesh, Scene, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { resolveAssetUrl } from '../assets/assetPaths';
import { buildRuins, type RuinLayoutResult } from './ruins';
import type { GlbAssetMap } from '../assets/GlbAssetLoader';
import { Atmosphere } from '../atmosphere/Atmosphere';
import type { ArenaCamera } from '../camera/ArenaCamera';
import { LightingRig } from '../lighting/LightingRig';
import type { QualityPreset } from '../quality/presets';
import { createEnvironmentMap, type EnvironmentMap } from '../rendering/Environment';
import { ArenaVisualFX } from '../rendering/ArenaVisualFX';
import type { RendererHost } from '../rendering/RendererHost';
import { buildIceField, type IceField } from './IceField';
import { buildFrostspireDetails, type FrostspireDetails } from './FrostspireDetails';
import { createWorldMaterials, createWorldTextures, type WorldMaterials, type WorldTextureSet } from './materials';
import { buildMountains } from './Mountains';
import { buildRockBanks, type RockBanks } from './RockGarden';
import { buildSnowField } from './SnowField';

/**
 * Composes the static arena scene. It depends on the renderer only to build
 * the one-time environment map; simulation/animation time arrives through
 * update(time, delta) and never depends on frame count.
 */
export class ArenaWorld {
  readonly scene = new Scene();
  readonly textures: WorldTextureSet;
  readonly materials: WorldMaterials;
  readonly lighting: LightingRig;
  readonly atmosphere: Atmosphere;
  readonly ice: IceField;
  readonly rocks: RockBanks;
  readonly ruins: RuinLayoutResult;
  readonly mountains: Group;
  readonly details: FrostspireDetails;
  readonly visualFX: ArenaVisualFX;

  private readonly environment: EnvironmentMap;
  private readonly maxAnisotropy: number;
  private blenderMapGroup: Group | null = null;
  private readonly detailMeshes: Mesh[] = [];
  private readonly anisotropyTextures: Array<{ texture: Texture; cap: number }> = [];

  constructor(rendererHost: RendererHost, _camera: ArenaCamera, glbAssets: GlbAssetMap) {
    void _camera;
    this.scene.name = 'frostspire-pass';
    this.maxAnisotropy = rendererHost.maxAnisotropy;
    this.textures = createWorldTextures();
    this.materials = createWorldMaterials(this.textures);

    this.environment = createEnvironmentMap(rendererHost.renderer, this.textures.sky);
    this.scene.environment = this.environment.texture;

    this.lighting = new LightingRig();
    this.scene.add(this.lighting.group);

    this.mountains = buildMountains(this.materials);
    this.scene.add(this.mountains);

    const snowField = buildSnowField(this.materials);
    this.scene.add(snowField);

    this.ice = buildIceField(this.materials);
    this.scene.add(this.ice.group);

    this.rocks = buildRockBanks(this.materials);
    this.scene.add(this.rocks.group);

    this.ruins = buildRuins(this.materials, glbAssets);
    this.scene.add(this.ruins.group);

    this.details = buildFrostspireDetails(this.materials);
    this.scene.add(this.details.group);

    this.visualFX = new ArenaVisualFX(this.ice.top);
    this.scene.add(this.visualFX.group);

    this.atmosphere = new Atmosphere(this.scene, this.materials);

    this.collectDetailMeshes();
    this.collectAnisotropyTextures();
    void this.loadBlenderMapOverlay();
  }

  private async loadBlenderMapOverlay(): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(resolveAssetUrl('assets/models/ruins/frostspire_map_v2.glb'));
      const root = gltf.scene;
      root.name = 'frostspire-blender-v2';
      root.traverse((obj) => {
        if (obj instanceof Mesh) {
          if (/GateRunes|RuinsAndGate|SnowDriftsAndCaps/i.test(obj.name)) obj.visible = false;
          obj.castShadow = !/Mountains|Cliffs/i.test(obj.name);
          obj.receiveShadow = true;
        }
      });
      this.blenderMapGroup = root;
      this.scene.add(root);
      // Blender-authored showcase corner sits beyond the playable ice and acts
      // as a textured focal landmark in the arena background.
      const corner = await loader.loadAsync(resolveAssetUrl('assets/models/ruins/frostspire_beauty_corner.glb'));
      corner.scene.name = 'frostspire-beauty-corner';
      corner.scene.position.set(0, 0.06, -12.0);
      corner.scene.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      this.scene.add(corner.scene);
    } catch {
      // Keep original procedural Frostspire Pass untouched if GLB fails to load.
    }
  }

  /** Applies all runtime quality switches without rebuilding the scene. */
  applyQuality(preset: QualityPreset): void {
    this.scene.environmentIntensity = preset.envIntensity;
    this.materials.ice.envMapIntensity = preset.iceEnvIntensity;

    for (const entry of this.anisotropyTextures) {
      const anisotropy = Math.min(preset.anisotropyCap, entry.cap, this.maxAnisotropy);
      if (entry.texture.anisotropy !== anisotropy) {
        entry.texture.anisotropy = anisotropy;
        entry.texture.needsUpdate = true;
      }
    }

    for (const mesh of this.detailMeshes) {
      const tier = mesh.userData.detailTier as number;
      mesh.visible = tier <= preset.detailTier;
    }

    this.rocks.setBudget(preset.perimeterRocks);
    this.ice.glints.count = Math.min(preset.iceGlints, this.ice.glints.instanceMatrix.count);
    this.ice.glints.visible = this.ice.glints.count > 0;

    this.lighting.applyQuality(preset);
    this.atmosphere.applyQuality(preset);
    this.details.setShadowsEnabled(preset.shadows.enabled);
    this.visualFX.applyQuality(preset);
  }

  update(time: number, delta: number): void {
    this.atmosphere.update(time, delta);
    this.details.update(time);
    this.visualFX.update(time);
  }

  dispose(): void {
    this.visualFX.dispose();
    this.details.dispose();
    if (this.blenderMapGroup) {
      this.scene.remove(this.blenderMapGroup);
      this.blenderMapGroup = null;
    }
    this.atmosphere.dispose();
    this.environment.dispose();
    this.lighting.dispose();

    const textures = new Set<Texture>([
      this.textures.sky,
      this.textures.stone,
      this.textures.mist,
      this.textures.snowflake,
      this.textures.glint,
      this.textures.contactShadow,
      this.textures.ice.map,
      this.textures.ice.roughnessMap,
      this.textures.ice.bumpMap,
    ]);
    textures.forEach((texture) => texture.dispose());

    const materials = new Set<unknown>([
      this.materials.sky,
      this.materials.ice,
      this.materials.iceEdge,
      this.materials.stone,
      this.materials.snow,
      this.materials.backdrop,
      this.materials.crystal,
      this.materials.runeGlow,
      this.materials.contactShadow,
      this.materials.iceGlint,
      this.materials.mist,
      this.materials.snowParticles,
    ]);
    materials.forEach((material) => {
      (material as { dispose(): void }).dispose();
    });

    this.scene.traverse((object) => {
      if (object instanceof Mesh || (object as { isInstancedMesh?: boolean }).isInstancedMesh) {
        const geometry = (object as Mesh).geometry;
        geometry?.dispose();
      }
    });
  }

  private collectDetailMeshes(): void {
    this.ruins.group.traverse((object) => {
      if (object instanceof Mesh && typeof object.userData.detailTier === 'number' && object.userData.detailTier > 0) {
        this.detailMeshes.push(object);
      }
    });
  }

  private collectAnisotropyTextures(): void {
    const list: Array<{ texture: Texture; cap: number }> = [
      { texture: this.textures.ice.map, cap: 8 },
      { texture: this.textures.ice.roughnessMap, cap: 4 },
      { texture: this.textures.ice.bumpMap, cap: 4 },
      { texture: this.textures.stone, cap: 4 },
      { texture: this.textures.sky, cap: 2 },
      { texture: this.textures.mist, cap: 2 },
      { texture: this.textures.glint, cap: 2 },
      { texture: this.textures.contactShadow, cap: 2 },
      { texture: this.textures.snowflake, cap: 1 },
    ];
    this.anisotropyTextures.push(...list);
  }
}
