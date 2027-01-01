import {
  CanvasTexture,
  ClampToEdgeWrapping,
  EquirectangularReflectionMapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import {
  clamp,
  lerp,
  mulberry32,
  periodicNoise2D,
  range,
  smoothstep,
  type RandomSource,
} from './noise';

/**
 * All surface detail in this milestone is generated procedurally at runtime,
 * so there are no binary texture downloads to break under a Pages subpath.
 * Replace these with authored texture sets when final art is licensed.
 */

type Ctx = CanvasRenderingContext2D;

function createCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context is unavailable.');
  return { canvas, ctx };
}

function finishTexture(
  canvas: HTMLCanvasElement,
  options: { srgb?: boolean; repeat?: boolean; equirect?: boolean } = {},
): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = options.srgb === false ? NoColorSpace : SRGBColorSpace;
  texture.wrapS = options.repeat ? RepeatWrapping : ClampToEdgeWrapping;
  texture.wrapT = options.repeat ? RepeatWrapping : ClampToEdgeWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  if (options.equirect) texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

function softBlob(
  ctx: Ctx,
  x: number,
  y: number,
  radius: number,
  inner: string,
  outer: string,
  stretchX = 1,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(stretchX, 1);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(1, outer);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Sky                                                                        */
/* -------------------------------------------------------------------------- */

export function createSkyTexture(): CanvasTexture {
  const width = 1024;
  const height = 512;
  const { canvas, ctx } = createCanvas(width, height);

  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#202e3b');
  sky.addColorStop(0.18, '#354754');
  sky.addColorStop(0.34, '#566772');
  sky.addColorStop(0.44, '#68757e');
  sky.addColorStop(0.495, '#77838b');
  sky.addColorStop(0.54, '#828d94');
  sky.addColorStop(0.64, '#727f88');
  sky.addColorStop(1, '#596873');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Low winter sun glow sits left of centre in the authored camera view.
  const glowX = width * 0.7;
  const glowY = height * 0.455;
  const glow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, height * 0.5);
  glow.addColorStop(0, 'rgba(210, 213, 211, 0.32)');
  glow.addColorStop(0.07, 'rgba(190, 197, 198, 0.24)');
  glow.addColorStop(0.22, 'rgba(164, 177, 185, 0.12)');
  glow.addColorStop(0.55, 'rgba(150, 166, 178, 0.04)');
  glow.addColorStop(1, 'rgba(255, 233, 218, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Warm horizon band under the glow.
  const band = ctx.createLinearGradient(0, height * 0.4, 0, height * 0.56);
  band.addColorStop(0, 'rgba(255, 240, 222, 0)');
  band.addColorStop(0.55, 'rgba(255, 239, 221, 0.3)');
  band.addColorStop(1, 'rgba(235, 244, 250, 0)');
  ctx.fillStyle = band;
  ctx.fillRect(width * 0.46, height * 0.4, width * 0.5, height * 0.16);

  // Thin high-altitude cloud veils. Only the upper hemisphere is ever visible.
  const random = mulberry32(0x51c0ffee);
  for (let i = 0; i < 26; i += 1) {
    const cx = range(random, -40, width + 40);
    const cy = height * range(random, 0.14, 0.4);
    const rx = range(random, 55, 190);
    const ry = range(random, 4, 15);
    const alpha = range(random, 0.05, 0.16) * (1 - (cy / height - 0.14) * 1.2);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(range(random, -0.07, 0.05));
    ctx.scale(1, ry / rx);
    const cloud = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    cloud.addColorStop(0, `rgba(246, 251, 255, ${alpha.toFixed(3)})`);
    cloud.addColorStop(0.45, `rgba(238, 247, 255, ${(alpha * 0.55).toFixed(3)})`);
    cloud.addColorStop(1, 'rgba(238, 247, 255, 0)');
    ctx.fillStyle = cloud;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A few brighter cirrus strokes catching the light.
  for (let i = 0; i < 9; i += 1) {
    const cx = range(random, width * 0.5, width * 1.05);
    const cy = height * range(random, 0.22, 0.38);
    const rx = range(random, 70, 180);
    softBlob(
      ctx,
      cx,
      cy,
      rx,
      `rgba(255, 250, 242, ${range(random, 0.05, 0.11).toFixed(3)})`,
      'rgba(255, 250, 242, 0)',
      range(random, 4, 7),
    );
  }

  // Fine horizon haze so distant ridges dissolve into light.
  const haze = ctx.createLinearGradient(0, height * 0.43, 0, height * 0.53);
  haze.addColorStop(0, 'rgba(236, 245, 251, 0)');
  haze.addColorStop(0.65, 'rgba(238, 246, 251, 0.42)');
  haze.addColorStop(1, 'rgba(226, 239, 248, 0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, height * 0.43, width, height * 0.1);

  return finishTexture(canvas, { equirect: true });
}

/* -------------------------------------------------------------------------- */
/* Ice                                                                        */
/* -------------------------------------------------------------------------- */

export interface IceTextureSet {
  map: CanvasTexture;
  roughnessMap: CanvasTexture;
  bumpMap: CanvasTexture;
}

function drawCrack(
  ctx: Ctx,
  random: RandomSource,
  startX: number,
  startY: number,
  angle: number,
  length: number,
  width: number,
  depth: number,
  alpha: number,
): void {
  const steps = Math.max(5, Math.round(length / 18));
  const points: Array<[number, number]> = [[startX, startY]];
  let x = startX;
  let y = startY;
  let heading = angle;

  for (let i = 0; i < steps; i += 1) {
    heading += range(random, -0.36, 0.36);
    const step = length / steps;
    x += Math.cos(heading) * step;
    y += Math.sin(heading) * step;
    points.push([x, y]);
  }

  const trace = (offsetX: number, offsetY: number) => {
    ctx.beginPath();
    points.forEach(([px, py], index) => {
      if (index === 0) ctx.moveTo(px + offsetX, py + offsetY);
      else ctx.lineTo(px + offsetX, py + offsetY);
    });
    ctx.stroke();
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = `rgba(45, 89, 124, ${(0.34 * alpha).toFixed(3)})`;
  ctx.lineWidth = width;
  trace(0, 0);

  ctx.strokeStyle = `rgba(231, 248, 255, ${(0.5 * alpha).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.7, width * 0.42);
  trace(0.9, 1.2);

  if (depth > 0) {
    const branchCount = depth > 1 ? 2 : 1;
    for (let b = 0; b < branchCount; b += 1) {
      const index = Math.floor(range(random, steps * 0.2, steps * 0.85));
      const [bx, by] = points[index] ?? [startX, startY];
      const side = random() > 0.5 ? 1 : -1;
      drawCrack(
        ctx,
        random,
        bx,
        by,
        heading + side * range(random, 0.45, 1.0),
        length * range(random, 0.24, 0.46),
        Math.max(0.6, width * 0.58),
        depth - 1,
        alpha * 0.82,
      );
    }
  }
  ctx.restore();
}

export function createIceTextures(): IceTextureSet {
  /* ---- Albedo ----------------------------------------------------------- */
  const size = 1024;
  const { canvas, ctx } = createCanvas(size, size);
  const random = mulberry32(0x1cec0de);

  const base = ctx.createRadialGradient(size * 0.47, size * 0.46, size * 0.03, size * 0.5, size * 0.5, size * 0.7);
  base.addColorStop(0, '#cfeaf5');
  base.addColorStop(0.32, '#b9dfee');
  base.addColorStop(0.68, '#99c8df');
  base.addColorStop(0.9, '#81b3cf');
  base.addColorStop(1, '#6fa2c1');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Broad frozen currents: milky pale streams and deeper blue wells.
  for (let i = 0; i < 34; i += 1) {
    softBlob(
      ctx,
      range(random, 0, size),
      range(random, 0, size),
      range(random, 90, 250),
      `rgba(238, 250, 255, ${range(random, 0.035, 0.1).toFixed(3)})`,
      'rgba(238, 250, 255, 0)',
      range(random, 1.1, 2.3),
    );
  }
  for (let i = 0; i < 18; i += 1) {
    softBlob(
      ctx,
      range(random, 0, size),
      range(random, 0, size),
      range(random, 80, 210),
      `rgba(47, 105, 150, ${range(random, 0.035, 0.085).toFixed(3)})`,
      'rgba(47, 105, 150, 0)',
      range(random, 1, 2.2),
    );
  }

  // Faint wayfinder sigil frozen into the ice. Thin, broken, and deliberately
  // quiet: the centre stays clear and readable for future combatants.
  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.strokeStyle = 'rgba(235, 249, 255, 0.2)';
  ctx.lineWidth = 2.2;
  ctx.setLineDash([46, 16, 9, 16]);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.386, -0.22, Math.PI * 1.64);
  ctx.stroke();
  ctx.setLineDash([7, 20]);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(235, 249, 255, 0.14)';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.352, Math.PI * 0.86, Math.PI * 1.92);
  ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2 + 0.11;
    const long = i % 4 === 0;
    const r0 = size * 0.392;
    const r1 = size * (long ? 0.424 : 0.408);
    ctx.strokeStyle = `rgba(233, 248, 255, ${long ? 0.3 : 0.18})`;
    ctx.lineWidth = long ? 3 : 1.6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
    ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
    ctx.stroke();

    if (long) {
      const cx = Math.cos(angle) * size * 0.437;
      const cy = Math.sin(angle) * size * 0.437;
      ctx.fillStyle = 'rgba(226, 246, 255, 0.25)';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle + Math.PI / 4);
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    }
  }
  ctx.restore();

  // Major fracture lines travel inward from the edges, leaving the middle open.
  const majorCracks = 13;
  for (let i = 0; i < majorCracks; i += 1) {
    const angle = (i / majorCracks) * Math.PI * 2 + range(random, -0.22, 0.22);
    const startRadius = size * range(random, 0.31, 0.46);
    const sx = size * 0.5 + Math.cos(angle) * startRadius;
    const sy = size * 0.5 + Math.sin(angle) * startRadius;
    drawCrack(
      ctx,
      random,
      sx,
      sy,
      angle + range(random, -0.55, 0.55),
      size * range(random, 0.14, 0.33),
      range(random, 2.2, 4.4),
      2,
      1,
    );
  }

  // Hairline fractures.
  for (let i = 0; i < 38; i += 1) {
    const angle = range(random, 0, Math.PI * 2);
    const radius = size * range(random, 0.2, 0.49);
    drawCrack(
      ctx,
      random,
      size * 0.5 + Math.cos(angle) * radius,
      size * 0.5 + Math.sin(angle) * radius,
      range(random, 0, Math.PI * 2),
      size * range(random, 0.035, 0.1),
      range(random, 0.7, 1.5),
      0,
      range(random, 0.5, 0.85),
    );
  }

  // Skate scratches and wind polish.
  for (let i = 0; i < 130; i += 1) {
    const x = range(random, 0, size);
    const y = range(random, 0, size);
    const length = range(random, 18, 110);
    const tilt = range(random, -0.45, 0.2);
    ctx.strokeStyle = `rgba(244, 252, 255, ${range(random, 0.03, 0.1).toFixed(3)})`;
    ctx.lineWidth = range(random, 0.5, 1.4);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(tilt) * length * 0.5 + range(random, -5, 5),
      y + Math.sin(tilt) * length * 0.5 + range(random, -5, 5),
      x + Math.cos(tilt) * length,
      y + Math.sin(tilt) * length,
    );
    ctx.stroke();
  }

  // Hoarfrost gathers toward the rim where the ice meets snow.
  for (let i = 0; i < 150; i += 1) {
    const angle = range(random, 0, Math.PI * 2);
    const radius = size * (0.43 + Math.sqrt(random()) * 0.1);
    const x = size * 0.5 + Math.cos(angle) * radius;
    const y = size * 0.5 + Math.sin(angle) * radius;
    softBlob(
      ctx,
      x,
      y,
      range(random, 12, 46),
      `rgba(233, 247, 254, ${range(random, 0.05, 0.15).toFixed(3)})`,
      'rgba(233, 247, 254, 0)',
      range(random, 0.8, 1.5),
    );
  }
  for (let i = 0; i < 420; i += 1) {
    const angle = range(random, 0, Math.PI * 2);
    const radius = size * Math.sqrt(random()) * 0.49;
    ctx.fillStyle = `rgba(240, 251, 255, ${range(random, 0.08, 0.34).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(
      size * 0.5 + Math.cos(angle) * radius,
      size * 0.5 + Math.sin(angle) * radius,
      range(random, 0.5, 1.9),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Gentle edge falloff frames the pale centre.
  const vignette = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.34, size * 0.5, size * 0.5, size * 0.71);
  vignette.addColorStop(0, 'rgba(28, 72, 110, 0)');
  vignette.addColorStop(0.8, 'rgba(28, 72, 110, 0.1)');
  vignette.addColorStop(1, 'rgba(20, 58, 94, 0.3)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, size, size);

  /* ---- Roughness -------------------------------------------------------- */
  const roughSize = 512;
  const rough = createCanvas(roughSize, roughSize);
  const rctx = rough.ctx;
  const rrandom = mulberry32(0x0a11ce);
  rctx.fillStyle = 'rgb(64, 64, 64)';
  rctx.fillRect(0, 0, roughSize, roughSize);

  for (let i = 0; i < 58; i += 1) {
    const edgeBias = rrandom() > 0.35 ? range(rrandom, 0.26, 0.5) : range(rrandom, 0, 0.3);
    const angle = range(rrandom, 0, Math.PI * 2);
    const cx = roughSize * 0.5 + Math.cos(angle) * edgeBias * roughSize;
    const cy = roughSize * 0.5 + Math.sin(angle) * edgeBias * roughSize;
    const level = Math.round(range(rrandom, 135, 215));
    softBlob(
      rctx,
      cx,
      cy,
      range(rrandom, 22, 92),
      `rgba(${level}, ${level}, ${level}, ${range(rrandom, 0.25, 0.6).toFixed(3)})`,
      `rgba(${level}, ${level}, ${level}, 0)`,
      range(rrandom, 0.7, 1.9),
    );
  }

  rctx.lineCap = 'round';
  for (let i = 0; i < 72; i += 1) {
    const x = range(rrandom, 0, roughSize);
    const y = range(rrandom, 0, roughSize);
    const angle = range(rrandom, 0, Math.PI * 2);
    const length = range(rrandom, 12, 90);
    rctx.strokeStyle = `rgba(190, 190, 190, ${range(rrandom, 0.16, 0.48).toFixed(3)})`;
    rctx.lineWidth = range(rrandom, 0.7, 2.2);
    rctx.beginPath();
    rctx.moveTo(x, y);
    rctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    rctx.stroke();
  }

  // Keep the polished middle slightly smoother than the frosted rim.
  const roughGuard = rctx.createRadialGradient(roughSize * 0.5, roughSize * 0.5, 0, roughSize * 0.5, roughSize * 0.5, roughSize * 0.5);
  roughGuard.addColorStop(0, 'rgba(38, 38, 38, 0.22)');
  roughGuard.addColorStop(0.6, 'rgba(38, 38, 38, 0)');
  rctx.fillStyle = roughGuard;
  rctx.fillRect(0, 0, roughSize, roughSize);

  /* ---- Bump ------------------------------------------------------------- */
  const bumpSize = 512;
  const bump = createCanvas(bumpSize, bumpSize);
  const bctx = bump.ctx;
  const bdata = bctx.createImageData(bumpSize, bumpSize);
  const brandom = mulberry32(0xb00b1e5);
  for (let y = 0; y < bumpSize; y += 1) {
    for (let x = 0; x < bumpSize; x += 1) {
      const u = x / bumpSize;
      const v = y / bumpSize;
      const n1 = periodicNoise2D(u, v, 5, 17);
      const n2 = periodicNoise2D(u, v, 14, 51);
      const n3 = periodicNoise2D(u, v, 44, 93);
      const grain = brandom();
      const value = clamp(Math.round(126 + (n1 - 0.5) * 74 + (n2 - 0.5) * 32 + (n3 - 0.5) * 20 + (grain - 0.5) * 14), 0, 255);
      const index = (y * bumpSize + x) * 4;
      bdata.data[index] = value;
      bdata.data[index + 1] = value;
      bdata.data[index + 2] = value;
      bdata.data[index + 3] = 255;
    }
  }
  bctx.putImageData(bdata, 0, 0);
  for (let i = 0; i < 46; i += 1) {
    const x = range(brandom, 0, bumpSize);
    const y = range(brandom, 0, bumpSize);
    const angle = range(brandom, 0, Math.PI * 2);
    const length = range(brandom, 20, 120);
    bctx.strokeStyle = `rgba(40, 40, 40, ${range(brandom, 0.2, 0.5).toFixed(3)})`;
    bctx.lineWidth = range(brandom, 0.8, 1.9);
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    bctx.stroke();
    bctx.strokeStyle = 'rgba(240, 240, 240, 0.22)';
    bctx.lineWidth = 0.7;
    bctx.beginPath();
    bctx.moveTo(x + 1, y + 1.2);
    bctx.lineTo(x + 1 + Math.cos(angle) * length, y + 1.2 + Math.sin(angle) * length);
    bctx.stroke();
  }

  return {
    map: finishTexture(canvas, { srgb: true }),
    roughnessMap: finishTexture(rough.canvas, { srgb: false }),
    bumpMap: finishTexture(bump.canvas, { srgb: false }),
  };
}

/* -------------------------------------------------------------------------- */
/* Stone                                                                      */
/* -------------------------------------------------------------------------- */

export function createStoneTexture(size = 512): CanvasTexture {
  const { canvas, ctx } = createCanvas(size, size);
  const image = ctx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const broad = periodicNoise2D(u, v, 4, 211);
      const medium = periodicNoise2D(u + 0.13, v * 1.7, 10, 307);
      const fine = periodicNoise2D(u, v, 34, 401);
      const grit = periodicNoise2D(u, v, 96, 509);
      // Horizontal strata + cool, desaturated slate.
      const strata = 0.5 + 0.5 * Math.sin((v * 15 + broad * 2.2) * Math.PI * 2);
      const value = 108 + broad * 48 + medium * 34 + fine * 26 + grit * 15 + (strata - 0.5) * 12;
      const index = (y * size + x) * 4;
      image.data[index] = clamp(value - 5, 0, 255);
      image.data[index + 1] = clamp(value, 0, 255);
      image.data[index + 2] = clamp(value + 8, 0, 255);
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  const random = mulberry32(0x570ae);
  // Weathered veins and chips.
  for (let i = 0; i < 34; i += 1) {
    const x = range(random, 0, size);
    const y = range(random, 0, size);
    const angle = range(random, -0.35, 0.35);
    const length = range(random, 28, 140);
    ctx.strokeStyle = `rgba(28, 36, 48, ${range(random, 0.14, 0.4).toFixed(3)})`;
    ctx.lineWidth = range(random, 0.8, 2.6);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(angle) * length * 0.5,
      y + Math.sin(angle) * length * 0.5 + range(random, -8, 8),
      x + Math.cos(angle) * length,
      y + Math.sin(angle) * length,
    );
    ctx.stroke();
  }
  for (let i = 0; i < 480; i += 1) {
    const shade = random() > 0.5 ? 235 : 24;
    ctx.fillStyle = `rgba(${shade}, ${shade + (shade > 100 ? 0 : 6)}, ${shade + (shade > 100 ? 6 : 14)}, ${range(random, 0.04, 0.16).toFixed(3)})`;
    const radius = range(random, 0.5, 2.4);
    ctx.beginPath();
    ctx.arc(range(random, 0, size), range(random, 0, size), radius, 0, Math.PI * 2);
    ctx.fill();
  }

  return finishTexture(canvas, { srgb: true, repeat: true });
}

/* -------------------------------------------------------------------------- */
/* Atmosphere + decals                                                        */
/* -------------------------------------------------------------------------- */

export function createMistTexture(): CanvasTexture {
  const width = 256;
  const height = 128;
  const { canvas, ctx } = createCanvas(width, height);
  const random = mulberry32(0x31057);

  for (let i = 0; i < 30; i += 1) {
    const x = range(random, 36, width - 36);
    const y = height * 0.5 + range(random, -18, 18);
    const radius = range(random, 24, 54);
    softBlob(
      ctx,
      x,
      y,
      radius,
      `rgba(255, 255, 255, ${range(random, 0.045, 0.11).toFixed(3)})`,
      'rgba(255, 255, 255, 0)',
      range(random, 1.15, 1.9),
    );
  }

  // Feather all four edges to guarantee no visible sprite rectangle.
  ctx.globalCompositeOperation = 'destination-in';
  const maskX = ctx.createLinearGradient(0, 0, width, 0);
  maskX.addColorStop(0, 'rgba(0,0,0,0)');
  maskX.addColorStop(0.16, 'rgba(0,0,0,1)');
  maskX.addColorStop(0.84, 'rgba(0,0,0,1)');
  maskX.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = maskX;
  ctx.fillRect(0, 0, width, height);
  const maskY = ctx.createLinearGradient(0, 0, 0, height);
  maskY.addColorStop(0, 'rgba(0,0,0,0)');
  maskY.addColorStop(0.24, 'rgba(0,0,0,1)');
  maskY.addColorStop(0.76, 'rgba(0,0,0,1)');
  maskY.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = maskY;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';

  return finishTexture(canvas, { srgb: true });
}

export function createSnowflakeTexture(): CanvasTexture {
  const size = 32;
  const { canvas, ctx } = createCanvas(size, size);
  const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.28, 'rgba(246, 252, 255, 0.9)');
  gradient.addColorStop(0.65, 'rgba(224, 243, 255, 0.32)');
  gradient.addColorStop(1, 'rgba(224, 243, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return finishTexture(canvas, { srgb: true });
}

export function createGlintTexture(): CanvasTexture {
  const width = 256;
  const height = 128;
  const { canvas, ctx } = createCanvas(width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(2.2, 1);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 52);
  gradient.addColorStop(0, 'rgba(240, 250, 255, 0.55)');
  gradient.addColorStop(0.28, 'rgba(210, 238, 252, 0.28)');
  gradient.addColorStop(0.65, 'rgba(182, 224, 245, 0.08)');
  gradient.addColorStop(1, 'rgba(182, 224, 245, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return finishTexture(canvas, { srgb: true });
}

export function createContactShadowTexture(): CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas(size, size);
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(8, 22, 38, 0.72)');
  gradient.addColorStop(0.42, 'rgba(8, 22, 38, 0.42)');
  gradient.addColorStop(0.78, 'rgba(8, 22, 38, 0.12)');
  gradient.addColorStop(1, 'rgba(8, 22, 38, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return finishTexture(canvas, { srgb: true });
}

/* -------------------------------------------------------------------------- */
/* Small 2D helpers reused by HUD-independent modules                         */
/* -------------------------------------------------------------------------- */

export { lerp, smoothstep };
