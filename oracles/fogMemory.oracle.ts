import {
  differs,
  oracleProperty,
  pass,
  violation,
  type GeneratedHistories,
  type Observation,
  type Verdict,
} from '@tanstack/oracles';
/**
 * This oracle owns what a solo seat is shown of its rivals' buildings under
 * the fog: the walls the view draws, and the building a pointer picks on its
 * walls or its ground, checked at each frame the sim worker shows the seat.
 * It owns the worker's memory for a seat (`src/app/soloWatch.ts`), which is
 * the server's (`src/protocol/seatMemory.ts`).
 *
 * ```ts
 * // a rival's site seen at a fifth built, then out of sight
 * watch.look(world, deltas); watch.show(world) // → still drawn a fifth built, however far it has gone up since
 * // a rival's site laid on ground seen before, never in sight since
 * watch.show(world) // → not drawn, and a pointer on it picks nothing
 * // a rival's building burnt down out of sight
 * watch.show(world) // → still standing, until its ground is in sight again
 * // in sight, the seat's own, or the fog lifted
 * watch.show(world) // → drawn as it is now
 * ```
 *
 * Why does a building drawn on ground the seat has seen not show what the
 * game says it is? In a multiplayer match the server never sends it: each
 * seat is told its rivals' buildings as it last saw them. A solo game runs
 * the sim in a worker beside the view, with the whole world at hand. Ground
 * that is explored but out of sight is the gap between those two: the fog
 * draws it, and whatever stands on it must be the seat's memory, not the
 * world. The worker keeps that memory and shows the view nothing else, so
 * the view draws what it is shown, as it does of a server.
 *
 * Three parts carry the laws. *In sight* is a building with any tile of its
 * ground lit by the seat now. The *memory* is, for each rival building, the
 * building as it stood the last time it was in sight; it is forgotten when
 * its ground is in sight and the building is gone. A *frame* is what the
 * worker shows the seat: it looks at every tick of the world, and shows a
 * frame of what the seat then knows only now and then.
 *
 * Frozen. For every rival building out of sight that the seat has seen, the
 * view draws it, and a pointer picks it, as it stood when last in sight.
 * Unknown. For every rival building that has never been in sight, the view
 * draws nothing of it and picks nothing there, explored ground or not. Gone
 * out of sight. For every rival building lost out of sight, the view draws
 * it until its ground is in sight again, and then nothing. Live. For every
 * building in sight, every one of the seat's own, and every one once the fog
 * has lifted, the view draws it as it is now. The authority is the rule the
 * server keeps for every seat (`src/protocol/seatMemory.ts`): "ground and
 * buildings by *memory*, frozen at last sight: a camp does not walk away,
 * but nor do you watch it being built from across the map"; and "destroyed
 * out of sight, the memory holds until the seat looks again". Decision by
 * Erik Arvidsson (GitHub arv), 2026-12-11: a solo game and a replay keep the
 * same rule.
 *
 * The edge that is easy to get wrong is the tick with no frame: a site that
 * goes up in sight between two frames, and is out of sight at the next, is
 * remembered as it stood at that tick, not as the last frame showed it. A
 * match and its replay, which run at different speeds, would otherwise
 * remember different things.
 *
 * The model reads the history alone: which building stands in each of four
 * plots at each step, and where the seat's scout stands, on one plot or far
 * from all of them, so that what is in sight is never a question of
 * distances. It works out what the seat may know, by plot. The driver keeps
 * a real world to the history, has the real `SoloWatch` look at each step
 * and show a frame at some, and applies each frame to the shell's mirror as
 * the match screen does. `Buildings` draws the mirror with the art stubbed
 * to record it, and a second `Buildings` draws a world that holds exactly
 * what the model says the seat knows: the check compares the two drawings,
 * the two picks on the walls, the two picks on the ground, and the building
 * each ground names (the scenery is drawn by it), so a drawing is never
 * restated here. Order is free: draws are compared as sorted lists.
 *
 * The scout is the only thing that lights ground: a rival's man, or one of
 * the seat's lying dead, on a plot lights nothing. The fog lifts as it does
 * in the game: the match is decided, the seat is out of it, or a replay's
 * watcher turns the fog off; a replay keeps the other seat's memory beside
 * the first.
 *
 * Limits. Only walls and picks are compared: piles, bars, smoke and glow
 * are drawn only in sight, by other code, and of the ground the seat is
 * shown only which building a tile names. Buildings that leave the
 * roster are not let down (`settle` off), so a collapse is not judged. The
 * fog lifts at most once and never closes again, and the seat watched never
 * changes: a replay's switch between seats is not generated. Nor is a match
 * taken up from a save, whose seat is given the ground it had explored and
 * no memory of what stood there. Nothing is judged between two frames, nor
 * in a multiplayer view, which the server tells. The map is flat and empty.
 */
