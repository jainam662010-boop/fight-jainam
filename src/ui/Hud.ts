import { MAP_IDS, MAP_META, type MapId } from '../arena/maps';
import { QUALITY_LEVELS, QUALITY_PRESETS, type QualityLevel, type QualityPreset } from '../quality/presets';

export interface TelemetryView {
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
}

export interface HudCallbacks {
  onSelectQuality(level: QualityLevel): void;
  onSelectMap(mapId: MapId): void;
  onMoveChange(x: number, z: number): void;
}

const BRAND_SIGIL = `
<svg viewBox="0 0 48 48" width="32" height="32" fill="none" aria-hidden="true">
  <path d="M24 4 34.5 20 24 44 13.5 20 24 4Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  <path d="M24 4v40M13.5 20h21M24 20 9.5 30.5M24 20l14.5 10.5" stroke="currentColor" stroke-width="1" opacity=".62"/>
  <circle cx="24" cy="20" r="2.8" fill="currentColor"/>
</svg>`;

const KEY_HINTS: Record<QualityLevel, string> = { low: '1', medium: '2', high: '3' };

function formatTriangles(triangles: number): string {
  if (!Number.isFinite(triangles) || triangles <= 0) return '—';
  if (triangles < 1000) return `${Math.round(triangles)}`;
  if (triangles < 100_000) return `${(triangles / 1000).toFixed(1)}k`;
  return `${Math.round(triangles / 1000)}k`;
}

export class Hud {
  private readonly buttons = new Map<QualityLevel, HTMLButtonElement>();
  private readonly mapButtons = new Map<MapId, HTMLButtonElement>();
  private readonly desc: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly taglineEl: HTMLElement;
  private readonly fpsValue: HTMLElement;
  private readonly drawsValue: HTMLElement;
  private readonly trisValue: HTMLElement;
  private readonly skipIntroBtn: HTMLButtonElement;
  private readonly modelBadge: HTMLElement;
  private readonly windowKeydownHandler: (event: KeyboardEvent) => void;
  private currentMap: MapId = 'frostspire';

  constructor(
    private readonly root: HTMLElement,
    private readonly callbacks: HudCallbacks,
  ) {
    root.innerHTML = `
      <header class="brand">
        <div class="brand__sigil" aria-hidden="true">${BRAND_SIGIL}</div>
        <div class="brand__copy">
          <p class="eyebrow"><span>1v1 Arena Duel</span><span class="eyebrow__rule" aria-hidden="true"></span><span>Live Combat</span></p>
          <h1 class="brand__title" data-map-title>Frostspire Pass</h1>
          <p class="brand__tagline" data-map-tagline>The Sundered Gate</p>
        </div>
      </header>

      <aside class="telemetry" aria-label="Render telemetry">
        <span class="telemetry__stat">
          <i class="telemetry__pulse" aria-hidden="true"></i>
          <strong data-telemetry="fps">—</strong>
          <span class="telemetry__unit">fps</span>
        </span>
        <span class="telemetry__sep telemetry__extra" aria-hidden="true"></span>
        <span class="telemetry__stat telemetry__extra">
          <strong data-telemetry="draws">—</strong>
          <span class="telemetry__unit">draws</span>
        </span>
        <span class="telemetry__sep telemetry__extra" aria-hidden="true"></span>
        <span class="telemetry__stat telemetry__extra">
          <strong data-telemetry="tris">—</strong>
          <span class="telemetry__unit">tris</span>
        </span>
      </aside>

      <div class="map-switcher" role="group" aria-label="Arena map">
        ${MAP_IDS.map(
          (id) => `
          <button type="button" class="map-switcher__btn" data-map="${id}" aria-pressed="${id === 'frostspire'}">
            ${MAP_META[id].label}
          </button>`,
        ).join('')}
      </div>

      <div class="controls-hint" aria-hidden="true">
        <span><b>P1 Paladin</b> WASD · L-Shift Run · F Earthshatter · G Guard</span>
        <span><b>P2 Brute</b> Arrows · R-Shift Run · J Bolt · K Pulse · E Roar · O Guard</span>
        <span><b>Mouse</b> Drag Orbit · Click Attack</span>
        <span><b>M</b> Map</span>
        <span class="model-status" data-model-status>Loading Knights…</span>
      </div>

      <div class="touch-controls touch-controls--move-only" aria-label="Touch movement controls">
        <div class="touch-pad">
          <button type="button" class="touch-btn" data-move="0,-1" aria-label="Up">▲</button>
          <div class="touch-pad__mid">
            <button type="button" class="touch-btn" data-move="-1,0" aria-label="Left">◀</button>
            <button type="button" class="touch-btn" data-move="1,0" aria-label="Right">▶</button>
          </div>
          <button type="button" class="touch-btn" data-move="0,1" aria-label="Down">▼</button>
        </div>
      </div>

      <button type="button" class="skip-intro" data-skip-intro hidden>Skip Preview (Esc)</button>

      <section class="quality" aria-label="Render quality">
        <div class="quality__head">
          <span class="quality__kicker">Render Quality</span>
          <span class="quality__desc" data-quality-desc></span>
        </div>
        <div class="quality__options" role="radiogroup" aria-label="Quality preset">
          ${QUALITY_LEVELS.map((level) => {
            const preset = QUALITY_PRESETS[level];
            return `
              <button
                type="button"
                class="quality__option"
                role="radio"
                aria-checked="false"
                tabindex="-1"
                data-quality="${level}"
                title="${preset.label} — ${preset.description}"
              >
                <span class="quality__key" aria-hidden="true">${KEY_HINTS[level]}</span>
                <span class="quality__option-label">${preset.label}</span>
              </button>`;
          }).join('')}
        </div>
      </section>
    `;

    this.desc = this.query('[data-quality-desc]');
    this.titleEl = this.query('[data-map-title]');
    this.taglineEl = this.query('[data-map-tagline]');
    this.fpsValue = this.query('[data-telemetry="fps"]');
    this.drawsValue = this.query('[data-telemetry="draws"]');
    this.trisValue = this.query('[data-telemetry="tris"]');
    this.modelBadge = this.query('[data-model-status]');
    this.skipIntroBtn = this.query<HTMLButtonElement>('[data-skip-intro]');
    this.skipIntroBtn.addEventListener('click', () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    });

