import {
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { ARENA } from '../arena/config';
import { buildIceOutline } from './iceShape';
import type { WorldMaterials } from './materials';

export interface IceField {
  readonly group: Group;
  readonly top: Mesh;
  readonly glints: InstancedMesh;
}

interface GlintSpec {
  x: number;
  z: number;
  length: number;
  width: number;
  rotY: number;
}

/** Ordered by visual importance; quality presets draw a prefix. */
const GLINTS: readonly GlintSpec[] = [
  { x: -4.2, z: 1.0, length: 16.0, width: 4.8, rotY: 0.34 },
  { x: 5.0, z: -2.0, length: 14.0, width: 4.2, rotY: -0.42 },
  { x: 0.8, z: 4.0, length: 12.0, width: 3.4, rotY: 0.12 },
  { x: -7.4, z: 3.5, length: 9.5, width: 2.8, rotY: -0.24 },
];

function makeIceShape(): Shape {
  const { radiusX, radiusZ, edgeJitter } = ARENA.ice;
  const outline = buildIceOutline(radiusX, radiusZ, edgeJitter);
  const shape = new Shape();
  // Shape coordinates are (x, -z) because a -90° X rotation maps shape Y
  // to world +Z, keeping everything in authored world coordinates.
  outline.forEach((point, index) => {
    if (index === 0) shape.moveTo(point.x, -point.z);
    else shape.lineTo(point.x, -point.z);
  });
  shape.closePath();
  return shape;
}

function remapIceUv(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const { radiusX, radiusZ } = ARENA.ice;

  for (let i = 0; i < position.count; i += 1) {
    const u = position.getX(i) / (2 * radiusX) + 0.5;
    const v = 0.5 - position.getZ(i) / (2 * radiusZ);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/**
 * Pale-blue ice sheet with a low extruded shelf, mapped procedural detail,
 * and a handful of additive glints that suggest reflections without a
 * planar-reflection pass or post-processing.
 */
export function buildIceField(materials: WorldMaterials): IceField {
  const { topY, thickness } = ARENA.ice;
  const group = new Group();
  group.name = 'ice-field';

  const shape = makeIceShape();

  const topGeometry = new ShapeGeometry(shape, 1);
  topGeometry.rotateX(-Math.PI / 2);
  remapIceUv(topGeometry);
  topGeometry.computeBoundingBox();
  topGeometry.computeBoundingSphere();

  const top = new Mesh(topGeometry, materials.ice);
  top.name = 'ice-surface';
  top.position.y = topY;
  top.receiveShadow = true;

  const slabGeometry = new ExtrudeGeometry(shape, {
    depth: thickness,
    steps: 1,
    bevelEnabled: false,
    curveSegments: 1,
  });
  slabGeometry.rotateX(-Math.PI / 2);
  slabGeometry.computeBoundingBox();
  slabGeometry.computeBoundingSphere();

  const slab = new Mesh(slabGeometry, materials.iceEdge);
  slab.name = 'ice-shelf';
  slab.position.y = topY - thickness - 0.015;
  slab.receiveShadow = true;

  // Additive glint decals: four shared-material instances, longest first.
  const glintGeometry = new PlaneGeometry(1, 1);
  glintGeometry.rotateX(-Math.PI / 2);
  const glints = new InstancedMesh(glintGeometry, materials.iceGlint, GLINTS.length);
  glints.name = 'ice-glints';
  glints.renderOrder = 2;
  glints.frustumCulled = false;

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const position = new Vector3();
  const scale = new Vector3();

  GLINTS.forEach((glint, index) => {
    quaternion.setFromAxisAngle(up, glint.rotY);
    position.set(glint.x, topY + 0.012 + index * 0.0015, glint.z);
    scale.set(glint.length, 1, glint.width);
    matrix.compose(position, quaternion, scale);
    glints.setMatrixAt(index, matrix);
  });
  glints.instanceMatrix.needsUpdate = true;

  group.add(slab, top, glints);
  return { group, top, glints };
}

export { GLINTS as ICE_GLINTS };