import fc from 'fast-check';
import * as THREE from 'three';
import {SoloWatch} from '../src/app/soloWatch.ts';
import {BuildingFeed} from '../src/protocol/buildingFeed.ts';
import type {BuildingSnap, StructuralUpdate} from '../src/protocol/messages.ts';
import {snapBuilding} from '../src/protocol/snapshot.ts';
import {Buildings} from '../src/render/buildings.ts';
import {Fog} from '../src/render/fog.ts';
import {WorldMirror} from '../src/render/mirror.ts';
import {buildingOn} from '../src/render/picking.ts';
import type {ViewWorld} from '../src/render/viewApi.ts';
import {tileIdx} from '../src/shared/grid.ts';
import {emptyWorld} from '../src/sim/create.ts';
import * as BuildingState from '../src/sim/ids/buildingStateEnum.ts';
import * as Type from '../src/sim/ids/buildingTypeIdEnum.ts';
import * as MatchState from '../src/sim/ids/matchStateEnum.ts';
import * as PlayerKind from '../src/sim/ids/playerKindEnum.ts';
import type {EntityId} from '../src/sim/ids/types.ts';
import * as U from '../src/sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../src/sim/map.ts';
import {
  destroyBuilding,
  killUnit,
  placeBuilding,
  spawnUnit,
  type Building,
  type World,
} from '../src/sim/world.ts';

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

/** What stands on a plot at one step: nothing, a site so far built, or a
 * finished building. `life` tells two buildings on one plot apart: a new one
 * is a new id. */
interface Standing {
  kind: 'none' | 'site' | 'built';
  /** Quarters built, for a site. */
  quarters: number;
  life: number;
}

interface Step {
  /** The plot the scout stands on, or -1 for far from all of them. */
  scout: number;
  /** A plot a rival's man stands on, and one where one of the seat's lies
   * dead, or -1: neither lights it for the seat. */
  rival: number;
  fallen: number;
  /** The rivals' plots. */
  rivals: Standing[];
  /** The seat's own plot. */
  own: Standing;
  /** The fog lifts at this step, for good, as the history's `lifts` has
   * it. */
  lift: boolean;
  /** The seat is shown a frame at this step. The worker looks at every
   * step and shows only at some; the first is always shown, as a match
   * opens with one. */
  shown: boolean;
}

interface History {
  /** A replay, whose worker keeps every seat's memory so that another can
   * be watched: the seat watched is the same. */
  replay: boolean;
  /** What lifts the fog: the match is decided, the seat is out of it, or
   * (of a replay only) its watcher turns the fog off. */
  lifts: 'decided' | 'out' | 'watcher';
  steps: Step[];
}

const PLOTS = 4;
const SIZE = 64;
/** The plot in sight at step k: the scout's. */
const sightAt = (plan: History, k: number): number => plan.steps[k]!.scout;
/** Whether the seat is shown a frame at step k. */
const shownAt = (plan: History, k: number): boolean =>
  k === 0 || plan.steps[k]!.shown;

/** Rivals' plots, twenty tiles apart: a scout on one sees no other. */
const RIVAL_AT: readonly (readonly [number, number])[] = [
  [10, 10],
  [30, 10],
  [10, 30],
  [30, 30],
];
/** The seat's own plot, and where the scout stands far from every rival. */
const OWN_AT = [52, 40] as const;
const AWAY = [55, 55] as const;

const standingArb: fc.Arbitrary<Standing> = fc.record({
  kind: fc.constantFrom<Standing['kind']>('none', 'site', 'built'),
  quarters: fc.integer({min: 0, max: 3}),
  life: fc.integer({min: 0, max: 1}),
});

const plotArb = fc.integer({min: -1, max: PLOTS - 1});

const stepArb: fc.Arbitrary<Step> = fc.record({
  scout: plotArb,
  rival: plotArb,
  fallen: plotArb,
  rivals: fc.array(standingArb, {minLength: PLOTS, maxLength: PLOTS}),
  own: standingArb,
  // Seldom: a fog that lifts early leaves the rest of a history with nothing
  // to remember.
  lift: fc.oneof(
    {weight: 7, arbitrary: fc.constant(false)},
    {weight: 1, arbitrary: fc.constant(true)},
  ),
  shown: fc.boolean(),
});

const stepsArb = fc.array(stepArb, {minLength: 1, maxLength: 8});

// Only a replay has a watcher who can turn the fog off.
const historyArb: fc.Arbitrary<History> = fc.oneof(
  fc.record({
    replay: fc.constant(false),
    lifts: fc.constantFrom<History['lifts']>('decided', 'out'),
    steps: stepsArb,
  }),
  fc.record({
    replay: fc.constant(true),
    lifts: fc.constantFrom<History['lifts']>('decided', 'out', 'watcher'),
    steps: stepsArb,
  }),
);

// ---------------------------------------------------------------------------
// The model: what the seat may know, step by step
// ---------------------------------------------------------------------------

/** The seat's own plot, after the rivals'. */
const OWN_PLOT = PLOTS;

/** A building as the seat may know it: the plot it stands on, and what
 * stood there. */
interface Known {
  plot: number;
  standing: Standing;
}

interface Expected {
  /** By step, the buildings the view may show. */
  rosters: Known[][];
}

/**
 * The server's rule: a rival building in sight is remembered as it is, one
 * remembered whose ground is in sight and is gone is forgotten, and the rest
 * of the memory holds. The seat's own, and all once the fog lifts, are live.
 * The seat looks at every step, whether it is shown a frame of it or not.
 */
