import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  Vector3,
} from 'three';
import type { WorldMaterials } from './materials';
import { clamp, fbm2D, smoothstep, valueNoise2D } from './noise';

interface MountainPeak {
  readonly x: number;
  /** Height above the layer's base plane. */
  readonly h: number;
  /** Half-width of the peak's influence at its base. */
  readonly w: number;
  /** Higher values sharpen the silhouette. */
  readonly sharp?: number;
}

export interface MountainLayerSpec {
  readonly id: string;
  readonly z: number;
  readonly depth: number;
  readonly width: number;
  readonly baseY: number;
  readonly cols: number;
  readonly rows: number;
  readonly warp: number;
  readonly seed: number;
  readonly snowLine: number;
  readonly peaks: readonly MountainPeak[];
  readonly colors: {
    readonly rockDark: string;
    readonly rockLight: string;
    readonly snowShade: string;
    readonly snowLight: string;
  };
}

/**
 * Five authored depth layers: pass shoulders, dark foothills, a mid range, the
 * far Winterspire crown, and a pale horizon wall. Height is art-directed in
 * world units for the fixed camera, then facet-shaded with baked rock/snow
 * vertex colours. Only 1 draw call and ~2k triangles per layer.
 */
export const MOUNTAIN_LAYERS: readonly MountainLayerSpec[] = [
  {
    id: 'pass-shoulders',
    z: -31,
    depth: 22,
    width: 154,
    baseY: -1.2,
    cols: 72,
    rows: 12,
    warp: 5,
    seed: 41,
    snowLine: 0.5,
    peaks: [
      { x: -52, h: 14.5, w: 25, sharp: 1.32 },
      { x: -35, h: 10.2, w: 16, sharp: 1.25 },
      { x: -21, h: 4.2, w: 13, sharp: 1.1 },
      { x: -2, h: 2.7, w: 24, sharp: 1.1 },
      { x: 25, h: 5.0, w: 16, sharp: 1.15 },
      { x: 39, h: 11.4, w: 17, sharp: 1.28 },
      { x: 55, h: 15.2, w: 27, sharp: 1.34 },
    ],
    colors: { rockDark: '#2d4562', rockLight: '#526f8f', snowShade: '#a9c5dd', snowLight: '#e1eef9' },
  },
  {
    id: 'foothills',
    z: -55,
    depth: 28,
    width: 190,
    baseY: -2.0,
    cols: 78,
    rows: 12,
    warp: 7,
    seed: 67,
    snowLine: 0.44,
    peaks: [
      { x: -76, h: 10.0, w: 30, sharp: 1.2 },
      { x: -49, h: 13.4, w: 27, sharp: 1.25 },
      { x: -27, h: 8.2, w: 18, sharp: 1.2 },
      { x: -7, h: 4.6, w: 17, sharp: 1.1 },
      { x: 16, h: 6.8, w: 19, sharp: 1.15 },
      { x: 39, h: 12.6, w: 24, sharp: 1.24 },
      { x: 65, h: 10.6, w: 29, sharp: 1.18 },
      { x: 88, h: 8.4, w: 28, sharp: 1.15 },
    ],
    colors: { rockDark: '#38536f', rockLight: '#647f9c', snowShade: '#b8d0e3', snowLight: '#e9f3fb' },
  },
  {
    id: 'mid-range',
    z: -92,
    depth: 40,
    width: 244,
    baseY: -3.0,
    cols: 82,
    rows: 13,
    warp: 9,
    seed: 97,
    snowLine: 0.4,
    peaks: [
      { x: -104, h: 20.0, w: 48, sharp: 1.2 },
      { x: -70, h: 23.0, w: 42, sharp: 1.3 },
      { x: -43, h: 17.6, w: 30, sharp: 1.3 },
      { x: -17, h: 15.2, w: 26, sharp: 1.25 },
      { x: 9, h: 19.4, w: 28, sharp: 1.32 },
      { x: 39, h: 23.2, w: 34, sharp: 1.3 },
      { x: 72, h: 21.0, w: 40, sharp: 1.24 },
      { x: 102, h: 18.4, w: 44, sharp: 1.2 },
      { x: 128, h: 19.2, w: 48, sharp: 1.2 },
    ],
    colors: { rockDark: '#4d6c8e', rockLight: '#7d99b7', snowShade: '#c6dcec', snowLight: '#f0f7fc' },
  },
  {
    id: 'winterspire-crown',
    z: -146,
    depth: 54,
    width: 316,
    baseY: -4.0,
    cols: 88,
    rows: 14,
    warp: 11,
    seed: 131,
    snowLine: 0.33,
    peaks: [
      { x: -128, h: 24.0, w: 60, sharp: 1.22 },
      { x: -86, h: 27.2, w: 46, sharp: 1.34 },
      { x: -53, h: 23.4, w: 36, sharp: 1.36 },
      { x: -25, h: 25.0, w: 30, sharp: 1.44 },
      { x: 2, h: 22.4, w: 25, sharp: 1.4 },
      { x: 22, h: 29.6, w: 21, sharp: 1.72 },
      { x: 42, h: 25.2, w: 28, sharp: 1.36 },
      { x: 69, h: 27.4, w: 39, sharp: 1.32 },
      { x: 104, h: 24.2, w: 50, sharp: 1.26 },
      { x: 142, h: 26.0, w: 60, sharp: 1.22 },
    ],
    colors: { rockDark: '#6f8fb1', rockLight: '#9bb5cf', snowShade: '#d5e6f4', snowLight: '#f8fbff' },
  },
  {
    id: 'horizon-wall',
    z: -208,
    depth: 68,
    width: 400,
    baseY: -5.0,
    cols: 84,
    rows: 12,
    warp: 13,
    seed: 173,
    snowLine: 0.28,
    peaks: [
      { x: -168, h: 28.0, w: 84, sharp: 1.18 },
      { x: -112, h: 31.0, w: 72, sharp: 1.22 },
      { x: -66, h: 26.0, w: 54, sharp: 1.24 },
      { x: -26, h: 29.6, w: 48, sharp: 1.3 },
      { x: 18, h: 27.4, w: 46, sharp: 1.26 },
      { x: 57, h: 29.0, w: 42, sharp: 1.28 },
      { x: 96, h: 33.6, w: 60, sharp: 1.24 },
      { x: 146, h: 29.8, w: 72, sharp: 1.2 },
      { x: 182, h: 26.4, w: 70, sharp: 1.18 },
    ],
    colors: { rockDark: '#9bb5ce', rockLight: '#bdd1e3', snowShade: '#e6f1fa', snowLight: '#fbfdff' },
  },
];

