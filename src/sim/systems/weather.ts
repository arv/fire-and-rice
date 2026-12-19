/**
 * Rain days and typhoons (hand-off section 9). Both belong to summer. A
 * summer is cut into days, each rainy or not. Its typhoons, one or two, are
 * placed as it begins, each announced a while ahead; as one arrives it takes
 * a share of the crop of every paddy growing under it.
 */
import type {Rng} from '../../shared/rng.ts';
import {
  RAIN_CHANCE,
  RAIN_DAY_TICKS,
  seasonAt,
  SEASON_TICKS,
  TYPHOON_RADIUS,
  TYPHOON_STORM_TICKS,
  TYPHOON_WARNING_TICKS,
} from '../defs/seasons.ts';
import {EVERYONE} from '../events.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import {playMin} from '../map.ts';
import {bool, int, list, record, type Infer} from '../schema.ts';
import {emit, type World} from '../world.ts';
import {strikeFields} from './productionPaddy.ts';
import {defineSlice, getSlice, type System} from './system.ts';
import {typhoonsPerSummer} from './variety.ts';

/** The weather every seat sees. */
export interface Weather {
  /** A rain day: musket volleys mostly miss (task 2D). */
  rain: boolean;
  /** The typhoon announced or raging, or null. */
  typhoon: Typhoon | null;
}

export interface Typhoon {
  /** The tile at its middle. */
  x: number;
  y: number;
  radius: number;
  /** When it arrives. */
  atTick: number;
  /** It has arrived. (Said outright, so that its arrival is news to a
   * screen even where nothing else changes.) */
  raging: boolean;
}

const TYPHOON = record({
  /** The tile at its middle. */
  x: int(0),
  y: int(0),
  atTick: int(0),
});

const WEATHER = record({
  rain: bool(),
  /** This summer's typhoons still to come or raging, soonest first. */
  typhoons: list(TYPHOON),
});

export const weatherSlice = defineSlice(
  'weather',
  WEATHER,
  (): Infer<typeof WEATHER> => ({rain: false, typhoons: []}),
);

/** Place this summer's typhoons, each in its own part of the season, so
 * that two never overlap and each can be announced in full. */
function forecast(world: World, rng: Rng): void {
  const {min, max} = typhoonsPerSummer(world);
  const count = min + rng.int(max - min + 1);
  const span = SEASON_TICKS - TYPHOON_WARNING_TICKS - TYPHOON_STORM_TICKS;
  const part = Math.floor(span / count);
  const {map} = world;
  const typhoons = [];
  for (let i = 0; i < count; i++) {
    // Room is left at the end of each part, so that one storm is over
    // before the next is announced.
    const room = part - TYPHOON_STORM_TICKS - TYPHOON_WARNING_TICKS;
    const at = rng.int(Math.max(1, room));
    typhoons.push({
      x: playMin(map) + rng.int(map.play),
      y: playMin(map) + rng.int(map.play),
      atTick: world.tick + TYPHOON_WARNING_TICKS + i * part + at,
    });
  }
  getSlice(world, weatherSlice).typhoons = typhoons;
}

export function weatherOf(world: World): Weather {
  const {rain, typhoons} = getSlice(world, weatherSlice);
  const next = typhoons[0];
  const announced = next && world.tick >= next.atTick - TYPHOON_WARNING_TICKS;
  return {
    rain,
    typhoon: announced
      ? {...next, radius: TYPHOON_RADIUS, raging: world.tick >= next.atTick}
      : null,
  };
}

function tickWeather(world: World, rng: Rng): void {
  const weather = getSlice(world, weatherSlice);
  if (seasonAt(world.tick) !== Season.summer) {
    weather.rain = false;
    weather.typhoons = [];
    return;
  }
  const intoSummer = world.tick % SEASON_TICKS;
  if (intoSummer === 0) forecast(world, rng);
  if (intoSummer % RAIN_DAY_TICKS === 0) {
    weather.rain = rng.next() < RAIN_CHANCE;
  }
  const storm = weather.typhoons[0];
  if (!storm) return;
  if (world.tick === storm.atTick - TYPHOON_WARNING_TICKS) {
    emit(world, {
      kind: Event.typhoonWarning,
      playerId: EVERYONE,
      x: storm.x,
      y: storm.y,
      radius: TYPHOON_RADIUS,
      atTick: storm.atTick,
    });
  }
  if (world.tick === storm.atTick) {
    strikeFields(world, storm.x + 0.5, storm.y + 0.5, TYPHOON_RADIUS);
  }
  if (world.tick >= storm.atTick + TYPHOON_STORM_TICKS) {
    weather.typhoons.shift();
  }
}

export function weatherSystem(): System {
  return {name: 'weather', slices: [weatherSlice], tick: tickWeather};
}
