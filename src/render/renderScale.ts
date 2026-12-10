/**
 * Render scale that follows the load.
 *
 * At 5K a frame costs most of the sixteen milliseconds, so anything else that
 * wants the GPU (another window, the window server, a video) turns sixty
 * pictures a second into thirty: the picture is late by a hair and vsync
 * makes it a whole frame late. The pixel count is the one cost that can be
 * handed back on the spot, so when frames keep arriving late the canvas is
 * drawn at a lower pixel ratio, and when it has been quiet for a good while
 * the ratio goes back up.
 *
 * It reads only when frames were drawn, as the count of sixtieths of a second that went by without one. A handful of long frames (a shader compiled, a save
 * written) is no trend and moves nothing; a processor that is busy makes a
 * few more of them and moves nothing either. An eighth of them lost
 * for a second and a half does.
 *
 * Going up is tried again and again if it keeps failing: each time a step up
 * is followed soon by a step down the wait before the next try doubles, so a
 * machine that is simply too slow at the higher ratio settles instead of
 * flickering between the two.
 */

/** The fractions of the full ratio the canvas steps through. */
export const SCALE_STEPS: readonly number[] = [1, 0.75, 0.625, 0.5];

/** The lowest ratio ever drawn at, whatever the screen. Below this the
 * picture stops being a picture of the valley. */
export const MIN_RATIO = 0.75;

/** Frames judged together. About a second and a half at sixty. */
const WINDOW_FRAMES = 90;

/** Lost frames, as a share of all, that make a window a bad one (the
 * same as drawing 53 pictures a second on a sixty hertz screen). */
const BAD_SHARE = 0.12;

/** A window this clean counts toward going back up. */
const CLEAN_SHARE = 0.02;

/** Seconds of clean windows needed to try the higher ratio, the first time. */
const FIRST_HOLD_S = 10;

/** The longest wait for it, after repeated failures. */
const MAX_HOLD_S = 160;

/** A step down this soon after a step up says the step up was a mistake. */
const FAILED_WITHIN_S = 25;

/** Seconds at the top ratio after which earlier failures are forgotten. */
const FORGIVE_S = 300;

/** Seconds after the start (shaders, uploads) that are not read. */
const SETTLE_S = 4;

/** The longest wait between frames that is a frame and not the page having
 * been away. */
const AWAY_MS = 2000;

/** The picture rate that is held: one frame's time at sixty a second.
 * A screen that refreshes faster is no reason to draw faster, so a 120 Hz
 * screen showing sixty is not losing anything. */
const FRAME_MS = 1000 / 60;

export class RenderScale {
  readonly #ratios: number[];
  #level = 0;
  #lastDrawn = NaN;
  #frames = 0;
  #lost = 0;
  #cleanSince = NaN;
  #holdS = FIRST_HOLD_S;
  #steppedUpAt = -Infinity;
  #steppedDownAt = -Infinity;
  #startedAt = NaN;

  /** `full` is the pixel ratio at the top step (the screen's, at most 2). */
  constructor(full: number) {
    const steps = SCALE_STEPS.map(s => full * s).filter(
      (r, i) => i === 0 || r >= MIN_RATIO,
    );
    this.#ratios = steps;
  }

  /** The ratio to draw at now. */
  get ratio(): number {
    return this.#ratios[this.#level]!;
  }

  /** Whether there is anywhere to go. A screen at ratio one has nowhere. */
  get adjustable(): boolean {
    return this.#ratios.length > 1;
  }

  /**
   * A frame was drawn at `now` (ms). Answers the new pixel ratio when it
   * should change, null otherwise.
   */
  drawn(now: number): number | null {
    if (!this.adjustable) return null;
    if (Number.isNaN(this.#startedAt)) this.#startedAt = now;
    const gap = now - this.#lastDrawn;
    this.#lastDrawn = now;
    if (!(gap < AWAY_MS)) {
      // First frame, or the page was away: start the window over.
      this.#frames = 0;
      this.#lost = 0;
      // The time away was not a quiet stretch of good frames.
      this.#cleanSince = NaN;
      return null;
    }
    if (now - this.#startedAt < SETTLE_S * 1000) return null;
    this.#frames++;
    // Fractions count: a steady 50 a second loses a sixth of the slots.
    this.#lost += Math.max(0, gap / FRAME_MS - 1);
    if (this.#frames < WINDOW_FRAMES) return null;
    const share = this.#lost / (this.#lost + this.#frames);
    this.#frames = 0;
    this.#lost = 0;
    return this.#judge(now, share);
  }

  #judge(now: number, share: number): number | null {
    if (share >= BAD_SHARE) {
      this.#cleanSince = NaN;
      if (this.#level >= this.#ratios.length - 1) return null;
      if ((now - this.#steppedUpAt) / 1000 < FAILED_WITHIN_S) {
        this.#holdS = Math.min(MAX_HOLD_S, this.#holdS * 2);
      }
      this.#steppedDownAt = now;
      this.#level++;
      return this.ratio;
    }
    if (this.#level === 0) {
      // Quiet for a long while at the top: the next trouble is a new one.
      if ((now - this.#steppedDownAt) / 1000 > FORGIVE_S) {
        this.#holdS = FIRST_HOLD_S;
      }
      return null;
    }
    if (share > CLEAN_SHARE) {
      this.#cleanSince = NaN;
      return null;
    }
    if (Number.isNaN(this.#cleanSince)) this.#cleanSince = now;
    if ((now - this.#cleanSince) / 1000 < this.#holdS) return null;
    this.#cleanSince = NaN;
    this.#steppedUpAt = now;
    this.#level--;
    return this.ratio;
  }
}
