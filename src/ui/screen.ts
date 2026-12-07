/**
 * What the screen is, as the HUD has to know it. Both can change while the
 * page is open: a mouse is plugged in, a phone is turned, a window is made
 * small. The HUD writes them on itself (`data-touch`, `data-compact`), and
 * its style sheet goes by that alone, so that the questions are asked here
 * and nowhere else.
 */
import {createSignal, type Accessor} from 'solid-js';

function media(query: string): Accessor<boolean> {
  const list =
    typeof window === 'undefined' ? undefined : window.matchMedia?.(query);
  const [matches, setMatches] = createSignal(list?.matches ?? false);
  list?.addEventListener('change', () => setMatches(list.matches));
  return matches;
}

/**
 * Whether the first thing to point with is a finger: a phone or a tablet,
 * with or without a mouse beside it. The HUD then offers on buttons what a
 * mouse does with a drag and a keyboard with Escape, and makes what is
 * pressed large enough for a thumb.
 */
export const coarsePointer = media('(pointer: coarse)');

/**
 * Whether the screen is a phone's, or a window as small: too short or too
 * narrow for the panels to stand open round the map. The HUD then keeps the
 * map clear, and opens the build menu and what is selected over it only
 * when asked.
 */
export const compactScreen = media('(max-height: 540px), (max-width: 700px)');

/**
 * Whether the HUD floats over the map, with no bars or sheets (?hud=float in
 * the address): a prototype of the look (src/ui/float.css).
 */
export const floatHud =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).get('hud') === 'float';
