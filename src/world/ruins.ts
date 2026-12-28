import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Vector3,
} from 'three';
import { cloneGlbAsset, type GlbAssetMap } from '../assets/GlbAssetLoader';
import { ARENA } from '../arena/config';
import type { WorldMaterials } from './materials';
import {
  buildContactShadowMesh,
  buildRuinGroup,
  placeBrokenArch,
  placeBrokenWall,
  placeColumnRuin,
  RuinBatch,
  type BrokenArchSpec,
} from './RuinKit';
import { PALETTE } from './palette';
import { snowHeightAt } from './SnowField';

export interface RuinLayoutResult {
  readonly group: Group;
  readonly finialAnchor: Vector3;
}

function rotateLocalY(x: number, y: number, z: number, originX: number, originZ: number, rotY: number): Vector3 {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return new Vector3(originX + x * cos + z * sin, y, originZ - x * sin + z * cos);
}

function addSinglePier(
  batch: RuinBatch,
  targetX: number,
  targetZ: number,
  rotY: number,
  height: number,
  thickness: number,
  depth: number,
  seed: number,
  rubble: number,
): void {
  const span = 5.0;
  const localRightX = span / 2 + thickness / 2;
  const centerX = targetX - localRightX * Math.cos(rotY);
  const centerZ = targetZ + localRightX * Math.sin(rotY);

  placeBrokenArch(batch, {
    x: centerX,
    z: centerZ,
    rotY,
    span,
    thickness,
    depth,
    rise: 1.8,
    springY: height * 0.62,
    leftPierHeight: 0,
    rightPierHeight: height,
    totalSegments: 11,
    leftKeep: 0,
    rightKeep: 0,
    seed,
    rubblePerPier: rubble,
  });
}

/** The Sundered Gate: the landmark arch that crowns the far edge of the arena. */
const GATE: BrokenArchSpec = {
  x: -0.55,
  z: -17.4,
  rotY: 0.035,
  span: 10.4,
  thickness: 1.36,
  depth: 1.62,
  rise: 4.55,
  springY: 3.55,
  leftPierHeight: 5.7,
  rightPierHeight: 3.55,
  totalSegments: 17,
  leftKeep: 8,
  rightKeep: 2,
  seed: 0x9a7e,
  rubblePerPier: 4,
  shadowScale: 1.12,
};

/** Anchor sits on the snow-capped crown of the highest surviving voussoir. */
const GATE_FINIAL_LOCAL = { x: -1.085, y: 9.43, z: 0 } as const;

const LEFT_ARCH: BrokenArchSpec = {
  x: -17.7,
  z: -7.6,
  rotY: 0.58,
  span: 7.6,
  thickness: 1.08,
  depth: 1.16,
  rise: 3.25,
  springY: 2.9,
  leftPierHeight: 4.7,
  rightPierHeight: 2.9,
  totalSegments: 13,
  leftKeep: 6,
  rightKeep: 1,
  seed: 0x1e47,
  rubblePerPier: 3,
};

const RIGHT_ARCH: BrokenArchSpec = {
  x: 17.5,
  z: -8.2,
  rotY: -0.56,
  span: 8.0,
  thickness: 1.1,
  depth: 1.18,
  rise: 3.45,
  springY: 3.2,
  leftPierHeight: 3.2,
  rightPierHeight: 5.0,
  totalSegments: 13,
  leftKeep: 1,
  rightKeep: 6,
  seed: 0x2b83,
  rubblePerPier: 3,
};

function groundY(x: number, z: number, embed = 0.14): number {
  return Math.max(0, snowHeightAt(x, z) - embed);
}

/**
 * Builds every ruin in the pass from the reusable kit, then mounts optional
 * GLB props (with procedural fallbacks when a file is missing).
 */
