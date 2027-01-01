import type { FighterStats } from '../combat/CombatSystem';

/**
 * Flat dark-steel & thin-bronze fight HUD (single layer, zero gradients,
 * zero glow, zero backdrop blur, minimal footprint so the arena stays central).
 * Icon motifs credited in CREDITS.md (game-icons.net).
 */
export class CombatHud {
  private readonly root: HTMLDivElement;
  private readonly p1Hp: HTMLDivElement;
  private readonly p1Trail: HTMLDivElement;
  private readonly p1Stam: HTMLDivElement;
  private readonly p1Banner: HTMLDivElement;
  private readonly p1HpText: HTMLSpanElement;
  private readonly p2Hp: HTMLDivElement;
  private readonly p2Trail: HTMLDivElement;
  private readonly p2Stam: HTMLDivElement;
  private readonly p2Banner: HTMLDivElement;
  private readonly p2HpText: HTMLSpanElement;
  private readonly p1Name: HTMLSpanElement;
  private readonly p2Name: HTMLSpanElement;
  private readonly p1Portrait: HTMLDivElement;
  private readonly p2Portrait: HTMLDivElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly roundClock: HTMLDivElement;
  private readonly controlsHint: HTMLDivElement;
  private localPlayer: 'p1' | 'p2' = 'p1';
  private p1Label = 'Paladin';
  private leftTrailPct = 100;
  private rightTrailPct = 100;

  constructor(parent: HTMLElement, onReset: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'combat-hud';
    this.root.innerHTML = `
      <div class="chud-card chud-card--p1">
        <div class="chud-portrait" data-left-portrait aria-hidden="true"></div>
        <div class="chud-body">
          <div class="chud-row">
            <span class="chud-name" data-left-name>Paladin · You</span>
            <span class="chud-num" data-p1-hp-text>100</span>
          </div>
          <div class="chud-bar">
            <div data-p1-trail class="chud-trail chud-trail--p1"></div>
            <div data-p1-hp class="chud-fill chud-fill--p1"></div>
          </div>
          <div class="chud-stam"><div data-p1-stam class="chud-sfill chud-sfill--p1"></div></div>
          <div data-p1-banner class="chud-banner chud-banner--p1"></div>
        </div>
      </div>

      <button data-reset-match type="button" class="chud-reset">Reset</button>
      <div data-round-clock class="chud-round-clock">MIN 1:00 · 1:00 TO FINAL BLOW</div>

      <div class="chud-card chud-card--p2">
        <div class="chud-body">
          <div class="chud-row">
            <span class="chud-num" data-p2-hp-text>100</span>
            <span class="chud-name" data-right-name>Brute · Rival</span>
          </div>
          <div class="chud-bar">
            <div data-p2-trail class="chud-trail chud-trail--p2"></div>
            <div data-p2-hp class="chud-fill chud-fill--p2"></div>
          </div>
          <div class="chud-stam"><div data-p2-stam class="chud-sfill chud-sfill--p2"></div></div>
          <div data-p2-banner class="chud-banner chud-banner--p2"></div>
        </div>
        <div class="chud-portrait chud-portrait--p2" data-right-portrait aria-hidden="true"></div>
      </div>
    `;

    this.p1Hp = this.root.querySelector('[data-p1-hp]')!;
    this.p1Trail = this.root.querySelector('[data-p1-trail]')!;
    this.p1Stam = this.root.querySelector('[data-p1-stam]')!;
    this.p1Banner = this.root.querySelector('[data-p1-banner]')!;
    this.p1HpText = this.root.querySelector('[data-p1-hp-text]')!;
    this.p2Hp = this.root.querySelector('[data-p2-hp]')!;
    this.p2Trail = this.root.querySelector('[data-p2-trail]')!;
    this.p2Stam = this.root.querySelector('[data-p2-stam]')!;
    this.p2Banner = this.root.querySelector('[data-p2-banner]')!;
    this.p2HpText = this.root.querySelector('[data-p2-hp-text]')!;
    this.p1Name = this.root.querySelector('[data-left-name]')!;
    this.p2Name = this.root.querySelector('[data-right-name]')!;
    this.p1Portrait = this.root.querySelector('[data-left-portrait]')!;
    this.p2Portrait = this.root.querySelector('[data-right-portrait]')!;
    this.resetBtn = this.root.querySelector('[data-reset-match]')!;
    this.roundClock = this.root.querySelector('[data-round-clock]')!;
    this.controlsHint = document.createElement('div');
    this.controlsHint.className = 'chud-controls-hint';
    this.controlsHint.textContent = 'MOVE WASD · RUN SHIFT · STRIKE F · GUARD G · POWER Q · DODGE SPACE';
    this.resetBtn.addEventListener('click', onReset);
    this.refreshPortraits();

    parent.appendChild(this.root);
    parent.appendChild(this.controlsHint);
  }

