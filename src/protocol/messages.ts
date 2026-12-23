/**
 * What crosses between the main thread and whichever worker stands for the
 * world: the sim worker (single player) or the net worker (multiplayer).
 * Unit positions take the SharedArrayBuffer (sabLayout.ts); everything that
 * changes slowly takes these messages. The server sends the same shapes.
 */
import type {Enum} from '../shared/enum.ts';
import type {WorldConfig} from '../sim/create.ts';
import type {DebugOverlay} from '../sim/debug/overlay.ts';
import type {SmithyTarget} from '../sim/defs/economy.ts';
import type {GoodAmounts} from '../sim/defs/goods.ts';
import type {GameEvent} from '../sim/events.ts';
import type {Facing} from '../sim/footprint.ts';
import type {
  BuildingState,
  BuildingStatus,
  BuildingTypeId,
  ConsumerId,
  CropStage,
  DifficultyId,
  EntityId,
  GoodId,
  MatchState,
  Owner,
  PlayerKind,
  PolicyId,
  TierId,
  UnitTypeId,
  UpgradeId,
} from '../sim/ids/types.ts';
import type {MapView} from '../sim/map.ts';
import type {BuyView} from '../sim/systems/market.ts';
import type {ForgePlan} from '../sim/systems/smithing.ts';
import type {Variety} from '../sim/systems/variety.ts';
import type {Weather} from '../sim/systems/weather.ts';
import type {PlayerCommand} from '../sim/tick.ts';
import type {MapDelta} from '../sim/world.ts';
import * as MainToWorkerKindNs from './mainToWorkerKindEnum.ts';
import * as NetStateNs from './netStateEnum.ts';
import type {StatsUpdate} from './statsFeed.ts';
import * as WorkerToMainKindNs from './workerToMainKindEnum.ts';

export type MainToWorkerKind = Enum<typeof MainToWorkerKindNs>;
export type WorkerToMainKind = Enum<typeof WorkerToMainKindNs>;
export type NetState = Enum<typeof NetStateNs>;

/** The map as the main thread mirrors it. */
export type MapSnapshot = MapView;

/** A building as a seat sees it. Mirrors the sim's observable record
 * (sim/world.ts), with the private counters turned into fractions. */
export interface BuildingSnap {
  id: EntityId;
  type: BuildingTypeId;
  owner: Owner;
  x: number;
  y: number;
  facing: Facing;
  /** The way its door looks, in 256 steps to a turn as a unit's facing is;
   * `facing` is the side nearest it (sim/footprint.ts). */
  angle: number;
  state: BuildingState;
  hp: number;
  maxHp: number;
  paused: boolean;
  priority: boolean;
  /** The tile its work area is centred on, or -1 where it is round the
   * building (and for a rival's). */
  workX: number;
  workY: number;
  /** A quarry's shares of its trips: rock and sulfur vent. */
  mixStone: number;
  mixSulfur: number;
  upgrade: UpgradeId | 0;
  /** Upgrades installed. */
  upgrades: UpgradeId[];
  /** A paddy the scribe has surveyed. */
  surveyed: boolean;
  /** What a market sells. */
  sales: GoodId[];
  /** What a market buys, and why it is not buying (its owner's only). */
  buying: BuyView;
  /** Materials a site or upgrade still waits for. */
  needs: GoodAmounts;
  /** What demolishing it would give back, for its owner. */
  refund: GoodAmounts;
  inputs: GoodAmounts;
  /** Goods stacked beside the door. */
  outputs: GoodAmounts;
  /** At a harbour, waiting for a boat. */
  quay: GoodAmounts;
  stock: GoodAmounts;
  /** Construction, or installing an upgrade, after the last material,
   * 0..1; 1 for a built building with no upgrade going in. */
  build01: number;
  /** The recipe in hand as an index into the def's, or -1. */
  recipe: number;
  /** The production cycle in hand, 0..1; 0 when none is running. */
  progress01: number;
  /** A smithy's good in hand, or the one it would start next
   * (sim/systems/smithing.ts). Neutral for other buildings. */
  forge: ForgePlan;
  /** Share of the last five minutes spent working, 0..1. */
  productivity01: number;
  /** Why it is or is not working: the idle icon. */
  status: BuildingStatus;
  /** The good it is waiting for, or 0. */
  missing: GoodId | 0;
  /** Its worker is assigned. */
  staffed: boolean;
  /** Soldiers inside. */
  garrison: number;
  /** Who they are, for their owner. */
  troops: TroopSnap[];
  /** Soldiers ordered here and not yet armed. */
  training: UnitTypeId[];
  keepGarrisons: boolean;
  /** Warrior-farmer ashigaru who left this building for the autumn harvest
   * and come back in winter. */
  away: number;
  /** A paddy's field, and the loads of rice in it. */
  crop: CropStage;
  cropLoads: number;
  /** The tick the oldest food waiting outside spoils, or -1. */
  spoilTick: number;
}