function expectation(plan: History): Expected {
  // By plot: a new building on a plot is seen only with the plot in sight,
  // where the one remembered there is seen to be gone.
  const memory = new Map<number, Standing>();
  let lifted = false;
  const rosters = plan.steps.map((step, k): Known[] => {
    lifted ||= step.lift;
    const own = [{plot: OWN_PLOT, standing: step.own}];
    const rivals = step.rivals.map((standing, plot) => ({plot, standing}));
    const sight = sightAt(plan, k);
    if (sight >= 0) memory.set(sight, step.rivals[sight]!);
    const known = lifted
      ? rivals
      : [...memory].map(([plot, standing]) => ({plot, standing}));
    return [...own, ...known].filter(b => b.standing.kind !== 'none');
  });
  return {rosters};
}

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/** One stand-in model for each thing the kit is asked for, by its name and
 * what it was asked with: two drawings compare by these names. */
function stubKit(): unknown {
  const made = new Map<string, unknown>();
  const geometry = new THREE.BufferGeometry();
  return new Proxy(
    {revision: 0, isField: () => false, dugStage: () => undefined},
    {
      get(target: Record<string, unknown>, key: string) {
        if (key in target) return target[key];
        return (...args: unknown[]) => {
          const tag = `${key}(${args.join()})`;
          if (!made.has(tag)) {
            made.set(tag, {
              tag,
              geometry,
              height: 1,
              chimney: null,
              hearth: null,
              triangles: 1,
            });
          }
          return made.get(tag);
        };
      },
    },
  );
}

/** The plot a drawing stands on, by where its matrix puts it: the rivals'
 * in order, then the seat's own, then anywhere else. */
function plotAt(m: THREE.Matrix4): number {
  const x = m.elements[12]!;
  const z = m.elements[14]!;
  const plot = [...RIVAL_AT, OWN_AT].findIndex(
    ([px, py]) => Math.hypot(px + 1 - x, py + 1 - z) < 6,
  );
  return plot < 0 ? PLOTS + 1 : plot;
}

/** Art that draws nothing and writes down each wall it is asked for, by
 * plot. */
function stubArt(drawn: string[][]): unknown {
  const row = (m: THREE.Matrix4): string =>
    m.elements.map(n => n.toFixed(3)).join();
  return new Proxy(
    {
      kit: stubKit(),
      group: new THREE.Group(),
      water: {frame() {}},
      placing: (x: number, y: number, z: number, turn: number) =>
        new THREE.Matrix4()
          .makeRotationY(turn)
          .setPosition(new THREE.Vector3(x, y, z)),
      begin() {
        drawn.length = 0;
        for (let i = 0; i < PLOTS + 2; i++) drawn.push([]);
      },
      add(model: {tag: string}, matrix: THREE.Matrix4, tint: THREE.Color) {
        drawn[plotAt(matrix)]!.push(
          `add ${model.tag} ${row(matrix)} ${tint.getHexString()}`,
        );
      },
      addRising(
        id: string | number,
        model: {tag: string},
        matrix: THREE.Matrix4,
        tint: THREE.Color,
        level: number,
      ) {
        drawn[plotAt(matrix)]!.push(
          `rising ${id} ${model.tag} ${row(matrix)} ${tint.getHexString()} ${level.toFixed(3)}`,
        );
      },
    },
    {
      get: (target: Record<string, unknown>, key: string) =>
        key in target ? target[key] : () => undefined,
    },
  );
}

const nothing = new Proxy({}, {get: () => () => undefined});

/** A frustum that holds the whole map. */
const everywhere = new THREE.Frustum(
  ...Array.from(
    {length: 6},
    () => new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e9),
  ),
);

/** One view of the buildings on a map: the art it draws with, and what it
 * drew. Its fog is never worked out, so it is never on: it hides nothing,
 * as of a world that holds only what the seat may be shown. */
function viewOf(map: ViewWorld['map']): {
  buildings: Buildings;
  drawn: string[][];
} {
  const drawn: string[][] = [];
  const buildings = new Buildings(
    map,
    new Fog(SIZE, 0),
    0,
    stubArt(drawn) as ConstructorParameters<typeof Buildings>[3],
    {
      piles: () => ({}) as never,
      smoke: nothing as never,
      fire: nothing as never,
      effects: nothing as never,
    },
  );
  return {buildings, drawn};
}

/** Where each plot's building stands: the rivals', then the seat's own. */
const AT = [...RIVAL_AT, OWN_AT];

/** A plot's building's id: its plot and its life. */
const idOf = (plot: number, life: number): EntityId => 100 + plot * 10 + life;

/** A flat, empty world of two seats. */
const newWorld = (): World =>
  emptyWorld(
    {
      seed: 1,
      players: [{kind: PlayerKind.human}, {kind: PlayerKind.human}],
    },
    blankMap(SIZE),
    [OWN_AT, RIVAL_AT[0]!].map(([x, y]) => ({x, y})),
  );

