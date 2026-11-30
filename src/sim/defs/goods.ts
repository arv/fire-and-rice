/** Goods (hand-off section 7). */
import * as GoodIdNs from '../ids/goodIdEnum.ts';
import type {GoodId} from '../ids/types.ts';

/** "No good": empty hands, nothing missing. Not a member of GoodId. */
export const NO_GOOD = 0;

export interface GoodDef {
  id: GoodId;
  /** Stable word for logs, URLs and debugging. */
  key: string;
  name: string;
  /** Base market price in coin; 0 = the market does not buy it. */
  marketValue: number;
  /** Feeds heavy workers, spoils outdoors, may be kept in a granary. */
  food: boolean;
  tool: boolean;
  /** Takes the guilds policy's sale bonus (defs/policies.ts). */
  crafted: boolean;
}

function good(
  id: GoodId,
  key: string,
  name: string,
  marketValue: number,
  flags: {food?: boolean; tool?: boolean; crafted?: boolean} = {},
): GoodDef {
  const {food = false, tool = false, crafted = false} = flags;
  return {id, key, name, marketValue, food, tool, crafted};
}

/** In id order. */
export const GOOD_DEFS: readonly GoodDef[] = [
  good(GoodIdNs.log, 'log', 'Log', 1),
  good(GoodIdNs.stone, 'stone', 'Stone', 1),
  good(GoodIdNs.charcoal, 'charcoal', 'Charcoal', 2),
  good(GoodIdNs.ash, 'ash', 'Ash', 0),
  good(GoodIdNs.rice, 'rice', 'Rice', 2, {food: true}),
  good(GoodIdNs.straw, 'straw', 'Straw', 0),
  good(GoodIdNs.fish, 'fish', 'Fish', 1, {food: true}),
  good(GoodIdNs.ironSand, 'ironSand', 'Iron sand', 2),
  good(GoodIdNs.sulfur, 'sulfur', 'Sulfur', 2),
  good(GoodIdNs.pigIron, 'pigIron', 'Pig iron', 4),
  good(GoodIdNs.steel, 'steel', 'Steel', 8),
  good(GoodIdNs.axe, 'axe', 'Axe', 3, {tool: true}),
  good(GoodIdNs.shovel, 'shovel', 'Shovel', 3, {tool: true}),
  good(GoodIdNs.pick, 'pick', 'Pick', 3, {tool: true}),
  good(GoodIdNs.sickle, 'sickle', 'Sickle', 3, {tool: true}),
  good(GoodIdNs.net, 'net', 'Net', 3, {tool: true}),
  good(GoodIdNs.hammer, 'hammer', 'Hammer', 3, {tool: true}),
  good(GoodIdNs.spear, 'spear', 'Spear', 3),
  good(GoodIdNs.armour, 'armour', 'Armour', 4),
  good(GoodIdNs.matchlock, 'matchlock', 'Matchlock', 8),
  good(GoodIdNs.sword, 'sword', 'Sword', 15, {crafted: true}),
  good(GoodIdNs.horse, 'horse', 'Horse', 12),
  good(GoodIdNs.sake, 'sake', 'Sake', 6, {crafted: true}),
  good(GoodIdNs.saltpetre, 'saltpetre', 'Saltpetre', 0),
  good(GoodIdNs.gunpowder, 'gunpowder', 'Gunpowder', 5),
  good(GoodIdNs.tea, 'tea', 'Tea', 8, {crafted: true}),
  good(GoodIdNs.coin, 'coin', 'Coin', 0),
];

export const GOOD_IDS: readonly GoodId[] = GOOD_DEFS.map(d => d.id);

export function goodDef(id: GoodId): GoodDef {
  return GOOD_DEFS[id - 1]!;
}

/** A pile of goods: counts by id. An absent good is zero. */
export type GoodAmounts = Partial<Record<GoodId, number>>;

export function goodCount(pile: GoodAmounts, id: GoodId): number {
  return pile[id] ?? 0;
}

/** Add (or with a negative n, take) goods, dropping a key that hits zero so
 * that equal piles hash equal. */
export function addGoods(pile: GoodAmounts, id: GoodId, n: number): void {
  const next = (pile[id] ?? 0) + n;
  if (next === 0) delete pile[id];
  else pile[id] = next;
}

/** The pile's entries in id order. */
export function goodEntries(pile: GoodAmounts): [GoodId, number][] {
  return Object.entries(pile).map(([k, n]) => [Number(k) as GoodId, n!]);
}

export function totalGoods(pile: GoodAmounts): number {
  let total = 0;
  for (const [, n] of goodEntries(pile)) total += n;
  return total;
}
