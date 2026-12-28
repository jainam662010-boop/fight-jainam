import type { CharacterAudit, CharacterId } from '../characters/CharacterRig';
import type { LocomotionState } from '../characters/LocomotionController';
import type { QualityLevel } from '../quality/presets';

export interface DevSettings {
  activeCharacter: CharacterId;
  previewState: 'live' | LocomotionState | string;
  playbackSpeed: number;
  transitionDuration: number;
  movementSpeed: number;
  exposure: number;
  fogScale: number;
  shadowsEnabled: boolean;
  qualityLevel: QualityLevel;
  showFootMarkers: boolean;
  showSkeleton: boolean;
  showCollision: boolean;
  showWeaponProps: boolean;
  showGripSocket: boolean;
  showHandLight: boolean;
  showOriginalModel: boolean;
  cameraPreview: boolean;
  gripX: number;
  gripY: number;
  gripZ: number;
  gripRx: number;
  gripRy: number;
  gripRz: number;
}

export const DEFAULT_DEV_SETTINGS: Readonly<DevSettings> = {
  activeCharacter: 'p1',
  previewState: 'live',
  playbackSpeed: 1.0,
  transitionDuration: 0.24,
  movementSpeed: 1.0,
  exposure: 1.0,
  fogScale: 1.0,
  shadowsEnabled: true,
  qualityLevel: 'medium',
  showFootMarkers: false,
  showSkeleton: false,
  showCollision: false,
  showWeaponProps: false,
  showGripSocket: false,
  showHandLight: false,
  showOriginalModel: false,
  cameraPreview: false,
  gripX: 0.0,
  gripY: 0.04,
  gripZ: 0.03,
  gripRx: 86,
  gripRy: -8,
  gripRz: 10,
};

export interface DevDashboardCallbacks {
  onChange(settings: DevSettings): void;
  onPlayPause(playing: boolean): void;
  onReplay(): void;
  onScrub(normalized: number): void;
}

