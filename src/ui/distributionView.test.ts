import {describe, expect, it} from 'vitest';
import {CONSUMER_IDS} from '../sim/defs/economy';
import * as C from '../sim/ids/consumerIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import {
  CONSUMER_NAMES,
  CONTESTS,
  fullOrder,
  isChanged,
  orderOf,
} from './distributionView';

const of = (good: number) => CONTESTS.find(c => c.good === good)!;

describe('the distribution lists', () => {
  it('has the conflicts the hand-off names first', () => {
    expect(CONTESTS.slice(0, 5).map(c => c.good)).toEqual([
      Good.charcoal,
      Good.pigIron,
      Good.rice,
      Good.log,
      Good.stone,
    ]);
    expect(of(Good.charcoal).consumers).toEqual(
      expect.arrayContaining([C.tatara, C.smithy, C.swordsmith, C.powderMill]),
    );
    expect(of(Good.rice).consumers).toEqual(
      expect.arrayContaining([
        C.workerFood,
        C.stipends,
        C.recruitment,
        C.brewery,
      ]),
    );
  });

  it('knows who tier III added', () => {
    for (const good of [Good.charcoal, Good.pigIron]) {
      expect(of(good).consumers).toEqual(
        expect.arrayContaining([C.smithy, C.smithyMatchlocks]),
      );
    }
    expect(of(Good.coin).consumers).toContain(C.imports);
  });

  it('names every consumer and lists none twice', () => {
    for (const c of CONSUMER_IDS) expect(CONSUMER_NAMES[c]).toBeTruthy();
    for (const c of CONTESTS) {
      expect(new Set(c.consumers).size).toBe(c.consumers.length);
      expect(c.consumers.length).toBeGreaterThan(1);
    }
  });

  it("follows the seat's order, and sends a whole list back", () => {
    const rice = of(Good.rice);
    const turned = [...rice.consumers].reverse();
    const sent = fullOrder(turned);
    expect(sent.length).toBe(CONSUMER_IDS.length);
    expect(orderOf(rice, sent)).toEqual(turned);
    expect(isChanged(rice, sent)).toBe(true);
    expect(isChanged(rice, undefined)).toBe(false);
    expect(isChanged(rice, fullOrder(rice.consumers))).toBe(false);
  });
});
