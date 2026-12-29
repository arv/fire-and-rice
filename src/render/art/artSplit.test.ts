import {expect, test} from 'vitest';
import {menuVillage} from '../menuVillage.ts';
import {castOf, splitKits} from './artSplit.ts';

test('the village’s cast is its buildings, its workers and the carriers', () => {
  const village = menuVillage();
  const cast = castOf(village.world.buildings.values(), village.step(0));
  expect(cast.buildings.size).toBe(village.world.buildings.size);
  for (const key of ['carrier', 'carrierPole', 'carrierSling', 'smith']) {
    expect(cast.people).toContain(key);
  }
  expect(cast.people).not.toContain('priest');
});

test('splitting keeps every model once, the cast first', () => {
  const relief = new Uint8Array([128, 128]);
  const kits = {
    relief,
    buildings: {
      models: new Map([
        ['1', 'a'],
        ['2', 'b'],
      ]),
    },
    units: {
      people: new Map([
        ['carrier', 'c'],
        ['priest', 'p'],
      ]),
    },
    goods: 'kept',
  };
  const {first, later} = splitKits(
    kits as unknown as Parameters<typeof splitKits>[0],
    {
      buildings: new Set(['2']),
      people: new Set(['carrier']),
    },
  );
  expect([...first.buildings.models.keys()]).toEqual(['2']);
  expect([...later.buildings.keys()]).toEqual(['1']);
  expect([...first.units.people.keys()]).toEqual(['carrier']);
  expect([...later.people.keys()]).toEqual(['priest']);
  expect(first).toHaveProperty('goods', 'kept');
  // The relief comes after, and is not sent twice.
  expect(later.relief).toBe(relief);
  expect(first).not.toHaveProperty('relief');
});
