import {
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
} from 'three';
import type { LocomotionState } from './LocomotionController';

export interface PlaybackStatus {
  readonly hasAuthoredClips: boolean;
  readonly clipNames: readonly string[];
  readonly activeClip: string;
  readonly playing: boolean;
  readonly time: number;
  readonly duration: number;
  readonly speed: number;
  readonly transitionDuration: number;
}

/**
 * Decoupled playback wrapper for authored glTF AnimationClips via AnimationMixer.
 * Supports crossfading, play/pause, playback speed, scrubbing, and replay.
 * When a model has no skeleton/clips, it honestly reports empty clipNames so
 * the caller and developer dashboard never claim skeletal animation exists.
 */
export class AnimationPlayer {
  private mixer: AnimationMixer | null = null;
  private readonly actions = new Map<string, AnimationAction>();
  private activeAction: AnimationAction | null = null;
  private activeClipName = '';
  private clipList: string[] = [];

  playing = true;
  playbackSpeed = 1.0;
  private dynamicSpeed = 1.0;
  transitionDuration = 0.14;
  private virtualTime = 0;
  private readonly virtualDuration = 2.0;

  // Continuous blend-weight locomotion actions (Three.js official pattern: never reset mid-step!)
  private idleAct: AnimationAction | null = null;
  private walkAct: AnimationAction | null = null;
  private runAct: AnimationAction | null = null;
  private wIdle = 1;
  private wWalk = 0;
  private wRun = 0;
  private oneShotActive = false;
  private fadingOutActions: AnimationAction[] = [];
  private holdIdleStance = false;
  private holdIdleTime = 0;

  setHoldIdleStance(hold: boolean, poseTimeSec: number = 0): void {
    this.holdIdleStance = hold;
    this.holdIdleTime = Math.max(0, poseTimeSec);
    if (this.idleAct && hold) {
      this.idleAct.time = this.holdIdleTime;
      this.idleAct.setEffectiveTimeScale(0);
    }
  }

  getIdleBlendWeight(): number {
    if (this.oneShotActive || this.fadingOutActions.length > 0) return 0;
    return this.wIdle;
  }

  get isOneShotActive(): boolean {
    return this.oneShotActive;
  }

  attach(root: Object3D, clips: readonly AnimationClip[]): void {
    this.dispose();
    this.clipList = clips.map((c) => c.name);
    if (clips.length === 0) return;

    this.mixer = new AnimationMixer(root);
    for (const clip of clips) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }

    // Start idle / walk / run continuously so transitions only adjust weights (zero step reset!)
    this.idleAct = this.findAction('idle');
    this.walkAct = this.findAction('walk');
    this.runAct = this.findAction('run');

