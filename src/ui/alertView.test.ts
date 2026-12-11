import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot';
import {SEASON_TICKS, YEAR_TICKS} from '../sim/defs/seasons';
import {EVERYONE} from '../sim/events';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import {
  alertFor,
  MAX_ALERTS,
  PLANTING_REMINDER_AT,
  plantingAlert,
  released,
  withAlert,
  withoutAlert,
  withoutPlace,
  type AlertContext,
  type AlertSlot,
} from './alertView';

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

  it('tells what went bad, and leads to the door it went bad at', () => {
    const card = alertFor(
      {
        kind: Event.foodSpoiled,
        playerId: 0,
        good: Good.rice,
        n: 6,
        buildingId: 9,
        x: 3,
        y: 3,
      },
      context,
    )!;
    expect([card.title, card.text, card.tone]).toEqual([
      'Rice rotted',
      '6 rice went bad at doors before carriers took it.',
      'warn',
    ]);
    expect(card.at).toEqual({x: 3, y: 3, buildingId: 9});
    // Rice and fish are news of their own; a rival's is not told.
    const fish = {
      kind: Event.foodSpoiled,
      good: Good.fish,
      n: 1,
      buildingId: 9,
      x: 3,
      y: 3,
    } as const;
    expect(alertFor({...fish, playerId: 0}, context)!.key).not.toBe(card.key);
    expect(alertFor({...fish, playerId: 1}, context)).toBeNull();
  });

  it('tells what the army is owed, and what that costs it', () => {
    const card = alertFor(
      {kind: Event.stipendsUnpaid, playerId: 0, owed: 3},
      context,
    )!;
    expect(card.title).toBe('Stipends unpaid');
    expect(card.text).toBe(
      'Soldiers are owed 3 rice. Until paid they fight weaker, do not heal and gain no ranks.',
    );
    expect(card.at).toEqual(context.home);
    expect(
      alertFor({kind: Event.stipendsUnpaid, playerId: 1, owed: 3}, context),
    ).toBeNull();
  });

  it('tallies the year’s rice, as a warning when some rotted', () => {
    const tally = {kind: Event.harvestTally, playerId: 0, stored: 120} as const;
    const lost = alertFor({...tally, reaped: 48, rotted: 6}, context)!;
    expect(lost.text).toBe('48 reaped, 6 rotted. 120 in store.');
    expect(lost.tone).toBe('warn');
    const kept = alertFor({...tally, reaped: 48, rotted: 0}, context)!;
    expect(kept.tone).toBe('good');
    expect(kept.key).toBe(lost.key);
    expect(
      alertFor({...tally, playerId: 1, reaped: 48, rotted: 6}, context),
    ).toBeNull();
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

  const card = (key: string) => ({
    ...alertFor({kind: Event.famine, playerId: 0}, context)!,
    key,
  });
  /** Cards put up one after another, held or not. */
  const put = (slots: AlertSlot[], keys: string[], held: boolean) =>
    keys.reduce((out, key) => withAlert(out, card(key), held), slots);
  const keys = (slots: AlertSlot[]): string[] =>
    slots.map(s => (s.folding ? '~' : s.gone ? '-' : s.card.key));

  it('keeps one card to a subject, and only so many', () => {
    let slots = put([], ['a', 'b'], false);
    // News of the same thing takes its card's place.
    slots = withAlert(slots, card('a'), false);
    expect(keys(slots)).toEqual(['a', 'b']);
    slots = put(slots, ['n0', 'n1', 'n2', 'n3', 'n4', 'n5'], false);
    expect(slots.length).toBe(MAX_ALERTS);
  });

  it('moves no card under the hand, and slides them up when let go', () => {
    let slots = put([], ['a', 'b', 'c'], false);
    // Held, the first goes: its place stays, the others with it.
    slots = withoutAlert(slots, slots[0]!.posted, true);
    expect(keys(slots)).toEqual(['-', 'b', 'c']);
    // Held, a new card takes the first free place.
    slots = withAlert(slots, card('d'), true);
    expect(keys(slots)).toEqual(['d', 'b', 'c']);
    // A place at the foot is let go at once: nothing is below it.
    slots = withoutAlert(slots, slots[2]!.posted, true);
    expect(keys(slots)).toEqual(['d', 'b']);
    // Let go, a kept place folds away, and no card takes it.
    slots = withoutAlert(slots, slots[0]!.posted, true);
    slots = released(slots);
    expect(keys(slots)).toEqual(['~', 'b']);
    slots = withAlert(slots, card('e'), true);
    expect(keys(slots)).toEqual(['~', 'b', 'e']);
    // Once folded, the place is taken out; the cards below have slid up.
    slots = withoutPlace(slots, slots[0]!.posted);
    expect(keys(slots)).toEqual(['b', 'e']);
    // Not held, a card that goes folds away at once.
    slots = withoutAlert(slots, slots[0]!.posted, false);
    expect(keys(slots)).toEqual(['~', 'e']);
    // A place still folding is no card's to replace when the column is full.
    slots = put(slots, ['f', 'g', 'h', 'i'], false);
    expect(keys(slots)).toEqual(['~', 'i', 'f', 'g', 'h']);
  });

  it('takes out only places that have folded', () => {
    const slots = put([], ['a', 'b'], false);
    expect(withoutPlace(slots, slots[0]!.posted)).toEqual(slots);
  });
});

describe('the planting reminder', () => {
  const home = {x: 4, y: 5};
  const at = PLANTING_REMINDER_AT;
  /** Whether the reminder is up as the tick goes from `from` to `to`. */
  const told = (from: number, to: number, needsPaddy = true): boolean =>
    plantingAlert(from, to, needsPaddy, home) !== null;

  it('comes once a spring, a quarter of the way in', () => {
    expect(at).toBe(SEASON_TICKS / 4);
    expect(told(at - 1, at)).toBe(true);
    expect(told(at - 10, at + 5)).toBe(true);
    expect(told(at - 2, at - 1)).toBe(false);
    expect(told(at, at + 1)).toBe(false);
    expect(told(YEAR_TICKS + at - 1, YEAR_TICKS + at)).toBe(true);
  });

  it('is not for a seat that has a paddy or may not build one', () => {
    expect(told(at - 1, at, false)).toBe(false);
  });

  it('is not told out of spring, even by a jump over spring', () => {
    expect(told(0, SEASON_TICKS + at)).toBe(false);
    expect(told(at - 1, SEASON_TICKS)).toBe(false);
  });

  it('comes on loading a match already past it in spring', () => {
    expect(told(0, YEAR_TICKS + SEASON_TICKS / 2)).toBe(true);
  });

  it('says how long spring has left, and leads home', () => {
    const card = plantingAlert(at - 1, at, true, home)!;
    expect(card.text).toContain('Spring ends in 90 s.');
    expect(card.at).toBe(home);
  });
});
