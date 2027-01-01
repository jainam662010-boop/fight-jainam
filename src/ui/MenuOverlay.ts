import { MAP_META, type MapId } from '../arena/maps';
import { QUALITY_LEVELS, QUALITY_PRESETS, type QualityLevel } from '../quality/presets';
import { FIGHTERS, type Fighter } from './CharacterSelect';
import { getSavedTouchMode, goFullscreen, isTouchDevice, setSavedTouchMode, type TouchMode } from './TouchControls';

export type MenuScreen = 'hidden' | 'title' | 'room-create' | 'room-join' | 'quickmatch' | 'settings' | 'pause' | 'disconnect';
export type LobbyMode = 'local' | 'online' | 'create' | 'join';

export interface LobbyPlayerSlot {
  readonly name: string;
  readonly fighter: Fighter['id'];
  readonly ready: boolean;
}

export interface MenuCallbacks {
  onStartLocal(mapId: MapId): void;
  onOpenFighterSelect(): void;
  onSelectMap(mapId: MapId): void;
  onSelectFighter(fighter: Fighter['id']): void;
  onSelectQuality(level: QualityLevel): void;
  onToggleMute(): boolean;
  onVolumeChange(volume: number): void;
  onMenuClick(): void;
  onMenuHover?(): void;
  onPauseChange(paused: boolean): void;
  onRematch(): void;
  onMainMenu(): void;
  onLeaveRoom(): void;
  onCreateRoom(code: string): void;
  onJoinRoom(code: string): void;
  onQuickMatch(): void;
  onNameChange?(name: string): void;
  onTouchModeChange?(mode: TouchMode): void;
}

const NAME_STORAGE_KEY = 'frostspire.playerName.v1';

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function loadSavedName(): string {
  try {
    const raw = window.localStorage?.getItem(NAME_STORAGE_KEY);
    if (raw && raw.trim()) return raw.trim().slice(0, 16);
  } catch {
    // ignore storage errors
  }
  return 'Warrior';
}

function fighterMeta(id: Fighter['id']): Fighter {
  return FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0]!;
}

/**
 * Full-screen game lobby (.io shooter style):
 * - No popup box or heavy blur over the fighter — live 3D fighter stands sharp in the center.
 * - Top: FROSTSPIRE logo, editable player name, Settings, Fullscreen.
 * - Left: Play Online, Create Room, Join Room, Local 1v1.
 * - Right: Selected fighter name/abilities + Change Fighter; arena preview + Change Arena.
 * - Bottom center: One big PLAY button showing the chosen mode.
 */
