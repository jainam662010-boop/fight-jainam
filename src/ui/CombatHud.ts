import type { FighterStats } from '../combat/CombatSystem';

/**
 * Lightweight dark-fantasy fighting HUD displaying both players' HP, Stamina,
 * active cooldowns, and hit/block/parry/dodge/KO status banners.
 */
export class CombatHud {
  private readonly root: HTMLDivElement;
  private readonly p1Hp: HTMLDivElement;
  private readonly p1Stam: HTMLDivElement;
  private readonly p1Banner: HTMLDivElement;
  private readonly p1HpText: HTMLSpanElement;
  private readonly p2Hp: HTMLDivElement;
  private readonly p2Stam: HTMLDivElement;
  private readonly p2Banner: HTMLDivElement;
  private readonly p2HpText: HTMLSpanElement;
  private readonly p1Name: HTMLSpanElement;
  private readonly p2Name: HTMLSpanElement;
  private readonly resetBtn: HTMLButtonElement;
  private localPlayer: 'p1' | 'p2' = 'p1';
  private p1Label = 'PALADIN';

  constructor(parent: HTMLElement, onReset: () => void) {
    this.root = document.createElement('div');
  this.root.className = 'combat-hud';
    this.root.innerHTML = `
      <div class="chud-card chud-card--p1">
        <div class="chud-row">
          <span data-left-name>PALADIN (YOU)</span><span data-p1-hp-text>100</span>
        </div>
        <div class="chud-bar"><div data-p1-hp class="chud-fill chud-fill--p1"></div></div>
        <div class="chud-stam"><div data-p1-stam class="chud-sfill chud-sfill--p1"></div></div>
        <div data-p1-banner class="chud-banner chud-banner--p1"></div>
      </div>

      <button data-reset-match type="button" class="chud-reset">RESET</button>

      <div class="chud-card chud-card--p2">
        <div class="chud-row">
          <span data-p2-hp-text>100</span><span data-right-name>BRUTE (FOE)</span>
        </div>
        <div class="chud-bar"><div data-p2-hp class="chud-fill chud-fill--p2"></div></div>
        <div class="chud-stam"><div data-p2-stam class="chud-sfill chud-sfill--p2"></div></div>
        <div data-p2-banner class="chud-banner chud-banner--p2"></div>
      </div>
    `;

    this.p1Hp = this.root.querySelector('[data-p1-hp]')!;
    this.p1Stam = this.root.querySelector('[data-p1-stam]')!;
    this.p1Banner = this.root.querySelector('[data-p1-banner]')!;
    this.p1HpText = this.root.querySelector('[data-p1-hp-text]')!;
    this.p2Hp = this.root.querySelector('[data-p2-hp]')!;
    this.p2Stam = this.root.querySelector('[data-p2-stam]')!;
    this.p2Banner = this.root.querySelector('[data-p2-banner]')!;
    this.p2HpText = this.root.querySelector('[data-p2-hp-text]')!;
    this.p1Name = this.root.querySelector('[data-left-name]')!;
    this.p2Name = this.root.querySelector('[data-right-name]')!;
    this.resetBtn = this.root.querySelector('[data-reset-match]')!;
    this.resetBtn.addEventListener('click', onReset);

    parent.appendChild(this.root);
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
  }

  update(p1: FighterStats, p2: FighterStats): void {
    const me = this.localPlayer === 'p1' ? p1 : p2;
    const foe = this.localPlayer === 'p1' ? p2 : p1;

    this.p1Hp.style.width = `${Math.max(0, (me.hp / me.maxHp) * 100)}%`;
    this.p1Stam.style.width = `${Math.max(0, (me.stamina / me.maxStamina) * 100)}%`;
    this.p1HpText.textContent = String(Math.round(me.hp));
    this.p1Banner.textContent = me.statusText || (me.guarding ? 'GUARDING' : '');

    this.p2Hp.style.width = `${Math.max(0, (foe.hp / foe.maxHp) * 100)}%`;
    this.p2Stam.style.width = `${Math.max(0, (foe.stamina / foe.maxStamina) * 100)}%`;
    this.p2HpText.textContent = String(Math.round(foe.hp));
    this.p2Banner.textContent = foe.statusText || (foe.guarding ? 'GUARDING' : '');
  }

  dispose(): void {
    this.root.remove();
  }
}