/** One soldier inside a building, where no unit row shows him. */
export interface TroopSnap {
  kind: UnitTypeId;
  rank: number;
}

/** One seat's standing, for the top bar. */
export interface PlayerSnap {
  id: Owner;
  kind: PlayerKind;
  alive: boolean;
  tier: TierId;
  difficulty: DifficultyId | 0;
  economyPolicy: PolicyId | 0;
  warriorPolicy: PolicyId | 0;
  prestige: number;
  /** The share knocked off each good's market price (own seat only). */
  priceCut: GoodAmounts;
  /** What each good its purchases have made dearer costs now, in hundredths
   * of coin (own seat only). */
  buyPrices: GoodAmounts;
  /** Everything in the seat's stores ({} once eliminated). */
  stock: GoodAmounts;
  population: number;
  populationCap: number;
  /** What the smithies keep in store ([] for a rival). */
  smithy: SmithyTarget[];
  /** Samurai living and ordered, which warrior-farmers have a cap on (0 for
   * a rival). */
  samurai: number;
  /** Rice in store that no carrier is on its way to lift: what recruiting
   * and stipends can spend, and what the top bar shows. */
  freeRice: number;
  /** Whole rice the soldiers' stipends are behind (0 for a rival). */
  stipendOwed: number;
  /** Who gets a contested good first, best first, for the goods this seat
   * has ordered itself ({} for a rival). */
  distribution: Partial<Record<GoodId, ConsumerId[]>>;
  /** The seat this one is a vassal of, or -1. Public. */
  lord: Owner;
  /** The tick it was eliminated, or -1. Public. */
  fallenTick: number;
  /** It was eliminated by surrendering. Public. */
  surrendered: boolean;
  /** The computer seats offering this one their submission ([] for a
   * rival: an offer tells how weak its maker is). */
  offers: Owner[];
}

/** What changed in the buildings a seat knows (buildingFeed.ts). */
export interface BuildingsUpdate {
  /** These are all there are: drop what you held. */
  all: boolean;
  changed: BuildingSnap[];
  /** Buildings where only a bar moved: [id, build01, progress01]. */
  bars: [EntityId, number, number][];
  removed: EntityId[];
}

/** Mirrors `world.outcome` (sim/world.ts). The same for every seat. */
export interface OutcomeSnap {
  state: MatchState;
  /** -1 until somebody has won. */
  winner: Owner;
  /** The match setting: prestige cannot win. */
  conquestOnly: boolean;
  /** The seat whose prestige countdown is running (or won), or -1. */
  countdownBy: Owner;
  /** The tick the countdown ends, or -1. */
  countdownEnd: number;
  /** The match setting: the tick at which the prestige leader wins, or
   * -1. */
  deadline: number;
  /** The deadline is what decided the match. */
  byDeadline: boolean;
}

/** How the worker reaches the relay in a networked match. */
export interface NetInfo {
  relayUrl: string;
  token: string;
  playerId: number;
}

export type NetStatus =
  | {state: NetStateNs.ok; rttMs: number}
  | {state: NetStateNs.disconnected}
  /** The room no longer knows us: stop reconnecting, and say so. */
  | {state: NetStateNs.gone; message: string};

export type MainToWorker =
  | {
      type: MainToWorkerKindNs.init;
      config: WorldConfig;
      /** The seat watching: whose statistics the sim worker sends. */
      viewer: Owner;
      loadData?: string;
      /** With `loadData`: the ground the seat had seen when it was saved,
       * packed as a save packs it. */
      explored?: string;
      net?: NetInfo;
      /** Play back a recorded match: the sim feeds itself from the log and
       * ignores incoming commands. config and loadData are ignored. */
      replay?: import('./replay.ts').ReplayData;
    }
  | {type: MainToWorkerKindNs.commands; commands: PlayerCommand[]}
  | {type: MainToWorkerKindNs.setSpeed; speed: number}
  /** The debug overlay is open: send `debug` rows. */
  | {type: MainToWorkerKindNs.setDebug; enabled: boolean}
  /** A hidden page freezes the single-player sim. */
  | {type: MainToWorkerKindNs.setHidden; hidden: boolean}
  | {type: MainToWorkerKindNs.requestSave}
  /** Single player: answered with `replayData`. */
  | {type: MainToWorkerKindNs.requestReplay}
  /** A replay: show the match as this seat knows it, with its fog or with
   * none; what is left out stays as it was last asked. Answered with a
   * structural frame that says both (`watch`). */
  | {type: MainToWorkerKindNs.watch; seat?: Owner; fog?: boolean}
  /** Multiplayer: one line to every seat, already sanitized. */
  | {type: MainToWorkerKindNs.chat; text: string};

