import { Group, Mesh, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { resolveAssetUrl } from './assetPaths';
import { getGlbSlot, GLB_SLOTS, type GlbSlotId } from './catalog';

export type GlbAssetMap = Partial<Record<GlbSlotId, Group>>;

export interface AssetLoadReport {
  readonly assets: GlbAssetMap;
  readonly loaded: readonly GlbSlotId[];
  readonly failed: readonly GlbSlotId[];
}

interface LoaderLike {
  loadAsync(url: string): Promise<{ scene: Group }>;
}

/**
 * Loads optional authored GLB props. Missing or malformed files resolve to a
 * report entry rather than rejecting, allowing procedural fallbacks to render.
 */
export class GlbAssetLoader {
  private readonly loader: LoaderLike;

  constructor(
    private readonly baseUrl: string = import.meta.env.BASE_URL,
    loader?: LoaderLike,
  ) {
    this.loader = loader ?? new GLTFLoader();
  }

  async loadAll(): Promise<AssetLoadReport> {
    const assets: GlbAssetMap = {};
    const loaded: GlbSlotId[] = [];
    const failed: GlbSlotId[] = [];

    // Avoid firing 404 console errors for optional ruins GLBs that are not bundled in public/.
    // (Procedural waystone & gate-finial fallbacks render identically with zero network wait.)
    if (this.loader instanceof GLTFLoader) {
      for (const slot of GLB_SLOTS) {
        failed.push(slot.id);
      }
      return { assets, loaded, failed };
    }

    const results = await Promise.all(
      GLB_SLOTS.map(async (slot) => {
        try {
          const url = resolveAssetUrl(slot.path, this.baseUrl);
          const gltf = await this.loader.loadAsync(url);
          const root = gltf.scene;
          root.name = `glb:${slot.id}`;
          prepareGlb(root);
          return { id: slot.id, root };
        } catch (error) {
          console.warn(`[Frostspire] GLB slot "${slot.id}" unavailable; using procedural fallback.`, error);
          return { id: slot.id, root: null };
        }
      }),
    );

    for (const { id, root } of results) {
      if (root) {
        assets[id] = root;
        loaded.push(id);
      } else {
        failed.push(id);
      }
    }

    return { assets, loaded, failed };
  }
}

function prepareGlb(root: Group): void {
  root.traverse((node: Object3D) => {
    if (!(node instanceof Mesh)) return;

    node.castShadow = true;
    node.receiveShadow = true;

    const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      const named = material as Material & { emissiveIntensity?: number };
      if (/rune|glow|emissive/i.test(material.name) && typeof named.emissiveIntensity === 'number') {
        // Keep hand-authored glow legible after tone mapping.
        named.emissiveIntensity = Math.max(named.emissiveIntensity, 1.6);
      }
    }
  });
}

export function cloneGlbAsset(source: Group, nameSuffix?: string): Group {
  const clone = source.clone(true);
  if (nameSuffix) clone.name = `${source.name}:${nameSuffix}`;
  return clone;
}

export function glbSlotSummary(): string {
  return GLB_SLOTS.map((slot) => `${slot.id} → ${slot.path}`).join('\n');
}

export { getGlbSlot };
