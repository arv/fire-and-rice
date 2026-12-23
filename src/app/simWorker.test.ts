/**
 * The solo sim worker, driven as the match screen drives it: the worker's own
 * module with a stand-in for its global scope, its messages applied to a
 * WorldMirror, and its clock moved by hand.
 *
 * What is asked of it here is what a seat is told of its rivals' buildings
 * and of the ground: what it has seen, as it last saw it, as in a networked
 * match (server/src/sync.ts). What the sim holds is read out of a save.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {packExplored} from '../account/saveEnvelope.ts';
import * as MainToWorkerKind from '../protocol/mainToWorkerKindEnum.ts';
import type {
  BuildingSnap,
  MainToWorker,
  MapSnapshot,
  StructuralUpdate,
  WorkerToMain,
} from '../protocol/messages.ts';
import {parseReplay, type ReplayData} from '../protocol/replay.ts';
import {snapBuildings, snapMap} from '../protocol/snapshot.ts';
import * as WorkerToMainKind from '../protocol/workerToMainKindEnum.ts';
import {WorldMirror} from '../render/mirror.ts';
import {tileIdx} from '../shared/grid.ts';
import type {SimCommand} from '../sim/commands.ts';
import type {WorldConfig} from '../sim/create.ts';
import {unitDef} from '../sim/defs/units.ts';
import {homeLayoutId, omenId} from '../sim/defs/variety.ts';
import {
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
} from '../sim/footprint.ts';
import * as Admin from '../sim/ids/adminActionEnum.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as K from '../sim/ids/commandKindEnum.ts';
import * as Match from '../sim/ids/matchStateEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import type {BuildingTypeId as BuildingType, Owner} from '../sim/ids/types.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {MIRRORED_GRIDS} from '../sim/map.ts';
import {deserializeWorld} from '../sim/save.ts';
import {seesBuilding, seesSite} from '../sim/systems/sight.ts';
import type {Variety} from '../sim/systems/variety.ts';
import {TICK_MS} from '../sim/tick.ts';
import type {Building, World} from '../sim/world.ts';

/** Three seats that are people, so that nothing moves but what a test
 * orders: the one watching, a rival, and a third to do the rival harm. */
const ME = 0;
const RIVAL = 1;
const THIRD = 2;
const CONFIG: WorldConfig = {
  seed: 7,
  players: [
    {kind: PlayerKind.human},
    {kind: PlayerKind.human},
    {kind: PlayerKind.human},
  ],
  adminEnabled: true,
};

type Ready = Extract<WorkerToMain, {type: typeof WorkerToMainKind.ready}>;
type Saved = Extract<WorkerToMain, {type: typeof WorkerToMainKind.saved}>;
type Init = Extract<MainToWorker, {type: typeof MainToWorkerKind.init}>;

