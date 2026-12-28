import {
  BufferAttribute,
  Color,
  Mesh,
  PlaneGeometry,
  type BufferGeometry,
} from 'three';
import { ARENA } from '../arena/config';
import type { WorldMaterials } from './materials';
import { clamp, fbm2D, lerp, smoothstep, valueNoise2D } from './noise';

/**
 * Height of the snow shelf around the ice. Inside the ice ellipse the snow
 * sits below the slab; it rises through the rim into banks and drifts.
 * Pure so placement code and tests can query the same surface.
 */
export function snowHeightAt(x: number, z: number): number {
  const { radiusX, radiusZ } = ARENA.ice;
  const s = Math.hypot(x / radiusX, z / radiusZ);

  const rim = smoothstep(0.94, 1.11, s);
  const hills = smoothstep(1.08, 1.9, s);
  const broad = fbm2D(x * 0.075 + 11.3, z * 0.075 - 4.2, { octaves: 3, seed: 73 });
  const detail = valueNoise2D(x * 0.22 + 3.1, z * 0.22 - 8.7, 39) - 0.5;

  // A directional drift bias lets banks pile higher at the back and corners.
  const backBias = smoothstep(4, -28, z);
  const bankHeight = 0.58 + broad * 0.9 + backBias * 0.55;

  // Outside the rim, lift into broad snow shoulders without closing the view.
  const shoulder = hills * (0.35 + broad * 0.75);
  const micro = (detail * 0.24 + (broad - 0.5) * 0.24) * smoothstep(0.95, 1.14, s);

  return -0.14 + rim * (0.42 + broad * 0.18) * (0.85 + backBias * 0.35) + hills * bankHeight * 0.85 + shoulder * 0.35 + micro;
}

function buildTerrainGeometry(): BufferGeometry {
  const width = 164;
  const depth = 138;
  const segmentsX = 88;
  const segmentsZ = 74;
  const centerZ = -25;

  const plane = new PlaneGeometry(width, depth, segmentsX, segmentsZ);
  plane.rotateX(-Math.PI / 2);

  const position = plane.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i) + centerZ;
    position.setXYZ(i, x, snowHeightAt(x, z), z);
  }

  // Keep terrain indexed for smooth, wind-sculpted alpine snow drifts instead of hard facets.
  plane.deleteAttribute('uv');
  plane.computeVertexNormals();

  const pos = plane.getAttribute('position');
  const normal = plane.getAttribute('normal');
  const colors = new Float32Array(pos.count * 3);

  const light = new Color('#e4eff8');
  const mid = new Color('#c2d8ea');
  const shade = new Color('#86a9c8');
  const deep = new Color('#5f83a6');
  const faceColor = new Color();

  for (let i = 0; i < pos.count; i += 1) {
    const cx = pos.getX(i);
    const cy = pos.getY(i);
    const cz = pos.getZ(i);
    const ny = normal.getY(i);

    const noise = fbm2D(cx * 0.11 + 4.2, cz * 0.11 - 2.6, { octaves: 3, seed: 131 });
    const s = Math.hypot(cx / ARENA.ice.radiusX, cz / ARENA.ice.radiusZ);

    let t = clamp((ny - 0.44) / 0.54, 0, 1);
    t = clamp(t * 0.72 + noise * 0.34 + 0.04, 0, 1);

    faceColor.copy(shade).lerp(light, smoothstep(0.22, 0.95, t));
    if (t < 0.5) faceColor.lerp(deep, (0.5 - t) * 0.56);
    else faceColor.lerp(mid, (t - 0.5) * 0.28);

    const rimGlow = (1 - smoothstep(1.02, 1.5, s)) * 0.08;
    faceColor.lerp(light, rimGlow);
    const heightLift = clamp((cy - 0.6) * 0.08, 0, 0.12);
    faceColor.lerp(mid, heightLift);

    const index = i * 3;
    colors[index] = faceColor.r;
    colors[index + 1] = faceColor.g;
    colors[index + 2] = faceColor.b;
  }

  plane.setAttribute('color', new BufferAttribute(colors, 3));
  plane.computeBoundingBox();
  plane.computeBoundingSphere();
  return plane;
}

export function buildSnowField(materials: WorldMaterials): Mesh {
  const geometry = buildTerrainGeometry();
  const mesh = new Mesh(geometry, materials.snow);
  mesh.name = 'snow-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

export { lerp };
