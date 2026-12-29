import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  PointLight,
  Quaternion,
  RingGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from 'three';
import { ARENA } from '../arena/config';
import type { WorldMaterials } from './materials';
import { snowHeightAt } from './SnowField';

interface FrostFlame {
  readonly mesh: Mesh;
  readonly core: Mesh;
  readonly light: PointLight | null;
  readonly baseY: number;
  readonly phase: number;
}

interface BannerCloth {
  readonly mesh: Mesh;
  readonly baseZ: number;
  readonly phase: number;
}

export interface FrostspireDetails {
  readonly group: Group;
  update(time: number): void;
  setShadowsEnabled(enabled: boolean): void;
  dispose(): void;
}

function createFrostRuneTexture(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(130, 224, 255, 0.55)';
  ctx.shadowColor = '#66d6ff';
  ctx.shadowBlur = 10;

  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 232, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 214, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 128, 0, Math.PI * 2);
  ctx.stroke();

  // Compass ticks & angular glyphs
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const inner = i % 4 === 0 ? 112 : 196;
    const outer = i % 4 === 0 ? 240 : 214;
    ctx.lineWidth = i % 4 === 0 ? 3.5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();

    if (i % 2 === 1) {
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 223, cy + Math.sin(a) * 223);
      ctx.rotate(a + Math.PI / 2);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-5, -4);
      ctx.lineTo(0, 5);
      ctx.lineTo(5, -4);
      ctx.stroke();
      ctx.restore();
    }
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Extra monumental details for Frostspire Pass: a glowing frost-rune fighting
 * ring on the ice, ancient stone braziers with flickering cold cyan flames,
 * and tall rime crystal spires flanking the perimeter.
 */
