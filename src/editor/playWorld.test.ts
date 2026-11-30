import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../sim/debug/invariants.ts';
import {START_SETTLERS, START_STOCK} from '../sim/defs/economy.ts';
import {hashWorld} from '../sim/hash.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../sim/save.ts';
import {tickWorld} from '../sim/tick.ts';
import {applyBrush} from './brush.ts';
import {createBlankMap} from './editorMap.ts';
import {worldFromEditor} from './playWorld.ts';

function authoredState() {
  // play 64 -> grid 112, play region [24, 88).
  const state = createBlankMap({size: 64, players: 2});
  const folds = {radius: 4, folds: 2};
  applyBrush(state, {kind: 'terrain', terrain: Terrain.water}, 44, 72, folds);
  applyBrush(
    state,
    {kind: 'terrain', terrain: Terrain.mountain},
    82,
    44,
    folds,
  );
  applyBrush(state, {kind: 'node', node: Node.tree}, 58, 52, folds);
  applyBrush(state, {kind: 'node', node: Node.ironSand}, 72, 72, folds);
  return state;
}

const PLAY = {
  seed: 12345,
  players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
};

describe('worldFromEditor', () => {
  it('stands a stocked headquarters and settlers on the authored starts', () => {
    const state = authoredState();
    const world = worldFromEditor(state, PLAY);
    for (let p = 0; p < 2; p++) {
      const hq = [...world.buildings.values()].find(b => b.owner === p)!;
      expect(hq.type).toBe(BuildingTypeId.headquarters);
      expect({x: hq.x, y: hq.y}).toEqual(state.starts[p]);
      expect(hq.stock).toEqual(START_STOCK);
      expect(
        [...world.units.values()].filter(
          u => u.owner === p && u.kind === UnitTypeId.settler,
        ),
      ).toHaveLength(START_SETTLERS);
    }
    expect(world.map.terrain).toEqual(state.map.terrain);
    expect(world.map.node).toEqual(state.map.node);
    expect(checkInvariants(world).violations).toEqual([]);
  });

  it('shares nothing with the editing session', () => {
    const state = authoredState();
    const before = state.map.buildingAt.slice();
    const world = worldFromEditor(state, PLAY);
    world.map.terrain.fill(Terrain.water);
    expect(state.map.buildingAt).toEqual(before);
    expect(state.map.terrain).not.toEqual(world.map.terrain);
  });

  it('survives the save it is handed to the match as', () => {
    const world = worldFromEditor(authoredState(), PLAY);
    const loaded = deserializeWorld(serializeWorld(world));
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    for (let t = 0; t < 100; t++) {
      tickWorld(world, []);
      tickWorld(loaded, []);
    }
    expect(hashWorld(loaded)).toBe(hashWorld(world));
  });

  it('refuses a seat count the map was not made for', () => {
    expect(() =>
      worldFromEditor(authoredState(), {seed: 1, players: [PLAY.players[0]!]}),
    ).toThrow(/seats/);
  });
});