/** A worker, and the mirror a screen would hold of it. */
class Solo {
  static async boot(init: Partial<Init> = {}): Promise<Solo> {
    // A worker is its module: each match gets one of its own.
    vi.resetModules();
    const posted: WorkerToMain[] = [];
    const scope: {
      postMessage(msg: WorkerToMain): void;
      onmessage?: (e: {data: MainToWorker}) => void;
    } = {postMessage: msg => posted.push(msg)};
    vi.stubGlobal('self', scope);
    await import('./simWorker.ts');
    const solo = new Solo(scope.onmessage!, posted);
    // Held still until a test runs it.
    solo.post({type: MainToWorkerKind.setSpeed, speed: 0});
    solo.post({
      type: MainToWorkerKind.init,
      config: CONFIG,
      viewer: ME,
      ...init,
    });
    await vi.waitFor(() => solo.#take());
    solo.post({type: MainToWorkerKind.setSpeed, speed: 1});
    return solo;
  }

  readonly #deliver: (e: {data: MainToWorker}) => void;
  readonly #posted: WorkerToMain[];
  ready!: Ready;
  mirror!: WorldMirror;
  ended = false;
  /** The last frame that answered a `watch`. */
  watched?: StructuralUpdate;
  /** How many frames since the first brought the whole of the ground. */
  wholes = 0;
  /** The home and omens of every frame that told them. */
  told: Variety[] = [];
  saved?: Saved;

  private constructor(
    deliver: (e: {data: MainToWorker}) => void,
    posted: WorkerToMain[],
  ) {
    this.#deliver = deliver;
    this.#posted = posted;
  }

  post(msg: MainToWorker): void {
    this.#deliver({data: msg});
    if (this.mirror) this.#take();
  }

  /** Apply what the worker has posted, as the match screen would. A message
   * crosses to the screen as a copy. */
  #take(): string[] {
    const other: string[] = [];
    for (const msg of this.#posted.splice(0)) {
      if (msg.type === WorkerToMainKind.ready) {
        this.ready = msg;
        this.mirror = new WorldMirror(
          structuredClone(msg.map),
          structuredClone(msg.buildings),
        );
      } else if (msg.type === WorkerToMainKind.structural) {
        const copy = structuredClone(msg);
        this.mirror.apply(copy);
        if (copy.watch) this.watched = copy;
        if (copy.fullMap) this.wholes++;
        if (copy.variety) this.told.push(copy.variety);
      } else if (msg.type === WorkerToMainKind.fatal) {
        throw new Error(msg.message);
      } else if (msg.type === WorkerToMainKind.replayEnded) {
        this.ended = true;
      } else if (msg.type === WorkerToMainKind.saved) {
        this.saved = msg;
      } else if (msg.type === WorkerToMainKind.replayData) {
        other.push(msg.data);
      }
    }
    if (!this.mirror) throw new Error('the worker is not ready');
    return other;
  }

  /** Let the sim run this many ticks at speed 1. */
  run(ticks: number): void {
    vi.advanceTimersByTime(ticks * TICK_MS);
    this.#take();
  }

  order(playerId: Owner, ...cmds: SimCommand[]): void {
    this.post({
      type: MainToWorkerKind.commands,
      commands: cmds.map(cmd => ({playerId, cmd})),
    });
  }

  /** The world as the sim holds it. */
  truth(): World {
    return deserializeWorld(this.save().data);
  }

  /** What a save is made of: the world, and the ground the seat has seen. */
  save(): Saved {
    this.#deliver({data: {type: MainToWorkerKind.requestSave}});
    this.#take();
    return this.saved!;
  }

  replay(): ReplayData {
    this.#deliver({data: {type: MainToWorkerKind.requestReplay}});
    return parseReplay(this.#take()[0]!)!;
  }

  /** The buildings of the mirror that are not this seat's. */
  rivals(seat: Owner = ME): Map<number, BuildingSnap> {
    return new Map(
      [...this.mirror.buildings].filter(([, b]) => b.owner !== seat),
    );
  }
}

function live(world: World): Building[] {
  return [...world.buildings.values()].filter(b => !b.dead);
}

function headquarters(world: World, seat: Owner): Building {
  return live(world).find(
    b => b.owner === seat && b.type === BuildingTypeId.headquarters,
  )!;
}

function seenRivals(world: World, seat: Owner = ME): Building[] {
  return live(world).filter(
    b => b.owner !== seat && seesBuilding(world, seat, b),
  );
}

/** Have a seat build beside its headquarters, on a spot that `where` takes,
 * and give the building back as the sim then holds it. */
function build(
  solo: Solo,
  seat: Owner,
  type: BuildingType,
  where: (x: number, y: number) => boolean = () => true,
): Building {
  const world = solo.truth();
  const hq = headquarters(world, seat);
  const view = {map: world.map, buildings: live(world)};
  for (let r = 2; r <= 9; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const [x, y] = [hq.x + dx, hq.y + dy];
        if (
          Math.max(Math.abs(dx), Math.abs(dy)) !== r ||
          !where(x, y) ||
          placementProblem(view, seat, type, x, y) !== null ||
          !seesSite(world, seat, type, x, y, 0, 0)
        ) {
          continue;
        }
        solo.order(seat, {kind: K.build, building: type, x, y, facing: 0});
        solo.run(1);
        const placed = live(solo.truth()).find(
          b => b.owner === seat && b.type === type && b.x === x && b.y === y,
        );
        if (placed) return placed;
      }
    }
  }
  throw new Error('nowhere to build');
}