export interface DevTelemetry {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

const LOCOMOTION_STATES: ReadonlyArray<'live' | LocomotionState | string> = [
  'live',
  'frost_summon',
  'idle',
  'walk',
  'turn',
  'stop',
  'sword_preview',
  'run',
];

export function isDevDashboardAllowed(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('dev') === '1' || params.has('dev');
}

export class DevDashboard {
  private settings: DevSettings = { ...DEFAULT_DEV_SETTINGS };
  private isOpen = false;
  private playing = true;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly auditEl: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly scrubInput: HTMLInputElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly callbacks: DevDashboardCallbacks,
  ) {
    const allowed = isDevDashboardAllowed();

    root.insertAdjacentHTML(
      'beforeend',
      `
      <button type="button" class="dev-toggle" data-dev-toggle ${allowed ? '' : 'hidden'} aria-label="Toggle developer dashboard">
        Dev
      </button>

      <aside class="dev-panel" data-dev-panel hidden aria-label="Developer dashboard">
        <div class="dev-panel__head">
          <span>Developer Dashboard</span>
          <button type="button" class="dev-panel__close" data-dev-close aria-label="Close">×</button>
        </div>

        <div class="dev-panel__stats" data-dev-stats>FPS — · 0 ms · 0 draws · 0 tris</div>
        <div class="dev-panel__audit" data-dev-audit>Auditing models…</div>

        <label class="dev-row">
          <span>Character</span>
          <select data-dev-char>
            <option value="p1">Frost Knight (P1)</option>
            <option value="p2">Ember Knight (P2)</option>
          </select>
        </label>

        <label class="dev-row">
          <span>Movement / Clip</span>
          <select data-dev-state>
            ${LOCOMOTION_STATES.map((s) => `<option value="${s}">${s}</option>`).join('')}
          </select>
        </label>

        <div class="dev-row dev-row--btns">
          <button type="button" data-dev-step-back>-1f</button>
          <button type="button" data-dev-play>Pause</button>
          <button type="button" data-dev-step-fwd>+1f</button>
          <button type="button" data-dev-replay>Replay</button>
        </div>
        <div class="dev-row dev-row--btns">
          <button type="button" data-dev-summon>Play frost_summon</button>
          <button type="button" data-dev-walk-inplace>Walk in place</button>
          <button type="button" data-dev-slowmo>0.25×</button>
        </div>

        <label class="dev-row">
          <span>Timeline <b data-dev-scrub-val>0%</b></span>
          <input type="range" min="0" max="1" step="0.01" value="0" data-dev-scrub />
        </label>

        <label class="dev-row">
          <span>Playback Speed <b data-dev-speed-val>1.00×</b></span>
          <input type="range" min="0.25" max="2" step="0.05" value="1" data-dev-speed />
        </label>

        <label class="dev-row">
          <span>Transition <b data-dev-trans-val>0.24s</b></span>
          <input type="range" min="0.05" max="1" step="0.01" value="0.24" data-dev-trans />
        </label>

        <label class="dev-row">
          <span>Move Speed <b data-dev-move-val>1.00×</b></span>
          <input type="range" min="0.5" max="2" step="0.05" value="1" data-dev-move />
        </label>

        <label class="dev-row">
          <span>Quality Preset</span>
          <select data-dev-quality>
            <option value="low">Low</option>
            <option value="medium" selected>Medium</option>
            <option value="high">High</option>
          </select>
        </label>

        <label class="dev-row">
          <span>Exposure <b data-dev-exp-val>1.00</b></span>
          <input type="range" min="0.5" max="1.6" step="0.02" value="1" data-dev-exp />
        </label>

        <label class="dev-row">
          <span>Fog Distance <b data-dev-fog-val>1.00×</b></span>
          <input type="range" min="0.4" max="2.2" step="0.05" value="1" data-dev-fog />
        </label>

        <div class="dev-checks">
          <label><input type="checkbox" data-dev-shadows checked /> Directional shadows</label>
          <label><input type="checkbox" data-dev-foot /> Foot-contact markers</label>
          <label><input type="checkbox" data-dev-skel /> Skeleton helper</label>
          <label><input type="checkbox" data-dev-col /> Collision shapes</label>
          <label><input type="checkbox" data-dev-prop checked /> Weapon prop preview</label>
          <label><input type="checkbox" data-dev-socket /> Grip socket axes (Hand_R)</label>
          <label><input type="checkbox" data-dev-handlight /> Hand/sword preview light</label>
          <label><input type="checkbox" data-dev-orig /> Compare: show ORIGINAL un-repaired GLB</label>
          <label><input type="checkbox" data-dev-cam /> Camera preview shot</label>
        </div>

        <label class="dev-row"><span>Grip Pos X/Y/Z</span>
          <div class="dev-row--btns">
            <input type="range" min="-0.3" max="0.3" step="0.01" value="0" data-dev-gx />
            <input type="range" min="-0.3" max="0.3" step="0.01" value="0.04" data-dev-gy />
            <input type="range" min="-0.3" max="0.3" step="0.01" value="0.03" data-dev-gz />
          </div>
        </label>
        <label class="dev-row"><span>Grip Rot X/Y/Z (deg)</span>
          <div class="dev-row--btns">
            <input type="range" min="-180" max="180" step="2" value="86" data-dev-grx />
            <input type="range" min="-180" max="180" step="2" value="-8" data-dev-gry />
            <input type="range" min="-180" max="180" step="2" value="10" data-dev-grz />
          </div>
        </label>

        <div class="dev-row dev-row--btns">
          <button type="button" data-dev-save>Save JSON</button>
          <button type="button" data-dev-reset>Restore Defaults</button>
        </div>
      </aside>
      `,
    );

    this.toggleBtn = root.querySelector('[data-dev-toggle]')!;
    this.panel = root.querySelector('[data-dev-panel]')!;
    this.statsEl = root.querySelector('[data-dev-stats]')!;
    this.auditEl = root.querySelector('[data-dev-audit]')!;
    this.playBtn = root.querySelector('[data-dev-play]')!;
    this.scrubInput = root.querySelector('[data-dev-scrub]')!;

    this.toggleBtn.addEventListener('click', () => this.toggle());
    root.querySelector('[data-dev-close]')!.addEventListener('click', () => this.setOpen(false));

    root.querySelector<HTMLSelectElement>('[data-dev-char]')!.addEventListener('change', (e) => {
      this.settings.activeCharacter = (e.target as HTMLSelectElement).value as CharacterId;
      this.emit();
    });
    root.querySelector<HTMLSelectElement>('[data-dev-state]')!.addEventListener('change', (e) => {
      this.settings.previewState = (e.target as HTMLSelectElement).value as 'live' | LocomotionState;
      this.emit();
    });

    this.playBtn.addEventListener('click', () => {
      this.playing = !this.playing;
      this.playBtn.textContent = this.playing ? 'Pause' : 'Play';
      this.callbacks.onPlayPause(this.playing);
    });
    root.querySelector('[data-dev-replay]')!.addEventListener('click', () => this.callbacks.onReplay());
    const stepBy = (deltaNorm: number) => {
      this.playing = false;
      this.playBtn.textContent = 'Play';
      this.callbacks.onPlayPause(false);
      const next = Math.max(0, Math.min(1, Number(this.scrubInput.value) + deltaNorm));
      this.scrubInput.value = String(next);
      scrubVal.textContent = `${Math.round(next * 100)}%`;
      this.callbacks.onScrub(next);
    };
    root.querySelector('[data-dev-step-back]')!.addEventListener('click', () => stepBy(-1 / 30));
    root.querySelector('[data-dev-step-fwd]')!.addEventListener('click', () => stepBy(1 / 30));
    root.querySelector('[data-dev-summon]')!.addEventListener('click', () => {
      this.settings.activeCharacter = 'p1';
      this.settings.previewState = 'frost_summon';
      this.playing = true;
      this.playBtn.textContent = 'Pause';
      root.querySelector<HTMLSelectElement>('[data-dev-char]')!.value = 'p1';
      root.querySelector<HTMLSelectElement>('[data-dev-state]')!.value = 'frost_summon';
      this.callbacks.onPlayPause(true);
      this.emit();
      this.callbacks.onReplay();
    });
    root.querySelector('[data-dev-walk-inplace]')!.addEventListener('click', () => {
      this.settings.previewState = 'walk';
      this.playing = true;
      this.playBtn.textContent = 'Pause';
      root.querySelector<HTMLSelectElement>('[data-dev-state]')!.value = 'walk';
      this.callbacks.onPlayPause(true);
      this.emit();
    });
    root.querySelector('[data-dev-slowmo]')!.addEventListener('click', () => {
      this.settings.playbackSpeed = 0.25;
      root.querySelector<HTMLInputElement>('[data-dev-speed]')!.value = '0.25';
      speedVal.textContent = '0.25×';
      this.emit();
    });

    const bindNum = (sel: string, key: keyof DevSettings) => {
      root.querySelector<HTMLInputElement>(sel)!.addEventListener('input', (e) => {
        (this.settings as unknown as Record<string, unknown>)[key] = Number((e.target as HTMLInputElement).value);
        this.emit();
      });
    };
    bindNum('[data-dev-gx]', 'gripX');
    bindNum('[data-dev-gy]', 'gripY');
    bindNum('[data-dev-gz]', 'gripZ');
    bindNum('[data-dev-grx]', 'gripRx');
    bindNum('[data-dev-gry]', 'gripRy');
    bindNum('[data-dev-grz]', 'gripRz');

    const scrubVal = root.querySelector('[data-dev-scrub-val]')!;
    this.scrubInput.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      scrubVal.textContent = `${Math.round(v * 100)}%`;
      this.callbacks.onScrub(v);
    });

    const speedVal = root.querySelector('[data-dev-speed-val]')!;
    root.querySelector<HTMLInputElement>('[data-dev-speed]')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.settings.playbackSpeed = v;
      speedVal.textContent = `${v.toFixed(2)}×`;
      this.emit();
    });

    const transVal = root.querySelector('[data-dev-trans-val]')!;
    root.querySelector<HTMLInputElement>('[data-dev-trans]')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.settings.transitionDuration = v;
      transVal.textContent = `${v.toFixed(2)}s`;
      this.emit();
    });

    const moveVal = root.querySelector('[data-dev-move-val]')!;
    root.querySelector<HTMLInputElement>('[data-dev-move]')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.settings.movementSpeed = v;
      moveVal.textContent = `${v.toFixed(2)}×`;
      this.emit();
    });

    const bindCheck = (sel: string, key: keyof DevSettings) => {
      root.querySelector<HTMLInputElement>(sel)!.addEventListener('change', (e) => {
        (this.settings as unknown as Record<string, unknown>)[key] = (e.target as HTMLInputElement).checked;
        this.emit();
      });
    };
    bindCheck('[data-dev-shadows]', 'shadowsEnabled');
    bindCheck('[data-dev-foot]', 'showFootMarkers');
    bindCheck('[data-dev-skel]', 'showSkeleton');
    bindCheck('[data-dev-col]', 'showCollision');
    bindCheck('[data-dev-prop]', 'showWeaponProps');
    bindCheck('[data-dev-socket]', 'showGripSocket');
    bindCheck('[data-dev-handlight]', 'showHandLight');
    bindCheck('[data-dev-orig]', 'showOriginalModel');
    bindCheck('[data-dev-cam]', 'cameraPreview');

    root.querySelector<HTMLSelectElement>('[data-dev-quality]')!.addEventListener('change', (e) => {
      this.settings.qualityLevel = (e.target as HTMLSelectElement).value as QualityLevel;
      this.emit();
    });
    const expVal = root.querySelector('[data-dev-exp-val]')!;
    root.querySelector<HTMLInputElement>('[data-dev-exp]')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.settings.exposure = v;
      expVal.textContent = v.toFixed(2);
      this.emit();
    });
    const fogVal = root.querySelector('[data-dev-fog-val]')!;
    root.querySelector<HTMLInputElement>('[data-dev-fog]')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.settings.fogScale = v;
      fogVal.textContent = `${v.toFixed(2)}×`;
      this.emit();
    });

    root.querySelector('[data-dev-save]')!.addEventListener('click', () => this.downloadJson());
    root.querySelector('[data-dev-reset]')!.addEventListener('click', () => this.restoreDefaults());

    this.onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.code === 'Backquote' || (e.shiftKey && e.code === 'KeyD')) {
        e.preventDefault();
        this.toggleBtn.hidden = false;
        this.toggle();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  get current(): Readonly<DevSettings> {
    return this.settings;
  }

  toggle(): void {
    this.setOpen(!this.isOpen);
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.panel.hidden = !open;
  }

  updateTelemetry(t: DevTelemetry): void {
    if (!this.isOpen) return;
    const tris = t.triangles >= 1000 ? `${(t.triangles / 1000).toFixed(1)}k` : String(t.triangles);
    this.statsEl.textContent = `FPS ${t.fps > 0 ? Math.round(t.fps) : '—'} · ${t.frameMs.toFixed(1)} ms · ${t.drawCalls} draws · ${tris} tris`;
  }

  updateAudit(audit: CharacterAudit): void {
    if (!audit.loaded) {
      this.auditEl.textContent = `${audit.label}: Loading GLB…`;
      return;
    }
    const rigNote = audit.hasSkeleton
      ? `Rigged (${audit.boneCount} bones, ${audit.clipNames.length} clips)`
      : `UNRIGGED (0 bones, 0 clips — rig in Blender)`;
    this.auditEl.textContent = `${rigNote} · ${Math.round(audit.triangleCount / 1000)}k tris`;
  }

  private emit(): void {
    this.callbacks.onChange({ ...this.settings });
  }

  private downloadJson(): void {
    const blob = new Blob([JSON.stringify(this.settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'frostspire-dev-settings.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  private restoreDefaults(): void {
    this.settings = { ...DEFAULT_DEV_SETTINGS };
    this.root.querySelector<HTMLSelectElement>('[data-dev-char]')!.value = this.settings.activeCharacter;
    this.root.querySelector<HTMLSelectElement>('[data-dev-state]')!.value = this.settings.previewState;
    this.root.querySelector<HTMLInputElement>('[data-dev-speed]')!.value = String(this.settings.playbackSpeed);
    this.root.querySelector<HTMLInputElement>('[data-dev-trans]')!.value = String(this.settings.transitionDuration);
    this.root.querySelector<HTMLInputElement>('[data-dev-move]')!.value = String(this.settings.movementSpeed);
    this.root.querySelector('[data-dev-speed-val]')!.textContent = '1.00×';
    this.root.querySelector('[data-dev-trans-val]')!.textContent = '0.24s';
    this.root.querySelector('[data-dev-move-val]')!.textContent = '1.00×';
    this.root.querySelector<HTMLSelectElement>('[data-dev-quality]')!.value = this.settings.qualityLevel;
    this.root.querySelector<HTMLInputElement>('[data-dev-exp]')!.value = String(this.settings.exposure);
    this.root.querySelector('[data-dev-exp-val]')!.textContent = '1.00';
    this.root.querySelector<HTMLInputElement>('[data-dev-fog]')!.value = String(this.settings.fogScale);
    this.root.querySelector('[data-dev-fog-val]')!.textContent = '1.00×';
    this.root.querySelector<HTMLInputElement>('[data-dev-shadows]')!.checked = true;
    this.root.querySelector<HTMLInputElement>('[data-dev-foot]')!.checked = false;
    this.root.querySelector<HTMLInputElement>('[data-dev-skel]')!.checked = false;
    this.root.querySelector<HTMLInputElement>('[data-dev-col]')!.checked = false;
    this.root.querySelector<HTMLInputElement>('[data-dev-prop]')!.checked = false;
    this.root.querySelector<HTMLInputElement>('[data-dev-orig]')!.checked = false;
    this.root.querySelector<HTMLInputElement>('[data-dev-cam]')!.checked = false;
    this.emit();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