export class MenuOverlay {
  private readonly backdrop: HTMLDivElement;
  private readonly pauseBtn: HTMLButtonElement;
  private screen: MenuScreen = 'hidden';
  private mode: LobbyMode = 'local';
  private selectedMap: MapId = 'frostspire';
  private selectedFighter: Fighter['id'] = 'p1';
  private selectedQuality: QualityLevel = 'medium';
  private touchMode: TouchMode = getSavedTouchMode();
  private playerName: string = loadSavedName();
  private opponentSlot: LobbyPlayerSlot | null = null;
  private muted = false;
  private volume = 0.72;
  private roomCode = '';
  private roomStatus = '';
  private roomLoading = false;
  private debugLines: readonly string[] = [];
  private readonly onKey = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'KeyP') {
      if (this.screen === 'hidden') this.show('pause');
      else if (this.screen === 'pause') this.show('hidden');
    } else if (e.code === 'Escape') {
      if (this.screen === 'pause') this.show('hidden');
      else if (
        this.screen === 'settings' ||
        this.screen === 'room-create' ||
        this.screen === 'room-join' ||
        this.screen === 'quickmatch'
      ) {
        if (this.screen !== 'settings') this.callbacks.onLeaveRoom();
        this.show('title');
      }
    }
  };

  constructor(
    parent: HTMLElement,
    private readonly callbacks: MenuCallbacks,
  ) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'lobby-layer';
    this.backdrop.hidden = true;
    parent.appendChild(this.backdrop);

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.className = 'pause-fab';
    this.pauseBtn.dataset.pauseBtn = '';
    this.pauseBtn.setAttribute('aria-label', 'Pause menu');
    this.pauseBtn.textContent = isTouchDevice() ? '⏸' : 'PAUSE';
    this.pauseBtn.addEventListener('click', () => {
      this.callbacks.onMenuClick();
      if (this.screen === 'hidden') this.show('pause');
      else if (this.screen === 'pause') this.show('hidden');
    });
    parent.appendChild(this.pauseBtn);

    window.addEventListener('keydown', this.onKey);
  }

  get name(): string {
    return this.playerName;
  }

  get current(): MenuScreen {
    return this.screen;
  }

  get isOpen(): boolean {
    return this.screen !== 'hidden';
  }

  setMap(mapId: MapId): void {
    this.selectedMap = mapId;
    if (this.screen !== 'hidden') this.render();
  }

  setFighter(id: Fighter['id']): void {
    this.selectedFighter = id;
    if (this.screen !== 'hidden') this.render();
  }

  setOpponentSlot(slot: LobbyPlayerSlot | null): void {
    this.opponentSlot = slot;
    if (this.screen === 'room-create' || this.screen === 'room-join' || this.screen === 'quickmatch') this.render();
  }

  setQuality(level: QualityLevel): void {
    this.selectedQuality = level;
    if (this.screen === 'pause' || this.screen === 'settings') this.render();
  }

  setDebugLog(lines: readonly string[]): void {
    this.debugLines = lines;
    const pre = this.backdrop.querySelector<HTMLElement>('[data-net-debug]');
    if (pre) {
      pre.textContent = lines.slice(-14).join('\n');
      pre.scrollTop = pre.scrollHeight;
    }
  }

  private debugBoxHtml(): string {
    const text = this.debugLines.slice(-14).join('\n') || 'No network events yet.';
    return `
      <details class="net-debug" open>
        <summary style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;font-size:10px;font-weight:800;letter-spacing:.14em;color:#5ec8ff">
          <span>NET DEBUG LOG</span>
          <button type="button" data-copy-debug style="font-size:9px;padding:3px 8px;background:#13263d;color:#eef5ff;border:1px solid #5ec8ff;cursor:pointer">COPY LOG</button>
        </summary>
        <pre data-net-debug style="margin:6px 0 0;max-height:130px;overflow:auto;font:500 10px/1.35 ui-monospace,Consolas,monospace;color:#cfe7ff;background:rgba(3,7,14,.86);padding:6px 8px;white-space:pre-wrap;word-break:break-all;border:1px solid rgba(94,200,255,.22)">${text}</pre>
      </details>
    `;
  }

  private bindCopyDebug(): void {
    this.backdrop.querySelector('[data-copy-debug]')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.debugLines.join('\n')).catch(() => {});
      const btn = e.currentTarget as HTMLButtonElement;
      btn.textContent = 'COPIED!';
      window.setTimeout(() => (btn.textContent = 'COPY LOG'), 1200);
    });
  }

  setRoomStatus(text: string, loading?: boolean): void {
    this.roomStatus = text;
    if (typeof loading === 'boolean') this.roomLoading = loading;
    const statusEl = this.backdrop.querySelector<HTMLElement>('[data-room-status]');
    const loaderEl = this.backdrop.querySelector<HTMLElement>('[data-room-loader]');
    if (loaderEl) loaderEl.hidden = !this.roomLoading;
    if (statusEl) {
      statusEl.textContent = text;
    } else if (this.screen === 'room-create' || this.screen === 'room-join' || this.screen === 'quickmatch') {
      this.render();
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  show(screen: MenuScreen): void {
    this.screen = screen;
    const isOpen = screen !== 'hidden';
    this.backdrop.hidden = !isOpen;
    this.pauseBtn.hidden = isOpen;
    document.documentElement.dataset.screen = isOpen ? 'menu' : 'fight';
    this.callbacks.onPauseChange(screen === 'pause' || screen === 'disconnect' || screen === 'settings');
    if (isOpen) this.render();
  }

  private bindButtonSounds(scope: ParentNode): void {
    scope.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('pointerenter', () => this.callbacks.onMenuHover?.());
    });
  }

  private modeLabel(): string {
    if (this.mode === 'local') return 'LOCAL 1v1';
    if (this.mode === 'create') return 'CREATE ROOM';
    if (this.mode === 'join') return 'JOIN ROOM';
    return 'PLAY ONLINE';
  }

  private render(): void {
    const f = fighterMeta(this.selectedFighter);
    const map = MAP_META[this.selectedMap];

    if (this.screen === 'title') {
      this.backdrop.innerHTML = `
        <div class="lobby-shell">
          <header class="lobby-top">
            <div class="lobby-brand">
              <span class="lobby-brand__mark" aria-hidden="true">◆</span>
              <span class="lobby-brand__text">FROSTSPIRE</span>
            </div>
            <div class="lobby-top__controls">
              <label class="lobby-name">
                <span>NAME</span>
                <input type="text" maxlength="16" value="${this.playerName.replace(/"/g, '&quot;')}" data-lobby-name aria-label="Player name" />
              </label>
              <button type="button" class="lobby-icon-btn" data-lobby="settings" aria-label="Settings" style="width:44px;padding:0;font-size:19px">⚙</button>
              <button type="button" class="lobby-icon-btn" data-lobby="fullscreen" aria-label="Toggle fullscreen" style="width:44px;padding:0;font-size:18px">⛶</button>
            </div>
          </header>

          <aside class="lobby-left" aria-label="Game modes">
            <div class="lobby-section-label">MODES</div>
            <button type="button" class="lobby-mode ${this.mode === 'online' ? 'is-active' : ''}" data-mode="online">
              <strong>PLAY ONLINE</strong>
              <span>Auto-match waiting player</span>
            </button>
            <button type="button" class="lobby-mode ${this.mode === 'create' ? 'is-active' : ''}" data-mode="create">
              <strong>CREATE ROOM</strong>
              <span>Host a 5-letter code</span>
            </button>
            <button type="button" class="lobby-mode ${this.mode === 'join' ? 'is-active' : ''}" data-mode="join">
              <strong>JOIN ROOM</strong>
              <span>Enter a friend’s code</span>
            </button>
            <button type="button" class="lobby-mode ${this.mode === 'local' ? 'is-active' : ''}" data-mode="local">
              <strong>LOCAL 1v1</strong>
              <span>Shared PC keyboard duel</span>
            </button>
          </aside>

          <div class="lobby-center-spacer" aria-hidden="true"></div>

          <aside class="lobby-right" aria-label="Loadout">
            <div class="lobby-panel" style="--accent:${f.accent}">
              <div class="lobby-section-label">FIGHTER</div>
              <div class="lobby-fighter-name">${f.name}</div>
              <div class="lobby-fighter-role">${f.role}</div>
              <ul class="lobby-abilities">
                ${f.abilities.map((a) => `<li><b>${a.name}</b><span>${a.key}</span></li>`).join('')}
              </ul>
              <button type="button" class="lobby-sub-btn" data-lobby="change-fighter">CHANGE FIGHTER</button>
            </div>

            <div class="lobby-panel">
              <div class="lobby-section-label">ARENA</div>
              <div class="lobby-arena-name">${map.label}</div>
              <div class="lobby-fighter-role">${map.subtitle}</div>
              <button type="button" class="lobby-sub-btn" data-lobby="change-arena">CHANGE ARENA</button>
            </div>
          </aside>

          <footer class="lobby-bottom">
            <button type="button" class="lobby-play" data-lobby="play">
              <span class="lobby-play__eyebrow">${this.modeLabel()}</span>
              <span class="lobby-play__text">PLAY</span>
            </button>
          </footer>
        </div>
      `;

      const nameInput = this.backdrop.querySelector<HTMLInputElement>('[data-lobby-name]');
      nameInput?.addEventListener('change', () => {
        const clean = (nameInput.value || '').trim().slice(0, 16) || 'Warrior';
        this.playerName = clean;
        nameInput.value = clean;
        try {
          window.localStorage?.setItem(NAME_STORAGE_KEY, clean);
        } catch {
          // ignore
        }
        this.callbacks.onNameChange?.(clean);
      });

      this.backdrop.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onMenuClick();
          this.mode = btn.dataset.mode as LobbyMode;
          this.render();
        });
      });

      this.backdrop.querySelector('[data-lobby="settings"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.show('settings');
      });
      this.backdrop.querySelector('[data-lobby="fullscreen"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        if (document.fullscreenElement) void document.exitFullscreen();
        else void goFullscreen();
      });
      this.backdrop.querySelector('[data-lobby="change-fighter"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.callbacks.onOpenFighterSelect();
      });
      this.backdrop.querySelector('[data-lobby="change-arena"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        const next: MapId = this.selectedMap === 'frostspire' ? 'war-arena' : 'frostspire';
        this.selectedMap = next;
        this.callbacks.onSelectMap(next);
        this.render();
      });
      this.backdrop.querySelector('[data-lobby="play"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        if (isTouchDevice()) void goFullscreen();
        if (this.mode === 'local') {
          this.show('hidden');
          this.callbacks.onStartLocal(this.selectedMap);
        } else if (this.mode === 'create') {
          this.roomCode = makeRoomCode();
          this.roomLoading = true;
          this.roomStatus = `Creating room ${this.roomCode}…`;
          this.show('room-create');
          this.callbacks.onCreateRoom(this.roomCode);
        } else if (this.mode === 'join') {
          this.roomLoading = false;
          this.roomStatus = '';
          this.show('room-join');
        } else {
          this.roomLoading = true;
          this.roomStatus = 'Looking for an opponent…';
          this.show('quickmatch');
          this.callbacks.onQuickMatch();
        }
      });
      this.bindButtonSounds(this.backdrop);
      return;
    }

    if (this.screen === 'room-create') {
      const opp = this.opponentSlot;
      this.backdrop.innerHTML = `
        <div class="lobby-modal">
          <div class="lobby-modal__head">
            <button type="button" class="lobby-back-btn" data-room="back">← BACK</button>
            <div class="lobby-section-label">HOST ROOM</div>
          </div>
          <div class="room-code-box" style="justify-content:space-between;padding:12px 16px;background:rgba(6,12,22,.82);border:1.5px solid #5ec8ff">
            <span style="font-size:26px;font-weight:900;letter-spacing:.24em;color:#fff">${this.roomCode}</span>
            <button type="button" class="lobby-sub-btn" data-room="copy">COPY CODE</button>
          </div>
          <div class="room-slots">
            <div class="room-slot is-filled">
              <div class="room-slot__role">HOST (YOU)</div>
              <div class="room-slot__name">${this.playerName}</div>
              <div class="room-slot__meta">${f.name}</div>
            </div>
            <div class="room-slot ${opp ? 'is-filled' : ''}">
              <div class="room-slot__role">GUEST</div>
              <div class="room-slot__name">${opp ? opp.name : 'Waiting…'}</div>
              <div class="room-slot__meta">${opp ? fighterMeta(opp.fighter).name : 'Share code with friend'}</div>
            </div>
          </div>
          <div class="room-loader" data-room-loader ${this.roomLoading ? '' : 'hidden'}>
            <div class="room-spinner" aria-hidden="true"></div>
            <div class="room-bar"><i class="room-bar__fill"></i></div>
          </div>
          <div class="room-status" data-room-status>${this.roomStatus || 'Waiting for opponent to join…'}</div>
          ${this.debugBoxHtml()}
        </div>
      `;
      this.bindCopyDebug();
      this.backdrop.querySelector('[data-room="copy"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        void navigator.clipboard?.writeText(this.roomCode).catch(() => {});
        this.roomStatus = `Copied ${this.roomCode}!`;
        this.render();
      });
      this.backdrop.querySelector('[data-room="back"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomLoading = false;
        this.roomCode = '';
        this.roomStatus = '';
        this.opponentSlot = null;
        this.callbacks.onLeaveRoom();
        this.show('title');
      });
      this.bindButtonSounds(this.backdrop);
      return;
    }

    if (this.screen === 'room-join') {
      this.backdrop.innerHTML = `
        <div class="lobby-modal">
          <div class="lobby-modal__head">
            <button type="button" class="lobby-back-btn" data-room="back">← BACK</button>
            <div class="lobby-section-label">JOIN ROOM</div>
          </div>
          <div class="lobby-row">
            <input type="text" maxlength="5" class="room-input" data-room="input" placeholder="ABC12" aria-label="Room code" autofocus />
            <button type="button" class="lobby-action-btn lobby-action-btn--primary" data-room="join">JOIN</button>
          </div>
          <div class="room-loader" data-room-loader ${this.roomLoading ? '' : 'hidden'}>
            <div class="room-spinner" aria-hidden="true"></div>
            <div class="room-bar"><i class="room-bar__fill"></i></div>
          </div>
          <div class="room-status" data-room-status>${this.roomStatus || 'Enter your friend’s 5-letter room code.'}</div>
          <div class="lobby-row" style="margin-top:6px">
            <button type="button" class="lobby-action-btn" data-room="retry-join">RETRY</button>
          </div>
          ${this.debugBoxHtml()}
        </div>
      `;
      this.bindCopyDebug();
      const inputEl = this.backdrop.querySelector<HTMLInputElement>('[data-room="input"]');
      const doJoin = () => {
        this.callbacks.onMenuClick();
        const code = (inputEl?.value || '').trim().toUpperCase();
        if (code.length < 4) {
          this.roomStatus = 'Enter a valid 5-character room code.';
          this.render();
          return;
        }
        this.roomLoading = true;
        this.roomStatus = `Connecting to room ${code}…`;
        this.callbacks.onJoinRoom(code);
        this.render();
      };
      this.backdrop.querySelector('[data-room="join"]')?.addEventListener('click', doJoin);
      this.backdrop.querySelector('[data-room="retry-join"]')?.addEventListener('click', doJoin);
      inputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doJoin();
      });
      this.backdrop.querySelector('[data-room="back"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomLoading = false;
        this.roomStatus = '';
        this.callbacks.onLeaveRoom();
        this.show('title');
      });
      this.bindButtonSounds(this.backdrop);
      return;
    }

    if (this.screen === 'quickmatch') {
      this.backdrop.innerHTML = `
        <div class="lobby-modal">
          <div class="lobby-modal__head">
            <button type="button" class="lobby-back-btn" data-room="back">← BACK</button>
            <div class="lobby-section-label">PLAY ONLINE</div>
          </div>
          <div class="room-loader" data-room-loader ${this.roomLoading ? '' : 'hidden'}>
            <div class="room-spinner" aria-hidden="true"></div>
            <div class="room-bar"><i class="room-bar__fill"></i></div>
          </div>
          <div class="room-status" data-room-status>${this.roomStatus || 'Looking for an opponent…'}</div>
          <div class="lobby-row" style="margin-top:6px">
            <button type="button" class="lobby-action-btn lobby-action-btn--primary" data-qm="retry">RETRY</button>
            <button type="button" class="lobby-action-btn" data-qm="create">CREATE ROOM</button>
          </div>
          ${this.debugBoxHtml()}
        </div>
      `;
      this.bindCopyDebug();
      this.backdrop.querySelector('[data-qm="retry"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomLoading = true;
        this.roomStatus = 'Looking for an opponent…';
        this.callbacks.onQuickMatch();
        this.render();
      });
      this.backdrop.querySelector('[data-qm="create"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomCode = makeRoomCode();
        this.roomLoading = true;
        this.roomStatus = `Creating room ${this.roomCode}…`;
        this.show('room-create');
        this.callbacks.onCreateRoom(this.roomCode);
      });
      this.backdrop.querySelector('[data-room="back"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomLoading = false;
        this.roomStatus = '';
        this.callbacks.onLeaveRoom();
        this.show('title');
      });
      this.bindButtonSounds(this.backdrop);
      return;
    }

    if (this.screen === 'settings' || this.screen === 'pause') {
      const isPause = this.screen === 'pause';
      this.backdrop.innerHTML = `
        <div class="lobby-modal">
          <div class="lobby-modal__head">
            <button type="button" class="lobby-back-btn" data-p="back">${isPause ? '← RESUME' : '← BACK'}</button>
            <div class="lobby-section-label">${isPause ? 'MATCH PAUSED' : 'SETTINGS'}</div>
          </div>
          <div class="lobby-stack">
            ${
              isPause
                ? `<div class="pause-actions-grid">
                     <button type="button" class="lobby-action-btn lobby-action-btn--primary" data-p="resume">RESUME</button>
                     <button type="button" class="lobby-action-btn" data-p="rematch">REMATCH</button>
                     <button type="button" class="lobby-action-btn" data-p="mute">SOUND: ${this.muted ? 'OFF' : 'ON'}</button>
                     <button type="button" class="lobby-action-btn" data-p="menu">MAIN MENU</button>
                   </div>`
                : `<button type="button" class="lobby-action-btn" data-p="mute">SOUND: ${this.muted ? 'OFF' : 'ON'}</button>`
            }
            <label class="lobby-slider">
              <span>VOLUME</span>
              <input type="range" min="0" max="100" value="${Math.round(this.volume * 100)}" data-p-vol />
              <span data-p-vol-pct>${Math.round(this.volume * 100)}%</span>
            </label>
            <div class="pause-toggles-grid">
              <div>
                <div class="lobby-section-label">GRAPHICS QUALITY</div>
                <div class="lobby-row">
                  ${QUALITY_LEVELS.map((q) => `
                    <button type="button" class="lobby-sub-btn ${q === this.selectedQuality ? 'is-active' : ''}" data-p-q="${q}">
                      ${QUALITY_PRESETS[q].label}
                    </button>
                  `).join('')}
                </div>
              </div>
              <div>
                <div class="lobby-section-label">Touch controls</div>
                <div class="lobby-row">
                  ${(['auto', 'on', 'off'] as const).map((m) => `
                    <button type="button" class="lobby-sub-btn ${m === this.touchMode ? 'is-active' : ''}" data-p-touch="${m}">
                      ${m === 'auto' ? 'Auto' : m === 'on' ? 'On' : 'Off'}
                    </button>
                  `).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      this.backdrop.querySelector('[data-p="back"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.show(isPause ? 'hidden' : 'title');
      });
      this.backdrop.querySelector('[data-p="resume"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.show('hidden');
      });
      this.backdrop.querySelector('[data-p="rematch"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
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
        this.callbacks.onMenuClick();
        this.callbacks.onMainMenu();
        this.show('title');
      });
      this.backdrop.querySelectorAll<HTMLButtonElement>('[data-p-q]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onMenuClick();
          const level = btn.dataset.pQ as QualityLevel;
          this.selectedQuality = level;
          this.callbacks.onSelectQuality(level);
          this.render();
        });
      });
      this.backdrop.querySelectorAll<HTMLButtonElement>('[data-p-touch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onMenuClick();
          const mode = btn.dataset.pTouch as TouchMode;
          this.touchMode = mode;
          setSavedTouchMode(mode);
          this.callbacks.onTouchModeChange?.(mode);
          this.render();
        });
      });
      this.bindButtonSounds(this.backdrop);
      return;
    }

    if (this.screen === 'disconnect') {
      this.backdrop.innerHTML = `
        <div class="lobby-modal">
          <div class="lobby-section-label">CONNECTION LOST</div>
          <h2 class="lobby-modal__title">DISCONNECTED</h2>
          <div class="room-status" data-room-status>${this.roomStatus || 'The online match ended.'}</div>
          <div class="lobby-stack" style="margin-top:16px">
            <button type="button" class="lobby-action-btn lobby-action-btn--primary" data-d="menu">MAIN MENU</button>
            <button type="button" class="lobby-action-btn" data-d="room">NEW ROOM</button>
          </div>
          ${this.debugBoxHtml()}
        </div>
      `;
      this.bindCopyDebug();
      this.backdrop.querySelector('[data-d="menu"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomCode = '';
        this.roomStatus = '';
        this.opponentSlot = null;
        this.callbacks.onMainMenu();
        this.show('title');
      });
      this.backdrop.querySelector('[data-d="room"]')?.addEventListener('click', () => {
        this.callbacks.onMenuClick();
        this.roomCode = '';
        this.roomStatus = '';
        this.opponentSlot = null;
        this.callbacks.onLeaveRoom();
        this.show('room-create');
      });
      this.bindButtonSounds(this.backdrop);
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.backdrop.remove();
    this.pauseBtn.remove();
  }
}
