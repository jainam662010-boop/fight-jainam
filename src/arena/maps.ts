import { ARENA, type ArenaDefinition } from './config';

export type MapId = 'frostspire' | 'war-arena';

export const MAP_IDS: readonly MapId[] = ['frostspire', 'war-arena'];

export const WAR_ARENA: ArenaDefinition = {
  id: 'circular-war-arena',
  title: 'Sundered Sanctum',
  landmark: 'The Arcane Seal',
  center: { x: 0, y: 2.05, z: 0 },
  ice: {
    radiusX: 11.4,
    radiusZ: 11.4,
    edgeJitter: 0,
    thickness: 0.4,
    topY: 2.08,
  },
  bounds: {
    shape: 'ellipse',
    halfWidth: 8.6,
    halfDepth: 8.6,
  },
  centerClearRadius: 4.5,
  spawnPoints: [
    {
      id: 'p1',
      label: 'West champion',
      position: { x: -5.8, y: 2.08, z: 0 },
      facing: { x: 1, z: 0 },
    },
    {
      id: 'p2',
      label: 'East champion',
      position: { x: 5.8, y: 2.08, z: 0 },
      facing: { x: -1, z: 0 },
    },
  ],
};

export const ARENA_MAPS: Readonly<Record<MapId, ArenaDefinition>> = {
  frostspire: ARENA,
  'war-arena': WAR_ARENA,
};

export const MAP_META: Readonly<Record<MapId, { label: string; subtitle: string; keyHint: string }>> = {
  frostspire: {
    label: 'Frostspire Pass',
    subtitle: 'The Sundered Gate',
    keyHint: 'M',
  },
  'war-arena': {
    label: 'Sundered Sanctum',
    subtitle: 'Circular War Arena',
    keyHint: 'M',
  },
};

export function isMapId(value: unknown): value is MapId {
  return value === 'frostspire' || value === 'war-arena';
}

