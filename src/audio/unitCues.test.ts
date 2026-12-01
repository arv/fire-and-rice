import {describe, expect, it} from 'vitest';
import {
  SAB_BYTES,
  SabReader,
  SabWriter,
  type UnitRow,
} from '../protocol/sabLayout.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import * as Kind from '../sim/ids/unitTypeIdEnum.ts';
import {UnitCues, type CueContext} from './unitCues.ts';

function row(over: Partial<UnitRow> = {}): UnitRow {
  return {
    id: 1,
    x: 100,
    y: 100,
    maxHp: 40,
    kind: Kind.worker,
    owner: 0,
    hpPct: 255,
    action: UnitAction.idle,
    order: 0,
    profession: Job.woodcutter,
    carryGood: 0,
    carryCount: 0,
    rank: 0,
    ammo: 0,
    facing: 0,
    targetDist: 0,
    flags: 0,
    ...over,
  };
}

function setup(): {
  hear: (rows: UnitRow[], now: number, over?: Partial<CueContext>) => string[];
} {
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const cues = new UnitCues(() => 0.5);
  let tick = 0;
  return {
    hear: (rows, now, over = {}) => {
      writer.publish(rows, ++tick);
      reader.poll(now);
      return cues
        .scan(reader.latest, {
          now,
          listener: {x: 100, y: 100, halfWidth: 20, halfDepth: 12},
          viewer: 0,
          sees: () => true,
          ...over,
        })
        .map(c => c.id);
    },
  };
}

/** The sounds heard over some seconds of the same rows. */
function over(rows: UnitRow[], seconds: number): string[] {
  const {hear} = setup();
  const heard: string[] = [];
  for (let n = 0; n <= seconds * 20; n++) heard.push(...hear(rows, n / 20));
  return heard;
}

describe('UnitCues', () => {
  it('strikes again and again while somebody works, at the trade’s pace', () => {
    const heard = over([row({action: UnitAction.work})], 11);
    expect(new Set(heard)).toEqual(new Set(['chop']));
    expect(heard.length).toBeGreaterThanOrEqual(9);
    expect(heard.length).toBeLessThanOrEqual(11);
  });

  it('gives each trade its own sound', () => {
    for (const [profession, sound] of [
      [Job.builder, 'hammer'],
      [Job.quarryWorker, 'pick'],
      [Job.smith, 'anvil'],
    ] as const) {
      const heard = over([row({action: UnitAction.work, profession})], 4);
      expect(heard[0]).toBe(sound);
    }
  });

  it('hears nothing from the idle, or from out of view', () => {
    expect(over([row()], 5)).toEqual([]);
    expect(over([row({action: UnitAction.work, x: 200})], 5)).toEqual([]);
  });

  it('hears another seat only where the fog allows', () => {
    const {hear} = setup();
    const rival = [row({action: UnitAction.work, owner: 1})];
    let heard = 0;
    for (let n = 0; n < 100; n++) {
      heard += hear(rival, n / 20, {sees: () => false}).length;
    }
    expect(heard).toBe(0);
  });

  it('gives each kind of soldier its blows', () => {
    const fighting = (kind: number): string | undefined =>
      over([row({kind, action: UnitAction.fight, profession: 0})], 2)[0];
    expect(fighting(Kind.samurai)).toBe('sword');
    expect(fighting(Kind.ashigaru)).toBe('spear');
    // Out of powder, a musketeer fights hand to hand.
    expect(fighting(Kind.musketeer)).toBe('spear');
  });

  it('hears a shot when a matchlock’s powder goes down', () => {
    const {hear} = setup();
    const gunner = (ammo: number): UnitRow[] => [
      row({kind: Kind.musketeer, action: UnitAction.fight, ammo}),
    ];
    expect(hear(gunner(3), 0)).toEqual([]);
    expect(hear(gunner(2), 0.05)).toEqual(['musket']);
    expect(hear(gunner(2), 0.1)).toEqual([]);
  });

  it('hears a fall once, and not from one first seen dead', () => {
    const {hear} = setup();
    const dead = row({action: UnitAction.dead});
    expect(hear([row()], 0)).toEqual([]);
    expect(hear([dead], 0.05)).toEqual(['fall']);
    expect(hear([dead], 0.1)).toEqual([]);
    expect(hear([dead, {...dead, id: 2}], 0.15)).toEqual([]);
  });
});
