import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot';
import {EVERYONE} from '../sim/events';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import {alertFor, MAX_ALERTS, withAlert, type AlertContext} from './alertView';

const context: AlertContext = {
  viewer: 0,
  buildingOf: id => previewBuilding(id, BuildingTypeId.woodcutter, 0, 3, 3),
  home: {x: 4, y: 5, buildingId: 1},
  tick: 0,
};

describe('the notices', () => {
  it('tells a seat its own news, and everyone’s', () => {
    const attack = {kind: Event.underAttack, x: 1, y: 2} as const;
    expect(alertFor({...attack, playerId: 1}, context)).toBeNull();
    expect(alertFor({...attack, playerId: 0}, context)!.at).toEqual({
      x: 1,
      y: 2,
    });
    const storm = {
      kind: Event.typhoonWarning,
      playerId: EVERYONE,
      x: 1,
      y: 2,
      radius: 3,
      atTick: 600,
    } as const;
    expect(alertFor(storm, context)!.text).toContain('30 s');
  });

  it('says what an idle building waits for, and leads to it', () => {
    const card = alertFor(
      {
        kind: Event.buildingIdle,
        playerId: 0,
        buildingId: 9,
        missing: Good.axe,
        x: 3,
        y: 3,
      },
      context,
    )!;
    expect(card.title).toBe('Woodcutter idle');
    expect(card.text).toContain('axe');
    expect(card.at!.buildingId).toBe(9);
    const idle = alertFor(
      {
        kind: Event.buildingIdle,
        playerId: 0,
        buildingId: 9,
        missing: 0,
        x: 3,
        y: 3,
      },
      {
        ...context,
        buildingOf: id => ({
          ...context.buildingOf(id)!,
          status: Status.noResource,
        }),
      },
    )!;
    expect(idle.text).toBe('Nothing left to gather, for a minute.');
  });

  it('leads news with no place to the headquarters', () => {
    for (const kind of [Event.famine, Event.policyAvailable] as const) {
      expect(alertFor({kind, playerId: 0}, context)!.at).toEqual(context.home);
    }
  });

  it('leads nowhere once there is no headquarters', () => {
    const card = alertFor(
      {kind: Event.famine, playerId: 0},
      {...context, home: undefined},
    )!;
    expect(card.at).toBeUndefined();
  });

  it('says nothing of a building its owner pulled down', () => {
    const gone = {
      kind: Event.buildingDestroyed,
      playerId: 0,
      building: BuildingTypeId.woodcutter,
      x: 1,
      y: 1,
    } as const;
    expect(alertFor({...gone, demolished: true}, context)).toBeNull();
    expect(alertFor({...gone, demolished: false}, context)!.tone).toBe(
      'danger',
    );
  });

  it('keeps one card to a subject, and only so many', () => {
    const card = (key: string) => ({
      ...alertFor({kind: Event.famine, playerId: 0}, context)!,
      key,
    });
    let cards = [card('a'), card('b')];
    cards = withAlert(cards, card('a'));
    expect(cards.map(c => c.key)).toEqual(['b', 'a']);
    for (let i = 0; i < 9; i++) cards = withAlert(cards, card(`n${i}`));
    expect(cards.length).toBe(MAX_ALERTS);
  });
});
