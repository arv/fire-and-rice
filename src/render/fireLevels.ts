/**
 * How brightly each workshop's fire burns, for everything drawn of it: the
 * flames (art/forgeFire.ts) and their light on the ground (fireGlow.ts) come
 * up and die down together. A fire is asked after once a frame while it is
 * in sight, and forgotten in the first frame it is not.
 */
import {hash2} from '../shared/math.ts';

/** How fast the light comes up as a fire lights, and goes as it banks, as
 * shares of what is left, a second: the smoke's (art/smoke.ts). */
const LIGHTS = 1.6;
const BANKS = 0.55;
const COLD = 0.02;
/** The most seconds a frame counts for, however late it is. */
const LONGEST_STEP = 0.1;

export class FireLevels {
  /** The game's time, and how much of it this frame took. */
  seconds = 0;
  step = 0;
  /** Counts the frames. */
  frame = 0;
  #last: number | null = null;
  #fires = new Map<number, {level: number; frame: number}>();

  /** Start a frame, at the game's time. */
  begin(nowMs: number): void {
    this.step =
      this.#last === null
        ? 0
        : Math.max(0, Math.min(LONGEST_STEP, (nowMs - this.#last) / 1000));
    this.#last = nowMs;
    this.seconds = nowMs / 1000;
    this.frame++;
  }

  /** How high this fire burns now, 0..1, lit or banking; null once it is
   * out. */
  burn(id: number, lit: boolean): number | null {
    let fire = this.#fires.get(id);
    if (!fire) {
      if (!lit) return null;
      fire = {level: 0, frame: this.frame};
      this.#fires.set(id, fire);
    }
    fire.frame = this.frame;
    const rate = lit ? LIGHTS : BANKS;
    fire.level += ((lit ? 1 : 0) - fire.level) * Math.min(1, this.step * rate);
    if (!lit && fire.level < COLD) {
      this.#fires.delete(id);
      return null;
    }
    return fire.level;
  }

  /** End the frame: forget the fires nobody asked after. */
  end(): void {
    for (const [id, fire] of this.#fires) {
      if (fire.frame !== this.frame) this.#fires.delete(id);
    }
  }
}

/** A fire's flicker, 0.7..1: a slow breath and two quicker licks, each fire
 * its own. */
export function flicker(seconds: number, id: number): number {
  const seed = hash2(id, 59) * 40;
  const t = seconds + seed;
  return (
    0.85 +
    0.07 * Math.sin(t * 1.7) +
    0.05 * Math.sin(t * 7.3 + seed) +
    0.03 * Math.sin(t * 13.1 + seed * 2.1)
  );
}