    if (this.idleAct) {
      this.idleAct.setLoop(LoopRepeat, Infinity).setEffectiveWeight(1).play();
      if (this.holdIdleStance) {
        this.idleAct.time = this.holdIdleTime;
        this.idleAct.setEffectiveTimeScale(0);
      }
      this.activeAction = this.idleAct;
      this.activeClipName = this.idleAct.getClip().name;
    }
    if (this.walkAct) {
      this.walkAct.setLoop(LoopRepeat, Infinity).setEffectiveWeight(0).play();
    }
    if (this.runAct) {
      this.runAct.setLoop(LoopRepeat, Infinity).setEffectiveWeight(0).play();
    }
    if (!this.idleAct) {
      const first = clips[0]!;
      this.playClip(first.name, 0);
    }
    this.wIdle = 1;
    this.wWalk = 0;
    this.wRun = 0;
    this.oneShotActive = false;
  }

  private findAction(keyword: string): AnimationAction | null {
    const exact = this.clipList.find((n) => n.toLowerCase() === keyword);
    if (exact) return this.actions.get(exact) ?? null;
    const partial = this.clipList.find((n) => n.toLowerCase().includes(keyword));
    return partial ? this.actions.get(partial) ?? null : null;
  }

  /**
   * Smoothly blend idle / walk / run weights from actual ground speed
   * without restarting clips (official Three.js additive/weight blending pattern).
   */
  updateLocomotionBlend(speed: number, walkSpeed: number, runSpeed: number, dt: number): void {
    if (!this.mixer || (!this.idleAct && !this.walkAct && !this.runAct)) return;
    if (this.oneShotActive) {
      // Fade the completed one-shot smoothly out instead of hard-stopping (zero snap!).
      if (
        this.activeAction &&
        this.activeAction !== this.idleAct &&
        this.activeAction !== this.walkAct &&
        this.activeAction !== this.runAct
      ) {
        if (!this.fadingOutActions.includes(this.activeAction)) {
          this.fadingOutActions.push(this.activeAction);
        }
      }
      this.oneShotActive = false;
    }

    let tIdle = 0;
    let tWalk = 0;
    let tRun = 0;
    if (speed < 0.12) {
      tIdle = 1;
    } else if (speed <= walkSpeed) {
      const a = Math.min(1, (speed - 0.12) / Math.max(walkSpeed - 0.12, 0.1));
      tIdle = 1 - a;
      tWalk = a;
    } else {
      const a = Math.min(1, (speed - walkSpeed) / Math.max(runSpeed - walkSpeed, 0.1));
      tWalk = 1 - a;
      tRun = a;
    }

    const damp = 1 - Math.exp(-12 * Math.min(dt, 0.1));
    this.wIdle += (tIdle - this.wIdle) * damp;
    this.wWalk += (tWalk - this.wWalk) * damp;
    this.wRun += (tRun - this.wRun) * damp;

    // Keep walk and run stride phases locked together when blending between them
    if (this.walkAct && this.runAct && this.wWalk > 0.02 && this.wRun > 0.02) {
      const wd = this.walkAct.getClip().duration || 1;
      const rd = this.runAct.getClip().duration || 1;
      if (tRun >= tWalk) {
        const phase = (this.runAct.time / rd) % 1;
        this.walkAct.time = phase * wd;
      } else {
        const phase = (this.walkAct.time / wd) % 1;
        this.runAct.time = phase * rd;
      }
    }

    if (this.idleAct) {
      this.idleAct.setEffectiveWeight(this.wIdle);
      if (this.holdIdleStance) {
        this.idleAct.time = this.holdIdleTime;
        this.idleAct.setEffectiveTimeScale(0);
      } else {
        this.idleAct.setEffectiveTimeScale(1);
      }
    }
    if (this.walkAct) {
      this.walkAct.setEffectiveWeight(this.wWalk);
      this.walkAct.setEffectiveTimeScale(Math.max(0.6, Math.min(1.35, speed / Math.max(walkSpeed, 0.1))));
    }
    if (this.runAct) {
      this.runAct.setEffectiveWeight(this.wRun);
      this.runAct.setEffectiveTimeScale(Math.max(0.6, Math.min(1.35, speed / Math.max(runSpeed, 0.1))));
    }

    // Track dominant clip name for HUD/debug display
    if (tRun >= tWalk && tRun >= tIdle && this.runAct) {
      this.activeAction = this.runAct;
      this.activeClipName = this.runAct.getClip().name;
    } else if (tWalk >= tIdle && this.walkAct) {
      this.activeAction = this.walkAct;
      this.activeClipName = this.walkAct.getClip().name;
    } else if (this.idleAct) {
      this.activeAction = this.idleAct;
      this.activeClipName = this.idleAct.getClip().name;
    }
  }

  get hasAuthoredClips(): boolean {
    return this.clipList.length > 0;
  }

  get clipNames(): readonly string[] {
    return this.clipList;
  }

  playState(state: LocomotionState): void {
    if (!this.hasAuthoredClips) return;
    const targetKey =
      state === 'stop' || state === 'return-to-idle'
        ? 'idle'
        : state === 'turn'
          ? 'walk'
          : state;
    const match =
      this.clipList.find((n) => n.toLowerCase() === targetKey) ??
      this.clipList.find((n) => n.toLowerCase().includes(targetKey)) ??
      this.clipList.find((n) => n.toLowerCase().includes('idle')) ??
      this.clipList[0];
    if (match && match !== this.activeClipName) {
      this.playClip(match, this.transitionDuration);
    }
  }

  setDynamicSpeed(scale: number): void {
    this.dynamicSpeed = Math.max(0.55, Math.min(2.0, scale));
  }

  getClipDuration(name: string): number {
    const act = this.actions.get(name);
    return act ? act.getClip().duration : 0;
  }

  playClip(name: string, fadeDuration: number = this.transitionDuration): void {
    const next = this.actions.get(name);
    if (!next) return;
    if (this.activeAction === next) return;

    next.setLoop(LoopRepeat, Infinity);
    next.clampWhenFinished = false;
    next.reset().setEffectiveWeight(1).play();
    const prev = this.activeAction;
    if (prev && /walk|run/.test(this.activeClipName) && /walk|run/.test(name)) {
      next.time = ((prev.time / prev.getClip().duration) % 1) * next.getClip().duration;
    }
    if (this.activeAction && fadeDuration > 0) {
      // warp=false keeps foot stride rhythm natural instead of stretching mismatched clip durations!
      this.activeAction.crossFadeTo(next, fadeDuration, false);
    } else if (this.activeAction) {
      this.activeAction.stop();
    }
    this.activeAction = next;
    this.activeClipName = name;
  }

  playClipOnce(name: string, fadeDuration: number = 0.10): boolean {
    const next = this.actions.get(name);
    if (!next) return false;
    // Fade down continuous locomotion weights so one-shot takes clean priority!
    this.wIdle = 0;
    this.wWalk = 0;
    this.wRun = 0;
    if (this.idleAct) this.idleAct.setEffectiveWeight(0);
    if (this.walkAct) this.walkAct.setEffectiveWeight(0);
    if (this.runAct) this.runAct.setEffectiveWeight(0);
    this.oneShotActive = true;
    // Remove target from any pending fade-out so retriggering works cleanly.
    this.fadingOutActions = this.fadingOutActions.filter((a) => a !== next);

    next.setLoop(LoopOnce, 1);
    next.clampWhenFinished = true;
    next.reset().setEffectiveWeight(1).play();
    const prev = this.activeAction;
    if (prev && prev !== next && fadeDuration > 0 && prev !== this.idleAct && prev !== this.walkAct && prev !== this.runAct) {
      prev.crossFadeTo(next, fadeDuration, false);
    } else if (prev && prev !== next && prev !== this.idleAct && prev !== this.walkAct && prev !== this.runAct) {
      prev.stop();
    }
    this.activeAction = next;
    this.activeClipName = name;
    return true;
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    if (this.activeAction) this.activeAction.paused = !playing;
  }

  replay(): void {
    this.virtualTime = 0;
    if (this.activeAction) {
      this.activeAction.reset().play();
      this.activeAction.paused = !this.playing;
    }
  }

  seekNormalized(t: number): void {
    const clamped = Math.max(0, Math.min(1, t));
    if (this.activeAction && this.mixer) {
      const dur = this.activeAction.getClip().duration || 1;
      this.activeAction.time = clamped * dur;
      this.mixer.update(0);
    } else {
      this.virtualTime = clamped * this.virtualDuration;
    }
  }

  update(delta: number): void {
    if (!this.playing) return;
    const dt = delta * this.playbackSpeed * this.dynamicSpeed;
    // Smoothly fade out any previously completed one-shot actions.
    if (this.fadingOutActions.length > 0) {
      const fadeFactor = Math.exp(-9.5 * Math.min(delta, 0.1));
      for (let i = this.fadingOutActions.length - 1; i >= 0; i--) {
        const act = this.fadingOutActions[i]!;
        const w = act.getEffectiveWeight() * fadeFactor;
        if (w < 0.01) {
          act.setEffectiveWeight(0);
          act.stop();
          this.fadingOutActions.splice(i, 1);
        } else {
          act.setEffectiveWeight(w);
        }
      }
    }
    if (this.mixer) {
      this.mixer.update(dt);
    } else {
      this.virtualTime = (this.virtualTime + dt) % this.virtualDuration;
    }
  }

  getStatus(): PlaybackStatus {
    const dur = this.activeAction ? this.activeAction.getClip().duration || 1 : this.virtualDuration;
    const time = this.activeAction ? this.activeAction.time % dur : this.virtualTime;
    return {
      hasAuthoredClips: this.hasAuthoredClips,
      clipNames: this.clipList,
      activeClip: this.activeClipName,
      playing: this.playing,
      time,
      duration: dur,
      speed: this.playbackSpeed,
      transitionDuration: this.transitionDuration,
    };
  }

  dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.actions.clear();
    this.fadingOutActions = [];
    this.oneShotActive = false;
    this.activeAction = null;
    this.activeClipName = '';
    this.clipList = [];
  }
}

