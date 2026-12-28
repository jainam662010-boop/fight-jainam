import { Group, Mesh, SphereGeometry } from 'three';
import type { WorldMaterials } from '../world/materials';

/** One inverted sphere carrying the painted winter sky; cheap and fog-free. */
export function buildSkyDome(materials: WorldMaterials): Mesh {
  const geometry = new SphereGeometry(440, 40, 22);
  const dome = new Mesh(geometry, materials.sky);
  dome.name = 'sky-dome';
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  dome.matrixAutoUpdate = false;
  dome.updateMatrix();
  return dome;
}

export function buildMistGroup(): Group {
  const group = new Group();
  group.name = 'atmosphere';
  return group;
}
