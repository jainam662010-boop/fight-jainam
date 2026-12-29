import { resolveAssetUrl } from '../assets/assetPaths';

export type SoundId =
  | 'earthshatter'
  | 'earthshatter_charge'
  | 'bolt_charge'
  | 'bolt_cast'
  | 'bolt_hit'
  | 'ankh_charge'
  | 'ankh_cast'
  | 'ankh_hit'
  | 'pulse'
  | 'parry'
  | 'block'
  | 'sword_hit'
  | 'silva_slash'
  | 'swing'
  | 'hurt'
  | 'death'
  | 'ko'
  | 'roar'
  | 'aegis'
  | 'frost_surge'
  | 'step_ice'
  | 'step_stone'
  | 'click';

const SOUND_FILES: Readonly<Record<SoundId, string>> = {
  earthshatter: 'assets/audio/earthshatter.mp3',
  earthshatter_charge: 'assets/audio/earthshatter_charge.mp3',
  bolt_charge: 'assets/audio/bolt_charge.mp3',
  bolt_cast: 'assets/audio/bolt_cast.mp3',
  bolt_hit: 'assets/audio/bolt_hit.mp3',
  ankh_charge: 'assets/audio/ankh_charge.mp3',
  ankh_cast: 'assets/audio/ankh_cast.mp3',
  ankh_hit: 'assets/audio/ankh_hit.mp3',
  pulse: 'assets/audio/pulse.mp3',
  parry: 'assets/audio/parry.mp3',
  block: 'assets/audio/block.mp3',
  sword_hit: 'assets/audio/sword_hit.mp3',
  silva_slash: 'assets/audio/silva_slash.mp3',
  swing: 'assets/audio/swing.mp3',
  hurt: 'assets/audio/hurt.mp3',
  death: 'assets/audio/death.mp3',
  ko: 'assets/audio/ko.mp3',
  roar: 'assets/audio/roar.mp3',
  aegis: 'assets/audio/aegis.mp3',
  frost_surge: 'assets/audio/frost_surge.mp3',
  step_ice: 'assets/audio/step_ice.mp3',
  step_stone: 'assets/audio/step_stone.mp3',
  click: 'assets/audio/click.mp3',
};

const VOLUME_STORAGE_KEY = 'frostspire.volume.v1';

/**
 * Audio manager that prefers real MP3 files from `public/assets/audio/` and
 * falls back to original Web Audio foley with slight pitch variation, master volume,
 * mute persistence, and subtle wind ambience.
 */
export class SoundManager {
  private readonly pools = new Map<SoundId, HTMLAudioElement>();
  private readonly missing = new Set<SoundId>();
  private readonly sampleBuffers = new Map<SoundId, AudioBuffer[]>();
  private readonly lastVariation = new Map<SoundId, number>();
  private samplesPreloaded = false;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windNode: AudioBufferSourceNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private masterVolume = 0.72;
  private unlocked = false;

