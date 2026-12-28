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
    this.root.style.cssText = [
      'position:fixed',
      'top:10px',
      'left:50%',
      'transform:translateX(-50%)',
      'display:flex',
      'align-items:flex-start',
      'gap:10px',
      'z-index:25',
      'pointer-events:none',
      'width:min(410px, 38vw)',
      'font-family:system-ui,-apple-system,sans-serif',
    ].join(';');

    this.root.innerHTML = `
      <div style="flex:1;background:rgba(12,20,30,.72);backdrop-filter:blur(8px);border:1px solid rgba(140,210,255,.28);border-radius:10px;padding:8px 12px;color:#eaf6ff">
        <div style="display:flex;justify-content:space-between;font-size:11px;letter-spacing:.08em;font-weight:700;margin-bottom:5px">
          <span>PALADIN (P1)</span><span data-p1-hp-text>100</span>
        </div>
        <div style="height:10px;background:rgba(255,255,255,.12);border-radius:99px;overflow:hidden;margin-bottom:4px">
          <div data-p1-hp style="height:100%;width:100%;background:linear-gradient(90deg,#32b5ff,#7be6ff);transition:width .12s"></div>
        </div>
        <div style="height:5px;background:rgba(255,255,255,.10);border-radius:99px;overflow:hidden">
          <div data-p1-stam style="height:100%;width:100%;background:#6ef2a2;transition:width .08s"></div>
        </div>
        <div data-p1-banner style="min-height:14px;font-size:11px;font-weight:800;color:#ffd06b;margin-top:4px;letter-spacing:.06em"></div>
      </div>

      <button data-reset-match type="button" style="pointer-events:auto;align-self:center;background:rgba(14,22,34,.82);color:#e7f3ff;border:1px solid rgba(255,255,255,.24);border-radius:8px;padding:7px 11px;font-size:11px;font-weight:700;letter-spacing:.08em;cursor:pointer">
        RESET
      </button>

      <div style="flex:1;background:rgba(24,14,18,.72);backdrop-filter:blur(8px);border:1px solid rgba(255,140,120,.30);border-radius:10px;padding:8px 12px;color:#fff0ec">
        <div style="display:flex;justify-content:space-between;gap:8px;white-space:nowrap;font-size:11px;letter-spacing:.08em;font-weight:700;margin-bottom:5px">
          <span data-p2-hp-text>100</span><span>BRUTE (P2)</span>
        </div>
        <div style="height:10px;background:rgba(255,255,255,.12);border-radius:99px;overflow:hidden;margin-bottom:4px">
          <div data-p2-hp style="height:100%;width:100%;margin-left:auto;background:linear-gradient(90deg,#ff6a45,#d6183a);transition:width .12s"></div>
        </div>
        <div style="height:5px;background:rgba(255,255,255,.10);border-radius:99px;overflow:hidden">
          <div data-p2-stam style="height:100%;width:100%;margin-left:auto;background:#ffd06b;transition:width .08s"></div>
        </div>
        <div data-p2-banner style="min-height:14px;font-size:11px;font-weight:800;color:#ff8ea1;margin-top:4px;text-align:right;letter-spacing:.06em"></div>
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
