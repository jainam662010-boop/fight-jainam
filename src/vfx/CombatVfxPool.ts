import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  ConeGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  RingGeometry,
  ShaderMaterial,
} from 'three';

const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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

function makeRingMat(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new Color('#ffffff') },
      uColorB: { value: new Color('#5ec8ff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        float ang = atan(p.y, p.x);
        float n = vnoise(vec2(ang * 5.5 + uTime * 1.8, r * 8.0 - uTime * 2.4));
        float grain = vnoise(vec2(ang * 13.0 - uTime * 2.2, r * 19.0 + uTime));
        float edgeJitter = (n - 0.5) * 0.16 + (grain - 0.5) * 0.075;
        float warpedR = r + edgeJitter;
        float band = smoothstep(0.57, 0.77, warpedR) * (1.0 - smoothstep(0.86, 1.04, warpedR));
        float brokenEdge = smoothstep(0.16, 0.72, grain + n * 0.24);
        float dissolve = smoothstep(uProgress * 0.82, uProgress * 0.82 + 0.25, n + 0.24);
        vec3 col = mix(uColorB, uColorA, smoothstep(0.68, 0.96, warpedR)) * (0.95 + n * 0.42);
        float alpha = band * brokenEdge * dissolve * uOpacity * 0.78;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function makeSlashMat(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uColorA: { value: new Color('#ffffff') },
      uColorB: { value: new Color('#5ec8ff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        float n = vnoise(vec2(vUv.x * 7.0 + uTime * 5.0, vUv.y * 7.0));
        float grain = vnoise(vec2(vUv.x * 17.0 - uTime * 3.0, vUv.y * 13.0));
        float sweep = smoothstep(uProgress * 0.72, uProgress * 0.72 + 0.26, vUv.x + (n - 0.5) * 0.34);
        float edge = smoothstep(0.15, 0.74, n * 0.72 + grain * 0.52);
        vec3 col = mix(uColorB, uColorA, vUv.y) * (1.02 + n * 0.36);
        float alpha = (1.0 - uProgress) * sweep * edge * 0.82;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

interface RingSlot {
  mesh: Mesh;
  mat: ShaderMaterial;
  elapsed: number;
  duration: number;
  startScale: number;
  maxScale: number;
  opacity: number;
  active: boolean;
}

interface SlashSlot {
  mesh: Mesh;
  mat: ShaderMaterial;
  elapsed: number;
  duration: number;
  active: boolean;
}

interface MandalaSlot {
  group: Group;
  mat: ShaderMaterial;
  elapsed: number;
  duration: number;
  active: boolean;
}

interface ShardSlot {
  mesh: Mesh;
  mat: MeshStandardMaterial;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  floorY: number;
  life: number;
  maxLife: number;
  active: boolean;
}

interface SpireSlot {
  mesh: Mesh;
  mat: MeshStandardMaterial;
  groundY: number;
  targetH: number;
  elapsed: number;
  duration: number;
  active: boolean;
}

/**
 * Shared pooled GLSL-shader VFX system for ALL fighters (Paladin, Silva Stone, Brute)
 * and ALL movements (slashes, bolts, pulses, guards/parries, roars, rolls, slides, footsteps).
 * Zero per-press mesh/material allocations; automatically lighter on mobile.
 */
export class CombatVfxPool {
  readonly group = new Group();
  private readonly ringGeo = new CircleGeometry(1.0, 40);
  private readonly hexGeo = new RingGeometry(0.68, 0.8, 6);
  private readonly triGeo = new RingGeometry(0.36, 0.5, 3);
  private readonly slashGeo = new RingGeometry(1.05, 2.38, 26, 1, -Math.PI * 0.44, Math.PI * 0.88);
  private readonly shardGeo = new DodecahedronGeometry(0.13, 0);
  private readonly spireGeo = new ConeGeometry(0.22, 1.0, 5);

  private readonly rings: RingSlot[] = [];
  private readonly slashes: SlashSlot[] = [];
  private readonly mandalas: MandalaSlot[] = [];
  private readonly shards: ShardSlot[] = [];
  private readonly spires: SpireSlot[] = [];
  private time = 0;

  constructor(mobileLight = false) {
    this.group.name = 'combat_vfx_pool';
    const ringCount = mobileLight ? 18 : 26;
    const slashCount = mobileLight ? 6 : 8;
    const mandalaCount = mobileLight ? 4 : 6;
    const shardCount = mobileLight ? 24 : 42;
    const spireCount = mobileLight ? 8 : 12;

    for (let i = 0; i < ringCount; i += 1) {
      const mat = makeRingMat();
      const mesh = new Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, elapsed: 0, duration: 0.4, startScale: 0.3, maxScale: 2, opacity: 0.9, active: false });
    }

    for (let i = 0; i < slashCount; i += 1) {
      const mat = makeSlashMat();
      const mesh = new Mesh(this.slashGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.slashes.push({ mesh, mat, elapsed: 0, duration: 0.26, active: false });
    }

    for (let i = 0; i < mandalaCount; i += 1) {
      const mat = makeRingMat();
      const g = new Group();
      const outer = new Mesh(this.ringGeo, mat);
      const hex = new Mesh(this.hexGeo, mat);
      const tri = new Mesh(this.triGeo, mat);
      g.add(outer, hex, tri);
      g.visible = false;
      this.group.add(g);
      this.mandalas.push({ group: g, mat, elapsed: 0, duration: 0.75, active: false });
    }

    for (let i = 0; i < shardCount; i += 1) {
      const mat = new MeshStandardMaterial({
        color: '#a8efff',
        emissive: '#3ac2ff',
        emissiveIntensity: 0.65,
        roughness: 0.22,
        metalness: 0.2,
      });
      const mesh = new Mesh(this.shardGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shards.push({ mesh, mat, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, floorY: 0, life: 0, maxLife: 0.6, active: false });
    }

    for (let i = 0; i < spireCount; i += 1) {
      const mat = new MeshStandardMaterial({
        color: '#ff3b60',
        emissive: '#cc1138',
        emissiveIntensity: 1.0,
        roughness: 0.2,
        metalness: 0.25,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new Mesh(this.spireGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.spires.push({ mesh, mat, groundY: 0, targetH: 1.2, elapsed: 0, duration: 0.75, active: false });
    }
  }

  spawnRing(
    x: number,
    y: number,
    z: number,
    colorA: string,
    colorB: string,
    startScale: number,
    maxScale: number,
    duration = 0.42,
    opacity = 0.92,
    verticalFacing?: number,
  ): void {
    const slot = this.rings.find((r) => !r.active) ?? this.rings[0]!;
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.startScale = startScale;
    slot.maxScale = maxScale;
    slot.opacity = opacity;
    slot.mat.uniforms.uColorA!.value.set(colorA);
    slot.mat.uniforms.uColorB!.value.set(colorB);
    slot.mat.uniforms.uProgress!.value = 0;
    slot.mat.uniforms.uOpacity!.value = opacity;
    slot.mesh.position.set(x, y, z);
    if (verticalFacing !== undefined) {
      slot.mesh.rotation.set(0, verticalFacing, 0);
    } else {
      slot.mesh.rotation.set(-Math.PI / 2, 0, 0);
    }
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.visible = true;
  }

  spawnSlash(
    x: number,
    y: number,
    z: number,
    facingAngle: number,
    colorA: string,
    colorB: string,
    scale = 1.18,
    tiltX = 0,
  ): void {
    const slot = this.slashes.find((s) => !s.active) ?? this.slashes[0]!;
    slot.mesh.frustumCulled = false;
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = 0.25;
    slot.mat.uniforms.uColorA!.value.set(colorA);
    slot.mat.uniforms.uColorB!.value.set(colorB);
    slot.mat.uniforms.uProgress!.value = 0;
    slot.mesh.position.set(x, y, z);
    slot.mesh.rotation.set(-Math.PI / 2 + tiltX, 0, facingAngle - Math.PI / 2);
    slot.mesh.scale.setScalar(scale);
    slot.mesh.visible = true;
  }

  spawnMandala(
    x: number,
    y: number,
    z: number,
    facingAngle: number,
    colorA: string,
    colorB: string,
    radius = 1.25,
    duration = 0.72,
  ): void {
    const slot = this.mandalas.find((m) => !m.active) ?? this.mandalas[0]!;
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.mat.uniforms.uColorA!.value.set(colorA);
    slot.mat.uniforms.uColorB!.value.set(colorB);
    slot.mat.uniforms.uProgress!.value = 0;
    slot.mat.uniforms.uOpacity!.value = 0.94;
    slot.group.position.set(x, y, z);
    slot.group.rotation.set(0, facingAngle, 0);
    slot.group.scale.setScalar(radius);
    slot.group.visible = true;
  }

  spawnShards(
    x: number,
    y: number,
    z: number,
    color: string,
    emissive: string,
    count = 10,
    power = 1.0,
    floorY = 0,
  ): void {
    let spawned = 0;
    for (const s of this.shards) {
      if (s.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.2 + Math.random() * 4.4) * power;
      s.mat.color.set(color);
      s.mat.emissive.set(emissive);
      s.mesh.position.set(x + Math.cos(ang) * 0.25, y, z + Math.sin(ang) * 0.25);
      const sc = 0.55 + Math.random() * 0.95;
      s.mesh.scale.set(sc, sc * (0.7 + Math.random() * 0.7), sc * 0.85);
      s.vx = Math.cos(ang) * spd;
      s.vy = (2.6 + Math.random() * 4.0) * power;
      s.vz = Math.sin(ang) * spd;
      s.rx = (Math.random() - 0.5) * 12;
      s.ry = (Math.random() - 0.5) * 12;
      s.floorY = floorY;
      s.life = 0;
      s.maxLife = 0.45 + Math.random() * 0.35;
      s.active = true;
      s.mesh.visible = true;
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  spawnSpireRing(
    x: number,
    groundY: number,
    z: number,
    color: string,
    emissive: string,
    radius: number,
  ): void {
    const count = this.spires.length;
    for (let i = 0; i < count; i += 1) {
      const sp = this.spires[i]!;
      const ang = (i / count) * Math.PI * 2;
      sp.active = true;
      sp.elapsed = 0;
      sp.duration = 0.78;
      sp.groundY = groundY;
      sp.targetH = 0.95 + (i % 3) * 0.32;
      sp.mat.color.set(color);
      sp.mat.emissive.set(emissive);
      sp.mat.opacity = 0.92;
      sp.mesh.position.set(x + Math.cos(ang) * radius * 0.68, groundY + 0.01, z + Math.sin(ang) * radius * 0.68);
      sp.mesh.rotation.set((Math.random() - 0.5) * 0.25, ang, (i % 2 === 0 ? 1 : -1) * 0.22);
      sp.mesh.scale.set(0.75, 0.02, 0.75);
      sp.mesh.visible = true;
    }
  }

  spawnDashWake(x: number, groundY: number, z: number, facingAngle: number, colorA: string, colorB: string): void {
    this.spawnRing(x, groundY + 0.06, z, colorA, colorB, 0.35, 1.85, 0.34, 0.72);
    this.spawnRing(
      x - Math.sin(facingAngle) * 0.45,
      groundY + 0.85,
      z - Math.cos(facingAngle) * 0.45,
      colorA,
      colorB,
      0.32,
      1.3,
      0.28,
      0.62,
      facingAngle,
    );
    this.spawnShards(x, groundY + 0.16, z, colorA, colorB, 5, 0.58, groundY);
  }

  spawnStepRing(x: number, groundY: number, z: number, colorA: string, colorB: string): void {
    // Never steal an active combat VFX ring slot for a footstep dust ring!
    if (!this.rings.some((r) => !r.active)) return;
    this.spawnRing(x, groundY + 0.04, z, colorA, colorB, 0.14, 0.62, 0.24, 0.42);
  }

  reset(): void {
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const s of this.slashes) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const m of this.mandalas) {
      m.active = false;
      m.group.visible = false;
    }
    for (const sh of this.shards) {
      sh.active = false;
      sh.mesh.visible = false;
    }
    for (const sp of this.spires) {
      sp.active = false;
      sp.mesh.visible = false;
    }
  }

  update(dt: number): void {
    this.time += dt;

    for (const r of this.rings) {
      if (!r.active) continue;
      r.elapsed += dt;
      const p = r.elapsed / r.duration;
      if (p >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(r.startScale + (r.maxScale - r.startScale) * p);
      r.mat.uniforms.uTime!.value = this.time;
      r.mat.uniforms.uProgress!.value = p;
      r.mat.uniforms.uOpacity!.value = (1 - p) * r.opacity;
    }

    for (const s of this.slashes) {
      if (!s.active) continue;
      s.elapsed += dt;
      const p = s.elapsed / s.duration;
      if (p >= 1) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.mat.uniforms.uTime!.value = this.time;
      s.mat.uniforms.uProgress!.value = p;
    }

    for (const m of this.mandalas) {
      if (!m.active) continue;
      m.elapsed += dt;
      const p = m.elapsed / m.duration;
      if (p >= 1) {
        m.active = false;
        m.group.visible = false;
        continue;
      }
      m.group.children.forEach((child, idx) => {
        child.rotation.z += (idx % 2 === 0 ? 1 : -1.5) * dt * 3.2;
      });
      m.mat.uniforms.uTime!.value = this.time;
      m.mat.uniforms.uProgress!.value = p * 0.65;
      m.mat.uniforms.uOpacity!.value = (1 - p) * 0.94;
    }

    for (const sh of this.shards) {
      if (!sh.active) continue;
      sh.life += dt;
      if (sh.life >= sh.maxLife) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      sh.vy -= 13.5 * dt;
      sh.mesh.position.x += sh.vx * dt;
      sh.mesh.position.y += sh.vy * dt;
      sh.mesh.position.z += sh.vz * dt;
      sh.mesh.rotation.x += sh.rx * dt;
      sh.mesh.rotation.y += sh.ry * dt;
      if (sh.mesh.position.y < sh.floorY + 0.08 && sh.vy < 0) {
        sh.mesh.position.y = sh.floorY + 0.08;
        sh.vy = -sh.vy * 0.3;
        sh.vx *= 0.65;
        sh.vz *= 0.65;
      }
      if (sh.life / sh.maxLife > 0.65) {
        sh.mesh.scale.multiplyScalar(0.92);
      }
    }

    for (const sp of this.spires) {
      if (!sp.active) continue;
      sp.elapsed += dt;
      const p = sp.elapsed / sp.duration;
      if (p >= 1) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      const h = p < 0.2 ? sp.targetH * (p / 0.2) : sp.targetH * Math.max(0.01, 1 - (p - 0.35) / 0.65);
      sp.mesh.scale.y = Math.max(0.01, h);
      sp.mesh.position.y = sp.groundY + Math.max(0.01, h * 0.45);
      sp.mat.opacity = (1 - p) * 0.92;
    }
  }

  dispose(): void {
    this.ringGeo.dispose();
    this.hexGeo.dispose();
    this.triGeo.dispose();
    this.slashGeo.dispose();
    this.shardGeo.dispose();
    this.spireGeo.dispose();
    for (const r of this.rings) r.mat.dispose();
    for (const s of this.slashes) s.mat.dispose();
    for (const m of this.mandalas) m.mat.dispose();
    for (const sh of this.shards) sh.mat.dispose();
    for (const sp of this.spires) sp.mat.dispose();
  }
}
