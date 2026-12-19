/**
 * Plays one match between two builds (or the computer player's own
 * difficulties), and tells what each side did. Run as a worker by
 * buildSearch.ts.
 */
import {isMainThread, parentPort} from 'node:worker_threads';
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {createMatch} from '../../src/sim/ai/match.ts';
import type {AiBrain} from '../../src/sim/aiSeats.ts';
import {aiProfile} from '../../src/sim/defs/ai.ts';
import {PRESTIGE_PER_CASTLE_MINUTE} from '../../src/sim/defs/prestige.ts';
import {minutes, TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import * as B from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as K from '../../src/sim/ids/commandKindEnum.ts';
import * as D from '../../src/sim/ids/difficultyEnum.ts';
import * as Good from '../../src/sim/ids/goodIdEnum.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import * as U from '../../src/sim/ids/unitTypeIdEnum.ts';
import {strengthOf} from '../../src/sim/strength.ts';
import {isDead, type World} from '../../src/sim/world.ts';
import {profileOfBuild, type Build, type Played} from './builds.ts';
import {GunTally} from './guns.ts';
import {stepBack} from './stepBack.ts';

export type Side = Build | 'normal' | 'hard';
export interface Game {
  seed: number;
  mapSize: number;
  minutes: number;
  sides: readonly [Side, Side];
  /** Which seats' musketeers step back between shots (stepBack.ts). */
  stepBack?: readonly [boolean, boolean];
  /** Which seats are given powder and matchlocks from the day their powder
   * mill stands: not the game as it is, but a way to see how muskets fight
   * when there are enough of them. */
  supplied?: readonly [boolean, boolean];
}

/** What a seat that is supplied always has in store. */
const SUPPLY = {powder: 20, matchlocks: 2};

function supply(world: World, owner: number): void {
  const mine = [...world.buildings.values()].filter(
    b => b.owner === owner && !b.dead && b.state === State.built,
  );
  const store = mine.find(b => b.type === B.headquarters);
  if (!store || !mine.some(b => b.type === B.powderMill)) return;
  const {stock} = store;
  stock[Good.gunpowder] = Math.max(stock[Good.gunpowder] ?? 0, SUPPLY.powder);
  stock[Good.matchlock] = Math.max(
    stock[Good.matchlock] ?? 0,
    SUPPLY.matchlocks,
  );
}

/** The computer's own orders, but for the smithy's list: matchlocks first. */
function gunsFirst(brain: AiBrain): AiBrain {
  return {
    playerId: brain.playerId,
    decide: world =>
      brain.decide(world).map(order =>
        order.kind === K.setSmithyPriorities
          ? {
              ...order,
              targets: [
                ...order.targets.filter(t => t.good === Good.matchlock),
                ...order.targets.filter(t => t.good !== Good.matchlock),
              ],
            }
          : order,
      ),
  };
}

export function play(game: Game): [Played, Played] {
  const profiles = game.sides.map(side =>
    side === 'normal' || side === 'hard'
      ? aiProfile(side === 'hard' ? D.hard : D.normal)
      : profileOfBuild(side),
  );
  const firstAttack: (number | undefined)[] = [undefined, undefined];
  const match = createMatch({
    seed: game.seed,
    seats: 2,
    mapSize: game.mapSize,
    difficulties: [D.normal, D.normal],
    brainFor: player => {
      const brain = computerBrain(player, {
        profile: profiles[player.id]!,
        note: (tick, text) => {
          if (text.startsWith('attack ')) {
            firstAttack[player.id] ??= tick / minutes(1);
          }
        },
      });
      const side = game.sides[player.id]!;
      const own =
        typeof side === 'object' && side.switches.gunsFirst
          ? gunsFirst(brain)
          : brain;
      if (!game.stepBack?.[player.id]) return own;
      return {
        playerId: player.id,
        decide: now => [...own.decide(now), ...stepBack(now, player.id)],
      };
    },
  });
  const {world} = match;
  const raised = [
    new Map<number, Set<number>>(),
    new Map<number, Set<number>>(),
  ];
  const guns = new GunTally(2);
  const castleTicks = [0, 0];
  const teaHouse = [false, false];
  while (
    world.tick < minutes(game.minutes) &&
    world.outcome.state !== Match.over
  ) {
    match.step();
    if (world.tick % TICKS_PER_SECOND !== 0) continue;
    guns.sample(world, world.tick);
    for (const seat of [0, 1]) if (game.supplied?.[seat]) supply(world, seat);
    for (const u of world.units.values()) {
      if (u.kind === U.settler) continue;
      const of = raised[u.owner]!;
      let ids = of.get(u.kind);
      if (!ids) of.set(u.kind, (ids = new Set()));
      ids.add(u.id);
    }
    for (const b of world.buildings.values()) {
      if (b.state !== State.built || b.dead) continue;
      if (b.type === B.castle) castleTicks[b.owner]! += TICKS_PER_SECOND;
      else if (b.type === B.teaHouse) teaHouse[b.owner] = true;
    }
  }
  const power = [1, 1];
  for (const u of world.units.values()) {
    if (!isDead(u)) power[u.owner]! += strengthOf(u);
  }
  const over = world.outcome.state === Match.over;
  const {winner} = world.outcome;
  const of = (seat: 0 | 1): Played => {
    const result =
      !over || winner < 0 ? 'open' : winner === seat ? 'won' : 'lost';
    const share = power[seat]! / (power[0]! + power[1]!);
    return {
      result,
      score: result === 'won' ? 1 : result === 'lost' ? 0 : 0.2 + 0.4 * share,
      minutes: world.tick / minutes(1),
      samurai: raised[seat]!.get(U.samurai)?.size ?? 0,
      musketeers: raised[seat]!.get(U.musketeer)?.size ?? 0,
      shots: guns.seats[seat]!.shots,
      ashigaru: raised[seat]!.get(U.ashigaru)?.size ?? 0,
      firstAttack: firstAttack[seat],
      teaHouse: teaHouse[seat]!,
      honours: Math.max(
        0,
        world.players[seat]!.prestige -
          (castleTicks[seat]! / minutes(1)) * PRESTIGE_PER_CASTLE_MINUTE,
      ),
    };
  };
  return [of(0), of(1)];
}

if (!isMainThread) {
  parentPort!.on('message', ({id, game}: {id: number; game: Game}) => {
    parentPort!.postMessage({id, played: play(game)});
  });
}
