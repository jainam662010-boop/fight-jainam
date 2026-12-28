/**
 * Serializable, transport-agnostic input command for one player on one 60 Hz tick.
 * Zero Three.js or DOM dependencies so local play and WebRTC/PeerJS share it identically.
 */
export interface PlayerInputCommand {
  readonly seq: number;
  readonly moveX: number;
  readonly moveZ: number;
  readonly run: boolean;
  readonly guard: boolean;
  // Edge-triggered one-shot action flags (consumed once per simulation tick).
  readonly light: boolean;
  readonly heavy: boolean;
  readonly roll: boolean;
  readonly slide: boolean;
  readonly power: boolean;
  readonly spin: boolean;
}

export function createEmptyCommand(seq = 0): PlayerInputCommand {
  return {
    seq,
    moveX: 0,
    moveZ: 0,
    run: false,
    guard: false,
    light: false,
    heavy: false,
    roll: false,
    slide: false,
    power: false,
    spin: false,
  };
}

/**
 * Clamp and validate any local or remote input command so a peer can never send
 * NaN values or diagonal speeds > 1.0.
 */
export function sanitizeCommand(raw: Partial<PlayerInputCommand>, fallbackSeq = 0): PlayerInputCommand {
  let mx = Number.isFinite(raw.moveX) ? Number(raw.moveX) : 0;
  let mz = Number.isFinite(raw.moveZ) ? Number(raw.moveZ) : 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  return {
    seq: Number.isFinite(raw.seq) ? Math.max(0, Math.floor(Number(raw.seq))) : fallbackSeq,
    moveX: mx,
    moveZ: mz,
    run: Boolean(raw.run),
    guard: Boolean(raw.guard),
    light: Boolean(raw.light),
    heavy: Boolean(raw.heavy),
    roll: Boolean(raw.roll),
    slide: Boolean(raw.slide),
    power: Boolean(raw.power),
    spin: Boolean(raw.spin),
  };
}
