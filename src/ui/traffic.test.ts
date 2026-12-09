import {describe, expect, it} from 'vitest';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout';
import type {UnitRow} from '../protocol/sabLayout';
import {tileIdx} from '../shared/grid';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {HEAT_HALF_LIFE, TrafficHeat} from './traffic';

const SIZE = 64;

function slot(units: {kind: number; owner: number}[]) {
  const buffer = new ArrayBuffer(SAB_BYTES);
  const rows: UnitRow[] = units.map((u, i) => ({
    id: i + 1,
    x: 10.5,
    y: 12.5,
    maxHp: 1,
    hpPct: 255,
    action: 0,
    order: 0,
    profession: 0,
    carryGood: 0,
    carryCount: 0,
    secondGood: 0,
    secondCount: 0,
    rank: 0,
    ammo: 0,
    facing: 0,
    targetDist: 0,
    flags: 0,
    ...(u as {kind: UnitRow['kind']; owner: number}),
  }));
  new SabWriter(buffer).publish(rows, 1);
  const reader = new SabReader(buffer);
  reader.poll(0);
  return reader.latest;
}

describe('the traffic heat', () => {
  const here = tileIdx(10, 12, SIZE);

  it("counts the seat's own carriers, and nobody else", () => {
    const heat = new TrafficHeat({size: SIZE});
    const units = slot([
      {kind: UnitTypeId.settler, owner: 0},
      {kind: UnitTypeId.packHorse, owner: 0},
      {kind: UnitTypeId.ashigaru, owner: 0},
      {kind: UnitTypeId.settler, owner: 1},
    ]);
    for (let tick = 0; tick < HEAT_HALF_LIFE * 12; tick += 10) {
      heat.add(units, 0, tick);
    }
    // Two stood there all along.
    expect(heat.heat[here]!).toBeCloseTo(2, 1);
  });

  it('fades once they have gone, and holds while the clock does', () => {
    const heat = new TrafficHeat({size: SIZE});
    const one = slot([{kind: UnitTypeId.settler, owner: 0}]);
    for (let tick = 0; tick <= HEAT_HALF_LIFE * 12; tick += 10) {
      heat.add(one, 0, tick);
    }
    const full = heat.heat[here]!;
    const end = HEAT_HALF_LIFE * 12;
    heat.add(slot([]), 0, end + 1);
    expect(heat.heat[here]).toBe(full);
    heat.add(slot([]), 0, end + HEAT_HALF_LIFE);
    expect(heat.heat[here]!).toBeCloseTo(full / 2, 3);
  });
});
