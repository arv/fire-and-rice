/**
 * The notices (hand-off section 13): which of the sim's news a seat is told
 * of in a card it can click to go there, and what each card says.
 */
import {createSignal} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {goodDef, NO_GOOD} from '../sim/defs/goods';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {EVERYONE, type GameEvent} from '../sim/events';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as Event from '../sim/ids/eventKindEnum.ts';
import type {EntityId, GoodId, Owner} from '../sim/ids/types';
import {statusLine} from './buildingView';
import type {GlyphName} from './icons';

export interface Spot {
  x: number;
  y: number;
  /** The building to select there. */
  buildingId?: EntityId;
}

export interface Alert {
  /** News of the same thing takes the card that is up. */
  key: string;
  /** 'danger' is an enemy's or the weather's doing. */
  tone: 'danger' | 'warn' | 'good';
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
      return `Waiting a minute for ${goodDef(missing).name.toLowerCase()}.`;
    }
    return b && b.status !== Status.ok
      ? `${statusLine(b).text}, for a minute.`
      : 'It has done nothing for a minute.';
  };
  const {home} = context;
  switch (event.kind) {
    case Event.underAttack:
      return {
        key: 'attack',
        tone: 'danger',
        glyph: 'soldier',
        title: 'Under attack',
        text: 'Your people are being fought.',
        at: {x: event.x, y: event.y},
      };
    case Event.buildingDestroyed:
      if (event.demolished) return null;
      return {
        key: `destroyed:${event.x},${event.y}`,
        tone: 'danger',
        glyph: 'demolish',
        title: `${buildingDef(event.building).name} destroyed`,
        text: 'You have lost a building.',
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
        text: 'It has stopped: its goods fill the doorstep.',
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
        text: `It strikes in ${away} s. The minimap shows where.`,
        at: {x: event.x, y: event.y},
      };
    }
    case Event.famine:
      return {
        key: 'famine',
        tone: 'warn',
        glyph: 'food',
        title: 'Famine',
        text: 'No rice left for the headquarters: no new settlers there.',
        at: home,
      };
    case Event.policyAvailable:
      return {
        key: 'policy',
        tone: 'good',
        glyph: 'policy',
        title: 'Policies available',
        text: 'Your town may now choose its ways.',
        at: home,
      };
    default:
      return null;
  }
}

/** The most cards up at once. */
export const MAX_ALERTS = 4;

/**
 * A card's place in the column. A card that has gone keeps its place,
 * unseen, while any card below it is still up, so that none of them moves;
 * the next card takes the first free place.
 */
export interface AlertSlot {
  card: Alert;
  gone: boolean;
  /** In the order they were put up. */
  posted: number;
}

/** The column with `next` put up: in the place of a card about the same
 * thing, or the first free place, or the oldest card's. */
export function withAlert(
  slots: readonly AlertSlot[],
  next: Alert,
): AlertSlot[] {
  const posted = Math.max(0, ...slots.map(s => s.posted)) + 1;
  const same = slots.findIndex(s => !s.gone && s.card.key === next.key);
  const free = slots.findIndex(s => s.gone);
  const oldest = slots.reduce(
    (best, s, i) => (s.posted < slots[best]!.posted ? i : best),
    0,
  );
  const at =
    same >= 0
      ? same
      : free >= 0
        ? free
        : slots.length < MAX_ALERTS
          ? slots.length
          : oldest;
  const out = [...slots];
  out[at] = {card: next, gone: false, posted};
  return out;
}

/** The column with this card gone. Free places at its foot are let go: no
 * card is below them. */
export function withoutAlert(
  slots: readonly AlertSlot[],
  slot: AlertSlot,
): AlertSlot[] {
  const out = slots.map(s => (s === slot ? {...s, gone: true} : s));
  while (out.at(-1)?.gone) out.pop();
  return out;
}

export const [alerts, setAlerts] = createSignal<readonly AlertSlot[]>([]);

export function dismissAlert(slot: AlertSlot): void {
  setAlerts(slots => withoutAlert(slots, slot));
}