/** Stand a building in a world as the history has it: the seat's
 * woodcutter on its own plot, a rival's quarry on any other. */
function stand(world: World, {plot, standing}: Known): Building {
  const [x, y] = AT[plot]!;
  const own = plot === OWN_PLOT;
  world.nextId = idOf(plot, standing.life);
  const b = placeBuilding(
    world,
    own ? Type.woodcutter : Type.quarry,
    own ? 0 : 1,
    x,
    y,
    {built: standing.kind === 'built'},
  );
  if (b.state === BuildingState.site) {
    b.buildTotal = 4;
    b.buildTicks = standing.quarters;
  }
  return b;
}

/** What tells two standings of a plot apart. A finished building has no
 * quarters. */
const keyOf = (s: Standing): string =>
  s.kind === 'none'
    ? ''
    : `${s.kind} ${s.kind === 'site' ? s.quarters : 0} ${s.life}`;

/** A world that holds exactly these buildings, as a view is given one. */
function worldOf(roster: Known[]): ViewWorld {
  const world = newWorld();
  const buildings = new Map<EntityId, BuildingSnap>();
  for (const known of roster) {
    const b = stand(world, known);
    buildings.set(b.id, snapBuilding(b));
  }
  return {map: world.map, buildings};
}

/** What a pointer straight down on each plot picks by its walls. */
function picks(buildings: Buildings): EntityId[] {
  return AT.map(([x, y]) => {
    const ray = new THREE.Ray(
      new THREE.Vector3(x + 1, 50, y + 1),
      new THREE.Vector3(0, -1, 0),
    );
    return buildings.hit(ray).id;
  });
}

/** What a pointer on each plot's ground picks, where no wall is hit: a
 * building of these kinds stands on one tile. */
const ground = (world: ViewWorld): EntityId[] =>
  AT.map(([x, y]) => buildingOn(world, x, y));

/** The building each plot's ground names, shown or not: the scenery is
 * drawn by it. */
const names = ({map}: ViewWorld): EntityId[] =>
  AT.map(([x, y]) => map.buildingAt[tileIdx(x, y, map.size)]!);

function driver(
  plan: History,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const errors: string[] = [];
  try {
    run(plan, observe);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  } finally {
    observe('errors', errors);
  }
}

