/**
 * Authored GLB slots. Paths are relative to `public/`; resolve them with
 * resolveAssetUrl() so repository-subpath deployments keep working.
 *
 * Every slot has a procedural fallback, so replacing a placeholder GLB with
 * an original Blender export never blocks the arena from rendering.
 */
export const GLB_SLOTS = [
  {
    id: 'waystone',
    path: 'assets/models/ruins/waystone.glb',
    label: 'Rune-carved waystone',
    purpose: 'Perimeter landmark placed at two sanctioned points outside the bounds.',
    fallback: 'Procedural tapered monolith with a soft emissive rune strip.',
    replaceWith: 'An original Blender waystone export (Y-up, metres, origin at base, front faces +Z).',
  },
  {
    id: 'gateFinial',
    path: 'assets/models/ruins/gate-finial.glb',
    label: 'Sundered Gate finial',
    purpose: 'Crown ornament resting on the highest surviving block of the central gate.',
    fallback: 'Procedural cluster of low-poly rime crystals.',
    replaceWith: 'An original Blender finial or heraldic ornament export (Y-up, metres, origin at base).',
  },
] as const;

export type GlbSlot = (typeof GLB_SLOTS)[number];
export type GlbSlotId = GlbSlot['id'];

export const GLB_SLOT_IDS: readonly GlbSlotId[] = GLB_SLOTS.map((slot) => slot.id);

export function getGlbSlot(id: GlbSlotId): GlbSlot {
  const slot = GLB_SLOTS.find((candidate) => candidate.id === id);
  if (!slot) throw new Error(`Unknown GLB slot: ${id}`);
  return slot;
}

export function isGlbSlotId(value: unknown): value is GlbSlotId {
  return typeof value === 'string' && GLB_SLOTS.some((slot) => slot.id === value);
}
