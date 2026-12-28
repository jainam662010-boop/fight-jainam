import { resolveAssetUrl } from '../assets/assetPaths';

export type SoundId =
  | 'earthshatter'
  | 'bolt_cast'
  | 'bolt_hit'
  | 'pulse'
  | 'parry'
  | 'sword_hit'
  | 'ko'
  | 'step_ice'
  | 'step_stone';

const SOUND_FILES: Readonly<Record<SoundId, string>> = {
  earthshatter: 'assets/audio/earthshatter.mp3',
  bolt_cast: 'assets/audio/bolt_cast.mp3',
  bolt_hit: 'assets/audio/bolt_hit.mp3',
  pulse: 'assets/audio/pulse.mp3',
  parry: 'assets/audio/parry.mp3',
  sword_hit: 'assets/audio/sword_hit.mp3',
  ko: 'assets/audio/ko.mp3',
  step_ice: 'assets/audio/step_ice.mp3',
  step_stone: 'assets/audio/step_stone.mp3',
};

/**
 * Audio manager that prefers real MP3 files from `public/assets/audio/`,
 * and seamlessly plays crisp Web Audio foley when a file isn't present yet.
 */
export class SoundManager {
  private readonly pools = new Map<SoundId, HTMLAudioElement>();
  private readonly missing = new Set<SoundId>();
  private ctx: AudioContext | null = null;
  private muted = false;
  private unlocked = false;

  unlock(): void {
    this.unlocked = true;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      try {
        this.ctx = new AudioContext();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  play(id: SoundId, volume = 0.72): void {
    if (this.muted || !this.unlocked) return;
    if (!this.missing.has(id)) {
      let audio = this.pools.get(id);
      if (!audio) {
        audio = new Audio(resolveAssetUrl(SOUND_FILES[id], import.meta.env.BASE_URL));
        audio.preload = 'none';
        audio.addEventListener(
          'error',
          () => {
            this.missing.add(id);
            this.playSynth(id, volume);
          },
          { once: true },
        );
        this.pools.set(id, audio);
      }
      try {
        audio.volume = Math.max(0, Math.min(1, volume));
        audio.currentTime = 0;
        void audio.play().catch(() => {
          this.playSynth(id, volume);
        });
        return;
      } catch {
        this.missing.add(id);
      }
    }
    this.playSynth(id, volume);
  }

  private playSynth(id: SoundId, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(ctx.destination);
    const v = Math.max(0.05, Math.min(0.45, volume * 0.35));

    if (id === 'earthshatter' || id === 'ko') {
      const dur = id === 'ko' ? 0.75 : 0.45;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(id === 'ko' ? 140 : 120, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + dur);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(110, now + dur);
      g.gain.setValueAtTime(v * 1.25, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(filter);
      filter.connect(g);
      osc.start(now);
      osc.stop(now + dur);
      this.playNoiseBurst(0.28, 900, v * 0.9);
      return;
    }

    if (id === 'parry') {
      [1180, 1760].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.35);
        pg.gain.setValueAtTime(v * (i === 0 ? 0.9 : 0.55), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.connect(pg);
        pg.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.36);
      });
      return;
    }

    if (id === 'pulse' || id === 'bolt_cast') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(id === 'pulse' ? 320 : 520, now);
      osc.frequency.exponentialRampToValueAtTime(id === 'pulse' ? 58 : 190, now + 0.32);
      g.gain.setValueAtTime(v, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.33);
      return;
    }

    if (id === 'bolt_hit' || id === 'sword_hit') {
      this.playNoiseBurst(0.14, 1400, v * 0.8);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
      g.gain.setValueAtTime(v, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  }

  private playNoiseBurst(duration: number, cutoffHz: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start();
  }
}