    for (const level of QUALITY_LEVELS) {
      const btn = this.query<HTMLButtonElement>(`[data-quality="${level}"]`);
      this.buttons.set(level, btn);
      btn.addEventListener('click', () => this.callbacks.onSelectQuality(level));
    }
    for (const id of MAP_IDS) {
      const btn = this.query<HTMLButtonElement>(`[data-map="${id}"]`);
      this.mapButtons.set(id, btn);
      btn.addEventListener('click', () => this.callbacks.onSelectMap(id));
    }

    this.root.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((btn) => {
      const [mx, mz] = (btn.dataset.move ?? '0,0').split(',').map(Number);
      const start = (e: Event) => {
        e.preventDefault();
        this.callbacks.onMoveChange(mx!, mz!);
      };
      const stop = () => this.callbacks.onMoveChange(0, 0);
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', stop);
      btn.addEventListener('pointerleave', stop);
      btn.addEventListener('pointercancel', stop);
    });

    this.windowKeydownHandler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;

      const idx = ['1', '2', '3'].indexOf(event.key);
      if (idx >= 0) this.callbacks.onSelectQuality(QUALITY_LEVELS[idx]!);
      else if (event.code === 'KeyM') {
        this.callbacks.onSelectMap(this.currentMap === 'frostspire' ? 'war-arena' : 'frostspire');
      }
    };
    window.addEventListener('keydown', this.windowKeydownHandler);
  }

  setMap(mapId: MapId): void {
    this.currentMap = mapId;
    const meta = MAP_META[mapId];
    this.titleEl.textContent = meta.label;
    this.taglineEl.textContent = meta.subtitle;
    for (const [id, btn] of this.mapButtons.entries()) {
      btn.setAttribute('aria-pressed', id === mapId ? 'true' : 'false');
    }
  }

  setQuality(preset: QualityPreset): void {
    this.root.dataset.quality = preset.level;
    this.desc.textContent = preset.description;
    for (const level of QUALITY_LEVELS) {
      const btn = this.buttons.get(level);
      if (!btn) continue;
      const active = level === preset.level;
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
    }
  }

  setTelemetry(view: TelemetryView): void {
    this.fpsValue.textContent = view.fps > 0 ? `${Math.round(view.fps)}` : '—';
    this.drawsValue.textContent = view.drawCalls > 0 ? `${Math.round(view.drawCalls)}` : '—';
    this.trisValue.textContent = formatTriangles(view.triangles);
  }

  setModelStatus(text: string): void {
    this.modelBadge.textContent = text;
  }

  setIntroActive(active: boolean): void {
    this.skipIntroBtn.hidden = !active;
  }

  reveal(): void {
    this.root.classList.add('is-ready');
  }

  dispose(): void {
    window.removeEventListener('keydown', this.windowKeydownHandler);
  }

  private query<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) throw new Error(`HUD template is missing ${selector}`);
    return el;
  }
}
