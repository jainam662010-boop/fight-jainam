export interface Fighter {
  id: 'p1' | 'silva' | 'p2';
  name: string;
  role: string;
  accent: string;
  bio: string;
  abilities: { name: string; key: string; text: string }[];
  portrait?: string;
}

export const FIGHTERS: Fighter[] = [
  {
    id: 'p1',
    name: 'Paladin',
    role: 'Ice & Steel · Greatsword',
    accent: '#5ec8ff',
    bio: 'A heavy duelist who holds the ice and shatters the arena floor.',
    abilities: [
      { name: 'Earthshatter', key: 'F / LMB', text: 'Telegraphed crack and shockwave across the ground.' },
      { name: 'Sword Guard', key: 'G / RMB', text: 'Block from the front. Time it tight to parry & deflect.' },
    ],
  },
  {
    id: 'silva',
    name: 'Silva Stone',
    role: 'Dr. Fate · Steel Magic',
    accent: '#ffd06b',
    bio: 'An arcane knight wielding golden mandalas and dual-arc steel magic.',
    abilities: [
      { name: 'Ankh Mandala', key: 'F / LMB', text: 'Summons a spinning mandala and launches a steel bolt.' },
      { name: 'Arcane Guard', key: 'G / RMB', text: 'Deflect incoming projectiles with a timed guard.' },
      { name: 'Aegis Burst', key: 'Q', text: 'Golden mandala shockwave & victory battle stance.' },
    ],
  },
  {
    id: 'p2',
    name: 'Brute',
    role: 'Crimson Force · Caster',
    accent: '#ff5366',
    bio: 'A relentless striker who dominates distance with crimson waves.',
    abilities: [
      { name: 'Crimson Bolt', key: 'F / J / LMB', text: 'Fires a fast crimson projectile toward the rival.' },
      { name: 'Telekinetic Pulse', key: 'G / K / SP', text: 'Radial burst that blasts opponents backward.' },
      { name: 'War Roar', key: 'E', text: 'Unleashes a crimson shockwave roar.' },
    ],
  },
];

export interface SelectOptions {
  onPreview: (id: Fighter['id']) => void;
  onLock: (id: Fighter['id']) => void;
  onBack?: () => void;
  seconds?: number;
  initialId?: Fighter['id'];
}

