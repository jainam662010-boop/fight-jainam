import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import type { QualityPreset } from '../quality/presets';

interface FlickerLight {
  readonly light: PointLight;
  readonly base: number;
  readonly phase: number;
}

interface BannerEntry {
  readonly mesh: Mesh;
  readonly phase: number;
}

function makeTex(
  size: number,
  drawFn: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeatX = 1,
  repeatY = 1,
  isSRGB = true,
): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  drawFn(ctx, size);
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isSRGB) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic pseudo-random helper so map textures stay stable across reloads. */
function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createGraniteMaps(repeatX: number, repeatY: number) {
  const rng = seededRng(0x41a2b3 ^ (repeatX * 31 + repeatY));
  const map = makeTex(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#535855';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2600; i += 1) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 1 + rng() * 5;
        const moss = rng() > 0.78;
        ctx.fillStyle = moss
          ? `rgba(58,80,52,${(0.08 + rng() * 0.16).toFixed(3)})`
          : `rgba(${60 + Math.floor(rng() * 50)},${62 + Math.floor(rng() * 48)},${60 + Math.floor(rng() * 44)},0.22)`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(18,20,18,0.75)';
      ctx.lineWidth = 3;
      const rows = 4;
      const rowH = s / rows;
      for (let r = 0; r < rows; r += 1) {
        const y = r * rowH;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
        const offset = (r % 2) * (s / 6);
        for (let c = 0; c <= 3; c += 1) {
          const x = (c * (s / 3) + offset) % s;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + rowH);
          ctx.stroke();
        }
      }
    },
    repeatX,
    repeatY,
    true,
  );

  const bumpMap = makeTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#909090';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1200; i += 1) {
        const v = 96 + Math.floor(rng() * 82);
        ctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
        ctx.fillRect(rng() * s, rng() * s, 2, 2);
      }
      ctx.strokeStyle = '#181818';
      ctx.lineWidth = 4;
      const rows = 4;
      const rowH = s / rows;
      for (let r = 0; r < rows; r += 1) {
        const y = r * rowH;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
      }
    },
    repeatX,
    repeatY,
    false,
  );

  return { map, bumpMap };
}

function createRadialFloorMaps() {
  const rng = seededRng(0x8833aa);
  const drawRings = (ctx: CanvasRenderingContext2D, s: number, color: string, lw: number) => {
    const cx = s / 2;
    const cy = s / 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    const radii = [165, 250, 340, 425, 495].map((v) => (v * s) / 1024);
    radii.forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });
    for (let i = 0; i < radii.length - 1; i += 1) {
      const r0 = radii[i]!;
      const r1 = radii[i + 1]!;
      const segs = 16 + i * 6;
      const offset = (i % 2) * (Math.PI / segs);
      for (let j = 0; j < segs; j += 1) {
        const a = (j / segs) * Math.PI * 2 + offset;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
      }
    }
  };

  const map = makeTex(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#4e5351';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2400; i += 1) {
        const x = rng() * s;
        const y = rng() * s;
        const v = 58 + Math.floor(rng() * 42);
        ctx.fillStyle = rng() > 0.8 ? 'rgba(62,78,54,0.16)' : `rgba(${v},${v + 2},${v + 1},0.2)`;
        ctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
      }
      drawRings(ctx, s, 'rgba(18,20,18,0.75)', 2.5);
    },
    1,
    1,
    true,
  );

  const bumpMap = makeTex(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#909090';
      ctx.fillRect(0, 0, s, s);
      drawRings(ctx, s, '#141414', 4);
    },
    1,
    1,
    false,
  );

  return { map, bumpMap };
}