/** Put a spearman of the seat's on the tile, and say who he is. */
function scoutAt(solo: Solo, seat: Owner, x: number, y: number): number {
  const before = new Set(solo.truth().units.keys());
  solo.order(seat, {
    kind: K.admin,
    action: Admin.spawnUnit,
    arg: UnitTypeId.ashigaru,
    count: 1,
    x,
    y,
  });
  solo.run(2);
  const scout = [...solo.truth().units.values()].find(u => !before.has(u.id));
  if (!scout) throw new Error('no scout came');
  return scout.id;
}

/** The match every test here starts from. The rival has a woodcutter beside
 * its headquarters; a spearman of ours has stood where he saw both, and has
 * walked home again. */
async function scouted(): Promise<{
  solo: Solo;
  /** Where the scout stood. */
  post: {x: number; y: number};
  woodcutter: Building;
}> {
  const solo = await Solo.boot();
  solo.order(RIVAL, {
    kind: K.admin,
    action: Admin.toggleInstantBuild,
    arg: 0,
    count: 0,
    x: 0,
    y: 0,
  });
  const woodcutter = build(solo, RIVAL, BuildingTypeId.woodcutter);
  solo.run(5);
  const there = footprintCentre(footprintOf(woodcutter));
  const scout = scoutAt(solo, ME, Math.floor(there.x), Math.floor(there.y) + 2);
  const world = solo.truth();
  const {x, y} = world.units.get(scout)!;
  solo.run(5);
  expect(seenRivals(solo.truth()).map(b => b.type)).toEqual(
    expect.arrayContaining([
      BuildingTypeId.headquarters,
      BuildingTypeId.woodcutter,
    ]),
  );
  const home = headquarters(world, ME);
  solo.order(ME, {
    kind: K.moveUnits,
    unitIds: [scout],
    x: home.x,
    y: home.y + 5,
    queue: false,
  });
  for (let i = 0; i < 60 && seenRivals(solo.truth()).length > 0; i++) {
    solo.run(20);
  }
  expect(seenRivals(solo.truth())).toEqual([]);
  return {solo, post: {x, y}, woodcutter};
}

/** Whether the scout, where he stood, saw the whole of a building there. */
function wasInSight(
  post: {x: number; y: number},
  type: BuildingType,
  x: number,
  y: number,
): boolean {
  const sight = unitDef(UnitTypeId.ashigaru).sight;
  let all = true;
  forEachFootprintTile(footprintOf({type, x, y}), (tx, ty) => {
    all &&= Math.hypot(tx + 0.5 - post.x, ty + 0.5 - post.y) <= sight - 1;
  });
  return all;
}

function byId(buildings: BuildingSnap[]): Map<number, BuildingSnap> {
  return new Map(buildings.map(b => [b.id, b]));
}