const CSS = `
.cs{
  --ink:#eef5ff;
  --muted:#9fb9d6;
  --steel:rgba(12,20,34,0.82);
  --steel-strong:rgba(19,32,51,0.92);
  --bronze:#d89d54;
  --ice:#5ec8ff;
  --line:rgba(165,210,255,0.22);
  position:fixed;inset:0;z-index:35;color:var(--ink);
  display:grid;
  grid-template:auto 1fr auto/minmax(210px,28%) 1fr minmax(210px,27%);
  gap:16px;box-sizing:border-box;
  padding:max(18px,env(safe-area-inset-top)) max(22px,env(safe-area-inset-right)) max(18px,env(safe-area-inset-bottom)) max(22px,env(safe-area-inset-left));
  font:500 16px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;
  background:radial-gradient(circle at 50% 48%,rgba(10,18,32,0.08) 0%,rgba(6,11,20,0.72) 62%,rgba(5,9,17,0.92) 100%);
  pointer-events:auto;
}
.cs-head{grid-column:1/-1;text-align:center;display:flex;flex-direction:column;align-items:center;gap:4px}
.cs-eyebrow{font-size:11px;font-weight:800;letter-spacing:.26em;color:var(--ice);text-transform:uppercase}
.cs h1{margin:0;font-size:clamp(18px,2.2vw,24px);font-weight:900;letter-spacing:.12em;color:var(--ink);text-transform:uppercase}
.cs h1 span{color:var(--bronze);font-variant-numeric:tabular-nums}
.cs-info,.cs-kit{align-self:center;min-width:0}
.cs-info{
  background:var(--steel);
  border:1px solid var(--line);
  border-left:3px solid var(--a);
  border-radius:12px;
  padding:18px 20px;
  backdrop-filter:blur(10px);
  box-shadow:0 16px 38px rgba(0,0,0,0.45);
}
.cs-role{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:var(--a);margin-bottom:6px}
.cs h2{margin:0 0 8px;font-size:clamp(28px,4.2vw,52px);line-height:1;font-weight:900;letter-spacing:.04em;color:#fff;text-shadow:0 0 26px color-mix(in srgb,var(--a) 45%,transparent)}
.cs-info p{margin:0;color:var(--muted);font-size:14px;line-height:1.45}
.cs-kit{display:grid;gap:10px}
.cs-ability{
  background:var(--steel);
  border:1px solid var(--line);
  border-right:3px solid var(--a);
  border-radius:12px;
  padding:12px 14px;
  backdrop-filter:blur(10px);
  box-shadow:0 12px 28px rgba(0,0,0,0.38);
}
.cs-ability b{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:15px;color:#fff;margin-bottom:4px}
.cs-key{
  font-size:10px;font-weight:900;letter-spacing:.08em;
  color:#0a121f;background:var(--a);
  padding:2px 7px;border-radius:999px;white-space:nowrap;
}
.cs-ability span.cs-desc{display:block;font-size:13px;color:var(--muted);line-height:1.35}
.cs-bottom{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:10px}
.cs-status{font-size:12px;font-weight:700;letter-spacing:.08em;color:var(--ice);min-height:16px}
.cs-progress{width:min(360px,80vw);height:6px;border-radius:999px;background:rgba(165,210,255,0.16);overflow:hidden}
.cs-progress__fill{height:100%;width:0%;background:linear-gradient(90deg,var(--ice),var(--bronze));transition:width .16s ease}
.cs-roster{display:flex;gap:12px;flex-wrap:wrap;justify-content:center}
.cs button{font:800 14px system-ui,-apple-system,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--ink);border:0;cursor:pointer;touch-action:manipulation;transition:transform .12s ease,border-color .14s ease,box-shadow .14s ease,background .14s ease}
.cs-tile{
  min-width:128px;height:68px;padding:0 14px;
  background:var(--steel-strong) center/cover;
  border:1.5px solid var(--line);
  border-bottom:3px solid transparent;
  border-radius:10px;
  box-shadow:0 8px 20px rgba(0,0,0,0.35);
  backdrop-filter:blur(8px);
}
.cs-tile:hover:not(:disabled){transform:translateY(-2px);border-color:color-mix(in srgb,var(--c) 70%,#fff)}
.cs-tile[aria-pressed=true]{
  border-color:var(--c);
  border-bottom-color:var(--c);
  background:linear-gradient(180deg,color-mix(in srgb,var(--c) 22%,rgba(19,32,51,0.95)),rgba(12,20,34,0.95));
  box-shadow:0 0 0 1px color-mix(in srgb,var(--c) 45%,transparent),0 10px 26px color-mix(in srgb,var(--c) 24%,transparent);
}
.cs-tile[data-foe]{box-shadow:inset 0 0 0 2px var(--bronze),0 8px 20px rgba(0,0,0,0.35)}
.cs-lock{
  min-width:260px;min-height:52px;padding:0 28px;
  border:1.5px solid #5ec8ff;
  clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px);
  background:linear-gradient(180deg,#1c3854,#0d1d2e);
  color:#eaf6ff !important;
  font-size:16px !important;
  font-weight:900 !important;
  letter-spacing:.14em !important;
  box-shadow:0 0 22px rgba(94,200,255,0.28),inset 0 1px 0 rgba(255,255,255,0.22);
}
.cs-lock:hover:not(:disabled){transform:translateY(-1px);border-color:#c99654;box-shadow:0 0 28px rgba(94,200,255,0.45)}
.cs-back{
  position:absolute;left:max(18px,env(safe-area-inset-left));top:max(14px,env(safe-area-inset-top));
  min-height:42px;padding:0 16px;
  background:rgba(12,20,34,0.88);border:1px solid rgba(201,150,84,0.55) !important;
  color:#eaf6ff;font-size:12px !important;letter-spacing:.12em;
  clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px);
}
.cs-back:hover{border-color:#5ec8ff !important;background:rgba(20,38,60,0.92)}
.cs button:disabled{opacity:.52;cursor:default;transform:none}
.cs button:focus-visible{outline:2.5px solid #fff;outline-offset:3px}
@media (max-height:500px){
  .cs{font-size:13px;gap:6px;padding:max(8px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(22px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
  .cs-eyebrow{font-size:9px}
  .cs h1{font-size:14px}
  .cs-back{min-height:36px;padding:0 12px;font-size:11px !important;top:max(8px,env(safe-area-inset-top));left:max(12px,env(safe-area-inset-left))}
  .cs-info{padding:9px 11px}
  .cs h2{font-size:22px;margin-bottom:4px}
  .cs-info p{font-size:12px}
  .cs-ability{padding:6px 9px}
  .cs-ability b{font-size:13px}
  .cs-ability span.cs-desc{font-size:11px}
  .cs-tile{min-width:96px;height:42px;font-size:11px;padding:0 10px}
  .cs-bottom{flex-direction:row;flex-wrap:wrap;justify-content:center;gap:6px}
  .cs-status{width:100%;text-align:center;min-height:13px;font-size:11px}
  .cs-lock{min-width:152px;min-height:42px;font-size:13px !important}
}
@media (orientation:portrait){
  .cs{grid-template:auto 1fr auto auto auto/1fr;background:linear-gradient(180deg,rgba(6,11,20,0.82),rgba(6,11,20,0.18) 38%,rgba(6,11,20,0.88))}
  .cs-info{align-self:end}
}
`;

