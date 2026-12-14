/**
 * The notices (hand-off section 13): which of the sim's news a seat is told
 * of in a card it can click to go there, and what each card says.
 */
import {createSignal} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {goodDef, NO_GOOD} from '../sim/defs/goods';
import {seasonAt, SEASON_TICKS, YEAR_TICKS} from '../sim/defs/seasons';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {EVERYONE, type GameEvent} from '../sim/events';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import * as Season from '../sim/ids/seasonIdEnum.ts';
import type {EntityId, GoodId, Owner} from '../sim/ids/types';
import {statusLine} from './buildingView';
import type {GlyphName} from './icons';
import {storyLine} from './story/crow';

export interface Spot {
  x: number;
  y: number;
  /** The building to select there. */
  buildingId?: EntityId;
}

export interface Alert {
  /** News of the same thing takes the card that is up. */
  key: string;
  /** 'danger' is an enemy's or the weather's doing. 'story' is somebody
   * in a mission's story speaking. */
  tone: 'danger' | 'warn' | 'good' | 'story';
  glyph: GlyphName;
  title: string;
  text: string;
  /** Where a click leads, if anywhere. */
  at: Spot | undefined;
}

export interface AlertContext {
  viewer: Owner;
  /** The building as the screen has it now. */
  buildingOf(id: EntityId): BuildingSnap | undefined;
  /** Where news with no place of its own leads: the headquarters. */
  home: Spot | undefined;
  tick: number;
  /** The mission being played, whose story a line belongs to. */
  missionKey?: string | undefined;
}

/** The card for one piece of news, or null for news with none. */
export function alertFor(
  event: GameEvent,
  context: AlertContext,
): Alert | null {
  if (event.playerId !== EVERYONE && event.playerId !== context.viewer) {
    return null;
  }
  const named = (id: EntityId): string => {
    const b = context.buildingOf(id);
    return b ? buildingDef(b.type).name : 'A building';
  };
  /** Why it stands idle, in the panel's own words. */
  const why = (id: EntityId, missing: GoodId | 0): string => {
    const b = context.buildingOf(id);
    if (missing !== NO_GOOD) {
      return `No ${goodDef(missing).name.toLowerCase()} for a minute.`;
    }
    return b && b.status !== Status.ok
      ? `${statusLine(b).text}, for a minute.`
      : 'Nothing done for a minute.';
  };
  const {home} = context;
  switch (event.kind) {
    case Event.underAttack:
      return {
        key: 'attack',
        tone: 'danger',
        glyph: 'soldier',
        title: 'Under attack',
        text: 'Enemy soldiers are attacking.',
        at: {x: event.x, y: event.y},
      };
    case Event.buildingDestroyed:
      if (event.demolished) return null;
      return {
        key: `destroyed:${event.x},${event.y}`,
        tone: 'danger',
        glyph: 'demolish',
        title: `${buildingDef(event.building).name} destroyed`,
        text: 'You lost a building.',
        at: {x: event.x, y: event.y},
      };
    case Event.buildingIdle:
      return {
        key: `stuck:${event.buildingId}`,
        tone: 'warn',
        glyph: 'warning',
        title: `${named(event.buildingId)} idle`,
        text: why(event.buildingId, event.missing),
        at: {x: event.x, y: event.y, buildingId: event.buildingId},
      };
    case Event.goodsNotCollected:
      return {
        key: `stuck:${event.buildingId}`,
        tone: 'warn',
        glyph: 'full',
        title: `${named(event.buildingId)}: goods not collected`,
        text: 'Stopped: no carriers are collecting its goods.',
        at: {x: event.x, y: event.y, buildingId: event.buildingId},
      };
    case Event.typhoonWarning: {
      const away = Math.max(
        0,
        Math.round((event.atTick - context.tick) / TICKS_PER_SECOND),
      );
      return {
        key: 'typhoon',
        tone: 'danger',
        glyph: 'typhoon',
        title: 'Typhoon coming',
        text: `Strikes in ${away} s. The minimap shows where.`,
        at: {x: event.x, y: event.y},
      };
    }
    case Event.famine:
      return {
        key: 'famine',
        tone: 'warn',
        glyph: 'food',
        title: 'Famine',
        text: 'Out of rice. No new carriers; stipends go unpaid.',
        at: home,
      };
    case Event.foodSpoiled: {
      const good = goodDef(event.good).name;
      return {
        key: `spoiled:${event.good}`,
        tone: 'warn',
        glyph: 'food',
        title: `${good} rotted`,
        text: `${event.n} ${good.toLowerCase()} went bad at doors before carriers took it.`,
        at: {x: event.x, y: event.y, buildingId: event.buildingId},
      };
    }
    case Event.stipendsUnpaid:
      return {
        key: 'stipends',
        tone: 'warn',
        glyph: 'soldier',
        title: 'Stipends unpaid',
        text: `Soldiers are owed ${event.owed} rice. Until paid they fight weaker, do not heal and gain no ranks from sake.`,
        at: home,
      };
    case Event.harvestTally:
      return {
        key: 'harvest',
        tone: event.rotted > 0 ? 'warn' : 'good',
        glyph: 'autumn',
        title: "The year's rice",
        text: `${event.reaped} reaped, ${event.rotted} rotted. ${event.stored} in store.`,
        at: home,
      };
    case Event.story: {
      const line = storyLine(context.missionKey, event.line);
      return (
        line && {
          key: `story:${event.line}`,
          tone: 'story',
          glyph: 'people',
          title: line.who,
          text: line.text,
          at: undefined,
        }
      );
    }
    case Event.policyAvailable:
      return {
        key: 'policy',
        tone: 'good',
        glyph: 'policy',
        title: 'Policies open',
        text: 'Choose your trade and army policies.',
        at: home,
      };
    default:
      return null;
  }
}

