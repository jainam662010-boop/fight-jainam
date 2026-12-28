import type { FighterStats } from '../combat/CombatSystem';

/**
 * Lightweight dark-fantasy fighting HUD displaying both players' HP, Stamina,
 * active cooldowns, and hit/block/parry/dodge/KO status banners.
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
  private localPlayer: 'p1' | 'p2' = 'p1';
  private p1Label = 'PALADIN';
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
            <span data-left-name>PALADIN (YOU)</span><span data-p1-hp-text>100</span>
          </div>
          <div class="chud-bar">
            <div data-p1-trail class="chud-trail chud-trail--p1"></div>
            <div data-p1-hp class="chud-fill chud-fill--p1"></div>
          </div>
          <div class="chud-stam"><div data-p1-stam class="chud-sfill chud-sfill--p1"></div></div>
          <div data-p1-banner class="chud-banner chud-banner--p1"></div>
        </div>
      </div>

      <button data-reset-match type="button" class="chud-reset">RESET</button>

      <div class="chud-card chud-card--p2">
        <div class="chud-body">
          <div class="chud-row">
            <span data-p2-hp-text>100</span><span data-right-name>BRUTE (FOE)</span>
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
    this.resetBtn.addEventListener('click', onReset);
    this.refreshPortraits();

    parent.appendChild(this.root);
  }

  private portraitSvg(kind: string): string {
    if (kind === 'SILVA') {
      return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7"/><circle cx="12" cy="12" r="3"/></svg>';
    }
    if (kind === 'BRUTE') {
      return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 19 10 5l2 6 2-6 5 14"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 20 6v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-4Z"/></svg>';
  }

  private refreshPortraits(): void {
    const leftKind = this.localPlayer === 'p1' ? this.p1Label : 'BRUTE';
    const rightKind = this.localPlayer === 'p1' ? 'BRUTE' : this.p1Label;
    this.p1Portrait.innerHTML = this.portraitSvg(leftKind);
    this.p2Portrait.innerHTML = this.portraitSvg(rightKind);
  }

  /** Always show the local player in the BLUE left box ("YOU") and opponent in the RED right box ("FOE"). */
  setLocalPlayer(side: 'p1' | 'p2', p1Label?: string): void {
    this.localPlayer = side;
    if (p1Label) this.p1Label = p1Label;
    if (side === 'p1') {
      this.p1Name.textContent = `${this.p1Label} (YOU)`;
      this.p2Name.textContent = 'BRUTE (FOE)';
    } else {
      this.p1Name.textContent = 'BRUTE (YOU)';
      this.p2Name.textContent = `${this.p1Label} (FOE)`;
    }
    this.refreshPortraits();
  }

  update(p1: FighterStats, p2: FighterStats): void {
    const me = this.localPlayer === 'p1' ? p1 : p2;
    const foe = this.localPlayer === 'p1' ? p2 : p1;
    const lPct = Math.max(0, (me.hp / me.maxHp) * 100);
    const rPct = Math.max(0, (foe.hp / foe.maxHp) * 100);

    // Classic delayed trailing damage bar (smoothly catches up after each hit!).
    this.leftTrailPct = lPct > this.leftTrailPct ? lPct : this.leftTrailPct + (lPct - this.leftTrailPct) * 0.08;
    this.rightTrailPct = rPct > this.rightTrailPct ? rPct : this.rightTrailPct + (rPct - this.rightTrailPct) * 0.08;

    this.p1Hp.style.width = `${lPct}%`;
    this.p1Trail.style.width = `${this.leftTrailPct}%`;
    this.p1Stam.style.width = `${Math.max(0, (me.stamina / me.maxStamina) * 100)}%`;
    this.p1HpText.textContent = String(Math.round(me.hp));
    this.p1Banner.textContent = me.statusText || (me.guarding ? 'GUARDING' : '');

    this.p2Hp.style.width = `${rPct}%`;
    this.p2Trail.style.width = `${this.rightTrailPct}%`;
    this.p2Stam.style.width = `${Math.max(0, (foe.stamina / foe.maxStamina) * 100)}%`;
    this.p2HpText.textContent = String(Math.round(foe.hp));
    this.p2Banner.textContent = foe.statusText || (foe.guarding ? 'GUARDING' : '');
  }

  dispose(): void {
    this.root.remove();
  }
}
