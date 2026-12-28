export interface TouchControlCallbacks {
  onMove(x: number, z: number, run: boolean): void;
  onAction(action: 'light' | 'heavy' | 'roll' | 'power'): void;
  onGuardChange(active: boolean): void;
}

/**
 * Multi-touch analog virtual joystick + large landscape action buttons for phones.
 * Uses per-pointerId capture so moving and attacking simultaneously works cleanly.
 */
export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly padBase: HTMLDivElement;
  private readonly padKnob: HTMLDivElement;
  private readonly spBtn: HTMLButtonElement;
  private readonly atkBtn: HTMLButtonElement;
  private activePointerId: number | null = null;
  private centerX = 0;
  private centerY = 0;
  private readonly maxRadius = 46;

  constructor(
    parent: HTMLElement,
    private readonly callbacks: TouchControlCallbacks,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'mobile-controls';
    this.root.setAttribute('aria-label', 'Mobile touch controls');

    this.root.innerHTML = `
      <div class="mjoy" data-mjoy>
        <div class="mjoy__ring">
          <div class="mjoy__knob" data-mjoy-knob></div>
        </div>
      </div>

      <div class="mbtns">
        <button type="button" class="mbtn mbtn--power" data-maction="power" aria-label="Special">SP</button>
        <button type="button" class="mbtn mbtn--guard" data-mguard aria-label="Guard">BLK</button>
        <button type="button" class="mbtn mbtn--roll" data-maction="roll" aria-label="Roll">ROLL</button>
        <button type="button" class="mbtn mbtn--attack" data-maction="light" aria-label="Attack">ATK</button>
      </div>
    `;

    this.padBase = this.root.querySelector('[data-mjoy]')!;
    this.padKnob = this.root.querySelector('[data-mjoy-knob]')!;
    this.spBtn = this.root.querySelector('[data-maction="power"]')!;
    this.atkBtn = this.root.querySelector('[data-maction="light"]')!;

    // Joystick pointer capture (supports simultaneous multi-touch with action buttons).
    this.padBase.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.activePointerId !== null) return;
      this.activePointerId = e.pointerId;
      this.padBase.setPointerCapture(e.pointerId);
      const rect = this.padBase.getBoundingClientRect();
      this.centerX = rect.left + rect.width / 2;
      this.centerY = rect.top + rect.height / 2;
      this.updateStick(e.clientX, e.clientY);
    });
    this.padBase.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      this.updateStick(e.clientX, e.clientY);
    });
    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      this.activePointerId = null;
      this.padKnob.style.transform = 'translate(-50%, -50%)';
      this.callbacks.onMove(0, 0, false);
    };
    this.padBase.addEventListener('pointerup', endStick);
    this.padBase.addEventListener('pointercancel', endStick);

    // Edge-triggered action buttons (stopPropagation prevents canvas click-attack double trigger).
    this.root.querySelectorAll<HTMLButtonElement>('[data-maction]').forEach((btn) => {
      const action = btn.dataset.maction as 'light' | 'heavy' | 'roll' | 'power';
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('is-pressed');
        this.callbacks.onAction(action);
      });
      const release = () => btn.classList.remove('is-pressed');
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
    });

    // Hold button for Guard.
    const guardBtn = this.root.querySelector<HTMLButtonElement>('[data-mguard]')!;
    guardBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      guardBtn.classList.add('is-pressed');
      this.callbacks.onGuardChange(true);
    });
    const releaseGuard = () => {
      guardBtn.classList.remove('is-pressed');
      this.callbacks.onGuardChange(false);
    };
    guardBtn.addEventListener('pointerup', releaseGuard);
    guardBtn.addEventListener('pointercancel', releaseGuard);
    guardBtn.addEventListener('pointerleave', releaseGuard);

    parent.appendChild(this.root);
  }

  private updateStick(clientX: number, clientY: number): void {
    const dx = clientX - this.centerX;
    const dy = clientY - this.centerY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.maxRadius);
    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : 0;
    const kx = nx * clamped;
    const ky = ny * clamped;
    this.padKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

    const mag = clamped / this.maxRadius;
    if (mag < 0.14) {
      this.callbacks.onMove(0, 0, false);
    } else {
      this.callbacks.onMove(nx * mag, ny * mag, mag >= 0.82);
    }
  }

  /** Show live cooldown sweep rings on phone ATK/SP buttons (0 = ready, 1 = full cooldown). */
  setCooldowns(atkFraction: number, spFraction: number): void {
    const a = Math.max(0, Math.min(1, atkFraction));
    const s = Math.max(0, Math.min(1, spFraction));
    this.atkBtn.style.setProperty('--cd', `${Math.round(a * 360)}deg`);
    this.spBtn.style.setProperty('--cd', `${Math.round(s * 360)}deg`);
    this.atkBtn.classList.toggle('is-cooling', a > 0.02);
    this.spBtn.classList.toggle('is-cooling', s > 0.02);
  }

  dispose(): void {
    this.root.remove();
  }
}
