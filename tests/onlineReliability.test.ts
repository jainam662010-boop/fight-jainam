import { describe, expect, it } from 'vitest';
import {
  getQuickMatchSlotId,
  HEARTBEAT_TIMEOUT_MS,
  HeartbeatMonitor,
  nextQuickMatchSlot,
  parseSyncedMapId,
  QUICKMATCH_SLOTS,
  RematchCoordinator,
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

describe('onlineReliability - O5 rematch coordinator', () => {
  it('only signals ready after both players accept and resets cleanly', () => {
    const rematch = new RematchCoordinator();
    expect(rematch.acceptLocal()).toBe(false);
    expect(rematch.isReady()).toBe(false);
    expect(rematch.acceptRemote()).toBe(true);
    rematch.reset();
    expect(rematch.isReady()).toBe(false);
  });
});

describe('onlineReliability - O6 heartbeat monitor', () => {
  it('computes RTT on pong and times out after >6s of silence', () => {
    const hb = new HeartbeatMonitor();
    hb.start(1000);
    expect(hb.isTimedOut(1000 + HEARTBEAT_TIMEOUT_MS)).toBe(false);
    expect(hb.isTimedOut(1000 + HEARTBEAT_TIMEOUT_MS + 1)).toBe(true);

    expect(hb.recordPong(2000, 2064)).toBe(64);
    expect(hb.rttMs).toBe(64);
    expect(hb.isTimedOut(2064 + 3000)).toBe(false);
    hb.recordMessage(6000);
    expect(hb.isTimedOut(6000 + HEARTBEAT_TIMEOUT_MS)).toBe(false);
  });
});
