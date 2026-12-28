import { Group, Sprite, type SpriteMaterial } from 'three';
import type { QualityPreset } from '../quality/presets';
import type { WorldMaterials } from '../world/materials';

interface MistSpec {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  tint: string;
  speed: number;
  amplitude: number;
  phase: number;
  rotation: number;
}

interface MistEntry {
  readonly sprite: Sprite;
  readonly baseX: number;
  readonly baseY: number;
  readonly spec: MistSpec;
}

/** Authored in priority order: every preset draws a prefix. */
const MIST: readonly MistSpec[] = [
  { x: -6, y: 2.3, z: -31, scaleX: 42, scaleY: 6.8, opacity: 0.34, tint: '#e2eff9', speed: 0.055, amplitude: 2.4, phase: 0.2, rotation: 0.02 },
  { x: 11, y: 1.5, z: -24.5, scaleX: 32, scaleY: 5.0, opacity: 0.3, tint: '#e6f2fa', speed: 0.07, amplitude: 1.8, phase: 1.7, rotation: -0.025 },
  { x: -14.5, y: 0.85, z: -17, scaleX: 23, scaleY: 3.6, opacity: 0.24, tint: '#dcecf8', speed: 0.06, amplitude: 1.3, phase: 3.1, rotation: 0.02 },
  { x: 13.5, y: 0.95, z: -12.5, scaleX: 22, scaleY: 3.4, opacity: 0.2, tint: '#d8e9f6', speed: 0.075, amplitude: 1.1, phase: 4.4, rotation: -0.03 },
  { x: 1, y: 0.55, z: -14.6, scaleX: 25, scaleY: 3.0, opacity: 0.16, tint: '#e4f1fa', speed: 0.05, amplitude: 1.4, phase: 5.2, rotation: 0.015 },
  // Medium tier (6–9)
  { x: -4, y: 3.4, z: -39, scaleX: 48, scaleY: 7.5, opacity: 0.3, tint: '#d7e8f5', speed: 0.045, amplitude: 2.8, phase: 2.3, rotation: -0.02 },
  { x: 20, y: 1.65, z: -17.5, scaleX: 22, scaleY: 4.3, opacity: 0.22, tint: '#d7e8f5', speed: 0.065, amplitude: 1.3, phase: 0.9, rotation: 0.03 },
  { x: -21, y: 1.55, z: -18.5, scaleX: 22, scaleY: 4.1, opacity: 0.22, tint: '#d9eaf6', speed: 0.06, amplitude: 1.2, phase: 3.8, rotation: -0.025 },
  { x: 3, y: 0.9, z: -21, scaleX: 27, scaleY: 3.3, opacity: 0.18, tint: '#e1eff9', speed: 0.058, amplitude: 1.5, phase: 1.2, rotation: 0.012 },
  // High tier (10–13)
  { x: -11, y: 4.4, z: -37, scaleX: 40, scaleY: 6.2, opacity: 0.22, tint: '#d4e6f4', speed: 0.048, amplitude: 2.6, phase: 4.9, rotation: 0.022 },
  { x: 9, y: 4.8, z: -41, scaleX: 44, scaleY: 6.6, opacity: 0.22, tint: '#d4e6f4', speed: 0.052, amplitude: 2.9, phase: 2.8, rotation: -0.018 },
  { x: -7.5, y: 0.5, z: -9.5, scaleX: 15, scaleY: 2.2, opacity: 0.11, tint: '#e8f3fb', speed: 0.07, amplitude: 0.9, phase: 5.9, rotation: 0.03 },
  { x: 8, y: 0.42, z: -5.5, scaleX: 12, scaleY: 1.8, opacity: 0.09, tint: '#e8f3fb', speed: 0.066, amplitude: 0.8, phase: 0.5, rotation: -0.02 },
];

