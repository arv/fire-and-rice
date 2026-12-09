import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng.ts';
import {BUILDING_DEFS, buildingDef} from '../sim/defs/buildings.ts';
import {
  FACE_NORTH,
  FACE_SOUTH,
  forEachFootprintTile,
  placementProblem,
} from '../sim/footprint.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Site from '../sim/ids/siteRuleEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../sim/ids/types.ts';
import {generateMap} from '../sim/mapGen.ts';
import {forEachReachTile} from '../sim/workArea.ts';
import {SITE_BYTES, siteGround, SiteTint} from './siteTint.ts';

const {map} = generateMap(new Rng(7), 112, 2);
// Some ground taken, as by buildings standing.
const rng = new Rng(11);
for (let n = 0; n < 400; n++) {
  map.buildingAt[rng.int(map.buildingAt.length)] = n;
}
// Doors are not the ground's business: nothing blocks one here.
const view = {
  map: {...map, blocked: new Uint8Array(map.blocked.length)},
  buildings: [],
};

const shown = (type: BuildingType): Uint8Array => {
  const out = new Uint8Array(map.size * map.size * SITE_BYTES);
  expect(siteGround(map, type, out)).toBe(true);
  return out;
};

/** Whether the sim lets a building stand placed by this tile, its door
 * south, or north where south is off the play area. */
function stands(type: BuildingType, x: number, y: number): boolean {
  const problem = placementProblem(view, 0, type, x, y, FACE_SOUTH);
  if (problem !== 'doorBlocked') return problem === null;
  return placementProblem(view, 0, type, x, y, FACE_NORTH) === null;
}

describe('the ground a building in hand needs', () => {
  const special = BUILDING_DEFS.filter(
    d =>
      d.buildable && d.site !== Site.buildable && d.site !== Site.besideCastle,
  );

  it('covers paddy, fishery and quarry among the rest', () => {
    const ids = special.map(d => d.id);
    expect(ids).toEqual(
      expect.arrayContaining([B.ricePaddy, B.fishery, B.quarry]),
    );
  });

  for (const def of special) {
    it(`is every tile a ${def.name.toLowerCase()} may stand on`, () => {
      const tint = shown(def.id);
      const covered = new Uint8Array(map.size * map.size);
      for (let y = 0; y < map.size; y++) {
        for (let x = 0; x < map.size; x++) {
          if (!stands(def.id, x, y)) continue;
          forEachFootprintTile({x, y, side: def.size}, (tx, ty) => {
            covered[ty * map.size + tx] = 1;
          });
        }
      }
      let yes = 0;
      for (let i = 0; i < covered.length; i++) {
        const tinted = tint[i * SITE_BYTES] === 255;
        expect(tinted, `tile ${i}`).toBe(covered[i] === 1);
        if (tinted) yes++;
      }
      // Calibration: some ground is tinted, and not all of it.
      expect(yes).toBeGreaterThan(0);
      expect(yes).toBeLessThan(covered.length);
    });
  }

  it('leaves out wet land too small for a paddy', () => {
    const tint = shown(B.ricePaddy);
    const lone = [...map.terrain.keys()].filter(
      i =>
        map.terrain[i] === Terrain.wetFlat &&
        map.buildingAt[i] === -1 &&
        tint[i * SITE_BYTES] === 0,
    );
    expect(lone.length).toBeGreaterThan(0);
  });

  it('is strongest on the shore where fish swim in reach', () => {
    const tint = shown(B.fishery);
    const fishNear = new Set<number>();
    map.node.forEach((node, i) => {
      if (node !== Node.fish) return;
      const at = {x: i % map.size, y: (i / map.size) | 0};
      forEachReachTile(map.size, at, buildingDef(B.fishery).radius, (...t) =>
        fishNear.add(t[2]),
      );
    });
    let poor = 0;
    for (let i = 0; i < map.size * map.size; i++) {
      if (tint[i * SITE_BYTES] === 0) continue;
      const strong = tint[i * SITE_BYTES + 1] === 255;
      expect(strong, `tile ${i}`).toBe(fishNear.has(i));
      if (!strong) poor++;
    }
    // Calibration: both kinds of shore are on the map.
    expect(poor).toBeGreaterThan(0);
  });

  it('is nothing for a building any ground takes', () => {
    const out = new Uint8Array(map.size * map.size * SITE_BYTES);
    expect(siteGround(map, B.woodcutter, out)).toBe(false);
    expect(out.every(b => b === 0)).toBe(true);
  });

  it('is worked out again when the ground changes, not when a trail does', () => {
    const own = generateMap(new Rng(7), 112, 2).map;
    const tint = new SiteTint(own);
    tint.hold(B.ricePaddy);
    const {uSite, uSiteShow} = tint.uniforms;
    expect(uSiteShow.value).toBe(1);
    const bytes = uSite.value.image.data as Uint8Array;
    const i = bytes.findIndex((b, at) => at % SITE_BYTES === 0 && b === 255);
    const tile = i / SITE_BYTES;
    const version = uSite.value.version;
    own.pathLevel[tile] = 3;
    tint.refresh([tile]);
    expect(uSite.value.version).toBe(version);
    own.buildingAt[tile] = 1;
    tint.refresh([tile]);
    expect(uSite.value.version).toBeGreaterThan(version);
    expect(bytes[i]).toBe(0);
    // The coast is the sea's: a harbour's ground moves with it alone.
    tint.hold(B.harbour);
    const harbour = uSite.value.version;
    const fresh = [...own.sea.keys()].find(at => own.sea[at] === 1)!;
    own.sea[fresh] = 0;
    tint.refresh([fresh]);
    expect(uSite.value.version).toBeGreaterThan(harbour);
    tint.hold(null);
    expect(uSiteShow.value).toBe(0);
    tint.dispose();
  });
});