  private portraitSvg(kind: string): string {
    const k = kind.toLowerCase();
    if (k === 'silva' || k === 'silva stone') {
      // Arcane crest / hex icon
      return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="miter"><polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5"/><line x1="12" y1="6" x2="12" y2="18"/><circle cx="12" cy="12" r="2.6"/></svg>';
    }
    if (k === 'brute') {
      // Heavy gauntlet / claw icon
      return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="miter"><path d="M5 19 9 5l3 6 3-6 4 14Z"/></svg>';
    }
    // Knight shield icon
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="miter"><path d="M12 3 19 6v5.5c0 4.5-3.2 7.8-7 9.5-3.8-1.7-7-5-7-9.5V6Z"/></svg>';
  }

  private formatLabel(raw: string): string {
    const u = raw.toUpperCase();
    if (u === 'SILVA') return 'Silva Stone';
    if (u === 'BRUTE') return 'Brute';
    if (u === 'PALADIN') return 'Paladin';
    return raw;
  }

  private refreshPortraits(): void {
    const leftKind = this.localPlayer === 'p1' ? this.p1Label : 'Brute';
    const rightKind = this.localPlayer === 'p1' ? 'Brute' : this.p1Label;
    this.p1Portrait.innerHTML = this.portraitSvg(leftKind);
    this.p2Portrait.innerHTML = this.portraitSvg(rightKind);
  }

  setLocalPlayer(side: 'p1' | 'p2', p1Label?: string): void {
    this.localPlayer = side;
    if (p1Label) this.p1Label = this.formatLabel(p1Label);
    if (side === 'p1') {
      this.p1Name.textContent = `${this.p1Label} · You`;
      this.p2Name.textContent = 'Brute · Rival';
    } else {
      this.p1Name.textContent = 'Brute · You';
      this.p2Name.textContent = `${this.p1Label} · Rival`;
    }
    this.refreshPortraits();
    this.controlsHint.textContent = side === 'p1'
      ? 'MOVE WASD · RUN SHIFT · STRIKE F · GUARD G · POWER Q · DODGE SPACE'
      : 'MOVE ARROWS · RUN RSHIFT · STRIKE J · PULSE K · GUARD O · POWER E · DODGE ENTER';
  }

  update(p1: FighterStats, p2: FighterStats, elapsedSeconds = 0): void {
    const remaining = Math.max(0, Math.ceil(60 - elapsedSeconds));
    this.roundClock.textContent = remaining > 0
      ? `MIN 1:00 · FINAL BLOW IN ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
      : `FINAL · ${Math.floor(elapsedSeconds / 60)}:${String(Math.floor(elapsedSeconds % 60)).padStart(2, '0')}`;
    const me = this.localPlayer === 'p1' ? p1 : p2;
    const foe = this.localPlayer === 'p1' ? p2 : p1;
    const lPct = Math.max(0, (me.hp / me.maxHp) * 100);
    const rPct = Math.max(0, (foe.hp / foe.maxHp) * 100);

    this.leftTrailPct = lPct > this.leftTrailPct ? lPct : this.leftTrailPct + (lPct - this.leftTrailPct) * 0.08;
    this.rightTrailPct = rPct > this.rightTrailPct ? rPct : this.rightTrailPct + (rPct - this.rightTrailPct) * 0.08;

    this.p1Hp.style.width = `${lPct}%`;
    this.p1Trail.style.width = `${this.leftTrailPct}%`;
    this.p1Stam.style.width = `${Math.max(0, (me.stamina / me.maxStamina) * 100)}%`;
    this.p1HpText.textContent = String(Math.round(me.hp));
    this.p1Banner.textContent = me.statusText || (me.guarding ? 'Guarding' : '');

    this.p2Hp.style.width = `${rPct}%`;
    this.p2Trail.style.width = `${this.rightTrailPct}%`;
    this.p2Stam.style.width = `${Math.max(0, (foe.stamina / foe.maxStamina) * 100)}%`;
    this.p2HpText.textContent = String(Math.round(foe.hp));
    this.p2Banner.textContent = foe.statusText || (foe.guarding ? 'Guarding' : '');
  }

  dispose(): void {
    this.root.remove();
    this.controlsHint.remove();
  }
}
