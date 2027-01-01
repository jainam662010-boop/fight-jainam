import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { Camera, Scene, WebGLRenderer } from 'three';

const GRADE_BLUR_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform float uTime;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 center = vec2(0.5);
      vec2 dir = vUv - center;
      vec3 col = texture2D(tDiffuse, vUv).rgb;

      // Dynamic radial motion blur during dashes, heavy impacts & power cinematics (0 when idle!)
      if (uBlurStrength > 0.002) {
        vec3 acc = col * 0.28;
        float stepAmt = uBlurStrength * 0.028;
        acc += texture2D(tDiffuse, vUv - dir * stepAmt * 1.0).rgb * 0.24;
        acc += texture2D(tDiffuse, vUv - dir * stepAmt * 2.0).rgb * 0.20;
        acc += texture2D(tDiffuse, vUv - dir * stepAmt * 3.0).rgb * 0.16;
        acc += texture2D(tDiffuse, vUv - dir * stepAmt * 4.0).rgb * 0.12;
        col = acc;
      }

      // Film color grading in sRGB display space (after OutputPass ACESFilmic + gamma encoding!)
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.97, 0.99, 1.03);
      vec3 highlightTint = vec3(1.03, 1.01, 0.97);
      col *= mix(shadowTint, highlightTint, smoothstep(0.18, 0.85, luma));

      // Gentle contrast curve without crushing dark armor or faces
      col = mix(col, smoothstep(0.0, 1.0, col), 0.06);

      // Subtle atmospheric vignette
      float d = length(dir * vec2(1.12, 1.0));
      float vig = 1.0 - smoothstep(0.60, 1.04, d) * 0.16;
      col *= vig;

      // Anti-banding film grain dither (barely perceptible)
      float grain = (hash(vUv * 512.0 + fract(uTime)) - 0.5) * 0.012;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/**
 * Fused single-pass post-processing pipeline providing cinematic color grading
 * and dynamic radial motion blur bursts on dashes/impacts/power cinematics.
 * Disabled automatically on Low quality (mobile) for maximum FPS.
 */
export class PostFX {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private outputPass: OutputPass | null = null;
  private gradePass: ShaderPass | null = null;
  private enabled = false;
  private blurStrength = 0;
  private time = 0;

  constructor(private readonly renderer: WebGLRenderer) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  kickBlur(amount: number): void {
    this.blurStrength = Math.max(this.blurStrength, Math.min(1.0, amount));
  }

  setViewport(width: number, height: number, pixelRatio: number): void {
    if (!this.composer) return;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
  }

  render(scene: Scene, camera: Camera, dt: number): void {
    this.time += dt;
    this.blurStrength *= Math.exp(-8.5 * Math.min(Math.max(dt, 0), 0.1));
    if (this.blurStrength < 0.002) this.blurStrength = 0;

    if (!this.enabled) {
      this.renderer.render(scene, camera);
      return;
    }

    if (!this.composer || !this.renderPass || !this.outputPass || !this.gradePass) {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(scene, camera);
      // OutputPass applies ACESFilmic tone mapping + linear->sRGB gamma encoding so characters never render dark!
      this.outputPass = new OutputPass();
      this.gradePass = new ShaderPass(GRADE_BLUR_SHADER);
      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.outputPass);
      this.composer.addPass(this.gradePass);
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.gradePass.uniforms.uBlurStrength!.value = this.blurStrength;
    this.gradePass.uniforms.uTime!.value = this.time;
    this.composer.render();
  }

  dispose(): void {
    this.composer?.dispose();
    this.composer = null;
    this.renderPass = null;
    this.outputPass = null;
    this.gradePass = null;
  }
}
