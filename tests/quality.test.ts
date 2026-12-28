import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../src/quality/presets';
import { chooseInitialQuality, QualityController, QUALITY_STORAGE_KEY } from '../src/quality/QualityController';

describe('quality presets and controller', () => {
  it('keeps monotonic cost progression across low, medium, and high', () => {
    expect(QUALITY_PRESETS.low.pixelRatioCap).toBeLessThanOrEqual(QUALITY_PRESETS.medium.pixelRatioCap);
    expect(QUALITY_PRESETS.medium.pixelRatioCap).toBeLessThanOrEqual(QUALITY_PRESETS.high.pixelRatioCap);
    expect(QUALITY_PRESETS.low.snowParticles).toBeLessThan(QUALITY_PRESETS.medium.snowParticles);
    expect(QUALITY_PRESETS.medium.snowParticles).toBeLessThan(QUALITY_PRESETS.high.snowParticles);
    expect(QUALITY_PRESETS.low.shadows.enabled).toBe(false);
    expect(QUALITY_PRESETS.high.shadows.mapSize).toBeGreaterThan(QUALITY_PRESETS.medium.shadows.mapSize);
  });

  it('selects conservative defaults for phones and save-data browsers', () => {
    expect(chooseInitialQuality({ coarsePointer: true, hardwareConcurrency: 4, deviceMemory: 4 })).toBe('low');
    expect(chooseInitialQuality({ coarsePointer: true, hardwareConcurrency: 8, deviceMemory: 8 })).toBe('medium');
    expect(chooseInitialQuality({ coarsePointer: false, saveData: true, hardwareConcurrency: 16 })).toBe('low');
    expect(chooseInitialQuality({ coarsePointer: false, hardwareConcurrency: 8, deviceMemory: 8 })).toBe('high');
  });

  it('persists quality selections and notifies subscribers', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    const controller = new QualityController(storage, { coarsePointer: false, hardwareConcurrency: 8, deviceMemory: 8 });
    const seen: string[] = [];
    controller.subscribe((preset) => seen.push(preset.level));

    controller.set('low');
    expect(controller.current).toBe('low');
    expect(map.get(QUALITY_STORAGE_KEY)).toBe('low');
    expect(seen).toEqual(['low']);
  });
});

