import { describe, expect, it } from 'vitest';
import {
  getQuickMatchSlotId,
  nextQuickMatchSlot,
  parseSyncedMapId,
  QUICKMATCH_SLOTS,
} from '../src/core/onlineReliability';

describe('onlineReliability - O3 quickMatch slot rotation', () => {
  it('rotates through all quick-match slots when earlier slots are busy', () => {
    expect(QUICKMATCH_SLOTS.length).toBeGreaterThanOrEqual(4);
    expect(getQuickMatchSlotId(0)).toBe('frostspire-quickmatch-slot-1');
    expect(nextQuickMatchSlot(0)).toBe(1);
    expect(nextQuickMatchSlot(1)).toBe(2);
    expect(nextQuickMatchSlot(2)).toBe(3);
    expect(nextQuickMatchSlot(3)).toBeNull();
  });

  it('returns null when out of slots', () => {
    expect(nextQuickMatchSlot(QUICKMATCH_SLOTS.length)).toBeNull();
  });
});

describe('onlineReliability - O4 lobby mapId sync', () => {
  it('accepts valid arena ids and rejects unknown values', () => {
    expect(parseSyncedMapId('frostspire')).toBe('frostspire');
    expect(parseSyncedMapId('war-arena')).toBe('war-arena');
    expect(parseSyncedMapId('unknown')).toBeNull();
    expect(parseSyncedMapId(null)).toBeNull();
  });
});
