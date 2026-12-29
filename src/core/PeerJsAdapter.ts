import Peer, { type DataConnection } from 'peerjs';
import type { GameNetworkAdapter, NetworkRole } from './GameNetworkAdapter';
import { sanitizeCommand, type PlayerInputCommand } from './InputCommand';
import type { MatchSimSnapshot } from './SimulationState';

export type NetworkStatus =
  | 'idle'
  | 'hosting'
  | 'connecting'
  | 'connected'
  | 'full'
  | 'not-found'
  | 'disconnected'
  | 'error';

type NetMessage =
  | { readonly type: 'input'; readonly cmd: PlayerInputCommand }
  | { readonly type: 'snapshot'; readonly snapshot: MatchSimSnapshot }
  | { readonly type: 'pick'; readonly id: string; readonly locked: boolean; readonly name?: string }
  | { readonly type: 'ready' }
  | { readonly type: 'rematch' }
  | { readonly type: 'leave' }
  | { readonly type: 'full' }
  | { readonly type: 'bg'; readonly hidden: boolean };

const ROOM_PREFIX = 'frostspire-arena-';

const PEER_CONFIG = {
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  },
};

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
  private remoteReadyHandler: (() => void) | null = null;
  private remoteRematchHandler: (() => void) | null = null;
  private remoteLeaveHandler: (() => void) | null = null;
  private statusHandler: ((status: NetworkStatus, message: string) => void) | null = null;
  private _role: NetworkRole = 'local';
  private connectTimer: number | null = null;
  private statusTickTimer: number | null = null;
  private connectStartMs = 0;
  private readonly onVisibility = (): void => {
    this.send({ type: 'bg', hidden: document.hidden });
  };

  get role(): NetworkRole {
    return this._role;
  }

  onStatus(handler: (status: NetworkStatus, message: string) => void): void {
    this.statusHandler = handler;
  }

  private emitStatus(status: NetworkStatus, message: string): void {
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
  }

  host(code: string): void {
    this.dispose();
    const roomId = `${ROOM_PREFIX}${code.trim().toUpperCase()}`;
    this._role = 'host';
    this.emitStatus('hosting', `Creating room ${code.toUpperCase()}…`);

    const peer = new Peer(roomId, PEER_CONFIG);
    this.peer = peer;
    document.addEventListener('visibilitychange', this.onVisibility);

    peer.on('open', () => {
      this.emitStatus('hosting', `Room ${code.toUpperCase()} LIVE — keep this tab open & share code.`);
    });

    peer.on('disconnected', () => {
      this.emitStatus('hosting', 'Signaling dropped — reconnecting…');
      try {
        peer.reconnect();
      } catch {
        // ignore
      }
    });

    peer.on('connection', (incoming) => {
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
      if (err.type === 'unavailable-id') {
        this.emitStatus('full', `Room ${code.toUpperCase()} already exists. Try another code.`);
      } else {
        this.emitStatus('error', `Connection error: ${err.message || err.type}`);
      }
    });
  }

  join(code: string): void {
    this.dispose();
    const clean = code.trim().toUpperCase();
    const targetId = `${ROOM_PREFIX}${clean}`;
    this._role = 'guest';
    this.emitStatus('connecting', `Connecting to room ${clean}…`);

    const peer = new Peer(PEER_CONFIG);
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
        this.emitStatus('not-found', `Timed out reaching ${clean} (18s). Check code or try same Wi-Fi/hotspot.`);
        this.dispose();
      }
    }, 18000);

    peer.on('open', () => {
      const secs = ((Date.now() - this.connectStartMs) / 1000).toFixed(1);
      this.emitStatus('connecting', `Signaling ready (${secs}s) — dialing ${clean}…`);
      const conn = peer.connect(targetId, { reliable: true });
      this.conn = conn;
      this.wireConnection(conn);
    });

    peer.on('error', (err) => {
      this.clearTimer();
      if (err.type === 'peer-unavailable') {
        this.emitStatus('not-found', `Room ${clean} not found. Check the code.`);
      } else {
        this.emitStatus('error', `Connection error: ${err.message || err.type}`);
      }
    });
  }

  private wireConnection(conn: DataConnection): void {
    conn.on('open', () => {
      this.clearTimer();
      this.emitStatus('connected', 'Connected! Match starting.');
    });

    // Surface WebRTC ICE state changes so network/NAT issues are visible immediately.
    const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
    if (pc) {
      pc.addEventListener('iceconnectionstatechange', () => {
        if (pc.iceConnectionState === 'checking') {
          this.emitStatus('connecting', 'Negotiating direct connection…');
        } else if (pc.iceConnectionState === 'failed') {
          this.emitStatus('error', 'Network blocked P2P (NAT/firewall). Try same Wi-Fi or hotspot.');
        }
      });
    }

    conn.on('data', (raw) => {
      const msg = raw as NetMessage | null;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;
      if (msg.type === 'input' && this._role === 'host') {
        this.remoteInputHandler?.(sanitizeCommand(msg.cmd));
      } else if (msg.type === 'snapshot' && this._role === 'guest') {
        this.remoteSnapshotHandler?.(msg.snapshot);
      } else if (msg.type === 'pick') {
        this.remotePickHandler?.(msg.id, msg.locked, msg.name);
      } else if (msg.type === 'ready') {
        this.remoteReadyHandler?.();
      } else if (msg.type === 'rematch') {
        this.remoteRematchHandler?.();
      } else if (msg.type === 'leave') {
        this.clearTimer();
        this.remoteLeaveHandler?.();
        this.emitStatus('disconnected', 'Opponent left the match.');
      } else if (msg.type === 'full') {
        this.clearTimer();
        this.emitStatus('full', 'That room is already full (1v1 only).');
        this.dispose();
      } else if (msg.type === 'bg') {
        this.emitStatus('connected', msg.hidden ? 'Opponent went to background…' : 'Opponent is back!');
      }
    });

    conn.on('close', () => {
      this.clearTimer();
      this.emitStatus('disconnected', 'Opponent disconnected.');
    });

    conn.on('error', () => {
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

  sendReady(): void {
    this.send({ type: 'ready' });
  }

  sendRematch(): void {
    this.send({ type: 'rematch' });
  }

  sendLeave(): void {
    this.send({ type: 'leave' });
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

  onRemoteReady(handler: () => void): void {
    this.remoteReadyHandler = handler;
  }

  onRemoteRematch(handler: () => void): void {
    this.remoteRematchHandler = handler;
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
    this._role = 'local';
  }
}