const CLOUDS: readonly MistSpec[] = [
  { x: -34, y: 13.5, z: -118, scaleX: 86, scaleY: 18, opacity: 0.34, tint: '#f5f1ec', speed: 0.018, amplitude: 4.5, phase: 0.6, rotation: 0.04 },
  { x: 42, y: 17, z: -142, scaleX: 96, scaleY: 20, opacity: 0.3, tint: '#f2f0ee', speed: 0.016, amplitude: 5.2, phase: 2.2, rotation: -0.035 },
  { x: -2, y: 21, z: -175, scaleX: 118, scaleY: 23, opacity: 0.26, tint: '#eef2f6', speed: 0.014, amplitude: 5.8, phase: 4.1, rotation: 0.02 },
  { x: 72, y: 12, z: -112, scaleX: 70, scaleY: 14, opacity: 0.24, tint: '#f6f2ee', speed: 0.02, amplitude: 3.8, phase: 5.6, rotation: -0.05 },
];

/**
 * Low drifting mist and thin high cloud sprites. No render targets, no
 * refraction, no post-processing: these are shared-texture alpha sprites.
 */
export class MistField {
  readonly group = new Group();
  private readonly mist: MistEntry[] = [];
  private readonly clouds: MistEntry[] = [];
  private visibleMist = MIST.length;
  private visibleClouds = CLOUDS.length;
  private readonly materials: SpriteMaterial[] = [];

  constructor(materials: WorldMaterials) {
    this.group.name = 'drifting-mist';

    MIST.forEach((spec, index) => {
      const entry = this.makeSprite(spec, materials, index, 3);
      this.mist.push(entry);
      this.group.add(entry.sprite);
    });

    CLOUDS.forEach((spec, index) => {
      const entry = this.makeSprite(spec, materials, index + MIST.length, 2);
      this.clouds.push(entry);
      this.group.add(entry.sprite);
    });
  }

  get totalMist(): number {
    return this.mist.length;
  }

  get totalClouds(): number {
    return this.clouds.length;
  }

  applyQuality(preset: QualityPreset): void {
    this.visibleMist = Math.min(preset.mistSprites, this.mist.length);
    this.visibleClouds = Math.min(preset.cloudSprites, this.clouds.length);

    this.mist.forEach((entry, index) => {
      entry.sprite.visible = index < this.visibleMist;
    });
    this.clouds.forEach((entry, index) => {
      entry.sprite.visible = index < this.visibleClouds;
    });
  }

  update(time: number, delta: number): void {
    void delta;
    this.mist.forEach((entry, index) => {
      if (index >= this.visibleMist) return;
      const { spec, sprite } = entry;
      sprite.position.x = entry.baseX + Math.sin(time * spec.speed + spec.phase) * spec.amplitude;
      sprite.position.y = entry.baseY + Math.sin(time * spec.speed * 1.7 + spec.phase * 0.6) * 0.16;
      sprite.material.rotation = spec.rotation + Math.sin(time * spec.speed * 0.8 + spec.phase) * 0.012;
    });

    this.clouds.forEach((entry, index) => {
      if (index >= this.visibleClouds) return;
      const { spec, sprite } = entry;
      sprite.position.x = entry.baseX + Math.sin(time * spec.speed + spec.phase) * spec.amplitude;
      sprite.position.y = entry.baseY + Math.sin(time * spec.speed * 1.4 + spec.phase) * 0.4;
    });
  }

  dispose(): void {
    this.materials.forEach((material) => material.dispose());
  }

  private makeSprite(spec: MistSpec, materials: WorldMaterials, seed: number, renderOrder: number): MistEntry {
    const material = materials.mist.clone();
    material.opacity = spec.opacity;
    material.color.set(spec.tint);
    material.rotation = spec.rotation;
    this.materials.push(material);

    const sprite = new Sprite(material);
    sprite.name = renderOrder === 2 ? `cloud-${seed}` : `mist-${seed}`;
    sprite.position.set(spec.x, spec.y, spec.z);
    sprite.scale.set(spec.scaleX, spec.scaleY, 1);
    sprite.renderOrder = renderOrder;
    return { sprite, baseX: spec.x, baseY: spec.y, spec };
  }
}
