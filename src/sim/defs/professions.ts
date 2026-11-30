/** Workers and their tools (hand-off section 4). */
import * as GoodId from '../ids/goodIdEnum.ts';
import * as ProfessionIdNs from '../ids/professionIdEnum.ts';
import type {GoodId as Good, ProfessionId} from '../ids/types.ts';
import {NO_GOOD} from './goods.ts';

export interface ProfessionDef {
  id: ProfessionId;
  key: string;
  name: string;
  /** The tool a settler takes from HQ stock to become this; NO_GOOD for
   * the trades that need none. */
  tool: Good | typeof NO_GOOD;
  /** Eats 1 food per HEAVY_CYCLES_PER_FOOD cycles (defs/economy.ts). */
  heavy: boolean;
}

function trade(
  id: ProfessionId,
  key: string,
  name: string,
  tool: Good | typeof NO_GOOD = NO_GOOD,
  heavy = false,
): ProfessionDef {
  return {id, key, name, tool, heavy};
}

/** In id order. */
export const PROFESSION_DEFS: readonly ProfessionDef[] = [
  trade(ProfessionIdNs.none, 'none', 'Carrier'),
  trade(ProfessionIdNs.builder, 'builder', 'Builder', GoodId.hammer),
  trade(ProfessionIdNs.woodcutter, 'woodcutter', 'Woodcutter', GoodId.axe),
  trade(ProfessionIdNs.charcoalBurner, 'charcoalBurner', 'Charcoal burner'),
  trade(
    ProfessionIdNs.quarryWorker,
    'quarryWorker',
    'Quarry worker',
    GoodId.pick,
    true,
  ),
  trade(ProfessionIdNs.farmer, 'farmer', 'Rice farmer', GoodId.sickle),
  trade(ProfessionIdNs.fisher, 'fisher', 'Fisher', GoodId.net),
  trade(ProfessionIdNs.merchant, 'merchant', 'Merchant'),
  trade(ProfessionIdNs.priest, 'priest', 'Priest'),
  trade(ProfessionIdNs.forester, 'forester', 'Forester', GoodId.shovel),
  trade(
    ProfessionIdNs.digger,
    'digger',
    'Iron-sand digger',
    GoodId.shovel,
    true,
  ),
  trade(ProfessionIdNs.smelter, 'smelter', 'Smelter', NO_GOOD, true),
  trade(ProfessionIdNs.smith, 'smith', 'Smith', GoodId.hammer, true),
  trade(ProfessionIdNs.brewer, 'brewer', 'Brewer'),
  trade(ProfessionIdNs.groom, 'groom', 'Groom'),
  trade(ProfessionIdNs.scribe, 'scribe', 'Scribe'),
  trade(ProfessionIdNs.monk, 'monk', 'Monk'),
  trade(
    ProfessionIdNs.swordsmith,
    'swordsmith',
    'Swordsmith',
    GoodId.hammer,
    true,
  ),
  trade(ProfessionIdNs.miller, 'miller', 'Miller'),
  trade(ProfessionIdNs.harbourMaster, 'harbourMaster', 'Harbour master'),
  trade(ProfessionIdNs.teaFarmer, 'teaFarmer', 'Tea farmer', GoodId.sickle),
  trade(ProfessionIdNs.teaMaster, 'teaMaster', 'Tea master'),
];

export const PROFESSION_IDS: readonly ProfessionId[] = PROFESSION_DEFS.map(
  d => d.id,
);

export function professionDef(id: ProfessionId): ProfessionDef {
  return PROFESSION_DEFS[id]!;
}
