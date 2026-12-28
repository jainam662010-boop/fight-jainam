import type { PlayerInputCommand } from './InputCommand';
import type { MatchSimSnapshot } from './SimulationState';

export type NetworkRole = 'local' | 'host' | 'guest';

/**
 * Transport-agnostic networking boundary.
 * LocalLoopbackAdapter handles offline 1v1; PeerJsAdapter drops straight in during Phase 6.
 */
export interface GameNetworkAdapter {
  readonly role: NetworkRole;
  sendGuestInput(cmd: PlayerInputCommand): void;
  sendHostSnapshot(snapshot: MatchSimSnapshot): void;
  onRemoteInput(handler: (cmd: PlayerInputCommand) => void): void;
  onRemoteSnapshot(handler: (snapshot: MatchSimSnapshot) => void): void;
  dispose(): void;
}

export class LocalLoopbackAdapter implements GameNetworkAdapter {
  readonly role: NetworkRole = 'local';

  sendGuestInput(_cmd: PlayerInputCommand): void {
    // Local play reads both players directly from InputManager.
  }

  sendHostSnapshot(_snapshot: MatchSimSnapshot): void {
    // Local play renders directly from the authoritative local simulation.
  }

  onRemoteInput(_handler: (cmd: PlayerInputCommand) => void): void {
    // No remote peer in local mode.
  }

  onRemoteSnapshot(_handler: (snapshot: MatchSimSnapshot) => void): void {
    // No remote peer in local mode.
  }

  dispose(): void {
    // Nothing to release.
  }
}
