import {
  isQualityLevel,
  QUALITY_LEVELS,
  QUALITY_PRESETS,
  type QualityLevel,
  type QualityPreset,
} from './presets';

export const QUALITY_STORAGE_KEY = 'frostspire.quality.v1';

export interface DeviceHints {
  readonly coarsePointer: boolean;
  readonly deviceMemory?: number;
  readonly hardwareConcurrency?: number;
  readonly saveData?: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Pick a conservative first-run preset. A stored choice always wins.
 * Coarse-pointer devices start at Low/Medium; desktops start at High when
 * they report enough cores and Medium otherwise.
 */
export function chooseInitialQuality(hints: DeviceHints): QualityLevel {
  if (hints.saveData) return 'low';

  // Start modern phones on Medium (1.5x crisp DPR) so displays don't look blurry;
  // auto-DPR safely scales down only if sustained FPS drops below 20.
  if (hints.coarsePointer) {
    const lowMem = (hints.deviceMemory ?? 6) <= 4;
    return lowMem ? 'low' : 'medium';
  }

  const manyCores = (hints.hardwareConcurrency ?? 4) >= 8;
  const enoughMemory = (hints.deviceMemory ?? 8) >= 8;
  return manyCores && enoughMemory ? 'high' : 'medium';
}

export function readBrowserHints(): DeviceHints {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { coarsePointer: false };
  }

  const navigatorWithHints = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };

  return {
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    deviceMemory: navigatorWithHints.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency,
    saveData: navigatorWithHints.connection?.saveData,
  };
}

export class QualityController {
  private level: QualityLevel;
  private readonly listeners = new Set<(preset: QualityPreset) => void>();

  constructor(
    private readonly storage: StorageLike | null = getSafeLocalStorage(),
    hints: DeviceHints = readBrowserHints(),
  ) {
    const stored = this.readStored();
    this.level = stored ?? chooseInitialQuality(hints);
  }

  get current(): QualityLevel {
    return this.level;
  }

  get preset(): QualityPreset {
    return QUALITY_PRESETS[this.level];
  }

  set(level: QualityLevel): void {
    if (!isQualityLevel(level)) return;
    const changed = level !== this.level;
    this.level = level;
    this.persist(level);
    if (changed) {
      const preset = this.preset;
      this.listeners.forEach((listener) => listener(preset));
    }
  }

  subscribe(listener: (preset: QualityPreset) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private readStored(): QualityLevel | null {
    try {
      const raw = this.storage?.getItem(QUALITY_STORAGE_KEY);
      return isQualityLevel(raw) ? raw : null;
    } catch {
      return null;
    }
  }

  private persist(level: QualityLevel): void {
    try {
      this.storage?.setItem(QUALITY_STORAGE_KEY, level);
    } catch {
      // Private-mode or blocked storage should never break rendering.
    }
  }
}

export { QUALITY_LEVELS };

function getSafeLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
