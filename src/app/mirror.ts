import {applyBuildings} from '../protocol/buildingFeed';
import type {
  BuildingSnap,
  MapSnapshot,
  StructuralUpdate,
} from '../protocol/messages';
import type {ViewChanges, ViewWorld} from '../render/viewApi';
import {MIRRORED_GRIDS} from '../sim/map';

/**
 * The main thread's copy of the slow state: the map grids (for picking and
 * placement) and the buildings. Changed only by applying structural frames.
 */
export class WorldMirror implements ViewWorld {
  map: MapSnapshot;
  buildings = new Map<number, BuildingSnap>();

  constructor(map: MapSnapshot, buildings: BuildingSnap[]) {
    this.map = map;
    for (const b of buildings) this.buildings.set(b.id, b);
  }

  apply(msg: StructuralUpdate): ViewChanges {
    const tiles: number[] = [];
    const {map} = this;
    if (msg.fullMap) {
      // A reconnect: the deltas we missed are not coming, so replace the
      // grids, in place, as the view holds on to them.
      for (const grid of MIRRORED_GRIDS) map[grid].set(msg.fullMap[grid]);
    }
    for (const d of msg.mapDeltas) {
      for (const grid of MIRRORED_GRIDS) map[grid][d.idx] = d[grid];
      tiles.push(d.idx);
    }
    // Absent = unchanged.
    if (msg.buildings) applyBuildings(this.buildings, msg.buildings);
    return {
      tiles,
      allTiles: msg.fullMap !== undefined,
      buildings: msg.buildings !== undefined,
    };
  }
}
