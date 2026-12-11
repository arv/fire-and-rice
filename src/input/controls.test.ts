/**
 * Orders from the mouse, the keys, a finger and the minimap, as the old game
 * took them. The page and the 3D view are stand-ins: a tile is drawn ten
 * pixels wide, and a unit at its own spot.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {WorldMirror} from '../app/mirror';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout';
import {previewBuilding, snapPlayers, unitRow} from '../protocol/snapshot';
import type {MatchView} from '../render/viewApi';
import type {SimCommand} from '../sim/commands';
import {buildingDef} from '../sim/defs/buildings';
import * as Ability from '../sim/ids/abilityIdEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import * as K from '../sim/ids/commandKindEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  EntityId,
  UnitTypeId as Kind,
} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../sim/map';
import {bareWorld} from '../sim/testUtils';
import {spawnUnit} from '../sim/world';
import {
  bandArm,
  buildChord,
  buildOpen,
  menuTab,
  notice,
  orderMode,
  placing,
  placingAngle,
  placingPin,
  placingProblem,
  resetMatchState,
  selectedBuilding,
  selectedUnits,
  setBuildOpen,
  setNotice,
  setOwnedTypes,
  setPlacing,
  setPlayers,
  underWay,
  workAim,
} from '../ui/store';
import {WORK_AREA_FAR_WORDS} from '../ui/tooltipText';
import {Controls} from './controls';
import {keyLetter} from './orders';

const PX = 10;
const O = playMin(blankMap(64));
const ME = 0;
const THEM = 1;
const {ashigaru, settler} = UnitTypeId;

/** The screen point of the middle of a tile. */
function at(x: number, y: number): {clientX: number; clientY: number} {
  return {clientX: (O + x + 0.5) * PX, clientY: (O + y + 0.5) * PX};
}

