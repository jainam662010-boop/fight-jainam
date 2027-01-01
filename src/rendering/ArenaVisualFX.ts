import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  Points,
  PointsMaterial,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector3,
} from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { ARENA } from '../arena/config';
import type { QualityPreset } from '../quality/presets';
import { buildIceOutline } from '../world/iceShape';

const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
`;

function createVolumetricShaftMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.14 },
      uColor: { value: new Color('#b9e4ff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      ${NOISE_GLSL}
      void main() {
        float fresnel = pow(abs(dot(normalize(vNormalW), normalize(vViewDir))), 1.65);
        float vertical = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float n1 = vnoise(vec2(vUv.x * 5.0 + uTime * 0.06, vUv.y * 3.0 - uTime * 0.09));
        float n2 = vnoise(vec2(vUv.x * 11.0 - uTime * 0.04, vUv.y * 6.0 + uTime * 0.05));
        float wisp = 0.55 + (n1 * 0.65 + n2 * 0.35) * 0.65;
        float alpha = fresnel * vertical * wisp * uIntensity;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(uColor * (0.9 + n1 * 0.4), alpha);
      }
    `,
  });
}

function createSssCrystalMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uSunDir: { value: new Vector3(-25, 31, 17).normalize() },
      uBaseColor: { value: new Color('#3d80a8') },
      uScatterColor: { value: new Color('#8ceaff') },
      uWarmRim: { value: new Color('#ffd39b') },
    },
    vertexShader: /* glsl */ `
      attribute float aAo;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying float vAo;
      varying float vHeight;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        vAo = aAo;
        vHeight = clamp(position.y * 0.5 + 0.5, 0.0, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uBaseColor;
      uniform vec3 uScatterColor;
      uniform vec3 uWarmRim;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying float vAo;
      varying float vHeight;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewDir);
        vec3 L = normalize(uSunDir);
        // Wrap diffuse for icy softness
        float ndl = max(0.0, (dot(N, L) + 0.45) / 1.45);
        // Subsurface back-scattering approximation (light glowing through thin crystal edges)
        vec3 Hback = normalize(L + N * 0.38);
        float sss = pow(clamp(dot(V, -Hback), 0.0, 1.0), 3.0) * (0.4 + 0.6 * vHeight);
        // Roughness-modulated specular glint + Fresnel rim
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.65;
        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.8);
        vec3 col = uBaseColor * (0.28 + 0.72 * ndl) * vAo;
        col += uScatterColor * (sss * 0.92 + rim * 0.48) * (0.45 + 0.55 * vAo);
        col += uWarmRim * rim * 0.16;
        col += vec3(0.95, 0.99, 1.0) * spec;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function buildProceduralCrystalGeometry(seed: number): BufferGeometry {
  const geo = new IcosahedronGeometry(0.65, 2);
  const pos = geo.getAttribute('position');
  const ao = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n =
      Math.sin(x * 4.3 + seed) * Math.cos(z * 4.1 - seed * 0.6) * 0.16 +
      Math.sin(y * 5.7 + seed * 1.4) * 0.08;
    const taper = y > 0 ? Math.max(0.28, 1.0 - y * 0.68) : 1.08;
    x *= taper * (1.0 + n);
    z *= taper * (1.0 + n);
    y = y * 1.85 + 0.9;
    pos.setXYZ(i, x, Math.max(0, y), z);
    // Baked vertical ambient occlusion (darker near snow contact, brighter at crystal tips).
    ao[i] = Math.min(1.0, Math.max(0.26, 0.28 + (y / 2.2) * 0.72));
  }
  geo.setAttribute('aAo', new BufferAttribute(ao, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds cinematic real-time rendering upgrades to Frostspire Pass:
 * - Planar reflection under the translucent glacial ice (Medium/High)
 * - Noise-animated volumetric light shafts (God rays)
 * - Procedurally displaced ice crystals with baked AO & subsurface scattering
 * - Floating light-catching dust/ice motes
 */
export class ArenaVisualFX {
  readonly group = new Group();
  private readonly shaftMat: ShaderMaterial;
  private readonly crystalMat: ShaderMaterial;
  private readonly shafts: Mesh[] = [];
  private readonly crystals: Mesh[] = [];
  private readonly motes: Points;
  private readonly moteBaseY: Float32Array;
  private readonly moteGeo: BufferGeometry;
  private readonly moteMat: PointsMaterial;
  private reflector: Reflector | null = null;
  private iceTopMesh: Mesh | null = null;
  private reflectorSize = 0;

  constructor(iceTopMesh: Mesh) {
    this.group.name = 'arena-visual-fx';
    this.iceTopMesh = iceTopMesh;

    // 1. Volumetric light shafts aligned with the cold winter sun key light
    this.shaftMat = createVolumetricShaftMaterial();
    const shaftSpecs = [
      { x: -7.5, z: -6.5, r: 4.4, h: 24, intensity: 0.14 },
      { x: 1.5, z: -10.5, r: 5.2, h: 26, intensity: 0.13 },
      { x: 7.8, z: -4.2, r: 3.9, h: 22, intensity: 0.11 },
      { x: -1.8, z: 2.0, r: 4.6, h: 24, intensity: 0.09 },
    ];
    const coneGeo = new ConeGeometry(1, 1, 20, 1, true);
    shaftSpecs.forEach((s, i) => {
      const mesh = new Mesh(coneGeo, this.shaftMat);
      mesh.name = `volumetric-shaft-${i}`;
      mesh.position.set(s.x, 9.2, s.z);
      mesh.scale.set(s.r, s.h, s.r);
      mesh.rotation.set(0.28, 0.1, -0.56);
      mesh.renderOrder = 3;
      this.shafts.push(mesh);
      this.group.add(mesh);
    });

    // 2. Procedural noise-displaced ice crystals with baked AO & subsurface scattering
    this.crystalMat = createSssCrystalMaterial();
    const crystalCount = 12;
    for (let i = 0; i < crystalCount; i += 1) {
      const ang = (i / crystalCount) * Math.PI * 2 + 0.18;
      const rx = ARENA.ice.radiusX + 1.05 + (i % 3) * 0.55;
      const rz = ARENA.ice.radiusZ + 0.95 + ((i + 1) % 3) * 0.48;
      const geo = buildProceduralCrystalGeometry(i * 1.9 + 0.7);
      const mesh = new Mesh(geo, this.crystalMat);
      mesh.name = `sss-crystal-${i}`;
      const sc = 0.58 + (i % 4) * 0.22;
      mesh.position.set(Math.cos(ang) * rx, ARENA.ice.topY - 0.18, Math.sin(ang) * rz);
      mesh.scale.set(sc * 0.92, sc * (0.9 + (i % 3) * 0.25), sc * 0.92);
      mesh.rotation.set((Math.sin(i * 2.1) * 0.2), ang, (Math.cos(i * 1.7) * 0.22));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.crystals.push(mesh);
      this.group.add(mesh);
    }

    // 3. Soft floating light motes drifting inside the volumetric rays
    const moteCount = 90;
    const motePos = new Float32Array(moteCount * 3);
    this.moteBaseY = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.5 + Math.random() * 14.5;
      motePos[i * 3] = Math.cos(a) * r;
      const y = 0.5 + Math.random() * 8.5;
      motePos[i * 3 + 1] = y;
      this.moteBaseY[i] = y;
      motePos[i * 3 + 2] = Math.sin(a) * r - 2.0;
    }
    this.moteGeo = new BufferGeometry();
    this.moteGeo.setAttribute('position', new BufferAttribute(motePos, 3));
    this.moteMat = new PointsMaterial({
      color: '#dff6ff',
      size: 0.14,
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.motes = new Points(this.moteGeo, this.moteMat);
    this.motes.name = 'volumetric-light-motes';
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
  }

  private ensureReflector(size: number): void {
    if (this.reflector && this.reflectorSize === size) return;
    if (this.reflector) {
      this.group.remove(this.reflector);
      this.reflector.dispose();
      this.reflector = null;
    }
    if (size <= 0) {
      this.reflectorSize = 0;
      if (this.iceTopMesh) {
        const m = this.iceTopMesh.material as { transparent?: boolean; opacity?: number; needsUpdate?: boolean };
        m.transparent = false;
        m.opacity = 1.0;
        m.needsUpdate = true;
      }
      return;
    }
    const outline = buildIceOutline(ARENA.ice.radiusX * 0.99, ARENA.ice.radiusZ * 0.99, ARENA.ice.edgeJitter);
    const shape = new Shape();
    outline.forEach((p, idx) => {
      if (idx === 0) shape.moveTo(p.x, -p.z);
      else shape.lineTo(p.x, -p.z);
    });
    shape.closePath();
    const geo = new ShapeGeometry(shape, 1);
    const reflector = new Reflector(geo, {
      clipBias: 0.003,
      textureWidth: size,
      textureHeight: size,
      color: 0x9ec8e2,
    });
    reflector.name = 'ice-planar-reflector';
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = ARENA.ice.topY - 0.006;
    this.reflector = reflector;
    this.reflectorSize = size;
    this.group.add(reflector);

    if (this.iceTopMesh) {
      const m = this.iceTopMesh.material as { transparent?: boolean; opacity?: number; needsUpdate?: boolean };
      m.transparent = true;
      m.opacity = size >= 512 ? 0.72 : 0.78;
      m.needsUpdate = true;
    }
  }

  applyQuality(preset: QualityPreset): void {
    const shaftBudget = preset.level === 'high' ? 4 : preset.level === 'medium' ? 3 : 2;
    this.shafts.forEach((s, i) => {
      s.visible = i < shaftBudget;
    });
    this.shaftMat.uniforms.uIntensity!.value =
      preset.level === 'high' ? 0.14 : preset.level === 'medium' ? 0.11 : 0.075;
    this.motes.visible = preset.level !== 'low';
    this.crystals.forEach((c) => {
      c.castShadow = preset.shadows.enabled;
    });
    // The ice pass looked like a mirror at gameplay angles. Keep the textured
    // PBR surface and its soft glints, but omit the full-scene planar pass.
    this.ensureReflector(0);
  }

  update(time: number): void {
    this.shaftMat.uniforms.uTime!.value = time;
    if (this.motes.visible) {
      const pos = this.moteGeo.getAttribute('position') as BufferAttribute;
      for (let i = 0; i < this.moteBaseY.length; i += 1) {
        pos.setY(i, this.moteBaseY[i]! + Math.sin(time * 0.48 + i * 1.13) * 0.38);
      }
      pos.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.reflector) {
      this.group.remove(this.reflector);
      this.reflector.dispose();
      this.reflector = null;
    }
    this.shafts[0]?.geometry.dispose();
    this.crystals.forEach((c) => c.geometry.dispose());
    this.shaftMat.dispose();
    this.crystalMat.dispose();
    this.moteGeo.dispose();
    this.moteMat.dispose();
  }
}