/** How far into spring a seat with no rice paddy is reminded to build one.
 * Paddies placed in the first two thirds of spring were planted in time in
 * computer matches, so a quarter in leaves room to act on it. */
export const PLANTING_REMINDER_AT = Math.round(SEASON_TICKS / 4);

/** Whether the screen's tick, going from `from` to `to`, passes the
 * planting reminder: once a spring, a quarter of the way in. A jump that
 * lands later in that spring (a save loaded) passes it too. */
export function plantingDue(from: number, to: number): boolean {
  if (seasonAt(to) !== Season.spring) return false;
  const remindAt =
    Math.floor(to / YEAR_TICKS) * YEAR_TICKS + PLANTING_REMINDER_AT;
  return from < remindAt && remindAt <= to;
}

/** The card that tells a seat with no rice paddy at `tick` that spring's
 * planting is passing. */
export function plantingAlert(tick: number, home: Spot | undefined): Alert {
  const left = Math.round(
    (SEASON_TICKS - (tick % SEASON_TICKS)) / TICKS_PER_SECOND,
  );
  return {
    key: 'planting',
    tone: 'warn',
    glyph: 'spring',
    title: 'Plant rice this spring',
    text: `Spring ends in ${left} s. A paddy not planted by then waits a year: build one on wet, flat land now.`,
    at: home,
  };
}

/** The most cards up at once. */
export const MAX_ALERTS = 4;

/**
 * A card's place in the column. While the pointer or the keyboard is on
 * the column, a card that goes keeps its place, unseen, so that nothing
 * moves under the hand; once the column is let go, those places fold away
 * and the cards below slide up.
 */
export interface AlertSlot {
  card: Alert;
  gone: boolean;
  /** Gone, and folding away: no card takes this place again. */
  folding: boolean;
  /** In the order they were put up; names the card while it is up. */
  posted: number;
}

/**
 * The column with `next` put up: in the place of a card about the same
 * thing; while the column is held, in the first free place; else at the
 * foot, or in the oldest card's place when the column is full.
 */
export function withAlert(
  slots: readonly AlertSlot[],
  next: Alert,
  held: boolean,
): AlertSlot[] {
  const posted = Math.max(0, ...slots.map(s => s.posted)) + 1;
  const up = slots.flatMap((s, i) => (s.gone ? [] : [i]));
  const same = up.find(i => slots[i]!.card.key === next.key);
  const free = slots.findIndex(s => s.gone && !s.folding);
  const oldest = up.reduce<number | undefined>(
    (best, i) =>
      best === undefined || slots[i]!.posted < slots[best]!.posted ? i : best,
    undefined,
  );
  const at =
    same ??
    (held && free >= 0
      ? free
      : up.length < MAX_ALERTS || oldest === undefined
        ? slots.length
        : oldest);
  const out = [...slots];
  out[at] = {card: next, gone: false, folding: false, posted};
  return out;
}

/** The column with this card gone: kept in place while the column is
 * held, folding away if not. Places at its foot are let go at once: no
 * card is below them. */
export function withoutAlert(
  slots: readonly AlertSlot[],
  posted: number,
  held: boolean,
): AlertSlot[] {
  const out = slots.map(s =>
    s.posted === posted ? {...s, gone: true, folding: !held} : s,
  );
  while (out.at(-1)?.gone) out.pop();
  return out;
}

/** The column let go: every place kept for a gone card folds away. */
export function released(slots: readonly AlertSlot[]): AlertSlot[] {
  return slots.map(s => (s.gone && !s.folding ? {...s, folding: true} : s));
}

/** The column with a place that has folded away taken out. */
export function withoutPlace(
  slots: readonly AlertSlot[],
  posted: number,
): AlertSlot[] {
  return slots.filter(s => s.posted !== posted || !s.folding);
}

export const [alerts, setAlerts] = createSignal<readonly AlertSlot[]>([]);

/** Whether the pointer or the keyboard is on the column. */
const [held, setHeld] = createSignal(false);

export function postAlert(card: Alert): void {
  setAlerts(slots => withAlert(slots, card, held()));
}

/** A card, by when it was put up, goes. */
export function dismissAlert(posted: number): void {
  setAlerts(slots => withoutAlert(slots, posted, held()));
}

export function holdAlerts(on: boolean): void {
  if (on === held()) return;
  setHeld(on);
  if (!on) setAlerts(released);
}

export function foldedAway(posted: number): void {
  setAlerts(slots => withoutPlace(slots, posted));
}