function run(
  plan: History,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const world = newWorld();
  const scout = spawnUnit(world, U.settler, 0, ...AWAY);
  const rival = spawnUnit(world, U.settler, 1, ...AWAY);
  const fallen = spawnUnit(world, U.settler, 0, ...AWAY);
  killUnit(world, fallen);
  const put = (man: {x: number; y: number}, plot: number): void => {
    const [x, y] = plot < 0 ? AWAY : RIVAL_AT[plot]!.map(n => n + 1);
    man.x = x!;
    man.y = y!;
  };
  /** Bring the world to a step of the history. */
  const standing = new Map<number, {key: string; b: Building}>();
  const keep = (step: Step): void => {
    [...step.rivals, step.own].forEach((s, plot) => {
      const was = standing.get(plot);
      if ((was?.key ?? '') === keyOf(s)) return;
      if (was) {
        // As the end of a tick clears away a building that came down in it.
        destroyBuilding(world, was.b);
        world.buildings.delete(was.b.id);
        standing.delete(plot);
      }
      if (s.kind !== 'none') {
        standing.set(plot, {
          key: keyOf(s),
          b: stand(world, {plot, standing: s}),
        });
      }
    });
    put(scout, step.scout);
    put(rival, step.rival);
    put(fallen, step.fallen);
  };

  const {rosters} = expectation(plan);
  const feed = new BuildingFeed();
  const all = viewOf(blankMap(SIZE));
  let watch: SoloWatch | undefined;
  let mirror: WorldMirror | undefined;
  let seat: ReturnType<typeof viewOf> | undefined;
  plan.steps.forEach((step, k) => {
    keep(step);
    // As the sim worker goes about it: a match opens with a look, every
    // tick after it is looked at with the ground that changed in it, and a
    // frame is shown only at some.
    const deltas = world.pendingDeltas.splice(0);
    if (watch) watch.look(world, deltas);
    else watch = new SoloWatch(world, 0, undefined, plan.replay ? [1] : []);
    if (step.lift) {
      if (plan.lifts === 'watcher') watch.watch(0, false);
      else if (plan.lifts === 'out') world.players[0]!.alive = false;
      else world.outcome.state = MatchState.over;
    }
    if (!shownAt(plan, k)) return;
    const shown = watch.show(world);
    // As the match screen goes about it: the frame comes as a copy, the
    // mirror takes it, and the buildings are laid again when it brought any.
    if (!mirror || !seat) {
      const first = structuredClone(shown);
      mirror = new WorldMirror(first.fullMap!, first.buildings);
      seat = viewOf(mirror.map);
      seat.buildings.update(mirror.buildings, false);
    } else {
      const buildings = feed.next(shown.buildings);
      const changes = mirror.apply(
        structuredClone({
          mapDeltas: shown.mapDeltas,
          ...(shown.fullMap ? {fullMap: shown.fullMap} : {}),
          ...(buildings ? {buildings} : {}),
        }) as StructuralUpdate,
      );
      if (changes.buildings) seat.buildings.update(mirror.buildings, false);
    }
    seat.buildings.frame(
      (k + 1) * 1000,
      nothing as never,
      nothing as never,
      everywhere,
    );
    observe(
      `step ${k} drawn`,
      seat.drawn.map(d => [...d].sort()),
    );
    observe(`step ${k} picks`, picks(seat.buildings));
    observe(`step ${k} ground`, ground(mirror));
    observe(`step ${k} names`, names(mirror));
    const known = worldOf(rosters[k]!);
    all.buildings.update(known.buildings, false);
    all.buildings.frame(
      (k + 1) * 1000,
      nothing as never,
      nothing as never,
      everywhere,
    );
    observe(
      `step ${k} known drawn`,
      all.drawn.map(d => [...d].sort()),
    );
    observe(`step ${k} known picks`, picks(all.buildings));
    observe(`step ${k} known ground`, ground(known));
    observe(`step ${k} known names`, names(known));
  });
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

function seen(trace: readonly Observation[], checkpoint: string): unknown {
  return trace.find(o => o.checkpoint === checkpoint)?.value;
}

const FROZEN = 'frozen';
const UNKNOWN = 'unknown';
const GONE = 'gone out of sight';
const LIVE = 'live';

/** Whether a law speaks to a plot at a step: plots 0 to 3 are the rivals',
 * 4 the seat's own, 5 anywhere else. */
type Speaks = (plan: History, k: number, plot: number) => boolean;

/** Index into a per-plot observation. */
const atPlot = (value: unknown, plot: number): unknown =>
  Array.isArray(value) ? value[plot] : value;

/**
 * Compare, at each plot and frame a law speaks to, what the view drew and
 * picked of what the seat was shown with what a view drew and picked of a
 * world that holds only what the seat may know.
 */
function judge(
  plan: History,
  trace: readonly Observation[],
  law: string,
  speaks: Speaks,
): Verdict {
  const errors = seen(trace, 'errors');
  if (!Array.isArray(errors) || errors.length > 0) {
    return violation('errors', 'production threw', law, {
      actual: errors,
      expected: [],
    });
  }
  for (let k = 0; k < plan.steps.length; k++) {
    if (!shownAt(plan, k)) continue;
    for (let plot = 0; plot < PLOTS + 2; plot++) {
      if (!speaks(plan, k, plot)) continue;
      const v =
        differs(
          `step ${k} drawn`,
          law,
          atPlot(seen(trace, `step ${k} drawn`), plot),
          atPlot(seen(trace, `step ${k} known drawn`), plot),
        ) ??
        (plot <= PLOTS
          ? (differs(
              `step ${k} picks`,
              law,
              atPlot(seen(trace, `step ${k} picks`), plot),
              atPlot(seen(trace, `step ${k} known picks`), plot),
            ) ??
            differs(
              `step ${k} ground`,
              law,
              atPlot(seen(trace, `step ${k} ground`), plot),
              atPlot(seen(trace, `step ${k} known ground`), plot),
            ) ??
            differs(
              `step ${k} names`,
              law,
              atPlot(seen(trace, `step ${k} names`), plot),
              atPlot(seen(trace, `step ${k} known names`), plot),
            ))
          : undefined);
      if (v) return v;
    }
  }
  return pass;
}

// What each step holds, from the plan alone.

const liftedBy = (plan: History, k: number): boolean =>
  plan.steps.slice(0, k + 1).some(s => s.lift);

/** The life of a rival plot's building at each step up to k, or null. */
const livesOf = (plan: History, k: number, plot: number): (number | null)[] =>
  plan.steps
    .slice(0, k + 1)
    .map(s => (s.rivals[plot]!.kind === 'none' ? null : s.rivals[plot]!.life));

/** Whether the building standing on a rival plot at step k was in sight at
 * an earlier step of its life. */
function seenBefore(plan: History, k: number, plot: number): boolean {
  const lives = livesOf(plan, k, plot);
  for (let j = k - 1; j >= 0 && lives[j] === lives[k]; j--) {
    if (sightAt(plan, j) === plot) return true;
  }
  return false;
}

/** Whether the building standing on a rival plot at step j was in sight at
 * j or earlier in its life. */
function seenBy(plan: History, j: number, plot: number): boolean {
  const lives = livesOf(plan, j, plot);
  for (let i = j; i >= 0 && lives[i] === lives[j]; i--) {
    if (sightAt(plan, i) === plot) return true;
  }
  return false;
}

const rival = (plot: number): boolean => plot < PLOTS;
const inSightAt = (plan: History, k: number, plot: number): boolean =>
  sightAt(plan, k) === plot;
const stands = (plan: History, k: number, plot: number): boolean =>
  plan.steps[k]!.rivals[plot]!.kind !== 'none';

/** A rival building seen on a plot is gone by step k, and the plot has not
 * been in sight since it went. */
function lost(plan: History, k: number, plot: number): boolean {
  const lives = livesOf(plan, k, plot);
  for (let j = k - 1; j >= 0; j--) {
    if (lives[j] !== null && lives[j] !== lives[k]) {
      return seenBy(plan, j, plot);
    }
    if (inSightAt(plan, j, plot)) return false;
  }
  return false;
}

const speaks: Record<string, Speaks> = {
  [FROZEN]: (plan, k, plot) =>
    rival(plot) &&
    !liftedBy(plan, k) &&
    stands(plan, k, plot) &&
    !inSightAt(plan, k, plot) &&
    seenBefore(plan, k, plot),
  [UNKNOWN]: (plan, k, plot) =>
    rival(plot) &&
    !liftedBy(plan, k) &&
    stands(plan, k, plot) &&
    !inSightAt(plan, k, plot) &&
    !seenBefore(plan, k, plot),
  [GONE]: (plan, k, plot) =>
    rival(plot) && !liftedBy(plan, k) && lost(plan, k, plot),
  [LIVE]: (plan, k, plot) =>
    liftedBy(plan, k) ||
    plot === PLOTS ||
    (rival(plot) && inSightAt(plan, k, plot)),
};

// ---------------------------------------------------------------------------
// Reach
// ---------------------------------------------------------------------------

const S_FROZEN = 'a rival building out of sight, seen before';
const S_FROZEN_CHANGED = 'a remembered building that changed out of sight';
const S_CHANGED_BETWEEN = 'a building changed in sight with no frame shown';
const S_UNKNOWN = 'a rival building never in sight, on explored ground';
const S_GONE_HIDDEN = 'a building lost out of sight, its ground unseen';
const S_GONE_SEEN = 'a building lost out of sight, its ground seen again';
const S_LIFTED = 'the fog lifted over a remembered building';
const S_WATCHER_LIFTED = 'a replay’s fog turned off by its watcher';
const S_OUT_LIFTED = 'the fog lifted for a seat out of the match';
const S_DECIDED_LIFTED = 'the fog lifted by the match being decided';
const S_OWN_FELL = 'the seat’s own building gone, its ground out of sight';
const S_UNLIT = 'a rival’s man, or the seat’s fallen, on a plot not in sight';

/** Whether the scout has stood on a plot at or before step k. */
const explored = (plan: History, k: number, plot: number): boolean =>
  plan.steps.slice(0, k + 1).some((_, j) => sightAt(plan, j) === plot);

function reached(plan: History): string[] {
  const states = new Set<string>();
  plan.steps.forEach((step, k) => {
    const lifted = liftedBy(plan, k);
    // Its own building was all that lit the seat's plot.
    const before = plan.steps[k - 1]?.own;
    if (
      !lifted &&
      before &&
      before.kind !== 'none' &&
      keyOf(before) !== keyOf(step.own)
    ) {
      states.add(S_OWN_FELL);
    }
    if (lifted) {
      states.add(
        {
          watcher: S_WATCHER_LIFTED,
          out: S_OUT_LIFTED,
          decided: S_DECIDED_LIFTED,
        }[plan.lifts],
      );
    }
    for (const plot of [step.rival, step.fallen]) {
      if (
        !lifted &&
        plot >= 0 &&
        plot !== sightAt(plan, k) &&
        stands(plan, k, plot)
      ) {
        states.add(S_UNLIT);
      }
    }
    RIVAL_AT.forEach((_, plot) => {
      const prev = plan.steps[k - 1]?.rivals[plot];
      const now = step.rivals[plot]!;
      if (
        !lifted &&
        !shownAt(plan, k) &&
        prev &&
        inSightAt(plan, k, plot) &&
        now.kind !== 'none' &&
        (prev.kind !== now.kind ||
          prev.quarters !== now.quarters ||
          prev.life !== now.life)
      ) {
        states.add(S_CHANGED_BETWEEN);
      }
      if (lifted) {
        if (stands(plan, k, plot) && seenBefore(plan, k, plot)) {
          states.add(S_LIFTED);
        }
        return;
      }
      if (speaks[FROZEN]!(plan, k, plot)) {
        states.add(S_FROZEN);
        if (prev!.kind !== now.kind || prev!.quarters !== now.quarters) {
          states.add(S_FROZEN_CHANGED);
        }
      }
      if (speaks[UNKNOWN]!(plan, k, plot) && explored(plan, k, plot)) {
        states.add(S_UNKNOWN);
      }
      if (speaks[GONE]!(plan, k, plot)) {
        states.add(inSightAt(plan, k, plot) ? S_GONE_SEEN : S_GONE_HIDDEN);
      }
    });
  });
  return [...states];
}

const away = (rivals: Standing[], own: Standing = NONE): Step => ({
  scout: -1,
  rival: -1,
  fallen: -1,
  rivals,
  own,
  lift: false,
  shown: true,
});
const at = (plot: number, rivals: Standing[]): Step => ({
  ...away(rivals),
  scout: plot,
});
const NONE: Standing = {kind: 'none', quarters: 0, life: 0};
const site = (quarters: number, life = 0): Standing => ({
  kind: 'site',
  quarters,
  life,
});
const BUILT: Standing = {kind: 'built', quarters: 0, life: 0};
const only = (s: Standing): Standing[] => [s, NONE, NONE, NONE];

const histories: GeneratedHistories<History> = {
  arbitrary: historyArb,
  states: [
    S_FROZEN,
    S_FROZEN_CHANGED,
    S_CHANGED_BETWEEN,
    S_UNKNOWN,
    S_GONE_HIDDEN,
    S_GONE_SEEN,
    S_LIFTED,
    S_WATCHER_LIFTED,
    S_OUT_LIFTED,
    S_DECIDED_LIFTED,
    S_OWN_FELL,
    S_UNLIT,
  ],
  runs: 60,
  fixedSeeds: [20261211],
  bases: 1,
  constructed: [
    {
      name: 'a site seen, then built up out of sight',
      enters: [S_FROZEN, S_FROZEN_CHANGED],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [
          at(0, only(site(1))),
          away(only(site(1))),
          away(only(site(3))),
          away(only(BUILT)),
        ],
      }),
    },
    {
      name: 'a site built up in sight between two frames',
      enters: [S_CHANGED_BETWEEN, S_FROZEN, S_FROZEN_CHANGED],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [
          at(0, only(site(1))),
          {...at(0, only(site(2))), shown: false},
          away(only(site(2))),
          away(only(site(3))),
        ],
      }),
    },
    {
      name: 'a site laid on ground seen before',
      enters: [S_UNKNOWN],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [at(0, only(NONE)), away(only(site(0))), away(only(site(2)))],
      }),
    },
    {
      name: 'burnt down out of sight, then looked at',
      enters: [S_FROZEN, S_GONE_HIDDEN, S_GONE_SEEN],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [
          at(0, only(BUILT)),
          away(only(BUILT)),
          away(only(NONE)),
          at(0, only(NONE)),
          away(only(NONE)),
        ],
      }),
    },
    {
      name: 'rebuilt out of sight',
      enters: [S_FROZEN, S_UNKNOWN, S_GONE_HIDDEN],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [at(0, only(BUILT)), away(only(BUILT)), away(only(site(1, 1)))],
      }),
    },
    {
      name: 'a rival’s man and the seat’s fallen beside rival sites',
      enters: [S_UNLIT, S_UNKNOWN],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [
          at(0, [NONE, NONE, NONE, NONE]),
          at(1, [NONE, NONE, NONE, NONE]),
          {...away([site(1), site(2), NONE, NONE]), rival: 0, fallen: 1},
        ],
      }),
    },
    {
      name: 'a replay’s watcher turns the fog off over a remembered site',
      enters: [S_FROZEN, S_LIFTED, S_WATCHER_LIFTED],
      build: (): History => ({
        replay: true,
        lifts: 'watcher',
        steps: [
          at(0, only(site(1))),
          away(only(site(2))),
          {...away(only(site(3))), lift: true},
          away(only(BUILT)),
        ],
      }),
    },
    {
      name: 'the fog lifts over a remembered site',
      enters: [S_FROZEN, S_LIFTED, S_DECIDED_LIFTED],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [
          at(0, only(site(1))),
          away(only(site(2))),
          {...away(only(site(3)), BUILT), lift: true},
          away(only(BUILT)),
        ],
      }),
    },
    {
      name: 'the seat’s own building comes down with none of its people near',
      enters: [S_OWN_FELL],
      build: (): History => ({
        replay: false,
        lifts: 'decided',
        steps: [away(only(NONE), BUILT), away(only(NONE)), away(only(NONE))],
      }),
    },
    {
      name: 'the seat falls out of the match over a remembered site',
      enters: [S_FROZEN, S_LIFTED, S_OUT_LIFTED],
      build: (): History => ({
        replay: false,
        lifts: 'out',
        steps: [
          at(0, only(site(1))),
          away(only(site(2))),
          {...away(only(site(3))), lift: true},
          away(only(BUILT)),
        ],
      }),
    },
  ],
};

