import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { composeTransform, mergeColoredParts, type BakedPart } from './geometry';
import type { WorldMaterials } from './materials';
import { mulberry32, range, type RandomSource } from './noise';

export type RuinTier = 0 | 1 | 2;
type PartKind = 'stone' | 'snow';

interface StoredPart extends BakedPart {
  tier: RuinTier;
}

export interface ContactShadowSpec {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly rotY: number;
}

export interface BoxOptions {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rx?: number;
  ry?: number;
  rz?: number;
  color: ColorRepresentation;
  bevel?: number;
  tier?: RuinTier;
}

const STONE_LIGHT = '#c6d0db';
const STONE_MID = '#b4bfcc';
const STONE_DARK = '#9da9b8';
const SNOW_LIGHT = '#f1f8fd';
const SNOW_SHADE = '#dbeaf6';

function tint(base: ColorRepresentation, rng: RandomSource, variance: number): Color {
  return new Color(base).multiplyScalar(1 + (rng() * 2 - 1) * variance);
}

/**
 * Collects baked stone/snow parts in placement-local space, then merges them
 * into a handful of meshes. Blocks share cached rounded-box, cylinder, and
 * cone base geometries; only the final merged meshes remain after dispose().
 */
export class RuinBatch {
  private stack = new Matrix4();
  private readonly parts: Record<PartKind, StoredPart[]> = { stone: [], snow: [] };
  private readonly geometryCache = new Map<string, BufferGeometry>();
  readonly shadows: ContactShadowSpec[] = [];

  withPlacement(x: number, y: number, z: number, rotY: number, build: () => void): void {
    const previous = this.stack;
    const placement = new Matrix4().makeRotationY(rotY);
    placement.setPosition(x, y, z);
    this.stack = previous.clone().multiply(placement);
    try {
      build();
    } finally {
      this.stack = previous;
    }
  }

  localToWorld(x: number, y: number, z: number): Vector3 {
    return new Vector3(x, y, z).applyMatrix4(this.stack);
  }

  addBox(kind: PartKind, options: BoxOptions): void {
    const bevel = Math.min(options.bevel ?? 0.075, Math.min(options.w, options.h, options.d) * 0.24);
    const key = `box:${options.w.toFixed(3)}:${options.h.toFixed(3)}:${options.d.toFixed(3)}:${bevel.toFixed(3)}`;
    let geometry = this.geometryCache.get(key);
    if (!geometry) {
      geometry = new RoundedBoxGeometry(options.w, options.h, options.d, 1, Math.max(bevel, 0.001));
      this.geometryCache.set(key, geometry);
    }

    this.addPart(
      kind,
      geometry,
      options.x,
      options.y,
      options.z,
      options.rx ?? 0,
      options.ry ?? 0,
      options.rz ?? 0,
      options.color,
      options.tier ?? 0,
    );
  }

  addCylinder(
    kind: PartKind,
    topRadius: number,
    bottomRadius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    color: ColorRepresentation,
    tier: RuinTier = 0,
    radialSegments = 10,
  ): void {
    const key = `cyl:${topRadius.toFixed(3)}:${bottomRadius.toFixed(3)}:${height.toFixed(3)}:${radialSegments}`;
    let geometry = this.geometryCache.get(key);
    if (!geometry) {
      geometry = new CylinderGeometry(topRadius, bottomRadius, height, radialSegments, 1, false);
      this.geometryCache.set(key, geometry);
    }
    this.addPart(kind, geometry, x, y, z, rotX, rotY, rotZ, color, tier);
  }

  addCone(
    kind: PartKind,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    color: ColorRepresentation,
    tier: RuinTier = 0,
    radialSegments = 5,
  ): void {
    const key = `cone:${radius.toFixed(3)}:${height.toFixed(3)}:${radialSegments}`;
    let geometry = this.geometryCache.get(key);
    if (!geometry) {
      geometry = new ConeGeometry(radius, height, radialSegments, 1, false);
      this.geometryCache.set(key, geometry);
    }
    this.addPart(kind, geometry, x, y, z, rotX, rotY, rotZ, color, tier);
  }