function harness(canOrder = true, faceHome?: () => void) {
  const canvas = Object.assign(new EventTarget(), {
    style: {cursor: ''},
    dataset: {} as DOMStringMap,
    setPointerCapture: () => {},
  });
  const page = Object.assign(new EventTarget(), {
    innerWidth: 4000,
    innerHeight: 4000,
  });
  /** What the controls drew into the page: the first is the select band. */
  const made: {style: object; remove(): void; hidden?: boolean}[] = [];
  const element = () => {
    const el = {style: {}, remove: () => {}};
    made.push(el);
    return el;
  };
  vi.stubGlobal('window', page);
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      hidden: false,
      createElement: element,
      body: {append() {}},
      // No window is open.
      querySelector: () => null,
    }),
  );
  vi.stubGlobal('HTMLButtonElement', class {});

  const world = bareWorld(2);
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const publish = (): void => {
    writer.publish(
      [...world.units.values()].map(u => unitRow(u)),
      1,
    );
    reader.poll(0);
  };
  const buildings = new Map<EntityId, ReturnType<typeof previewBuilding>>();
  const map = world.map;

  const spot = (id: EntityId): {x: number; y: number} | null => {
    const u = world.units.get(id);
    return u ? {x: u.x * PX, y: u.y * PX} : null;
  };
  const unitsInRect = (x0: number, y0: number, x1: number, y1: number) =>
    [...world.units.keys()].filter(id => {
      const s = spot(id)!;
      return (
        s.x >= Math.min(x0, x1) &&
        s.x <= Math.max(x0, x1) &&
        s.y >= Math.min(y0, y1) &&
        s.y <= Math.max(y0, y1)
      );
    });
  const view: Partial<MatchView> = {
    pick(px, py) {
      const x = px / PX;
      const y = py / PX;
      const tileX = Math.floor(x);
      const tileY = Math.floor(y);
      const near = unitsInRect(px - 6, py - 6, px + 6, py + 6)[0] ?? -1;
      return {
        x,
        y,
        tileX,
        tileY,
        unitId: near,
        buildingId: map.buildingAt[tileY * map.size + tileX]!,
      };
    },
    unitsInRect,
    screenOf: spot,
    setSelection: () => {},
    setGhost: next => (ghost = next),
    setPlacing: () => {},
    setReach: () => {},
    setWorkMarks: tiles => (lit = tiles),
    setHover: () => {},
    focusOn: () => {},
    holdCamera: held => (cameraHeld = held),
    fog: () => fog,
    // The mirror's, as no fog of the view's own cuts it here.
    building: id => buildings.get(id),
    turn: steps => void turns.push(steps),
    faceStart: () => void turns.push('start'),
  };
  /** What the camera was asked to turn by, in steps, or back to the start. */
  const turns: (number | 'start')[] = [];
  /** Whether the controls have taken the drag from the camera. */
  let cameraHeld = false;
  /** The building the view was last told to show in hand. */
  let ghost: Parameters<MatchView['setGhost']>[0] = null;
  let fog: ReturnType<MatchView['fog']> = null;
  /** The tiles a work area being moved lights. */
  let lit: readonly number[] | null = null;

  const sent: SimCommand[] = [];
  let paused = 0;
  const controls = new Controls({
    canvas: canvas as unknown as HTMLCanvasElement,
    view: view as MatchView,
    ...(faceHome ? {faceHome} : {}),
    mirror: {map, buildings} as unknown as WorldMirror,
    units: reader,
    send: commands => sent.push(...commands),
    togglePause: () => void paused++,
    canOrder,
  });

  const fire = (type: string, props: object): void => {
    const event = Object.assign(new Event(type), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      shiftKey: false,
      ...props,
    });
    canvas.dispatchEvent(event);
  };
  /** Press a key; `from` is the element it is pressed in. True if the game
   * kept it from the browser. */
  const key = (letter: string, props: object = {}, from?: object): boolean => {
    const event = Object.assign(new Event('keydown', {cancelable: true}), {
      key: letter,
      code: letter.length === 1 ? `Key${letter.toUpperCase()}` : letter,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      ...props,
    });
    if (from) Object.defineProperty(event, 'target', {value: from});
    page.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return {
    controls,
    canvas,
    sent,
    key,
    turns,
    /** Whether the select band is showing. */
    bandShown: () => made[0]!.hidden === false,
    /** Whether the camera has been told to keep still. */
    cameraHeld: () => cameraHeld,
    ghost: () => ghost,
    /** The window loses focus, or the page is hidden. */
    blur: () => page.dispatchEvent(new Event('blur')),
    hide(): void {
      (document as unknown as {hidden: boolean}).hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    /** Press each letter in turn. */
    type(letters: string): void {
      for (const letter of letters) key(letter);
    },
    paused: () => paused,
    fire,
    man(x: number, y: number, kind: Kind = ashigaru, owner = ME): EntityId {
      const u = spawnUnit(world, kind, owner, O + x + 0.5, O + y + 0.5);
      publish();
      return u.id;
    },
    /** Draw fog with everything explored and nothing in sight. */
    fogOver(): void {
      const tiles = map.size * map.size;
      fog = {
        visible: new Uint8Array(tiles),
        explored: new Uint8Array(tiles).fill(1),
        revision: 1,
      };
    },
    unit: (id: EntityId) => world.units.get(id)!,
    /** A unit is gone from the map: dead and buried. */
    gone(id: EntityId): void {
      world.units.delete(id);
      publish();
    },
    lit: () => lit,
    map,
    publish,
    building(
      id: EntityId,
      x: number,
      y: number,
      owner: number,
      type: BuildingType = BuildingTypeId.watchtower,
    ): ReturnType<typeof previewBuilding> {
      const b = previewBuilding(id, type, owner, O + x, O + y);
      buildings.set(id, b);
      map.buildingAt[(O + y) * map.size + O + x] = id;
      return b;
    },
    click(x: number, y: number, props: object = {}): void {
      fire('pointerdown', {...at(x, y), ...props});
      fire('pointerup', {...at(x, y), ...props});
    },
    right(x: number, y: number, props: object = {}): void {
      fire('pointerdown', {...at(x, y), button: 2, ...props});
    },
    tap(x: number, y: number): void {
      fire('pointerdown', {...at(x, y), pointerType: 'touch'});
      fire('pointerup', {...at(x, y), pointerType: 'touch'});
    },
    /** Select every one of mine in the top left. */
    selectAll(): void {
      fire('pointerdown', at(0, 0));
      fire('pointerup', at(12, 12));
    },
  };
}

/** A screen point this far from the middle of the woodcutter a press on tile
 * (x, y) holds, in tiles. */
function beside(x: number, y: number, dx: number, dy: number) {
  const {clientX, clientY} = at(x, y);
  // The 1x1 footprint's middle: its corner is rounded from the press.
  const cx = (Math.round(clientX / PX - 0.5) + 0.5) * PX;
  const cy = (Math.round(clientY / PX - 0.5) + 0.5) * PX;
  return {clientX: cx + dx * PX, clientY: cy + dy * PX};
}

const tile = (x: number, y: number) => ({x: O + x, y: O + y});
/** Where an order at a building goes: the tile at its middle, whatever size
 * the building is. */
const middle = (x: number, y: number) => {
  const half = Math.floor(buildingDef(BuildingTypeId.watchtower).size / 2);
  return tile(x + half, y + half);
};

let live: Controls | undefined;
let now = 1000;
beforeEach(() => {
  resetMatchState();
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  live?.dispose();
  live = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(canOrder = true) {
  const h = harness(canOrder);
  live = h.controls;
  return h;
}

/** A spearman and a carrier of mine, both selected. */
function mixed() {
  const h = setup();
  const soldier = h.man(5, 5);
  const carrier = h.man(7, 5, settler);
  h.selectAll();
  expect(selectedUnits()).toEqual([soldier, carrier]);
  return {...h, soldier, carrier, both: [soldier, carrier]};
}

describe('the right button', () => {
  it('walks everybody there, and queues with Shift', () => {
    const h = mixed();
    h.right(30, 40);
    h.right(31, 41, {shiftKey: true});
    expect(h.sent).toEqual([
      {kind: K.moveUnits, unitIds: h.both, ...tile(30, 40), queue: false},
      {kind: K.moveUnits, unitIds: h.both, ...tile(31, 41), queue: true},
    ]);
  });

  it('sends only the soldiers at an enemy', () => {
    const h = mixed();
    const foe = h.man(20, 20, ashigaru, THEM);
    h.right(20, 20);
    expect(h.sent).toEqual([
      {kind: K.attackTarget, unitIds: [h.soldier], targetId: foe},
    ]);
  });

  it('queues an attack-move onto an enemy rather than pinning it now', () => {
    const h = mixed();
    h.man(20, 20, ashigaru, THEM);
    h.right(20, 20, {shiftKey: true});
    expect(h.sent).toEqual([
      {
        kind: K.attackMove,
        unitIds: [h.soldier],
        ...tile(20, 20),
        queue: true,
        half: false,
      },
    ]);
  });

  it('attacks an enemy building', () => {
    const h = mixed();
    h.building(900, 20, 20, THEM);
    h.right(20, 20);
    expect(h.sent).toEqual([
      {kind: K.attackTarget, unitIds: [h.soldier], targetId: 900},
    ]);
  });

  it('attack-moves onto a building only remembered in the fog', () => {
    const h = mixed();
    h.building(900, 20, 20, THEM);
    h.fogOver();
    h.right(20, 20);
    expect(h.sent).toEqual([
      {
        kind: K.attackMove,
        unitIds: [h.soldier],
        ...middle(20, 20),
        queue: false,
        half: false,
      },
    ]);
  });

  it('only walks to what is your vassal’s', () => {
    const h = mixed();
    const world = bareWorld(2);
    world.players[THEM]!.lord = ME;
    setPlayers(snapPlayers(world));
    h.man(20, 20, ashigaru, THEM);
    h.building(900, 30, 30, THEM);
    h.right(20, 20);
    h.right(30, 30);
    expect(h.sent).toEqual([
      {kind: K.moveUnits, unitIds: h.both, ...tile(20, 20), queue: false},
      {kind: K.moveUnits, unitIds: h.both, ...middle(30, 30), queue: false},
    ]);
  });

  it('never sends carriers alone at anybody', () => {
    const h = setup();
    const carrier = h.man(7, 5, settler);
    h.selectAll();
    h.man(20, 20, ashigaru, THEM);
    h.right(20, 20);
    expect(h.sent).toEqual([
      {kind: K.moveUnits, unitIds: [carrier], ...tile(20, 20), queue: false},
    ]);
  });

  it('orders nothing with nobody selected', () => {
    const h = setup();
    h.right(20, 20);
    expect(h.sent).toEqual([]);
  });
});

describe('armed orders', () => {
  it('A, then a click, attack-moves everybody once', () => {
    const h = mixed();
    h.key('a');
    expect(orderMode()).toBe('attack');
    h.click(30, 40);
    expect(h.sent).toEqual([
      {
        kind: K.attackMove,
        unitIds: h.both,
        ...tile(30, 40),
        queue: false,
        half: false,
      },
    ]);
    expect(orderMode()).toBeNull();
    expect(selectedUnits()).toEqual(h.both);
  });

  it('queues when the click that spends it holds Shift', () => {
    const h = mixed();
    h.key('a');
    h.click(30, 40, {shiftKey: true});
    expect(h.sent[0]).toMatchObject({kind: K.attackMove, queue: true});
    expect(orderMode()).toBeNull();
  });

  it('A on an enemy attacks that one', () => {
    const h = mixed();
    const foe = h.man(20, 20, ashigaru, THEM);
    h.key('a');
    h.click(20, 20);
    expect(h.sent).toEqual([
      {kind: K.attackTarget, unitIds: [h.soldier], targetId: foe},
    ]);
  });

  it('R, then a click on a rival paddy or store in sight, sends the soldiers to take its rice', () => {
    const h = mixed();
    h.building(900, 20, 20, THEM, BuildingTypeId.ricePaddy);
    h.building(901, 30, 30, THEM, BuildingTypeId.granary);
    h.key('r');
    expect(orderMode()).toBe('raid');
    h.click(20, 20);
    expect(orderMode()).toBeNull();
    h.key('r');
    h.click(30, 30, {shiftKey: true});
    expect(h.sent).toEqual([
      {kind: K.plunder, unitIds: [h.soldier], buildingId: 900},
      {kind: K.plunder, unitIds: [h.soldier], buildingId: 901},
    ]);
  });

  it('R takes from nothing but a rival paddy or store in sight', () => {
    const h = mixed();
    h.building(900, 20, 20, THEM);
    h.building(901, 30, 30, ME, BuildingTypeId.granary);
    h.building(902, 40, 40, THEM, BuildingTypeId.granary);
    h.man(50, 50, ashigaru, THEM);
    for (const [x, y] of [
      [20, 20],
      [30, 30],
      [50, 50],
      [10, 40],
    ] as const) {
      h.key('r');
      h.click(x, y);
      expect(orderMode()).toBeNull();
    }
    h.fogOver();
    h.key('r');
    h.click(40, 40);
    expect(h.sent).toEqual([]);
  });

  it('R arms only for soldiers', () => {
    const h = setup();
    h.man(7, 5, settler);
    h.selectAll();
    h.key('r');
    expect(orderMode()).toBeNull();
  });

  it('R takes nothing for a vassal', () => {
    const v = mixed();
    const world = bareWorld(2);
    world.players[ME]!.lord = THEM;
    setPlayers(snapPlayers(world));
    v.building(900, 20, 20, THEM, BuildingTypeId.granary);
    v.key('r');
    v.click(20, 20);
    expect(v.sent).toEqual([]);
  });

  it('M walks and P patrols, even onto an enemy’s spot', () => {
    const h = mixed();
    h.man(20, 20, ashigaru, THEM);
    h.key('m');
    h.click(20, 20);
    h.key('p');
    h.click(21, 21, {shiftKey: true});
    expect(h.sent.map(c => c.kind)).toEqual([K.moveUnits, K.patrol]);
    expect(h.sent[1]).toMatchObject({queue: true});
  });

  it('the right button and Escape disarm without an order', () => {
    const h = mixed();
    h.key('a');
    h.right(30, 40);
    expect(orderMode()).toBeNull();
    h.key('p');
    h.key('Escape');
    expect(orderMode()).toBeNull();
    // That Escape did no more than disarm.
    expect(selectedUnits()).toEqual(h.both);
    expect(h.sent).toEqual([]);
  });

  it('cannot be armed with nobody selected, and lapses with them', () => {
    const h = setup();
    h.key('a');
    expect(orderMode()).toBeNull();
    h.man(5, 5);
    h.selectAll();
    h.key('a');
    h.controls.recall(3); // no such group: nothing changes
    expect(orderMode()).toBe('attack');
    h.key('Escape');
    h.key('a');
    h.key('Escape');
    h.key('Escape');
    expect(selectedUnits()).toEqual([]);
    expect(orderMode()).toBeNull();
  });
});

describe('Escape in full screen', () => {
  it('leaves only on a fresh press with nothing left to back out of', () => {
    const h = mixed();
    const exit = vi.fn(async () => {});
    Object.assign(document, {fullscreenElement: {}, exitFullscreen: exit});
    h.key('a');
    h.key('Escape'); // disarms
    h.key('Escape'); // lets the people go
    h.key('Escape', {repeat: true});
    expect(selectedUnits()).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
    h.key('Escape');
    expect(exit).toHaveBeenCalledOnce();
  });
});

describe('hold and stop', () => {
  it('H goes at once to the soldiers alone, and disarms', () => {
    const h = mixed();
    h.key('a');
    h.key('h');
    expect(h.sent).toEqual([{kind: K.holdPosition, unitIds: [h.soldier]}]);
    expect(orderMode()).toBeNull();
  });

  it('S goes to everybody selected', () => {
    const h = mixed();
    h.key('s');
    expect(h.sent).toEqual([{kind: K.stopUnits, unitIds: h.both}]);
  });

  it('H does nothing with no soldier in hand', () => {
    const h = setup();
    h.man(7, 5, settler);
    h.selectAll();
    h.key('h');
    expect(h.sent).toEqual([]);
  });

  it('reads the letter on the keycap, whatever the layout', () => {
    // Dvorak: the key where QWERTY has A types a; where it has S, o.
    expect(keyLetter({key: 'a', code: 'KeyA'})).toBe('A');
    expect(keyLetter({key: 's', code: 'Semicolon'})).toBe('S');
    expect(keyLetter({key: 'Dead', code: 'KeyP'})).toBe('P');
  });
});

describe('send out', () => {
  /** Two of mine inside a tower, one outside, the army counted. */
  function garrisoned() {
    const h = setup();
    const outside = h.man(5, 5);
    h.building(100, 20, 20, ME).garrison = 2;
    now += 1000;
    h.controls.frame(now);
    return {...h, outside};
  }

  it('O orders everyone out, and selects only those who come out', () => {
    const h = garrisoned();
    h.click(5, 5);
    expect(selectedUnits()).toEqual([h.outside]);
    h.key('o');
    expect(h.sent).toEqual([{kind: K.ungarrisonAll}]);
    expect(selectedUnits()).toEqual([]);
    // They come out over the next frames, at the door.
    const first = h.man(19, 20);
    h.controls.frame(++now);
    expect(selectedUnits()).toEqual([first]);
    const second = h.man(19, 21);
    h.controls.frame(++now);
    expect(selectedUnits()).toEqual([first, second]);
    // All out: a soldier who turns up later is nobody's business.
    h.man(30, 30);
    h.controls.frame(++now);
    expect(selectedUnits()).toEqual([first, second]);
  });

  it('leaves a selection the player has made since alone', () => {
    const h = garrisoned();
    h.key('o');
    h.man(19, 20);
    h.controls.frame(++now);
    h.click(5, 5);
    h.man(19, 21);
    h.controls.frame(++now);
    expect(selectedUnits()).toEqual([h.outside]);
  });

  it('goes on gathering when one who came out dies', () => {
    const h = garrisoned();
    h.key('o');
    const first = h.man(19, 20);
    h.controls.frame(++now);
    h.gone(first);
    h.controls.frame(++now);
    const second = h.man(19, 21);
    h.controls.frame(++now);
    expect(selectedUnits()).toEqual([second]);
  });

  it('gives up on those who never come out', () => {
    const h = garrisoned();
    h.key('o');
    now += 60_000;
    h.controls.frame(now);
    h.man(19, 20);
    h.controls.frame(++now);
    expect(selectedUnits()).toEqual([]);
  });

  it('orders nothing with nobody inside, or in playback', () => {
    const h = setup();
    h.man(5, 5);
    h.key('o');
    expect(h.sent).toEqual([]);
    const replay = setup(false);
    replay.building(100, 20, 20, ME).garrison = 2;
    now += 1000;
    replay.controls.frame(now);
    replay.key('o');
    expect(replay.sent).toEqual([]);
  });
});

describe('taps', () => {
  function tapped() {
    const h = setup();
    const soldier = h.man(5, 5);
    h.tap(5, 5);
    expect(selectedUnits()).toEqual([soldier]);
    return {...h, soldier};
  }
  const half = {kind: K.attackMove, queue: false, half: true};

  it('a tap on the ground is a half attack-move', () => {
    const h = tapped();
    h.tap(30, 40);
    expect(h.sent).toEqual([{...half, unitIds: [h.soldier], ...tile(30, 40)}]);
    expect(selectedUnits()).toEqual([h.soldier]);
  });

  it('a second tap there is a full one, at the first tap’s tile', () => {
    const h = tapped();
    h.tap(30, 40);
    now += 200;
    // Two tiles are 20 px apart: near enough to be the same spot.
    h.tap(32, 40);
    expect(h.sent[1]).toEqual({
      ...half,
      unitIds: [h.soldier],
      ...tile(30, 40),
      half: false,
    });
  });

  it('a later tap, or one further off, is a new half order', () => {
    const h = tapped();
    h.tap(30, 40);
    now += 400;
    h.tap(30, 40);
    now += 100;
    h.tap(34, 40);
    expect(h.sent).toHaveLength(3);
    expect(h.sent.every(c => c.kind === K.attackMove && c.half)).toBe(true);
  });

  it('opens your own building instead of marching onto it', () => {
    const h = tapped();
    h.building(900, 30, 40, ME);
    h.tap(30, 40);
    expect(h.sent).toEqual([]);
    expect(selectedUnits()).toEqual([]);
  });

  it('a dragging finger orders nothing', () => {
    const h = tapped();
    const touch = {pointerType: 'touch'};
    h.fire('pointerdown', {...at(30, 40), ...touch});
    h.fire('pointermove', {...at(36, 40), ...touch});
    h.fire('pointerup', {...at(36, 40), ...touch});
    expect(h.sent).toEqual([]);
    expect(selectedUnits()).toEqual([h.soldier]);
    // Its drag was the camera's all along.
    expect(h.cameraHeld()).toBe(false);
  });

  it('an armed order takes a finger’s spot only when it lifts still', () => {
    const h = tapped();
    const touch = {pointerType: 'touch'};
    h.key('a');
    h.fire('pointerdown', {...at(30, 40), ...touch});
    expect(h.sent).toEqual([]);
    h.fire('pointerup', {...at(30, 40), ...touch});
    expect(h.sent[0]).toMatchObject({kind: K.attackMove, half: false});
  });
});

describe('minimap orders', () => {
  const spot = {x: O + 30.7, y: O + 42.2};
  const click = (h: ReturnType<typeof setup>, secondary: boolean, q = false) =>
    h.controls.orderAtMapPoint(spot.x, spot.y, secondary, 5, 5, q);

  it('the right button sends a plain move, queued with Shift', () => {
    const h = mixed();
    click(h, true);
    click(h, true, true);
    expect(h.sent).toEqual([
      {kind: K.moveUnits, unitIds: h.both, ...tile(30, 42), queue: false},
      {kind: K.moveUnits, unitIds: h.both, ...tile(30, 42), queue: true},
    ]);
  });

  it('a click spends an armed order; the right button cancels it', () => {
    const h = mixed();
    h.key('p');
    expect(h.controls.orderArmed()).toBe(true);
    click(h, false);
    expect(h.sent[0]).toMatchObject({kind: K.patrol, ...tile(30, 42)});
    expect(orderMode()).toBeNull();
    h.key('a');
    click(h, true);
    expect(orderMode()).toBeNull();
    expect(h.sent).toHaveLength(1);
  });

  it('keeps an order inside the play square', () => {
    const h = mixed();
    h.controls.orderAtMapPoint(O + 64, 0, true, 5, 5, false);
    expect(h.sent[0]).toMatchObject({x: O + 63, y: O});
  });
});

describe('abilities', () => {
  const {samurai, musketeer} = UnitTypeId;
  const use = {kind: K.useAbility, x: 0, y: 0};

  it('W braces the spearmen and C charges the samurai, at once', () => {
    const h = setup();
    const spear = h.man(5, 5);
    const rider = h.man(7, 5, samurai);
    h.selectAll();
    h.key('w');
    h.key('c');
    expect(h.sent).toEqual([
      {...use, ability: Ability.spearWall, unitIds: [spear]},
      {...use, ability: Ability.charge, unitIds: [rider]},
    ]);
  });

  it('V, then a click, volleys the musketeers at that spot', () => {
    const h = setup();
    h.man(5, 5);
    const gunner = h.man(7, 5, musketeer);
    h.selectAll();
    h.key('v');
    expect(orderMode()).toBe('volley');
    h.click(30, 40);
    expect(h.sent).toEqual([
      {
        kind: K.useAbility,
        ability: Ability.volley,
        unitIds: [gunner],
        ...tile(30, 40),
      },
    ]);
    expect(orderMode()).toBeNull();
  });

  it('V arms nothing without a musketeer', () => {
    const h = mixed();
    h.key('v');
    expect(orderMode()).toBeNull();
  });

  it('keys for abilities nobody selected has do nothing', () => {
    const h = mixed();
    h.key('c');
    expect(h.sent).toEqual([]);
  });
});

describe('your own military building', () => {
  it('takes the soldiers in on the right button, and walks with Shift', () => {
    const h = mixed();
    h.building(900, 20, 20, ME);
    h.right(20, 20);
    h.right(20, 20, {shiftKey: true});
    expect(h.sent).toEqual([
      {kind: K.garrison, unitIds: [h.soldier], buildingId: 900},
      {kind: K.moveUnits, unitIds: h.both, ...middle(20, 20), queue: true},
    ]);
  });
});

describe('the card', () => {
  it('picks one by its portrait, and drops one with Shift', () => {
    const h = mixed();
    h.controls.pickUnit(h.carrier, true);
    expect(selectedUnits()).toEqual([h.soldier]);
    h.controls.pickUnit(h.carrier, false);
    expect(selectedUnits()).toEqual([h.carrier]);
  });

  it('selects the whole army, or one type of it', () => {
    const h = setup();
    const spear = h.man(5, 5);
    h.man(7, 5, settler);
    const rider = h.man(30, 30, UnitTypeId.samurai);
    h.man(31, 30, UnitTypeId.samurai, THEM);
    h.controls.selectArmy();
    expect(selectedUnits()).toEqual([spear, rider]);
    h.controls.selectArmy(UnitTypeId.samurai);
    expect(selectedUnits()).toEqual([rider]);
  });
});

describe('playback', () => {
  it('still selects and lets go by touch, which are not orders', () => {
    const h = setup(false);
    const man = h.man(5, 5);
    const touch = {pointerType: 'touch'};
    h.controls.armBand(true);
    h.fire('pointerdown', {...at(2, 2), ...touch});
    h.fire('pointermove', {...at(12, 12), ...touch});
    h.fire('pointerup', {...at(12, 12), ...touch});
    expect(selectedUnits()).toEqual([man]);
    expect(underWay()).toBe(true);
    expect(h.controls.back()).toBe(true);
    expect(selectedUnits()).toEqual([]);
    expect(h.sent).toEqual([]);
  });

  it('takes no orders and arms none', () => {
    const h = setup(false);
    h.man(5, 5);
    h.selectAll();
    h.key('a');
    h.key('s');
    h.right(30, 40);
    expect(orderMode()).toBeNull();
    expect(h.sent).toEqual([]);
  });
});

describe('the camera’s turning keys', () => {
  it('turn it left and right a step, and back to the start', () => {
    const h = setup();
    expect(h.key('q')).toBe(true);
    h.key('e');
    h.key('e', {repeat: true});
    h.key('n');
    expect(h.turns).toEqual([-1, 1, 1, 'start']);
  });

  it('go home with N when the shell says where home is', () => {
    let home = 0;
    const h = harness(true, () => void home++);
    live = h.controls;
    h.key('e');
    h.key('n');
    expect(home).toBe(1);
    // The shell's faceHome does the turn; the view is not asked twice.
    expect(h.turns).toEqual([1]);
  });

  it('turn it with people selected, whose orders have other letters', () => {
    const h = mixed();
    h.type('qen');
    expect(h.turns).toEqual([-1, 1, 'start']);
    expect(h.sent).toEqual([]);
    expect(orderMode()).toBeNull();
  });

  it('are a build chord’s letters while it lasts', () => {
    const h = setup();
    h.type('bmq');
    expect(placing()).toBe(BuildingTypeId.quarry);
    expect(h.turns).toEqual([]);
  });

  it('are the browser’s with Ctrl, Meta or Alt, and a text field’s', () => {
    const h = setup();
    h.key('q', {ctrlKey: true});
    h.key('e', {metaKey: true});
    h.key('n', {altKey: true});
    h.key('q', {}, {tagName: 'INPUT'});
    expect(h.turns).toEqual([]);
  });
});

describe('build keys', () => {
  const {woodcutter, fishery, smithy, castleTown, watchtower} = BuildingTypeId;

  it('B, a category and a building picks it up, and turns the menu', () => {
    const h = setup();
    h.type('bfr');
    expect(placing()).toBe(BuildingTypeId.ricePaddy);
    expect(menuTab()).toBe(Tab.food);
    expect(buildChord()).toBeNull();
  });

  it('shows how far the chord has got', () => {
    const h = setup();
    h.key('b');
    expect(buildChord()).toEqual({tab: null});
    h.key('a');
    expect(buildChord()).toEqual({tab: Tab.military});
    expect(menuTab()).toBe(Tab.military);
    h.key('w');
    expect(placing()).toBe(watchtower);
  });

  it('puts the building down with the next click', () => {
    const h = setup();
    h.type('bmw');
    h.click(30, 40);
    expect(h.sent).toMatchObject([{kind: K.build, building: woodcutter}]);
    expect(placing()).toBeNull();
  });

  it('takes its letters from the unit orders while it lasts', () => {
    const h = mixed();
    // A castle opens every tier.
    setOwnedTypes(new Set([BuildingTypeId.castle]));
    // A, M, C, P, S, H, V and W would all be orders to this selection.
    for (const [chord, building] of [
      ['baw', watchtower],
      ['bap', BuildingTypeId.powderMill],
      ['bac', BuildingTypeId.castle],
      ['bms', smithy],
      ['bch', BuildingTypeId.teaHouse],
      ['btm', BuildingTypeId.market],
    ] as const) {
      h.type(chord);
      expect(placing(), chord).toBe(building);
    }
    expect(h.sent).toEqual([]);
    expect(orderMode()).toBeNull();
    expect(selectedUnits()).toEqual(h.both);
    // And gives them back.
    h.key('s');
    expect(h.sent).toMatchObject([{kind: K.stopUnits}]);
  });

  it('turns the building in hand with R, and the next one starts over', () => {
    const h = setup();
    h.type('bmwr');
    h.click(30, 40);
    expect(h.sent).toMatchObject([{kind: K.build, facing: 1, angle: 192}]);
    h.type('bmw');
    expect(placingAngle()).toBe(0);
    h.type('rrrr');
    expect(placingAngle()).toBe(0);
    h.type('rbmq');
    expect(placing()).toBe(BuildingTypeId.quarry);
    expect(placingAngle()).toBe(0);
  });

  it('turns the building in hand with R even with soldiers selected, and raids once it is put away', () => {
    const h = mixed();
    h.type('bmw');
    h.key('r');
    expect(placingAngle()).not.toBe(0);
    expect(orderMode()).toBeNull();
    setPlacing(null);
    h.key('r');
    expect(orderMode()).toBe('raid');
  });

  describe('dragged', () => {
    /** Press on tile (30, 40) with a woodcutter in hand. */
    const press = (props: object = {}, keys = 'bmw') => {
      const h = setup();
      h.type(keys);
      h.fire('pointerdown', {...at(30, 40), ...props});
      const to = (dx: number, dy: number, more: object = {}): void =>
        h.fire('pointermove', {
          ...beside(30, 40, dx, dy),
          buttons: 1,
          ...props,
          ...more,
        });
      const lift = (more: object = {}): void =>
        h.fire('pointerup', {...at(33, 43), ...props, ...more});
      return {h, to, lift};
    };

    it('turns its door after the pointer, and builds there on release', () => {
      const {h, to, lift} = press();
      expect(h.sent).toEqual([]);
      // The drag is the building's, not the camera's.
      expect(h.cameraHeld()).toBe(true);
      to(2, 2);
      expect(placingAngle()).toBe(32);
      to(-3, 1);
      lift();
      expect(h.cameraHeld()).toBe(false);
      expect(h.sent).toMatchObject([
        {kind: K.build, ...tile(30, 40), facing: 1, angle: 205},
      ]);
      expect(placing()).toBeNull();
    });

    it('goes to a quarter it comes near', () => {
      const {h, to, lift} = press();
      to(3, 0.2);
      lift();
      expect(h.sent).toMatchObject([{facing: 3, angle: 64}]);
    });

    it('keeps the angle in hand where the drag is under a few pixels', () => {
      const h = setup();
      h.type('bmwr');
      h.fire('pointerdown', at(30, 40));
      h.fire('pointermove', {
        clientX: at(30, 40).clientX + 3,
        clientY: at(30, 40).clientY,
        buttons: 1,
      });
      h.fire('pointerup', at(30, 40));
      expect(h.sent).toMatchObject([{...tile(30, 40), facing: 1, angle: 192}]);
    });

    it.each(['escape', 'right', 'blur'])(
      'is called off by %s, and stays in hand',
      off => {
        const {h, to, lift} = press({}, 'bmwr');
        to(2, 2);
        if (off === 'escape') h.key('Escape');
        else if (off === 'right') to(2, 2, {button: 2, buttons: 3});
        else h.blur();
        // The camera has its drags back at once, before the button is up.
        expect(h.cameraHeld()).toBe(false);
        lift();
        expect(h.sent).toEqual([]);
        expect(placing()).toBe(woodcutter);
        expect(placingAngle()).toBe(192);
      },
    );

    it('keeps its angle for the next with Shift', () => {
      const {h, to, lift} = press();
      to(2, 2);
      lift({shiftKey: true});
      expect(placing()).toBe(woodcutter);
      h.click(20, 20, {shiftKey: true});
      expect(h.sent).toMatchObject([{angle: 32}, {angle: 32}]);
      // R goes on to the quarter ahead.
      h.key('r');
      expect(placingAngle()).toBe(0);
    });

    describe('under a finger', () => {
      const touch = {pointerType: 'touch'};
      /** A woodcutter in hand, pinned by a tap on tile (30, 40). */
      const pinned = () => {
        const h = setup();
        h.type('bmw');
        h.tap(30, 40);
        return h;
      };
      /** A finger down on the pinned building, and what it does next. */
      const hold = (h: ReturnType<typeof setup>) => {
        h.fire('pointerdown', {...at(30, 40), ...touch});
        return {
          to: (dx: number, dy: number): void =>
            h.fire('pointermove', {...beside(30, 40, dx, dy), ...touch}),
          lift: (): void => h.fire('pointerup', {...at(33, 43), ...touch}),
        };
      };

      it('a drag is the camera’s, and pins nothing', () => {
        const h = setup();
        h.type('bmw');
        h.fire('pointerdown', {...at(30, 40), ...touch});
        expect(h.cameraHeld()).toBe(false);
        h.fire('pointermove', {...at(36, 44), ...touch});
        h.fire('pointerup', {...at(36, 44), ...touch});
        expect(placingPin()).toBeNull();
        expect(placingAngle()).toBe(0);
        expect(h.sent).toEqual([]);
        expect(placing()).toBe(woodcutter);
        // And shows no building under a finger that has gone.
        h.controls.frame(now);
        expect(h.ghost()).toBeNull();
      });

      it('a tap pins it there to be seen, and another moves it', () => {
        const h = pinned();
        expect(placingPin()).toEqual(tile(30, 40));
        expect(h.sent).toEqual([]);
        h.controls.frame(now);
        expect(h.ghost()).toMatchObject({...tile(30, 40), ok: true});
        // The next tile is not the building: the pin goes there.
        h.tap(31, 40);
        expect(placingPin()).toEqual(tile(31, 40));
        expect(h.sent).toEqual([]);
        h.controls.frame(now);
        expect(h.ghost()).toMatchObject(tile(31, 40));
      });

      it('a tap on the pinned one builds it', () => {
        const h = pinned();
        h.tap(30, 40);
        expect(h.sent).toMatchObject([
          {kind: K.build, building: woodcutter, ...tile(30, 40), angle: 0},
        ]);
        expect(placing()).toBeNull();
        expect(placingPin()).toBeNull();
      });

      it('one that cannot stand there stays in hand, to be moved', () => {
        const h = setup();
        h.building(900, 30, 40, ME);
        h.type('bmw');
        h.tap(30, 40);
        h.controls.frame(now);
        expect(placingPin()).toEqual(tile(30, 40));
        expect(h.ghost()).toMatchObject({ok: false});
        expect(placingProblem()).not.toBeNull();
        // Neither a tap on it nor the HUD's button builds it.
        h.tap(30, 40);
        h.controls.buildPinned();
        expect(h.sent).toEqual([]);
        expect(placing()).toBe(woodcutter);
        expect(placingPin()).toEqual(tile(30, 40));
        // Moved to where it can stand, a tap on it builds it.
        h.tap(33, 40);
        h.controls.frame(now);
        expect(placingProblem()).toBeNull();
        h.tap(33, 40);
        expect(h.sent).toMatchObject([{kind: K.build, ...tile(33, 40)}]);
      });

      it('a larger one is its whole square, to the corners', () => {
        const h = setup();
        h.type('baw');
        expect(placing()).toBe(watchtower);
        h.tap(30, 40);
        const pin = placingPin()!;
        const {size} = buildingDef(watchtower);
        expect(size).toBe(2);
        const point = (dx: number, dy: number) => ({
          clientX: (pin.x + dx) * PX,
          clientY: (pin.y + dy) * PX,
          ...touch,
        });
        // A fifth of a tile past its side is not on it: the pin goes there.
        h.fire('pointerdown', point(size + 0.3, 1));
        h.fire('pointerup', point(size + 0.3, 1));
        expect(placingPin()).not.toEqual(pin);
        expect(h.sent).toEqual([]);
        h.tap(30, 40);
        expect(placingPin()).toEqual(pin);
        // Just inside a corner is on it: that tap builds it.
        h.fire('pointerdown', point(size - 0.05, size - 0.05));
        h.fire('pointerup', point(size - 0.05, size - 0.05));
        expect(h.sent).toMatchObject([
          {kind: K.build, building: watchtower, ...pin},
        ]);
      });

      it('a drag on the pinned one turns it where it stands', () => {
        const h = pinned();
        const finger = hold(h);
        expect(h.cameraHeld()).toBe(true);
        finger.to(0.5, 0.5);
        // Not far enough for a finger.
        expect(placingAngle()).toBe(0);
        finger.to(2, -2);
        finger.lift();
        // Turned, still pinned, and not built yet.
        expect(placingAngle()).toBe(96);
        expect(placingPin()).toEqual(tile(30, 40));
        expect(h.sent).toEqual([]);
        expect(h.cameraHeld()).toBe(false);
        h.tap(30, 40);
        expect(h.sent).toMatchObject([{...tile(30, 40), angle: 96}]);
      });

      it('a second finger calls the turn off, and the two pinch', () => {
        const h = pinned();
        const finger = hold(h);
        finger.to(2, 2);
        expect(placingAngle()).toBe(32);
        h.fire('pointerdown', {
          ...at(10, 10),
          ...touch,
          pointerId: 2,
          isPrimary: false,
        });
        expect(h.cameraHeld()).toBe(false);
        finger.lift();
        expect(placingAngle()).toBe(0);
        expect(placingPin()).toEqual(tile(30, 40));
        expect(h.sent).toEqual([]);
      });

      it('the HUD’s button builds the pinned one, and nothing with none', () => {
        const h = setup();
        h.type('bmw');
        h.controls.buildPinned();
        expect(h.sent).toEqual([]);
        h.tap(30, 40);
        h.key('r');
        h.controls.buildPinned();
        expect(h.sent).toMatchObject([
          {kind: K.build, ...tile(30, 40), angle: 192},
        ]);
        expect(placing()).toBeNull();
      });

      it('another building, or none, is pinned nowhere', () => {
        const h = pinned();
        h.type('bmq');
        expect(placingPin()).toBeNull();
        h.tap(30, 40);
        expect(placingPin()).toEqual(tile(30, 40));
        h.controls.back();
        expect(placing()).toBeNull();
        expect(placingPin()).toBeNull();
      });

      it('a mouse builds where it clicks, whatever a finger pinned', () => {
        const h = pinned();
        h.click(20, 20);
        expect(h.sent).toMatchObject([{kind: K.build, ...tile(20, 20)}]);
        expect(placingPin()).toBeNull();
      });
    });

    it('goes only by quarters for what the water holds square', () => {
      setOwnedTypes(new Set([BuildingTypeId.castle]));
      const {h, to, lift} = press({}, 'bff');
      expect(placing()).toBe(BuildingTypeId.fishery);
      to(3, 2);
      lift();
      expect(h.sent).toMatchObject([{facing: 3, angle: 64}]);
    });

    it('turns a field freely, as any other building', () => {
      setOwnedTypes(new Set([BuildingTypeId.castle]));
      const {h, to, lift} = press({}, 'bfr');
      expect(placing()).toBe(BuildingTypeId.ricePaddy);
      to(3, 2);
      lift();
      expect(h.sent).toMatchObject([{facing: 3, angle: 42}]);
    });
  });

  it('takes an armed order back only once a building is picked', () => {
    const h = mixed();
    h.type('abf');
    expect(orderMode()).toBe('attack');
    h.key('r');
    expect(orderMode()).toBeNull();
    expect(placing()).toBe(BuildingTypeId.ricePaddy);
  });

  it('ends on a letter that means nothing, and does nothing with it', () => {
    const h = mixed();
    h.type('bs');
    expect(buildChord()).toBeNull();
    // Within a category too.
    h.type('bfw');
    expect(buildChord()).toBeNull();
    expect(placing()).toBeNull();
    expect(h.sent).toEqual([]);
  });

  it('starts over on B', () => {
    const h = setup();
    h.type('bfbmw');
    expect(placing()).toBe(woodcutter);
  });

  it('steps back on Escape, then cancels, then goes on as ever', () => {
    const h = mixed();
    h.type('bmw');
    h.type('bf');
    h.key('Escape');
    expect(buildChord()).toEqual({tab: null});
    h.key('Escape');
    expect(buildChord()).toBeNull();
    // Neither of those touched what was in hand.
    expect(placing()).toBe(woodcutter);
    expect(selectedUnits()).toEqual(h.both);
    h.key('Escape');
    expect(placing()).toBeNull();
    h.key('Escape');
    expect(selectedUnits()).toEqual([]);
  });

  it('closes before an armed order does', () => {
    const h = mixed();
    h.type('ab');
    h.key('Escape');
    expect(buildChord()).toBeNull();
    expect(orderMode()).toBe('attack');
  });

  it('says what a locked building needs, and keeps what was in hand', () => {
    const h = setup();
    h.type('bmw');
    h.type('bms');
    expect(notice()).toBe('Smithy: Needs a fort');
    expect(placing()).toBe(woodcutter);
    expect(buildChord()).toBeNull();
    // The menu has turned to it, greyed.
    expect(menuTab()).toBe(buildingDef(smithy).tab);
  });

  it('says it again the next time', () => {
    const h = setup();
    h.type('bms');
    setNotice('');
    h.type('bms');
    expect(notice()).toBe('Smithy: Needs a fort');
  });

  it('gives every reason a building is locked', () => {
    const h = setup();
    h.type('btc');
    expect(notice()).toBe(
      'Castle town: Needs a castle. Needs the warrior class policy',
    );
    expect(placing()).not.toBe(castleTown);
  });

  it('opens with the tier, as the cards do', () => {
    const h = setup();
    expect(buildingDef(smithy).tier).toBe(Tier.domain);
    setOwnedTypes(new Set([BuildingTypeId.fort]));
    h.type('bms');
    expect(placing()).toBe(smithy);
    expect(notice()).toBe('');
  });

  it('leaves the browser its chords, and takes its own letters', () => {
    const h = setup();
    for (const held of ['ctrlKey', 'metaKey', 'altKey']) {
      expect(h.key('b', {[held]: true})).toBe(false);
      expect(buildChord()).toBeNull();
    }
    expect(h.key('b')).toBe(true);
    expect(h.key('r', {metaKey: true})).toBe(false);
    expect(buildChord()).toEqual({tab: null});
    expect(h.key('f')).toBe(true);
    expect(h.key('f')).toBe(true);
    expect(placing()).toBe(fishery);
  });

  it('hears nothing typed into a field', () => {
    const h = setup();
    for (const field of [
      {tagName: 'INPUT'},
      {tagName: 'TEXTAREA'},
      {tagName: 'SELECT'},
      {tagName: 'DIV', isContentEditable: true},
    ]) {
      h.key('b', {}, field);
      expect(buildChord()).toBeNull();
    }
    h.key('b');
    h.key('f', {}, {tagName: 'INPUT'});
    expect(buildChord()).toEqual({tab: null});
  });

  it('outlasts Shift, the arrows and a pause', () => {
    const h = setup();
    h.key('B', {shiftKey: true});
    h.key('Shift', {code: 'ShiftLeft', shiftKey: true});
    expect(h.key('ArrowLeft')).toBe(false);
    h.key(' ', {code: 'Space'});
    expect(h.paused()).toBe(1);
    h.type('fr');
    expect(placing()).toBe(BuildingTypeId.ricePaddy);
  });

  it('ends on a number, which still does its group', () => {
    const h = mixed();
    h.key('1', {code: 'Digit1', ctrlKey: true});
    h.key('Escape');
    h.key('b');
    h.key('1', {code: 'Digit1'});
    expect(buildChord()).toBeNull();
    expect(selectedUnits()).toEqual(h.both);
  });

  it('counts a held key once', () => {
    const h = setup();
    h.key('b');
    h.key('b', {repeat: true});
    h.key('f');
    h.key('f', {repeat: true});
    expect(buildChord()).toEqual({tab: Tab.food});
    expect(placing()).toBeNull();
  });

  it('gives way to the mouse, but not to a camera drag', () => {
    const h = setup();
    h.key('b');
    h.fire('pointerdown', {...at(30, 40), button: 1});
    expect(buildChord()).not.toBeNull();
    h.click(30, 40);
    expect(buildChord()).toBeNull();
    h.key('b');
    h.right(30, 40);
    expect(buildChord()).toBeNull();
  });

  it('gives way to an order armed from the card', () => {
    const h = mixed();
    h.key('b');
    h.controls.arm('attack');
    expect(buildChord()).toBeNull();
  });

  it('does not open in playback, which builds nothing', () => {
    const h = setup(false);
    h.type('bfr');
    expect(buildChord()).toBeNull();
    expect(placing()).toBeNull();
  });
});

describe('a drag that is taken away', () => {
  /** A band half drawn over one of mine, with another already held. */
  function dragging() {
    const h = setup();
    const held = h.man(30, 30);
    h.man(5, 5);
    h.click(30, 30);
    expect(selectedUnits()).toEqual([held]);
    h.fire('pointerdown', at(0, 0));
    h.fire('pointermove', at(12, 12));
    expect(h.bandShown()).toBe(true);
    return {...h, held};
  }
  /** Whatever lets go afterwards changes nothing. */
  function stillNothing(h: ReturnType<typeof dragging>) {
    expect(h.bandShown()).toBe(false);
    h.fire('pointerup', at(12, 12));
    expect(h.bandShown()).toBe(false);
    expect(selectedUnits()).toEqual([h.held]);
  }

  it('pointercancel leaves no band and no half-made selection', () => {
    const h = dragging();
    h.fire('pointercancel', at(12, 12));
    stillNothing(h);
  });

  it('losing the pointer capture does the same', () => {
    const h = dragging();
    h.fire('lostpointercapture', at(12, 12));
    stillNothing(h);
  });

  it('Escape calls the band off and keeps what was held', () => {
    const h = dragging();
    h.key('Escape');
    stillNothing(h);
  });

  it('a window that loses focus calls it off', () => {
    const h = dragging();
    h.blur();
    stillNothing(h);
  });

  it('a hidden page calls it off', () => {
    const h = dragging();
    h.hide();
    stillNothing(h);
  });

  it('a second finger calls off the first', () => {
    const h = setup();
    const held = h.man(30, 30);
    h.man(5, 5);
    h.click(30, 30);
    const touch = {pointerType: 'touch'};
    h.fire('pointerdown', {...at(0, 0), ...touch});
    h.fire('pointerdown', {...at(20, 20), ...touch, isPrimary: false});
    h.fire('pointerup', {...at(0, 0), ...touch});
    expect(selectedUnits()).toEqual([held]);
    expect(h.sent).toEqual([]);
  });

  it('a band that finished is not undone by the capture letting go', () => {
    const h = setup();
    const a = h.man(5, 5);
    h.selectAll();
    h.fire('lostpointercapture', at(12, 12));
    expect(selectedUnits()).toEqual([a]);
  });

  it('the next drag starts clean after a cancelled one', () => {
    const h = dragging();
    h.fire('pointercancel', at(12, 12));
    h.selectAll();
    expect(selectedUnits()).toHaveLength(1);
    expect(h.bandShown()).toBe(false);
  });
});

describe('a work area', () => {
  /** A woodcutter of mine at (20, 20), selected, with one tree east of it. */
  function cutter(canOrder = true) {
    const h = setup(canOrder);
    h.building(900, 20, 20, ME, BuildingTypeId.woodcutter);
    h.map.node[(O + 20) * h.map.size + O + 28] = Node.tree;
    h.click(20, 20);
    expect(selectedBuilding()?.id).toBe(900);
    return h;
  }
  const order = (x: number, y: number) => ({
    kind: K.setWorkArea,
    buildingId: 900,
    ...tile(x, y),
  });
  /** Press and let go of the right button on a tile. */
  function putAt(h: ReturnType<typeof cutter>, x: number, y: number): void {
    h.right(x, y);
    h.fire('pointerup', {...at(x, y), button: 2});
  }

  it('goes where the right button is let go, lit while it is held', () => {
    const h = cutter();
    h.right(26, 20);
    h.controls.frame(now);
    expect(h.sent).toEqual([]);
    expect(h.lit()).toHaveLength(1);
    h.fire('pointermove', at(25, 23));
    h.fire('pointerup', {...at(25, 23), button: 2});
    expect(h.sent).toEqual([order(25, 23)]);
    now += 20;
    h.controls.frame(now);
    expect(h.lit()).toBeNull();
    // Held where it was ordered until the sim answers.
    expect(workAim()).toMatchObject({...tile(25, 23), moving: false});
  });

  it('stops at the edge of the circle it may be put in, and says so', () => {
    const h = cutter();
    putAt(h, 40, 20);
    putAt(h, 38, 38);
    expect(h.sent).toEqual([order(32, 20), order(28, 28)]);
    expect(notice()).toBe(WORK_AREA_FAR_WORDS);
  });

  it('comes home to a right click on the building', () => {
    const h = cutter();
    putAt(h, 26, 20);
    putAt(h, 20, 20);
    expect(h.sent.at(-1)).toEqual(order(20, 20));
  });

  it('is dragged by its ring, not by what lies inside', () => {
    const h = cutter();
    // Seven and a quarter tiles east of the middle: on the ring.
    h.fire('pointerdown', at(27.25, 20));
    h.fire('pointermove', at(30.25, 22));
    h.fire('pointerup', at(30.25, 22));
    expect(h.sent).toEqual([order(23, 22)]);
    expect(selectedBuilding()?.id).toBe(900);
  });

  it('leaves the corner of the square alone: the ring is round', () => {
    const h = cutter();
    h.fire('pointerdown', at(26, 26));
    h.fire('pointermove', at(29, 27));
    h.fire('pointerup', at(29, 27));
    expect(h.sent).toEqual([]);
  });

  it('is left where it was by Escape', () => {
    const h = cutter();
    h.right(26, 20);
    h.key('Escape');
    h.fire('pointerup', {...at(26, 20), button: 2});
    expect(h.sent).toEqual([]);
    expect(workAim()).toBeNull();
    expect(selectedBuilding()?.id).toBe(900);
  });

  it('is nobody’s to move while watching', () => {
    const h = cutter(false);
    putAt(h, 26, 20);
    expect(h.sent).toEqual([]);
  });

  it('is not offered for a building that stays put', () => {
    const h = setup();
    h.building(900, 20, 20, ME);
    h.click(20, 20);
    h.right(26, 20);
    expect(h.sent).toEqual([]);
  });
});

describe('a band armed for a finger', () => {
  const {woodcutter} = BuildingTypeId;
  const touch = {pointerType: 'touch'};
  /** Two spearmen of mine and a carrier further off, with the band armed. */
  function armed() {
    const h = setup();
    const near = [h.man(5, 5), h.man(8, 6)];
    const far = h.man(30, 30, settler);
    h.controls.armBand(true);
    expect(bandArm()).toBe(true);
    return {...h, near, far};
  }
  const drag = (
    h: ReturnType<typeof setup>,
    from: [number, number],
    to: [number, number],
  ): void => {
    h.fire('pointerdown', {...at(...from), ...touch});
    h.fire('pointermove', {...at(...to), ...touch});
  };

  it('draws the band, holds the camera, and selects who is inside', () => {
    const h = armed();
    drag(h, [2, 2], [12, 12]);
    expect(h.bandShown()).toBe(true);
    expect(h.cameraHeld()).toBe(true);
    h.fire('pointerup', {...at(12, 12), ...touch});
    expect(selectedUnits()).toEqual(h.near);
    expect(h.bandShown()).toBe(false);
    expect(h.cameraHeld()).toBe(false);
    expect(h.sent).toEqual([]);
  });

  it('is called off by Back while it is drawn, a step before it is disarmed', () => {
    const h = armed();
    drag(h, [2, 2], [12, 12]);
    expect(h.controls.back()).toBe(true);
    expect(h.bandShown()).toBe(false);
    expect(h.cameraHeld()).toBe(false);
    h.fire('pointerup', {...at(12, 12), ...touch});
    expect(selectedUnits()).toEqual([]);
    expect(bandArm()).toBe(true);
    expect(h.controls.back()).toBe(true);
    expect(bandArm()).toBe(false);
  });

  it('is for one drag: the next is the camera’s again', () => {
    const h = armed();
    drag(h, [2, 2], [12, 12]);
    h.fire('pointerup', {...at(12, 12), ...touch});
    expect(bandArm()).toBe(false);
    drag(h, [20, 20], [40, 40]);
    expect(h.bandShown()).toBe(false);
    expect(h.cameraHeld()).toBe(false);
    h.fire('pointerup', {...at(40, 40), ...touch});
    expect(selectedUnits()).toEqual(h.near);
  });

  it('takes the place of the people selected before', () => {
    const h = armed();
    h.tap(30, 30);
    expect(selectedUnits()).toEqual([h.far]);
    h.controls.armBand(true);
    drag(h, [2, 2], [12, 12]);
    h.fire('pointerup', {...at(12, 12), ...touch});
    expect(selectedUnits()).toEqual(h.near);
    // Nobody was sent anywhere by the drag.
    expect(h.sent).toEqual([]);
  });

  it('is spent by a tap, which is still a tap', () => {
    const h = armed();
    h.tap(30, 30);
    expect(selectedUnits()).toEqual([h.far]);
    expect(bandArm()).toBe(false);
  });

  it('is called off by a second finger, and waits for the next drag', () => {
    const h = armed();
    drag(h, [2, 2], [12, 12]);
    h.fire('pointerdown', {
      ...at(20, 20),
      ...touch,
      pointerId: 2,
      isPrimary: false,
    });
    expect(h.bandShown()).toBe(false);
    // The two are a pinch.
    expect(h.cameraHeld()).toBe(false);
    h.fire('pointerup', {...at(12, 12), ...touch});
    expect(selectedUnits()).toEqual([]);
    expect(bandArm()).toBe(true);
  });

  it('puts back the building in hand and the order that waited', () => {
    const h = setup();
    h.man(5, 5);
    h.selectAll();
    h.key('a');
    expect(orderMode()).toBe('attack');
    h.controls.armBand(true);
    expect(orderMode()).toBeNull();
    h.type('bmw');
    expect(placing()).toBe(woodcutter);
    h.controls.armBand(true);
    expect(placing()).toBeNull();
    expect(bandArm()).toBe(true);
  });

  it('gives way to an order armed after it, and to a building picked up', () => {
    const h = setup();
    h.man(5, 5);
    h.selectAll();
    h.controls.armBand(true);
    h.key('a');
    expect(bandArm()).toBe(false);
    expect(orderMode()).toBe('attack');
    h.key('Escape');
    h.controls.armBand(true);
    // The build menu's card, which only writes the store.
    setPlacing(woodcutter);
    h.controls.frame(now);
    expect(bandArm()).toBe(false);
    expect(placing()).toBe(woodcutter);
  });

  it('leaves a mouse its band as it was', () => {
    const h = armed();
    h.fire('pointerdown', at(2, 2));
    h.fire('pointermove', at(12, 12));
    expect(h.bandShown()).toBe(true);
    h.fire('pointerup', at(12, 12));
    expect(selectedUnits()).toEqual(h.near);
    // Armed for a finger, and still waiting for one.
    expect(bandArm()).toBe(true);
  });
});

describe('back', () => {
  it('goes out a step at a time, and says when there is nothing left', () => {
    const h = setup();
    /** A step back, which the HUD's button must have said there was. */
    const back = (): boolean => {
      const said = underWay();
      const went = h.controls.back();
      expect(said).toBe(went);
      return went;
    };
    expect(back()).toBe(false);
    h.man(5, 5);
    h.selectAll();
    h.key('a');
    expect(back()).toBe(true);
    expect(orderMode()).toBeNull();
    expect(selectedUnits()).toHaveLength(1);
    h.type('bmw');
    expect(back()).toBe(true);
    expect(placing()).toBeNull();
    expect(selectedUnits()).toHaveLength(1);
    h.controls.armBand(true);
    expect(back()).toBe(true);
    expect(bandArm()).toBe(false);
    expect(selectedUnits()).toHaveLength(1);
    expect(back()).toBe(true);
    expect(selectedUnits()).toEqual([]);
    // A chord goes a letter at a time, with nothing else under way.
    h.type('bm');
    expect(back()).toBe(true);
    expect(buildChord()).toEqual({tab: null});
    expect(back()).toBe(true);
    expect(buildChord()).toBeNull();
    expect(back()).toBe(false);
  });

  it('puts an open build menu away before it lets go of what is selected', () => {
    const h = setup();
    h.man(5, 5);
    h.selectAll();
    setBuildOpen(true);
    expect(underWay()).toBe(true);
    expect(h.controls.back()).toBe(true);
    expect(buildOpen()).toBe(false);
    expect(selectedUnits()).toHaveLength(1);
  });

  it('finds the build menu put away by the building picked from it', () => {
    setup();
    setBuildOpen(true);
    setPlacing(BuildingTypeId.woodcutter);
    expect(buildOpen()).toBe(false);
    // Putting the building back does not open it again.
    setPlacing(null);
    expect(buildOpen()).toBe(false);
  });

  it('is not held up by a finger that rests on the map', () => {
    const h = setup();
    const soldier = h.man(5, 5);
    h.tap(5, 5);
    expect(selectedUnits()).toEqual([soldier]);
    h.fire('pointerdown', {...at(30, 40), pointerType: 'touch'});
    expect(h.controls.back()).toBe(true);
    expect(selectedUnits()).toEqual([]);
  });

  it('lets go of a selected building', () => {
    const h = setup();
    h.building(900, 30, 40, ME);
    h.tap(30, 40);
    expect(selectedBuilding()?.id).toBe(900);
    expect(h.controls.back()).toBe(true);
    expect(selectedBuilding()).toBeNull();
  });

  it('is how a finger lets people go, whose tap on the ground sends them', () => {
    const h = setup();
    const soldier = h.man(5, 5);
    h.tap(5, 5);
    h.tap(30, 40);
    expect(selectedUnits()).toEqual([soldier]);
    h.controls.back();
    expect(selectedUnits()).toEqual([]);
  });
});

describe('the canvas cursor', () => {
  it('names the armed order, and lets it go when the order is', () => {
    const h = mixed();
    h.controls.arm('attack');
    h.controls.frame(0);
    // The name is what the drawn cursor reads; the style is what the
    // system's own cursor shows, falling back to a plain crosshair.
    expect(h.canvas.dataset.cursor).toBe('attack');
    expect(h.canvas.style.cursor).toBe('var(--cur-attack, crosshair)');
    h.controls.arm('move');
    h.controls.frame(0);
    expect(h.canvas.dataset.cursor).toBe('move');
    h.controls.arm(null);
    h.controls.frame(0);
    expect(h.canvas.dataset.cursor).toBeUndefined();
    expect(h.canvas.style.cursor).toBe('');
  });
});
