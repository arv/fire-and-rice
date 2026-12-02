import {describe, expect, it} from 'vitest';
import type {BuildingSnap} from '../protocol/messages';
import {previewBuilding} from '../protocol/snapshot';
import type {ReachArea} from '../render/viewApi';
import {reachSpan} from '../sim/auras';
import {BUILDING_TYPE_IDS, buildingDef} from '../sim/defs/buildings';
import {SIEGE_RADIUS} from '../sim/defs/combat';
import {footprintOf} from '../sim/footprint';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types';
import * as U from '../sim/ids/upgradeIdEnum.ts';
import {pacedTicks} from '../sim/systems/pace';
import {areaSpan} from '../sim/workArea';
import type {Building, World} from '../sim/world';
import {reachArea, reachOf} from './reachView';

let nextId = 1;
const make = (
  type: BuildingTypeId,
  x: number,
  y: number,
  patch: Partial<BuildingSnap> = {},
): BuildingSnap => ({
  ...previewBuilding(nextId, type, 0, x, y),
  id: nextId++,
  state: BuildingState.built,
  staffed: true,
  paused: false,
  ...patch,
});

/** What the sim's pacing asks of a world: who has which policy. */
const world = {players: [{economyPolicy: 0}]} as unknown as World;

/** Whether the sim runs a cycle of this building faster with these. */
const hurried = (b: BuildingSnap, sources: BuildingSnap[]): number =>
  pacedTicks(world, b as unknown as Building, sources, 1000);

/** Whether the middle of any of a building's tiles lies inside the drawn
 * circle. */
const inside = (area: ReachArea, b: BuildingSnap): boolean => {
  const f = footprintOf(b);
  const cx = (area.x0 + area.x1) / 2;
  const cy = (area.y0 + area.y1) / 2;
  for (let y = f.y; y < f.y + f.side; y++) {
    for (let x = f.x; x < f.x + f.side; x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= area.corner) return true;
    }
  }
  return false;
};

/** Every type, at a spread of places round (30, 30), one at a time. */
function* around(): Generator<BuildingSnap> {
  for (const type of BUILDING_TYPE_IDS) {
    for (let y = 16; y <= 46; y += 1) {
      for (let x = 16; x <= 46; x += 1) yield make(type, x, y);
    }
  }
}

describe('what a reach lights up', () => {
  for (const type of [B.shrine, B.temple]) {
    it(`is what the sim hurries, and inside the outline (${buildingDef(type).name})`, () => {
      const source = make(type, 30, 30);
      let lit = 0;
      for (const b of around()) {
        const reach = reachOf(source, [source, b], 0)!;
        const helped = reach.helped.includes(b.id);
        expect(helped).toBe(hurried(b, [source]) < 1000);
        if (helped) lit++;
        // Outside the outline nothing is helped; inside it, only what the
        // sim paces nowhere is left dark.
        if (!inside(reach.area, b)) expect(helped).toBe(false);
        else if (!helped) {
          expect(hurried(b, [{...source, x: b.x, y: b.y}])).toBe(1000);
        }
      }
      expect(lit).toBeGreaterThan(0);
    });
  }

  it('leaves out what a stronger one covers, but not an equal one', () => {
    const shrine = make(B.shrine, 30, 30);
    const kiln = make(B.charcoalKiln, 32, 30);
    const temple = make(B.temple, 34, 30);
    const twin = make(B.shrine, 28, 30);
    expect(reachOf(shrine, [shrine, kiln, twin], 0)!.helped).toContain(kiln.id);
    expect(reachOf(shrine, [shrine, kiln, temple], 0)!.helped).not.toContain(
      kiln.id,
    );
    // A temple with no monks covers nothing.
    expect(
      reachOf(shrine, [shrine, kiln, {...temple, staffed: false}], 0)!.helped,
    ).toContain(kiln.id);
  });

  it('shows, for one being placed, only whom it would help more', () => {
    const kiln = make(B.charcoalKiln, 32, 30);
    const shrine = make(B.shrine, 28, 30);
    const ghost = {id: -1, type: B.shrine, owner: 0, x: 34, y: 30};
    expect(reachOf(ghost, [kiln], 0)!.helped).toEqual([kiln.id]);
    expect(reachOf(ghost, [kiln, shrine], 0)!.helped).toEqual([]);
    expect(
      reachOf({...ghost, type: B.temple}, [kiln, shrine], 0)!.helped,
    ).toEqual([kiln.id]);
  });

  it('helps only its owner’s finished buildings', () => {
    const shrine = make(B.shrine, 30, 30);
    const rival = make(B.charcoalKiln, 32, 30, {owner: 1});
    const site = make(B.woodcutter, 28, 30, {state: BuildingState.site});
    expect(reachOf(shrine, [shrine, rival, site], 0)!.helped).toEqual([]);
  });

  it('lights a scribe’s paddies and a castle town’s markets', () => {
    const scribe = make(B.scribeHouse, 30, 30);
    const paddy = make(B.ricePaddy, 36, 30, {surveyed: true});
    const kiln = make(B.charcoalKiln, 32, 30);
    expect(reachOf(scribe, [scribe, paddy, kiln], 0)!.helped).toEqual([
      paddy.id,
    ]);
    expect(reachOf({...scribe, id: -1}, [paddy], 0)!.helped).toEqual([]);

    const town = make(B.castleTown, 30, 40);
    const market = make(B.market, 36, 40);
    expect(reachOf(town, [town, market, kiln], 0)!.helped).toEqual([market.id]);
    expect(reachOf({...town, id: -1}, [town, market], 0)!.helped).toEqual([]);
  });

  it('outlines every reach as a circle, and stone walls round the walls', () => {
    const wood = areaSpan(6);
    expect(reachArea(make(B.woodcutter, 10, 10))).toEqual({
      x0: 10.5 - wood,
      y0: 10.5 - wood,
      x1: 10.5 + wood,
      y1: 10.5 + wood,
      corner: wood,
    });
    expect(
      reachArea({...make(B.quarry, 10, 10), workX: 20, workY: 8}),
    ).toMatchObject({x0: 20.5 - areaSpan(4), corner: areaSpan(4)});
    const shrine = make(B.shrine, 10, 10);
    const {side} = footprintOf(shrine);
    const span = reachSpan(side, buildingDef(B.shrine).radius);
    expect(reachArea(shrine)).toMatchObject({
      x0: 10 + side / 2 - span,
      y1: 10 + side / 2 + span,
      corner: span,
    });
    expect(reachArea(make(B.castle, 30, 30))).toBeNull();
    expect(
      reachArea(make(B.castle, 30, 30, {upgrades: [U.stoneWalls]})),
    ).toMatchObject({x0: 30 - SIEGE_RADIUS, corner: SIEGE_RADIUS});
  });
});
