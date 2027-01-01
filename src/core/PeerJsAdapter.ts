import Peer, { type DataConnection } from 'peerjs';
import type { GameNetworkAdapter, NetworkRole } from './GameNetworkAdapter';
import {
  buildRtcConfig,
  hasTurnServer,
  isForceRelayEnabled,
  readSavedTurnConfig,
} from './iceConfig';
import type { MapId } from '../arena/maps';
import {
  getQuickMatchSlotId,
  HEARTBEAT_INTERVAL_MS,
  HeartbeatMonitor,
  nextQuickMatchSlot,
  parseSyncedMapId,
} from './onlineReliability';
import { sanitizeCommand, type PlayerInputCommand } from './InputCommand';
import type { MatchSimSnapshot } from './SimulationState';

export type NetworkStatus =
  | 'idle'
  | 'hosting'
  | 'connecting'
  | 'searching'
  | 'no-match'
  | 'connected'
  | 'full'
  | 'not-found'
  | 'disconnected'
  | 'error';

type NetMessage =
  | { readonly type: 'input'; readonly cmd: PlayerInputCommand }
  | { readonly type: 'snapshot'; readonly snapshot: MatchSimSnapshot }
  | { readonly type: 'pick'; readonly id: string; readonly locked: boolean; readonly name?: string }
  | { readonly type: 'map'; readonly mapId: MapId }
  | { readonly type: 'ready' }
  | { readonly type: 'rematch' }
  | { readonly type: 'match_reset' }
  | { readonly type: 'leave' }
  | { readonly type: 'full' }
  | { readonly type: 'ping'; readonly t: number }
  | { readonly type: 'pong'; readonly t: number }
  | { readonly type: 'fps'; readonly fps: number }
  | { readonly type: 'bg'; readonly hidden: boolean };

const ROOM_PREFIX = 'frostspire-arena-';
const CONNECT_TIMEOUT_MS = 20000;

function makePeerConfig() {
  const rtcConfig = buildRtcConfig(
    {
      VITE_TURN_URL: import.meta.env.VITE_TURN_URL as string | undefined,
      VITE_TURN_USERNAME: import.meta.env.VITE_TURN_USERNAME as string | undefined,
      VITE_TURN_CREDENTIAL: import.meta.env.VITE_TURN_CREDENTIAL as string | undefined,
    },
    readSavedTurnConfig(),
    isForceRelayEnabled(),
  );
  return { config: rtcConfig };
}

/**
 * WebRTC PeerJS implementation of GameNetworkAdapter.
 * - Host runs the authoritative 60 Hz simulation and sends snapshots.
 * - Guest sends sanitized input commands and smoothly reconciles snapshots.
 * - Handles wrong code, full room, disconnect, and phone backgrounding.
 */
export class PeerJsAdapter implements GameNetworkAdapter {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private remoteInputHandler: ((cmd: PlayerInputCommand) => void) | null = null;
  private remoteSnapshotHandler: ((snapshot: MatchSimSnapshot) => void) | null = null;
  private remotePickHandler: ((id: string, locked: boolean, name?: string) => void) | null = null;
  private remoteMapHandler: ((mapId: MapId) => void) | null = null;
  private remoteReadyHandler: (() => void) | null = null;
  private remoteRematchHandler: (() => void) | null = null;
  private remoteMatchResetHandler: (() => void) | null = null;
  private remoteLeaveHandler: (() => void) | null = null;
  private statusHandler: ((status: NetworkStatus, message: string) => void) | null = null;
  private debugLogHandler: ((lines: readonly string[]) => void) | null = null;
  private readonly debugLines: string[] = [];
  private debugStartMs = Date.now();
  private _role: NetworkRole = 'local';
  private quickMatchSlotIndex: number | null = null;
  private connectTimer: number | null = null;
  private statusTickTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private readonly heartbeat = new HeartbeatMonitor();
  private _routeMode: 'direct' | 'relay' | 'checking' = 'checking';
  private _statsRttMs: number | null = null;
  private _remoteFps: number | null = null;
  private connectStartMs = 0;
  private readonly onVisibility = (): void => {
    this.send({ type: 'bg', hidden: document.hidden });
  };