export function buildRuins(materials: WorldMaterials, glbAssets: GlbAssetMap): RuinLayoutResult {
  const batch = new RuinBatch();

  // --- Landmark gate ------------------------------------------------------
  const gateY = groundY(GATE.x, GATE.z, 0.2);
  placeBrokenArch(batch, { ...GATE, y: gateY });
  const finialAnchor = rotateLocalY(
    GATE_FINIAL_LOCAL.x,
    GATE_FINIAL_LOCAL.y + gateY,
    GATE_FINIAL_LOCAL.z,
    GATE.x,
    GATE.z,
    GATE.rotY,
  );

  // --- Flanking broken arches ---------------------------------------------
  placeBrokenArch(batch, { ...LEFT_ARCH, y: groundY(LEFT_ARCH.x, LEFT_ARCH.z, 0.2) });
  placeBrokenArch(batch, { ...RIGHT_ARCH, y: groundY(RIGHT_ARCH.x, RIGHT_ARCH.z, 0.2) });

  // --- Rear walls and colonnade remnants -----------------------------------
  placeBrokenWall(batch, {
    x: -11.6,
    y: groundY(-11.6, -13.2, 0.14),
    z: -13.2,
    rotY: 0.24,
    cols: 6,
    rows: 3,
    blockWidth: 0.96,
    blockHeight: 0.56,
    depth: 0.86,
    heights: [1, 2, 3, 2, 2, 1],
    seed: 0x44a1,
  });

  placeBrokenWall(batch, {
    x: 12.8,
    y: groundY(12.8, -15.9, 0.14),
    z: -15.9,
    rotY: -0.12,
    cols: 7,
    rows: 3,
    blockWidth: 0.95,
    blockHeight: 0.54,
    depth: 0.85,
    heights: [2, 1, 3, 2, 0, 1, 2],
    seed: 0x51b2,
  });

  placeColumnRuin(batch, { x: 8.0, y: groundY(8.0, -12.8, 0.14), z: -12.8, rotY: 0.1, height: 4.8, radius: 0.62, seed: 0x311, intact: true });
  placeColumnRuin(batch, { x: 10.5, y: groundY(10.5, -13.5, 0.14), z: -13.5, rotY: -0.2, height: 3.15, radius: 0.58, seed: 0x312, intact: false });
  placeColumnRuin(batch, { x: 13.0, y: groundY(13.0, -13.1, 0.14), z: -13.1, rotY: 0.3, height: 4.4, radius: 0.6, seed: 0x313, intact: true });
  placeColumnRuin(batch, { x: 15.4, y: groundY(15.4, -14.0, 0.14), z: -14.0, rotY: 0.5, height: 1.9, radius: 0.57, seed: 0x314, intact: false });
  placeColumnRuin(batch, { x: -13.4, y: groundY(-13.4, -12.1, 0.14), z: -12.1, rotY: -0.3, height: 2.75, radius: 0.6, seed: 0x315, intact: false });

  // --- Foreground framing piers (outside the future playable ellipse) ------
  addSinglePier(batch, -9.55, 7.85, 0.22, 5.5, 1.2, 1.34, 0x77a1, 2);
  addSinglePier(batch, 9.55, 7.9, -0.2, 3.55, 1.16, 1.3, 0x77b2, 2);
  addSinglePier(batch, 9.35, 9.85, 0.36, 1.55, 1.02, 1.2, 0x77c3, 1);
  addSinglePier(batch, -8.7, 10.55, -0.3, 1.3, 1.0, 1.14, 0x77d4, 1);

  // --- Assemble merged meshes ----------------------------------------------
  const group = new Group();
  group.name = 'ruins';

  const ruins = buildRuinGroup(batch, materials, 'ruin-stonework');
  group.add(ruins);

  const contactShadows = buildContactShadowMesh([batch], materials, ARENA.ice.topY + 0.024);
  if (contactShadows) group.add(contactShadows);

  batch.dispose();

  // --- Authored GLB props + fallbacks --------------------------------------
  const finial = glbAssets.gateFinial
    ? mountProp(cloneGlbAsset(glbAssets.gateFinial, 'gate'), 1.22, finialAnchor, GATE.rotY)
    : mountProp(buildFallbackFinial(materials), 1, finialAnchor, GATE.rotY);
  finial.name = 'gate-finial';
  group.add(finial);

  const waystoneLeft = glbAssets.waystone
    ? mountProp(cloneGlbAsset(glbAssets.waystone, 'west'), 1.3, new Vector3(-14.8, ARENA.ice.topY, -1.6), 0.32)
    : mountProp(buildFallbackWaystone(materials), 1.3, new Vector3(-14.8, ARENA.ice.topY, -1.6), 0.32);
  waystoneLeft.name = 'waystone-west';
  group.add(waystoneLeft);

  const waystoneRight = glbAssets.waystone
    ? mountProp(cloneGlbAsset(glbAssets.waystone, 'east'), 1.34, new Vector3(15.0, ARENA.ice.topY, -3.1), -0.42)
    : mountProp(buildFallbackWaystone(materials), 1.34, new Vector3(15.0, ARENA.ice.topY, -3.1), -0.42);
  waystoneRight.name = 'waystone-east';
  group.add(waystoneRight);

  return { group, finialAnchor };
}