export interface CharacterSelectHandle {
  /** Online: outline the opponent's pick in bronze. */
  setOpponent(id: string): void;
  /** Display brief matchmaking / waiting message above the roster. */
  setStatus(text: string): void;
  /** Update the fighter preload progress bar (0..1). */
  setLoadProgress(fraction: number, label?: string): void;
  /** Tear down DOM, styles, timers, and keyboard listeners. */
  destroy(): void;
}

export function mountCharacterSelect(
  parent: HTMLElement,
  opts: SelectOptions,
  fighters: readonly Fighter[] = FIGHTERS,
): CharacterSelectHandle {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'cs';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Character select');
  root.innerHTML = `
    ${opts.onBack ? '<button type="button" class="cs-back" data-cs-back>← BACK</button>' : ''}
    <div class="cs-head">
      <div class="cs-eyebrow">Frostspire Arena</div>
      <h1>Choose your fighter <span></span></h1>
    </div>
    <section class="cs-info"></section>
    <div></div>
    <section class="cs-kit"></section>
    <div class="cs-bottom">
      <div class="cs-status" data-cs-status></div>
      <div class="cs-progress" data-cs-progress hidden><div class="cs-progress__fill" data-cs-fill></div></div>
      <div class="cs-roster"></div>
      <button type="button" class="cs-lock">Lock in</button>
    </div>
  `;
  document.head.append(style);
  parent.append(root);

  const $ = (s: string) => root.querySelector(s) as HTMLElement;
  const lock = $('.cs-lock') as HTMLButtonElement;
  const statusEl = $('[data-cs-status]');
  const startIdx = opts.initialId ? Math.max(0, fighters.findIndex((f) => f.id === opts.initialId)) : 0;
  let index = startIdx;
  let locked = false;

  const tiles = fighters.map((f, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cs-tile';
    b.style.setProperty('--c', f.accent);
    if (f.portrait) b.style.backgroundImage = `url(${f.portrait})`;
    b.textContent = f.name;
    b.onclick = () => select(i);
    $('.cs-roster').append(b);
    return b;
  });

  function select(i: number) {
    if (locked) return;
    index = (i + fighters.length) % fighters.length;
    const f = fighters[index]!;
    root.style.setProperty('--a', f.accent);
    $('.cs-info').innerHTML = `<span class="cs-role">${f.role}</span><h2>${f.name}</h2><p>${f.bio}</p>`;
    $('.cs-kit').innerHTML = f.abilities
      .map(
        (a) =>
          `<div class="cs-ability"><b><span>${a.name}</span><span class="cs-key">${a.key}</span></b><span class="cs-desc">${a.text}</span></div>`,
      )
      .join('');
    tiles.forEach((t, n) => t.setAttribute('aria-pressed', String(n === index)));
    opts.onPreview(f.id);
  }

  function confirm() {
    if (locked) return;
    locked = true;
    if (timer) window.clearInterval(timer);
    lock.disabled = true;
    lock.textContent = 'Locked in';
    tiles.forEach((t) => (t.disabled = true));
    opts.onLock(fighters[index]!.id);
  }

  let left = opts.seconds ?? 0;
  const tick = () => {
    $('h1 span').textContent = left ? `(${left})` : '';
  };
  const timer = left
    ? window.setInterval(() => {
        left -= 1;
        tick();
        if (left <= 0) confirm();
      }, 1000)
    : 0;
  tick();

  const onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'ArrowLeft') {
      e.preventDefault();
      select(index - 1);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      select(index + 1);
    } else if (e.code === 'Enter') {
      e.preventDefault();
      confirm();
    }
  };
  window.addEventListener('keydown', onKey);
  lock.onclick = confirm;
  root.querySelector('[data-cs-back]')?.addEventListener('click', () => opts.onBack?.());
  select(startIdx);

  return {
    setOpponent(id: string) {
      tiles.forEach((t, n) => t.toggleAttribute('data-foe', fighters[n]!.id === id));
    },
    setStatus(text: string) {
      statusEl.textContent = text;
    },
    setLoadProgress(fraction: number, label?: string) {
      const bar = $('[data-cs-progress]');
      const fill = $('[data-cs-fill]');
      const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
      bar.hidden = pct >= 100;
      fill.style.width = `${pct}%`;
      if (label) statusEl.textContent = label;
    },
    destroy() {
      if (timer) window.clearInterval(timer);
      window.removeEventListener('keydown', onKey);
      root.remove();
      style.remove();
    },
  };
}
