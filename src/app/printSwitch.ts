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
