import type { MapId } from '../arena/maps';

export const QUICKMATCH_SLOTS = [
  'frostspire-quickmatch-slot-1',
  'frostspire-quickmatch-slot-2',
  'frostspire-quickmatch-slot-3',
  'frostspire-quickmatch-slot-4',
] as const;

/**
 * Returns the next quick-match slot index when the current slot is already in a match,
 * or null once every slot has been tried.
 */
export function nextQuickMatchSlot(currentIndex: number, totalSlots: number = QUICKMATCH_SLOTS.length): number | null {
  const next = currentIndex + 1;
  return next >= 0 && next < totalSlots ? next : null;
}

export function getQuickMatchSlotId(index: number): string {
  return QUICKMATCH_SLOTS[index] ?? QUICKMATCH_SLOTS[0];
}

/** Validates an incoming lobby map selection packet before applying it on the guest. */
export function parseSyncedMapId(value: unknown): MapId | null {
  return value === 'frostspire' || value === 'war-arena' ? value : null;
}

/** Tracks mutual rematch acceptance so host emits an explicit match_reset once both agree. */
export class RematchCoordinator {
  localAccepted = false;
  remoteAccepted = false;

  acceptLocal(): boolean {
    this.localAccepted = true;
    return this.isReady();
  }

  acceptRemote(): boolean {
    this.remoteAccepted = true;
    return this.isReady();
  }

  isReady(): boolean {
    return this.localAccepted && this.remoteAccepted;
  }

  reset(): void {
    this.localAccepted = false;
    this.remoteAccepted = false;
  }
}

export const HEARTBEAT_INTERVAL_MS = 2000;
export const HEARTBEAT_TIMEOUT_MS = 6000;

/** App-level heartbeat tracker to detect silently killed phone tabs. */
export class HeartbeatMonitor {
  lastSeenMs = 0;
  rttMs: number | null = null;
  private readonly timeoutMs: number;

  constructor(timeoutMs: number = HEARTBEAT_TIMEOUT_MS) {
    this.timeoutMs = timeoutMs;
  }

  start(nowMs: number): void {
    this.lastSeenMs = nowMs;
    this.rttMs = null;
  }

  recordMessage(nowMs: number): void {
    this.lastSeenMs = nowMs;
  }

  recordPong(sentAtMs: number, nowMs: number): number | null {
    this.lastSeenMs = nowMs;
    if (!Number.isFinite(sentAtMs) || nowMs < sentAtMs) return this.rttMs;
    this.rttMs = Math.round(nowMs - sentAtMs);
    return this.rttMs;
  }

  isTimedOut(nowMs: number): boolean {
    return this.lastSeenMs > 0 && nowMs - this.lastSeenMs > this.timeoutMs;
  }
}
