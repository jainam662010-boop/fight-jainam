import { MAP_IDS, MAP_META, type MapId } from '../arena/maps';
import { GAME_CHARACTERS } from '../config/gameConfig';
import { QUALITY_LEVELS, QUALITY_PRESETS, type QualityLevel } from '../quality/presets';
import { goFullscreen, isTouchDevice } from './TouchControls';

export type MenuScreen = 'hidden' | 'title' | 'room' | 'select' | 'pause' | 'disconnect';

export interface MenuCallbacks {
  onStartLocal(mapId: MapId): void;
  onSelectMap(mapId: MapId): void;
  onSelectFighter(fighter: 'p1' | 'p2' | 'silva'): void;
  onSelectQuality(level: QualityLevel): void;
  onToggleMute(): boolean;
  onVolumeChange(volume: number): void;
  onMenuClick(): void;
  onPauseChange(paused: boolean): void;
  onRematch(): void;
  onMainMenu(): void;
  onLeaveRoom(): void;
  onCreateRoom(code: string): void;
  onJoinRoom(code: string): void;
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Full dark-fantasy menu flow layered cleanly over the live 3D arena:
 * Title -> Local 1v1 / Online Room (Create & Join) -> Character & Arena Select -> Pause Menu.
 */
export class MenuOverlay {
  private readonly backdrop: HTMLDivElement;
  private readonly pauseBtn: HTMLButtonElement;
  private screen: MenuScreen = 'hidden';
  private selectedMap: MapId = 'frostspire';
  private selectedFighter: 'p1' | 'p2' | 'silva' = 'p1';
  private selectedQuality: QualityLevel = 'medium';
  private muted = false;
  private volume = 0.72;
  private roomCode = '';
  private roomStatus = '';
  private roomLoading = false;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code === 'KeyP') {
      if (this.screen === 'hidden') this.show('pause');
      else if (this.screen === 'pause') this.show('hidden');
    } else if (e.code === 'Escape' && this.screen === 'pause') {
      this.show('hidden');
    }
  };

  constructor(
    parent: HTMLElement,
    private readonly callbacks: MenuCallbacks,
  ) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'menu-overlay';
    this.backdrop.hidden = true;
    parent.appendChild(this.backdrop);

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.className = 'pause-fab';
    this.pauseBtn.dataset.pauseBtn = '';
    this.pauseBtn.setAttribute('aria-label', 'Pause menu');
    this.pauseBtn.textContent = 'PAUSE';
    this.pauseBtn.addEventListener('click', () => {
      if (this.screen === 'hidden') this.show('pause');
      else if (this.screen === 'pause') this.show('hidden');
    });
    parent.appendChild(this.pauseBtn);

    window.addEventListener('keydown', this.onKey);
  }

  setMap(mapId: MapId): void {
    this.selectedMap = mapId;
    if (this.screen !== 'hidden') this.render();
  }

  setQuality(level: QualityLevel): void {
    this.selectedQuality = level;
    if (this.screen === 'pause') this.render();
  }

  setRoomStatus(text: string, loading?: boolean): void {
    this.roomStatus = text;
    if (typeof loading === 'boolean') this.roomLoading = loading;
    const statusEl = this.backdrop.querySelector<HTMLElement>('[data-room-status]');
    const loaderEl = this.backdrop.querySelector<HTMLElement>('[data-room-loader]');
    if (loaderEl) loaderEl.hidden = !this.roomLoading;
    if (statusEl) {
      statusEl.textContent = text;
    } else if (this.screen === 'room') {
      this.render();
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  get current(): MenuScreen {
    return this.screen;
  }

  get isOpen(): boolean {
    return this.screen !== 'hidden';
  }

  show(screen: MenuScreen): void {
    this.screen = screen;
    const isPaused = screen !== 'hidden';
    this.backdrop.hidden = !isPaused;
    this.pauseBtn.hidden = screen === 'title' || screen === 'room' || screen === 'select' || screen === 'disconnect';
    this.callbacks.onPauseChange(screen === 'pause' || screen === 'disconnect');
    if (isPaused) this.render();
  }

  private render(): void {
    if (this.screen === 'title') {
      this.backdrop.innerHTML = `
        <div class="menu-card">
          <div class="menu-eyebrow">1v1 FANTASY ARENA</div>
          <h2 class="menu-title">FROSTSPIRE</h2>
          <div class="menu-actions">
            <button type="button" class="menu-btn menu-btn--primary" data-m="local">LOCAL 1v1</button>
            <button type="button" class="menu-btn" data-m="online">ONLINE ROOM</button>
            <button type="button" class="menu-btn" data-m="select">FIGHTERS &amp; ARENA</button>
          </div>
          <div class="menu-meta">PC: Keyboard / Gamepad · Phone: Landscape Touch</div>
        </div>
      `;
      this.backdrop.querySelector('[data-m="local"]')?.addEventListener('click', () => {
        if (isTouchDevice()) void goFullscreen();
        this.show('hidden');
        this.callbacks.onStartLocal(this.selectedMap);
      });
      this.backdrop.querySelector('[data-m="online"]')?.addEventListener('click', () => {
        if (isTouchDevice()) void goFullscreen();
        this.roomStatus = '';
        this.show('room');
      });
      this.backdrop.querySelector('[data-m="select"]')?.addEventListener('click', () => this.show('select'));
      return;
    }

    if (this.screen === 'room') {
      this.backdrop.innerHTML = `
        <div class="menu-card">
          <div class="menu-eyebrow">ONLINE 1v1</div>
          <h2 class="menu-heading">ROOM CODE</h2>
          <div class="menu-row">
            <button type="button" class="menu-btn menu-btn--primary" data-room="create">CREATE ROOM</button>
          </div>
          ${this.roomCode ? `<div class="room-code-box"><span>${this.roomCode}</span><button type="button" class="menu-chip" data-room="copy">COPY</button></div>` : ''}
          <div class="menu-divider">OR JOIN</div>
          <div class="menu-row">
            <input type="text" maxlength="5" class="room-input" data-room="input" placeholder="ABC12" aria-label="Room code" />
            <button type="button" class="menu-btn" data-room="join">JOIN</button>
          </div>
          <div class="room-loader" data-room-loader ${this.roomLoading ? '' : 'hidden'}>
            <div class="room-spinner" aria-hidden="true"></div>
            <div class="room-bar"><i class="room-bar__fill"></i></div>
          </div>
          <div class="room-status" data-room-status>${this.roomStatus || 'Create a code or enter your friend’s 5-letter code.'}</div>
          <button type="button" class="menu-link" data-room="back">← BACK</button>
        </div>
      `;
      this.backdrop.querySelector('[data-room="create"]')?.addEventListener('click', () => {
        this.roomCode = makeRoomCode();
        this.roomLoading = true;
        this.roomStatus = `Creating room ${this.roomCode}…`;
        this.callbacks.onCreateRoom(this.roomCode);
        this.render();
      });
      this.backdrop.querySelector('[data-room="copy"]')?.addEventListener('click', () => {
        void navigator.clipboard?.writeText(this.roomCode).catch(() => {});
        this.roomStatus = `Copied ${this.roomCode}!`;
        this.render();
      });
      this.backdrop.querySelector('[data-room="join"]')?.addEventListener('click', () => {
        const input = this.backdrop.querySelector<HTMLInputElement>('[data-room="input"]');
        const code = (input?.value || '').trim().toUpperCase();
        if (code.length < 4) {
          this.roomStatus = 'Enter a valid 5-character room code.';
          this.render();
          return;
        }
        this.roomLoading = true;
        this.roomStatus = `Connecting to room ${code}…`;
        this.callbacks.onJoinRoom(code);
        this.render();
      });
      this.backdrop.querySelector('[data-room="back"]')?.addEventListener('click', () => {
        this.roomLoading = false;
        this.roomCode = '';
        this.roomStatus = '';
        this.callbacks.onLeaveRoom();
        this.show('title');
      });
      return;
    }

    if (this.screen === 'select') {
      const p1 = GAME_CHARACTERS.p1;
      const p2 = GAME_CHARACTERS.p2;
      this.backdrop.innerHTML = `
        <div class="menu-card menu-card--wide">
          <div class="menu-eyebrow">PICK YOUR FIGHTER &amp; ARENA</div>
          <div class="fighter-grid">
            <button type="button" class="fighter-card ${this.selectedFighter === 'p1' ? 'is-selected' : ''}" data-pick="p1">
              <div class="fighter-card__tag">${this.selectedFighter === 'p1' ? 'SELECTED ✓' : 'TAP TO PICK'}</div>
              <div class="fighter-card__name">${p1.name}</div>
              <div class="fighter-stat">HP <span>${p1.maxHp}</span></div>
              <div class="fighter-stat">SPD <span>${p1.runSpeed.toFixed(1)}</span></div>
              <div class="fighter-stat">WEAPON <span>Greatsword</span></div>
              <div class="fighter-stat">POWERS <span>Slash · Earthshatter · Guard</span></div>
            </button>
            <button type="button" class="fighter-card fighter-card--p2 ${this.selectedFighter === 'p2' ? 'is-selected' : ''}" data-pick="p2">
              <div class="fighter-card__tag">${this.selectedFighter === 'p2' ? 'SELECTED ✓' : 'TAP TO PICK'}</div>
              <div class="fighter-card__name">${p2.name}</div>
              <div class="fighter-stat">HP <span>${p2.maxHp}</span></div>
              <div class="fighter-stat">SPD <span>${p2.runSpeed.toFixed(1)}</span></div>
              <div class="fighter-stat">WEAPON <span>Runic Fist</span></div>
              <div class="fighter-stat">POWERS <span>Bolt · Pulse · Roar</span></div>
            </button>
            <button type="button" class="fighter-card fighter-card--silva ${this.selectedFighter === 'silva' ? 'is-selected' : ''}" data-pick="silva">
              <div class="fighter-card__tag">${this.selectedFighter === 'silva' ? 'SELECTED ✓' : 'NEW · TAP TO PICK'}</div>
              <div class="fighter-card__name">Silva Stone</div>
              <div class="fighter-stat">HP <span>${p1.maxHp}</span></div>
              <div class="fighter-stat">SPD <span>${p1.runSpeed.toFixed(1)}</span></div>
              <div class="fighter-stat">WEAPON <span>Steel Magic</span></div>
              <div class="fighter-stat">POWERS <span>Ankh · Aegis · Slash</span></div>
            </button>
          </div>
          <div class="arena-pills">
            ${MAP_IDS.map((id) => `
              <button type="button" class="menu-chip ${id === this.selectedMap ? 'is-active' : ''}" data-sel-map="${id}">
                ${MAP_META[id].label}
              </button>
            `).join('')}
          </div>
          <div class="menu-row">
            <button type="button" class="menu-btn" data-sel="back">BACK</button>
            <button type="button" class="menu-btn menu-btn--primary" data-sel="fight">READY · FIGHT!</button>
          </div>
        </div>
      `;
      this.backdrop.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.pick as 'p1' | 'p2' | 'silva';
          this.selectedFighter = id;
          this.callbacks.onMenuClick();
          this.callbacks.onSelectFighter(id);
          this.render();
        });
      });
      this.backdrop.querySelectorAll<HTMLButtonElement>('[data-sel-map]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mapId = btn.dataset.selMap as MapId;
          this.selectedMap = mapId;
          this.callbacks.onMenuClick();
          this.callbacks.onSelectMap(mapId);
          this.render();
        });
      });
      this.backdrop.querySelector('[data-sel="back"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.show('title');
      });
      this.backdrop.querySelector('[data-sel="fight"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.show('hidden');
        this.callbacks.onStartLocal(this.selectedMap);
      });
      return;
    }

    if (this.screen === 'pause') {
      this.backdrop.innerHTML = `
        <div class="menu-card">
          <div class="menu-eyebrow">MATCH PAUSED</div>
          <h2 class="menu-heading">PAUSE</h2>
          <div class="menu-actions">
            <button type="button" class="menu-btn menu-btn--primary" data-p="resume">RESUME</button>
            <button type="button" class="menu-btn" data-p="rematch">REMATCH</button>
            <button type="button" class="menu-btn" data-p="mute">SOUND: ${this.muted ? 'OFF' : 'ON'}</button>
            <label style="display:flex;align-items:center;gap:10px;font-size:11px;font-weight:800;letter-spacing:.08em;color:#b8d9f8;padding:4px 6px">
              <span>VOL</span>
              <input type="range" min="0" max="100" value="${Math.round(this.volume * 100)}" data-p-vol style="flex:1;accent-color:#5ec8ff" />
              <span data-p-vol-pct>${Math.round(this.volume * 100)}%</span>
            </label>
            <button type="button" class="menu-btn" data-p="menu">MAIN MENU</button>
          </div>
          <div class="arena-pills">
            ${QUALITY_LEVELS.map((q) => `
              <button type="button" class="menu-chip ${q === this.selectedQuality ? 'is-active' : ''}" data-p-q="${q}">
                ${QUALITY_PRESETS[q].label}
              </button>
            `).join('')}
          </div>
        </div>
      `;
      this.backdrop.querySelector('[data-p="resume"]')?.addEventListener('click', () => this.show('hidden'));
      this.backdrop.querySelector('[data-p="rematch"]')?.addEventListener('click', () => {
        this.show('hidden');
        this.callbacks.onRematch();
      });
      this.backdrop.querySelector('[data-p="mute"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.muted = this.callbacks.onToggleMute();
        this.render();
      });
      this.backdrop.querySelector<HTMLInputElement>('[data-p-vol]')?.addEventListener('input', (e) => {
        const val = Number((e.target as HTMLInputElement).value) / 100;
        this.volume = val;
        this.callbacks.onVolumeChange(val);
        const pct = this.backdrop.querySelector('[data-p-vol-pct]');
        if (pct) pct.textContent = `${Math.round(val * 100)}%`;
      });
      this.backdrop.querySelector('[data-p="menu"]')?.addEventListener('click', () => {
        this.callbacks.onMainMenu();
        this.show('title');
      });
      this.backdrop.querySelectorAll<HTMLButtonElement>('[data-p-q]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const level = btn.dataset.pQ as QualityLevel;
          this.selectedQuality = level;
          this.callbacks.onSelectQuality(level);
          this.render();
        });
      });
      return;
    }

    if (this.screen === 'disconnect') {
      this.backdrop.innerHTML = `
        <div class="menu-card">
          <div class="menu-eyebrow">CONNECTION LOST</div>
          <h2 class="menu-heading">DISCONNECTED</h2>
          <div class="room-status" data-room-status>${this.roomStatus || 'The online match ended.'}</div>
          <div class="menu-actions" style="margin-top:16px">
            <button type="button" class="menu-btn menu-btn--primary" data-d="menu">MAIN MENU</button>
            <button type="button" class="menu-btn" data-d="room">NEW ROOM</button>
          </div>
        </div>
      `;
      this.backdrop.querySelector('[data-d="menu"]')?.addEventListener('click', () => {
        this.roomCode = '';
        this.roomStatus = '';
        this.callbacks.onMainMenu();
        this.show('title');
      });
      this.backdrop.querySelector('[data-d="room"]')?.addEventListener('click', () => {
        this.roomCode = '';
        this.roomStatus = '';
        this.callbacks.onLeaveRoom();
        this.show('room');
      });
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.backdrop.remove();
    this.pauseBtn.remove();
  }
}