/** The mirror's ground against the sim's, grid by grid. */
function expectGround(solo: Solo, ground: MapSnapshot): void {
  for (const grid of MIRRORED_GRIDS) {
    expect(solo.mirror.map[grid], grid).toEqual(ground[grid]);
  }
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setInterval', 'clearInterval', 'performance'],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what the solo sim tells a seat of its rivals', () => {
  it('tells a new match of no building its seat has not seen', async () => {
    const solo = await Solo.boot();
    const world = solo.truth();
    const theirs = headquarters(world, RIVAL);
    // The sim holds it; the seat has not seen it.
    expect(theirs).toBeDefined();
    expect(seesBuilding(world, ME, theirs)).toBe(false);
    expect(solo.ready.buildings.filter(b => b.owner !== ME)).toEqual([]);
    expect(
      solo.ready.map.buildingAt[tileIdx(theirs.x, theirs.y, world.map.size)],
    ).toBe(-1);
    // Nor does a minute of play tell of it.
    solo.run(1200);
    expect([...solo.rivals().keys()]).toEqual([]);
    // Its own it knows as they are.
    expect(solo.mirror.buildings.get(headquarters(world, ME).id)).toEqual(
      snapBuildings(solo.truth()).find(b => b.owner === ME),
    );
  });

  it('shows a building in sight as it is', async () => {
    const solo = await Solo.boot();
    const world = solo.truth();
    const theirs = headquarters(world, RIVAL);
    scoutAt(solo, ME, theirs.x - 2, theirs.y + 1);
    solo.run(5);
    const now = solo.truth();
    expect(seesBuilding(now, ME, theirs)).toBe(true);
    const shown = solo.rivals().get(theirs.id);
    expect(shown).toMatchObject({
      id: theirs.id,
      owner: RIVAL,
      type: BuildingTypeId.headquarters,
      state: BuildingState.built,
      hp: theirs.hp,
    });
    expect(
      solo.mirror.map.buildingAt[tileIdx(theirs.x, theirs.y, now.map.size)],
    ).toBe(theirs.id);
  });

  it('keeps a building out of sight as the seat last saw it', async () => {
    const {solo, post, woodcutter} = await scouted();
    const before = solo.truth();
    const theirs = headquarters(before, RIVAL);
    const remembered = structuredClone(solo.rivals());
    expect
      .soft(new Set(remembered.keys()))
      .toEqual(new Set([theirs.id, woodcutter.id]));
    const groundBefore = structuredClone(solo.mirror.map);

    // With nobody looking: a site goes up on ground the scout saw, the
    // woodcutter comes down, and the headquarters' walls are struck.
    solo.order(RIVAL, {
      kind: K.admin,
      action: Admin.toggleInstantBuild,
      arg: 0,
      count: 0,
      x: 0,
      y: 0,
    });
    const site = build(solo, RIVAL, BuildingTypeId.charcoalKiln, (x, y) =>
      wasInSight(post, BuildingTypeId.charcoalKiln, x, y),
    );
    solo.order(RIVAL, {kind: K.demolish, buildingId: woodcutter.id});
    solo.order(THIRD, {
      kind: K.admin,
      action: Admin.spawnUnit,
      arg: UnitTypeId.samurai,
      count: 4,
      x: theirs.x - 2,
      y: theirs.y - 2,
    });
    solo.run(2);
    const raiders = [...solo.truth().units.values()]
      .filter(u => u.owner === THIRD && u.kind === UnitTypeId.samurai)
      .map(u => u.id);
    solo.order(THIRD, {
      kind: K.attackTarget,
      unitIds: raiders,
      targetId: theirs.id,
    });
    let now = solo.truth();
    for (let i = 0; i < 40 && headquarters(now, RIVAL).hp === theirs.hp; i++) {
      solo.run(5);
      now = solo.truth();
    }

    // What the sim holds has moved on, all of it out of the seat's sight.
    expect(seenRivals(now)).toEqual([]);
    expect(now.outcome.state).not.toBe(Match.over);
    expect(now.players[RIVAL]!.alive).toBe(true);
    expect(headquarters(now, RIVAL).hp).toBeLessThan(theirs.hp);
    expect(live(now).some(b => b.id === woodcutter.id)).toBe(false);
    expect(live(now).some(b => b.id === site.id)).toBe(true);
    expect(now.map.buildingAt[tileIdx(site.x, site.y, now.map.size)]).toBe(
      site.id,
    );

    // What the seat is shown has not: the walls as they were, the woodcutter
    // still standing, no site.
    const shown = solo.rivals();
    expect.soft(shown.get(theirs.id)?.hp).toBe(theirs.hp);
    expect.soft(shown.has(woodcutter.id)).toBe(true);
    expect.soft(shown.has(site.id)).toBe(false);
    expect.soft(shown).toEqual(remembered);
    expectGround(solo, groundBefore);
  });

  it('shows what has become of it when the seat looks again', async () => {
    const {solo, post, woodcutter} = await scouted();
    solo.order(RIVAL, {kind: K.demolish, buildingId: woodcutter.id});
    const kiln = build(solo, RIVAL, BuildingTypeId.charcoalKiln, (x, y) =>
      wasInSight(post, BuildingTypeId.charcoalKiln, x, y),
    );
    solo.run(5);
    expect(solo.rivals().has(woodcutter.id)).toBe(true);
    expect(solo.rivals().has(kiln.id)).toBe(false);

    scoutAt(solo, ME, Math.floor(post.x), Math.floor(post.y));
    solo.run(5);
    const now = solo.truth();
    const inSight = seenRivals(now).map(b => b.id);
    expect(inSight).toContain(kiln.id);
    expect(solo.rivals().has(woodcutter.id)).toBe(false);
    for (const b of snapBuildings(now)) {
      if (inSight.includes(b.id)) {
        expect(solo.rivals().get(b.id)).toMatchObject({
          id: b.id,
          type: b.type,
          state: b.state,
          hp: b.hp,
          outputs: b.outputs,
        });
      }
    }
    const {size} = now.map;
    expect(solo.mirror.map.buildingAt[tileIdx(kiln.x, kiln.y, size)]).toBe(
      kiln.id,
    );
    expect(
      solo.mirror.map.buildingAt[tileIdx(woodcutter.x, woodcutter.y, size)],
    ).toBe(-1);
  });

  it('shows everything to a seat that is out of the match', async () => {
    const {solo} = await scouted();
    solo.order(ME, {kind: K.surrender});
    solo.run(10);
    const now = solo.truth();
    expect(now.players[ME]!.alive).toBe(false);
    expect(new Set(solo.mirror.buildings.keys())).toEqual(
      new Set(live(now).map(b => b.id)),
    );
    expectGround(solo, snapMap(now));
  });

  it('lifts the fog by the ground that is news, as a server does', async () => {
    const {solo} = await scouted();
    solo.order(ME, {kind: K.surrender});
    solo.run(10);
    const now = solo.truth();
    expect(now.players[ME]!.alive).toBe(false);
    // The whole of the ground is a new picture to the screen: what came down
    // in that frame would be neither heard nor let down.
    expect(solo.wholes).toBe(0);
    expectGround(solo, snapMap(now));
  });

  it('shows the ground where its own building came down far from its people', async () => {
    const solo = await Solo.boot();
    solo.order(ME, {
      kind: K.admin,
      action: Admin.toggleInstantBuild,
      arg: 0,
      count: 0,
      x: 0,
      y: 0,
    });
    // An outpost by the rival's village, raised under a scout's eyes.
    const theirs = headquarters(solo.truth(), RIVAL);
    const scout = scoutAt(solo, ME, theirs.x - 2, theirs.y + 6);
    const world = solo.truth();
    const from = world.units.get(scout)!;
    const type = BuildingTypeId.woodcutter;
    const view = {map: world.map, buildings: live(world)};
    let outpost: Building | undefined;
    for (let r = 1; r <= 6 && !outpost; r++) {
      for (let dy = -r; dy <= r && !outpost; dy++) {
        for (let dx = -r; dx <= r && !outpost; dx++) {
          const [x, y] = [Math.floor(from.x) + dx, Math.floor(from.y) + dy];
          if (
            placementProblem(view, ME, type, x, y) !== null ||
            !seesSite(world, ME, type, x, y, 0, 0)
          ) {
            continue;
          }
          solo.order(ME, {kind: K.build, building: type, x, y, facing: 0});
          solo.run(1);
          outpost = live(solo.truth()).find(
            b => b.owner === ME && b.type === type && b.x === x && b.y === y,
          );
        }
      }
    }
    if (!outpost) throw new Error('nowhere for an outpost');
    const {size} = world.map;
    const tiles: number[] = [];
    forEachFootprintTile(footprintOf(outpost), (x, y) => {
      tiles.push(tileIdx(x, y, size));
    });
    solo.run(5);
    for (const idx of tiles) {
      expect(solo.mirror.map.buildingAt[idx]).toBe(outpost.id);
    }

    // The scout goes home: the outpost alone now watches its own ground.
    const home = headquarters(world, ME);
    solo.order(ME, {
      kind: K.moveUnits,
      unitIds: [scout],
      x: home.x,
      y: home.y + 5,
      queue: false,
    });
    const centre = footprintCentre(footprintOf(outpost));
    const watched = (): boolean =>
      [...solo.truth().units.values()].some(
        u =>
          u.owner === ME &&
          u.deadTick < 0 &&
          Math.hypot(u.x - centre.x, u.y - centre.y) <=
            unitDef(u.kind).sight + 3,
      );
    for (let i = 0; i < 60 && watched(); i++) solo.run(20);
    expect(watched()).toBe(false);

    solo.order(ME, {kind: K.demolish, buildingId: outpost.id});
    solo.run(5);
    const now = solo.truth();
    expect(live(now).some(b => b.id === outpost.id)).toBe(false);
    expect(solo.mirror.buildings.has(outpost.id)).toBe(false);
    // The seat was looking at it when it fell: its ground is free again.
    for (const idx of tiles) {
      expect(now.map.buildingAt[idx]).toBe(-1);
      expect(solo.mirror.map.buildingAt[idx]).toBe(-1);
      expect(solo.mirror.map.blocked[idx]).toBe(now.map.blocked[idx]);
    }
  });

  it('shows a match being played as no seat but its own', async () => {
    const {solo} = await scouted();
    const before = structuredClone(solo.rivals());
    solo.post({type: MainToWorkerKind.watch, seat: RIVAL, fog: true});
    solo.post({type: MainToWorkerKind.watch, seat: ME, fog: false});
    solo.run(5);
    expect(solo.watched).toBeUndefined();
    expect(solo.rivals()).toEqual(before);
  });
});