  /** Register a soft contact shadow using placement-local XZ coordinates. */
  addContactShadowLocal(lx: number, lz: number, rx: number, rz: number, localRotY = 0): void {
    const world = this.localToWorld(lx, 0, lz);
    const euler = new Euler().setFromRotationMatrix(this.stack, 'YXZ');
    this.shadows.push({ x: world.x, z: world.z, rx, rz, rotY: euler.y + localRotY });
  }

  stonePartsForTier(tier: RuinTier): readonly StoredPart[] {
    return this.parts.stone.filter((part) => part.tier === tier);
  }

  snowPartsForTier(tier: RuinTier): readonly StoredPart[] {
    return this.parts.snow.filter((part) => part.tier === tier);
  }

  dispose(): void {
    this.geometryCache.forEach((geometry) => geometry.dispose());
    this.geometryCache.clear();
  }

  private addPart(
    kind: PartKind,
    geometry: BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    color: ColorRepresentation,
    tier: RuinTier,
  ): void {
    const local = composeTransform(x, y, z, rx, ry, rz);
    const world = this.stack.clone().multiply(local);
    this.parts[kind].push({ geometry, matrix: world, color, tier });
  }
}

/* -------------------------------------------------------------------------- */
/* Reusable ruin pieces                                                       */
/* -------------------------------------------------------------------------- */

export interface BrokenArchSpec {
  x: number;
  y?: number;
  z: number;
  rotY: number;
  span: number;
  thickness: number;
  depth: number;
  rise: number;
  springY: number;
  leftPierHeight: number;
  rightPierHeight: number;
  totalSegments: number;
  leftKeep: number;
  rightKeep: number;
  seed: number;
  snow?: boolean;
  rubblePerPier?: number;
  shadowScale?: number;
}

