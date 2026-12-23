/** The orders that wait for a click, and the keys the HUD prints for every
 * order. What a click then does is input/orders.ts. */

/** An order armed on a key or a button, waiting for the click that names its
 * spot: attack-move (A), move (M), patrol (P), the musketeers' volley (V) or
 * a raid for rice (R, which turns a building while one is being placed). */
export type OrderMode = 'attack' | 'move' | 'patrol' | 'volley' | 'raid';

export const ORDER_KEYS: Readonly<Record<OrderMode, string>> = {
  attack: 'A',
  move: 'M',
  patrol: 'P',
  volley: 'V',
  raid: 'R',
};
/** The abilities used on the spot, without a click to aim them. */
export const SPEAR_WALL_KEY = 'W';
export const CHARGE_KEY = 'C';
export const HOLD_KEY = 'H';
export const STOP_KEY = 'S';
/** Every soldier out of every building of yours. Needs nobody selected. */
export const SEND_OUT_KEY = 'O';
