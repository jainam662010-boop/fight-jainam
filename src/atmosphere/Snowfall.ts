import { BufferAttribute, BufferGeometry, Points } from 'three';
import type { QualityPreset } from '../quality/presets';
import type { WorldMaterials } from '../world/materials';
import { mulberry32, range } from '../world/noise';

const MAX_FLAKES = 760;
const AREA_MIN_X = -29;
const AREA_MAX_X = 29;
const AREA_MIN_Y = 0.25;
const AREA_MAX_Y = 16.5;
const AREA_MIN_Z = -24;
const AREA_MAX_Z = 12;

interface Flake {
  x: number;
  y: number;
  z: number;
  fallSpeed: number;
  swayPhase: number;
  swaySpeed: number;
  drift: number;
}

/**
 * Light drifting snowfall rendered as one Points draw call. The quality
 * preset controls how many flakes are drawn via geometry drawRange.
 */
export class Snowfall {
  readonly points: Points;
  private readonly flakes: Flake[] = [];
  private readonly positions: Float32Array;
  private activeCount = MAX_FLAKES;

  constructor(materials: WorldMaterials) {
    const geometry = new BufferGeometry();
    this.positions = new Float32Array(MAX_FLAKES * 3);

    const random = mulberry32(0x5f10a4);
    for (let i = 0; i < MAX_FLAKES; i += 1) {
      const flake: Flake = {
        x: range(random, AREA_MIN_X, AREA_MAX_X),
        y: range(random, AREA_MIN_Y, AREA_MAX_Y),
        z: range(random, AREA_MIN_Z, AREA_MAX_Z),
        fallSpeed: range(random, 0.22, 0.58),
        swayPhase: random() * Math.PI * 2,
        swaySpeed: range(random, 0.3, 0.85),
        drift: range(random, 0.08, 0.24),
      };
      this.flakes.push(flake);
      this.positions[i * 3] = flake.x;
      this.positions[i * 3 + 1] = flake.y;
      this.positions[i * 3 + 2] = flake.z;
    }

    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    geometry.setDrawRange(0, this.activeCount);
    geometry.boundingSphere = null;

    this.points = new Points(geometry, materials.snowParticles);
    this.points.name = 'snowfall';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  get totalFlakes(): number {
    return MAX_FLAKES;
  }

  get visibleFlakes(): number {
    return this.activeCount;
  }

  applyQuality(preset: QualityPreset): void {
    this.activeCount = Math.min(preset.snowParticles, MAX_FLAKES);
    const geometry = this.points.geometry;
    geometry.setDrawRange(0, this.activeCount);
    this.points.visible = this.activeCount > 0;
  }

  update(time: number, delta: number): void {
    const step = Math.min(Math.max(delta, 0), 0.1);

    for (let i = 0; i < this.activeCount; i += 1) {
      const flake = this.flakes[i]!;
      flake.y -= flake.fallSpeed * step;
      flake.x += (Math.sin(time * flake.swaySpeed + flake.swayPhase) * 0.32 + flake.drift) * step;
      flake.z += Math.cos(time * flake.swaySpeed * 0.7 + flake.swayPhase) * 0.08 * step;

      if (flake.y < AREA_MIN_Y) flake.y += AREA_MAX_Y - AREA_MIN_Y;
      if (flake.x > AREA_MAX_X) flake.x -= AREA_MAX_X - AREA_MIN_X;
      if (flake.z > AREA_MAX_Z) flake.z -= AREA_MAX_Z - AREA_MIN_Z;
      if (flake.z < AREA_MIN_Z) flake.z += AREA_MAX_Z - AREA_MIN_Z;

      const index = i * 3;
      this.positions[index] = flake.x;
      this.positions[index + 1] = flake.y;
      this.positions[index + 2] = flake.z;
    }

    const attribute = this.points.geometry.getAttribute('position') as BufferAttribute;
    attribute.needsUpdate = true;
  }
}
