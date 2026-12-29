export interface TurnEnv {
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
}

export interface SavedTurnConfig {
  readonly urls: string | string[];
  readonly username: string;
  readonly credential: string;
}

export const TURN_STORAGE_KEY = 'frostspire.turn.v1';
export const FORCE_RELAY_STORAGE_KEY = 'frostspire.forceRelay';

export const DEFAULT_STUN_SERVERS: readonly RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function parseTurnUrls(raw: string | string[]): string[] {
  const list = Array.isArray(raw) ? raw : raw.split(',');
  return list.map((u) => u.trim()).filter(Boolean);
}

/**
 * Pure helper to build WebRTC iceServers while always keeping the default STUN servers.
 * Splits comma-separated VITE_TURN_URL into an array for RTCIceServer.urls.
 */
export function buildIceServers(env?: TurnEnv, savedOverride?: SavedTurnConfig | null): RTCIceServer[] {
  const servers: RTCIceServer[] = DEFAULT_STUN_SERVERS.map((s) => ({ ...s }));

  const envUrl = env?.VITE_TURN_URL?.trim();
  const envUser = env?.VITE_TURN_USERNAME?.trim();
  const envCred = env?.VITE_TURN_CREDENTIAL?.trim();
  if (envUrl && envUser && envCred) {
    const urls = parseTurnUrls(envUrl);
    if (urls.length > 0) {
      servers.push({
        urls: urls.length === 1 ? urls[0]! : urls,
        username: envUser,
        credential: envCred,
      });
      return servers;
    }
  }

  if (savedOverride?.urls && savedOverride.username && savedOverride.credential) {
    const urls = parseTurnUrls(savedOverride.urls);
    if (urls.length > 0) {
      servers.push({
        urls: urls.length === 1 ? urls[0]! : urls,
        username: savedOverride.username.trim(),
        credential: savedOverride.credential.trim(),
      });
    }
  }

  return servers;
}

export function isForceRelayEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('forcerelay') === '1' || qs.get('forceRelay') === '1') return true;
    return window.localStorage?.getItem(FORCE_RELAY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function readSavedTurnConfig(): SavedTurnConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage?.getItem(TURN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedTurnConfig>;
    if (parsed.urls && parsed.username && parsed.credential) {
      return {
        urls: parsed.urls,
        username: parsed.username,
        credential: parsed.credential,
      };
    }
  } catch {
    // ignore malformed localStorage override
  }
  return null;
}

export function hasTurnServer(servers: readonly RTCIceServer[]): boolean {
  return servers.some((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    return urls.some((u) => /^turns?:/i.test(u));
  });
}

export function buildRtcConfig(
  env?: TurnEnv,
  savedOverride?: SavedTurnConfig | null,
  forceRelay = false,
): RTCConfiguration {
  return {
    iceServers: buildIceServers(env, savedOverride),
    iceCandidatePoolSize: 8,
    iceTransportPolicy: forceRelay ? 'relay' : 'all',
  };
}
