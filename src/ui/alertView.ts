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

/** The most cards up at once: the oldest makes way. */
export const MAX_ALERTS = 4;

export function withAlert(cards: readonly Alert[], next: Alert): Alert[] {
  return [...cards.filter(c => c.key !== next.key), next].slice(-MAX_ALERTS);
}

export const [alerts, setAlerts] = createSignal<readonly Alert[]>([]);

export function dismissAlert(alert: Alert): void {
  setAlerts(cards => cards.filter(c => c !== alert));
}
