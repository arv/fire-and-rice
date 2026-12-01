/**
 * The quiet bed under a match: wind that rises and falls, water when water is
 * in view and rain when it rains. Three loops of filtered noise whose
 * strengths are set from outside; the birds and crickets are ordinary sounds
 * (sounds.ts) that matchAudio.ts plays now and then.
 */
import {noiseBuffer, type FilterSpec} from './synth.ts';

export interface AmbienceMix {
  /** Each 0 to 1. */
  wind: number;
  water: number;
  rain: number;
}

export const SILENCE: AmbienceMix = {wind: 0, water: 0, rain: 0};

/** The loudest each layer gets: all of it is meant to be barely noticed. */
const PEAK: AmbienceMix = {wind: 0.11, water: 0.07, rain: 0.055};

/** Seconds it takes a layer to come or go. */
const GLIDE = 1.2;

interface Layer {
  gain: GainNode;
  stop(): void;
}

function layer(
  ctx: AudioContext,
  out: AudioNode,
  filters: readonly FilterSpec[],
  /** Slow swells of its strength: how often a second, and how deep, as a
   * share. */
  swells: readonly (readonly [rate: number, depth: number])[],
): Layer {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  source.loop = true;
  let node: AudioNode = source;
  for (const spec of filters) {
    const filter = ctx.createBiquadFilter();
    filter.type = spec.type;
    filter.frequency.value = spec.freq;
    filter.Q.value = spec.q ?? 0.7;
    node.connect(filter);
    node = filter;
  }
  const waver = ctx.createGain();
  const oscillators = swells.map(([rate, depth]) => {
    const osc = ctx.createOscillator();
    const amount = ctx.createGain();
    osc.frequency.value = rate;
    amount.gain.value = depth;
    osc.connect(amount).connect(waver.gain);
    osc.start();
    return osc;
  });
  const gain = ctx.createGain();
  gain.gain.value = 0;
  node.connect(waver).connect(gain).connect(out);
  // Each loop from its own place in the noise.
  source.start(0, Math.random() * 5);
  return {
    gain,
    stop() {
      source.stop();
      for (const osc of oscillators) osc.stop();
      gain.disconnect();
    },
  };
}

export class Ambience {
  #ctx: AudioContext;
  #layers: Record<keyof AmbienceMix, Layer>;

  constructor(ctx: AudioContext, out: AudioNode) {
    this.#ctx = ctx;
    this.#layers = {
      // Two swells that never line up, so the gusts do not repeat.
      wind: layer(
        ctx,
        out,
        [
          {type: 'lowpass', freq: 420, q: 0.8},
          {type: 'highpass', freq: 90},
        ],
        [
          [0.071, 0.3],
          [0.113, 0.22],
        ],
      ),
      water: layer(
        ctx,
        out,
        [
          {type: 'bandpass', freq: 520, q: 0.9},
          {type: 'lowpass', freq: 1100},
        ],
        [
          [0.23, 0.45],
          [0.37, 0.25],
        ],
      ),
      rain: layer(
        ctx,
        out,
        [
          {type: 'highpass', freq: 1400},
          {type: 'lowpass', freq: 6500},
        ],
        [[0.31, 0.08]],
      ),
    };
  }

  set(mix: AmbienceMix): void {
    for (const key of ['wind', 'water', 'rain'] as const) {
      this.#layers[key].gain.gain.setTargetAtTime(
        PEAK[key] * Math.max(0, Math.min(1.8, mix[key])),
        this.#ctx.currentTime,
        GLIDE / 3,
      );
    }
  }

  dispose(): void {
    for (const l of Object.values(this.#layers)) l.stop();
  }
}