function mountProp(source: Group, scale: number, position: Vector3, rotY: number): Group {
  const wrapper = new Group();
  wrapper.position.copy(position);
  wrapper.rotation.y = rotY;
  wrapper.scale.setScalar(scale);
  wrapper.add(source);
  return wrapper;
}

/* -------------------------------------------------------------------------- */
/* Procedural fallbacks used when an authored GLB is absent                   */
/* -------------------------------------------------------------------------- */

function buildFallbackFinial(materials: WorldMaterials): Group {
  const group = new Group();
  const shards: Array<{ x: number; y: number; z: number; sx: number; sy: number; rotZ: number; rotX: number }> = [
    { x: 0, y: 0.88, z: 0, sx: 0.3, sy: 0.95, rotZ: 0.04, rotX: 0.02 },
    { x: 0.42, y: 0.56, z: 0.06, sx: 0.2, sy: 0.62, rotZ: -0.38, rotX: 0.08 },
    { x: -0.4, y: 0.5, z: -0.04, sx: 0.18, sy: 0.56, rotZ: 0.44, rotX: -0.06 },
    { x: 0.12, y: 0.48, z: 0.3, sx: 0.16, sy: 0.42, rotZ: -0.1, rotX: -0.42 },
    { x: -0.12, y: 0.4, z: -0.28, sx: 0.15, sy: 0.36, rotZ: 0.16, rotX: 0.45 },
  ];

  for (const shard of shards) {
    const crystal = new Mesh(new OctahedronGeometry(1, 0), materials.crystal);
    crystal.position.set(shard.x, shard.y, shard.z);
    crystal.rotation.set(shard.rotX, 0, shard.rotZ);
    crystal.scale.set(shard.sx, shard.sy, shard.sx);
    crystal.castShadow = true;
    group.add(crystal);
  }

  // A small ridge of snow anchors the crystals to the stone.
  const snowMaterial = new MeshStandardMaterial({
    color: PALETTE.snowLight,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.22,
  });
  const snow = new Mesh(new CylinderGeometry(0.38, 0.62, 0.24, 8), snowMaterial);
  snow.position.y = 0.08;
  snow.castShadow = true;
  snow.receiveShadow = true;
  group.add(snow);

  return group;
}

function buildFallbackWaystone(materials: WorldMaterials): Group {
  const group = new Group();

  const stoneMaterial = new MeshStandardMaterial({
    color: PALETTE.stoneMid,
    map: materials.stone.map,
    bumpMap: materials.stone.bumpMap,
    bumpScale: materials.stone.bumpScale,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });
  const snowMaterial = new MeshStandardMaterial({
    color: PALETTE.snowLight,
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.22,
  });

  const monolith = new Mesh(new CylinderGeometry(0.28, 0.56, 2.5, 5, 1), stoneMaterial);
  monolith.position.y = 1.25;
  monolith.rotation.y = 0.3;
  monolith.castShadow = true;
  monolith.receiveShadow = true;
  group.add(monolith);

  const cap = new Mesh(new CylinderGeometry(0.1, 0.31, 0.34, 5, 1), snowMaterial);
  cap.position.y = 2.64;
  cap.rotation.y = 0.3;
  cap.castShadow = true;
  group.add(cap);

  // Original angular glyph strokes on the camera-facing side.
  const glyphs: Array<[number, number, number, number, number]> = [
    [0, 1.72, 0.16, 0.055, -0.35],
    [0.12, 1.52, 0.05, 0.4, 0.62],
    [-0.07, 1.24, 0.18, 0.055, 0.3],
    [0.01, 1.02, 0.03, 0.24, -0.5],
  ];
  for (const [x, y, width, height, rotZ] of glyphs) {
    const rune = new Mesh(new BoxGeometry(width, height, 0.035), materials.runeGlow);
    rune.position.set(x, y, 0.34 + (y - 1.2) * 0.09);
    rune.rotation.z = rotZ;
    group.add(rune);
  }

  return group;
}

export { GATE, LEFT_ARCH, RIGHT_ARCH };