/** Slow state: sent every few ticks, and sooner when there is news. */
/** A mission's checklist as it stands (defs/missions.ts holds the words). */
export interface MissionSnap {
  id: number;
  /** Which objectives have been met; one that has been stays so. */
  done: boolean[];
  /** How far along each is now. */
  progress: {have: number; want: number}[];
}

/** What a boat has aboard or a pack horse on its back, which its unit row
 * cannot say, and who has a horse on the rope: for drawing. */
export interface Cargo {
  /** The boat's or the horse's unit id. */
  id: EntityId;
  goods: GoodAmounts;
  /** The carrier leading a horse, once he has reached it. */
  leader?: EntityId;
  /** The carrier sent to lead a horse, until he has reached it. */
  coming?: EntityId;
}

/** Goods lying on the ground where a building was pulled down (a heap,
 * systems/logisticsHeaps.ts): for drawing. */
export interface HeapSnap {
  id: EntityId;
  owner: Owner;
  /** The tile they lie on. */
  x: number;
  y: number;
  goods: GoodAmounts;
}

export interface StructuralUpdate {
  type: WorkerToMainKindNs.structural;
  tick: number;
  /** Absent = unchanged since the last frame. */
  buildings?: BuildingsUpdate;
  players?: PlayerSnap[];
  mapDeltas: MapDelta[];
  /** The whole map's changing grids, where the deltas do not lead from
   * what the screen holds: a client that reconnected and missed some, or a
   * solo screen that is shown another seat's ground, or all of it. */
  fullMap?: MapSnapshot;
  /** The seat's ever-seen grid, riding the same resync. */
  explored?: Uint8Array;
  /** A replay's answer to `watch`: from this frame, which holds the whole
   * of it, the match is shown as this seat knows it. */
  watch?: {seat: Owner; fog: boolean};
  admin: {enabled: boolean; instantBuild: boolean};
  /** Rain and the typhoon announced or raging. The same for every seat.
   * Absent = unchanged. */
  weather?: Weather;
  /** The match's home layout and omens, which never change: sent with the
   * first frame. Only a solo match or its replay draws them
   * (protocol/gameConfig.ts); the server's matches are the classic valley
   * under no omen and send none. */
  variety?: Variety;
  /** Every loaded boat and every loaded or led pack horse the seat may
   * see. Absent = unchanged. */
  cargo?: Cargo[];
  /** Every heap of goods the seat may see. Absent = unchanged. */
  heaps?: HeapSnap[];
  /** New samples for the statistics screen. */
  stats?: StatsUpdate;
  events: GameEvent[];
  outcome: OutcomeSnap;
  /** The campaign mission this world is, if it is one. */
  mission?: MissionSnap;
  /** What the debug overlay shows, while it is open. */
  debug?: DebugOverlay;
  invariantViolations: string[];
}

export type WorkerToMain =
  | {
      type: WorkerToMainKindNs.ready;
      sab: SharedArrayBuffer;
      map: MapSnapshot;
      buildings: BuildingSnap[];
      /** The seat's ever-seen grid, where it has one. */
      explored?: Uint8Array;
    }
  | StructuralUpdate
  /** A solo save: the world, and the ground the seat it is played as has
   * seen, which the world does not hold. */
  | {type: WorkerToMainKindNs.saved; data: string; explored: Uint8Array}
  | {type: WorkerToMainKindNs.replayData; data: string}
  | {type: WorkerToMainKindNs.replayEnded}
  | {type: WorkerToMainKindNs.netStatus; status: NetStatus}
  | {type: WorkerToMainKindNs.chat; playerId: number; text: string}
  /** The world still ticks but can no longer be described to the HUD. */
  | {type: WorkerToMainKindNs.fatal; message: string}
  | {type: WorkerToMainKindNs.log; message: string};