// ---------------------------------------------------------------------------
// The laws
// ---------------------------------------------------------------------------

const AUTHORITY =
  'src/protocol/seatMemory.ts: "ground and buildings by memory, frozen at last sight: a camp does not walk away, but nor do you watch it being built from across the map"; "Destroyed out of sight, the memory holds until the seat looks again." Decision by Erik Arvidsson (GitHub arv), 2026-12-11: a solo game and a replay keep the same rule.';
const LIMITS =
  'Walls and picks only; no collapse (settle off); the fog lifts at most once; one seat watched, no replay switch; no match taken up from a save; a flat, empty map.';

const swap =
  (checkpoint: string, value: unknown) =>
  (trace: readonly Observation[]): Observation[] =>
    trace.map(o => (o.checkpoint === checkpoint ? {checkpoint, value} : o));

/** The drawing at step k of another step j of the same history. */
const drawnOf =
  (k: number, j: number) =>
  (trace: readonly Observation[]): Observation[] =>
    swap(`step ${k} drawn`, seen(trace, `step ${j} known drawn`))(trace);

const common = {
  histories,
  model: expectation,
  reached,
  driver,
};

oracleProperty<History, Expected>({
  id: 'fogMemory.frozen',
  // Remembering the seat's own buildings too would change no drawing, only
  // the work: the memory is of rivals.
  work: {ratio: 1.0},
  // The worker's memory for a seat, and what it shows of it.
  owns: [
    'src/app/soloWatch.ts#SoloWatch.look',
    'src/app/soloWatch.ts#SoloWatch.show',
    'src/protocol/seatMemory.ts#SeatMemory.look',
    'src/protocol/seatMemory.ts#SeatMemory.shownBuildings',
  ],
  law: {
    statement:
      'For every rival building out of sight that the seat has seen, the view draws it, and a pointer picks it, as it stood when last in sight.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, FROZEN, speaks[FROZEN]!),
  calibrations: [
    {
      name: 'the site drawn as built up out of sight',
      law: FROZEN,
      history: {constructed: 'a site seen, then built up out of sight'},
      // Step 2's site, three quarters built, drawn where only a quarter was
      // seen.
      corrupt: swap('step 2 drawn', [
        ['rising 100 model(4,) 0.750'],
        [],
        [],
        [],
        [],
        [],
      ]),
    },
    {
      name: 'the site drawn as the last frame in sight showed it',
      law: FROZEN,
      history: {
        constructed: 'a site built up in sight between two frames',
      },
      corrupt: drawnOf(3, 0),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'fogMemory.unknown',
  // The worker's memory for a seat, and what it shows of it.
  owns: [
    'src/app/soloWatch.ts#SoloWatch.look',
    'src/app/soloWatch.ts#SoloWatch.show',
    'src/protocol/seatMemory.ts#SeatMemory.look',
    'src/protocol/seatMemory.ts#SeatMemory.shownBuildings',
  ],
  law: {
    statement:
      'For every rival building that has never been in sight, the view draws nothing of it and a pointer picks nothing there, explored ground or not.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, UNKNOWN, speaks[UNKNOWN]!),
  calibrations: [
    {
      name: 'a pick on the new site',
      law: UNKNOWN,
      history: {constructed: 'a site laid on ground seen before'},
      corrupt: swap('step 1 picks', [idOf(0, 0), -1, -1, -1, -1]),
    },
    {
      name: 'a pick on the new site’s ground',
      law: UNKNOWN,
      history: {constructed: 'a site laid on ground seen before'},
      corrupt: swap('step 1 ground', [idOf(0, 0), -1, -1, -1, -1]),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'fogMemory.gone',
  // The worker's memory for a seat, and what it shows of it.
  owns: [
    'src/app/soloWatch.ts#SoloWatch.look',
    'src/app/soloWatch.ts#SoloWatch.show',
    'src/protocol/seatMemory.ts#SeatMemory.look',
    'src/protocol/seatMemory.ts#SeatMemory.shownBuildings',
  ],
  law: {
    statement:
      'For every rival building lost out of sight, the view draws it until its ground is in sight again, and then nothing.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, GONE, speaks[GONE]!),
  calibrations: [
    {
      name: 'the burnt building gone before it was looked at',
      law: GONE,
      history: {constructed: 'burnt down out of sight, then looked at'},
      corrupt: trace =>
        swap('step 2 drawn', seen(trace, 'step 3 drawn'))(trace),
    },
    {
      name: 'the burnt building’s ground bare before it was looked at',
      law: GONE,
      history: {constructed: 'burnt down out of sight, then looked at'},
      corrupt: trace =>
        swap('step 2 ground', seen(trace, 'step 3 ground'))(trace),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'fogMemory.live',
  // The worker's memory for a seat, and what it shows of it.
  owns: [
    'src/app/soloWatch.ts#SoloWatch.look',
    'src/app/soloWatch.ts#SoloWatch.show',
    'src/protocol/seatMemory.ts#SeatMemory.look',
    'src/protocol/seatMemory.ts#SeatMemory.shownBuildings',
  ],
  law: {
    statement:
      'For every building in sight, every one of the seat’s own, and every one once the fog has lifted, the view draws it as it is now.',
    authority: AUTHORITY,
    limits: LIMITS,
  },
  ...common,
  check: (plan, trace) => judge(plan, trace, LIVE, speaks[LIVE]!),
  calibrations: [
    {
      name: 'the remembered site kept after the fog lifted',
      law: LIVE,
      history: {constructed: 'the fog lifts over a remembered site'},
      corrupt: drawnOf(2, 1),
    },
    {
      name: 'the ground still naming the seat’s own fallen building',
      law: LIVE,
      history: {
        constructed:
          'the seat’s own building comes down with none of its people near',
      },
      corrupt: swap('step 1 names', [-1, -1, -1, -1, idOf(OWN_PLOT, 0)]),
    },
    {
      name: 'the remembered site kept by a seat out of the match',
      law: LIVE,
      history: {
        constructed: 'the seat falls out of the match over a remembered site',
      },
      corrupt: drawnOf(2, 1),
    },
    {
      name: 'the remembered site kept with a replay’s fog turned off',
      law: LIVE,
      history: {
        constructed:
          'a replay’s watcher turns the fog off over a remembered site',
      },
      corrupt: drawnOf(2, 1),
    },
  ],
});
