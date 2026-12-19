import {DEFAULT_SEED, MAX_SEATS} from '../protocol/lobby';
import type {WorldConfig} from '../sim/create';
import {difficultyDef, parseDifficultyId} from '../sim/defs/difficulty';
import {missionDef, parseMissionId} from '../sim/defs/missions';
import {DEADLINE_CHOICES} from '../sim/defs/prestige';
import {HOME_LAYOUTS} from '../sim/defs/variety.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import type {DifficultyId} from '../sim/ids/types';
import {screenVariety} from '../sim/systems/variety.ts';

/** What a client needs to boot a game: the world's recipe and which seat it
 * plays. */
export interface GameConfig extends WorldConfig {
  myPlayerId: number;
}

/** The URL that launches a mission; configFromUrl reads it back. A mission
 * is a number in the sim and a word in the address. */
export function missionUrl(id: number, difficulty?: DifficultyId): string {
  const tier = difficulty ? `&difficulty=${difficultyDef(difficulty).key}` : '';
  return `?mission=${missionDef(id)?.key ?? ''}${tier}`;
}

/** What the single-player menu asks for (ui/MenuApp.tsx). */
export interface SoloChoice {
  seed: number;
  /** Computer opponents, after the player's seat. */
  ai: number;
  difficulty?: DifficultyId;
  /** A time limit, one of DEADLINE_CHOICES; none is said by leaving it
   * out. */
  deadlineMinutes?: number;
  /** A home layout's key, or "random"; the valley is said by leaving it
   * out. */
  home?: string;
  /** Omens' keys, or "random"; none is said by leaving them out. */
  omens?: readonly string[] | 'random';
}

/** The URL that launches a single-player match; configFromUrl reads it
 * back. */
export function soloUrl(c: SoloChoice): string {
  const params = new URLSearchParams({seed: String(c.seed), ai: String(c.ai)});
  if (c.ai > 0 && c.difficulty) {
    params.set('difficulty', difficultyDef(c.difficulty).key);
  }
  if (c.ai > 0 && c.deadlineMinutes !== undefined) {
    params.set('deadline', String(c.deadlineMinutes));
  }
  const {home, omens} = screenVariety(c.home, c.omens);
  if (home && home !== HOME_LAYOUTS[0]!.key) params.set('home', home);
  if (omens) params.set('omens', omens === 'random' ? omens : omens.join(','));
  return `?${params.toString()}`;
}

function number(params: URLSearchParams, name: string): number | undefined {
  const raw = params.get(name);
  const n = Number(raw);
  return raw !== null && raw !== '' && Number.isFinite(n) ? n : undefined;
}

export function configFromUrl(search: string): GameConfig {
  // The URL is hand-editable: every value is screened and falls back.
  const params = new URLSearchParams(search);
  const difficulty = parseDifficultyId(params.get('difficulty'));
  const mission = parseMissionId(params.get('mission'));
  if (mission !== undefined) {
    const def = missionDef(mission)!;
    // The mission is the whole recipe; stray ?seed or ?ai lose.
    return {
      seed: def.seed,
      players: def.players.map(p => ({...p})),
      mission,
      ...(def.conquestOnly ? {conquestOnly: true} : {}),
      ...(difficulty ? {difficulty} : {}),
      myPlayerId: 0,
      adminEnabled: true,
    };
  }
  const mapSize = number(params, 'size');
  const deadline = number(params, 'deadline');
  // ?ai=N is N computer opponents (you are seat 0); ?players=N is the dev
  // testbed of N human seats, the others sitting still.
  const ai = Math.max(0, Math.min(MAX_SEATS - 1, number(params, 'ai') ?? 0));
  const seats = Math.max(
    1,
    Math.min(MAX_SEATS, number(params, 'players') ?? 1),
  );
  const players: WorldConfig['players'] =
    ai > 0
      ? [
          {kind: PlayerKind.human},
          ...Array.from({length: Math.floor(ai)}, () => ({
            kind: PlayerKind.ai,
          })),
        ]
      : Array.from({length: Math.floor(seats)}, () => ({
          kind: PlayerKind.human,
        }));
  return {
    seed: number(params, 'seed') ?? DEFAULT_SEED,
    players,
    ...(difficulty ? {difficulty} : {}),
    ...(mapSize !== undefined ? {mapSize} : {}),
    // ?victory=conquest; anything else is conquest and prestige.
    ...(params.get('victory') === 'conquest' ? {conquestOnly: true} : {}),
    // ?home=marsh or random; ?omens=storms,lean or random.
    ...screenVariety(
      params.get('home'),
      params.get('omens') === 'random'
        ? 'random'
        : (params.get('omens')?.split(',') ?? []),
    ),
    // ?deadline=45, one of the offered time limits; anything else is none.
    ...(deadline !== undefined && DEADLINE_CHOICES.includes(deadline)
      ? {deadlineMinutes: deadline}
      : {}),
    myPlayerId: 0,
    adminEnabled: true, // single player keeps the sandbox switches
  };
}
