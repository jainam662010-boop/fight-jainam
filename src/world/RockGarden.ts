import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DodecahedronGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { ARENA } from '../arena/config';
import type { WorldMaterials } from './materials';
import { clamp, hash2D, mulberry32, range, smoothstep, valueNoise2D, type RandomSource } from './noise';
import { snowHeightAt } from './SnowField';

type RockVariant = 'a' | 'b';

export interface RockPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly variant: RockVariant;
}

export const ROCK_BUDGET_TOTAL = 80;

interface RockSpec {
  x: number;
  z: number;
  scale: number;
  heightRatio: number;
  widthRatio?: number;
  yaw?: number;
  tilt?: number;
  sink?: number;
  onIce?: boolean;
}

function rockFromSpec(spec: RockSpec, variant: RockVariant, rng: RandomSource): RockPlacement {
  const y = Math.max(ARENA.ice.topY, snowHeightAt(spec.x, spec.z));
  const sx = spec.scale * (spec.onIce ? 1 : 0.86 + rng() * 0.24);
  const sy = spec.scale * spec.heightRatio;
  const sz = spec.scale * (spec.widthRatio ?? 0.72 + rng() * 0.3);
  const tilt = spec.tilt ?? 0.12;

  return {
    x: spec.x,
    y: y + sy * (0.02 - (spec.sink ?? 0)),
    z: spec.z,
    sx,
    sy,
    sz,
    rx: range(rng, -tilt, tilt),
    ry: spec.yaw ?? rng() * Math.PI * 2,
    rz: range(rng, -tilt, tilt),
    variant,
  };
}

function isInsidePlayable(x: number, z: number, margin = 1): boolean {
  const nx = x / ARENA.bounds.halfWidth;
  const nz = z / ARENA.bounds.halfDepth;
  return nx * nx + nz * nz <= margin;
}

/**
 * Deterministic rock-bank layout, ordered by visual priority so low/medium
 * presets can draw a prefix while keeping the composition identical.
 */
