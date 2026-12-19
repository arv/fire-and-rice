/**
 * A match of computer seats with nobody watching, run as fast as the sim
 * will go, and what happened in it. The tests play short ones; the long
 * evaluation is tools/ai/evaluate.ts.
 */
import {AiSeats, type AiBrain} from '../aiSeats.ts';
import {createWorld} from '../create.ts';
import {buildingDef} from '../defs/buildings.ts';
import {unitDef} from '../defs/units.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingStatus, DifficultyId, Owner} from '../ids/types.ts';
import * as UnitType from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld, type PlayerCommand} from '../tick.ts';
import {isDead, type PlayerState, type World} from '../world.ts';
import {computerBrain} from './brain.ts';

export interface MatchSetup {
  seed: number;
  /** Computer seats, 2 to 4 (1 plays alone). */
  seats: number;
  difficulty?: DifficultyId;
  /** Each seat's own difficulty, in place of `difficulty`. */
  difficulties?: readonly (DifficultyId | undefined)[];
  mapSize?: number;
  /** The home layout and omens (create.ts WorldConfig). */
  home?: string;
  omens?: readonly string[] | 'random';
  /** In place of the computer player, per seat. */
  brainFor?: (player: PlayerState) => AiBrain;
  /** Hears what the computer players say they are doing. */
  note?: (seat: Owner, tick: number, text: string) => void;
}

/** The moments a seat's match is judged by, as ticks. */
export type Milestone =
  | 'firstRecruit'
  | 'firstHarvest'
  | 'tierII'
  | 'firstPigIron'
  | 'firstSpearForged'
  | 'castle'
  | 'firstAttack'
  | 'firstBuildingRazed'
  | 'firstSoldierLost'
  | 'defeated';

export interface SeatRecord {
  milestones: Partial<Record<Milestone, number>>;
  attacks: number;
  retreats: number;
  /** Buildings it lost to the others. */
  lost: number;
  soldiersLost: number;
  /** Rice its soldiers took up in raids, set down in its stores, and
   * dropped where they were killed. */
  riceTaken: number;
  riceHome: number;
  riceDropped: number;
  /** Times its headquarters ran out of rice. */
  famines: number;
  /** Counts of samples by building type name and status, finished buildings
   * only. */
  statuses: Map<string, Map<BuildingStatus, number>>;
}

export interface AiMatch {
  readonly world: World;
  seats: SeatRecord[];
  /** One tick: the brains' orders and the sim's step. Returns the orders. */
  step(): PlayerCommand[];
  run(ticks: number): void;
  /** What a server restart does: the world goes through its save, and the
   * brains are made again with no memory. */
  restore(): void;
}

/** How often statuses are sampled. */
const SAMPLE_TICKS = 100;

