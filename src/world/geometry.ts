import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  Matrix4,
  Quaternion,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A geometry + transform + linear vertex tint ready to be merged. */
export interface BakedPart {
  geometry: BufferGeometry;
  matrix: Matrix4;
  color: ColorRepresentation;
}

export function composeTransform(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): Matrix4 {
  return new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'XYZ')),
    new Vector3(sx, sy, sz),
  );
}

/**
 * Clone, transform, de-index, and bake a tint into a geometry. Output
 * attributes are always position/normal/uv/color, which keeps merging safe
 * across boxes, cylinders, cones, and low-poly primitives.
 */
export function bakePart(part: BakedPart): BufferGeometry {
  const source = part.geometry;
  const baked = source.index ? source.toNonIndexed() : source.clone();

  if (!baked.getAttribute('normal')) baked.computeVertexNormals();
  if (!baked.getAttribute('uv')) {
    const count = baked.getAttribute('position').count;
    baked.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  }

  baked.applyMatrix4(part.matrix);

  const color = new Color(part.color);
  const count = baked.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  baked.setAttribute('color', new BufferAttribute(colors, 3));

  // Keep only the four attributes every merged primitive is guaranteed to have.
  for (const name of Object.keys(baked.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
      baked.deleteAttribute(name);
    }
  }

  baked.morphAttributes = {};
  return baked;
}

export function mergeColoredParts(parts: readonly BakedPart[]): BufferGeometry {
  if (parts.length === 0) throw new Error('Cannot merge an empty part list.');

  const baked = parts.map(bakePart);
  const merged = mergeGeometries(baked, false);
  baked.forEach((geometry) => geometry.dispose());

  if (!merged) throw new Error('Geometry merge failed: incompatible attributes.');
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
