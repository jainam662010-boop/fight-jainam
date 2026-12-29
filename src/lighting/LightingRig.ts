import { DirectionalLight, Group, HemisphereLight, Object3D } from 'three';
import type { QualityPreset } from '../quality/presets';

/**
 * Cold-daylight rig: sky/ground hemisphere fill, a warm-white key light that
 * owns the only shadow map, and a cool shadowless rim from the opposite side.
 */
export class LightingRig {
  readonly group = new Group();
  readonly hemisphere: HemisphereLight;
  readonly sun: DirectionalLight;
  readonly rim: DirectionalLight;

  constructor() {
    this.group.name = 'lighting';
    this.hemisphere = new HemisphereLight('#c6e2ff', '#3a5d82', 0.82);
    this.hemisphere.name = 'sky-fill';

    // Crisp cold winter key light for dramatic contrast against warm brazier accents.
    this.sun = new DirectionalLight('#eaf4ff', 2.75);
    this.sun.name = 'winter-sun';
    this.sun.position.set(-25, 31, 17);
    this.sun.target = new Object3D();
    this.sun.target.position.set(0, 0.5, -4);
    this.sun.castShadow = false;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -29;
    this.sun.shadow.camera.right = 29;
    this.sun.shadow.camera.top = 28;
    this.sun.shadow.camera.bottom = -24;
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 88;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.045;
    this.sun.shadow.radius = 2.6;
    this.sun.shadow.camera.updateProjectionMatrix();

    // Warm golden back-rim separates dark steel armor silhouettes from the cold mist backdrop.
    this.rim = new DirectionalLight('#ffbf78', 1.05);
    this.rim.name = 'warm-silhouette-rim';
    this.rim.position.set(22, 13, -24);
    this.rim.target.position.set(0, 1.4, -2);

    this.group.add(this.hemisphere, this.sun, this.sun.target, this.rim, this.rim.target);
  }

  /** Applies only shadow cost; light colours, directions, and counts stay fixed. */
  applyQuality(preset: QualityPreset): void {
    const { enabled, mapSize } = preset.shadows;

    if (this.sun.castShadow !== enabled) {
      this.sun.castShadow = enabled;
    }

    if (this.sun.shadow.mapSize.x !== mapSize) {
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      // Let the renderer allocate a fresh shadow target at the new size.
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  dispose(): void {
    this.sun.shadow.map?.dispose();
    this.hemisphere.dispose();
    this.sun.dispose();
    this.rim.dispose();
  }
}