  get role(): NetworkRole {
    return this._role;
  }

  get routeMode(): 'direct' | 'relay' | 'checking' {
    return this._routeMode;
  }

  get rttMs(): number | null {
    return this.heartbeat.rttMs ?? this._statsRttMs;
  }

  get remoteFps(): number | null {
    return this._remoteFps;
  }

  onStatus(handler: (status: NetworkStatus, message: string) => void): void {
    this.statusHandler = handler;
  }

  onDebugLog(handler: (lines: readonly string[]) => void): void {
    this.debugLogHandler = handler;
    handler(this.debugLines);
  }

  getDebugLines(): readonly string[] {
    return this.debugLines;
  }

  private resetLog(label: string): void {
    this.debugStartMs = Date.now();
    this.debugLines.length = 0;
    const cfg = makePeerConfig().config;
    const servers = cfg.iceServers ?? [];
    const turnOn = hasTurnServer(servers);
    const turnUrls = servers
      .flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]))
      .filter((u) => /^turns?:/i.test(u));
    const build = typeof __BUILD_VERSION__ === 'string' ? __BUILD_VERSION__ : 'dev';
    this.log(
      `START ${label} (build=${build} ua=${/Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop'} turn=${turnOn ? 'YES' : 'NO'} turnUrls=${turnUrls.length} policy=${cfg.iceTransportPolicy ?? 'all'})`,
    );
    if (turnUrls.length > 0) {
      this.log(`TURN urls=${turnUrls.join(',')}`);
    }
  }

  private log(msg: string): void {
    const dt = ((Date.now() - this.debugStartMs) / 1000).toFixed(2);
    const line = `[+${dt}s] ${msg}`;
    this.debugLines.push(line);
    if (this.debugLines.length > 40) this.debugLines.shift();
    console.info('[NetDebug]', line);
    this.debugLogHandler?.(this.debugLines);
  }

  private emitStatus(status: NetworkStatus, message: string): void {
    this.log(`STATUS ${status}: ${message}`);
    this.statusHandler?.(status, message);
  }

  private clearTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.statusTickTimer !== null) {
      window.clearInterval(this.statusTickTimer);
      this.statusTickTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  host(code: string): void {
    this.dispose();
    const roomId = `${ROOM_PREFIX}${code.trim().toUpperCase()}`;
    this._role = 'host';
    this.resetLog(`HOST ${roomId}`);
    this.emitStatus('hosting', `Creating room ${code.toUpperCase()}…`);

    const peer = new Peer(roomId, makePeerConfig());
    this.peer = peer;
    document.addEventListener('visibilitychange', this.onVisibility);

    peer.on('open', (id) => {
      this.log(`peer.open id=${id}`);
      this.emitStatus('hosting', `Room ${code.toUpperCase()} LIVE — keep this tab open & share code.`);
    });

    peer.on('disconnected', () => {
      this.log('peer.disconnected (signaling WS dropped)');
      this.emitStatus('hosting', 'Signaling dropped — reconnecting…');
      try {
        peer.reconnect();
      } catch {
        // ignore
      }
    });

    peer.on('close', () => this.log('peer.close'));

    peer.on('connection', (incoming) => {
      this.log(`peer.connection from=${incoming.peer}`);
      if (this.conn && this.conn.open) {
        // Enforce 1v1: reject extra connections with explicit 'full' message.
        incoming.on('open', () => {
          incoming.send({ type: 'full' } satisfies NetMessage);
          window.setTimeout(() => incoming.close(), 150);
        });
        return;
      }
      this.conn = incoming;
      this.wireConnection(incoming);
    });

    peer.on('error', (err) => {
      this.log(`peer.error type=${err.type} msg=${err.message}`);
      if (err.type === 'unavailable-id') {
        this.emitStatus('full', `Room ${code.toUpperCase()} already exists. Try another code.`);
      } else {
        this.emitStatus('error', `Connection error: ${err.message || err.type}`);
      }
    });
  }

  /**
   * Real 2-player quick matchmaking with zero backend server:
   * - Rotates across QUICKMATCH_SLOTS (1..4) so multiple matches can run simultaneously.
   * - First player claims the slot and waits up to 14s.
   * - Second player hits 'unavailable-id' and dials that slot as guest.
   * - If that slot is already in a match ('full'), automatically advances to the next slot.
   */
  quickMatch(slotIndex = 0): void {
    this.dispose();
    const slotId = getQuickMatchSlotId(slotIndex);
    this.quickMatchSlotIndex = slotIndex;
    this._role = 'host';
    this.connectStartMs = Date.now();
    this.resetLog(`QUICKMATCH claim=${slotId} (slot ${slotIndex + 1})`);
    this.emitStatus('searching', 'Looking for an opponent…');

    const peer = new Peer(slotId, makePeerConfig());
    this.peer = peer;
    document.addEventListener('visibilitychange', this.onVisibility);

    this.statusTickTimer = window.setInterval(() => {
      if (this.conn?.open) return;
      const secs = Math.round((Date.now() - this.connectStartMs) / 1000);
      this.emitStatus('searching', `Looking for an opponent… (${secs}s)`);
    }, 1000);

    this.connectTimer = window.setTimeout(() => {
      if (!this.conn?.open) {
        this.dispose();
        this.emitStatus('no-match', 'No player available right now. Try again or create a room.');
      }
    }, 14000);

    peer.on('open', (id) => {
      this.log(`qm host peer.open id=${id}`);
      this.emitStatus('searching', 'Waiting for another player to click Play Online…');
    });

    peer.on('connection', (incoming) => {
      this.log(`qm host peer.connection from=${incoming.peer}`);
      if (this.conn && this.conn.open) {
        incoming.on('open', () => {
          incoming.send({ type: 'full' } satisfies NetMessage);
          window.setTimeout(() => incoming.close(), 150);
        });
        return;
      }
      this.conn = incoming;
      this.wireConnection(incoming);
    });

    peer.on('error', (err) => {
      this.log(`qm peer.error type=${err.type} msg=${err.message}`);
      if (err.type === 'unavailable-id') {
        // Another player is already using this slot — dial them as guest.
        // If they are already in a match, wireConnection() receives 'full' and rotates to the next slot!
        this.clearTimer();
        try {
          peer.destroy();
        } catch {
          // ignore
        }
        this.peer = null;
        this._role = 'guest';
        this.emitStatus('connecting', 'Opponent found! Connecting…');

        const guestPeer = new Peer(makePeerConfig());
        this.peer = guestPeer;
        this.connectTimer = window.setTimeout(() => {
          if (!this.conn?.open) {
            this.dispose();
            this.emitStatus('no-match', 'Connection failed after 20s (NAT/firewall). Tap Retry or try same Wi-Fi.');
          }
        }, CONNECT_TIMEOUT_MS);

        guestPeer.on('open', (id) => {
          this.log(`qm guest peer.open id=${id} -> dial ${slotId}`);
          const conn = guestPeer.connect(slotId, { reliable: true });
          this.conn = conn;
          this.wireConnection(conn);
        });
        guestPeer.on('error', (gErr) => {
          this.log(`qm guest peer.error type=${gErr.type} msg=${gErr.message}`);
          this.clearTimer();
          if (gErr.type === 'peer-unavailable') {
            this.dispose();
            this.emitStatus('no-match', 'No player available right now. Please try again.');
          } else {
            this.emitStatus('error', `Match error: ${gErr.message || gErr.type}`);
          }
        });
        return;
      }
      this.clearTimer();
      this.emitStatus('error', `Signaling error: ${err.message || err.type}`);
    });
  }

  join(code: string): void {
    this.dispose();
    const clean = code.trim().toUpperCase();
    const targetId = `${ROOM_PREFIX}${clean}`;
    this._role = 'guest';
    this.resetLog(`JOIN ${targetId}`);
    this.emitStatus('connecting', `Connecting to room ${clean}…`);

    const peer = new Peer(makePeerConfig());
    this.peer = peer;
    document.addEventListener('visibilitychange', this.onVisibility);

    this.connectStartMs = Date.now();
    this.statusTickTimer = window.setInterval(() => {
      if (this.conn?.open) return;
      const secs = Math.round((Date.now() - this.connectStartMs) / 1000);
      this.emitStatus('connecting', `Connecting to ${clean}… (${secs}s)`);
    }, 1000);

    this.connectTimer = window.setTimeout(() => {
      if (!this.conn?.open) {
        this.emitStatus('not-found', `Connection failed after 20s reaching ${clean}. Tap Retry or check code/TURN.`);
        this.dispose();
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', (id) => {
      const secs = ((Date.now() - this.connectStartMs) / 1000).toFixed(1);
      this.log(`guest peer.open id=${id} -> dial ${targetId}`);
      this.emitStatus('connecting', `Signaling ready (${secs}s) — dialing ${clean}…`);
      const conn = peer.connect(targetId, { reliable: true });
      this.conn = conn;
      this.wireConnection(conn);
    });

    peer.on('error', (err) => {
      this.log(`guest peer.error type=${err.type} msg=${err.message}`);
      this.clearTimer();
      if (err.type === 'peer-unavailable') {
        this.emitStatus('not-found', `Room ${clean} not found. Check the code.`);
      } else {
        this.emitStatus('error', `Connection error: ${err.message || err.type}`);
      }
    });
  }

  private wireConnection(conn: DataConnection): void {
    this.log(`conn.wired peer=${conn.peer} reliable=${String(conn.reliable)}`);
    // Hard 20s handshake cap on BOTH host and guest so connections never hang indefinitely.
    if (this._role === 'host') {
      this.clearTimer();
      this.connectTimer = window.setTimeout(() => {
        if (!conn.open) {
          this.log('host handshake timed out (20s)');
          this.emitStatus('error', 'Connection failed after 20s. Try Retry or check TURN relay.');
        }
      }, CONNECT_TIMEOUT_MS);
    }

    const reportSelectedPair = (pc: RTCPeerConnection | undefined) => {
      if (!pc?.getStats) return;
      void pc
        .getStats()
        .then((stats) => {
          let activePair: Record<string, unknown> | null = null;
          stats.forEach((s) => {
            if (s.type === 'candidate-pair' && (s.state === 'succeeded' || s.nominated)) {
              activePair = s as unknown as Record<string, unknown>;
            }
          });
          if (!activePair) return;
          const localId = String(activePair['localCandidateId'] ?? '');
          const remoteId = String(activePair['remoteCandidateId'] ?? '');
          const local = stats.get(localId) as Record<string, unknown> | undefined;
          const remote = stats.get(remoteId) as Record<string, unknown> | undefined;
          const lType = String(local?.['candidateType'] ?? '?');
          const rType = String(remote?.['candidateType'] ?? '?');
          const proto = String(local?.['protocol'] ?? activePair['protocol'] ?? '?');
          const rttSec = Number(activePair['currentRoundTripTime']);
          if (Number.isFinite(rttSec)) {
            this._statsRttMs = Math.round(rttSec * 1000);
          }
          const pingText = this._statsRttMs !== null ? `${this._statsRttMs}ms` : '?ms';
          const mode: 'relay' | 'direct' = lType === 'relay' || rType === 'relay' ? 'relay' : 'direct';
          this._routeMode = mode;
          this.log(`SELECTED PAIR (${mode}): local=${lType} remote=${rType} proto=${proto} ping=${pingText}`);
          this.emitStatus('connected', `Connected (${mode}) · ${pingText}`);
        })
        .catch(() => { });
    };

    conn.on('open', () => {
      this.log('conn.open (DataChannel READY)');
      this.clearTimer();
      this.heartbeat.start(Date.now());
      this.heartbeatTimer = window.setInterval(() => {
        if (!this.conn?.open) return;
        const now = Date.now();
        if (this.heartbeat.isTimedOut(now)) {
          this.log('heartbeat timeout (>6s silent)');
          this.clearTimer();
          this.emitStatus('disconnected', 'Opponent connection timed out.');
          return;
        }
        this.send({ type: 'ping', t: now });
      }, HEARTBEAT_INTERVAL_MS);
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      this.emitStatus('connected', 'Connected! Checking route…');
      reportSelectedPair(pc);
      window.setTimeout(() => reportSelectedPair(pc), 1200);
    });

    // Surface WebRTC ICE state changes & candidate types so network/NAT issues are visible immediately.
    const attachPcListeners = () => {
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      if (!pc) return false;
      this.log(`pc ready sig=${pc.signalingState} ice=${pc.iceConnectionState} gather=${pc.iceGatheringState}`);
      const candCounts = { host: 0, srflx: 0, relay: 0, errors: 0 };
      pc.addEventListener('signalingstatechange', () => {
        this.log(`pc.signalingState=${pc.signalingState}`);
      });
      pc.addEventListener('icecandidateerror', (ev) => {
        const err = ev as RTCPeerConnectionIceErrorEvent;
        candCounts.errors += 1;
        this.log(`ice.error code=${err.errorCode} url=${err.url || '(none)'} text=${err.errorText || ''}`);
      });
      pc.addEventListener('icecandidate', (ev) => {
        if (ev.candidate) {
          const t = ev.candidate.type ?? '?';
          if (t === 'host' || t === 'srflx' || t === 'relay') candCounts[t] += 1;
          this.log(`ice.cand type=${t} proto=${ev.candidate.protocol ?? '?'} addr=${ev.candidate.address ?? 'hidden'}`);
        } else {
          this.log(`ice.cand END (host=${candCounts.host} srflx=${candCounts.srflx} relay=${candCounts.relay} errors=${candCounts.errors})`);
        }
      });
      pc.addEventListener('icegatheringstatechange', () => {
        this.log(`pc.iceGatheringState=${pc.iceGatheringState}`);
        if (pc.iceGatheringState === 'gathering') {
          this.emitStatus('connecting', 'Gathering network routes (ICE)…');
        } else if (pc.iceGatheringState === 'complete') {
          this.log(`ICE SUMMARY: host=${candCounts.host} srflx=${candCounts.srflx} relay=${candCounts.relay} errors=${candCounts.errors}`);
        }
      });
      pc.addEventListener('connectionstatechange', () => {
        this.log(`pc.connectionState=${pc.connectionState}`);
      });
      pc.addEventListener('iceconnectionstatechange', () => {
        this.log(`pc.iceConnectionState=${pc.iceConnectionState}`);
        if (pc.iceConnectionState === 'checking') {
          this.emitStatus('connecting', 'Negotiating direct connection…');
        } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          if (!conn.open) {
            this.emitStatus('connecting', 'Direct link found — opening game channel…');
          }
        } else if (pc.iceConnectionState === 'failed') {
          void pc.getStats().then((stats) => {
            stats.forEach((s) => {
              if (s.type === 'candidate-pair' && s.state === 'failed') {
                this.log(`stats failed pair proto=${String((s as Record<string, unknown>).protocol ?? '?')}`);
              }
            });
          }).catch(() => { });
          this.emitStatus(
            'error',
            'Blocked by carrier NAT / firewall (5G ↔ Wi-Fi). Connect both devices to the same Wi-Fi/hotspot, or add a TURN relay.',
          );
        } else if (pc.iceConnectionState === 'disconnected') {
          this.emitStatus('connecting', 'Network hiccup — waiting to recover…');
        }
      });
      return true;
    };
    if (!attachPcListeners()) {
      window.setTimeout(attachPcListeners, 120);
      window.setTimeout(attachPcListeners, 600);
    }

    conn.on('data', (raw) => {
      const msg = raw as NetMessage | null;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;
      this.heartbeat.recordMessage(Date.now());
      if (msg.type === 'ping') {
        this.send({ type: 'pong', t: msg.t });
        return;
      }
      if (msg.type === 'pong') {
        this.heartbeat.recordPong(msg.t, Date.now());
        return;
      }
      if (msg.type === 'fps') {
        if (Number.isFinite(msg.fps) && msg.fps >= 0 && msg.fps <= 360) {
          this._remoteFps = Math.round(msg.fps);
        }
        return;
      }
      if (msg.type === 'input' && this._role === 'host') {
        this.remoteInputHandler?.(sanitizeCommand(msg.cmd));
      } else if (msg.type === 'snapshot' && this._role === 'guest') {
        this.remoteSnapshotHandler?.(msg.snapshot);
      } else if (msg.type === 'pick') {
        this.remotePickHandler?.(msg.id, msg.locked, msg.name);
      } else if (msg.type === 'map') {
        const validMap = parseSyncedMapId(msg.mapId);
        if (validMap) this.remoteMapHandler?.(validMap);
      } else if (msg.type === 'ready') {
        this.remoteReadyHandler?.();
      } else if (msg.type === 'rematch') {
        this.remoteRematchHandler?.();
      } else if (msg.type === 'match_reset' && this._role === 'guest') {
        this.remoteMatchResetHandler?.();
      } else if (msg.type === 'leave') {
        this.clearTimer();
        this.remoteLeaveHandler?.();
        this.emitStatus('disconnected', 'Opponent left the match.');
      } else if (msg.type === 'full') {
        this.clearTimer();
        if (this.quickMatchSlotIndex !== null) {
          const next = nextQuickMatchSlot(this.quickMatchSlotIndex);
          if (next !== null) {
            this.log(`qm slot ${this.quickMatchSlotIndex + 1} busy — rotating to slot ${next + 1}`);
            this.quickMatch(next);
            return;
          }
        }
        this.emitStatus('full', 'That room is already full (1v1 only).');
        this.dispose();
      } else if (msg.type === 'bg') {
        this.emitStatus('connected', msg.hidden ? 'Opponent went to background…' : 'Opponent is back!');
      }
    });

    conn.on('close', () => {
      this.log('conn.close');
      this.clearTimer();
      this.emitStatus('disconnected', 'Opponent disconnected.');
    });

    conn.on('error', (err) => {
      this.log(`conn.error ${String(err)}`);
      this.clearTimer();
      this.emitStatus('disconnected', 'Connection lost.');
    });
  }

  private send(msg: NetMessage): void {
    if (this.conn?.open) {
      this.conn.send(msg);
    }
  }

  sendGuestInput(cmd: PlayerInputCommand): void {
    if (this._role === 'guest') {
      this.send({ type: 'input', cmd });
    }
  }

  sendHostSnapshot(snapshot: MatchSimSnapshot): void {
    if (this._role === 'host') {
      this.send({ type: 'snapshot', snapshot });
    }
  }

  sendPick(id: string, locked: boolean, name?: string): void {
    this.send({ type: 'pick', id, locked, name });
  }

  sendMap(mapId: MapId): void {
    if (this._role === 'host') {
      this.send({ type: 'map', mapId });
    }
  }

  sendReady(): void {
    this.send({ type: 'ready' });
  }

  sendRematch(): void {
    this.send({ type: 'rematch' });
  }

  sendMatchReset(): void {
    if (this._role === 'host') {
      this.send({ type: 'match_reset' });
    }
  }

  sendLeave(): void {
    this.send({ type: 'leave' });
  }

  sendFps(fps: number): void {
    if (this.conn?.open && Number.isFinite(fps)) {
      this.send({ type: 'fps', fps: Math.round(fps) });
    }
  }

  onRemoteInput(handler: (cmd: PlayerInputCommand) => void): void {
    this.remoteInputHandler = handler;
  }

  onRemoteSnapshot(handler: (snapshot: MatchSimSnapshot) => void): void {
    this.remoteSnapshotHandler = handler;
  }

  onRemotePick(handler: (id: string, locked: boolean, name?: string) => void): void {
    this.remotePickHandler = handler;
  }

  onRemoteMap(handler: (mapId: MapId) => void): void {
    this.remoteMapHandler = handler;
  }

  onRemoteReady(handler: () => void): void {
    this.remoteReadyHandler = handler;
  }

  onRemoteRematch(handler: () => void): void {
    this.remoteRematchHandler = handler;
  }

  onRemoteMatchReset(handler: () => void): void {
    this.remoteMatchResetHandler = handler;
  }

  onRemoteLeave(handler: () => void): void {
    this.remoteLeaveHandler = handler;
  }

  dispose(): void {
    this.clearTimer();
    document.removeEventListener('visibilitychange', this.onVisibility);
    try {
      this.conn?.close();
    } catch {
      // ignore
    }
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.conn = null;
    this.peer = null;
    this.quickMatchSlotIndex = null;
    this._routeMode = 'checking';
    this._statsRttMs = null;
    this._remoteFps = null;
    this._role = 'local';
  }
}
