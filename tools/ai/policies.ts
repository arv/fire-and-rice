/** The policies a seat chose, in words, for the long runs' reports. */
import * as Policy from '../../src/sim/ids/policyIdEnum.ts';
import type {PolicyId} from '../../src/sim/ids/types.ts';
import type {PlayerState} from '../../src/sim/world.ts';

const NAMES: Readonly<Record<PolicyId, string>> = {
  [Policy.guilds]: 'guilds',
  [Policy.freeMarkets]: 'free markets',
  [Policy.warriorFarmers]: 'warrior-farmers',
  [Policy.warriorClass]: 'warrior class',
};

/** Its warrior policy, then its economy policy, of those it has taken. */
export function policyNames(player: PlayerState): string[] {
  return [player.warriorPolicy, player.economyPolicy]
    .filter(p => p > 0)
    .map(p => NAMES[p as PolicyId]);
}
