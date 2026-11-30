import {describe, expect, it} from 'vitest';
import {sanitizeCommand, sanitizeCommands} from './commands.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as K from './ids/commandKindEnum.ts';

describe('the command screen', () => {
  it('passes a good order and drops what it does not know', () => {
    expect(
      sanitizeCommand({
        kind: K.build,
        building: BuildingTypeId.woodcutter,
        x: 30,
        y: 31,
        facing: 0,
        extra: 'no',
      }),
    ).toEqual({
      kind: K.build,
      building: BuildingTypeId.woodcutter,
      x: 30,
      y: 31,
      facing: 0,
    });
    expect(sanitizeCommand({kind: K.surrender})).toEqual({kind: K.surrender});
  });

  it('refuses what is out of shape or range', () => {
    const bad: unknown[] = [
      null,
      'move',
      {},
      {kind: 999},
      {kind: '1'},
      {kind: K.moveUnits, unitIds: [1], x: -1, y: 0, queue: false},
      {kind: K.moveUnits, unitIds: [1.5], x: 1, y: 1, queue: false},
      {kind: K.moveUnits, unitIds: 'all', x: 1, y: 1, queue: false},
      {
        kind: K.moveUnits,
        unitIds: Array.from({length: 5000}, () => 1),
        x: 1,
        y: 1,
        queue: false,
      },
      {kind: K.build, building: 99, x: 1, y: 1, facing: 0},
      {kind: K.setPaused, buildingId: 1, paused: 'yes'},
    ];
    for (const raw of bad) expect(sanitizeCommand(raw)).toBeNull();
  });

  it('screens a batch and caps its length', () => {
    const batch = Array.from({length: 100}, () => ({kind: K.surrender}));
    expect(sanitizeCommands(batch)).toHaveLength(64);
    expect(sanitizeCommands([null, {kind: K.surrender}])).toHaveLength(1);
    expect(sanitizeCommands('x')).toEqual([]);
  });
});