describe('what a seat is shown of a match taken up from a save', () => {
  it('shows the ground it had explored as it stands, and then remembers', async () => {
    const {solo, post, woodcutter} = await scouted();
    // Out of sight before the save: the woodcutter comes down.
    solo.order(RIVAL, {kind: K.demolish, buildingId: woodcutter.id});
    solo.run(5);
    expect(solo.rivals().has(woodcutter.id)).toBe(true);
    const saved = solo.save();
    const world = deserializeWorld(saved.data);
    const theirs = headquarters(world, RIVAL);
    const far = headquarters(world, THIRD);
    const {size} = world.map;
    // The save is told where the seat has looked by the sim, which knows.
    const {explored} = saved;
    expect(explored[tileIdx(theirs.x, theirs.y, size)]).toBe(1);
    expect(explored[tileIdx(woodcutter.x, woodcutter.y, size)]).toBe(1);
    expect(explored[tileIdx(far.x, far.y, size)]).toBe(0);

    const again = await Solo.boot({
      loadData: saved.data,
      explored: packExplored(explored),
    });
    // No memory was saved: what stands on explored ground is what is known.
    expect([...again.rivals().keys()]).toEqual([theirs.id]);
    expect(again.ready.explored![tileIdx(theirs.x, theirs.y, size)]).toBe(1);
    expect(again.mirror.map.buildingAt[tileIdx(theirs.x, theirs.y, size)]).toBe(
      theirs.id,
    );
    expect(again.mirror.map.buildingAt[tileIdx(far.x, far.y, size)]).toBe(-1);

    // From there on it is remembered as any other.
    const remembered = structuredClone(again.rivals());
    const site = build(again, RIVAL, BuildingTypeId.charcoalKiln, (x, y) =>
      wasInSight(post, BuildingTypeId.charcoalKiln, x, y),
    );
    again.run(20);
    expect(live(again.truth()).some(b => b.id === site.id)).toBe(true);
    expect(again.rivals()).toEqual(remembered);
  });
});

