/** How strong soldiers are, in fresh ashigaru: what the computer player
 * weighs a fight by, and the statistics compare armies by. */
import {RANK_BONUS} from './defs/combat.ts';
import {unitDef} from './defs/units.ts';
import type {UnitTypeId} from './ids/types.ts';
import * as UnitType from './ids/unitTypeIdEnum.ts';

interface Fighter {
  kind: UnitTypeId;
  hp: number;
  rank: number;
}

function might(kind: UnitTypeId, hp: number, rank: number): number {
  const def = unitDef(kind);
  if (def.attackTicks === 0) return 0;
  const blow = def.damage * (1 + RANK_BONUS * rank);
  return Math.sqrt((Math.max(0, hp) * blow) / def.attackTicks);
}

const ASHIGARU = might(UnitType.ashigaru, unitDef(UnitType.ashigaru).hp, 0);
/** A musketeer's blows are weak: its volley is most of its worth. */
const VOLLEY_WORTH = 1.7;

/** One fresh ashigaru's strength is 1: the measure of every other. */
export function strengthOf(u: Fighter): number {
  const worth = u.kind === UnitType.musketeer ? VOLLEY_WORTH : 1;
  return (might(u.kind, u.hp, u.rank) * worth) / ASHIGARU;
}