export function getLayerPeakHeight(x: number, spec: MountainLayerSpec): number {
  const warp = (valueNoise2D(x * 0.03 + spec.seed * 0.19, 2.7, spec.seed) - 0.5) * spec.warp;
  let ridge = 0;

  for (const peak of spec.peaks) {
    const distance = Math.abs(x - peak.x + warp * 0.55);
    const t = 1 - distance / peak.w;
    if (t <= 0) continue;

    const shape = Math.pow(t, peak.sharp ?? 1.28);
    // Two crag frequencies keep the skyline from reading as smooth cones.
    const crag =
      (valueNoise2D(x * 0.21 + spec.seed * 0.7, peak.x * 0.13, spec.seed + 3) - 0.5) * 0.16 +
      (valueNoise2D(x * 0.47 + spec.seed * 0.4, peak.x * 0.29, spec.seed + 7) - 0.5) * 0.07;
    const height = peak.h * shape * (1 + crag * t);
    if (height > ridge) ridge = height;
  }

  return ridge;
}

function buildLayerGeometry(spec: MountainLayerSpec): BufferGeometry {
  const { cols, rows, width, depth, baseY, z, seed } = spec;
  const gridX = cols + 1;
  const gridZ = rows + 1;
  const heights = new Float32Array(gridX * gridZ);
  const xs = new Float32Array(gridX);
  const zs = new Float32Array(gridZ);

  for (let ix = 0; ix < gridX; ix += 1) {
    xs[ix] = -width / 2 + (ix / cols) * width;
  }
  for (let iz = 0; iz < gridZ; iz += 1) {
    // Slightly more rows on the camera-facing slope for readable facets.
    const v = iz / rows;
    zs[iz] = z - depth * 0.48 + v * depth;
  }

  let maxHeight = 0.1;

  for (let iz = 0; iz < gridZ; iz += 1) {
    for (let ix = 0; ix < gridX; ix += 1) {
      const x = xs[ix]!;
      const worldZ = zs[iz]!;
      const localZ = worldZ - z;
      const crestOffset = Math.sin(x * 0.041 + seed * 0.37) * depth * 0.065;
      const dz = Math.abs(localZ - crestOffset);
      const halfDepth = depth * 0.5;
      const falloff = Math.max(0, 1 - Math.pow(Math.min(dz / halfDepth, 1), 1.42));
      const ridge = getLayerPeakHeight(x, spec);

      const broadNoise = fbm2D(x * 0.05 + seed * 0.23, worldZ * 0.06 - seed * 0.11, {
        octaves: 3,
        seed: seed + 11,
      });
      const spineNoise = valueNoise2D(x * 0.16 + seed, worldZ * 0.11, seed + 19) - 0.5;
      const shoulder = (fbm2D(x * 0.035 + 5.1, localZ * 0.045 + 1.7, { octaves: 2, seed: seed + 29 }) - 0.35) * 2.2;

      const height =
        ridge * falloff * (0.9 + (broadNoise - 0.5) * 0.24 + spineNoise * 0.14) +
        Math.max(0, shoulder) * falloff * falloff * 0.85;

      const value = Math.max(0, height);
      heights[iz * gridX + ix] = value;
      if (value > maxHeight) maxHeight = value;
    }
  }

  // Build indexed mesh so vertex normals are smoothed across ridges instead of hard flat triangles.
  const positions = new Float32Array(gridX * gridZ * 3);
  const indices: number[] = [];
  for (let iz = 0; iz < gridZ; iz += 1) {
    for (let ix = 0; ix < gridX; ix += 1) {
      const idx = iz * gridX + ix;
      positions[idx * 3] = xs[ix]!;
      positions[idx * 3 + 1] = baseY + heights[idx]!;
      positions[idx * 3 + 2] = zs[iz]!;
    }
  }
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const a = iz * gridX + ix;
      const b = a + 1;
      const c = a + gridX;
      const d = c + 1;
      if ((ix + iz) % 2 === 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, c, d, a, d, b);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const colors = new Float32Array(position.count * 3);

  const rockDark = new Color(spec.colors.rockDark);
  const rockLight = new Color(spec.colors.rockLight);
  const snowShade = new Color(spec.colors.snowShade);
  const snowLight = new Color(spec.colors.snowLight);
  const rock = new Color();
  const snow = new Color();
  const result = new Color();

  const vertex = new Vector3();

  for (let i = 0; i < position.count; i += 1) {
    const avgX = position.getX(i);
    const avgY = position.getY(i);
    const avgZ = position.getZ(i);
    const ny = normal.getY(i);
    vertex.set(avgX, avgY, avgZ);

    const heightFraction = clamp((avgY - baseY) / maxHeight, 0, 1);
    const strata = valueNoise2D(avgX * 0.09 + spec.seed * 0.31, avgY * 0.42, spec.seed + 5);
    const faceNoise = valueNoise2D(avgX * 0.16 + spec.seed * 0.31, avgZ * 0.21 + avgY * 0.13, spec.seed + 13);
    const upness = clamp((ny - 0.16) / 0.72, 0, 1);

    rock.copy(rockDark).lerp(rockLight, clamp(0.18 + heightFraction * 0.48 + (strata - 0.5) * 0.5, 0, 1));
    snow.copy(snowShade).lerp(snowLight, clamp(0.18 + upness * 0.62 + heightFraction * 0.28 + (faceNoise - 0.5) * 0.22, 0, 1));

    const snowScore = heightFraction * 0.52 + upness * 0.42 + (faceNoise - 0.5) * 0.22 + (strata - 0.5) * 0.12;
    const snowMix = smoothstep(spec.snowLine - 0.14, spec.snowLine + 0.14, snowScore);
    result.copy(rock).lerp(snow, snowMix);

    const value = 0.86 + faceNoise * 0.2;
    result.multiplyScalar(value);

    const index = i * 3;
    colors[index] = result.r;
    colors[index + 1] = result.g;
    colors[index + 2] = result.b;
  }

  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function buildMountains(materials: WorldMaterials): Group {
  const group = new Group();
  group.name = 'mountain-ranges';

  for (const layer of MOUNTAIN_LAYERS) {
    const geometry = buildLayerGeometry(layer);
    const mesh = new Mesh(geometry, materials.backdrop);
    mesh.name = `mountains-${layer.id}`;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }

  return group;
}