export function createRockPlacements(): RockPlacement[] {
  const rng = mulberry32(0x70c4b0);
  const placements: RockPlacement[] = [];
  let variantToggle = 0;
  const nextVariant = (): RockVariant => {
    variantToggle += 1;
    return variantToggle % 2 === 0 ? 'a' : 'b';
  };

  const push = (spec: RockSpec): void => {
    if (isInsidePlayable(spec.x, spec.z, 1.18)) return;
    placements.push(rockFromSpec(spec, nextVariant(), rng));
  };

  /* ---- Base tier (42): readable banks around the rim, hero rocks, rear hills */
  let rimAdded = 0;
  for (let i = 0; i < 44 && rimAdded < 28; i += 1) {
    const angle = (i / 34) * Math.PI * 2 + 0.07;
    // Keep the front-centre approach clear so the ice reads as a broad stage.
    if (Math.abs(angle - Math.PI / 2) < 0.42) continue;

    const s = range(rng, 1.015, 1.135);
    const x = Math.cos(angle) * ARENA.ice.radiusX * s;
    const z = Math.sin(angle) * ARENA.ice.radiusZ * s;
    const front = Math.sin(angle) > 0.2;
    push({
      x,
      z,
      scale: range(rng, 1.0, front ? 1.65 : 2.15),
      heightRatio: range(rng, 0.36, 0.58),
      widthRatio: range(rng, 0.74, 1.1),
      yaw: rng() * Math.PI * 2,
      tilt: 0.16,
      sink: 0.02,
      onIce: true,
    });
    rimAdded += 1;
  }

  const baseHeroes: RockSpec[] = [
    { x: -22.1, z: -3.8, scale: 2.9, heightRatio: 0.62, widthRatio: 0.86, yaw: 0.5 },
    { x: 21.9, z: -4.3, scale: 3.1, heightRatio: 0.64, widthRatio: 0.82, yaw: 2.1 },
    { x: -9.4, z: -21.2, scale: 3.4, heightRatio: 0.68, widthRatio: 0.9, yaw: 0.9 },
    { x: 8.4, z: -21.9, scale: 3.2, heightRatio: 0.6, widthRatio: 0.95, yaw: 1.8 },
    { x: -24.8, z: -12.6, scale: 3.6, heightRatio: 0.7, widthRatio: 0.9, yaw: 0.2 },
    { x: 24.4, z: -13.2, scale: 3.3, heightRatio: 0.66, widthRatio: 0.84, yaw: 2.4 },
    { x: -7.65, z: 11.0, scale: 1.55, heightRatio: 0.62, widthRatio: 0.86, yaw: 0.6, onIce: true },
    { x: 8.0, z: 11.15, scale: 1.45, heightRatio: 0.58, widthRatio: 0.88, yaw: 1.9, onIce: true },
  ];
  for (const hero of baseHeroes) push(hero);

  const rearBaseSlots: Array<[number, number, number]> = [
    [-36, -30, 2.8],
    [-25, -38, 3.6],
    [-12, -44, 3.0],
    [4, -49, 3.8],
    [19, -42, 3.3],
    [34, -32, 2.9],
  ];
  for (const [x, z, scale] of rearBaseSlots) {
    push({ x, z, scale, heightRatio: 0.72, widthRatio: 0.95, tilt: 0.1 });
  }

  /* ---- Medium tier (20): outer banks, ruin-side clusters, middle hills ----- */
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 + 0.34;
    if (Math.abs(angle - Math.PI / 2) < 0.46) continue;
    const s = range(rng, 1.15, 1.28);
    push({
      x: Math.cos(angle) * ARENA.ice.radiusX * s,
      z: Math.sin(angle) * ARENA.ice.radiusZ * s,
      scale: range(rng, 1.3, 2.45),
      heightRatio: range(rng, 0.42, 0.64),
      widthRatio: range(rng, 0.76, 1.08),
      tilt: 0.14,
    });
  }

  const ruinSideMedium: RockSpec[] = [
    { x: -11.3, z: 10.4, scale: 1.3, heightRatio: 0.52, widthRatio: 0.9, yaw: 0.8, onIce: true },
    { x: 10.9, z: 10.2, scale: 1.25, heightRatio: 0.5, widthRatio: 0.88, yaw: 2.2, onIce: true },
    { x: -13.1, z: -10.8, scale: 2.2, heightRatio: 0.58, widthRatio: 0.86, yaw: 0.4 },
    { x: 12.9, z: -10.4, scale: 2.15, heightRatio: 0.56, widthRatio: 0.9, yaw: 1.4 },
    { x: -6.8, z: -19.3, scale: 2.0, heightRatio: 0.6, widthRatio: 0.9, yaw: 0.7 },
    { x: 6.4, z: -19.6, scale: 1.9, heightRatio: 0.56, widthRatio: 0.88, yaw: 2.6 },
  ];
  for (const spec of ruinSideMedium) push(spec);

  const rearMediumSlots: Array<[number, number, number]> = [
    [-58, -44, 4.0],
    [-41, -52, 4.4],
    [-16, -58, 4.1],
    [28, -56, 4.5],
  ];
  for (const [x, z, scale] of rearMediumSlots) {
    push({ x, z, scale, heightRatio: 0.78, widthRatio: 1.0, tilt: 0.09 });
  }

  /* ---- High tier (18): far silhouettes and extra outer-rim variation -------- */
  for (let i = 0; i < 12; i += 1) {
    const x = -64 + i * 11.4 + range(rng, -3.5, 3.5);
    const z = -52 - (i % 4) * 6.5 - range(rng, 0, 6);
    push({ x, z, scale: range(rng, 2.8, 4.6), heightRatio: range(rng, 0.66, 0.86), widthRatio: 0.96, tilt: 0.08 });
  }
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + 0.91;
    const s = range(rng, 1.16, 1.3);
    push({
      x: Math.cos(angle) * ARENA.ice.radiusX * s,
      z: Math.sin(angle) * ARENA.ice.radiusZ * s,
      scale: range(rng, 1.15, 1.9),
      heightRatio: range(rng, 0.38, 0.58),
      widthRatio: range(rng, 0.8, 1.05),
      tilt: 0.14,
    });
  }

  return placements;
}

