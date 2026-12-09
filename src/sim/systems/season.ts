/** The year turning: season news, and the fields with it. */
import {seasonAt, SEASON_TICKS} from '../defs/seasons.ts';
import {EVERYONE} from '../events.ts';
import * as Event from '../ids/eventKindEnum.ts';
import {emit, type World} from '../world.ts';
import {turnFields} from './productionPaddy.ts';
import {clearTea} from './productionTea.ts';
import type {System} from './system.ts';

function tickSeason(world: World): void {
  if (world.tick % SEASON_TICKS !== 0) return;
  const season = seasonAt(world.tick);
  turnFields(world, season);
  clearTea(world);
  // The match opens in spring, which is no news.
  if (world.tick === 0) return;
  emit(world, {kind: Event.seasonChanged, playerId: EVERYONE, season});
}

export function seasonSystem(): System {
  return {name: 'season', tick: tickSeason};
}
