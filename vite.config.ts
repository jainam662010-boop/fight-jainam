import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { resolveDeployBase } from './build/basePath';

function resolveBuildVersion(): string {
  const ghSha = process.env.GITHUB_SHA?.trim();
  if (ghSha) return ghSha.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() || 'dev';
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  base: resolveDeployBase(),
  define: {
    __BUILD_VERSION__: JSON.stringify(resolveBuildVersion()),
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Three.js is intentionally the single largest runtime dependency.
    chunkSizeWarningLimit: 750,
  },
});
