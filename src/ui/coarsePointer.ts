/**
 * Whether the first thing to point with is a finger: a phone or a tablet,
 * with or without a mouse beside it. The HUD then offers on buttons what a
 * mouse does with a drag and a keyboard with Escape (Hud.tsx). It can
 * change while the page is open.
 */
import {createSignal} from 'solid-js';

const query =
  typeof window === 'undefined'
    ? undefined
    : window.matchMedia?.('(pointer: coarse)');
const [coarsePointer, setCoarsePointer] = createSignal(query?.matches ?? false);
query?.addEventListener('change', () => setCoarsePointer(query.matches));

export {coarsePointer};
