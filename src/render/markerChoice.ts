/** Which badge, if any, floats over a building. */
import type {BuildingSnap} from '../protocol/messages.ts';
import {goodDef, goodEntries, NO_GOOD} from '../sim/defs/goods.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../sim/ids/types.ts';
import type {IconName} from './icons.ts';

/**
 * `need`: something is missing. `full`: stopped because nobody takes its
 * goods away. `still`: stopped for a reason no delivery would mend.
 */
export type Tone = 'need' | 'full' | 'still';

export interface MarkerChoice {
  tone: Tone;
  icon: IconName;
}

/** The good there is most of; the first of them in id order on a tie. */
function biggest(b: BuildingSnap): GoodId | null {
  let best: GoodId | null = null;
  let most = 0;
  for (const [good, n] of goodEntries(b.outputs)) {
    if (n > most) {
      most = n;
      best = good;
    }
  }
  return best;
}

export function markerFor(b: BuildingSnap): MarkerChoice | null {
  const missing = b.missing === NO_GOOD ? null : b.missing;
  const need = (icon: IconName): MarkerChoice => ({tone: 'need', icon});
  switch (b.status) {
    case Status.ok:
      return null;
    case Status.noWorker:
      return need('person');
    case Status.noTool:
      return need(missing ?? Good.hammer);
    case Status.noMaterials:
      return need(missing ?? Good.log);
    case Status.noInput:
      // A market short of nothing in particular is short of trade.
      return need(
        missing ?? (b.type === BuildingTypeId.market ? Good.coin : Good.log),
      );
    case Status.noFood:
      return need(missing && goodDef(missing).food ? missing : Good.rice);
    case Status.outputFull:
      return {tone: 'full', icon: biggest(b) ?? 'nothingLeft'};
    case Status.noResource:
      return {tone: 'still', icon: 'nothingLeft'};
    case Status.unreachable:
      return need('noWay');
    case Status.paused:
      return {tone: 'still', icon: 'paused'};
  }
}
