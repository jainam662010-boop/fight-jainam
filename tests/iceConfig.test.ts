import { describe, expect, it } from 'vitest';
import {
  buildIceServers,
  buildRtcConfig,
  DEFAULT_STUN_SERVERS,
  hasTurnServer,
  parseTurnUrls,
} from '../src/core/iceConfig';

describe('iceConfig (TURN + STUN setup)', () => {
  it('keeps all default STUN servers when no TURN env is set', () => {
    const servers = buildIceServers({});
    expect(servers.length).toBe(DEFAULT_STUN_SERVERS.length);
    expect(hasTurnServer(servers)).toBe(false);
  });

  it('splits comma-separated VITE_TURN_URL into an array while keeping STUN servers', () => {
    const servers = buildIceServers({
      VITE_TURN_URL: ' turn:relay.example.com:80 , turns:relay.example.com:443?transport=tcp ',
      VITE_TURN_USERNAME: 'alice',
      VITE_TURN_CREDENTIAL: 'secret',
    });
    expect(servers.length).toBe(DEFAULT_STUN_SERVERS.length + 1);
    const turn = servers[servers.length - 1]!;
    expect(Array.isArray(turn.urls)).toBe(true);
    expect(turn.urls).toEqual([
      'turn:relay.example.com:80',
      'turns:relay.example.com:443?transport=tcp',
    ]);
    expect(turn.username).toBe('alice');
    expect(turn.credential).toBe('secret');
    expect(hasTurnServer(servers)).toBe(true);
  });

  it('ignores incomplete TURN credentials and preserves STUN servers', () => {
    const servers = buildIceServers({
      VITE_TURN_URL: 'turn:relay.example.com:80',
      VITE_TURN_USERNAME: 'alice',
      VITE_TURN_CREDENTIAL: '',
    });
    expect(servers.length).toBe(DEFAULT_STUN_SERVERS.length);
    expect(hasTurnServer(servers)).toBe(false);
  });

  it('sets iceTransportPolicy to relay when forceRelay is enabled', () => {
    const cfg = buildRtcConfig(
      {
        VITE_TURN_URL: 'turn:relay.example.com:80',
        VITE_TURN_USERNAME: 'u',
        VITE_TURN_CREDENTIAL: 'p',
      },
      null,
      true,
    );
    expect(cfg.iceTransportPolicy).toBe('relay');
    expect(hasTurnServer(cfg.iceServers ?? [])).toBe(true);
  });

  it('parses trimmed TURN url lists cleanly', () => {
    expect(parseTurnUrls(' turn:a:80, , turns:b:443 ')).toEqual(['turn:a:80', 'turns:b:443']);
  });
});
