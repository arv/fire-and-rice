import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {GoodId} from '../sim/ids/types.ts';
import type {BuyHeld} from '../sim/systems/market.ts';
import {tradeLockWords, type Standing} from './buildLock.ts';
import {
  buyLines,
  buyWords,
  coinToSpend,
  goodsToSell,
  tradedElsewhere,
  withTarget,
} from './marketView.ts';

const market = (id = 1) =>
  previewBuilding(id, BuildingTypeId.market, 0, 10, 10);

describe("a market's buying", () => {
  it('prices what it can buy, dearer where it has bought', () => {
    const lines = buyLines({[Good.log]: 212});
    expect(lines.find(l => l.good === Good.log)!.price).toBe(2.12);
    expect(lines.find(l => l.good === Good.axe)!.price).toBe(6);
  });

  it('says what would open a good, as the build menu does', () => {
    const standing = {tier: Tier.village, owned: new Set(), warriorPolicy: 0};
    const words = (good: GoodId, over = {}): string | null =>
      tradeLockWords(good, {...standing, ...over} as Standing);
    expect(words(Good.log)).toBeNull();
    expect(words(Good.axe)).toBe('Needs a fort');
    expect(words(Good.sword)).toBe('Needs a castle');
    expect(words(Good.axe, {tier: Tier.domain})).toBe('Needs a fort again');
    const fort = new Set([BuildingTypeId.fort]);
    expect(words(Good.axe, {owned: fort})).toBeNull();
    expect(words(Good.matchlock, {owned: fort})).toBe('Needs a castle');
    expect(words(Good.axe, {mission: 0})).toBe('Not in this mission');
  });

  it('sets and takes off a target, in a steady order', () => {
    const one = withTarget([], Good.rice, 2);
    const two = withTarget(one, Good.log, 5);
    expect(two.map(o => o.good)).toEqual([Good.log, Good.rice]);
    expect(withTarget(two, Good.rice, 0)).toEqual([
      {good: Good.log, target: 5},
    ]);
  });

  it('says why it is not buying', () => {
    const words = (held: BuyHeld, coin = 0): string =>
      buyWords(
        {
          ...market(),
          buying: {
            orders: [{good: Good.log, target: 2, have: 0}],
            deal: 0,
            held,
          },
        },
        coin,
      );
    expect(words('noCoin')).toMatch(/no coin/);
    expect(words('noCoin', 5)).toMatch(/bringing coin/);
    expect(words('noMerchant')).toMatch(/no merchant/);
    expect(words('reached')).toMatch(/Target reached/);
    expect(words('doorFull')).toBe('Not buying: its door is full.');
    expect(buyWords(market(), 0)).toMatch(/Nothing to buy/);
    const begun = {orders: [], deal: Good.log, held: 'noMerchant' as const};
    expect(buyWords({...market(), buying: begun}, 0)).toMatch(
      /once a merchant/,
    );
  });

  it('keeps its coin apart from what is to be sold', () => {
    const b = {...market(), inputs: {[Good.coin]: 4, [Good.log]: 2}};
    expect(goodsToSell(b)).toEqual({[Good.log]: 2});
    expect(coinToSpend(b)).toEqual({[Good.coin]: 4});
  });

  it("marks what the seat's other markets trade", () => {
    const other = {...market(2), sales: [Good.stone]};
    const rival = {...market(3), owner: 1, sales: [Good.rice]};
    const {sold} = tradedElsewhere(market(), [market(), other, rival]);
    expect([...sold]).toEqual([Good.stone]);
  });
});
