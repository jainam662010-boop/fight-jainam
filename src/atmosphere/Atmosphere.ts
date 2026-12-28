import { Color, Fog, Group, Scene, type Mesh } from 'three';
import type { QualityPreset } from '../quality/presets';
import type { WorldMaterials } from '../world/materials';
import { PALETTE } from '../world/palette';
import { MistField } from './MistField';
import { buildSkyDome } from './SkyDome';
import { Snowfall } from './Snowfall';

/**
 * Atmosphere owns the sky, distance fog, drifting mist, thin high cloud, and
 * snowfall. Everything animates from elapsed time, not frame count.
 */
export class Atmosphere {
  readonly group = new Group();
  readonly skyDome: Mesh;
  readonly mist: MistField;
  readonly snowfall: Snowfall;
  private readonly fog: Fog;

  constructor(scene: Scene, materials: WorldMaterials) {
    this.group.name = 'atmosphere';
    this.skyDome = buildSkyDome(materials);
    this.mist = new MistField(materials);
    this.snowfall = new Snowfall(materials);

    this.group.add(this.skyDome, this.mist.group, this.snowfall.points);

    this.fog = new Fog(new Color(PALETTE.fog), 62, 410);
    scene.fog = this.fog;
    scene.background = new Color(PALETTE.fog);
    scene.add(this.group);
  }

  setFogScale(scale: number, preset: QualityPreset): void {
    const s = Math.max(0.3, Math.min(2.5, scale));
    this.fog.near = preset.fogNear * s;
    this.fog.far = preset.fogFar * s;
  }

  applyQuality(preset: QualityPreset): void {
    this.fog.near = preset.fogNear;
    this.fog.far = preset.fogFar;
    this.mist.applyQuality(preset);
    this.snowfall.applyQuality(preset);
  }

  update(time: number, delta: number): void {
    this.mist.update(time, delta);
    this.snowfall.update(time, delta);
  }

  dispose(): void {
    this.mist.dispose();
    this.skyDome.geometry.dispose();
    this.snowfall.points.geometry.dispose();
  }
}
