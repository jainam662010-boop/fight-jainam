import {
  ACESFilmicToneMapping,
  PCFSoftShadowMap,
  SRGBColorSpace,
  WebGLRenderer,
  type Camera,
  type Scene,
} from 'three';
import { PostFX } from './PostFX';

export class WebGLUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('WebGL could not be initialised on this device.');
    this.name = 'WebGLUnavailableError';
    this.cause = cause;
  }
}

export interface RendererMetrics {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly points: number;
  readonly lines: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
}

export interface GlRendererInfo {
  readonly vendor: string;
  readonly renderer: string;
  readonly version: string;
}

export interface RendererOptions {
  antialias: boolean;
}

/**
 * Owns the WebGL renderer and its colour/tone-mapping setup. Its pixel ratio
 * and canvas backing size are driven by the quality preset and viewport.
 */
export class RendererHost {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly antialias: boolean;
  readonly postFX: PostFX;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions) {
    this.canvas = canvas;
    this.antialias = options.antialias;

    try {
      this.renderer = new WebGLRenderer({
        canvas,
        antialias: options.antialias,
        alpha: false,
        depth: true,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch (error) {
      throw new WebGLUnavailableError(error);
    }

    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.setClearColor('#abc6dc', 1);
    this.postFX = new PostFX(this.renderer);
  }

  setViewport(width: number, height: number, pixelRatio: number): void {
    const safeWidth = Math.max(1, Math.floor(width));
    const safeHeight = Math.max(1, Math.floor(height));
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(safeWidth, safeHeight, false);
    this.postFX.setViewport(safeWidth, safeHeight, pixelRatio);
  }

  render(scene: Scene, camera: Camera, dt = 1 / 60): void {
    this.postFX.render(scene, camera, dt);
  }

  get maxAnisotropy(): number {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  get metrics(): RendererMetrics {
    const info = this.renderer.info;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      lines: info.render.lines,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
    };
  }

  get glInfo(): GlRendererInfo {
    const gl = this.renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      vendor: debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)) : String(gl.getParameter(gl.VENDOR)),
      renderer: debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER)),
      version: String(gl.getParameter(gl.VERSION)),
    };
  }

  dispose(): void {
    this.postFX.dispose();
    this.renderer.dispose();
  }
}
