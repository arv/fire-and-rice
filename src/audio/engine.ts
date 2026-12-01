/**
 * The one way to the speakers. A page may make no sound until the player has
 * pressed or clicked something, so the context is made at the first such
 * gesture (or at once, if there has already been one, as after the start
 * menu). Until then `play` does nothing.
 *
 * Every sound goes: its own nodes, a gain and a pan, its group's bus, the
 * player's volume, and a compressor that keeps a battle from clipping.
 */
import {VoiceLimiter} from './limiter.ts';
import {
  audioSettings,
  gainOf,
  onAudioSettings,
  type AudioSettings,
} from './settings.ts';
import {soundDef, type SoundId} from './sounds.ts';

export interface PlayAt {
  /** A share of the sound's own level, 0 to 1. */
  gain?: number;
  /** -1 left to 1 right. */
  pan?: number;
}

/** Under this share of its level a sound is not worth a voice. */
const FAINTEST = 0.04;
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

export class AudioEngine {
  #ctx: AudioContext | null = null;
  #master: GainNode | null = null;
  #effects: GainNode | null = null;
  #nature: GainNode | null = null;
  #limiter = new VoiceLimiter();
  #away = false;
  #ready = new Set<(ctx: AudioContext, nature: AudioNode) => void>();

  constructor() {
    onAudioSettings(next => this.#apply(next));
    // Kept for the page's life: a browser may stop a context again later,
    // and the next gesture starts it.
    for (const type of GESTURES) {
      window.addEventListener(type, () => this.#unlock(), {
        capture: true,
        passive: true,
      });
    }
    if (navigator.userActivation?.hasBeenActive) this.#unlock();
  }

  /** Whether sound can be heard now. */
  get running(): boolean {
    return this.#ctx?.state === 'running' && !this.#away;
  }

  get context(): AudioContext | null {
    return this.#ctx;
  }

  /** Call once there is a context, at once if there is one, with the bus the
   * sounds of nature go to. Returns what cancels the wait. */
  whenReady(ready: (ctx: AudioContext, nature: AudioNode) => void): () => void {
    if (this.#ctx) ready(this.#ctx, this.#nature!);
    else this.#ready.add(ready);
    return () => this.#ready.delete(ready);
  }

  /** A hidden page is silent. */
  setHidden(away: boolean): void {
    this.#away = away;
    const ctx = this.#ctx;
    if (!ctx) return;
    void (away ? ctx.suspend() : ctx.resume()).catch(() => {});
  }

  /** Forget what is playing and what played last, between matches. */
  reset(): void {
    this.#limiter.clear();
  }

  /** Play a sound if it can be heard and there is a voice for it. */
  play(id: SoundId, at: PlayAt = {}): boolean {
    const ctx = this.#ctx;
    const share = at.gain ?? 1;
    if (!ctx || !this.running || share < FAINTEST) return false;
    if (gainOf(audioSettings()) === 0) return false;
    const sound = soundDef(id);
    if (sound.group === 'nature' && !audioSettings().ambience) return false;
    if (!this.#limiter.take(sound, ctx.currentTime)) return false;
    const gain = ctx.createGain();
    gain.gain.value = sound.level * share;
    const pan = ctx.createStereoPanner();
    pan.pan.value = at.pan ?? 0;
    gain
      .connect(pan)
      .connect(sound.group === 'nature' ? this.#nature! : this.#effects!);
    sound.make({
      ctx,
      out: gain,
      at: ctx.currentTime + 0.01,
      random: Math.random,
    });
    // Its sources stop by themselves; this lets go of the rest.
    setTimeout(() => pan.disconnect(), (sound.seconds + 0.5) * 1000);
    return true;
  }

  #unlock(): void {
    if (!this.#ctx) {
      try {
        this.#ctx = new AudioContext({latencyHint: 'interactive'});
      } catch (err) {
        console.warn('[audio] no sound:', err);
        return;
      }
      const ctx = this.#ctx;
      const squash = ctx.createDynamicsCompressor();
      squash.threshold.value = -14;
      squash.knee.value = 10;
      squash.ratio.value = 6;
      squash.attack.value = 0.003;
      squash.release.value = 0.25;
      squash.connect(ctx.destination);
      this.#master = ctx.createGain();
      this.#master.connect(squash);
      this.#effects = ctx.createGain();
      this.#effects.connect(this.#master);
      this.#nature = ctx.createGain();
      this.#nature.connect(this.#master);
      this.#apply(audioSettings());
      for (const ready of this.#ready) ready(ctx, this.#nature);
      this.#ready.clear();
    }
    if (!this.#away && this.#ctx.state !== 'running') {
      void this.#ctx.resume().catch(() => {});
    }
  }

  #apply(settings: AudioSettings): void {
    const ctx = this.#ctx;
    if (!ctx) return;
    const smooth = (node: GainNode, to: number): void =>
      void node.gain.setTargetAtTime(to, ctx.currentTime, 0.05);
    smooth(this.#master!, gainOf(settings));
    smooth(this.#nature!, settings.ambience ? 1 : 0);
  }
}

let engine: AudioEngine | null = null;

/** The page's engine: a browser allows only so many contexts, so every match
 * shares one. */
export function audioEngine(): AudioEngine {
  return (engine ??= new AudioEngine());
}
