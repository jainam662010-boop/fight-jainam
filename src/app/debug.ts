import type { QualityLevel } from '../quality/presets';

export interface OptionCountsDebug {
  mistSprites: number;
  cloudSprites: number;
  snowflakes: number;
  rocks: number;
  detailTier: number;
  shadows: boolean;
  shadowMapSize: number;
  iceGlints: number;
}

export interface ArenaDebugState {
  ready: boolean;
  quality: QualityLevel;
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  points: number;
  pixelRatio: number;
  viewport: { width: number; height: number; devicePixelRatio: number };
  camera: {
    x: number;
    y: number;
    z: number;
    targetX: number;
    targetY: number;
    targetZ: number;
    fov: number;
    aspect: number;
  };
  cameraMode: 'behind' | 'side';
  glRenderer: string;
  glVendor: string;
  glVersion: string;
  antialias: boolean;
  reducedMotion: boolean;
  baseUrl: string;
  glbRequested: number;
  glbLoaded: string[];
  glbFailed: string[];
  options: OptionCountsDebug;
  framesRendered: number;
  renderer: { geometries: number; textures: number; programs: number };
  characters: { p1Loaded: boolean; p2Loaded: boolean; bothReady: boolean };
  matchResetCount: number;
  userAgent: string;
}

declare global {
  interface Window {
    __arenaDebug?: ArenaDebugState;
  }
}

export function createDebugState(initial: {
  quality: QualityLevel;
  antialias: boolean;
  reducedMotion: boolean;
  baseUrl: string;
  glbRequested: number;
  glbLoaded: string[];
  glbFailed: string[];
  glRenderer: string;
  glVendor: string;
  glVersion: string;
}): ArenaDebugState {
  return {
    ready: false,
    quality: initial.quality,
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    points: 0,
    pixelRatio: 1,
    viewport: { width: 0, height: 0, devicePixelRatio: 1 },
    camera: { x: 0, y: 0, z: 0, targetX: 0, targetY: 0, targetZ: 0, fov: 0, aspect: 0 },
    cameraMode: 'side',
    glRenderer: initial.glRenderer,
    glVendor: initial.glVendor,
    glVersion: initial.glVersion,
    antialias: initial.antialias,
    reducedMotion: initial.reducedMotion,
    baseUrl: initial.baseUrl,
    glbRequested: initial.glbRequested,
    glbLoaded: initial.glbLoaded,
    glbFailed: initial.glbFailed,
    options: {
      mistSprites: 0,
      cloudSprites: 0,
      snowflakes: 0,
      rocks: 0,
      detailTier: 0,
      shadows: false,
      shadowMapSize: 0,
      iceGlints: 0,
    },
    framesRendered: 0,
    renderer: { geometries: 0, textures: 0, programs: 0 },
    characters: { p1Loaded: false, p2Loaded: false, bothReady: false },
    matchResetCount: 0,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  };
}
