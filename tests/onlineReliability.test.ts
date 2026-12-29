import { describe, expect, it } from 'vitest';
import { getQuickMatchSlotId, nextQuickMatchSlot, QUICKMATCH_SLOTS } from '../src/core/onlineReliability';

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
