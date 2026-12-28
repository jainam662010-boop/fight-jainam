/**
 * Resolve the public base path for local development and GitHub Pages.
 *
 * Priority:
 * 1. VITE_BASE_PATH — explicit override (also useful for custom domains/project pages).
 * 2. GITHUB_ACTIONS + GITHUB_REPOSITORY — `<owner>.github.io` uses `/`,
 *    every other repository is served from `/<repo>/`.
 * 3. `/` for local development and preview.
 */
export interface DeployEnvironment {
  VITE_BASE_PATH?: string;
  GITHUB_ACTIONS?: string;
  GITHUB_REPOSITORY?: string;
}

export function normalizeBasePath(raw: string): string {
  const value = raw.trim().replace(/\\/g, '/');

  if (value === '' || value === '/') return '/';
  if (value === '.' || value === './') return './';
  if (/^https?:\/\//i.test(value)) return value.endsWith('/') ? value : `${value}/`;

  const leading = value.startsWith('/') ? value : `/${value}`;
  return leading.endsWith('/') ? leading : `${leading}/`;
}

export function resolveDeployBase(env: DeployEnvironment = process.env): string {
  const explicit = env.VITE_BASE_PATH;
  if (explicit && explicit.trim() !== '') return normalizeBasePath(explicit);

  const repository = env.GITHUB_REPOSITORY?.split('/')[1]?.trim();
  if (env.GITHUB_ACTIONS === 'true' && repository) {
    return repository.toLowerCase().endsWith('.github.io') ? '/' : normalizeBasePath(repository);
  }

  return '/';
}