export function placeBrokenArch(batch: RuinBatch, spec: BrokenArchSpec): void {
  const rng = mulberry32(spec.seed);
  const halfSpan = spec.span / 2;
  const thickness = spec.thickness;
  const depth = spec.depth;
  const snow = spec.snow ?? true;
  const shadowScale = spec.shadowScale ?? 1;
  const rubblePerPier = spec.rubblePerPier ?? 2;

  const addPier = (pierX: number, height: number): void => {
    if (height < 0.3) return;

    const plinthHeight = 0.4;
    batch.addBox('stone', {
      x: pierX,
      y: plinthHeight / 2,
      z: 0,
      w: thickness + 0.52,
      h: plinthHeight,
      d: depth + 0.48,
      color: tint(STONE_DARK, rng, 0.07),
      bevel: 0.09,
    });

    // Snow drifting on the plinth lip.
    batch.addBox('snow', {
      x: pierX + range(rng, -0.12, 0.12),
      y: plinthHeight + 0.035,
      z: depth * 0.32 + 0.16,
      w: thickness + 0.58,
      h: 0.11,
      d: 0.22,
      color: tint(SNOW_SHADE, rng, 0.03),
      bevel: 0.05,
      tier: 1,
    });

    const hasCapital = height >= 1.95;
    const capHeight = hasCapital ? 0.32 : 0;
    const shaftTop = height - capHeight;
    const shaftHeight = shaftTop - plinthHeight;
    const blocks = Math.max(1, Math.round(shaftHeight / 1.04));
    const blockHeight = shaftHeight / blocks;

    for (let i = 0; i < blocks; i += 1) {
      const baseCourse = i === 0;
      const baseColor = rng() > 0.64 ? STONE_MID : STONE_LIGHT;
      batch.addBox('stone', {
        x: pierX + range(rng, -0.035, 0.035),
        y: plinthHeight + blockHeight * (i + 0.5),
        z: range(rng, -0.04, 0.04),
        w: thickness * (baseCourse ? 1.12 : 1) + range(rng, -0.035, 0.035),
        h: blockHeight + 0.012,
        d: depth * range(rng, 0.96, 1.02),
        rz: range(rng, -0.018, 0.018),
        ry: range(rng, -0.02, 0.02),
        color: tint(baseColor, rng, 0.085),
        bevel: 0.085,
      });
    }

    if (hasCapital) {
      batch.addBox('stone', {
        x: pierX,
        y: shaftTop + capHeight / 2,
        z: 0,
        w: thickness + 0.28,
        h: capHeight,
        d: depth + 0.26,
        color: tint(STONE_LIGHT, rng, 0.06),
        bevel: 0.075,
      });

      if (snow) {
        batch.addBox('snow', {
          x: pierX + range(rng, -0.06, 0.06),
          y: height + 0.08,
          z: range(rng, -0.05, 0.05),
          w: thickness + 0.42,
          h: 0.18,
          d: depth + 0.38,
          color: tint(SNOW_LIGHT, rng, 0.025),
          bevel: 0.095,
        });
        batch.addCylinder(
          'snow',
          thickness * 0.3,
          thickness * 0.42,
          0.16,
          pierX + range(rng, -0.25, 0.25),
          height + 0.2,
          range(rng, -0.2, 0.2),
          0,
          rng() * Math.PI,
          0,
          tint(SNOW_SHADE, rng, 0.025),
          1,
          8,
        );
      }
    } else {
      // Cracked, uneven top where the shaft snapped off.
      batch.addBox('stone', {
        x: pierX + 0.08,
        y: height + 0.07,
        z: range(rng, -0.08, 0.08),
        w: thickness * 0.64,
        h: 0.24,
        d: depth * 0.8,
        ry: range(rng, -0.18, 0.18),
        rz: range(rng, -0.12, 0.12),
        color: tint(STONE_MID, rng, 0.08),
        bevel: 0.075,
      });
      if (snow) {
        batch.addBox('snow', {
          x: pierX + range(rng, -0.06, 0.14),
          y: height + 0.22,
          z: range(rng, -0.08, 0.08),
          w: thickness * 0.7,
          h: 0.12,
          d: depth * 0.84,
          ry: range(rng, -0.16, 0.16),
          rz: range(rng, -0.08, 0.08),
          color: tint(SNOW_LIGHT, rng, 0.025),
          bevel: 0.055,
        });
      }
    }

    batch.addContactShadowLocal(
      pierX,
      0,
      (thickness + 0.55) * 0.56 * shadowScale,
      (depth + 0.5) * 0.5 * shadowScale,
    );

    // Fallen fragments gather on the outer side of the pier.
    const outward = pierX < 0 ? Math.PI : 0;
    for (let i = 0; i < rubblePerPier; i += 1) {
      const angle = outward + range(rng, -0.62, 0.62);
      const distance = range(rng, thickness * 0.8 + 0.35, thickness * 0.8 + 0.95);
      const rx = Math.cos(angle) * distance;
      const rz = Math.sin(angle) * distance * 0.78;
      const w = range(rng, 0.42, 0.88);
      const h = range(rng, 0.26, 0.48);
      const d = range(rng, 0.38, 0.7);
      const tier: RuinTier = i === 0 ? 0 : 1;
      const rotY = rng() * Math.PI;
      batch.addBox('stone', {
        x: pierX + rx,
        y: h * 0.44,
        z: rz,
        w,
        h,
        d,
        rx: range(rng, -0.16, 0.16),
        ry: rotY,
        rz: range(rng, -0.18, 0.18),
        color: tint(STONE_MID, rng, 0.09),
        bevel: 0.07,
        tier,
      });
      batch.addContactShadowLocal(pierX + rx, rz, w * 0.56, d * 0.5, rotY);
      if (snow && rng() > 0.25) {
        batch.addBox('snow', {
          x: pierX + rx,
          y: h * 0.44 + h * 0.46,
          z: rz,
          w: w * 0.86,
          h: 0.1,
          d: d * 0.82,
          ry: rotY,
          color: tint(SNOW_LIGHT, rng, 0.02),
          bevel: 0.045,
          tier: i === 0 ? 0 : 2,
        });
      }
    }
  };

  batch.withPlacement(spec.x, spec.y ?? 0, spec.z, spec.rotY, () => {
    addPier(-(halfSpan + thickness / 2), spec.leftPierHeight);
    addPier(halfSpan + thickness / 2, spec.rightPierHeight);

    const kept = new Set<number>();
    for (let i = 0; i < Math.min(spec.leftKeep, spec.totalSegments); i += 1) kept.add(i);
    for (let i = 0; i < Math.min(spec.rightKeep, spec.totalSegments); i += 1) {
      kept.add(spec.totalSegments - 1 - i);
    }

    const radiusX = halfSpan + thickness / 2;
    const radiusY = spec.rise + thickness / 2;
    const snowRadiusX = halfSpan + thickness + 0.055;
    const snowRadiusY = spec.rise + thickness + 0.055;

    const indices = Array.from(kept).sort((a, b) => a - b);
    for (const index of indices) {
      const theta = Math.PI * (1 - (index + 0.5) / spec.totalSegments);
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const blockX = radiusX * cos;
      const blockY = spec.springY + radiusY * sin;
      const tangentX = -radiusX * sin;
      const tangentY = radiusY * cos;
      const tangentLength = Math.hypot(tangentX, tangentY) * (Math.PI / spec.totalSegments) * 1.035;
      const rotZ = Math.atan2(tangentY, tangentX);
      const radial = range(rng, 0.965, 1.02);

      batch.addBox('stone', {
        x: blockX,
        y: blockY,
        z: range(rng, -0.035, 0.035),
        w: tangentLength,
        h: thickness * radial,
        d: depth * range(rng, 0.97, 1.01),
        rz: rotZ,
        ry: range(rng, -0.012, 0.012),
        color: tint(rng() > 0.7 ? STONE_MID : STONE_LIGHT, rng, 0.075),
        bevel: 0.08,
      });

      if (snow) {
        const snowX = snowRadiusX * cos;
        const snowY = spec.springY + snowRadiusY * sin;
        batch.addBox('snow', {
          x: snowX,
          y: snowY,
          z: range(rng, -0.02, 0.02),
          w: tangentLength * range(rng, 0.9, 1.01),
          h: range(rng, 0.14, 0.19),
          d: depth * 0.94,
          rz: rotZ,
          color: tint(SNOW_LIGHT, rng, 0.025),
          bevel: 0.075,
        });
      }
    }

    if (snow) {
      // Icicles hang from the two fractured ends of the arch ring.
      const breakIndices = [spec.leftKeep - 1, spec.totalSegments - spec.rightKeep].filter(
        (index) => index >= 0 && index < spec.totalSegments && kept.has(index),
      );
      for (const index of breakIndices) {
        const theta = Math.PI * (1 - (index + 0.5) / spec.totalSegments);
        const undersideX = (halfSpan + thickness * 0.42) * Math.cos(theta);
        const undersideY = spec.springY + (spec.rise + thickness * 0.35) * Math.sin(theta) - thickness * 0.34;
        const count = 2 + Math.floor(rng() * 2);
        for (let i = 0; i < count; i += 1) {
          const length = range(rng, 0.28, 0.62);
          batch.addCone(
            'snow',
            range(rng, 0.05, 0.085),
            length,
            undersideX + range(rng, -0.14, 0.14),
            undersideY - length * 0.42,
            range(rng, -depth * 0.36, depth * 0.36),
            Math.PI + range(rng, -0.08, 0.08),
            0,
            range(rng, -0.08, 0.08),
            tint(SNOW_LIGHT, rng, 0.03),
            1,
          );
        }
      }
    }
  });
}

