/**
 * What a click or a tap on the ground orders. Pure, so that the rules can be
 * tested without a page; controls.ts finds what is under the pointer and
 * sends what this answers.
 */
import type {SimCommand} from '../sim/commands';
import * as Ability from '../sim/ids/abilityIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {EntityId} from '../sim/ids/types';

/** An order armed on a key or a button, waiting for the click that names its
 * spot: attack-move (A), move (M), patrol (P), the musketeers' volley (V) or
 * a raid for rice (R, which turns a building while one is being placed). */
export type OrderMode = 'attack' | 'move' | 'patrol' | 'volley' | 'raid';

/** How people are sent to a spot. `half` is the tap's: it walks the first
 * half of the way past everything and fights for the rest. */
export type Gait = Exclude<OrderMode, 'volley' | 'raid'> | 'half';

/** The look of the ring that says an order went out: its shape differs too,
 * for those who cannot tell the colours apart. */
export type Pulse = OrderMode | 'half' | 'hold' | 'stop';

export interface Squad {
  /** Everybody selected. */
  all: readonly EntityId[];
  /** The soldiers among them. */
  soldiers: readonly EntityId[];
  /** And among those, who carries a gun. */
  gunners: readonly EntityId[];
}

export interface Aim {
  /** The tile clicked; for a building, its middle. */
  x: number;
  y: number;
  /** The enemy under the pointer that can be attacked, or -1. */
  enemyId: EntityId;
  /** That enemy is a building remembered in the fog: it cannot be named
   * until it is seen again. */
  remembered: boolean;
  /** The building of yours under the pointer that soldiers can go into, or
   * -1. */
  shelterId: EntityId;
  /** The rival paddy or store in sight under the pointer, whose rice
   * soldiers can take, or -1. */
  riceId: EntityId;
}

export interface Order {
  command: SimCommand;
  pulse: Pulse;
}

/** Send people to a tile. `queue` (Shift) waits behind the route already
 * walked. */
export function groundOrder(
  unitIds: readonly EntityId[],
  x: number,
  y: number,
  gait: Gait,
  queue: boolean,
): Order {
  const to = {unitIds: [...unitIds], x, y, queue};
  const command: SimCommand =
    gait === 'move'
      ? {kind: CommandKind.moveUnits, ...to}
      : gait === 'patrol'
        ? {kind: CommandKind.patrol, ...to}
        : {kind: CommandKind.attackMove, ...to, half: gait === 'half'};
  return {command, pulse: gait};
}

/**
 * Attack that one, with the soldiers alone: a right-click must never send
 * carriers walking at an enemy. Queued, it is an attack-move to where the
 * enemy is: a target pinned now would pull the squad off the leg it is
 * still walking. So is an attack on what is only remembered, which takes it
 * on once it is near.
 */
function aimedOrder(squad: Squad, aim: Aim, queue: boolean): Order {
  if (queue || aim.remembered) {
    return groundOrder(squad.soldiers, aim.x, aim.y, 'attack', queue);
  }
  return {
    command: {
      kind: CommandKind.attackTarget,
      unitIds: [...squad.soldiers],
      targetId: aim.enemyId,
    },
    pulse: 'attack',
  };
}

function aimed(squad: Squad, aim: Aim): boolean {
  return aim.enemyId >= 0 && squad.soldiers.length > 0;
}

/** The right button on the map: attack an enemy, send soldiers into your
 * own military building, else walk there. */
export function rightClickOrder(
  squad: Squad,
  aim: Aim,
  queue: boolean,
): Order | null {
  if (squad.all.length === 0) return null;
  if (aimed(squad, aim)) return aimedOrder(squad, aim, queue);
  // Going inside cannot wait in a route: with Shift it is a walk there.
  if (aim.shelterId >= 0 && !queue && squad.soldiers.length > 0) {
    return {
      command: {
        kind: CommandKind.garrison,
        unitIds: [...squad.soldiers],
        buildingId: aim.shelterId,
      },
      pulse: 'move',
    };
  }
  return groundOrder(squad.all, aim.x, aim.y, 'move', queue);
}

/** The click that spends an armed order. A on an enemy means that one, not
 * the ground it stands on. */
export function armedOrder(
  mode: OrderMode,
  squad: Squad,
  aim: Aim,
  queue: boolean,
): Order | null {
  if (squad.all.length === 0) return null;
  if (mode === 'volley') {
    if (squad.gunners.length === 0) return null;
    return {
      command: {
        kind: CommandKind.useAbility,
        unitIds: [...squad.gunners],
        ability: Ability.volley,
        x: aim.x,
        y: aim.y,
      },
      pulse: 'volley',
    };
  }
  if (mode === 'raid') {
    // Taking rice cannot wait in a route, and needs somewhere to take it.
    if (squad.soldiers.length === 0 || aim.riceId < 0) return null;
    return {
      command: {
        kind: CommandKind.plunder,
        unitIds: [...squad.soldiers],
        buildingId: aim.riceId,
      },
      pulse: 'raid',
    };
  }
  if (mode === 'attack' && aimed(squad, aim)) {
    return aimedOrder(squad, aim, queue);
  }
  return groundOrder(squad.all, aim.x, aim.y, mode, queue);
}

/** A second tap on a spot within this long, and this near, sends the full
 * attack-move. Generous: two taps of one finger land further apart than two
 * aimed clicks. */
export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_RADIUS_PX = 24;

/** The ground a tap last ordered people to. */
export interface MoveTap {
  px: number;
  py: number;
  x: number;
  y: number;
  at: number;
}

/**
 * The tap grammar on open ground. A tap sends a half attack-move, which
 * serves both "go and fight over there" and "get out of here". A second tap
 * on the spot makes it a full attack-move, aimed where the first one was:
 * the second tap changes the order, not the aim.
 */
export function tapOrder(
  squad: Squad,
  last: MoveTap | null,
  tap: {px: number; py: number; at: number},
  ground: () => {x: number; y: number} | null,
): {order: Order; last: MoveTap} | null {
  if (squad.all.length === 0) return null;
  if (
    last &&
    tap.at - last.at <= DOUBLE_TAP_MS &&
    Math.hypot(tap.px - last.px, tap.py - last.py) <= DOUBLE_TAP_RADIUS_PX
  ) {
    return {
      order: groundOrder(squad.all, last.x, last.y, 'attack', false),
      last: {...tap, x: last.x, y: last.y},
    };
  }
  const spot = ground();
  if (!spot) return null;
  return {
    order: groundOrder(squad.all, spot.x, spot.y, 'half', false),
    last: {...tap, ...spot},
  };
}

/** The letter a key press means, or ''. The keycap's letter first, since
 * every key bound here is one the screen prints; the key's place on a
 * QWERTY board only where there is no letter. */
export function keyLetter(e: {key: string; code: string}): string {
  if (e.key.length === 1) {
    const upper = e.key.toUpperCase();
    if (upper >= 'A' && upper <= 'Z') return upper;
  }
  return e.code.startsWith('Key') ? e.code.slice(3) : '';
}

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
