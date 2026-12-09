import {describe, expect, it} from 'vitest';
import {
  auxByte,
  MAX_UNITS,
  readRow,
  SAB_BYTES,
  SabReader,
  SabWriter,
  type UnitRow,
} from './sabLayout.ts';

export function row(id: number, patch: Partial<UnitRow> = {}): UnitRow {
  return {
    id,
    x: id + 0.25,
    y: id + 0.5,
    maxHp: 480,
    kind: 7,
    owner: 3,
    hpPct: 200,
    action: 1,
    order: 4,
    profession: 2,
    carryGood: 27,
    carryCount: 10,
    secondGood: 0,
    secondCount: 0,
    rank: 4,
    ammo: 3,
    facing: 255,
    targetDist: 12,
    flags: 1,
    ...patch,
  };
}

const channel = () => {
  const buffer = new ArrayBuffer(SAB_BYTES);
  return {writer: new SabWriter(buffer), reader: new SabReader(buffer)};
};

describe('unit rows', () => {
  it('carry every field through a publish', () => {
    const {writer, reader} = channel();
    writer.publish([row(1), row(100_000, {owner: 0})], 42);
    expect(reader.poll(1000)).toBe(true);
    expect(reader.tick).toBe(42);
    expect(reader.latest.count).toBe(2);
    expect(readRow(reader.latest, 0)).toEqual(row(1));
    expect(readRow(reader.latest, 1)).toEqual(row(100_000, {owner: 0}));
    expect(auxByte(reader.latest, 1, 'carryGood')).toBe(27);
    expect(reader.latest.index.get(100_000)).toBe(1);
  });

  it('keep the publish before for interpolation, even past skips', () => {
    const {writer, reader} = channel();
    writer.publish([row(1, {x: 1})], 1);
    reader.poll(0);
    writer.publish([row(1, {x: 2})], 2);
    reader.poll(50);
    expect([reader.prev.xs[0], reader.latest.xs[0]]).toEqual([1, 2]);
    for (const x of [3, 4, 5]) writer.publish([row(1, {x})], x);
    reader.poll(200);
    expect([reader.prev.xs[0], reader.latest.xs[0]]).toEqual([4, 5]);
    expect(reader.poll(250)).toBe(false);
  });

  it('hold four towns, and drop what does not fit', () => {
    expect(MAX_UNITS).toBeGreaterThanOrEqual(4096);
    const {writer, reader} = channel();
    writer.publish(
      Array.from({length: MAX_UNITS + 5}, (_, i) => row(i)),
      1,
    );
    reader.poll(0);
    expect(reader.latest.count).toBe(MAX_UNITS);
    expect(readRow(reader.latest, MAX_UNITS - 1).id).toBe(MAX_UNITS - 1);
  });
});