export interface BrokenWallSpec {
  x: number;
  y?: number;
  z: number;
  rotY: number;
  cols: number;
  rows: number;
  blockWidth: number;
  blockHeight: number;
  depth: number;
  heights: readonly number[];
  seed: number;
  snow?: boolean;
}

export function placeBrokenWall(batch: RuinBatch, spec: BrokenWallSpec): void {
  const rng = mulberry32(spec.seed);
  const snow = spec.snow ?? true;

  batch.withPlacement(spec.x, spec.y ?? 0, spec.z, spec.rotY, () => {
    let tallest = 0;

    for (let col = 0; col < spec.cols; col += 1) {
      const kept = Math.max(0, Math.min(spec.rows, spec.heights[col] ?? 0));
      tallest = Math.max(tallest, kept);
      const baseX = (col - (spec.cols - 1) / 2) * spec.blockWidth;

      for (let row = 0; row < kept; row += 1) {
        const isTop = row === kept - 1;
        batch.addBox('stone', {
          x: baseX + range(rng, -0.035, 0.035),
          y: spec.blockHeight * (row + 0.5),
          z: range(rng, -0.05, 0.05),
          w: spec.blockWidth - 0.035,
          h: spec.blockHeight - 0.02,
          d: spec.depth + range(rng, -0.05, 0.05),
          ry: range(rng, -0.025, 0.025),
          rz: range(rng, -0.018, 0.018),
          color: tint(rng() > 0.6 ? STONE_MID : STONE_LIGHT, rng, 0.085),
          bevel: 0.08,
        });

        if (isTop && snow) {
          batch.addBox('snow', {
            x: baseX + range(rng, -0.04, 0.04),
            y: spec.blockHeight * kept + 0.045,
            z: range(rng, -0.03, 0.03),
            w: spec.blockWidth * range(rng, 0.9, 1.02),
            h: range(rng, 0.11, 0.16),
            d: spec.depth + range(rng, -0.02, 0.09),
            ry: range(rng, -0.03, 0.03),
            color: tint(SNOW_LIGHT, rng, 0.025),
            bevel: 0.07,
          });
        }
      }

      // Lose snow draped over the wall shoulder on some columns.
      if (kept > 0 && col % 2 === 0 && snow) {
        batch.addCylinder(
          'snow',
          spec.blockWidth * 0.28,
          spec.blockWidth * 0.48,
          0.17,
          baseX + range(rng, -0.12, 0.12),
          spec.blockHeight * kept + 0.14,
          range(rng, -0.12, 0.12),
          0,
          rng() * Math.PI,
          0,
          tint(SNOW_SHADE, rng, 0.025),
          1,
          8,
        );
      }
    }

    if (tallest > 0) {
      batch.addContactShadowLocal(
        0,
        0,
        (spec.cols * spec.blockWidth) * 0.48,
        spec.depth * 0.68 + 0.14,
      );
    }
  });
}

