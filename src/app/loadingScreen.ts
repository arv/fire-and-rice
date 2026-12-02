/**
 * The loading screen that stands in front of a match while its art is
 * brought in (index.html draws it: native markup, a native <progress>, and
 * CSS for the spinner and the fade). This is only its switch.
 *
 * It fades in after a short delay, in CSS, so that a match whose art is
 * already cached (the second one of a visit) is ready before the screen
 * would have shown, and nothing flashes.
 */

function element(): HTMLElement | null {
  return typeof document === 'undefined'
    ? null
    : document.getElementById('loading');
}

/** Whose turn on the screen it is: a match replaced while it still loads
 * must not take down the screen of the one that replaced it. */
let latest = 0;

/** Put the screen up, at the start of the bar. Returns the claim that
 * takes it down again. */
export function showLoading(): number {
  const claim = ++latest;
  const el = element();
  if (!el) return claim;
  progressLoading(0, 1);
  el.toggleAttribute('data-on', true);
  el.setAttribute('aria-busy', 'true');
  return claim;
}

/** How far along: steps done of steps in all. */
export function progressLoading(done: number, of: number): void {
  const bar = element()?.querySelector('progress');
  if (!bar) return;
  bar.max = Math.max(1, of);
  bar.value = Math.min(done, of);
}

/** Take the screen down: with a claim, only if no later one has been made. */
export function hideLoading(claim?: number): void {
  if (claim !== undefined && claim !== latest) return;
  const el = element();
  if (!el) return;
  el.toggleAttribute('data-on', false);
  el.setAttribute('aria-busy', 'false');
}
