import {describe, expect, it, vi} from 'vitest';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout';
import {previewBuilding, unitRows} from '../protocol/snapshot';
import {footprintCentre, footprintOf} from '../sim/footprint';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {bareWorld} from '../sim/testUtils';
import {spawnUnit} from '../sim/world';
import {HomeView} from './homeView';

function setup() {
  const world = bareWorld(2, 64, 3);
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const units = new SabReader(buffer);
  const buildings = new Map();
  const {size} = world.map;
  const explored = new Uint8Array(size * size);
  const view = {
    heading: () => 0,
    focusOn: vi.fn(),
    faceStart: vi.fn(),
    fog: () => ({explored, visible: explored}),
    viewCorners: () => [
      {x: 4, y: 4},
      {x: 6, y: 6},
    ],
  };
  const home = new HomeView(
    view as unknown as ConstructorParameters<typeof HomeView>[0],
    {map: world.map, buildings},
    units,
    () => 0,
  );
  const publish = (): void => {
    writer.publish(unitRows(world), 1);
    units.poll(0);
  };
  return {world, buildings, view, home, publish, explored, size};
}

describe('the way home', () => {
  it('is the headquarters, a little above the middle of the view', () => {
    const {buildings, view, home} = setup();
    const hq = previewBuilding(7, B.headquarters, 0, 20, 20);
    buildings.set(1, previewBuilding(1, B.headquarters, 1, 40, 40));
    buildings.set(7, hq);
    const at = footprintCentre(footprintOf(hq));
    expect(home.spot()).toEqual({...at, buildingId: 7});
    home.open();
    home.open();
    expect(view.focusOn).toHaveBeenCalledExactlyOnceWith(at.x, at.y + 3);
  });

  it('is where a band with no town stands, once that is known', () => {
    const {world, view, home, publish} = setup();
    home.open();
    expect(home.spot()).toBeUndefined();
    expect(view.focusOn).not.toHaveBeenCalled();
    spawnUnit(world, U.samurai, 0, 30, 30);
    spawnUnit(world, U.samurai, 0, 34, 32);
    spawnUnit(world, U.samurai, 1, 50, 50);
    publish();
    expect(home.spot()).toEqual({x: 32, y: 31});
    home.open();
    expect(view.focusOn).toHaveBeenCalledExactlyOnceWith(32, 34);
  });

  it('is only turned to when nothing stands there', () => {
    const {view, home} = setup();
    home.face();
    expect(view.faceStart).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('is taken when the camera is where the seat has never been', () => {
    const {buildings, view, home, explored, size} = setup();
    buildings.set(7, previewBuilding(7, B.headquarters, 0, 20, 20));
    explored[5 * size + 5] = 1;
    home.leaveTheDark();
    expect(view.focusOn).not.toHaveBeenCalled();
    explored.fill(0);
    home.leaveTheDark();
    expect(view.focusOn).toHaveBeenCalledOnce();
  });
});