export interface ColumnRuinSpec {
  x: number;
  y?: number;
  z: number;
  rotY: number;
  height: number;
  radius: number;
  seed: number;
  intact?: boolean;
  snow?: boolean;
}

export function placeColumnRuin(batch: RuinBatch, spec: ColumnRuinSpec): void {
  const rng = mulberry32(spec.seed);
  const snow = spec.snow ?? true;
  const intact = spec.intact ?? true;

  batch.withPlacement(spec.x, spec.y ?? 0, spec.z, spec.rotY, () => {
    batch.addBox('stone', {
      x: 0,
      y: 0.19,
      z: 0,
      w: spec.radius * 2.6,
      h: 0.38,
      d: spec.radius * 2.6,
      color: tint(STONE_DARK, rng, 0.06),
      bevel: 0.085,
    });

    const capHeight = intact ? 0.36 : 0;
    const shaftTop = spec.height - capHeight;
    const shaftHeight = Math.max(0.4, shaftTop - 0.38);
    const drums = Math.max(1, Math.round(shaftHeight / 0.92));
    const drumHeight = shaftHeight / drums;

    for (let i = 0; i < drums; i += 1) {
      const radiusTop = spec.radius * (i === drums - 1 ? 0.88 : 0.93);
      const radiusBottom = spec.radius * (i === 0 ? 1.03 : 0.95);
      batch.addCylinder(
        'stone',
        radiusTop,
        radiusBottom,
        drumHeight - 0.018,
        range(rng, -0.035, 0.035),
        0.38 + drumHeight * (i + 0.5),
        range(rng, -0.035, 0.035),
        range(rng, -0.018, 0.018),
        rng() * Math.PI,
        range(rng, -0.018, 0.018),
        tint(STONE_LIGHT, rng, 0.085),
        0,
        10,
      );
    }

    if (intact) {
      batch.addBox('stone', {
        x: 0,
        y: spec.height - capHeight / 2,
        z: 0,
        w: spec.radius * 2.65,
        h: capHeight,
        d: spec.radius * 2.65,
        color: tint(STONE_LIGHT, rng, 0.055),
        bevel: 0.08,
      });

      if (snow) {
        batch.addBox('snow', {
          x: range(rng, -0.04, 0.04),
          y: spec.height + 0.08,
          z: range(rng, -0.04, 0.04),
          w: spec.radius * 2.85,
          h: 0.18,
          d: spec.radius * 2.85,
          color: tint(SNOW_LIGHT, rng, 0.025),
          bevel: 0.095,
        });
      }
    } else {
      batch.addBox('stone', {
        x: 0.06,
        y: spec.height + 0.06,
        z: 0,
        w: spec.radius * 1.72,
        h: 0.3,
        d: spec.radius * 1.58,
        rx: 0.15,
        ry: rng() * Math.PI,
        rz: -0.22,
        color: tint(STONE_MID, rng, 0.075),
        bevel: 0.075,
      });
      if (snow) {
        batch.addBox('snow', {
          x: 0.06,
          y: spec.height + 0.2,
          z: 0.02,
          w: spec.radius * 1.72,
          h: 0.12,
          d: spec.radius * 1.55,
          rx: 0.15,
          rz: -0.22,
          color: tint(SNOW_LIGHT, rng, 0.025),
          bevel: 0.055,
        });
      }
    }

    batch.addContactShadowLocal(0, 0, spec.radius * 1.65, spec.radius * 1.65);
  });
}