export function createMatch(setup: MatchSetup): AiMatch {
  let world = createWorld({
    seed: setup.seed,
    players: Array.from({length: setup.seats}, (_, seat) => {
      const difficulty = setup.difficulties?.[seat] ?? setup.difficulty;
      return {kind: PlayerKind.ai, ...(difficulty ? {difficulty} : {})};
    }),
    ...(setup.mapSize ? {mapSize: setup.mapSize} : {}),
    ...(setup.home ? {home: setup.home} : {}),
    ...(setup.omens ? {omens: setup.omens} : {}),
    adminEnabled: false,
  });
  const seats: SeatRecord[] = world.players.map(() => ({
    milestones: {},
    attacks: 0,
    retreats: 0,
    lost: 0,
    soldiersLost: 0,
    riceTaken: 0,
    riceHome: 0,
    riceDropped: 0,
    famines: 0,
    statuses: new Map(),
  }));
  const reach = (seat: Owner, what: Milestone): void => {
    seats[seat]!.milestones[what] ??= world.tick;
  };
  const brainFor =
    setup.brainFor ??
    ((player: PlayerState) =>
      computerBrain(player, {
        note: (tick, text) => {
          if (text.startsWith('attack ')) {
            seats[player.id]!.attacks++;
            reach(player.id, 'firstAttack');
          } else if (text.startsWith('retreat ')) {
            seats[player.id]!.retreats++;
          }
          setup.note?.(player.id, tick, text);
        },
      }));
  let ai = new AiSeats(world, brainFor);
  const firstId = world.nextId;
  const fallen = new Set<number>();
  /** What each soldier had in its hands at the last look. */
  const held = new Map<number, number>();

  const watch = (): void => {
    for (const event of world.pendingEvents) {
      if (event.kind === Event.famine) seats[event.playerId]!.famines++;
      if (event.kind !== Event.buildingDestroyed) continue;
      // What an eliminated seat still had comes down with it, unfought: of
      // that tick only the seat of power it lost counts.
      const out = world.players[event.playerId]?.alive === false;
      if (out && event.building !== B.headquarters) {
        if (event.building !== B.castle) continue;
      }
      const record = seats[event.playerId];
      if (record && ++record.lost > 0) {
        reach(event.playerId, 'firstBuildingRazed');
      }
    }
    for (const u of world.units.values()) {
      if (unitDef(u.kind).soldier) {
        // A soldier carries only what it took in a raid: more is taken, less
        // is set down at home, or dropped where it fell.
        const now = u.carryCount;
        const was = held.get(u.id) ?? 0;
        const record = seats[u.owner]!;
        if (now > was) record.riceTaken += now - was;
        else if (now < was && isDead(u)) record.riceDropped += was - now;
        else if (now < was) record.riceHome += was - now;
        if (now > 0) held.set(u.id, now);
        else held.delete(u.id);
      }
      if (isDead(u)) {
        if (unitDef(u.kind).soldier && !fallen.has(u.id)) {
          fallen.add(u.id);
          seats[u.owner]!.soldiersLost++;
          reach(u.owner, 'firstSoldierLost');
        }
      } else if (u.id >= firstId && u.kind === UnitType.settler) {
        reach(u.owner, 'firstRecruit');
      }
    }
    for (const player of world.players) {
      if (player.tier >= Tier.domain) reach(player.id, 'tierII');
    }
    for (const b of world.buildings.values()) {
      if (b.dead || b.state !== State.built) continue;
      if (b.type === B.ricePaddy && (b.outputs[Good.rice] ?? 0) > 0) {
        reach(b.owner, 'firstHarvest');
      } else if (b.type === B.tatara && (b.outputs[Good.pigIron] ?? 0) > 0) {
        reach(b.owner, 'firstPigIron');
      } else if (b.type === B.smithy && (b.outputs[Good.spear] ?? 0) > 0) {
        reach(b.owner, 'firstSpearForged');
      } else if (b.type === B.castle) {
        reach(b.owner, 'castle');
      }
      if (
        world.tick % SAMPLE_TICKS === 0 &&
        buildingDef(b.type).workers > 0 &&
        // A beaten seat's town stands still: that is no stall.
        seats[b.owner]!.milestones.defeated === undefined
      ) {
        const key = buildingDef(b.type).key;
        const record = seats[b.owner]!;
        let counts = record.statuses.get(key);
        if (!counts) record.statuses.set(key, (counts = new Map()));
        counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
      }
    }
    for (const player of world.players) {
      if (!player.alive) reach(player.id, 'defeated');
    }
    // Nobody reads the outboxes here.
    world.pendingEvents.length = 0;
    world.pendingDeltas.length = 0;
  };

  const step = (): PlayerCommand[] => {
    const commands = ai.decide(world);
    for (const {playerId, cmd} of commands) {
      // What a seat pulls down itself is not a building lost.
      if (cmd.kind === K.demolish) seats[playerId]!.lost--;
    }
    tickWorld(world, commands);
    watch();
    return commands;
  };
  return {
    get world() {
      return world;
    },
    seats,
    step,
    run(ticks) {
      for (let t = 0; t < ticks; t++) step();
    },
    restore() {
      world = deserializeWorld(serializeWorld(world));
      ai = new AiSeats(world, brainFor);
    },
  };
}
