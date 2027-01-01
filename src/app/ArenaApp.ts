import { Vector3 } from 'three';
import { ARENA_MAPS, MAP_META, type MapId } from '../arena/maps';
import { GLB_SLOTS } from '../assets/catalog';
import { GlbAssetLoader, type AssetLoadReport } from '../assets/GlbAssetLoader';
import { ArenaCamera } from '../camera/ArenaCamera';
import { SmartArenaCamera } from '../camera/SmartArenaCamera';
import { CharacterStage, type CharacterStageSnapshot } from '../characters/CharacterStage';
import { FixedStepClock } from '../core/FixedStepClock';
import { createEmptyCommand, type PlayerInputCommand } from '../core/InputCommand';
import { PeerJsAdapter } from '../core/PeerJsAdapter';
import type { FighterArchetype, MatchSimSnapshot } from '../core/SimulationState';
import { InputManager } from '../core/InputManager';
import { FrameStatsTracker } from '../performance/FrameStats';
import { QualityController, readBrowserHints } from '../quality/QualityController';
import type { QualityPreset } from '../quality/presets';
import { FrameLoop } from '../rendering/FrameLoop';
import { RendererHost } from '../rendering/RendererHost';
import { Bursts, CameraFeel, HitStop } from '../feel/GameFeel';
import { CombatHud } from '../ui/CombatHud';
import { DevDashboard, type DevSettings } from '../ui/DevDashboard';
import { Hud } from '../ui/Hud';
import { mountCharacterSelect, type CharacterSelectHandle, type Fighter } from '../ui/CharacterSelect';
import { MenuOverlay } from '../ui/MenuOverlay';
import { fitRenderer, isTouchDevice, mountTouchControls, type TouchControlsHandle } from '../ui/TouchControls';
import { ArenaWorld } from '../world/ArenaWorld';
import { WarArenaWorld } from '../world/WarArenaWorld';
import { SoundManager } from '../audio/SoundManager';
import { createDebugState, type ArenaDebugState } from './debug';

export interface ArenaElements {
  readonly canvas: HTMLCanvasElement;
  readonly stage: HTMLElement;
  readonly hudRoot: HTMLElement;
  readonly boot: HTMLElement;
  readonly bootStatus: HTMLElement;
}

function setBootStatus(element: HTMLElement, text: string): void {
  element.textContent = text;
}

function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      window.setTimeout(resolve, 0);
    });
  });
}

function readAspect(stage: HTMLElement): number {
  const rect = stage.getBoundingClientRect();
  const width = rect.width || window.innerWidth || 16;
  const height = rect.height || window.innerHeight || 9;
  return width / Math.max(1, height);
}

/**
 * Application composition root: dual-arena presentation, grounded locomotion
 * state machine, animation playback wrapper, weapon attachment sockets, and
 * developer dashboard (combat/damage/multiplayer intentionally out of scope).
 */
export class ArenaApp {
  private readonly quality: QualityController;
  private readonly rendererHost: RendererHost;
  private readonly camera: ArenaCamera;
  private readonly smartCamera = new SmartArenaCamera();
  private readonly frostWorld: ArenaWorld;
  private warWorld: WarArenaWorld | null = null;
  private readonly stageChars: CharacterStage;
  private readonly cameraDebugForward = new Vector3();
  private readonly input = new InputManager();
  private readonly simClock = new FixedStepClock();
  private readonly network = new PeerJsAdapter();
  private latestRemoteInput: PlayerInputCommand | null = null;
  private latestRemoteSnapshot: MatchSimSnapshot | null = null;
  private lastGuestInputSeq = 0;
  private remoteModelsReady = false;
  private modelLoadPromise: Promise<void> | null = null;
  private localStartPending = false;
  private selectStartPending = false;
  private matchRestartPending = false;
  private modelErrorEl: HTMLDivElement | null = null;
  private rematchLocalAccepted = false;
  private rematchRemoteAccepted = false;
  private guestSendAccum = 0;
  private lastStageSnap: CharacterStageSnapshot | null = null;
  private readonly hud: Hud;
  private readonly menu: MenuOverlay;
  private touchControls: TouchControlsHandle | null = null;
  private touchFighter: 'p1' | 'silva' | 'p2' | null = null;
  private shadowsAutoDisabled = false;
  private readonly combatHud: CombatHud;
  private paused = false;
  private readonly hitStop = new HitStop();
  private readonly cameraFeel = new CameraFeel();
  private readonly sound = new SoundManager();
  private readonly bursts: Bursts;
  private stepDustTimer = 0;
  private koBanner: HTMLDivElement | null = null;
  private koWinner: 'p1' | 'p2' | null = null;
  private koElapsed = 0;
  private charSelect: CharacterSelectHandle | null = null;
  private selectPreviewId: Fighter['id'] = 'p1';
  private selectLocalLocked = false;
  private selectRemoteLocked = false;
  private selectOnline = false;
  private readonly cineTop: HTMLDivElement;
  private readonly cineBot: HTMLDivElement;
  private readonly netStatsEl: HTMLDivElement;
  private onlineSimTime = 0;
  private latestHostFps: number | null = null;
  private countdownEl: HTMLDivElement | null = null;
  private countdownTimer = 0;
  private lastCountdownLabel = '';
  private impactSlowTimer = 0;
  private localPlayer: 'p1' | 'p2' = 'p1';
  private readonly dev: DevDashboard;
  private readonly stats = new FrameStatsTracker();
  private readonly loop: FrameLoop;
  private readonly debug: ArenaDebugState;
  private readonly motionQuery: MediaQueryList;
  private readonly unsubscribeQuality: () => void;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly elements: ArenaElements;

  private activeMap: MapId = 'frostspire';
  private sceneTime = 0;
  private introElapsed = 0;
  private readonly introDuration = 3.0;
  private introActive = true;
  private orbitYaw = 0;
  private orbitPitch = 0.34;
  private orbitDist = 20;
  private mouseOrbitEnabled = false;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private telemetryAccumulator = 0;
  private framesRendered = 0;
  private bootComplete = false;
  private reducedMotion: boolean;
  private viewportWidth = 0;
  private viewportHeight = 0;
  private appliedPixelRatio = 0;
  private lowFpsStreak = 0;
  private autoDprCap = 2;

