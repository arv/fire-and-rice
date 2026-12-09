/** The town behind the menu, whose loads change hands as the game's do:
 * that a good is in a pile or in somebody's hands, and never in both or in
 * neither. */
import {describe, expect, it} from 'vitest';
import {pileOf} from '../protocol/sabLayout.ts';
import {goodCount, goodEntries, NO_GOOD} from '../sim/defs/goods.ts';
import {TICK_MS} from '../sim/defs/time.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import type {GoodId} from '../sim/ids/types.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import {menuVillage} from './menuVillage.ts';
import {makeTown, stepTown, type Town} from './town.ts';

/** How many of each good lie in the town's piles. */
function lying(town: Town): Map<number, number> {
  const out = new Map<number, number>();
  for (const b of town.buildings.values()) {
    for (const goods of [b.outputs, b.inputs, b.stock]) {
      for (const [good, count] of goodEntries(goods ?? {})) {
        expect(count).toBeGreaterThanOrEqual(0);
        out.set(good, (out.get(good) ?? 0) + count);
      }
    }
  }
  return out;
}

describe('the town behind the menu', () => {
  it('has every load in a pile or in hand, one for one', () => {
    const village = menuVillage();
    const town = village.world as Town;
    // Nothing is made or used up meanwhile.
    town.flows.length = 0;
    town.burning.length = 0;
    const dt = TICK_MS / 1000;
    let rows = village.step(dt);
    const total = (): Map<number, number> => {
      const all = lying(town);
      for (const row of rows) {
        if (row.carryGood === NO_GOOD || row.carryCount === 0) continue;
        all.set(row.carryGood, (all.get(row.carryGood) ?? 0) + row.carryCount);
      }
      return all;
    };
    const first = total();
    let taken = 0;
    let set = 0;
    const before = new Map<number, number>();
    for (let t = 0; t < 20 * 60 * 8; t++) {
      for (const row of rows) before.set(row.id, row.carryCount);
      rows = village.step(dt);
      expect(total()).toEqual(first);
      for (const row of rows) {
        const had = before.get(row.id) ?? 0;
        // Its hands close on a load only while it takes one up at a pile,
        // and open only as it comes away from setting one down.
        if (had === 0 && row.carryCount > 0) {
          expect(row.action).toBe(Action.pickUp);
          expect(pileOf(row.flags)).not.toBe(Pile.none);
          taken++;
        }
        if (had > 0 && row.carryCount === 0) set++;
        if (row.action === Action.pickUp || row.action === Action.putDown) {
          expect(pileOf(row.flags)).not.toBe(Pile.none);
          expect(row.carryGood).not.toBe(NO_GOOD);
        }
        if (row.action === Action.putDown) {
          expect(row.carryCount).toBeGreaterThan(0);
        }
      }
    }
    // Eight minutes of it: loads did change hands, both ways.
    expect(taken).toBeGreaterThan(5);
    expect(set).toBeGreaterThan(5);
  });

  it('says what a carrier came for while it waits at a pile with none to take', () => {
    const village = menuVillage();
    const town = village.world as Town;
    // Nothing is made: the piles they take from run out.
    town.flows.length = 0;
    const dt = TICK_MS / 1000;
    const sent = new Map<number, number>();
    for (const u of town.units) {
      if (u.route && !u.leading) sent.set(u.id, u.route.good);
    }
    expect(sent.size).toBeGreaterThan(3);
    let waited = 0;
    for (let t = 0; t < 20 * 60 * 8; t++) {
      for (const row of village.step(dt)) {
        const good = sent.get(row.id);
        if (good === undefined) continue;
        // What it is sent for says how it carries, its pole or its sling,
        // with the load and without.
        expect(row.carryGood).toBe(good);
        if (row.action !== Action.idle) continue;
        // Standing at the pile it came to, which its row still names.
        expect(pileOf(row.flags)).not.toBe(Pile.none);
        waited++;
      }
    }
    expect(waited).toBeGreaterThan(20);
  });

  it('walks everybody round a bend on their side of the way, not across it', () => {
    const village = menuVillage();
    const town = village.world as Town;
    const dt = TICK_MS / 1000;
    const carriers = town.units.filter(u => u.route);
    expect(carriers.length).toBeGreaterThan(5);
    village.step(dt);
    for (let t = 0; t < 20 * 60 * 4; t++) {
      const were = carriers.map(u => ({x: u.x, y: u.y}));
      village.step(dt);
      carriers.forEach((u, i) => {
        // No step much longer than its pace: on the outside of a bend it
        // has a little further to go, and that is all.
        const step = Math.hypot(u.x - were[i]!.x, u.y - were[i]!.y);
        expect(step).toBeLessThan(u.speed * dt * 1.5);
      });
    }
  });

  it("makes the kiln's charcoal only as a burn ends, of logs its start took", () => {
    const village = menuVillage();
    const town = village.world as Town;
    const kiln = [...town.buildings.values()].find(
      b => b.type === B.charcoalKiln,
    )!;
    const dt = TICK_MS / 1000;
    const count = (pile: 'inputs' | 'outputs', good: GoodId): number =>
      goodCount(kiln[pile], good);
    let ends = 0;
    let begins = 0;
    for (let t = 0; t < 20 * 60 * 8; t++) {
      const was = {
        charcoal: count('outputs', Good.charcoal),
        logs: count('inputs', Good.log),
        progress: kiln.progress01,
      };
      village.step(dt);
      const ended = kiln.progress01 < was.progress;
      if (count('outputs', Good.charcoal) > was.charcoal) {
        expect(ended).toBe(true);
        expect(count('outputs', Good.charcoal)).toBe(was.charcoal + 1);
      }
      if (ended) ends++;
      // Only a beginning takes logs, both at once; a carrier brings them
      // one at a time, and none is used up otherwise but over the stock.
      if (count('inputs', Good.log) === was.logs - 2) begins++;
    }
    // Eight minutes: a burn about a minute, as fast as the woodcutter's
    // carrier brings two logs.
    expect(ends).toBeGreaterThan(5);
    // The first was half done as the village was laid.
    expect(begins).toBeGreaterThanOrEqual(ends - 1);
  });

  it('begins a burn laid at nothing only with its inputs, and takes them', () => {
    const town = makeTown(
      [
        {type: B.tatara, dx: 3, dy: -20},
        {
          type: B.charcoalKiln,
          dx: 1,
          dy: -14,
          with: {status: Status.ok, staffed: true, progress01: 0},
          good: Good.charcoal,
          burn: 30,
        },
      ],
      0,
      112,
      undefined,
      {sensible: true, level: true},
    );
    const kiln = [...town.buildings.values()].find(
      b => b.type === B.charcoalKiln,
    )!;
    for (let t = 0; t < 60; t++) stepTown(town, 1);
    expect(goodCount(kiln.outputs, Good.charcoal)).toBe(0);
    expect(kiln.progress01).toBe(0);
    kiln.inputs = {[Good.log]: 2};
    stepTown(town, 1);
    expect(goodCount(kiln.inputs, Good.log)).toBe(0);
    for (let t = 0; t < 31; t++) stepTown(town, 1);
    expect(goodCount(kiln.outputs, Good.charcoal)).toBe(1);
  });

  it('burns nothing in a kiln with no burner', () => {
    const town = makeTown(
      [
        {type: B.tatara, dx: 3, dy: -20},
        {
          type: B.charcoalKiln,
          dx: 1,
          dy: -14,
          with: {inputs: {[Good.log]: 4}, progress01: 0.5},
          good: Good.charcoal,
          burn: 30,
        },
      ],
      0,
      112,
      undefined,
      {sensible: true, level: true},
    );
    const kiln = [...town.buildings.values()].find(
      b => b.type === B.charcoalKiln,
    )!;
    expect(kiln.staffed).toBe(false);
    for (let t = 0; t < 90; t++) stepTown(town, 1);
    expect(goodCount(kiln.inputs, Good.log)).toBe(4);
    expect(goodCount(kiln.outputs, Good.charcoal)).toBe(0);
    expect(kiln.progress01).toBe(0.5);
  });

  it('brings no kind of good to a pile of other kinds that has none of it', () => {
    const village = menuVillage();
    const town = village.world as Town;
    const dt = TICK_MS / 1000;
    // The kinds in each pile: a kind more or fewer is a column more or
    // fewer, which moves over everything laid beside it (piles.ts).
    const kinds = (): number[][] =>
      [...town.buildings.values()].flatMap(b =>
        [b.outputs, b.inputs, b.stock].map(goods =>
          goodEntries(goods ?? {})
            .filter(([, count]) => count > 0)
            .map(([good]) => good),
        ),
      );
    let were = kinds();
    // The smelter's is such a pile.
    expect(Math.max(...were.map(k => k.length))).toBeGreaterThan(1);
    for (let t = 0; t < 20 * 60 * 8; t++) {
      village.step(dt);
      const now = kinds();
      now.forEach((k, i) => {
        if (k.length > 1 || were[i]!.length > 1) expect(k).toEqual(were[i]);
      });
      were = now;
    }
  });
});
