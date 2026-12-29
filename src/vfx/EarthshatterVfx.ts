import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  ConeGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  Vector3,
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

function makeRingShader(innerColor: string, outerColor: string): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new Color(innerColor) },
      uColorB: { value: new Color(outerColor) },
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
        float n = vnoise(vec2(ang * 4.5 + uTime * 2.4, r * 7.0 - uTime * 4.5));
        float band = smoothstep(0.55, 0.85, r) * smoothstep(1.02, 0.82, r);
        float dissolve = smoothstep(uProgress * 0.85, uProgress * 0.85 + 0.25, n + 0.22);
        vec3 col = mix(uColorB, uColorA, smoothstep(0.65, 0.92, r));
        // Extra bright core crest for selective bloom-like glow
        col *= 1.35 + n * 0.55;
        float alpha = band * dissolve * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function makeCrackShader(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDissolve: { value: 0 },
      uOpacity: { value: 0 },
      uColorCore: { value: new Color('#e8fbff') },
      uColorEdge: { value: new Color('#36b4ff') },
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
      uniform float uDissolve;
      uniform float uOpacity;
      uniform vec3 uColorCore;
      uniform vec3 uColorEdge;
      varying vec2 vUv;
      ${NOISE_GLSL}
      void main() {
        float edge = abs(vUv.y - 0.5) * 2.0;
        float tip = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
        float n = vnoise(vec2(vUv.x * 10.0 - uTime * 3.0, vUv.y * 5.0));
        float vein = smoothstep(0.95, 0.18, edge + (n - 0.5) * 0.35);
        float mask = smoothstep(uDissolve, uDissolve + 0.25, n + 0.35);
        vec3 col = mix(uColorEdge, uColorCore, smoothstep(0.55, 0.0, edge));
        col *= 1.45;
        float alpha = vein * tip * mask * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function makeSlashShader(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uColorA: { value: new Color('#ffffff') },
      uColorB: { value: new Color('#58d2ff') },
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
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        float n = vnoise(vec2(vUv.x * 8.0 + uTime * 6.0, vUv.y * 8.0));
        float sweep = smoothstep(uProgress * 0.7, uProgress * 0.7 + 0.28, vUv.x + (n - 0.5) * 0.2);
        vec3 col = mix(uColorB, uColorA, smoothstep(0.3, 0.9, r) * 0.8 + 0.2);
        col *= 1.55;
        float alpha = (1.0 - uProgress) * sweep * smoothstep(0.2, 0.8, n + 0.35);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

interface DebrisChunk {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
  active: boolean;
}

interface SpikeSlot {
  mesh: Mesh;
  targetHeight: number;
  delay: number;
  shattered: boolean;
}

/**
 * Pooled, zero-per-cast-allocation VFX rig for Paladin's Earthshatter:
 * - Curved sword-slash arc with GLSL scrolling noise
 * - Jagged faceted ice spikes erupting in order along 6 crack branches
 * - 3D rock & ice debris chunks (no square/dot particles!) with gravity & floor bounce
 * - Custom GLSL shockwave ring + glowing ground crack decal with dissolve fade
 * - Swirling frost gathering aura around the sword hand during wind-up
 * - Automatically scales down chunk/spike count on touch/mobile devices
 */
export class EarthshatterVfx {
  readonly group = new Group();
  private readonly mobileLight: boolean;
  private readonly spikeCount: number;
  private readonly chunkCount: number;

  // Shared pooled geometries
  private readonly ringGeo = new CircleGeometry(1.0, 48);
  private readonly innerDiscGeo = new CircleGeometry(1.0, 32);
  private readonly crackBarGeo = new PlaneGeometry(1.0, 0.34);
  private readonly slashGeo = new RingGeometry(1.05, 2.55, 28, 1, -Math.PI * 0.45, Math.PI * 0.9);
  private readonly spikeGeo = new ConeGeometry(0.22, 1.0, 5);
  private readonly chunkGeo = new DodecahedronGeometry(0.16, 0);
  private readonly auraGeo = new OctahedronGeometry(0.4, 1);

  // Shared pooled shader & standard materials
  private readonly telegraphRingMat = makeRingShader('#e8fbff', '#3ac2ff');
  private readonly telegraphInnerMat = new MeshBasicMaterial({
    color: '#b8f2ff',
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly auraMat = makeRingShader('#ffffff', '#63d8ff');
  private readonly waveMatA = makeRingShader('#ffffff', '#7de8ff');
  private readonly waveMatB = makeRingShader('#a6f2ff', '#2ea4ff');
  private readonly crackMat = makeCrackShader();
  private readonly slashMat = makeSlashShader();
  private readonly spikeMat = new MeshStandardMaterial({
    color: '#a8efff',
    emissive: '#3ab8ff',
    emissiveIntensity: 0.95,
    roughness: 0.18,
    metalness: 0.25,
    transparent: true,
    opacity: 0.92,
  });
  private readonly iceChunkMat = new MeshStandardMaterial({
    color: '#c4f6ff',
    emissive: '#4ac8ff',
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.2,
  });
  private readonly rockChunkMat = new MeshStandardMaterial({
    color: '#5b6c80',
    roughness: 0.88,
    metalness: 0.08,
  });
  private readonly dustMat = new MeshBasicMaterial({
    color: '#d8f2ff',
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
  });

  // Pooled scene objects
  private readonly telegraphRing: Mesh;
  private readonly telegraphInner: Mesh;
  private readonly auraMesh: Mesh;
  private readonly waveA: Mesh;
  private readonly waveB: Mesh;
  private readonly slashMesh: Mesh;
  private readonly dustPuff: Mesh;
  private readonly crackGroup = new Group();
  private readonly spikes: SpikeSlot[] = [];
  private readonly chunks: DebrisChunk[] = [];
  private readonly scratch = new Vector3();

  // Playback state
  private windupActive = false;
  private windupElapsed = 0;
  private windupDur = 0.85;
  private impactActive = false;
  private impactElapsed = 0;
  private readonly impactDur = 2.4;
  private originX = 0;
  private originY = 0;
  private originZ = 0;
  private radius = 3.2;
  private globalTime = 0;

  constructor(mobileLight = false) {
    this.group.name = 'earthshatter_vfx_pool';
    this.mobileLight = mobileLight;
    this.spikeCount = mobileLight ? 12 : 18;
    this.chunkCount = mobileLight ? 12 : 26;

    // Telegraph ring + inner fill disc
    this.telegraphRing = new Mesh(this.ringGeo, this.telegraphRingMat);
    this.telegraphRing.rotation.x = -Math.PI / 2;
    this.telegraphRing.visible = false;
    this.telegraphInner = new Mesh(this.innerDiscGeo, this.telegraphInnerMat);
    this.telegraphInner.rotation.x = -Math.PI / 2;
    this.telegraphInner.visible = false;

    // Sword frost aura
    this.auraMesh = new Mesh(this.auraGeo, this.auraMat);
    this.auraMesh.visible = false;

    // Expanding shockwaves (dual rings for selective bloom-like glow)
    this.waveA = new Mesh(this.ringGeo, this.waveMatA);
    this.waveA.rotation.x = -Math.PI / 2;
    this.waveA.visible = false;
    this.waveB = new Mesh(this.ringGeo, this.waveMatB);
    this.waveB.rotation.x = -Math.PI / 2;
    this.waveB.visible = false;

    // Curved slash arc
    this.slashMesh = new Mesh(this.slashGeo, this.slashMat);
    this.slashMesh.rotation.x = -Math.PI / 2;
    this.slashMesh.visible = false;

    // Ground dust frost halo
    this.dustPuff = new Mesh(this.innerDiscGeo, this.dustMat);
    this.dustPuff.rotation.x = -Math.PI / 2;
    this.dustPuff.visible = false;

    // Pre-allocate 6 branching crack arms + pooled ice spikes along them
    this.crackGroup.visible = false;
    const spikesPerArm = Math.floor(this.spikeCount / 6);
    for (let arm = 0; arm < 6; arm += 1) {
      const ang = (arm / 6) * Math.PI * 2 + (arm % 2) * 0.18;
      const len = 2.0 + (arm % 3) * 0.7;
      const bar = new Mesh(this.crackBarGeo, this.crackMat);
      bar.scale.set(len, 1, 1);
      bar.rotation.x = -Math.PI / 2;
      bar.rotation.z = ang;
      bar.position.set(Math.cos(ang) * len * 0.48, 0.02, Math.sin(ang) * len * 0.48);
      this.crackGroup.add(bar);

      for (let s = 0; s < spikesPerArm; s += 1) {
        const dist = 0.52 + s * (len * 0.34);
        const targetHeight = (1.28 - s * 0.24) * (0.9 + ((arm + s) % 3) * 0.16);
        const spike = new Mesh(this.spikeGeo, this.spikeMat);
        spike.position.set(Math.cos(ang) * dist, 0.01, Math.sin(ang) * dist);
        spike.rotation.z = (s % 2 === 0 ? 1 : -1) * 0.18;
        spike.rotation.x = (arm % 2 === 0 ? 1 : -1) * 0.12;
        spike.scale.set(0.75 + s * 0.08, 0.01, 0.75 + s * 0.08);
        spike.visible = false;
        this.crackGroup.add(spike);
        this.spikes.push({ mesh: spike, targetHeight, delay: s * 0.065 + (arm % 2) * 0.02, shattered: false });
      }
    }

    // Pre-allocate 3D rock & ice debris chunks
    for (let i = 0; i < this.chunkCount; i += 1) {
      const isIce = i % 2 === 0;
      const mesh = new Mesh(this.chunkGeo, isIce ? this.iceChunkMat : this.rockChunkMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.chunks.push({ mesh, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, life: 0, maxLife: 1, active: false });
    }

    this.group.add(
      this.telegraphRing,
      this.telegraphInner,
      this.auraMesh,
      this.waveA,
      this.waveB,
      this.slashMesh,
      this.dustPuff,
      this.crackGroup,
    );
  }

  get isMobileLight(): boolean {
    return this.mobileLight;
  }

  startWindup(x: number, groundY: number, z: number, radius: number, windupSec: number): void {
    this.originX = x;
    this.originY = groundY;
    this.originZ = z;
    this.radius = radius;
    this.windupDur = Math.max(0.1, windupSec);
    this.windupElapsed = 0;
    this.windupActive = true;

    this.telegraphRing.position.set(x, groundY + 0.06, z);
    this.telegraphRing.scale.setScalar(radius);
    this.telegraphRing.visible = true;

    this.telegraphInner.position.set(x, groundY + 0.04, z);
    this.telegraphInner.scale.setScalar(radius * 0.12);
    this.telegraphInner.visible = true;

    this.auraMesh.visible = true;
    this.auraMesh.scale.setScalar(0.35);
  }

  triggerImpact(x: number, groundY: number, z: number, facingAngle: number, radius: number): void {
    this.windupActive = false;
    this.telegraphRing.visible = false;
    this.telegraphInner.visible = false;
    this.auraMesh.visible = false;

    this.originX = x;
    this.originY = groundY;
    this.originZ = z;
    this.radius = radius;
    this.impactActive = true;
    this.impactElapsed = 0;

    this.waveA.position.set(x, groundY + 0.09, z);
    this.waveA.scale.setScalar(0.6);
    this.waveA.visible = true;

    this.waveB.position.set(x, groundY + 0.13, z);
    this.waveB.scale.setScalar(0.4);
    this.waveB.visible = true;

    this.slashMesh.position.set(x, groundY + 1.05, z);
    this.slashMesh.rotation.z = facingAngle - Math.PI / 2;
    this.slashMesh.scale.setScalar(1.35);
    this.slashMesh.visible = true;

    this.dustPuff.position.set(x, groundY + 0.05, z);
    this.dustPuff.scale.setScalar(radius * 0.5);
    this.dustPuff.visible = true;

    this.crackGroup.position.set(x, groundY + 0.03, z);
    this.crackGroup.visible = true;
    for (const sp of this.spikes) {
      sp.shattered = false;
      sp.mesh.visible = true;
      sp.mesh.scale.y = 0.01;
      sp.mesh.position.y = 0.01;
    }

    this.spawnChunkBurst(x, groundY + 0.18, z, 1.0);
  }

  private spawnChunkBurst(x: number, y: number, z: number, power: number): void {
    for (let i = 0; i < this.chunks.length; i += 1) {
      const c = this.chunks[i]!;
      const ang = (i / this.chunks.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = (2.6 + Math.random() * 4.8) * power;
      c.mesh.position.set(x + Math.cos(ang) * 0.35, y, z + Math.sin(ang) * 0.35);
      const s = 0.55 + Math.random() * 0.95;
      c.mesh.scale.set(s, s * (0.7 + Math.random() * 0.8), s * 0.85);
      c.vx = Math.cos(ang) * spd;
      c.vy = (4.2 + Math.random() * 4.5) * power;
      c.vz = Math.sin(ang) * spd;
      c.rx = (Math.random() - 0.5) * 12;
      c.ry = (Math.random() - 0.5) * 12;
      c.life = 0;
      c.maxLife = 0.85 + Math.random() * 0.55;
      c.active = true;
      c.mesh.visible = true;
    }
  }

  reset(): void {
    this.windupActive = false;
    this.impactActive = false;
    this.telegraphRing.visible = false;
    this.telegraphInner.visible = false;
    this.auraMesh.visible = false;
    this.waveA.visible = false;
    this.waveB.visible = false;
    this.slashMesh.visible = false;
    this.dustPuff.visible = false;
    this.crackGroup.visible = false;
    for (const c of this.chunks) {
      c.active = false;
      c.mesh.visible = false;
    }
  }

  update(dt: number, swordAnchor: { getWorldPosition(target: Vector3): Vector3 }): void {
    this.globalTime += dt;

    if (this.windupActive) {
      this.windupElapsed += dt;
      const p = Math.min(1, this.windupElapsed / this.windupDur);
      this.telegraphRingMat.uniforms.uTime!.value = this.globalTime;
      this.telegraphRingMat.uniforms.uProgress!.value = 0.08;
      this.telegraphRingMat.uniforms.uOpacity!.value = 0.38 + p * 0.62;
      this.telegraphInner.scale.setScalar(this.radius * (0.12 + p * 0.88));
      this.telegraphInnerMat.opacity = 0.1 + p * 0.36;

      swordAnchor.getWorldPosition(this.scratch);
      this.auraMesh.position.copy(this.scratch);
      this.auraMesh.rotation.y += dt * (4 + p * 12);
      this.auraMesh.rotation.x += dt * 3;
      this.auraMesh.scale.setScalar(0.32 + p * 0.72 + Math.sin(this.globalTime * 28) * 0.06);
      this.auraMat.uniforms.uTime!.value = this.globalTime;
      this.auraMat.uniforms.uOpacity!.value = 0.48 + p * 0.52;
    }

    if (this.impactActive) {
      this.impactElapsed += dt;
      const frac = Math.min(1, this.impactElapsed / this.impactDur);

      // Shockwave rings
      const wpA = Math.min(1, this.impactElapsed / 0.48);
      this.waveA.visible = wpA < 1;
      if (this.waveA.visible) {
        this.waveA.scale.setScalar(0.6 + wpA * this.radius * 1.65);
        this.waveMatA.uniforms.uTime!.value = this.globalTime;
        this.waveMatA.uniforms.uProgress!.value = wpA;
        this.waveMatA.uniforms.uOpacity!.value = (1 - wpA) * 0.98;
      }
      const wpB = Math.min(1, this.impactElapsed / 0.62);
      this.waveB.visible = wpB < 1;
      if (this.waveB.visible) {
        this.waveB.scale.setScalar(0.4 + wpB * this.radius * 2.05);
        this.waveMatB.uniforms.uTime!.value = this.globalTime;
        this.waveMatB.uniforms.uProgress!.value = wpB;
        this.waveMatB.uniforms.uOpacity!.value = (1 - wpB) * 0.8;
      }

      // Curved slash arc
      const sp = Math.min(1, this.impactElapsed / 0.28);
      this.slashMesh.visible = sp < 1;
      if (this.slashMesh.visible) {
        this.slashMat.uniforms.uTime!.value = this.globalTime;
        this.slashMat.uniforms.uProgress!.value = sp;
      }

      // Soft dust/frost halo fading out
      const dp = Math.min(1, this.impactElapsed / 1.5);
      this.dustPuff.visible = dp < 1;
      if (this.dustPuff.visible) {
        this.dustPuff.scale.setScalar(this.radius * (0.5 + dp * 1.2));
        this.dustMat.opacity = (1 - dp) * 0.24;
      }

      // Ground crack shader dissolve + sequential ice spike eruption & shatter
      this.crackMat.uniforms.uTime!.value = this.globalTime;
      this.crackMat.uniforms.uDissolve!.value = Math.max(0, (frac - 0.55) / 0.45);
      this.crackMat.uniforms.uOpacity!.value = frac < 0.55 ? 0.95 : (1 - (frac - 0.55) / 0.45) * 0.95;

      let shatteredAny = false;
      for (const slot of this.spikes) {
        const lt = this.impactElapsed - slot.delay;
        if (lt <= 0) {
          slot.mesh.scale.y = 0.01;
          slot.mesh.position.y = 0.01;
        } else if (lt < 0.14) {
          const rise = 1 - Math.pow(1 - lt / 0.14, 3);
          const h = Math.max(0.01, slot.targetHeight * rise);
          slot.mesh.scale.y = h;
          slot.mesh.position.y = h * 0.45;
        } else if (frac > 0.58) {
          // Aftermath: shatter spikes downward & trigger secondary shard scatter once
          if (!slot.shattered) {
            slot.shattered = true;
            shatteredAny = true;
          }
          const sink = Math.min(1, (frac - 0.58) / 0.34);
          const h = Math.max(0.01, slot.targetHeight * (1 - sink));
          slot.mesh.scale.y = h;
          slot.mesh.position.y = h * 0.45;
        } else {
          slot.mesh.scale.y = slot.targetHeight;
          slot.mesh.position.y = slot.targetHeight * 0.45;
        }
      }
      if (shatteredAny) {
        this.spawnChunkBurst(this.originX, this.originY + 0.55, this.originZ, 0.55);
      }
      this.spikeMat.opacity = frac < 0.58 ? 0.92 : Math.max(0, (1 - (frac - 0.58) / 0.38) * 0.92);

      if (frac >= 1) {
        this.impactActive = false;
        this.crackGroup.visible = false;
      }
    }

    // Update tumbling 3D rock & ice debris chunks
    for (const c of this.chunks) {
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= c.maxLife) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      c.vy -= 14.5 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += c.rx * dt;
      c.mesh.rotation.y += c.ry * dt;
      if (c.mesh.position.y < this.originY + 0.08 && c.vy < 0) {
        c.mesh.position.y = this.originY + 0.08;
        c.vy = -c.vy * 0.32;
        c.vx *= 0.65;
        c.vz *= 0.65;
      }
      const tail = 1 - c.life / c.maxLife;
      if (tail < 0.35) {
        c.mesh.scale.multiplyScalar(0.94);
      }
    }
  }

  dispose(): void {
    this.ringGeo.dispose();
    this.innerDiscGeo.dispose();
    this.crackBarGeo.dispose();
    this.slashGeo.dispose();
    this.spikeGeo.dispose();
    this.chunkGeo.dispose();
    this.auraGeo.dispose();
    this.telegraphRingMat.dispose();
    this.telegraphInnerMat.dispose();
    this.auraMat.dispose();
    this.waveMatA.dispose();
    this.waveMatB.dispose();
    this.crackMat.dispose();
    this.slashMat.dispose();
    this.spikeMat.dispose();
    this.iceChunkMat.dispose();
    this.rockChunkMat.dispose();
    this.dustMat.dispose();
  }
}