  constructor() {
    try {
      const saved = window.localStorage?.getItem(VOLUME_STORAGE_KEY);
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed)) this.masterVolume = Math.max(0, Math.min(1, parsed));
      }
    } catch {
      // ignore storage errors
    }
  }

  unlock(): void {
    this.unlocked = true;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      try {
        this.ctx = new AudioContext();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    this.ensureAmbience();
    this.preloadRecordedSamples();
  }

  private preloadRecordedSamples(): void {
    if (this.samplesPreloaded || !this.ctx) return;
    this.samplesPreloaded = true;
    // Only probe optional MP3 sample paths when opted in (`frostspire.useAudioFiles = '1'`)
    // so browsers never spam 18 HTTP 404 errors while files are absent from public/assets/audio/.
    try {
      if (window.localStorage?.getItem('frostspire.useAudioFiles') !== '1') return;
    } catch {
      return;
    }
    const ctx = this.ctx;
    const variations: Partial<Record<SoundId, readonly string[]>> = {
      earthshatter: ['assets/audio/earthshatter_1.mp3', 'assets/audio/earthshatter_2.mp3', 'assets/audio/earthshatter_3.mp3'],
      earthshatter_charge: ['assets/audio/earthshatter_charge.mp3'],
      sword_hit: ['assets/audio/sword_hit_1.mp3', 'assets/audio/sword_hit_2.mp3', 'assets/audio/sword_hit_3.mp3'],
      swing: ['assets/audio/swing_1.mp3', 'assets/audio/swing_2.mp3', 'assets/audio/swing_3.mp3'],
      step_ice: ['assets/audio/step_ice_1.mp3', 'assets/audio/step_ice_2.mp3', 'assets/audio/step_ice_3.mp3'],
      step_stone: ['assets/audio/step_stone_1.mp3', 'assets/audio/step_stone_2.mp3', 'assets/audio/step_stone_3.mp3'],
      block: ['assets/audio/block.mp3'],
      parry: ['assets/audio/parry.mp3'],
      roar: ['assets/audio/roar.mp3'],
      aegis: ['assets/audio/aegis.mp3'],
      bolt_cast: ['assets/audio/bolt_cast.mp3'],
      bolt_hit: ['assets/audio/bolt_hit_1.mp3', 'assets/audio/bolt_hit_2.mp3', 'assets/audio/bolt_hit_3.mp3'],
      pulse: ['assets/audio/pulse.mp3'],
      click: ['assets/audio/click.mp3'],
    };
    for (const [id, paths] of Object.entries(variations) as [SoundId, readonly string[]][]) {
      void (async () => {
        const list: AudioBuffer[] = [];
        for (const rel of paths) {
          try {
            const res = await fetch(resolveAssetUrl(rel));
            if (!res.ok) continue;
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('text/html')) continue;
            const buf = await ctx.decodeAudioData(await res.arrayBuffer());
            list.push(buf);
          } catch {
            // Optional sample missing — silently fall back to layered synth.
          }
        }
        if (list.length > 0) this.sampleBuffers.set(id, list);
      })();
    }
  }

  /** Briefly lower ambience/music bed so heavy impacts punch through cleanly. */
  duckAmbience(durationSec = 0.6): void {
    if (!this.ctx || !this.windGain) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.cancelScheduledValues(now);
    this.windGain.gain.setTargetAtTime(0.012, now, 0.02);
    this.windGain.gain.setTargetAtTime(0.065, now + durationSec, 0.18);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    try {
      window.localStorage?.setItem(VOLUME_STORAGE_KEY, String(this.masterVolume));
    } catch {
      // ignore
    }
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  get volume(): number {
    return this.masterVolume;
  }

  private ensureAmbience(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.windNode) return;
    try {
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.03 * white) / 1.03;
        data[i] = last * 2.2;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      const g = ctx.createGain();
      g.gain.value = 0.065;
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start();
      this.windNode = src;
      this.windGain = g;
    } catch {
      // ignore
    }
  }

  play(id: SoundId, volume = 0.72): void {
    if (this.muted || !this.unlocked) return;
    void SOUND_FILES[id];
    void this.pools;
    void this.missing;
    if (id === 'earthshatter' || id === 'ko' || id === 'pulse' || id === 'roar' || id === 'aegis' || id === 'frost_surge') {
      this.duckAmbience(id === 'ko' ? 1.1 : 0.65);
    }
    const buffers = this.sampleBuffers.get(id);
    if (buffers && buffers.length > 0 && this.ctx) {
      let pick = Math.floor(Math.random() * buffers.length);
      const prev = this.lastVariation.get(id);
      if (buffers.length > 1 && pick === prev) {
        pick = (pick + 1 + Math.floor(Math.random() * (buffers.length - 1))) % buffers.length;
      }
      this.lastVariation.set(id, pick);
      const src = this.ctx.createBufferSource();
      src.buffer = buffers[pick]!;
      src.playbackRate.value = 0.93 + Math.random() * 0.14;
      const g = this.ctx.createGain();
      g.gain.value = Math.max(0.05, Math.min(1, volume));
      src.connect(g);
      g.connect(this.masterGain ?? this.ctx.destination);
      src.start();
      return;
    }
    this.playSynth(id, volume);
  }

  private playSynth(id: SoundId, volume: number): void {
    const ctx = this.ctx;
    const out = this.masterGain ?? ctx?.destination;
    if (!ctx || !out || this.muted) return;
    const now = ctx.currentTime;
    const pitch = 0.92 + Math.random() * 0.16;
    const g = ctx.createGain();
    g.connect(out);
    const v = Math.max(0.03, Math.min(0.45, volume * 0.35));

    if (id === 'click') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(280 * pitch, now + 0.045);
      g.gain.setValueAtTime(v * 0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.055);
      return;
    }

    if (id === 'step_ice') {
      this.playNoiseBurst(0.065, 2800 * pitch, v * 0.22);
      return;
    }

    if (id === 'step_stone') {
      this.playNoiseBurst(0.055, 650 * pitch, v * 0.26);
      return;
    }

    if (id === 'swing') {
      this.playNoiseBurst(0.16, 1150 * pitch, v * 0.45);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(110 * pitch, now + 0.14);
      g.gain.setValueAtTime(v * 0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.16);
      return;
    }

    if (id === 'silva_slash') {
      // Sleek arcane steel whip + high golden harmonic shimmer
      this.playNoiseBurst(0.15, 2200 * pitch, v * 0.42);
      [660, 990].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.45 * pitch, now + 0.12);
        pg.gain.setValueAtTime(v * (i === 0 ? 0.36 : 0.22), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + 0.19);
      });
      return;
    }

    if (id === 'bolt_charge') {
      // Dark warping crimson suction riser
      const dur = 0.52;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(72 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(240 * pitch, now + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(260, now);
      lp.frequency.exponentialRampToValueAtTime(1400, now + dur);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(v * 0.72, now + dur * 0.9);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.03);
      osc.connect(lp);
      lp.connect(g);
      osc.start(now);
      osc.stop(now + dur + 0.04);
      this.playNoiseBurst(0.28, 820 * pitch, v * 0.28);
      return;
    }

    if (id === 'ankh_charge') {
      // Rising sacred golden bell (5th/octave shimmer)
      const dur = 0.4;
      [330, 495, 660].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.25 * pitch, now + dur);
        pg.gain.setValueAtTime(0.001, now);
        pg.gain.exponentialRampToValueAtTime(v * (0.48 - i * 0.1), now + dur * 0.85);
        pg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.05);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + dur + 0.06);
      });
      return;
    }

    if (id === 'ankh_cast') {
      // Sacred brassy-crystalline launch gong
      [523.25, 784, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.92 * pitch, now + 0.28);
        pg.gain.setValueAtTime(v * (0.62 - i * 0.14), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + 0.32);
      });
      this.playNoiseBurst(0.18, 2400 * pitch, v * 0.48);
      return;
    }

    if (id === 'frost_surge') {
      // Crystalline ice chord + cold wind burst
      [587.33, 880, 1318.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.84 * pitch, now + 0.42);
        pg.gain.setValueAtTime(v * (0.62 - i * 0.14), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + 0.48);
      });
      this.playNoiseBurst(0.32, 3200 * pitch, v * 0.56);
      return;
    }

    if (id === 'block') {
      // Short dull shield/guard thud — intentionally distinct from bright ringing 'parry'.
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(75 * pitch, now + 0.09);
      g.gain.setValueAtTime(v * 0.65, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.12);
      this.playNoiseBurst(0.07, 480 * pitch, v * 0.34);
      return;
    }

    if (id === 'hurt' || id === 'death') {
      const dur = id === 'death' ? 0.55 : 0.18;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime((id === 'death' ? 185 : 220) * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(id === 'death' ? 48 : 90, now + dur);
      g.gain.setValueAtTime(v * 0.6, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + dur);
      return;
    }

    if (id === 'earthshatter_charge') {
      const dur = 0.85;
      // Rising crystalline hum (sword frost gathering)
      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(155 * pitch, now);
      osc1.frequency.exponentialRampToValueAtTime(640 * pitch, now + dur);
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(240 * pitch, now);
      osc2.frequency.exponentialRampToValueAtTime(980 * pitch, now + dur);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.001, now);
      cg.gain.exponentialRampToValueAtTime(v * 0.75, now + dur * 0.88);
      cg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);
      osc1.connect(cg);
      osc2.connect(cg);
      cg.connect(out);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + dur + 0.05);
      osc2.stop(now + dur + 0.05);
      // Rising icy shimmer hiss
      const bufLen = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i += 1) {
        d[i] = (Math.random() * 2 - 1) * (i / bufLen);
      }
      const nsrc = ctx.createBufferSource();
      nsrc.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.4;
      bp.frequency.setValueAtTime(650, now);
      bp.frequency.exponentialRampToValueAtTime(3400, now + dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(v * 0.42, now);
      nsrc.connect(bp);
      bp.connect(ng);
      ng.connect(out);
      nsrc.start(now);
      return;
    }

    if (id === 'roar') {
      // Deep guttural monster roar + sub-bass ground tremor
      const dur = 0.72;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(145 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(98 * pitch, now + 0.22);
      osc.frequency.exponentialRampToValueAtTime(52 * pitch, now + dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.8;
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(190, now + dur);
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(v * 1.4, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(bp);
      bp.connect(g);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      this.playNoiseBurst(0.55, 680 * pitch, v * 0.78);
      return;
    }

    if (id === 'aegis') {
      // Resonant golden mandala / frost surge chord + deep boom
      [392, 587, 784].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.06 * pitch, now + 0.42);
        pg.gain.setValueAtTime(v * (0.72 - i * 0.16), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + 0.46);
      });
      this.playNoiseBurst(0.28, 1200 * pitch, v * 0.65);
      return;
    }

    if (id === 'earthshatter' || id === 'ko') {
      const dur = id === 'ko' ? 0.75 : 0.62;
      // Deep sub-bass boom
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime((id === 'ko' ? 140 : 112) * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(26, now + dur);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(85, now + dur);
      g.gain.setValueAtTime(v * 1.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(filter);
      filter.connect(g);
      osc.start(now);
      osc.stop(now + dur);
      this.playNoiseBurst(0.32, 720 * pitch, v * 0.95);
      // Staggered cracking ice snaps & high crystalline fracture pings
      if (id === 'earthshatter') {
        [0, 0.05, 0.11, 0.19, 0.28].forEach((delay, idx) => {
          const t0 = now + delay;
          const ping = ctx.createOscillator();
          ping.type = 'triangle';
          const baseFreq = (2100 + idx * 340) * pitch;
          ping.frequency.setValueAtTime(baseFreq, t0);
          ping.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, t0 + 0.09);
          const pg = ctx.createGain();
          pg.gain.setValueAtTime(v * (0.62 - idx * 0.08), t0);
          pg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
          ping.connect(pg);
          pg.connect(out);
          ping.start(t0);
          ping.stop(t0 + 0.11);
          window.setTimeout(() => {
            if (!this.muted) this.playNoiseBurst(0.06, 3600 + idx * 450, v * 0.52);
          }, delay * 1000);
        });
      }
      return;
    }

    if (id === 'parry') {
      [1180, 1760].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.92 * pitch, now + 0.35);
        pg.gain.setValueAtTime(v * (i === 0 ? 0.9 : 0.55), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + 0.36);
      });
      return;
    }

    if (id === 'pulse') {
      // Seismic crimson bass drop + resonant shudder + debris tail
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(175 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(34 * pitch, now + 0.48);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3.2;
      lp.frequency.setValueAtTime(950, now);
      lp.frequency.exponentialRampToValueAtTime(110, now + 0.48);
      g.gain.setValueAtTime(v * 1.4, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(lp);
      lp.connect(g);
      osc.start(now);
      osc.stop(now + 0.52);
      this.playNoiseBurst(0.36, 780 * pitch, v * 0.82);
      return;
    }

    if (id === 'bolt_cast') {
      // Aggressive telekinetic plasma snap + low kick
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(88 * pitch, now + 0.22);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(1100, now);
      bp.frequency.exponentialRampToValueAtTime(320, now + 0.22);
      g.gain.setValueAtTime(v * 1.05, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(bp);
      bp.connect(g);
      osc.start(now);
      osc.stop(now + 0.25);
      this.playNoiseBurst(0.14, 1600 * pitch, v * 0.55);
      return;
    }

    if (id === 'ankh_hit') {
      // Golden harmonic bell burst + crisp spark crackle
      [660, 990, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const pg = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72 * pitch, now + 0.24);
        pg.gain.setValueAtTime(v * (0.7 - i * 0.16), now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(pg);
        pg.connect(out);
        osc.start(now);
        osc.stop(now + 0.28);
      });
      this.playNoiseBurst(0.14, 2900 * pitch, v * 0.62);
      return;
    }

    if (id === 'bolt_hit') {
      // Heavy crimson boom + crunch
      this.playNoiseBurst(0.22, 950 * pitch, v * 0.95);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(165 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(40, now + 0.22);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(580, now);
      lp.frequency.exponentialRampToValueAtTime(100, now + 0.22);
      g.gain.setValueAtTime(v * 1.25, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(lp);
      lp.connect(g);
      osc.start(now);
      osc.stop(now + 0.25);
      return;
    }

    if (id === 'sword_hit') {
      // Greatsword steel ring + chest thump + crisp ice snap
      this.playNoiseBurst(0.12, 2400 * pitch, v * 0.72);
      const thump = ctx.createOscillator();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(195 * pitch, now);
      thump.frequency.exponentialRampToValueAtTime(58, now + 0.14);
      g.gain.setValueAtTime(v * 1.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      thump.connect(g);
      thump.start(now);
      thump.stop(now + 0.16);
      const ring = ctx.createOscillator();
      const rg = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(1420 * pitch, now);
      ring.frequency.exponentialRampToValueAtTime(1180 * pitch, now + 0.22);
      rg.gain.setValueAtTime(v * 0.34, now);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      ring.connect(rg);
      rg.connect(out);
      ring.start(now);
      ring.stop(now + 0.25);
    }
  }

  private playNoiseBurst(duration: number, cutoffHz: number, volume: number): void {
    const ctx = this.ctx;
    const out = this.masterGain ?? ctx?.destination;
    if (!ctx || !out || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.03, duration));
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    const offset = Math.random() * Math.max(0, this.noiseBuffer.duration - duration - 0.02);
    src.start(now, offset, duration);
  }

  dispose(): void {
    try {
      this.windNode?.stop();
    } catch {
      // ignore
    }
    this.windGain?.disconnect();
    this.windNode = null;
    this.windGain = null;
  }
}
