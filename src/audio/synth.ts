/**
 * The few building blocks every sound is made of: an oscillator or filtered
 * noise under a struck envelope, and a plucked string. Nothing is loaded;
 * all of it is worked out here. `Math.random` is fine: this is only ever
 * heard, and the sim knows nothing of it.
 */

/** Where one sound is built: its context, its output and its start time. */
export interface Voice {
  ctx: BaseAudioContext;
  out: AudioNode;
  /** Context time of the sound's first instant. */
  at: number;
  /** 0 up to 1, for small differences between one playing and the next. */
  random(): number;
}

interface Envelope {
  /** Seconds after the sound's start. */
  delay?: number;
  gain: number;
  /** Seconds to full strength. */
  attack?: number;
  /** Seconds held there. */
  hold?: number;
  /** Seconds to die away. */
  decay: number;
}

export interface ToneSpec extends Envelope {
  type?: OscillatorType;
  freq: number;
  /** Glide to this frequency over the sound's length. */
  to?: number;
  /** A wavering of the pitch: how fast, and how far in Hz. */
  vibrato?: {rate: number; depth: number};
  /** A filter after the oscillator. */
  filter?: FilterSpec;
}

export interface FilterSpec {
  type: BiquadFilterType;
  freq: number;
  to?: number;
  q?: number;
}

export interface NoiseSpec extends Envelope {
  filter: FilterSpec;
}

const SILENT = 0.0001;

/** A gain that rises, holds and dies away; returns it and when it is over. */
function envelope(
  v: Voice,
  spec: Envelope,
): {node: GainNode; start: number; end: number} {
  const start = v.at + (spec.delay ?? 0);
  const attack = spec.attack ?? 0.002;
  const top = start + attack;
  const fall = top + (spec.hold ?? 0);
  const end = fall + spec.decay;
  const node = v.ctx.createGain();
  node.gain.setValueAtTime(0, v.ctx.currentTime);
  node.gain.setValueAtTime(SILENT, start);
  node.gain.linearRampToValueAtTime(spec.gain, top);
  node.gain.setValueAtTime(spec.gain, fall);
  node.gain.exponentialRampToValueAtTime(SILENT, end);
  node.connect(v.out);
  return {node, start, end};
}

function filter(
  v: Voice,
  spec: FilterSpec,
  start: number,
  end: number,
): BiquadFilterNode {
  const node = v.ctx.createBiquadFilter();
  node.type = spec.type;
  node.frequency.setValueAtTime(spec.freq, start);
  if (spec.to !== undefined) {
    node.frequency.exponentialRampToValueAtTime(spec.to, end);
  }
  node.Q.value = spec.q ?? 0.7;
  return node;
}

export function tone(v: Voice, spec: ToneSpec): void {
  const {node, start, end} = envelope(v, spec);
  const osc = v.ctx.createOscillator();
  osc.type = spec.type ?? 'sine';
  osc.frequency.setValueAtTime(spec.freq, start);
  if (spec.to !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(spec.to, end);
  }
  if (spec.vibrato) {
    const wobble = v.ctx.createOscillator();
    const depth = v.ctx.createGain();
    wobble.frequency.value = spec.vibrato.rate;
    depth.gain.value = spec.vibrato.depth;
    wobble.connect(depth).connect(osc.frequency);
    wobble.start(start);
    wobble.stop(end);
  }
  if (spec.filter) {
    osc.connect(filter(v, spec.filter, start, end)).connect(node);
  } else {
    osc.connect(node);
  }
  osc.start(start);
  osc.stop(end);
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
const NOISE_SECONDS = 6;

/** White noise, made once for a context and shared by all that use it. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    const length = Math.floor(ctx.sampleRate * NOISE_SECONDS);
    buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

export function noise(v: Voice, spec: NoiseSpec): void {
  const {node, start, end} = envelope(v, spec);
  const source = v.ctx.createBufferSource();
  source.buffer = noiseBuffer(v.ctx);
  source.loop = true;
  source.connect(filter(v, spec.filter, start, end)).connect(node);
  // From a different place each time, so no two knocks are the same.
  source.start(start, v.random() * (NOISE_SECONDS - 1));
  source.stop(end);
}

const strings = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/**
 * A plucked string by Karplus and Strong's method: a burst of noise going
 * round a delay line that smooths it a little each time round. Near enough to
 * a koto when the pluck is bright.
 */
function stringBuffer(
  ctx: BaseAudioContext,
  freq: number,
  seconds: number,
): AudioBuffer {
  let held = strings.get(ctx);
  if (!held) strings.set(ctx, (held = new Map()));
  const key = `${freq}:${seconds}`;
  let buffer = held.get(key);
  if (buffer) return buffer;
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const period = Math.max(2, Math.round(rate / freq));
  buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const line = new Float32Array(period);
  let soft = 0;
  for (let i = 0; i < period; i++) {
    soft += 0.65 * (Math.random() * 2 - 1 - soft);
    line[i] = soft;
  }
  // What is left after each trip round, so the note lasts about `seconds`.
  const keep = Math.pow(0.004, period / length);
  for (let i = 0; i < length; i++) {
    const at = i % period;
    const now = line[at]!;
    data[i] = now;
    line[at] = keep * 0.5 * (now + line[(at + 1) % period]!);
  }
  held.set(key, buffer);
  return buffer;
}

export function pluck(
  v: Voice,
  spec: {freq: number; delay?: number; gain: number; seconds?: number},
): void {
  const seconds = spec.seconds ?? 1.2;
  const start = v.at + (spec.delay ?? 0);
  const gain = v.ctx.createGain();
  gain.gain.value = spec.gain;
  gain.connect(v.out);
  const source = v.ctx.createBufferSource();
  source.buffer = stringBuffer(v.ctx, spec.freq, seconds);
  source.connect(gain);
  source.start(start);
}

/** A struck bar or bell: sines that do not make a chord, each dying at its
 * own pace. */
export function ring(
  v: Voice,
  spec: {
    freq: number;
    delay?: number;
    gain: number;
    decay: number;
    attack?: number;
    /** Each partial's pitch, as a multiple of `freq`, strength and length,
     * both as shares of the whole's. */
    partials: readonly (readonly [number, number, number])[];
  },
): void {
  for (const [ratio, strength, length] of spec.partials) {
    tone(v, {
      freq: spec.freq * ratio,
      delay: spec.delay ?? 0,
      gain: spec.gain * strength,
      attack: spec.attack ?? 0.001,
      decay: spec.decay * length,
    });
  }
}