function createArcaneSealMaps() {
  const rng = seededRng(0x1337c0);
  const drawSeal = (ctx: CanvasRenderingContext2D, s: number, isEmissive: boolean) => {
    const cx = s / 2;
    const cy = s / 2;
    ctx.fillStyle = isEmissive ? '#000000' : '#26292c';
    ctx.fillRect(0, 0, s, s);

    if (!isEmissive) {
      for (let i = 0; i < 1400; i += 1) {
        const v = 34 + Math.floor(rng() * 26);
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 3},0.25)`;
        ctx.fillRect(rng() * s, rng() * s, 2.5, 2.5);
      }
    }

    const grad = ctx.createLinearGradient(cx - s * 0.36, cy - s * 0.36, cx + s * 0.36, cy + s * 0.36);
    grad.addColorStop(0, '#ffd45e');
    grad.addColorStop(0.45, '#ffe89c');
    grad.addColorStop(0.78, '#b6f0e4');
    grad.addColorStop(1, '#68e2ff');

    ctx.save();
    ctx.strokeStyle = grad;
    ctx.fillStyle = grad;
    ctx.shadowColor = '#ffd56a';
    ctx.shadowBlur = isEmissive ? 16 : 6;

    const scale = s / 1024;
    [
      [448, 6],
      [432, 2.5],
      [382, 4],
      [318, 3],
      [196, 3],
      [132, 2],
    ].forEach(([r, w]) => {
      ctx.lineWidth = w! * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r! * scale, 0, Math.PI * 2);
      ctx.stroke();
    });

    const drawTri = (rad: number, lw: number) => {
      ctx.lineWidth = lw * scale;
      ctx.beginPath();
      for (let i = 0; i < 3; i += 1) {
        const a = -Math.PI / 2 + i * ((Math.PI * 2) / 3);
        const x = cx + Math.cos(a) * rad * scale;
        const y = cy + Math.sin(a) * rad * scale;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    };
    drawTri(380, 7);
    drawTri(348, 3);

    for (let i = 0; i < 3; i += 1) {
      const a = -Math.PI / 2 + i * ((Math.PI * 2) / 3);
      const vx = cx + Math.cos(a) * 356 * scale;
      const vy = cy + Math.sin(a) * 356 * scale;
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      ctx.arc(vx, vy, 58 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(vx, vy, 16 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.lineWidth = 3 * scale;
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 408 * scale, cy + Math.sin(a) * 408 * scale);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -14 * scale);
      ctx.lineTo(0, 14 * scale);
      if (i % 3 === 0) {
        ctx.moveTo(-9 * scale, -6 * scale);
        ctx.lineTo(0, -14 * scale);
        ctx.lineTo(9 * scale, -6 * scale);
      } else if (i % 3 === 1) {
        ctx.moveTo(-8 * scale, -10 * scale);
        ctx.lineTo(8 * scale, 4 * scale);
      } else {
        ctx.moveTo(-9 * scale, 0);
        ctx.lineTo(0, -12 * scale);
        ctx.lineTo(9 * scale, 0);
        ctx.lineTo(0, 12 * scale);
        ctx.closePath();
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  };

  return {
    map: makeTex(512, (ctx, s) => drawSeal(ctx, s, false), 1, 1, true),
    emissiveMap: makeTex(512, (ctx, s) => drawSeal(ctx, s, true), 1, 1, true),
  };
}

function createBannerMap(): CanvasTexture {
  return makeTex(
    256,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, 0, s);
      grad.addColorStop(0, '#5a211e');
      grad.addColorStop(0.7, '#3a1614');
      grad.addColorStop(1, '#1f100f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 4) {
        ctx.fillStyle = y % 8 === 0 ? 'rgba(255,220,180,0.05)' : 'rgba(0,0,0,0.18)';
        ctx.fillRect(0, y, s, 2);
      }
      ctx.strokeStyle = '#c29958';
      ctx.lineWidth = 9;
      ctx.strokeRect(14, 14, s - 28, s - 46);
      ctx.beginPath();
      ctx.moveTo(s * 0.24, s * 0.62);
      ctx.lineTo(s * 0.5, s * 0.26);
      ctx.lineTo(s * 0.76, s * 0.62);
      ctx.stroke();
    },
    1,
    1,
    true,
  );
}

/**
 * Map 2: Circular War Arena ("Sundered Sanctum").
 * Clean TypeScript port of `circular_war_arena_3d_viewer.html` with fixed
 * structure, seeded procedural PBR maps, flickering braziers, pulsing arcane
 * seal, banners, chain swags, broken parapets, and quality-scaled embers.
 */
export class WarArenaWorld {
  readonly scene = new Scene();
  private readonly root = new Group();
  private readonly ownedTextures: Texture[] = [];
  private readonly ownedMaterials: Material[] = [];
  private readonly ownedGeometries: BufferGeometry[] = [];
  private readonly flickerLights: FlickerLight[] = [];
  private readonly banners: BannerEntry[] = [];
  private readonly sun: DirectionalLight;
  private readonly sealMaterial: MeshStandardMaterial;
  private readonly runnelMaterial: MeshStandardMaterial;
  private readonly moteGroup: Group;
  private readonly emberPoints: Points;
  private readonly emberBase: Float32Array;
  private readonly emberPhases: Float32Array;
  private readonly emberCount = 220;
  private activeEmbers = 220;
  private readonly baseHeight = 2.05;

  constructor() {
    this.scene.name = 'circular-war-arena';
    this.scene.background = new Color('#4a5468');
    this.scene.fog = new Fog('#535c70', 38, 115);

    this.root.name = 'war-arena-root';
    this.scene.add(this.root);

    // Lighting rig: bright golden-hour / twilight key + strong sky bounce + cool rim so fighters read clearly!
    const hemi = new HemisphereLight('#d6e6ff', '#8a6c54', 0.82);
    this.scene.add(hemi);

    this.sun = new DirectionalLight('#ffe4bc', 1.7);
    this.sun.position.set(16, 28, 18);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -22;
    this.sun.shadow.camera.right = 22;
    this.sun.shadow.camera.top = 22;
    this.sun.shadow.camera.bottom = -22;
    this.sun.shadow.camera.near = 4;
    this.sun.shadow.camera.far = 70;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 3.0;
    this.scene.add(this.sun);

    const rim = new DirectionalLight('#9dc6ff', 0.82);
    rim.position.set(-18, 16, -20);
    this.scene.add(rim);

    // Procedural maps & materials
    const stoneMaps = createGraniteMaps(3, 1);
    const colMaps = createGraniteMaps(1, 2);
    const floorMaps = createRadialFloorMaps();
    const sealMaps = createArcaneSealMaps();
    const bannerMap = createBannerMap();
    this.ownedTextures.push(
      stoneMaps.map,
      stoneMaps.bumpMap,
      colMaps.map,
      colMaps.bumpMap,
      floorMaps.map,
      floorMaps.bumpMap,
      sealMaps.map,
      sealMaps.emissiveMap,
      bannerMap,
    );

    const matStone = new MeshStandardMaterial({
      color: '#cfd4d8',
      map: stoneMaps.map,
      bumpMap: stoneMaps.bumpMap,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.06,
    });
    const matCol = new MeshStandardMaterial({
      color: '#d4d8dc',
      map: colMaps.map,
      bumpMap: colMaps.bumpMap,
      bumpScale: 0.04,
      roughness: 0.8,
      metalness: 0.08,
    });
    const matFloor = new MeshStandardMaterial({
      color: '#dde0dc',
      map: floorMaps.map,
      bumpMap: floorMaps.bumpMap,
      bumpScale: 0.04,
      roughness: 0.8,
      metalness: 0.08,
    });
    const matBronze = new MeshStandardMaterial({
      color: '#b8945e',
      roughness: 0.36,
      metalness: 0.86,
    });
    const matIron = new MeshStandardMaterial({
      color: '#25282e',
      roughness: 0.44,
      metalness: 0.88,
    });
    const matBanner = new MeshStandardMaterial({
      map: bannerMap,
      roughness: 0.9,
      metalness: 0.06,
      side: DoubleSide,
    });
    const matFlame = new MeshBasicMaterial({
      color: '#ffbe55',
      transparent: true,
      opacity: 0.88,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const matFlameCore = new MeshBasicMaterial({ color: '#fff3c4' });
    this.sealMaterial = new MeshStandardMaterial({
      map: sealMaps.map,
      emissive: new Color('#ffcf75'),
      emissiveMap: sealMaps.emissiveMap,
      emissiveIntensity: 1.9,
      roughness: 0.44,
      metalness: 0.25,
    });
    this.runnelMaterial = new MeshStandardMaterial({
      color: '#3c4854',
      emissive: new Color('#7ce6ff'),
      emissiveIntensity: 1.05,
      roughness: 0.35,
      metalness: 0.6,
    });
    this.ownedMaterials.push(
      matStone,
      matCol,
      matFloor,
      matBronze,
      matIron,
      matBanner,
      matFlame,
      matFlameCore,
      this.sealMaterial,
      this.runnelMaterial,
    );

    const add = (
      parent: Group,
      geo: BufferGeometry,
      mat: Material,
      x = 0,
      y = 0,
      z = 0,
      rx = 0,
      ry = 0,
      rz = 0,
    ): Mesh => {
      this.ownedGeometries.push(geo);
      const m = new Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Outer sanctuary ring & radial energy runnels
    const outerR = 17.8;
    add(this.root, new CylinderGeometry(outerR, outerR + 0.35, 0.55, 48), matStone, 0, -0.24, 0);
    add(this.root, new TorusGeometry(outerR - 0.15, 0.16, 8, 56), matBronze, 0, 0.06, 0, Math.PI / 2, 0, 0);

    for (let i = 0; i < 6; i += 1) {
      const rg = new Group();
      rg.rotation.y = (i * Math.PI) / 3 + Math.PI / 6;
      this.root.add(rg);
      add(rg, new BoxGeometry(0.42, 0.08, 6.0), this.runnelMaterial, 0, 0.08, 12.9);
      add(rg, new BoxGeometry(0.66, 0.06, 6.0), matBronze, 0, 0.05, 12.9);
    }

    // Broken perimeter parapet walls & corner alcoves
    for (let s = 0; s < 18; s += 1) {
      const a = (s / 18) * Math.PI * 2;
      const sg = new Group();
      sg.rotation.y = a;
      this.root.add(sg);

      if (s % 3 === 0) {
        add(sg, new BoxGeometry(2.3, 1.55, 1.45), matStone, 0, 0.78, outerR - 0.45);
        add(sg, new BoxGeometry(2.5, 0.22, 1.65), matBronze, 0, 1.58, outerR - 0.45);
        add(sg, new CylinderGeometry(0.76, 0.46, 0.56, 10), matIron, 0, 1.94, outerR - 0.45);
        add(sg, new ConeGeometry(0.54, 0.82, 7), matFlame, 0, 2.52, outerR - 0.45);
        const pl = new PointLight('#ff9b3d', 5.0, 16, 1.5);
        pl.position.set(0, 2.8, outerR - 0.45);
        sg.add(pl);
        this.flickerLights.push({ light: pl, base: 5.0, phase: s * 1.3 });
      } else {
        const h = 0.85 + ((s * 7) % 5) * 0.22;
        const len = 3.6 + (s % 2) * 0.65;
        add(sg, new BoxGeometry(len, h, 0.92), matStone, 0, h * 0.5, outerR - 0.35);
      }

      if (s % 6 === 1) {
        add(sg, new ConeGeometry(0.62, 3.8, 5), matCol, -0.7, 1.75, outerR + 2.2, -0.14, 0.4, 0.19);
        add(sg, new BoxGeometry(1.3, 0.45, 1.3), matStone, -0.7, 0.22, outerR + 2.2);
      }
    }

    // 5 stepped concentric stone dais tiers
    const tiers = 5;
    const stepH = this.baseHeight / tiers;
    for (let i = 0; i < tiers; i += 1) {
      const r = 12.8 - i * 0.62;
      add(this.root, new CylinderGeometry(r, r + 0.05, stepH, 48), matStone, 0, i * stepH + stepH * 0.5, 0);
      add(
        this.root,
        new TorusGeometry(r - 0.02, 0.036, 6, 48),
        matBronze,
        0,
        (i + 1) * stepH - 0.015,
        0,
        Math.PI / 2,
        0,
        0,
      );
    }

    // Radial flagstone deck
    add(this.root, new CylinderGeometry(9.72, 9.84, 0.16, 48), matFloor, 0, this.baseHeight - 0.05, 0);

    // Inner glowing arcane seal + trim rings
    add(this.root, new CylinderGeometry(4.78, 4.78, 0.06, 48), matIron, 0, this.baseHeight - 0.02, 0);
    add(this.root, new CylinderGeometry(4.56, 4.56, 0.08, 48), this.sealMaterial, 0, this.baseHeight + 0.01, 0);
    add(this.root, new TorusGeometry(4.64, 0.15, 10, 56), matBronze, 0, this.baseHeight + 0.06, 0, Math.PI / 2, 0, 0);

    // Orbiting arcane motes above the seal
    this.moteGroup = new Group();
    this.moteGroup.position.set(0, this.baseHeight + 1.15, 0);
    this.root.add(this.moteGroup);
    const moteGeo = new OctahedronGeometry(0.11, 0);
    const moteMat = new MeshBasicMaterial({ color: '#ffe599' });
    this.ownedGeometries.push(moteGeo);
    this.ownedMaterials.push(moteMat);
    for (let m = 0; m < 10; m += 1) {
      const a = (m / 10) * Math.PI * 2;
      const r = 2.6 + (m % 3) * 0.65;
      const mote = new Mesh(moteGeo, moteMat);
      mote.position.set(Math.cos(a) * r, m % 2 === 0 ? 0.25 : -0.15, Math.sin(a) * r);
      this.moteGroup.add(mote);
    }

    // 6 symmetrical pillars with braziers, banners, and chain swags
    const linkGeo = new TorusGeometry(0.125, 0.032, 6, 10);
    this.ownedGeometries.push(linkGeo);
    const pillarTops: Vector3[] = [];
    const colDist = 10.25;

    for (let i = 0; i < 6; i += 1) {
      const angle = (i * Math.PI) / 3;
      const pg = new Group();
      pg.rotation.y = angle;
      this.root.add(pg);

      add(pg, new BoxGeometry(2.55, this.baseHeight + 0.18, 3.1), matStone, 0, this.baseHeight * 0.5 + 0.05, colDist + 1.05);
      add(pg, new BoxGeometry(2.04, 1.76, 2.04), matCol, 0, this.baseHeight + 0.88, colDist);
      add(pg, new BoxGeometry(2.24, 0.24, 2.24), matBronze, 0, this.baseHeight + 0.08, colDist);
      add(pg, new BoxGeometry(2.22, 0.22, 2.22), matBronze, 0, this.baseHeight + 1.7, colDist);

      const colBaseY = this.baseHeight + 1.76;
      add(pg, new CylinderGeometry(0.88, 0.98, 0.26, 16), matCol, 0, colBaseY + 0.13, colDist);
      add(pg, new CylinderGeometry(0.62, 0.74, 5.45, 14), matCol, 0, colBaseY + 3.04, colDist);
      add(pg, new TorusGeometry(0.65, 0.075, 8, 16), matBronze, 0, colBaseY + 5.76, colDist, Math.PI / 2, 0, 0);
      add(pg, new CylinderGeometry(1.02, 0.65, 0.4, 16), matCol, 0, colBaseY + 6.02, colDist);
      add(pg, new BoxGeometry(2.22, 0.34, 2.22), matStone, 0, colBaseY + 6.38, colDist);

      const bY = colBaseY + 6.55;
      add(pg, new CylinderGeometry(1.08, 0.56, 0.74, 12), matIron, 0, bY + 0.37, colDist);
      add(pg, new TorusGeometry(1.06, 0.09, 8, 18), matBronze, 0, bY + 0.74, colDist, Math.PI / 2, 0, 0);
      add(pg, new ConeGeometry(0.76, 1.25, 7), matFlame, 0, bY + 1.32, colDist);
      add(pg, new ConeGeometry(0.38, 0.78, 7), matFlameCore, 0, bY + 1.18, colDist);

      const bl = new PointLight('#ffaa44', 8.5, 22, 1.45);
      bl.position.set(0, bY + 1.65, colDist);
      pg.add(bl);
      this.flickerLights.push({ light: bl, base: 8.5, phase: i * 1.1 });

      pillarTops.push(new Vector3(Math.sin(angle) * colDist, bY + 1.25, Math.cos(angle) * colDist));

      // Hanging crimson banner
      const bannerGeo = new PlaneGeometry(1.12, 2.75, 4, 8);
      this.ownedGeometries.push(bannerGeo);
      const bPos = bannerGeo.getAttribute('position');
      for (let k = 0; k < bPos.count; k += 1) {
        const by = bPos.getY(k);
        const t = (1.375 - by) / 2.75;
        bPos.setZ(k, Math.sin(t * 5.0 + i) * 0.08 * t);
      }
      bannerGeo.computeVertexNormals();
      add(pg, new CylinderGeometry(0.05, 0.05, 1.48, 8), matBronze, 0, colBaseY + 4.95, colDist - 0.72, 0, 0, Math.PI / 2);
      const banner = add(pg, bannerGeo, matBanner, 0, colBaseY + 3.52, colDist - 0.74);
      this.banners.push({ mesh: banner, phase: i * 0.9 });
    }

    // Catenary iron chain swags connecting adjacent pillars (matching sin/cos pillar positions)
    for (let i = 0; i < 6; i += 1) {
      const a1 = (i * Math.PI) / 3;
      const a2 = ((i + 1) * Math.PI) / 3;
      const yTop = this.baseHeight + 1.76 + 6.15;
      const p1 = new Vector3(Math.sin(a1) * colDist, yTop, Math.cos(a1) * colDist);
      const p2 = new Vector3(Math.sin(a2) * colDist, yTop, Math.cos(a2) * colDist);
      const sag = i % 2 === 0 ? 1.55 : 0.95;
      const links = 16;
      for (let k = 1; k < links; k += 1) {
        const t = k / links;
        const pt = new Vector3().lerpVectors(p1, p2, t);
        pt.y -= Math.sin(t * Math.PI) * sag;
        const link = new Mesh(linkGeo, matIron);
        link.position.copy(pt);
        link.rotation.set(k % 2 === 0 ? 0.2 : Math.PI / 2, (a1 + a2) * 0.5, 0);
        link.scale.setScalar(1.3);
        this.root.add(link);
      }
    }

    // Rising embers particle system
    const rng = seededRng(0x5011ed);
    const positions = new Float32Array(this.emberCount * 3);
    this.emberBase = new Float32Array(this.emberCount * 3);
    this.emberPhases = new Float32Array(this.emberCount);
    for (let i = 0; i < this.emberCount; i += 1) {
      const src = pillarTops[i % pillarTops.length]!;
      const spreadR = 0.35 + rng() * 1.45;
      const ang = rng() * Math.PI * 2;
      const x = src.x + Math.cos(ang) * spreadR;
      const y = src.y + rng() * 4.5;
      const z = src.z + Math.sin(ang) * spreadR;
      positions[i * 3] = this.emberBase[i * 3] = x;
      positions[i * 3 + 1] = this.emberBase[i * 3 + 1] = y;
      positions[i * 3 + 2] = this.emberBase[i * 3 + 2] = z;
      this.emberPhases[i] = rng() * Math.PI * 2;
    }
    const emberGeo = new BufferGeometry();
    emberGeo.setAttribute('position', new BufferAttribute(positions, 3));
    this.ownedGeometries.push(emberGeo);
    const emberMat = new PointsMaterial({
      color: '#ffc966',
      size: 0.16,
      transparent: true,
      opacity: 0.88,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.ownedMaterials.push(emberMat);
    this.emberPoints = new Points(emberGeo, emberMat);
    this.root.add(this.emberPoints);
  }

  applyQuality(preset: QualityPreset): void {
    this.sun.castShadow = preset.shadows.enabled;
    if (this.sun.shadow.mapSize.x !== preset.shadows.mapSize) {
      this.sun.shadow.mapSize.set(preset.shadows.mapSize, preset.shadows.mapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.activeEmbers =
      preset.level === 'low' ? 60 : preset.level === 'medium' ? 140 : this.emberCount;
    this.emberPoints.geometry.setDrawRange(0, this.activeEmbers);
    for (let i = 0; i < this.flickerLights.length; i += 1) {
      this.flickerLights[i]!.light.visible = preset.shadows.enabled || i % 2 === 0;
    }
  }

  update(time: number, _delta: number): void {
    void _delta;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.1);
    this.sealMaterial.emissiveIntensity = MathUtils.lerp(1.05, 1.95, pulse);
    this.runnelMaterial.emissiveIntensity = MathUtils.lerp(0.45, 0.98, pulse);
    this.moteGroup.rotation.y = time * 0.42;
    this.moteGroup.position.y = this.baseHeight + 1.15 + Math.sin(time * 1.4) * 0.12;

    for (const entry of this.flickerLights) {
      entry.light.intensity = entry.base + Math.sin(time * 6.5 + entry.phase) * 0.45;
    }
    for (const b of this.banners) {
      b.mesh.rotation.x = Math.sin(time * 1.7 + b.phase) * 0.06;
    }

    const pos = this.emberPoints.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < this.activeEmbers; i += 1) {
      const p = this.emberPhases[i]!;
      const rise = ((time * 0.7 + p) % 4.5);
      pos.setXYZ(
        i,
        this.emberBase[i * 3]! + Math.sin(time * 1.3 + p) * 0.28,
        this.emberBase[i * 3 + 1]! + rise,
        this.emberBase[i * 3 + 2]! + Math.cos(time * 1.1 + p) * 0.24,
      );
    }
    pos.needsUpdate = true;
  }

  dispose(): void {
    this.sun.shadow.map?.dispose();
    this.ownedGeometries.forEach((g) => g.dispose());
    this.ownedMaterials.forEach((m) => m.dispose());
    this.ownedTextures.forEach((t) => t.dispose());
  }
}

