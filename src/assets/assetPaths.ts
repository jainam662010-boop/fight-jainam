/**
 * Every runtime asset URL goes through this helper. Vite injects `BASE_URL`
 * from `vite.config.ts`, so the same build works at `/` locally and under a
 * GitHub Pages repository subpath such as `/frostspire-pass/`.
 */
export function resolveAssetUrl(relativePath: string, baseUrl: string = import.meta.env.BASE_URL): string {
  const trimmed = relativePath.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) {
    throw new Error(`Asset paths must be local and relative, received "${relativePath}".`);
  }

  const cleanPath = trimmed.replace(/^\/+/, '');
  const base = baseUrl === '' ? '/' : baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

  return `${base}${cleanPath}`;
}
