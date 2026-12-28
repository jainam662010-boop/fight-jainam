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
 * Lightweight audio player that loads real sound files from `public/assets/audio/`.
 * Gracefully stays silent when a file hasn't been downloaded yet (no fake synth beeps).
 */
export class SoundManager {
  private readonly pools = new Map<SoundId, HTMLAudioElement>();
  private readonly missing = new Set<SoundId>();
  private muted = false;
  private unlocked = false;

  unlock(): void {
    this.unlocked = true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  play(id: SoundId, volume = 0.72): void {
    if (this.muted || !this.unlocked || this.missing.has(id)) return;
    let audio = this.pools.get(id);
    if (!audio) {
      audio = new Audio(resolveAssetUrl(SOUND_FILES[id], import.meta.env.BASE_URL));
      audio.preload = 'none';
      audio.addEventListener('error', () => {
        this.missing.add(id);
      }, { once: true });
      this.pools.set(id, audio);
    }
    try {
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.currentTime = 0;
      void audio.play().catch(() => {
        // Ignore autoplay rejection or missing audio files silently.
      });
    } catch {
      this.missing.add(id);
    }
  }
}
