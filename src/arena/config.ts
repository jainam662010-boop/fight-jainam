/**
 * Single source of truth for arena dimensions and the two reserved spawn
 * points. Future gameplay systems should import these values instead of
 * duplicating numbers in world or render code.
 */

export interface ArenaVector3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ArenaSpawnPoint {
  readonly id: 'p1' | 'p2';
  readonly label: string;
  readonly position: ArenaVector3;
  /** Unit direction on the XZ plane the character should face at spawn. */
  readonly facing: Readonly<{ x: number; z: number }>;
}

export interface ArenaDefinition {
  readonly id: string;
  readonly title: string;
  readonly landmark: string;
  readonly center: ArenaVector3;
  readonly ice: {
    readonly radiusX: number;
    readonly radiusZ: number;
    readonly edgeJitter: number;
    readonly thickness: number;
    readonly topY: number;
  };
  readonly bounds: {
    readonly shape: 'ellipse';
    readonly halfWidth: number;
    readonly halfDepth: number;
  };
  /** Kept free of props and clutter so two combatants read clearly. */
  readonly centerClearRadius: number;
  readonly spawnPoints: readonly [ArenaSpawnPoint, ArenaSpawnPoint];
}

export const ARENA: ArenaDefinition = {
  id: 'frostspire-pass',
  title: 'Frostspire Pass',
  landmark: 'The Sundered Gate',
  center: { x: 0, y: 0, z: 0 },
  ice: {
    radiusX: 21.4,
    radiusZ: 14.2,
    edgeJitter: 0.55,
    thickness: 0.42,
    topY: 0.04,
  },
  bounds: {
    shape: 'ellipse',
    halfWidth: 14.2,
    halfDepth: 9.2,
  },
  centerClearRadius: 5.5,
  spawnPoints: [
    {
      id: 'p1',
      label: 'West spawn',
      position: { x: -7.2, y: 0.04, z: 0.4 },
      facing: { x: 1, z: 0 },
    },
    {
      id: 'p2',
      label: 'East spawn',
      position: { x: 7.2, y: 0.04, z: 0.4 },
      facing: { x: -1, z: 0 },
    },
  ],
};

/** Pure helper shared by future simulation code and tests. */
export function isInsideArena(
  x: number,
  z: number,
  bounds: ArenaDefinition['bounds'] = ARENA.bounds,
): boolean {
  const nx = x / bounds.halfWidth;
  const nz = z / bounds.halfDepth;
  return nx * nx + nz * nz <= 1;
}
