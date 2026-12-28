import { GAME_CHARACTERS, type PlayerId } from '../config/gameConfig';
import { sanitizeCommand, type PlayerInputCommand } from './InputCommand';

type ActionFlag = 'light' | 'heavy' | 'roll' | 'slide' | 'power' | 'spin';

function emptyPending(): Record<ActionFlag, boolean> {
  return { light: false, heavy: false, roll: false, slide: false, power: false, spin: false };
}

/**
 * DOM input collector that translates keyboard & touch state into clean,
 * camera-relative PlayerInputCommands consumed once per 60 Hz simulation tick.
 * Prevents held keys from retriggering one-shot attacks/rolls.
 */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pending: Record<PlayerId, Record<ActionFlag, boolean>> = {
    p1: emptyPending(),
    p2: emptyPending(),
  };
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchRun = false;
  private touchGuard = false;
  private readonly prevPadButtons: Record<PlayerId, boolean[]> = { p1: [], p2: [] };
  private cameraYaw = 0;
  private seq = 0;
  private attached = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.repeat) return;

    for (const id of ['p1', 'p2'] as const) {
      const k = GAME_CHARACTERS[id].keys;
      const p = this.pending[id];
      if (k.light.includes(e.code)) p.light = true;
      if (k.heavy.includes(e.code)) p.heavy = true;
      if (k.roll.includes(e.code)) p.roll = true;
      if (k.slide.includes(e.code)) p.slide = true;
      if (k.power.includes(e.code)) p.power = true;
      if (id === 'p1' && e.code === 'KeyT') p.spin = true;
      if (id === 'p2' && (e.code === 'KeyU' || e.code === 'Numpad3')) p.spin = true;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.pending.p1 = emptyPending();
    this.pending.p2 = emptyPending();
  };

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  setTouchMove(x: number, z: number): void {
    this.touchMoveX = x;
    this.touchMoveZ = z;
  }

  setTouchRun(active: boolean): void {
    this.touchRun = active;
  }

  setTouchGuard(active: boolean): void {
    this.touchGuard = active;
  }

  setCameraYaw(yaw: number): void {
    this.cameraYaw = yaw;
  }

  /** Queue an action edge (e.g. from mouse click or future phone action button). */
  queueAction(player: PlayerId, action: ActionFlag): void {
    this.pending[player][action] = true;
  }

  /** Sample & consume edge-triggered actions for one simulation tick. */
  sample(player: PlayerId): PlayerInputCommand {
    const k = GAME_CHARACTERS[player].keys;
    const anyDown = (codes: readonly string[]) => codes.some((c) => this.keys.has(c));

    let mx = player === 'p1' ? this.touchMoveX : 0;
    let mz = player === 'p1' ? this.touchMoveZ : 0;
    if (anyDown(k.left)) mx -= 1;
    if (anyDown(k.right)) mx += 1;
    if (anyDown(k.up)) mz -= 1;
    if (anyDown(k.down)) mz += 1;

    let run = anyDown(k.run) || (player === 'p1' && this.touchRun);
    let guard = anyDown(k.guard) || (player === 'p1' && this.touchGuard);
    const edges = this.pending[player];
    this.pending[player] = emptyPending();

    // Poll standard Gamepad API (pad 0 -> p1, pad 1 -> p2) with deadzone & edge detection.
    const padIndex = player === 'p1' ? 0 : 1;
    const pad = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads()[padIndex] : null;
    if (pad) {
      const dead = 0.18;
      const ax = Math.abs(pad.axes[0] ?? 0) > dead ? (pad.axes[0] ?? 0) : 0;
      const az = Math.abs(pad.axes[1] ?? 0) > dead ? (pad.axes[1] ?? 0) : 0;
      mx += ax;
      mz += az;
      if (pad.buttons[14]?.pressed) mx -= 1;
      if (pad.buttons[15]?.pressed) mx += 1;
      if (pad.buttons[12]?.pressed) mz -= 1;
      if (pad.buttons[13]?.pressed) mz += 1;

      const prev = this.prevPadButtons[player];
      const justPressed = (i: number): boolean => Boolean(pad.buttons[i]?.pressed && !prev[i]);
      if (pad.buttons[6]?.pressed || pad.buttons[10]?.pressed) run = true;
      if (pad.buttons[4]?.pressed || pad.buttons[5]?.pressed) guard = true;
      if (justPressed(2)) edges.light = true; // X
      if (justPressed(3)) edges.heavy = true; // Y
      if (justPressed(1)) edges.roll = true; // B
      if (justPressed(0)) edges.slide = true; // A
      if (justPressed(7)) edges.power = true; // RT/R2
      this.prevPadButtons[player] = pad.buttons.map((b) => b.pressed);
    }

    // Rotate raw input by camera yaw so movement is always camera-relative.
    const cos = Math.cos(this.cameraYaw);
    const sin = Math.sin(this.cameraYaw);
    const rx = mx * cos + mz * sin;
    const rz = -mx * sin + mz * cos;

    this.seq += 1;

    return sanitizeCommand(
      {
        seq: this.seq,
        moveX: rx,
        moveZ: rz,
        run,
        guard,
        light: edges.light,
        heavy: edges.heavy,
        roll: edges.roll,
        slide: edges.slide,
        power: edges.power,
        spin: edges.spin,
      },
      this.seq,
    );
  }
}
