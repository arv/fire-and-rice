import {describe, expect, it} from 'vitest';
import type {BuildingSnap} from '../protocol/messages';
import {previewBuilding} from '../protocol/snapshot';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types';
import * as U from '../sim/ids/upgradeIdEnum.ts';
import {
  inputLines,
  statusLine,
  upgradeOffers,
  workerLine,
} from './buildingView';

const make = (
  type: BuildingTypeId,
  patch: Partial<BuildingSnap> = {},
): BuildingSnap => ({...previewBuilding(1, type, 0, 0, 0), ...patch});

const standing = {tier: Tier.village, owned: new Set<BuildingTypeId>()};

describe('building panel lines', () => {
  it('marks the inputs a cycle is short of', () => {
    const kiln = make(B.charcoalKiln, {inputs: {[Good.log]: 1}});
    expect(inputLines(kiln)).toEqual([
      {good: Good.log, need: 2, have: 1, missing: true},
    ]);
  });

  it('adds food for heavy work', () => {
    const tatara = make(B.tatara, {
      inputs: {[Good.ironSand]: 2, [Good.charcoal]: 2, [Good.fish]: 1},
    });
    expect(inputLines(tatara).at(-1)).toEqual({
      good: 0,
      need: 1,
      have: 1,
      missing: false,
    });
    expect(inputLines(tatara).every(l => !l.missing)).toBe(true);
  });

  it('names the missing good in the status', () => {
    const kiln = make(B.charcoalKiln, {
      status: Status.noInput,
      missing: Good.log,
    });
    expect(statusLine(kiln)).toEqual({
      text: 'Waiting for input: log',
      good: Good.log,
      tone: 'warn',
    });
    expect(statusLine({...kiln, paused: true}).tone).toBe('idle');
  });

  it('describes the worker and the tool', () => {
    expect(workerLine(make(B.woodcutter, {staffed: true}))).toMatchObject({
      name: 'Woodcutter',
      tool: Good.axe,
      staffed: true,
      toolMissing: false,
    });
    expect(workerLine(make(B.granary))).toBeNull();
    expect(
      workerLine(make(B.woodcutter, {state: BuildingState.site})),
    ).toBeNull();
  });

  it('offers upgrades with what locks them', () => {
    const tower = upgradeOffers(make(B.watchtower), {
      ...standing,
      warriorPolicy: 0,
    });
    expect(tower.map(o => [o.def.id, o.lock])).toEqual([[U.fort, null]]);
    const paddy = upgradeOffers(make(B.ricePaddy), {
      ...standing,
      warriorPolicy: 0,
    });
    expect(paddy.map(o => o.lock)).toEqual(['Needs a fort', 'Needs a fort']);
  });
});
