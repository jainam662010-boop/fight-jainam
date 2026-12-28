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
  private readonly resetBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, onReset: () => void) {
    this.root = document.createElement('div');
  this.root.className = 'combat-hud';
    this.root.innerHTML = `
      <div class="chud-card chud-card--p1">
        <div class="chud-row">
          <span>PALADIN</span><span data-p1-hp-text>100</span>
        </div>
        <div class="chud-bar"><div data-p1-hp class="chud-fill chud-fill--p1"></div></div>
        <div class="chud-stam"><div data-p1-stam class="chud-sfill chud-sfill--p1"></div></div>
        <div data-p1-banner class="chud-banner chud-banner--p1"></div>
      </div>

      <button data-reset-match type="button" class="chud-reset">RESET</button>

      <div class="chud-card chud-card--p2">
        <div class="chud-row">
          <span data-p2-hp-text>100</span><span>BRUTE</span>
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
    this.resetBtn = this.root.querySelector('[data-reset-match]')!;
    this.resetBtn.addEventListener('click', onReset);

    parent.appendChild(this.root);
  }

  update(p1: FighterStats, p2: FighterStats): void {
    this.p1Hp.style.width = `${Math.max(0, (p1.hp / p1.maxHp) * 100)}%`;
    this.p1Stam.style.width = `${Math.max(0, (p1.stamina / p1.maxStamina) * 100)}%`;
    this.p1HpText.textContent = String(Math.round(p1.hp));
    this.p1Banner.textContent = p1.statusText || (p1.guarding ? 'GUARDING' : '');

    this.p2Hp.style.width = `${Math.max(0, (p2.hp / p2.maxHp) * 100)}%`;
    this.p2Stam.style.width = `${Math.max(0, (p2.stamina / p2.maxStamina) * 100)}%`;
    this.p2HpText.textContent = String(Math.round(p2.hp));
    this.p2Banner.textContent = p2.statusText;
  }

  dispose(): void {
    this.root.remove();
  }
}
