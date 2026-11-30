/** The ring that blooms where an order was given (ui/hud.css). */
import type {Pulse} from './orders';

const LASTS_MS = 500;

export function showPulse(kind: Pulse, x: number, y: number): void {
  const ring = document.createElement('div');
  ring.className = `order-pulse ${kind}`;
  Object.assign(ring.style, {left: `${x}px`, top: `${y}px`});
  document.body.append(ring);
  setTimeout(() => ring.remove(), LASTS_MS);
  // A tick under the finger: the order went out.
  navigator.vibrate?.(12);
}