/* -------------------------------------------------------------------------- */
/* Batch finalization                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Merges each tier into at most one stone mesh and one snow mesh. Tier 1 and 2
 * meshes are toggled by the quality controller so silhouettes stay identical.
 */
export function buildRuinGroup(batch: RuinBatch, materials: WorldMaterials, name: string): Group {
  const group = new Group();
  group.name = name;

  for (const kind of ['stone', 'snow'] as const) {
    const material = kind === 'stone' ? materials.stone : materials.snow;

    for (const tier of [0, 1, 2] as const) {
      const parts = kind === 'stone' ? batch.stonePartsForTier(tier) : batch.snowPartsForTier(tier);
      if (parts.length === 0) continue;

      const geometry = mergeColoredParts(parts);
      const mesh = new Mesh(geometry, material);
      mesh.name = `${name}:${kind}:tier${tier}`;
      mesh.userData.detailTier = tier;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  return group;
}

export function buildContactShadowMesh(
  batches: readonly RuinBatch[],
  materials: WorldMaterials,
  groundY: number,
): InstancedMesh | null {
  const shadows = batches.flatMap((batch) => batch.shadows);
  if (shadows.length === 0) return null;

  const plane = new PlaneGeometry(1, 1);
  plane.rotateX(-Math.PI / 2);

  const mesh = new InstancedMesh(plane, materials.contactShadow, shadows.length);
  mesh.name = 'ruin-contact-shadows';
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const position = new Vector3();
  const scale = new Vector3();
  const up = new Vector3(0, 1, 0);

  shadows.forEach((shadow, index) => {
    quaternion.setFromAxisAngle(up, shadow.rotY);
    position.set(shadow.x, groundY, shadow.z);
    scale.set(shadow.rx * 2, 1, shadow.rz * 2);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(index, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
