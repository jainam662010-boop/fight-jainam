import { defineConfig } from 'vite';
import { resolveDeployBase } from './build/basePath';

export default defineConfig({
  base: resolveDeployBase(),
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
