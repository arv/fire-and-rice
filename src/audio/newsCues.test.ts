import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot.ts';
import {EVERYONE, type GameEvent} from '../sim/events.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import {BuildingWatch, newsCue} from './newsCues.ts';

describe('newsCue', () => {
  it('has a sound for every kind of news', () => {
    for (const kind of Object.values(Event)) {
      const event = {kind, playerId: EVERYONE, x: 1, y: 1} as GameEvent;
      expect(newsCue(event, 0), `kind ${kind}`).not.toBeNull();
    }
  });

  it('keeps another seat’s news quiet', () => {
    expect(newsCue({kind: Event.famine, playerId: 1}, 0)).toBeNull();
  });

  it('raises no alarm over what the player pulls down', () => {
    const fallen = {
      kind: Event.buildingDestroyed,
      playerId: 0,
      building: BuildingTypeId.headquarters,
      x: 1,
      y: 1,
    } as const;
    expect(newsCue({...fallen, demolished: true}, 0)).toBeNull();
    expect(newsCue({...fallen, demolished: false}, 0)?.id).toBe('lost');
  });

  it('tells the winner from the rest', () => {
    const over = {
      kind: Event.matchOver,
      playerId: EVERYONE,
      winner: 1,
    } as const;
    expect(newsCue(over, 1)?.id).toBe('victory');
    expect(newsCue(over, 0)?.id).toBe('defeat');
  });
});

describe('BuildingWatch', () => {
  const site = (id: number, owner: number) => ({
    ...previewBuilding(id, BuildingTypeId.headquarters, owner, 4, 4),
    state: BuildingState.site,
  });

  it('reports the seat’s new sites and whatever has gone', () => {
    const old = previewBuilding(1, BuildingTypeId.headquarters, 0, 1, 1);
    const watch = new BuildingWatch(new Map([[1, old]]));
    const after = new Map([
      [2, site(2, 0)],
      // A rival's site coming into sight is not the seat's doing.
      [3, site(3, 1)],
    ]);
    const {placed, gone} = watch.changes(after, 0);
    expect(placed.map(b => b.id)).toEqual([2]);
    expect(gone.map(b => b.id)).toEqual([1]);
    expect(watch.changes(after, 0)).toEqual({placed: [], gone: []});
  });
});
