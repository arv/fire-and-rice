/**
 * Dev only (`?fake`): a made-up economy to look at the interface with, while
 * hauling and production (task 1B) are not in the sim. It puts a few
 * buildings up with the sandbox's instant build, then invents their panel
 * fields on the main thread's mirror. Nothing it invents reaches the sim.
 * Delete it once the real figures flow.
 */
import type {BuildingSnap} from '../protocol/messages';
import {readRow, type SabReader} from '../protocol/sabLayout';
import type {ViewFog, ViewWorld} from '../render/viewApi';
import type {SimCommand} from '../sim/commands';
import {buildingDef} from '../sim/defs/buildings';
import {goodEntries} from '../sim/defs/goods';
import {professionDef} from '../sim/defs/professions';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {
  FACE_SOUTH,
  footprintOf,
  placementProblem,
  type PlacementView,
} from '../sim/footprint';
import * as Admin from '../sim/ids/adminActionEnum.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {BuildingTypeId, Owner} from '../sim/ids/types';
import {SeatVision} from '../sim/visibility';
import type {World} from '../sim/world';

const VILLAGE: readonly BuildingTypeId[] = [
  B.woodcutter,
  B.woodcutter,
  B.charcoalKiln,
  B.watchtower,
  B.shrine,
  B.fishery,
  B.quarry,
];

/** The orders that put the village up around the headquarters, wherever
 * there is room, each on its own ground. */
export function fakeVillageOrders(
  view: PlacementView,
  owner: Owner,
  hq: {x: number; y: number},
): SimCommand[] {
  const toggle: SimCommand = {
    kind: CommandKind.admin,
    action: Admin.toggleInstantBuild,
    arg: 0,
    count: 0,
    x: 0,
    y: 0,
  };
  const standing = [...view.buildings];
  const orders: SimCommand[] = [toggle];
  for (const type of VILLAGE) {
    const spot = findSpot(
      {map: view.map, buildings: standing},
      owner,
      type,
      hq,
    );
    if (!spot) continue;
    standing.push({type, owner, ...spot, facing: FACE_SOUTH});
    orders.push({
      kind: CommandKind.build,
      building: type,
      ...spot,
      facing: FACE_SOUTH,
    });
  }
  orders.push(toggle);
  return orders;
}

function findSpot(
  view: PlacementView,
  owner: Owner,
  type: BuildingTypeId,
  around: {x: number; y: number},
): {x: number; y: number} | null {
  const side = buildingDef(type).size;
  const taken = [...view.buildings].map(footprintOf);
  for (let r = 5; r <= 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = around.x + dx;
        const y = around.y + dy;
        // A tile of air between them, so each can be told apart.
        const crowded = taken.some(
          f =>
            x <= f.x + f.side &&
            f.x <= x + side &&
            y <= f.y + f.side &&
            f.y <= y + side,
        );
        if (crowded) continue;
        if (placementProblem(view, owner, type, x, y) === null) return {x, y};
      }
    }
  }
  return null;
}

/** A building with invented panel fields, steady but for its bars. */
export function dressBuilding(b: BuildingSnap, tick: number): BuildingSnap {
  const def = buildingDef(b.type);
  if (def.workers === 0 || b.state !== BuildingState.built) return b;
  const recipe = def.recipes[0];
  const cycle = recipe?.ticks ?? 60 * TICKS_PER_SECOND;
  // Different buildings, different troubles; the kiln is always short, to
  // show a missing input.
  const mood = b.type === B.charcoalKiln ? 1 : b.id % 4;
  const inputs: BuildingSnap['inputs'] = {};
  let status: BuildingSnap['status'] = Status.ok;
  let missing: BuildingSnap['missing'] = 0;
  for (const [good, need] of goodEntries(recipe?.inputs ?? {})) {
    inputs[good] = mood === 1 ? need - 1 : need + 1;
    if (mood === 1) {
      status = Status.noInput;
      missing = good;
    }
  }
  if (professionDef(def.worker).heavy && mood !== 2) inputs[Good.rice] = 1;
  if (mood === 2) status = Status.outputFull;
  const outputs: BuildingSnap['outputs'] = {};
  const [made] = goodEntries(recipe?.outputs ?? {});
  if (made) outputs[made[0]] = mood === 2 ? def.outputCap : 1 + (b.id % 3);
  return {
    ...b,
    staffed: true,
    status,
    missing,
    inputs,
    outputs,
    recipe: recipe ? 0 : -1,
    progress01:
      status === Status.ok
        ? Math.floor((((tick + b.id * 97) % cycle) / cycle) * 40) / 40
        : 0,
    productivity01: [0.92, 0.35, 0.58, 0.81][mood]!,
  };
}

/**
 * Stand-in fog for the minimap while the placeholder view draws none: the
 * sim's own sight rule, asked about what the mirror and the units hold.
 */
export function fakeFog(
  world: ViewWorld,
  units: SabReader,
  viewer: Owner,
): () => ViewFog {
  const vision = new SeatVision(world.map.size);
  let revision = 0;
  let seq = -1;
  return () => {
    const {latest} = units;
    if (latest.publishSeq !== seq) {
      seq = latest.publishSeq;
      const people = new Map(
        Array.from({length: latest.count}, (_, i) => {
          const row = readRow(latest, i);
          return [row.id, {...row, deadTick: row.hpPct > 0 ? -1 : 0}];
        }),
      );
      const buildings = new Map(
        [...world.buildings].map(([id, b]) => [id, {...b, dead: false}]),
      );
      vision.recompute({units: people, buildings} as unknown as World, viewer);
      revision++;
    }
    return {visible: vision.visible, explored: vision.explored, revision};
  };
}