describe('what a replay tells of the seat it is watched as', () => {
  it('tells what the match told its player', async () => {
    const {solo, woodcutter} = await scouted();
    solo.order(RIVAL, {kind: K.demolish, buildingId: woodcutter.id});
    solo.run(20);
    const log = solo.replay();
    const told = structuredClone(solo.rivals());
    const ground = structuredClone(solo.mirror.map);
    expect(told.has(woodcutter.id)).toBe(true);

    const again = await Solo.boot({replay: log});
    expect(again.ready.buildings.filter(b => b.owner !== ME)).toEqual([]);
    again.post({type: MainToWorkerKind.setSpeed, speed: 20});
    for (let i = 0; i < 200 && !again.ended; i++) again.run(1);
    expect(again.ended).toBe(true);
    expect(again.rivals()).toEqual(told);
    expectGround(again, ground);
  });

  it('is watched as another seat, and with no fog', async () => {
    const {solo, woodcutter} = await scouted();
    solo.order(RIVAL, {kind: K.demolish, buildingId: woodcutter.id});
    solo.run(20);
    const mine = structuredClone(solo.mirror.buildings);
    const ground = structuredClone(solo.mirror.map);

    const again = await Solo.boot({replay: solo.replay()});
    again.post({type: MainToWorkerKind.setSpeed, speed: 20});
    for (let i = 0; i < 200 && !again.ended; i++) again.run(1);
    const now = again.truth();
    const {size} = now.map;
    const [home, theirs] = [headquarters(now, ME), headquarters(now, RIVAL)];
    expect(again.mirror.buildings).toEqual(mine);

    // As the rival: its own village as it is, and of ours what it has seen,
    // which is the scout's visit and no building.
    again.post({type: MainToWorkerKind.watch, seat: RIVAL, fog: true});
    expect(again.watched?.watch).toEqual({seat: RIVAL, fog: true});
    expect(again.mirror.buildings).toEqual(
      byId(snapBuildings(now).filter(b => b.owner === RIVAL)),
    );
    expect(again.mirror.buildings.has(woodcutter.id)).toBe(false);
    expect(again.mirror.map.buildingAt[tileIdx(home.x, home.y, size)]).toBe(-1);
    const explored = again.watched!.explored!;
    expect(explored[tileIdx(theirs.x, theirs.y, size)]).toBe(1);
    expect(explored[tileIdx(home.x, home.y, size)]).toBe(0);

    // With no fog: all there is, and no explored ground to draw it by.
    again.post({type: MainToWorkerKind.watch, seat: RIVAL, fog: false});
    expect(again.watched?.watch).toEqual({seat: RIVAL, fog: false});
    expect(again.watched?.explored).toBeUndefined();
    expect(again.mirror.buildings).toEqual(byId(snapBuildings(now)));
    expectGround(again, snapMap(now));

    // And back: what was shown in between has taught the seat nothing.
    again.post({type: MainToWorkerKind.watch, seat: ME, fog: true});
    expect(again.watched?.watch).toEqual({seat: ME, fog: true});
    expect(again.mirror.buildings).toEqual(mine);
    expectGround(again, ground);
  });

  it('is asked of the seat or of the fog alone, and keeps the other as last asked', async () => {
    const {solo} = await scouted();
    const again = await Solo.boot({replay: solo.replay()});
    again.post({type: MainToWorkerKind.setSpeed, speed: 20});
    for (let i = 0; i < 200 && !again.ended; i++) again.run(1);
    const now = again.truth();
    // What the seat is shown where the replay stands, asked in full.
    again.post({type: MainToWorkerKind.watch, seat: ME, fog: true});
    const mine = structuredClone(again.mirror.buildings);
    const ground = structuredClone(again.mirror.map);
    const wholes = again.wholes;

    // One upon the other, before the screen has taken an answer: the second
    // is of the seat the first asked for, not of the one the screen shows.
    again.post({type: MainToWorkerKind.watch, seat: RIVAL});
    again.post({type: MainToWorkerKind.watch, fog: false});
    expect(again.wholes).toBe(wholes + 2);
    expect(again.watched?.watch).toEqual({seat: RIVAL, fog: false});
    expect(again.watched?.explored).toBeUndefined();
    expect(again.mirror.buildings).toEqual(byId(snapBuildings(now)));
    expectGround(again, snapMap(now));

    // And the other way about: the seat alone keeps the fog off.
    again.post({type: MainToWorkerKind.watch, seat: ME});
    expect(again.watched?.watch).toEqual({seat: ME, fog: false});
    expect(again.mirror.buildings).toEqual(byId(snapBuildings(now)));
    again.post({type: MainToWorkerKind.watch, fog: true});
    expect(again.wholes).toBe(wholes + 4);
    expect(again.watched?.watch).toEqual({seat: ME, fog: true});
    expect(again.watched?.explored).toBeDefined();
    expect(again.mirror.buildings).toEqual(mine);
    expectGround(again, ground);
  });

  it('answers with the whole of it when asked for the seat it shows', async () => {
    const {solo} = await scouted();
    const again = await Solo.boot({replay: solo.replay()});
    again.post({type: MainToWorkerKind.setSpeed, speed: 20});
    for (let i = 0; i < 200 && !again.ended; i++) again.run(1);
    const theirs = headquarters(again.truth(), RIVAL);
    const at = tileIdx(theirs.x, theirs.y, again.mirror.map.size);

    // The screen starts the seat's fog over at every answer (Fog.watch), so
    // each one must say again what the seat has explored.
    let last: StructuralUpdate | undefined;
    for (const seat of [RIVAL, RIVAL, ME, ME]) {
      again.post({type: MainToWorkerKind.watch, seat, fog: true});
      const answer = again.watched;
      expect(answer).not.toBe(last);
      last = answer;
      expect(answer?.watch).toEqual({seat, fog: true});
      expect(answer?.fullMap).toBeDefined();
      expect(answer?.explored?.[at]).toBe(1);
    }
  });
});

describe('what a seat is told of the years ahead', () => {
  const config: WorldConfig = {...CONFIG, home: 'marsh', omens: ['storms']};
  const marsh: Variety = {
    home: homeLayoutId('marsh')!,
    omens: [omenId('storms')!],
  };

  it('is told the home ground and the omens once, with the first frame', async () => {
    const solo = await Solo.boot({config});
    solo.run(40);
    expect(solo.told).toEqual([marsh]);
  });

  it('is told the classic valley under no omen too', async () => {
    const solo = await Solo.boot();
    solo.run(40);
    expect(solo.told).toEqual([{home: 0, omens: []}]);
  });

  it('is told them again by a save, and by a replay', async () => {
    const solo = await Solo.boot({config});
    solo.run(10);
    // Both asked of it before another worker takes the stand-in scope.
    const saved = solo.save();
    const log = solo.replay();
    expect(log.config).toMatchObject({home: 'marsh', omens: ['storms']});
    const loaded = await Solo.boot({loadData: saved.data});
    loaded.run(10);
    expect(loaded.told).toEqual([marsh]);
    const watched = await Solo.boot({replay: log});
    watched.run(10);
    expect(watched.told).toEqual([marsh]);
  });
});
