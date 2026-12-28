import { PMREMGenerator, type Texture, type WebGLRenderer } from 'three';

export interface EnvironmentMap {
  readonly texture: Texture;
  dispose(): void;
}

/**
 * Prefilters the painted sky into a tiny environment map once at boot. Ice
 * picks it up through the shared physical material, producing subtle sky
 * sheen without rendering a second scene or any full-screen reflections.
 */
export function createEnvironmentMap(renderer: WebGLRenderer, skyTexture: Texture): EnvironmentMap {
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromEquirectangular(skyTexture);
  pmrem.dispose();

  return {
    texture: target.texture,
    dispose: () => target.dispose(),
  };
}
