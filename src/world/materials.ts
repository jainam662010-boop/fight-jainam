import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PointsMaterial,
  SpriteMaterial,
  type CanvasTexture,
} from 'three';
import { PALETTE } from './palette';
import {
  createContactShadowTexture,
  createGlintTexture,
  createIceTextures,
  createMistTexture,
  createSkyTexture,
  createSnowflakeTexture,
  createStoneTexture,
  type IceTextureSet,
} from './textures';

export interface WorldMaterials {
  sky: MeshBasicMaterial;
  ice: MeshPhysicalMaterial;
  iceEdge: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  snow: MeshStandardMaterial;
  backdrop: MeshStandardMaterial;
  crystal: MeshStandardMaterial;
  runeGlow: MeshBasicMaterial;
  contactShadow: MeshBasicMaterial;
  iceGlint: MeshBasicMaterial;
  mist: SpriteMaterial;
  snowParticles: PointsMaterial;
}

export interface WorldTextureSet {
  sky: CanvasTexture;
  ice: IceTextureSet;
  stone: CanvasTexture;
  mist: CanvasTexture;
  snowflake: CanvasTexture;
  glint: CanvasTexture;
  contactShadow: CanvasTexture;
}

export function createWorldTextures(): WorldTextureSet {
  return {
    sky: createSkyTexture(),
    ice: createIceTextures(),
    stone: createStoneTexture(),
    mist: createMistTexture(),
    snowflake: createSnowflakeTexture(),
    glint: createGlintTexture(),
    contactShadow: createContactShadowTexture(),
  };
}

/**
 * One shared material per surface family. Near and far geometry reuse these
 * exact material instances; variation comes from vertex colors and geometry.
 */
export function createWorldMaterials(textures: WorldTextureSet): WorldMaterials {
  const stone = new MeshStandardMaterial({
    name: 'WeatheredSlate',
    color: new Color('#a8b5c4'),
    map: textures.stone,
    bumpMap: textures.stone,
    bumpScale: 0.055,
    roughness: 0.88,
    metalness: 0.03,
    vertexColors: true,
    envMapIntensity: 0.25,
  });

  const snow = new MeshStandardMaterial({
    name: 'WindblownSnow',
    color: new Color('#d5dce1'),
    bumpMap: textures.stone,
    bumpScale: 0.022,
    roughness: 0.94,
    metalness: 0,
    vertexColors: true,
    envMapIntensity: 0.08,
  });

  const backdrop = new MeshStandardMaterial({
    name: 'DistantSlate',
    color: new Color('#71808b'),
    roughness: 0.98,
    metalness: 0,
    vertexColors: true,
    envMapIntensity: 0.08,
  });

  const ice = new MeshPhysicalMaterial({
    name: 'PaleBlueIce',
    color: new Color('#e4f3fc'),
    map: textures.ice.map,
    roughnessMap: textures.ice.roughnessMap,
    roughness: 0.62,
    bumpMap: textures.ice.bumpMap,
    bumpScale: 0.072,
    metalness: 0.04,
    ior: 1.31,
    clearcoat: 0.16,
    clearcoatRoughness: 0.68,
    sheen: 0.08,
    sheenColor: new Color('#a6e5ff'),
    sheenRoughness: 0.72,
    envMapIntensity: 0.2,
  });

  const iceEdge = new MeshStandardMaterial({
    name: 'IceShelfEdge',
    color: new Color('#7cabc6'),
    roughness: 0.62,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });

  const crystal = new MeshStandardMaterial({
    name: 'RimeCrystal',
    color: new Color(PALETTE.crystalLight),
    roughness: 0.16,
    metalness: 0.12,
    emissive: new Color('#1d5f7e'),
    emissiveIntensity: 0.55,
    flatShading: true,
    envMapIntensity: 1.25,
  });

  const runeGlow = new MeshBasicMaterial({
    name: 'WaystoneRuneGlow',
    color: new Color(PALETTE.runeGlow),
    toneMapped: false,
  });

  const sky = new MeshBasicMaterial({
    name: 'WinterSky',
    map: textures.sky,
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });

  const contactShadow = new MeshBasicMaterial({
    name: 'ContactShadow',
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    color: new Color('#06131f'),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: false,
  });

  const iceGlint = new MeshBasicMaterial({
    name: 'IceGlint',
    map: textures.glint,
    transparent: true,
    opacity: 0.24,
    blending: AdditiveBlending,
    depthWrite: false,
    color: new Color('#d4f0ff'),
    toneMapped: false,
  });

  const mist = new SpriteMaterial({
    name: 'DriftingMist',
    map: textures.mist,
    color: new Color('#dcecf8'),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    fog: true,
  });

  const snowParticles = new PointsMaterial({
    name: 'Snowflakes',
    map: textures.snowflake,
    color: new Color('#f4fbff'),
    size: 0.16,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    fog: true,
    toneMapped: false,
  });

  // Flat decals are viewed from above and benefit from double-sided safety
  // under extreme aspect ratios; heavier rock/ice materials stay front-side.
  contactShadow.side = DoubleSide;
  iceGlint.side = DoubleSide;

  return {
    sky,
    ice,
    iceEdge,
    stone,
    snow,
    backdrop,
    crystal,
    runeGlow,
    contactShadow,
    iceGlint,
    mist,
    snowParticles,
  };
}