/** Smooth stratified boulder with snow dusted on upward surfaces. */
function createRockGeometry(source: 'ico' | 'dodeca', seed: number): BufferGeometry {
  const geometry = source === 'ico' ? new IcosahedronGeometry(1, 2) : new DodecahedronGeometry(1, 1);

  const position = geometry.getAttribute('position');
  const vertex = new Vector3();

  for (let i = 0; i < position.count; i += 1) {
    vertex.set(position.getX(i), position.getY(i), position.getZ(i)).normalize();
    const noiseA = valueNoise2D(vertex.x * 1.7 + vertex.z * 1.1 + seed * 0.13, vertex.y * 1.9 - vertex.z * 0.7 + seed, seed);
    const ridge = Math.abs(
      valueNoise2D(vertex.x * 3.1 + vertex.y * 0.8 + seed, vertex.z * 2.9 - vertex.y * 0.5 + seed * 0.7, seed + 5) - 0.5,
    );
    const strata = Math.sin(vertex.y * 6.5 + seed) * 0.04;
    const scale = 0.78 + noiseA * 0.34 + ridge * 0.22 + strata;
    position.setXYZ(i, vertex.x * scale, vertex.y * scale * 0.84, vertex.z * scale);
  }
  geometry.computeVertexNormals();

  const normal = geometry.getAttribute('normal');
  const colors = new Float32Array(position.count * 3);

  const rockDeep = new Color('#33475e');
  const rockMid = new Color('#526b87');
  const snowShade = new Color('#b8cfe3');
  const snowLight = new Color('#e6f1fa');
  const side = new Color();
  const top = new Color();
  const result = new Color();

  for (let i = 0; i < position.count; i += 1) {
    const ny = normal.getY(i);
    const avgY = position.getY(i);
    const faceNoise = hash2D(position.getX(i) * 4, position.getZ(i) * 4, seed + 211);

    side.copy(rockDeep).lerp(rockMid, faceNoise);
    top.copy(snowShade).lerp(snowLight, clamp(0.35 + faceNoise * 0.65 + avgY * 0.1, 0, 1));

    const snowMix = smoothstep(0.32, 0.62, ny + (faceNoise - 0.5) * 0.16);
    result.copy(side).lerp(top, snowMix);

    const occlusion = 0.76 + 0.24 * clamp((avgY + 0.95) / 1.9, 0, 1);
    result.multiplyScalar(occlusion);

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

export interface RockBanks {
  readonly group: Group;
  readonly total: number;
  setBudget(count: number): void;
}

export function buildRockBanks(materials: WorldMaterials): RockBanks {
  const placements = createRockPlacements();
  const group = new Group();
  group.name = 'rock-banks';

  const geometries: Record<RockVariant, BufferGeometry> = {
    a: createRockGeometry('ico', 0x41),
    b: createRockGeometry('dodeca', 0x77),
  };

  const meshes: Record<RockVariant, InstancedMesh> = {} as Record<RockVariant, InstancedMesh>;

  for (const variant of ['a', 'b'] as const) {
    const list = placements.filter((placement) => placement.variant === variant);
    const mesh = new InstancedMesh(geometries[variant], materials.snow, Math.max(1, list.length));
    mesh.name = `snow-rocks-${variant}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    const matrix = new Matrix4();
    const quaternion = new Quaternion();
    const position = new Vector3();
    const scale = new Vector3();
    const euler = new Euler();

    list.forEach((placement, index) => {
      position.set(placement.x, placement.y, placement.z);
      euler.set(placement.rx, placement.ry, placement.rz, 'YXZ');
      quaternion.setFromEuler(euler);
      scale.set(placement.sx, placement.sy, placement.sz);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    meshes[variant] = mesh;
    group.add(mesh);
  }

  const setBudget = (budget: number): void => {
    const clamped = clamp(Math.floor(budget), 0, placements.length);
    for (const variant of ['a', 'b'] as const) {
      let count = 0;
      for (let i = 0; i < clamped; i += 1) {
        if (placements[i]?.variant === variant) count += 1;
      }
      meshes[variant].count = count;
    }
  };

  setBudget(ROCK_BUDGET_TOTAL);

  return { group, total: placements.length, setBudget };
}
