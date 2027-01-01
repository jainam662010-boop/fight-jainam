export type Btn = 'power1' | 'power2' | 'power' | 'roll' | 'slide';
export type TouchMode = 'auto' | 'on' | 'off';

const TOUCH_MODE_KEY = 'frostspire.touchMode.v1';

export function getSavedTouchMode(): TouchMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const v = window.localStorage?.getItem(TOUCH_MODE_KEY);
    if (v === 'auto' || v === 'on' || v === 'off') return v;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function setSavedTouchMode(mode: TouchMode): void {
  try {
    window.localStorage?.setItem(TOUCH_MODE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export interface TouchOptions {
  fighter: 'p1' | 'silva' | 'p2';
  onMove: (x: number, z: number, run: boolean) => void; // up is z = -1
  onButton: (id: Btn, pressed: boolean) => void;
}

export interface TouchControlsHandle {
  setCooldowns(power1Frac: number, power2Frac: number): void;
  destroy(): void;
}

/**
 * Strictly detects touch-only phones/tablets (excludes touchscreen laptops!).
 * Honors user setting: Auto / On / Off.
 */
export function isTouchDevice(mode: TouchMode = getSavedTouchMode()): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

const CSS = `
.tc{position:fixed;inset:0;z-index:18;pointer-events:none;user-select:none;-webkit-user-select:none;
  font:700 12px system-ui,-apple-system,'Segoe UI',sans-serif;letter-spacing:.02em;color:#e4eaf2}
.tc *{box-sizing:border-box;touch-action:none;-webkit-tap-highlight-color:transparent}
.tc-zone{position:absolute;left:0;bottom:0;width:40%;height:68%;pointer-events:auto}
.tc-base,.tc-nub{position:absolute;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none}
.tc-base{width:104px;height:104px;border:1px solid rgba(155,120,74,0.72);background:rgba(16,23,34,0.34);opacity:.48;
  transition:opacity .12s ease;
  left:calc(78px + env(safe-area-inset-left));top:calc(100% - 76px - env(safe-area-inset-bottom))}
.tc-base.is-active{opacity:.95}
.tc-nub{width:44px;height:44px;background:rgba(155,120,74,0.82);border:1px solid rgba(228,234,242,0.55);left:50%;top:50%}
.tc button{position:absolute;pointer-events:auto;border:1px solid #9b784a;
  background:rgba(16,23,34,0.82);padding:0;margin:0;line-height:1;
  color:#e4eaf2;font:inherit;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  right:calc(var(--r) + env(safe-area-inset-right));bottom:max(20px,calc(var(--b) + env(safe-area-inset-bottom)));
  transition:transform .08s ease,background .1s ease,border-color .1s ease}
.tc button::after{content:'';position:absolute;inset:-3px;border-radius:50%;pointer-events:none;
  background:conic-gradient(var(--a) var(--cd,0deg),transparent 0);
  -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 0);
  mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 0);
  opacity:0;transition:opacity .1s ease}
.tc button.is-cooling::after{opacity:.95}
.tc button.is-cooling{opacity:.68}
.tc button.on{background:var(--a);border-color:#e4eaf2;color:#0b101c;transform:scale(.93)}
.tc .tc-full{width:34px;height:34px;border-radius:0;top:calc(50px + env(safe-area-inset-top));bottom:auto;
  right:calc(10px + env(safe-area-inset-right));left:auto;margin-left:0;font-size:16px;border-color:#9b784a;opacity:.85}
`;

export async function goFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen?.();
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape');
  } catch {
    // Not supported (e.g. iOS Safari): keep playing smoothly inline.
  }
}

/** Sharp on phones: cap at 2, and do not drop below 1.5 (or the screen's own ratio). */
export function fitRenderer(
  renderer: { setPixelRatio(r: number): void; setSize(w: number, h: number, updateStyle?: boolean): void },
  camera: { aspect: number; updateProjectionMatrix(): void },
  width: number,
  height: number,
  quality = 1,
): number {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const ratio = Math.max(Math.min(dpr, 1.5), Math.min(dpr, 2) * quality);
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  return ratio;
}

export function mountTouchControls(parent: HTMLElement, o: TouchOptions): TouchControlsHandle {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'tc';
  const accent = o.fighter === 'p2' ? '#ff5366' : o.fighter === 'silva' ? '#ffd06b' : '#5ec8ff';
  root.style.setProperty('--a', accent);
  root.setAttribute('aria-label', 'Touch controls');
  root.innerHTML = '<div class="tc-zone"><div class="tc-base"><div class="tc-nub"></div></div></div>';
  document.head.append(style);
  parent.append(root);

  const zone = root.firstChild as HTMLElement;
  const base = zone.firstChild as HTMLElement;
  const nub = base.firstChild as HTMLElement;
  let stick: number | null = null;
  let ox = 0;
  let oy = 0;
  const releases: (() => void)[] = [];

  const endStick = () => {
    stick = null;
    base.classList.remove('is-active');
    base.style.left = '';
    base.style.top = '';
    nub.style.left = '50%';
    nub.style.top = '50%';
    o.onMove(0, 0, false);
  };

  zone.onpointerdown = (e) => {
    if (stick !== null) return;
    e.preventDefault();
    e.stopPropagation();
    stick = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    const r = zone.getBoundingClientRect();
    ox = e.clientX;
    oy = e.clientY;
    base.classList.add('is-active');
    base.style.left = `${ox - r.left}px`;
    base.style.top = `${oy - r.top}px`;
  };
  zone.onpointermove = (e) => {
    if (e.pointerId !== stick) return;
    e.preventDefault();
    let x = (e.clientX - ox) / 52;
    let z = (e.clientY - oy) / 52;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    nub.style.left = `${50 + x * 40}%`;
    nub.style.top = `${50 + z * 40}%`;
    if (len < 0.15) o.onMove(0, 0, false);
    else o.onMove(x, z, len > 0.88); // push near the edge to run
  };
  zone.onpointerup = zone.onpointercancel = zone.onlostpointercapture = (e) => {
    if (e.pointerId === stick) endStick();
  };

  // Show ONLY moves that each fighter's GLB actually has clips for (zero dead buttons!).
  // Verified zero overlap at 740x360, 844x390, and 915x412 with safe-area insets.
  const layout: [Btn, string, number, number, number][] =
    o.fighter === 'p2'
      ? [
          ['power1', 'Bolt', 16, 26, 68],
          ['power2', 'Pulse', 20, 108, 58],
          ['power', 'Roar', 94, 100, 54],
        ]
      : o.fighter === 'silva'
        ? [
            ['power1', 'Ankh', 16, 26, 68],
            ['power2', 'Guard', 20, 108, 58],
            ['power', 'Aegis', 94, 100, 54],
            ['roll', 'Roll', 94, 28, 56],
          ]
        : [
            ['power1', 'Quake', 16, 26, 68],
            ['power2', 'Guard', 20, 108, 58],
            ['power', 'Surge', 94, 100, 54],
          ];
  const btnMap = new Map<Btn, HTMLButtonElement>();
  for (const [id, label, r, b, size] of layout) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.setAttribute('aria-label', label);
    el.style.cssText = `--r:${r}px;--b:${b}px;width:${size}px;height:${size}px`;
    let held = false;
    const set = (v: boolean) => {
      if (v === held) return;
      held = v;
      el.classList.toggle('on', v);
      if (v) navigator.vibrate?.(12);
      o.onButton(id, v);
    };
    el.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      set(true);
    };
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = () => set(false);
    releases.push(() => set(false));
    btnMap.set(id, el);
    root.append(el);
  }

  if (typeof document.documentElement.requestFullscreen === 'function') {
    const full = document.createElement('button');
    full.type = 'button';
    full.className = 'tc-full';
    full.textContent = '⛶';
    full.setAttribute('aria-label', 'Full screen');
    full.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void goFullscreen());
    root.append(full);
  }

  const releaseAll = () => {
    endStick();
    releases.forEach((f) => f());
  };
  const noMenu = (e: Event) => e.preventDefault();
  window.addEventListener('blur', releaseAll);
  root.addEventListener('contextmenu', noMenu);

  return {
    setCooldowns(power1Frac: number, power2Frac: number) {
      const p1Btn = btnMap.get('power1');
      const p2Btn = btnMap.get('power2');
      if (p1Btn) {
        const a = Math.max(0, Math.min(1, power1Frac));
        p1Btn.style.setProperty('--cd', `${Math.round(a * 360)}deg`);
        p1Btn.classList.toggle('is-cooling', a > 0.02);
      }
      if (p2Btn) {
        const s = Math.max(0, Math.min(1, power2Frac));
        p2Btn.style.setProperty('--cd', `${Math.round(s * 360)}deg`);
        p2Btn.classList.toggle('is-cooling', s > 0.02);
      }
    },
    destroy() {
      releaseAll();
      window.removeEventListener('blur', releaseAll);
      root.removeEventListener('contextmenu', noMenu);
      root.remove();
      style.remove();
    },
  };
}
