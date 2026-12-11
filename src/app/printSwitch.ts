import {createEffect, createMemo, createRoot, on} from 'solid-js';
import {viewSettings} from '../ui/viewSettings';

/**
 * Whether the 3D view is drawn as a woodblock print (render/printLook.ts):
 * when the saved interface look is the print, or `?look=print` says so. Read
 * once as a view is made, so a match already running keeps the look it began
 * with and the next one takes the new.
 */
export function wantsPrint(): boolean {
  return printAsked() || viewSettings().look === 'print';
}

/** Whether the address asks for the print (`?look=print`), whatever look is
 * saved. */
export function printAsked(): boolean {
  return new URLSearchParams(location.search).get('look') === 'print';
}

/**
 * Call `remake` each time the look turns to or from the print (the menu's
 * settings), so that a view made in the old one can be made again; the
 * first reading is not a turn. Returns the way to stop.
 */
export function onPrintTurn(remake: () => void): () => void {
  return createRoot(dispose => {
    // A memo, so that only a turn counts: any other setting changed (the
    // frame counter, the mouse) reads the same.
    const print = createMemo(wantsPrint);
    createEffect(on(print, () => remake(), {defer: true}));
    return dispose;
  });
}
