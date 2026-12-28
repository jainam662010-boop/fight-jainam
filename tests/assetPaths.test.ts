import { describe, expect, it } from 'vitest';
import { normalizeBasePath, resolveDeployBase } from '../build/basePath';
import { resolveAssetUrl } from '../src/assets/assetPaths';

describe('basePath & asset URLs', () => {
  it('normalizes repository base paths for GitHub Pages', () => {
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
    expect(normalizeBasePath('frostspire-pass')).toBe('/frostspire-pass/');
    expect(normalizeBasePath('/frostspire-pass/')).toBe('/frostspire-pass/');
    expect(normalizeBasePath('./')).toBe('./');
  });

  it('resolves deploy base from explicit override or GitHub Actions env', () => {
    expect(resolveDeployBase({ VITE_BASE_PATH: '/custom-path/' })).toBe('/custom-path/');
    expect(resolveDeployBase({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'user/frostspire-pass' })).toBe(
      '/frostspire-pass/',
    );
    expect(resolveDeployBase({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'user/user.github.io' })).toBe('/');
    expect(resolveDeployBase({})).toBe('/');
  });

  it('resolves relative asset URLs safely under subpaths', () => {
    expect(resolveAssetUrl('assets/models/ruins/waystone.glb', '/')).toBe('/assets/models/ruins/waystone.glb');
    expect(resolveAssetUrl('/assets/models/ruins/waystone.glb', '/frostspire-pass/')).toBe(
      '/frostspire-pass/assets/models/ruins/waystone.glb',
    );
    expect(resolveAssetUrl('assets/models/ruins/waystone.glb', '/frostspire-pass')).toBe(
      '/frostspire-pass/assets/models/ruins/waystone.glb',
    );
  });

  it('rejects absolute external asset URLs', () => {
    expect(() => resolveAssetUrl('https://example.com/model.glb', '/')).toThrow();
    expect(() => resolveAssetUrl('//example.com/model.glb', '/')).toThrow();
  });
});

