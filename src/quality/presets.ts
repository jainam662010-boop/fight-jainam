/**
 * Quality presets deliberately change density, resolution, and shadow cost
 * only. Geometry that defines the silhouette, the camera pose, palette,
 * lighting direction, and fog stay consistent across all three tiers.
 */

export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualityPreset {
  readonly level: QualityLevel;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  /** Upper bound applied to window.devicePixelRatio. */
  readonly pixelRatioCap: number;
  readonly shadows: {
    readonly enabled: boolean;
    readonly mapSize: number;
  };
  /** Fraction of the authored snow particle count drawn. */
  readonly snowParticles: number;
  readonly mistSprites: number;
  readonly cloudSprites: number;
  /** Instances drawn from the shared perimeter rock banks. */
  readonly perimeterRocks: number;
  readonly envIntensity: number;
  readonly iceEnvIntensity: number;
  readonly anisotropyCap: number;
  readonly detailTier: 0 | 1 | 2;
  readonly iceGlints: number;
  readonly fogNear: number;
  readonly fogFar: number;
}

export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'medium', 'high'];

export const QUALITY_PRESETS: Readonly<Record<QualityLevel, QualityPreset>> = {
  low: {
    level: 'low',
    label: 'Low',
    shortLabel: 'Low',
    description: '1× DPR · no shadow maps · light fog and snow',
    pixelRatioCap: 1,
    shadows: { enabled: false, mapSize: 512 },
    snowParticles: 110,
    mistSprites: 4,
    cloudSprites: 2,
    perimeterRocks: 21,
    envIntensity: 0.2,
    iceEnvIntensity: 0.12,
    anisotropyCap: 2,
    detailTier: 0,
    iceGlints: 1,
    fogNear: 24,
    fogFar: 145,
  },
  medium: {
    level: 'medium',
    label: 'Medium',
    shortLabel: 'Med',
    description: '1.5× DPR · 1024 shadows · balanced atmosphere',
    pixelRatioCap: 1.5,
    shadows: { enabled: true, mapSize: 1024 },
    snowParticles: 240,
    mistSprites: 8,
    cloudSprites: 3,
    perimeterRocks: 31,
    envIntensity: 0.24,
    iceEnvIntensity: 0.16,
    anisotropyCap: 4,
    detailTier: 1,
    iceGlints: 1,
    fogNear: 26,
    fogFar: 160,
  },
  high: {
    level: 'high',
    label: 'High',
    shortLabel: 'High',
    description: '2× DPR · 2048 shadows · full cinematic depth',
    pixelRatioCap: 2,
    shadows: { enabled: true, mapSize: 2048 },
    snowParticles: 420,
    mistSprites: 12,
    cloudSprites: 4,
    perimeterRocks: 40,
    envIntensity: 0.28,
    iceEnvIntensity: 0.2,
    anisotropyCap: 8,
    detailTier: 2,
    iceGlints: 2,
    fogNear: 30,
    fogFar: 180,
  },
};

export function isQualityLevel(value: unknown): value is QualityLevel {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function getQualityPreset(level: QualityLevel): QualityPreset {
  return QUALITY_PRESETS[level];
}