  private readonly onQualityChange = (preset: QualityPreset): void => {
    this.applyPreset(preset);
  };
  private readonly onMotionPreference = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
    this.debug.reducedMotion = event.matches;
  };
  private readonly onResize = (): void => {
    this.applyViewport(false);
  };
  private readonly onSkipIntro = (): void => {
    if (!this.introActive) return;
    this.introActive = false;
    this.introElapsed = this.introDuration;
    this.hud.setIntroActive(false);
    this.seedGameplayCamera();
  };

  private seedGameplayCamera(): void {
    const p1 = this.stageChars.p1.root.position;
    const p2 = this.stageChars.p2.root.position;
    this.smartCamera.seedPose(
      this.camera.camera,
      new Vector3((p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5 + 1.45, (p1.z + p2.z) * 0.5),
    );
  }
  private readonly onSkipIntroKey = (event: KeyboardEvent): void => {
    this.sound.unlock();
    if (event.code === 'KeyC' && !this.introActive) {
      this.mouseOrbitEnabled = false;
      this.smartCamera.toggleMode();
      return;
    }
    // Test key for Earthshatter VFX/sound replay on dummy (V = normal, Shift+V = slow motion!)
    if (event.code === 'KeyV' && !this.menu.isOpen && !this.charSelect && this.network.role === 'local') {
      this.stageChars.combat.p1.earthshatterCd = 0;
      this.stageChars.combat.p1.guarding = false;
      this.stageChars.p1.facePoint(this.stageChars.p2.locomotion.x, this.stageChars.p2.locomotion.z);
      if (event.shiftKey) this.impactSlowTimer = 2.6;
      const groundY = ARENA_MAPS[this.activeMap].ice.topY;
      this.stageChars.combat.triggerEarthshatter(this.stageChars.p1, groundY);
      return;
    }
    if (!this.introActive) return;
    if (event.code === 'Escape' || event.code === 'Space' || event.code === 'Enter') {
      this.onSkipIntro();
    }
  };

  private constructor(
    elements: ArenaElements,
    quality: QualityController,
    rendererHost: RendererHost,
    camera: ArenaCamera,
    frostWorld: ArenaWorld,
    stageChars: CharacterStage,
    assetReport: AssetLoadReport,
    reducedMotion: boolean,
  ) {
    this.elements = elements;
    this.quality = quality;
    this.rendererHost = rendererHost;
    this.camera = camera;
    this.frostWorld = frostWorld;
    this.stageChars = stageChars;
    this.reducedMotion = reducedMotion;

    this.frostWorld.scene.add(this.stageChars.group);

    const glInfo = rendererHost.glInfo;
    this.debug = createDebugState({
      quality: quality.current,
      antialias: rendererHost.antialias,
      reducedMotion,
      baseUrl: import.meta.env.BASE_URL,
      glbRequested: GLB_SLOTS.length,
      glbLoaded: [...assetReport.loaded],
      glbFailed: [...assetReport.failed],
      glRenderer: glInfo.renderer,
      glVendor: glInfo.vendor,
      glVersion: glInfo.version,
    });
    window.__arenaDebug = this.debug;

    this.hud = new Hud(elements.hudRoot, {
      onSelectQuality: (level) => this.quality.set(level),
      onSelectMap: (mapId) => this.setMap(mapId),
      onMoveChange: (x, z) => this.input.setTouchMove(x, z),
    });
    this.menu = new MenuOverlay(elements.hudRoot, {
      onStartLocal: (mapId) => {
        void this.startLocalMatch(mapId);
      },
      onOpenFighterSelect: () => {
        this.menu.show('hidden');
        this.openCharacterSelect(false, true);
      },
      onSelectMap: (mapId) => this.setMap(mapId),
      onSelectFighter: (fighter) => {
        void this.applyFighterPick(fighter).catch((error: unknown) => this.showModelLoadError(error, () => {
          void this.applyFighterPick(fighter).catch((retryError: unknown) => this.showModelLoadError(retryError, () => void this.applyFighterPick(fighter)));
        }));
        this.menu.setFighter(fighter);
        const rig = fighter === 'p2' ? this.stageChars.p2 : this.stageChars.p1;
        rig.playVictory();
        this.sound.play(fighter === 'p2' ? 'bolt_cast' : 'swing', 0.85);
      },
      onSelectQuality: (level) => this.quality.set(level),
      onToggleMute: () => {
        this.sound.setMuted(!this.sound.isMuted);
        return this.sound.isMuted;
      },
      onVolumeChange: (v) => {
        this.sound.unlock();
        this.sound.setVolume(v);
      },
      onMenuClick: () => {
        this.sound.unlock();
        this.sound.play('click', 0.65);
      },
      onMenuHover: () => {
        this.sound.play('click', 0.16);
      },
      onNameChange: (name) => {
        if (this.network.role !== 'local') {
          this.network.sendPick(this.localFighterId(), this.selectLocalLocked, name);
        }
      },
      onTouchModeChange: () => {
        this.syncTouchControls();
      },
      onPauseChange: (paused) => {
        this.paused = paused;
        this.syncTouchControls();
      },
      onRematch: () => this.requestRematch(),
      onMainMenu: () => this.returnToMainMenu(),
      onLeaveRoom: () => {
        this.network.dispose();
        this.latestRemoteInput = null;
        this.latestRemoteSnapshot = null;
      },
      onCreateRoom: (code) => {
        this.setLocalPlayerSide('p1');
        this.network.host(code);
      },
      onJoinRoom: (code) => {
        this.setLocalPlayerSide('p2');
        this.network.join(code);
      },
      onQuickMatch: () => {
        this.network.quickMatch();
      },
    });
    this.network.onDebugLog((lines) => {
      this.menu.setDebugLog(lines);
    });
    this.network.onStatus((status, message) => {
      const loading = status === 'hosting' || status === 'connecting' || status === 'searching';
      this.menu.setRoomStatus(message, loading);
      if (status === 'connected') {
        this.setLocalPlayerSide(this.network.role === 'guest' ? 'p2' : 'p1');
        if (this.network.role === 'host') this.network.sendMap(this.activeMap);
        this.onSkipIntro();
        this.menu.show('hidden');
        this.openCharacterSelect(true);
      } else if (status === 'disconnected') {
        this.closeCharacterSelect(false);
        this.koBanner?.remove();
        this.koBanner = null;
        this.menu.setRoomStatus(message, false);
        this.menu.show('disconnect');
      }
    });
    this.network.onRemotePick((id, locked, name) => {
      this.charSelect?.setOpponent(id);
      const arch = id === 'p2' ? 'brute' : id === 'silva' ? 'silva' : 'paladin';
      if (this.network.role === 'host') {
        this.requestArchetypeModel('p2', arch);
      }
      this.menu.setOpponentSlot({
        name: name?.trim() || 'Opponent',
        fighter: (id === 'p2' || id === 'silva' ? id : 'p1'),
        ready: locked,
      });
      if (locked) {
        this.selectRemoteLocked = true;
        this.tryStartAfterSelect();
      }
    });
    this.network.onRemoteInput((cmd) => {
      if (cmd.seq > this.lastGuestInputSeq) {
        this.lastGuestInputSeq = cmd.seq;
      }
      // OR-merge edge actions so back-to-back guest packets inside one frame NEVER drop button presses!
      const prev = this.latestRemoteInput;
      this.latestRemoteInput = prev
        ? {
            ...cmd,
            light: prev.light || cmd.light,
            heavy: prev.heavy || cmd.heavy,
            roll: prev.roll || cmd.roll,
            slide: prev.slide || cmd.slide,
            power: prev.power || cmd.power,
            spin: prev.spin || cmd.spin,
          }
        : cmd;
    });
    this.network.onRemoteSnapshot((snapshot) => {
      this.latestRemoteSnapshot = snapshot;
      this.stageChars.receiveRemoteSnapshot(snapshot);
    });
    this.network.onRemoteMap((mapId) => {
      if (this.network.role === 'guest') {
        this.setMap(mapId);
      }
    });
    this.network.onRemoteReady(() => {
      this.remoteModelsReady = true;
      this.tryStartAfterSelect();
    });
    this.network.onRemoteRematch(() => {
      this.rematchRemoteAccepted = true;
      if (this.rematchLocalAccepted) {
        void this.restartMatchWhenReady(this.network.role === 'host');
      } else {
        const status = this.koBanner?.querySelector<HTMLElement>('[data-ko-rematch-status]');
        if (status) status.textContent = 'Opponent wants a rematch!';
      }
    });
    this.network.onRemoteMatchReset(() => {
      void this.restartMatchWhenReady(false);
    });
    this.network.onRemoteLeave(() => {
      this.latestRemoteInput = null;
      this.latestRemoteSnapshot = null;
    });
    this.input.attach();
    document.addEventListener('fullscreenchange', this.onResize);

    this.bursts = new Bursts(this.frostWorld.scene);
    this.cineTop = document.createElement('div');
    this.cineTop.className = 'cine-bar cine-bar--top';
    this.cineBot = document.createElement('div');
    this.cineBot.className = 'cine-bar cine-bar--bot';
    elements.hudRoot.appendChild(this.cineTop);
    elements.hudRoot.appendChild(this.cineBot);
    const buildBadge = document.createElement('div');
    buildBadge.dataset.buildVersion = typeof __BUILD_VERSION__ === 'string' ? __BUILD_VERSION__ : 'dev';
    buildBadge.textContent = `Build ${buildBadge.dataset.buildVersion}`;
    buildBadge.style.cssText =
      'position:fixed;left:max(8px,env(safe-area-inset-left));bottom:max(4px,env(safe-area-inset-bottom));z-index:60;pointer-events:none;font:600 10px/1 ui-monospace,SFMono-Regular,Consolas,monospace;color:rgba(228,234,242,0.68);background:rgba(10,15,24,0.45);padding:3px 6px;border:1px solid rgba(155,120,74,0.32)';
    elements.hudRoot.appendChild(buildBadge);
    this.netStatsEl = document.createElement('div');
    this.netStatsEl.dataset.netStats = 'true';
    this.netStatsEl.style.cssText =
      'position:fixed;left:max(8px,env(safe-area-inset-left));bottom:calc(24px + env(safe-area-inset-bottom));z-index:60;pointer-events:none;display:none;font:600 10px/1.25 ui-monospace,SFMono-Regular,Consolas,monospace;color:#e4eaf2;background:rgba(16,23,34,0.82);padding:4px 7px;border:1px solid #9b784a';
    elements.hudRoot.appendChild(this.netStatsEl);
    this.stageChars.combat.onWindup = (ev) => {
      this.sound.unlock();
      if (ev.kind === 'earthshatter') {
        this.sound.play('earthshatter_charge', 0.92);
        this.rendererHost.postFX.kickBlur(0.32);
      } else if (ev.kind === 'bolt') {
        this.sound.play('bolt_charge', 0.88);
        this.rendererHost.postFX.kickBlur(0.24);
      } else if (ev.kind === 'ankh') {
        this.sound.play('ankh_charge', 0.88);
        this.rendererHost.postFX.kickBlur(0.26);
      }
    };
    this.stageChars.combat.onImpact = (ev) => {
      this.sound.unlock();
      if (ev.kind === 'earthshatter') {
        // Exact same contact frame: sound + 0.10s hit-stop + camera jolt + VFX already fired!
        this.sound.play('earthshatter', 0.98);
        this.hitStop.hit(0.1);
        this.impactSlowTimer = Math.max(this.impactSlowTimer, 0.2);
        this.cameraFeel.shake(0.95);
        this.cameraFeel.punch(6.2);
        this.rendererHost.postFX.kickBlur(0.68);
    // Remove old square/dot bursts on parry/pulse/slash/bolt — CombatVfxPool drives shaped 3D shards & rings!
      } else if (ev.kind === 'parry') {
        this.sound.play('parry', 0.96);
        this.hitStop.hit(0.13);
        this.impactSlowTimer = 0.14;
        this.cameraFeel.shake(0.5);
        this.cameraFeel.punch(4.0);
      } else if (ev.kind === 'block') {
        // Distinct dull/short feedback for normal block vs bright high-reward perfect parry!
        this.sound.play('block', 0.76);
        this.hitStop.hit(0.05);
        this.cameraFeel.shake(0.24);
      } else if (ev.kind === 'pulse') {
        this.sound.play('pulse', 0.9);
        this.hitStop.hit(0.09);
        this.impactSlowTimer = 0.18;
        this.cameraFeel.shake(0.72);
        this.cameraFeel.punch(4.5);
        this.rendererHost.postFX.kickBlur(0.58);
      } else if (ev.kind === 'roar') {
        this.sound.play('roar', 0.98);
        this.hitStop.hit(0.08);
        this.cameraFeel.shake(0.76);
        this.cameraFeel.punch(4.8);
        this.rendererHost.postFX.kickBlur(0.62);
      } else if (ev.kind === 'aegis') {
        this.sound.play('aegis', 0.95);
        this.hitStop.hit(0.08);
        this.cameraFeel.shake(0.65);
        this.cameraFeel.punch(4.2);
        this.rendererHost.postFX.kickBlur(0.56);
      } else if (ev.kind === 'frost_surge') {
        this.sound.play('frost_surge', 0.95);
        this.hitStop.hit(0.08);
        this.cameraFeel.shake(0.65);
        this.cameraFeel.punch(4.2);
        this.rendererHost.postFX.kickBlur(0.56);
      } else if (ev.kind === 'silva_slash') {
        this.sound.play('silva_slash', 0.88);
        this.hitStop.hit(0.06);
        this.cameraFeel.shake(0.32);
        this.cameraFeel.punch(2.0);
      } else if (ev.kind === 'slash') {
        this.sound.play('sword_hit', 0.88);
        this.hitStop.hit(0.06);
        this.cameraFeel.shake(0.32);
        this.cameraFeel.punch(2.0);
      } else if (ev.kind === 'ankh') {
        this.sound.play('ankh_hit', 0.88);
        this.hitStop.hit(0.06);
        this.cameraFeel.shake(0.34);
      } else {
        this.sound.play('bolt_hit', 0.85);
        this.hitStop.hit(0.06);
        this.cameraFeel.shake(0.32);
      }
    };
    this.stageChars.combat.onKO = (winner, loser) => {
      this.sound.unlock();
      this.sound.play('ko', 0.95);
      this.koWinner = winner;
      this.koElapsed = 0;
      this.hitStop.hit(0.18);
      this.cameraFeel.shake(0.92);
      this.cameraFeel.punch(5.5);
      const loserPos = (loser === 'p1' ? this.stageChars.p1 : this.stageChars.p2).root.position;
      this.bursts.spawn(loserPos.clone().set(loserPos.x, loserPos.y + 1.0, loserPos.z), 0xffcc66, 64, 6.2, 0.13, 0.9);
      this.showKoBanner(winner);
    };
    this.stageChars.onRemoteArchetypeChange = (slot, archetype) => {
      this.requestArchetypeModel(slot, archetype);
    };
    this.stageChars.onRemoteMoveVfx = (_slot, move) => {
      this.sound.unlock();
      if (move === 'heavy') {
        this.sound.play('earthshatter', 0.9);
        this.cameraFeel.shake(0.75);
        this.rendererHost.postFX.kickBlur(0.58);
      } else if (move === 'pulse') {
        this.sound.play('pulse', 0.9);
        this.cameraFeel.shake(0.65);
        this.rendererHost.postFX.kickBlur(0.52);
      } else if (move === 'power') {
        const arch = _slot === 'p2' ? this.stageChars.p2Archetype : this.stageChars.combat.p1Archetype;
        this.sound.play(arch === 'brute' ? 'roar' : arch === 'silva' ? 'aegis' : 'frost_surge', 0.92);
        this.cameraFeel.shake(0.6);
        this.rendererHost.postFX.kickBlur(0.56);
      } else if (move === 'cast_bolt') {
        const arch = _slot === 'p2' ? this.stageChars.p2Archetype : this.stageChars.combat.p1Archetype;
        this.sound.play(arch === 'silva' ? 'ankh_cast' : 'bolt_cast', 0.84);
      } else if (move === 'light') {
        const arch = _slot === 'p2' ? this.stageChars.p2Archetype : this.stageChars.combat.p1Archetype;
        this.sound.play(arch === 'silva' ? 'silva_slash' : 'swing', 0.78);
      }
    };
    this.stageChars.onRemoteKO = (winner) => {
      this.sound.unlock();
      this.sound.play('ko', 0.95);
      this.koWinner = winner;
      this.koElapsed = 0;
      this.showKoBanner(winner);
    };
    this.combatHud = new CombatHud(elements.hudRoot, () => this.resetMatch());
    this.dev = new DevDashboard(elements.hudRoot, {
      onChange: (settings) => this.applyDevSettings(settings),
      onPlayPause: (playing) => this.stageChars.getActive().player.setPlaying(playing),
      onReplay: () => this.stageChars.getActive().player.replay(),
      onScrub: (t) => this.stageChars.getActive().player.seekNormalized(t),
    });

    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.motionQuery.addEventListener('change', this.onMotionPreference);

    this.applyPreset(quality.preset);
    this.hud.setMap(this.activeMap);

    this.unsubscribeQuality = quality.subscribe(this.onQualityChange);

    this.loop = new FrameLoop((elapsed, delta, rawDelta) => {
      this.onFrame(elapsed, delta, rawDelta);
    });

    this.resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(this.onResize) : null;
    this.resizeObserver?.observe(elements.stage);
    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('orientationchange', this.onResize, { passive: true });
    window.visualViewport?.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('keydown', this.onSkipIntroKey);
    elements.stage.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    elements.stage.addEventListener('wheel', this.onWheel, { passive: true });
    elements.stage.addEventListener('contextmenu', this.onContextMenu);
  }

  private localArchetype(): 'paladin' | 'silva' | 'brute' {
    return this.localPlayer === 'p2' ? this.stageChars.p2Archetype : this.stageChars.combat.p1Archetype;
  }

  private localFighterId(): Fighter['id'] {
    const arch = this.localArchetype();
    return arch === 'brute' ? 'p2' : arch === 'silva' ? 'silva' : 'p1';
  }

  private syncTouchControls(): void {
    const myArch = this.localArchetype();
    const fighter: 'p1' | 'silva' | 'p2' =
      myArch === 'brute' ? 'p2' : myArch === 'silva' ? 'silva' : 'p1';
    const shouldShow =
      isTouchDevice() &&
      this.bootComplete &&
      !this.menu.isOpen &&
      !this.charSelect &&
      !this.paused &&
      !this.koWinner;

    if (!shouldShow) {
      if (this.touchControls) {
        this.touchControls.destroy();
        this.touchControls = null;
        this.touchFighter = null;
      }
      return;
    }

    if (this.touchControls && this.touchFighter === fighter) return;
    if (this.touchControls) {
      this.touchControls.destroy();
      this.touchControls = null;
    }
    this.touchFighter = fighter;
    this.touchControls = mountTouchControls(this.elements.hudRoot, {
      fighter,
      onMove: (x, z, run) => {
        this.input.setTouchMove(x, z);
        this.input.setTouchRun(run);
      },
      onButton: (id, pressed) => {
        this.sound.unlock();
        if (id === 'power2') {
          if (fighter === 'p2') {
            if (pressed) this.input.queueAction('p1', 'heavy');
          } else {
            this.input.setTouchGuard(pressed);
          }
          return;
        }
        if (!pressed) return;
        if (id === 'power1') this.input.queueAction('p1', 'light');
        else if (id === 'power') this.input.queueAction('p1', 'power');
        else if (id === 'roll') this.input.queueAction('p1', 'roll');
        else if (id === 'slide') this.input.queueAction('p1', 'slide');
      },
    });
  }

  private setLocalPlayerSide(side: 'p1' | 'p2'): void {
    this.localPlayer = side;
    this.stageChars.setActiveCharacter(side);
    this.smartCamera.setLocalSide(side);
    this.smartCamera.reset();
    this.combatHud.setLocalPlayer(side);
    this.input.setCameraYaw(this.smartCamera.baseYaw);
    this.syncTouchControls();
  }

  private startIntroSweep(): void {
    this.introActive = !this.reducedMotion;
    this.introElapsed = 0;
    this.hud.setIntroActive(this.introActive);
    this.mouseOrbitEnabled = false;
  }

  private startCountdown(): void {
    this.countdownTimer = 2.1;
    this.lastCountdownLabel = '';
    this.sound.unlock();
  }

  private updateCountdown(dt: number): void {
    if (this.countdownTimer <= 0) {
      if (this.countdownEl) {
        this.countdownEl.remove();
        this.countdownEl = null;
      }
      return;
    }
    this.countdownTimer -= dt;
    const label =
      this.countdownTimer > 1.5
        ? '3'
        : this.countdownTimer > 1.0
          ? '2'
          : this.countdownTimer > 0.5
            ? '1'
            : this.countdownTimer > 0
              ? 'FIGHT!'
              : '';
    if (!label) {
      this.countdownEl?.remove();
      this.countdownEl = null;
      return;
    }
    if (label !== this.lastCountdownLabel) {
      this.lastCountdownLabel = label;
      this.countdownEl?.remove();
      const el = document.createElement('div');
      el.className = 'countdown-pop';
      el.textContent = label;
      this.elements.hudRoot.appendChild(el);
      this.countdownEl = el;
      this.sound.play(label === 'FIGHT!' ? 'parry' : 'click', label === 'FIGHT!' ? 0.9 : 0.7);
    }
  }

  private requestRematch(): void {
    if (this.network.role === 'local') {
      void this.restartMatchWhenReady(false);
      return;
    }
    this.rematchLocalAccepted = true;
    this.network.sendRematch();
    if (this.rematchRemoteAccepted) {
      void this.restartMatchWhenReady(this.network.role === 'host');
    } else {
      const status = this.koBanner?.querySelector<HTMLElement>('[data-ko-rematch-status]');
      if (status) status.textContent = 'Waiting for opponent to accept…';
    }
  }

  private async restartMatchWhenReady(sendHostReset: boolean): Promise<void> {
    if (this.matchRestartPending) return;
    this.matchRestartPending = true;
    try {
      await this.ensureModelsReady();
      if (!this.stageChars.modelsReady) throw new Error('Both fighters must be visible before rematching.');
      if (sendHostReset && this.network.role === 'host') this.network.sendMatchReset();
      this.resetMatch();
      this.menu.show('hidden');
      this.startCountdown();
    } catch (error) {
      this.showModelLoadError(error, () => {
        this.hideModelLoadError();
        void this.restartMatchWhenReady(sendHostReset);
      });
    } finally {
      this.matchRestartPending = false;
    }
  }

  private async applyFighterPick(id: Fighter['id']): Promise<void> {
    const archetype = id === 'p2' ? 'brute' : id === 'silva' ? 'silva' : 'paladin';
    if (this.network.role === 'host') {
      // Online host always owns slot p1 — can pick ANY fighter (mirror matches supported!).
      this.combatHud.setLocalPlayer('p1', id === 'silva' ? 'SILVA' : id === 'p2' ? 'BRUTE' : 'PALADIN');
      await this.stageChars.setSlotArchetype('p1', archetype);
      return;
    }
    if (this.network.role === 'guest') {
      // Online guest always owns slot p2 — can pick ANY fighter (never changes host's model!).
      this.combatHud.setLocalPlayer('p2', id === 'silva' ? 'SILVA' : id === 'p2' ? 'BRUTE' : 'PALADIN');
      await this.stageChars.setSlotArchetype('p2', archetype);
      return;
    }
    if (id === 'silva') {
      this.stageChars.combat.p1Archetype = 'silva';
      this.setLocalPlayerSide('p1');
      this.combatHud.setLocalPlayer('p1', 'SILVA');
      await this.stageChars.p1.swapModel('assets/models/characters/p3_fate_knight_packed.glb');
    } else if (id === 'p1') {
      this.stageChars.combat.p1Archetype = 'paladin';
      this.setLocalPlayerSide('p1');
      this.combatHud.setLocalPlayer('p1', 'PALADIN');
      await this.stageChars.p1.swapModel('assets/models/characters/p1_paladin_packed.glb');
    } else {
      this.setLocalPlayerSide('p2');
      await this.stageChars.setSlotArchetype('p2', 'brute');
    }
  }

  private requestArchetypeModel(slot: 'p1' | 'p2', archetype: FighterArchetype): void {
    void this.stageChars.setSlotArchetype(slot, archetype).catch((error: unknown) => {
      this.showModelLoadError(error, () => {
        this.hideModelLoadError();
        this.requestArchetypeModel(slot, archetype);
      });
    });
  }

  private requestModelPath(slot: 'p1' | 'p2', path: string): void {
    const rig = slot === 'p1' ? this.stageChars.p1 : this.stageChars.p2;
    void rig.swapModel(path).catch((error: unknown) => {
      this.showModelLoadError(error, () => {
        this.hideModelLoadError();
        this.requestModelPath(slot, path);
      });
    });
  }

  private async startLocalMatch(mapId: MapId): Promise<void> {
    if (this.localStartPending) return;
    this.localStartPending = true;
    this.hideModelLoadError();
    this.hud.setModelStatus('Loading both fighters…');
    try {
      await this.ensureModelsReady();
      if (!this.stageChars.modelsReady) throw new Error('Both fighter models must be visible before a match can start.');
      this.setMap(mapId);
      this.resetMatch();
      this.startIntroSweep();
      this.startCountdown();
    } catch (error) {
      this.showModelLoadError(error, () => void this.startLocalMatch(mapId));
    } finally {
      this.localStartPending = false;
    }
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.stageChars.modelsReady) return;
    const pending = this.modelLoadPromise;
    if (pending) {
      try {
        await pending;
      } finally {
        if (this.modelLoadPromise === pending) this.modelLoadPromise = null;
      }
    }
    if (!this.stageChars.modelsReady) {
      const task = this.stageChars.loadModels();
      this.modelLoadPromise = task;
      try {
        await task;
      } finally {
        if (this.modelLoadPromise === task) this.modelLoadPromise = null;
      }
    }
    if (!this.stageChars.modelsReady) throw new Error('Both fighter models did not become visible.');
  }

  private showModelLoadError(error: unknown, retry: () => void): void {
    const message = error instanceof Error ? error.message : String(error);
    this.hud.setModelStatus('Fighter model load failed — retry available');
    this.modelErrorEl?.remove();
    const panel = document.createElement('div');
    panel.dataset.modelLoadError = 'true';
    panel.setAttribute('role', 'alert');
    panel.style.cssText = 'position:fixed;z-index:100;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100vw - 32px));padding:20px;background:rgba(9,16,27,.96);border:1px solid #d89b52;color:#f2f6fb;font:600 14px/1.5 system-ui;box-shadow:0 16px 48px #0009';
    const text = document.createElement('p');
    text.textContent = `Could not load both fighter models. ${message}`;
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:16px';
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.textContent = 'RETRY LOAD';
    retryButton.onclick = () => retry();
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.textContent = 'CLOSE';
    closeButton.onclick = () => this.hideModelLoadError();
    for (const button of [retryButton, closeButton]) button.style.cssText = 'padding:9px 13px;background:#15273b;color:#fff;border:1px solid #6485a4;cursor:pointer;font-weight:800';
    actions.append(retryButton, closeButton);
    panel.append(text, actions);
    this.elements.hudRoot.appendChild(panel);
    this.modelErrorEl = panel;
  }

  private hideModelLoadError(): void {
    this.modelErrorEl?.remove();
    this.modelErrorEl = null;
  }

  private async tryStartAfterSelect(): Promise<void> {
    if (!this.charSelect) return;
    if (!this.selectLocalLocked) {
      if (this.selectOnline && this.selectRemoteLocked) {
        this.charSelect.setStatus('Opponent locked in — choose your fighter!');
      }
      return;
    }
    if (this.selectOnline) {
      if (!this.selectRemoteLocked) {
        this.charSelect.setStatus('Waiting for opponent to lock in…');
        return;
      }
      if (!this.remoteModelsReady) {
        this.charSelect.setStatus('Waiting for opponent to finish loading…');
        return;
      }
    }
    if (this.selectStartPending) return;
    const select = this.charSelect;
    this.selectStartPending = true;
    select.setStatus('Mounting both fighters…');
    try {
      await this.stageChars.loadModels();
      if (this.charSelect !== select || !this.selectLocalLocked || (this.selectOnline && !this.selectRemoteLocked)) return;
      if (!this.stageChars.modelsReady) throw new Error('Both selected fighter models are not visible yet.');
      this.rendererHost.renderer.compile(this.activeScene(), this.camera.camera);
      if (this.selectOnline) this.network.sendReady();
      this.closeCharacterSelect(true);
    } catch (error) {
      select.setStatus('A fighter failed to load. Retry, or go back to the lobby.');
      this.showModelLoadError(error, () => {
        this.hideModelLoadError();
        void this.tryStartAfterSelect();
      });
    } finally {
      this.selectStartPending = false;
    }
  }

  private openCharacterSelect(online: boolean, returnToLobbyOnLock = false): void {
    this.closeCharacterSelect(false);
    this.selectOnline = online;
    this.selectLocalLocked = false;
    this.selectRemoteLocked = false;
    this.remoteModelsReady = !online;
    this.lastGuestInputSeq = 0;
    this.paused = true;
    document.documentElement.dataset.screen = 'menu';
    this.input.detach();
    this.input.setTouchMove(0, 0);
    this.input.setTouchGuard(false);
    this.input.setTouchRun(false);
    this.onSkipIntro();
    this.charSelect = mountCharacterSelect(this.elements.hudRoot, {
      seconds: online ? 30 : 0,
      initialId: this.localFighterId(),
      onBack: () => {
        this.closeCharacterSelect(false);
        this.menu.show('title');
      },
      onPreview: (id) => {
        const arch = id === 'p2' ? 'brute' : id === 'silva' ? 'silva' : 'paladin';
        if (this.selectOnline) {
          // Online: ONLY preview & swap your own slot so mirror matches NEVER overwrite the rival!
          const mySlot = this.network.role === 'guest' ? 'p2' : 'p1';
          this.selectPreviewId = mySlot === 'p2' ? 'p2' : 'p1';
          this.stageChars.p1.root.visible = mySlot === 'p1';
          this.stageChars.p2.root.visible = mySlot === 'p2';
          this.requestArchetypeModel(mySlot, arch);
          const rig = mySlot === 'p2' ? this.stageChars.p2 : this.stageChars.p1;
          rig.player.playState('idle');
          this.network.sendPick(id, false, this.menu.name);
          return;
        }
        this.selectPreviewId = id;
        const showP2 = id === 'p2';
        this.stageChars.p1.root.visible = !showP2;
        this.stageChars.p2.root.visible = showP2;
        if (id === 'silva') {
          this.stageChars.combat.p1Archetype = 'silva';
          this.requestModelPath('p1', 'assets/models/characters/p3_fate_knight_packed.glb');
        } else if (id === 'p1') {
          this.stageChars.combat.p1Archetype = 'paladin';
          this.requestModelPath('p1', 'assets/models/characters/p1_paladin_packed.glb');
        } else {
          this.requestArchetypeModel('p2', 'brute');
        }
        const rig = showP2 ? this.stageChars.p2 : this.stageChars.p1;
        rig.player.playState('idle');
      },
      onLock: (id) => {
        this.selectLocalLocked = true;
        void this.applyFighterPick(id).catch((error: unknown) => this.showModelLoadError(error, () => {
          void this.applyFighterPick(id).catch((retryError: unknown) => this.showModelLoadError(retryError, () => void this.applyFighterPick(id)));
        }));
        this.menu.setFighter(id);
        this.sound.unlock();
        this.sound.play('parry', 0.8);
        if (returnToLobbyOnLock && !online) {
          this.closeCharacterSelect(false);
          this.menu.show('title');
          return;
        }
        if (this.selectOnline) this.network.sendPick(id, true, this.menu.name);
        this.tryStartAfterSelect();
      },
    });

    this.charSelect.setLoadProgress(0.15, 'Loading both selected fighters…');
    const load = this.stageChars.loadModels();
    this.modelLoadPromise = load;
    void load.then(() => {
      this.rendererHost.renderer.compile(this.activeScene(), this.camera.camera);
      this.charSelect?.setLoadProgress(1, 'Fighters ready!');
      this.modelLoadPromise = null;
      if (this.selectOnline) this.network.sendReady();
      this.tryStartAfterSelect();
    }).catch((error: unknown) => {
      this.modelLoadPromise = null;
      this.charSelect?.setStatus('Fighter load failed. Retry or go back to the lobby.');
      this.showModelLoadError(error, () => {
        this.hideModelLoadError();
        void this.stageChars.loadModels().then(() => {
          this.charSelect?.setLoadProgress(1, 'Fighters ready!');
          this.tryStartAfterSelect();
        }).catch((retryError: unknown) => this.showModelLoadError(retryError, () => void this.openCharacterSelect(this.selectOnline)));
      });
    });
  }

  private closeCharacterSelect(startMatch: boolean): void {
    if (!this.charSelect) return;
    this.charSelect.destroy();
    this.charSelect = null;
    this.stageChars.p1.root.visible = true;
    this.stageChars.p2.root.visible = true;
    this.input.attach();
    this.paused = false;
    if (startMatch) {
      document.documentElement.dataset.screen = 'fight';
      this.resetMatch();
      if (!this.selectOnline) this.startIntroSweep();
      this.startCountdown();
    }
  }

  private returnToMainMenu(): void {
    this.closeCharacterSelect(false);
    if (this.network.role !== 'local') {
      this.network.sendLeave();
    }
    this.network.dispose();
    this.latestRemoteInput = null;
    this.latestRemoteSnapshot = null;
    this.paused = false;
    this.resetMatch();
    this.input.setTouchMove(0, 0);
    this.input.setTouchGuard(false);
    this.input.setTouchRun(false);
  }

  private resetMatch(): void {
    this.debug.matchResetCount += 1;
    this.koWinner = null;
    this.koElapsed = 0;
    this.impactSlowTimer = 0;
    this.countdownTimer = 0;
    this.lastCountdownLabel = '';
    this.countdownEl?.remove();
    this.countdownEl = null;
    this.rematchLocalAccepted = false;
    this.rematchRemoteAccepted = false;
    this.koBanner?.remove();
    this.koBanner = null;
    this.cineTop.classList.remove('is-active');
    this.cineBot.classList.remove('is-active');
    this.stageChars.p1.root.visible = true;
    this.stageChars.p2.root.visible = true;
    this.stageChars.combat.reset();
    this.stageChars.resetPositions();
    if (!this.stageChars.modelsReady) {
      throw new Error('Match reset blocked because one or both fighter models are not visible.');
    }
    this.onlineSimTime = 0;
    this.smartCamera.reset();
  }

  private showKoBanner(winner: 'p1' | 'p2'): void {
    this.koBanner?.remove();
    const div = document.createElement('div');
    div.dataset.koBanner = winner;
    div.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:42%',
      'transform:translate(-50%,-50%)',
      'z-index:40',
      'text-align:center',
      'padding:20px 36px',
      'border-radius:16px',
      'background:rgba(8,14,24,0.82)',
      'border:1.5px solid rgba(255,205,110,0.6)',
      'backdrop-filter:blur(10px)',
      'font-family:system-ui,-apple-system,sans-serif',
      'color:#fff5e0',
      'box-shadow:0 20px 50px rgba(0,0,0,0.55)',
    ].join(';');
    const youWon = winner === this.localPlayer;
    const title = youWon ? 'YOU WON!' : 'OPPONENT WON';
    const subColor = youWon ? '#ffd06b' : '#ff6b7a';
    div.innerHTML = `
      <div style="font-size:13px;letter-spacing:.26em;color:${subColor};font-weight:800;margin-bottom:6px">${youWon ? 'VICTORY' : 'DEFEAT'}</div>
      <div style="font-size:32px;font-weight:900;letter-spacing:.08em;margin-bottom:10px">${title}</div>
      <div data-ko-rematch-status style="font-size:12px;color:#b8d9f8;min-height:18px;margin-bottom:10px"></div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <button type="button" data-ko-rematch style="pointer-events:auto;background:linear-gradient(180deg,#1b3b5c,#0d2034);color:#eef5ff;border:1.5px solid #5ec8ff;padding:10px 22px;font-size:13px;font-weight:900;letter-spacing:.12em;cursor:pointer;clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)">REMATCH</button>
        <button type="button" data-ko-fighter style="pointer-events:auto;background:rgba(15,25,42,0.92);color:#eef5ff;border:1px solid rgba(201,150,84,0.68);padding:10px 18px;font-size:13px;font-weight:800;letter-spacing:.1em;cursor:pointer;clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)">CHANGE FIGHTER</button>
        <button type="button" data-ko-menu style="pointer-events:auto;background:rgba(15,25,42,0.92);color:#eaf6ff;border:1px solid rgba(155,210,255,0.34);padding:10px 18px;font-size:13px;font-weight:800;letter-spacing:.1em;cursor:pointer;clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)">MAIN MENU</button>
      </div>
    `;
    div.querySelector('[data-ko-rematch]')?.addEventListener('click', () => this.requestRematch());
    div.querySelector('[data-ko-fighter]')?.addEventListener('click', () => {
      this.koBanner?.remove();
      this.koBanner = null;
      this.openCharacterSelect(this.network.role !== 'local');
    });
    div.querySelector('[data-ko-menu]')?.addEventListener('click', () => {
      this.returnToMainMenu();
      this.menu.show('title');
    });
    this.elements.hudRoot.appendChild(div);
    this.koBanner = div;
  }

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownBtn = -1;
  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.introActive) {
      this.onSkipIntro();
      return;
    }
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerDownBtn = e.button;
    // Right-click hold raises Guard (Dark Souls / For Honor feel!).
    if (e.button === 2) {
      this.sound.unlock();
      this.input.setTouchGuard(true);
    }
  };
  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    if (Math.hypot(dx, dy) > 1) {
      this.mouseOrbitEnabled = true;
      this.orbitYaw -= dx * 0.0065;
      this.orbitPitch = Math.max(0.14, Math.min(0.95, this.orbitPitch + dy * 0.0045));
      this.input.setCameraYaw(this.orbitYaw);
    }
  };
  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.input.setTouchGuard(false);
    }
    if (this.isDragging && Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) < 6) {
      this.sound.unlock();
      if (this.pointerDownBtn === 0 && !this.paused && !this.koWinner && !this.introActive && !this.menu.isOpen && !this.charSelect) {
        // Mouse click always feeds the local player's input slot ('p1')!
        this.input.queueAction('p1', 'light');
      }
    }
    this.isDragging = false;
    this.pointerDownBtn = -1;
  };
  private readonly onWheel = (e: WheelEvent): void => {
    this.mouseOrbitEnabled = true;
    this.orbitDist = Math.max(8, Math.min(34, this.orbitDist + e.deltaY * 0.015));
  };

  static async create(elements: ArenaElements): Promise<ArenaApp> {
    const quality = new QualityController();
    const hints = readBrowserHints();
    const initialPreset = quality.preset;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const antialias = !hints.coarsePointer && initialPreset.level !== 'low';

    setBootStatus(elements.bootStatus, 'Waking the renderer…');
    await afterPaint();

    const rendererHost = new RendererHost(elements.canvas, { antialias });
    const camera = new ArenaCamera(readAspect(elements.stage));

    setBootStatus(elements.bootStatus, 'Raising Frostspire Pass…');
    await afterPaint();

    const assetReport = await new GlbAssetLoader().loadAll();

    setBootStatus(elements.bootStatus, 'Preparing fighter…');
    await afterPaint();

    const frostWorld = new ArenaWorld(rendererHost, camera, assetReport.assets);
    // Sundered Sanctum (WarArenaWorld) is lazy-created on demand when actually selected!
    const stageChars = new CharacterStage(ARENA_MAPS.frostspire);

    return new ArenaApp(elements, quality, rendererHost, camera, frostWorld, stageChars, assetReport, reducedMotion);
  }

  private getOrCreateWarWorld(): WarArenaWorld {
    if (!this.warWorld) {
      this.warWorld = new WarArenaWorld();
      this.warWorld.scene.environment = this.frostWorld.scene.environment;
      this.warWorld.scene.environmentIntensity = Math.max(0.72, this.quality.preset.envIntensity);
      this.warWorld.applyQuality(this.quality.preset);
    }
    return this.warWorld;
  }

  private activeScene() {
    return this.activeMap === 'frostspire' ? this.frostWorld.scene : this.getOrCreateWarWorld().scene;
  }

  start(): void {
    document.documentElement.dataset.quality = this.quality.current;
    this.loop.start();
    this.elements.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.hud.setModelStatus('WebGL context lost — retrying…');
    });
    this.elements.canvas.addEventListener('webglcontextrestored', () => {
      this.hud.setModelStatus('WebGL restored!');
      this.applyViewport(true);
    });
    // Only load the single fighter visible on the lobby screen! Opponent loads on Character Select / Play.
    const visibleSlot: 'p1' | 'p2' = this.localPlayer === 'p2' ? 'p2' : 'p1';
    this.modelLoadPromise = this.stageChars.loadVisibleModel(visibleSlot);
    void this.modelLoadPromise.then(() => {
      this.rendererHost.renderer.compile(this.activeScene(), this.camera.camera);
      const a = (visibleSlot === 'p1' ? this.stageChars.p1 : this.stageChars.p2).audit;
      this.hud.setModelStatus(`Lobby fighter ready (${a.boneCount} bones, ${a.clipNames.length} clips)`);
      this.dev.updateAudit(a);
      this.modelLoadPromise = null;
    }).catch((error: unknown) => {
      this.modelLoadPromise = null;
      console.error('[Frostspire] Initial fighter model load failed; match start will retry.', error);
      this.hud.setModelStatus('Fighter model load failed — press Play to retry');
    });
  }

  setMap(mapId: MapId): void {
    if (mapId === this.activeMap) return;
    this.activeMap = mapId;
    this.mouseOrbitEnabled = false;
    this.orbitYaw = 0;
    this.input.setCameraYaw(this.smartCamera.baseYaw);
    this.smartCamera.reset();
    const targetScene = this.activeScene();
    targetScene.add(this.stageChars.group);
    this.bursts.setScene(targetScene);
    this.stageChars.setArena(ARENA_MAPS[mapId]);
    this.elements.stage.setAttribute('aria-label', `${MAP_META[mapId].label} arena`);
    this.hud.setMap(mapId);
    this.menu.setMap(mapId);
    // Restore any active CameraFeel offset/quaternion BEFORE computing the new arena pose
    // so the next frame doesn't overwrite the new camera lookAt with the previous map's quaternion!
    this.cameraFeel.restore(this.camera.camera);
    this.applyCameraPose();
    if (this.network.role === 'host') {
      this.network.sendMap(mapId);
    }
  }

  dispose(): void {
    this.loop.stop();
    this.unsubscribeQuality();
    this.motionQuery.removeEventListener('change', this.onMotionPreference);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onSkipIntroKey);
    this.elements.stage.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.elements.stage.removeEventListener('wheel', this.onWheel);
    this.elements.stage.removeEventListener('contextmenu', this.onContextMenu);
    this.closeCharacterSelect(false);
    document.removeEventListener('fullscreenchange', this.onResize);
    this.input.detach();
    this.network.dispose();
    this.sound.dispose();
    this.menu.dispose();
    this.touchControls?.destroy();
    this.touchControls = null;
    this.combatHud.dispose();
    this.dev.dispose();
    this.hud.dispose();
    this.stageChars.dispose();
    this.frostWorld.dispose();
    this.warWorld?.dispose();
    this.camera.dispose();
    this.rendererHost.dispose();
    if (window.__arenaDebug === this.debug) delete window.__arenaDebug;
  }

  private applyDevSettings(s: DevSettings): void {
    if (s.qualityLevel !== this.quality.current) {
      this.quality.set(s.qualityLevel);
    }
    this.rendererHost.renderer.toneMappingExposure = s.exposure;
    this.frostWorld.atmosphere.setFogScale(s.fogScale, this.quality.preset);
    this.frostWorld.lighting.sun.castShadow = s.shadowsEnabled && this.quality.preset.shadows.enabled;

    this.stageChars.setActiveCharacter(s.activeCharacter);
    this.stageChars.p1.setShowOriginalModel(s.showOriginalModel);
    this.stageChars.setSpeedScale(s.movementSpeed);
    const active = this.stageChars.getActive();
    active.player.playbackSpeed = s.playbackSpeed;
    active.player.transitionDuration = s.transitionDuration;
    this.stageChars.setForcedState('p1', s.activeCharacter === 'p1' && s.previewState !== 'live' ? (s.previewState as never) : null);
    this.stageChars.setForcedState('p2', s.activeCharacter === 'p2' && s.previewState !== 'live' ? (s.previewState as never) : null);
    if (s.previewState !== 'live') {
      active.player.playClip(s.previewState, s.transitionDuration);
    }
    active.applyGripTransform({
      x: s.gripX,
      y: s.gripY,
      z: s.gripZ,
      rx: s.gripRx,
      ry: s.gripRy,
      rz: s.gripRz,
    });
    active.setGripHelpers(s.showGripSocket, s.showHandLight);
    this.stageChars.setDebugOptions({
      showSkeleton: s.showSkeleton,
      showCollision: s.showCollision,
      showFootMarkers: s.showFootMarkers,
      showWeaponProp: s.showWeaponProps,
    });
    this.dev.updateAudit(active.audit);
    if (!s.cameraPreview) this.applyCameraPose();
  }

  private applyPreset(preset: QualityPreset): void {
    this.frostWorld.applyQuality(preset);
    if (this.warWorld) {
      this.warWorld.applyQuality(preset);
      this.warWorld.scene.environmentIntensity = Math.max(0.72, preset.envIntensity);
    }
    this.rendererHost.postFX.setEnabled(preset.level !== 'low');
    this.hud.setQuality(preset);
    this.menu.setQuality(preset.level);
    document.documentElement.dataset.quality = preset.level;
    this.debug.quality = preset.level;
    this.syncOptionDebug(preset);
    this.stats.reset();
    this.telemetryAccumulator = 0;
    this.applyViewport(true);
  }

  private applyViewport(force: boolean): void {
    const rect = this.elements.stage.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || window.innerWidth || 1));
    const height = Math.max(1, Math.round(rect.height || window.innerHeight || 1));
    const dpr = window.devicePixelRatio || 1;
    const dprQuality = Math.max(0.5, Math.min(1, this.autoDprCap / 2));
    const pixelRatio = Math.min(dpr, 2) * dprQuality;

    if (!force && width === this.viewportWidth && height === this.viewportHeight && Math.abs(pixelRatio - this.appliedPixelRatio) < 0.01) {
      return;
    }

    this.viewportWidth = width;
    this.viewportHeight = height;
    const applied = fitRenderer(this.rendererHost.renderer, this.camera.camera, width, height, dprQuality);
    this.rendererHost.postFX.setViewport(width, height, applied);
    this.appliedPixelRatio = applied;
    this.applyCameraPose();

    this.debug.pixelRatio = this.rendererHost.renderer.getPixelRatio();
    // Print live canvas size, CSS size & DPR for phone verification.
    this.elements.stage.dataset.res = `${this.elements.canvas.width}x${this.elements.canvas.height} css ${width}x${height} dpr ${dpr}`;
    this.debug.viewport = {
      width,
      height,
      devicePixelRatio: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    };
  }

  private applyCameraPose(): void {
    const aspect = Math.max(1, this.viewportWidth || window.innerWidth) / Math.max(1, this.viewportHeight || window.innerHeight);
    if (this.activeMap === 'frostspire') {
      this.camera.resize(aspect);
    } else {
      // 6 pillars sit at multiples of 60 deg (i * PI/3); PI/6 aims straight through the open gap.
      const dist = aspect < 1 ? 26 : 18.8;
      const y = aspect < 1 ? 12.8 : 9.4;
      const azimuth = Math.PI / 6;
      this.camera.camera.aspect = aspect;
      this.camera.camera.fov = aspect < 1 ? 50 : 44;
      this.camera.camera.position.set(Math.sin(azimuth) * dist, y, Math.cos(azimuth) * dist);
      this.camera.camera.lookAt(0, 1.35, 0);
      this.camera.camera.updateProjectionMatrix();
    }
    this.syncCameraDebug();
  }

  private onFrame(elapsed: number, delta: number, rawDelta: number): void {
    this.stats.add(rawDelta);
    this.telemetryAccumulator += Math.min(rawDelta, 0.5);
    const baseSimDt = this.hitStop.step(delta);
    if (this.impactSlowTimer > 0) this.impactSlowTimer = Math.max(0, this.impactSlowTimer - rawDelta);
    // Final-blow KO slow motion + crisp heavy-impact slow-mo pulse!
    const slowScale = this.koWinner
      ? this.koElapsed < 1.5
        ? 0.26
        : 1.0
      : this.impactSlowTimer > 0
        ? 0.42
        : 1.0;
    // In online play, keep simulation stepping at unpaused real-time delta on BOTH host and guest
    // so hit-stop / slow-mo / camera shots stay purely visual and never desync prediction!
    const isOnline = this.network.role !== 'local';
    const visualDt = baseSimDt * slowScale;
    const simDt = isOnline ? delta : visualDt;
    if (this.koWinner) this.koElapsed += rawDelta;
    this.updateCountdown(rawDelta);
    const cineActive = Boolean(this.koWinner) || (this.introActive && !this.reducedMotion);
    this.cineTop.classList.toggle('is-active', cineActive);
    this.cineBot.classList.toggle('is-active', cineActive);
    this.cameraFeel.restore(this.camera.camera);

    this.sceneTime += visualDt;
    if (!this.reducedMotion) {
      if (this.activeMap === 'frostspire') this.frostWorld.update(this.sceneTime, visualDt);
      else this.warWorld?.update(this.sceneTime, visualDt);
    }

    // Sync camera yaw BEFORE sampling input so behind-player movement has zero 1-frame lag!
    if (!this.mouseOrbitEnabled && !this.introActive && !this.dev.current.cameraPreview && !this.koWinner) {
      this.input.setCameraYaw(this.smartCamera.baseYaw);
    }

    // Guarantee keyboard/input listeners are active whenever gameplay resumes.
    if (!this.paused && !this.menu.isOpen && !this.charSelect) {
      this.input.attach();
    }
    // Drive authoritative simulation at a fixed 60 Hz strictly via PlayerInputCommands.
    if (!this.paused) {
      if (this.network.role === 'guest') {
        if (this.localPlayer !== 'p2') {
          this.setLocalPlayerSide('p2');
        }
        // Guest predicts local P2 movement at fixed 60 Hz, sends numbered inputs,
        // and reconciles authoritative host snapshots smoothly (opponent interpolated 100 ms behind).
        this.simClock.advance(simDt, (fixedDt) => {
          const primary = this.input.sample('p1');
          const alt = this.input.sample('p2');
          // Online guest (Brute): allow BOTH primary (WASD/F/G/LMB) AND Brute's own keys (J/K/Arrows)!
          const localCmd: PlayerInputCommand = {
            ...primary,
            moveX: primary.moveX !== 0 || primary.moveZ !== 0 ? primary.moveX : alt.moveX,
            moveZ: primary.moveX !== 0 || primary.moveZ !== 0 ? primary.moveZ : alt.moveZ,
            run: primary.run || alt.run,
            light: primary.light || alt.light,
            heavy: primary.heavy || alt.heavy,
            roll: primary.roll || alt.roll,
            slide: primary.slide || alt.slide,
            power: primary.power || alt.power,
            spin: primary.spin || alt.spin,
          };
          this.stageChars.predictGuestStep(localCmd, fixedDt);
          const hasAction =
            localCmd.light || localCmd.heavy || localCmd.roll || localCmd.slide || localCmd.power || localCmd.spin;
          if (hasAction) {
            // Instant 0ms local VFX/animation feedback for the guest's own actions!
            this.stageChars.playLocalGuestActionPreview(localCmd);
          }
          this.guestSendAccum += fixedDt;
          if (hasAction || this.guestSendAccum >= 0.032) {
            this.guestSendAccum = 0;
            this.network.sendGuestInput(localCmd);
          }
        });
        if (this.latestRemoteSnapshot) {
          if (typeof this.latestRemoteSnapshot.hostFps === 'number') {
            this.latestHostFps = this.latestRemoteSnapshot.hostFps;
          }
          if (this.latestRemoteSnapshot.mapId !== this.activeMap) {
            this.setMap(this.latestRemoteSnapshot.mapId);
          }
          const guestVisualDt = rawDelta * slowScale;
          this.stageChars.applyRemoteSnapshot(this.latestRemoteSnapshot, guestVisualDt);
          this.combatHud.update(this.stageChars.combat.p1, this.stageChars.combat.p2, this.stageChars.combat.elapsedSeconds);
        }
      } else {
        this.simClock.advance(simDt, (fixedDt, tick) => {
          let p1Cmd: PlayerInputCommand;
          let p2Cmd: PlayerInputCommand;
          if (this.network.role === 'host') {
            p1Cmd = this.input.sample('p1');
            // Online host: NEVER let local keyboard/mouse control P2!
            // Keep continuous movement held smoothly between packets; consume edge actions once.
            const remote = this.latestRemoteInput ?? createEmptyCommand();
            p2Cmd = remote;
            this.latestRemoteInput = {
              ...remote,
              light: false,
              heavy: false,
              roll: false,
              slide: false,
              power: false,
              spin: false,
            };
          } else if (this.localPlayer === 'p2') {
            // Local play as Brute (p2): BOTH primary (WASD/F/G/LMB) AND Brute keys (Arrows/J/K) work!
            const primary = this.input.sample('p1');
            const alt = this.input.sample('p2');
            p2Cmd = {
              ...primary,
              moveX: primary.moveX !== 0 || primary.moveZ !== 0 ? primary.moveX : alt.moveX,
              moveZ: primary.moveX !== 0 || primary.moveZ !== 0 ? primary.moveZ : alt.moveZ,
              run: primary.run || alt.run,
              light: primary.light || alt.light,
              heavy: primary.heavy || alt.heavy,
              roll: primary.roll || alt.roll,
              slide: primary.slide || alt.slide,
              power: primary.power || alt.power,
              spin: primary.spin || alt.spin,
            };
            p1Cmd = createEmptyCommand();
          } else {
            // Local play as Paladin/Silva (p1): keep dummy opponent (p2) isolated so E/J/K/Arrows don't trigger Brute!
            p1Cmd = this.input.sample('p1');
            p2Cmd = createEmptyCommand();
          }
          this.onlineSimTime += fixedDt;
          this.lastStageSnap = this.stageChars.stepSimulation(
            p1Cmd,
            p2Cmd,
            this.onlineSimTime,
            fixedDt,
            !this.introActive && this.countdownTimer <= 0,
          );
          if (this.network.role === 'host' && tick % 2 === 0) {
            this.network.sendHostSnapshot(
              this.stageChars.getSnapshot(
                tick,
                this.onlineSimTime,
                this.activeMap,
                this.lastGuestInputSeq,
                this.stats.fps,
              ),
            );
          }
        });
      }
    }
    if (this.lastStageSnap) {
      this.combatHud.update(this.lastStageSnap.p1Combat, this.lastStageSnap.p2Combat, this.stageChars.combat.elapsedSeconds);
    }
    if (this.touchControls) {
      const c = this.localPlayer === 'p2' ? this.stageChars.combat.p2 : this.stageChars.combat.p1;
      const myArch = this.localArchetype();
      const atkFrac = myArch === 'brute' ? c.boltCd / 1.8 : c.earthshatterCd / 5.0;
      const spFrac = myArch === 'brute' ? c.pulseCd / 4.0 : 0;
      this.touchControls.setCooldowns(atkFrac, spFrac);
    }
    this.syncTouchControls();
    this.bursts.update(visualDt);

    // Lightweight pooled shader footstep rings while either fighter runs!
    this.stepDustTimer += visualDt;
    if (this.stepDustTimer >= 0.22) {
      this.stepDustTimer = 0;
      const groundY = ARENA_MAPS[this.activeMap].ice.topY;
      const archColor = (a: 'paladin' | 'silva' | 'brute') => (a === 'silva' ? '#ffd06b' : a === 'brute' ? '#ff3355' : '#5ec8ff');
      for (const [rig, colB] of [
        [this.stageChars.p1, archColor(this.stageChars.combat.p1Archetype)],
        [this.stageChars.p2, archColor(this.stageChars.p2Archetype)],
      ] as const) {
        const sp = Math.hypot(rig.locomotion.vx, rig.locomotion.vz);
        if (sp > 2.6) {
          this.stageChars.combat.vfx.spawnStepRing(rig.root.position.x, groundY, rig.root.position.z, '#ffffff', colB);
          this.sound.play(this.activeMap === 'frostspire' ? 'step_ice' : 'step_stone', 0.38);
        }
      }
    }

    // Character select turntable OR main lobby centered idle hero OR preview shot
    if (this.charSelect || this.menu.current === 'title' || this.menu.current === 'settings') {
      const c = (this.charSelect ? this.selectPreviewId === 'p2' : this.localPlayer === 'p2') ? this.stageChars.p2 : this.stageChars.p1;
      const other = c === this.stageChars.p1 ? this.stageChars.p2 : this.stageChars.p1;
      if (!c.root.visible) c.root.visible = true;
      if (other.root.visible && this.menu.current === 'title') other.root.visible = false;
      const angle = this.sceneTime * 0.28;
      c.player.update(rawDelta);
      this.camera.camera.position.set(
        c.root.position.x + Math.sin(angle) * 4.15,
        c.root.position.y + 1.65,
        c.root.position.z + Math.cos(angle) * 4.15,
      );
      this.camera.camera.lookAt(c.root.position.x, c.root.position.y + 1.05, c.root.position.z);
    } else if (this.dev.current.cameraPreview) {
      const c = this.stageChars.getActive();
      const angle = this.sceneTime * 0.25;
      this.camera.camera.position.set(
        c.root.position.x + Math.sin(angle) * 4.8,
        c.root.position.y + 2.1,
        c.root.position.z + Math.cos(angle) * 4.8,
      );
      this.camera.camera.lookAt(c.root.position.x, c.root.position.y + 1.25, c.root.position.z);
    } else if (this.mouseOrbitEnabled && !this.introActive) {
      const c = this.stageChars.getActive().root.position;
      const dist = this.orbitDist;
      const x = c.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * dist;
      const y = c.y + 1.8 + Math.sin(this.orbitPitch) * dist;
      const z = c.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * dist;
      this.camera.camera.position.set(x, y, z);
      this.camera.camera.lookAt(c.x, c.y + 1.3, c.z);
    } else if (this.introActive && !this.reducedMotion) {
      this.introElapsed = Math.min(this.introElapsed + delta, this.introDuration);
      const t = this.introElapsed / this.introDuration;
      const p1 = this.stageChars.p1.root.position;
      const p2 = this.stageChars.p2.root.position;
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const mz = (p1.z + p2.z) * 0.5;
      if (t < 0.88) {
        const ease = 1 - Math.pow(1 - t / 0.88, 2);
        const baseAz = this.activeMap === 'war-arena' ? Math.PI / 6 : 0;
        const arc = baseAz + (this.localPlayer === 'p2' ? Math.PI : 0) + (1 - ease) * 0.55;
        const dist = 16.5 - ease * 3.8;
        this.camera.camera.position.set(
          mx + Math.sin(arc) * dist,
          my + 3.8 - ease * 0.9,
          mz + Math.cos(arc) * dist,
        );
        this.camera.camera.lookAt(mx, my + 1.45, mz);
      } else {
        this.introActive = false;
        this.hud.setIntroActive(false);
        this.seedGameplayCamera();
      }
    } else if (this.koWinner) {
      // Final-blow low-angle hero orbit shot framing both fighters!
      const p1 = this.stageChars.p1.root.position;
      const p2 = this.stageChars.p2.root.position;
      const mx = (p1.x + p2.x) * 0.5;
      const mz = (p1.z + p2.z) * 0.5;
      const shotT = Math.min(1, this.koElapsed / 1.5);
      const ease = shotT * shotT * (3 - 2 * shotT);
      const baseAngle = this.activeMap === 'war-arena' ? Math.PI / 6 : 0.16;
      const angle = baseAngle + (this.localPlayer === 'p2' ? Math.PI : 0) + ease * 0.42;
      const dist = 10.5 - ease * 2.0;
      const avgY = (p1.y + p2.y) * 0.5;
      this.camera.camera.position.lerp(
        p1.clone().set(mx + Math.sin(angle) * dist, avgY + 2.8, mz + Math.cos(angle) * dist),
        1 - Math.exp(-5.2 * Math.min(rawDelta, 0.1)),
      );
      this.camera.camera.lookAt(mx, avgY + 1.28, mz);
    } else {
      // Side-on duel framing is the default; C toggles the original over-the-shoulder camera.
      const aspect = Math.max(1, this.viewportWidth || window.innerWidth) / Math.max(1, this.viewportHeight || window.innerHeight);
      this.smartCamera.update(
        this.camera.camera,
        this.stageChars.p1.root.position,
        this.stageChars.p2.root.position,
        this.activeMap,
        aspect,
        rawDelta,
      );
      this.input.setCameraYaw(this.smartCamera.baseYaw);
    }

    this.cameraFeel.apply(this.camera.camera, rawDelta);
    const activeScene = this.activeScene();
    this.debug.characters = {
      p1Loaded: this.stageChars.p1.hasVisibleModel,
      p2Loaded: this.stageChars.p2.hasVisibleModel,
      bothReady: this.stageChars.modelsReady,
    };
    this.debug.cameraMode = this.smartCamera.currentMode;
    this.syncCameraDebug();
    this.rendererHost.render(activeScene, this.camera.camera, rawDelta);

    this.framesRendered += 1;
    this.debug.framesRendered = this.framesRendered;

    if (!this.bootComplete && this.framesRendered >= 2) this.reveal();
    if (this.telemetryAccumulator >= 0.5) {
      this.telemetryAccumulator %= 0.5;
      this.updateTelemetry();
    }
    void elapsed;
  }

  private reveal(): void {
    this.bootComplete = true;
    this.elements.boot.classList.add('is-hidden');
    this.elements.boot.setAttribute('aria-hidden', 'true');
    this.hud.reveal();
    this.menu.show('title');
    this.hud.setIntroActive(!this.reducedMotion && this.introActive);
    this.debug.ready = true;
    document.documentElement.dataset.ready = 'true';
  }

  private updateTelemetry(): void {
    const metrics = this.rendererHost.metrics;
    const fps = this.stats.fps;
    // Performance ladder when sustained FPS drops below 22:
    // 1) Disable shadows first (no bloom pass exists in this renderer)
    // 2) Step quality preset down (high -> medium -> low)
    // 3) Only then lower DPR (fitRenderer keeps phone sharpness floor)
    if (this.bootComplete && fps > 0 && fps < 22) {
      this.lowFpsStreak += 1;
      if (this.lowFpsStreak >= 4) {
        this.lowFpsStreak = 0;
        if (!this.shadowsAutoDisabled && this.rendererHost.renderer.shadowMap.enabled) {
          this.shadowsAutoDisabled = true;
          this.frostWorld.lighting.sun.castShadow = false;
          this.rendererHost.renderer.shadowMap.enabled = false;
        } else if (this.quality.current === 'high') {
          this.quality.set('medium');
        } else if (this.quality.current === 'medium') {
          this.quality.set('low');
        } else if (this.autoDprCap > 1.5) {
          this.autoDprCap = Math.max(1.5, Math.round((this.autoDprCap - 0.15) * 100) / 100);
          this.applyViewport(true);
        }
      }
    } else if (fps >= 28) {
      this.lowFpsStreak = 0;
    }
    this.hud.setTelemetry({ fps, drawCalls: metrics.drawCalls, triangles: metrics.triangles });
    this.dev.updateTelemetry({ fps, frameMs: this.stats.frameMs, drawCalls: metrics.drawCalls, triangles: metrics.triangles });
    this.debug.fps = Math.round(fps * 10) / 10;
    this.debug.frameMs = Math.round(this.stats.frameMs * 100) / 100;
    this.debug.drawCalls = metrics.drawCalls;
    this.debug.triangles = metrics.triangles;
    this.debug.points = metrics.points;
    this.debug.renderer = { geometries: metrics.geometries, textures: metrics.textures, programs: metrics.programs };

    if (this.network.role === 'local') {
      this.netStatsEl.style.display = 'none';
      this.latestHostFps = null;
    } else {
      if (this.network.role === 'guest') {
        this.network.sendFps(fps);
      }
      const ping = this.network.rttMs !== null ? `${this.network.rttMs}ms` : '—';
      const route = this.network.routeMode;
      const hostFps = this.network.role === 'host' ? Math.round(fps) : this.latestHostFps ?? '—';
      const guestFps = this.network.role === 'guest' ? Math.round(fps) : this.network.remoteFps ?? '—';
      const corrText =
        this.network.role === 'guest'
          ? ` · Corr ${this.stageChars.guestPredictor.stats.lastError.toFixed(2)}m (max ${this.stageChars.guestPredictor.stats.maxError.toFixed(2)}m · ${this.stageChars.guestPredictor.stats.snaps}s)`
          : '';
      this.netStatsEl.textContent = `Ping ${ping} · ${route} · H ${hostFps} / G ${guestFps} FPS${corrText}`;
      this.netStatsEl.style.display = 'block';
    }
  }

  private syncOptionDebug(preset: QualityPreset): void {
    this.debug.options = {
      mistSprites: preset.mistSprites,
      cloudSprites: preset.cloudSprites,
      snowflakes: this.frostWorld.atmosphere.snowfall.visibleFlakes,
      rocks: Math.min(preset.perimeterRocks, this.frostWorld.rocks.total),
      detailTier: preset.detailTier,
      shadows: preset.shadows.enabled,
      shadowMapSize: preset.shadows.mapSize,
      iceGlints: this.frostWorld.ice.glints.count,
    };
  }

  private syncCameraDebug(): void {
    const c = this.camera.camera;
    this.debug.cameraMode = this.smartCamera.currentMode;
    c.getWorldDirection(this.cameraDebugForward);
    this.debug.camera = {
      x: Math.round(c.position.x * 1000) / 1000,
      y: Math.round(c.position.y * 1000) / 1000,
      z: Math.round(c.position.z * 1000) / 1000,
      targetX: Math.round((c.position.x + this.cameraDebugForward.x * 10) * 1000) / 1000,
      targetY: Math.round((c.position.y + this.cameraDebugForward.y * 10) * 1000) / 1000,
      targetZ: Math.round((c.position.z + this.cameraDebugForward.z * 10) * 1000) / 1000,
      fov: Math.round(c.fov * 100) / 100,
      aspect: Math.round(c.aspect * 1000) / 1000,
    };
  }
}