export function buildFrostspireDetails(materials: WorldMaterials): FrostspireDetails {
  const group = new Group();
  group.name = 'frostspire-details';

  const ownedGeometries: Array<{ dispose(): void }> = [];
  const ownedMaterials: Array<{ dispose(): void }> = [];
  const ownedTextures: Array<{ dispose(): void }> = [];
  const flames: FrostFlame[] = [];
  const banners: BannerCloth[] = [];

  // 1. Subtle inlaid rune ring marking the playable center circle
  const runeTex = createFrostRuneTexture();
  ownedTextures.push(runeTex);
  const runeGeo = new PlaneGeometry(13.2, 13.2);
  runeGeo.rotateX(-Math.PI / 2);
  ownedGeometries.push(runeGeo);
  const runeMat = new MeshBasicMaterial({
    map: runeTex,
    transparent: true,
    opacity: 0.42,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  ownedMaterials.push(runeMat);
  const runeDisc = new Mesh(runeGeo, runeMat);
  runeDisc.position.y = ARENA.ice.topY + 0.018;
  runeDisc.renderOrder = 2;
  group.add(runeDisc);

  // Subtle bronze/iron ring border around the rune ring
  const trimGeo = new RingGeometry(6.18, 6.32, 64);
  trimGeo.rotateX(-Math.PI / 2);
  ownedGeometries.push(trimGeo);
  const trimMat = new MeshStandardMaterial({
    color: new Color('#365269'),
    roughness: 0.45,
    metalness: 0.6,
    transparent: true,
    opacity: 0.55,
  });
  ownedMaterials.push(trimMat);
  const trimRing = new Mesh(trimGeo, trimMat);
  trimRing.position.y = ARENA.ice.topY + 0.012;
  group.add(trimRing);

  // 2. Ancient stone frost-braziers flanking the arena perimeter
  const baseGeo = new CylinderGeometry(0.46, 0.68, 1.3, 6);
  const collarGeo = new TorusGeometry(0.56, 0.075, 8, 16);
  const bowlGeo = new CylinderGeometry(0.62, 0.34, 0.44, 8);
  const flameGeo = new ConeGeometry(0.42, 0.92, 7);
  const coreGeo = new ConeGeometry(0.22, 0.58, 7);
  ownedGeometries.push(baseGeo, collarGeo, bowlGeo, flameGeo, coreGeo);

  const ironMat = new MeshStandardMaterial({
    color: new Color('#212a36'),
    roughness: 0.48,
    metalness: 0.85,
  });
  const brazierStoneMat = new MeshStandardMaterial({
    color: new Color('#7e8fa3'),
    map: materials.stone.map,
    bumpMap: materials.stone.bumpMap,
    bumpScale: 0.04,
    roughness: 0.9,
    metalness: 0.04,
  });
  // Warm ember-gold fire braziers for cinematic cold-ice vs warm-fire contrast
  const flameMat = new MeshBasicMaterial({
    color: new Color('#ff8b2c'),
    transparent: true,
    opacity: 0.88,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const coreMat = new MeshBasicMaterial({
    color: new Color('#ffe89e'),
    toneMapped: false,
  });
  ownedMaterials.push(ironMat, brazierStoneMat, flameMat, coreMat);

  const brazierPositions: Array<{ x: number; z: number; light: boolean }> = [
    { x: -11.6, z: -8.6, light: true },
    { x: 11.4, z: -8.8, light: true },
    { x: -10.8, z: 5.4, light: false },
    { x: 10.8, z: 5.5, light: false },
  ];

  brazierPositions.forEach((pos, idx) => {
    const g = new Group();
    const y = Math.max(ARENA.ice.topY, snowHeightAt(pos.x, pos.z) - 0.08);
    g.position.set(pos.x, y, pos.z);

    const base = new Mesh(baseGeo, brazierStoneMat);
    base.position.y = 0.65;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const bowl = new Mesh(bowlGeo, ironMat);
    bowl.position.y = 1.48;
    bowl.castShadow = true;
    g.add(bowl);

    const collar = new Mesh(collarGeo, ironMat);
    collar.position.y = 1.7;
    collar.rotation.x = Math.PI / 2;
    g.add(collar);

    const flame = new Mesh(flameGeo, flameMat);
    flame.position.y = 2.08;
    g.add(flame);

    const core = new Mesh(coreGeo, coreMat);
    core.position.y = 1.94;
    g.add(core);

    let light: PointLight | null = null;
    if (pos.light) {
      light = new PointLight('#ff9944', 3.4, 16, 1.7);
      light.position.set(0, 2.45, 0);
      g.add(light);
    }

    flames.push({ mesh: flame, core, light, baseY: 2.08, phase: idx * 1.4 });
    group.add(g);
  });

  // 3. Tall rime crystal clusters framing the distant flanks
  const shardGeo = new OctahedronGeometry(1, 0);
  ownedGeometries.push(shardGeo);

  const clusters: Array<{ x: number; z: number; scale: number; rotY: number }> = [
    { x: -16.8, z: -13.4, scale: 1.5, rotY: 0.3 },
    { x: 17.6, z: -13.0, scale: 1.6, rotY: -0.5 },
    { x: -20.5, z: -4.8, scale: 1.35, rotY: 0.8 },
    { x: 20.2, z: -5.4, scale: 1.4, rotY: -0.9 },
  ];

  clusters.forEach((c) => {
    const cg = new Group();
    cg.position.set(c.x, Math.max(ARENA.ice.topY, snowHeightAt(c.x, c.z) - 0.12), c.z);
    cg.rotation.y = c.rotY;
    cg.scale.setScalar(c.scale);

    const defs: Array<[number, number, number, number, number, number]> = [
      [0, 1.15, 0, 0.34, 1.55, 0.08],
      [0.45, 0.72, 0.12, 0.24, 0.96, -0.34],
      [-0.42, 0.65, -0.1, 0.22, 0.88, 0.4],
    ];
    defs.forEach(([x, y, z, sx, sy, rz]) => {
      const m = new Mesh(shardGeo, materials.crystal);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sx);
      m.rotation.z = rz;
      m.castShadow = true;
      cg.add(m);
    });
    group.add(cg);
  });

  // 4. Wind-swept iron war-banners framing the flanks (outside fighting area)
  const poleGeo = new CylinderGeometry(0.055, 0.08, 4.9, 6);
  const crossGeo = new CylinderGeometry(0.04, 0.04, 1.15, 6);
  const clothGeo = new PlaneGeometry(0.86, 2.6, 1, 6);
  ownedGeometries.push(poleGeo, crossGeo, clothGeo);

  const bannerMat = new MeshStandardMaterial({
    color: new Color('#1b3654'),
    emissive: new Color('#0c2138'),
    emissiveIntensity: 0.25,
    roughness: 0.86,
    metalness: 0.08,
    side: DoubleSide,
  });
  const snowCapMat = new MeshStandardMaterial({
    color: new Color('#e3f0fb'),
    roughness: 0.92,
    metalness: 0.02,
  });
  ownedMaterials.push(bannerMat, snowCapMat);

  const bannerSpots = [
    { x: -13.6, z: -6.2, rotY: 0.42 },
    { x: 13.6, z: -6.2, rotY: -0.42 },
    { x: -13.2, z: 3.8, rotY: 0.72 },
    { x: 13.2, z: 3.8, rotY: -0.72 },
  ];
  bannerSpots.forEach((spot, idx) => {
    const bg = new Group();
    bg.position.set(spot.x, Math.max(ARENA.ice.topY, snowHeightAt(spot.x, spot.z) - 0.1), spot.z);
    bg.rotation.y = spot.rotY;

    const pole = new Mesh(poleGeo, ironMat);
    pole.position.y = 2.45;
    pole.castShadow = true;
    bg.add(pole);

    const cross = new Mesh(crossGeo, ironMat);
    cross.rotation.z = Math.PI / 2;
    cross.position.set(0, 4.55, 0);
    bg.add(cross);

    const cloth = new Mesh(clothGeo, bannerMat);
    cloth.position.set(0, 3.22, 0.05);
    cloth.castShadow = true;
    bg.add(cloth);
    banners.push({ mesh: cloth, baseZ: 0.05, phase: idx * 1.3 });
    group.add(bg);
  });

  // 5. Instanced perimeter rubble stones & frost chips (single draw call, clear fighting circle)
  const rubbleCount = 28;
  const rubbleGeo = new DodecahedronGeometry(0.45, 0);
  ownedGeometries.push(rubbleGeo);
  const rubbleMesh = new InstancedMesh(rubbleGeo, brazierStoneMat, rubbleCount);
  rubbleMesh.name = 'frostspire-perimeter-rubble';
  rubbleMesh.receiveShadow = true;
  const rMat = new Matrix4();
  const rQuat = new Quaternion();
  const rPos = new Vector3();
  const rScale = new Vector3();
  const rUp = new Vector3(0, 1, 0);
  for (let i = 0; i < rubbleCount; i += 1) {
    const a = (i / rubbleCount) * Math.PI * 2 + (i % 3) * 0.11;
    const rad = 11.4 + ((i * 7) % 5) * 0.95;
    const rx = Math.cos(a) * rad;
    const rz = Math.sin(a) * rad;
    const ry = Math.max(ARENA.ice.topY, snowHeightAt(rx, rz)) - 0.08;
    const s = 0.55 + ((i * 13) % 7) * 0.14;
    rQuat.setFromAxisAngle(rUp, i * 1.1);
    rPos.set(rx, ry, rz);
    rScale.set(s * 1.2, s * 0.65, s * 0.95);
    rMat.compose(rPos, rQuat, rScale);
    rubbleMesh.setMatrixAt(i, rMat);
  }
  rubbleMesh.instanceMatrix.needsUpdate = true;
  group.add(rubbleMesh);

  return {
    group,
    update(time: number): void {
      runeMat.opacity = 0.36 + Math.sin(time * 1.4) * 0.08;
      for (const f of flames) {
        const flicker = Math.sin(time * 6.5 + f.phase) * 0.08 + Math.sin(time * 11.3 + f.phase * 1.7) * 0.04;
        f.mesh.scale.set(1 + flicker * 0.5, 1 + flicker * 1.4, 1 + flicker * 0.5);
        f.mesh.position.y = f.baseY + flicker * 0.18;
        f.core.scale.set(1 + flicker * 0.4, 1 + flicker * 1.1, 1 + flicker * 0.4);
        if (f.light) f.light.intensity = 3.4 + flicker * 5.2;
      }
      for (const b of banners) {
        const sway = Math.sin(time * 2.2 + b.phase) * 0.14 + Math.sin(time * 4.1 + b.phase * 1.3) * 0.05;
        b.mesh.rotation.x = 0.12 + sway;
        b.mesh.rotation.y = sway * 0.45;
        b.mesh.position.z = b.baseZ + sway * 0.15;
      }
    },
    setShadowsEnabled(enabled: boolean): void {
      for (const f of flames) {
        if (f.light) f.light.visible = enabled;
      }
    },
    dispose(): void {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    },
  };
}

