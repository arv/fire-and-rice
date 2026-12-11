/**
 * The seam between the world view (render/, task 1C) and the shell that
 * hosts it (app/, ui/, input/, task 1D). The shell owns the match loop, the
 * mirror and every order; the view draws, owns the camera, and answers what
 * is under the pointer. The shell uses nothing else in render/ but
 * createMatchView (matchView.ts) and frameMeter.ts, so the two tasks can
 * change their insides freely. A change here is a contract change.
 *
 * The camera's own gestures are the view's: wheel to zoom; middle-drag, the
 * arrow keys and (in full screen) edge scroll to pan; a finger's drag to pan
 * and two fingers' pinch to zoom and twist to turn; the wheel with Alt
 * (Option) held to turn. The left and right buttons, a finger's tap and every
 * other key belong to input/ — letter keys are the orders' hotkeys
 * (attack-move, stop, hold), so the keys that turn the camera are input/'s
 * too, and it asks with `turn` and `faceStart`. A drag the shell wants for
 * itself it takes with `holdCamera`.
 */
import type {
  BuildingSnap,
  MapSnapshot,
  StructuralUpdate,
} from '../protocol/messages.ts';
import type {SabReader} from '../protocol/sabLayout.ts';
import type {DebugOverlay} from '../sim/debug/overlay.ts';
import type {Facing} from '../sim/footprint.ts';
import type {BuildingTypeId, EntityId, Owner} from '../sim/ids/types.ts';

/** Which way the camera looks when a match opens, and goes back to: thirty
 * degrees east of north, two of the keys' fifteen-degree steps (Erik,
 * 2026-12-08; from 2026-12-07 it was forty-five, the north-east). Radians
 * clockwise from north as seen from above, so the grid's lines lean up to
 * the left on the screen. The minimap is turned to match (ui/Minimap.tsx).
 * The camera alone holds it: nothing saves it, so a loaded save, a replay
 * and a rejoin all open here too. */
export const START_HEADING = Math.PI / 6;

/** The shell's mirror of the slow state; the view reads it and never
 * changes it. */
export interface ViewWorld {
  readonly map: MapSnapshot;
  readonly buildings: ReadonlyMap<EntityId, BuildingSnap>;
}

export interface MatchViewInit {
  canvas: HTMLCanvasElement;
  world: ViewWorld;
  /** The view polls this itself, once a frame. */
  units: SabReader;
  /** The seat watching: fog and colours. */
  viewer: Owner;
  /** A replay: every seat, for `watch`. What each has seen is kept from the
   * start. */
  seats?: readonly Owner[];
  /** Multiplayer or a loaded save: the ground this seat has already seen. */
  explored?: Uint8Array;
  /** Multiplayer: the buildings come as the server lets this seat know them
   * (server/src/sync.ts), so the view keeps no memory of its own. */
  told?: boolean;
  /** The map editor's: the wheel may zoom out until the whole play square is
   * in view. A match leaves this out and keeps the game's zoom limit. */
  wholeMapZoom?: boolean;
  /** The graphics context was taken away (true) or given back (false).
   * The view stops drawing while it is gone and rebuilds its own side of
   * the GPU on return; the shell only tells the player. */
  onContextLoss?: (lost: boolean) => void;
  /** How many of its VIEW_STEPS (matchView.ts) it has done towards its first
   * frame, for the loading screen. */
  onProgress?: (done: number) => void;
  /** A view drawn ahead of a match, behind the menu (app/warmStart.ts): it
   * makes no start-up marks, which are the match's. It is seen in the
   * evening, through a camera that takes no input of its own. */
  backdrop?: BackdropEye;
  /** How many times longer than the sim's a load takes to change hands, for
   * a town whose people walk at their ease (render/town.ts). A match leaves
   * this out. */
  unhurried?: number;
  /** A backdrop drawn as a woodblock print (render/printLook.ts): an
   * experiment, off unless asked for (`?look=print`). */
  look?: 'print';
}

/** Where a view behind the menu is seen from. */
export interface BackdropEye {
  /** What to look at, in tiles. */
  x: number;
  y: number;
  distance: number;
  /** How far down it looks, in radians. */
  pitch: number;
  /** How far right of the middle that stands in a wide window, as a share of
   * half its width: the menu covers the left. */
  aside: number;
}

/** What changed in `world` with the structural frame just applied. */
export interface ViewChanges {
  /** Tile indices whose grids changed. */
  tiles: readonly number[];
  /** The whole map was replaced. */
  allTiles: boolean;
  buildings: boolean;
}

export interface Picked {
  /** Where the pointer meets the ground, in tiles. */
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  /** The nearest unit under the pointer, or -1. */
  unitId: EntityId;
  /** The building under the pointer, of those the seat knows of (fog.ts,
   * `knows`), or -1. */
  buildingId: EntityId;
}

export interface ViewSelection {
  unitIds: readonly EntityId[];
  buildingId: EntityId;
}

/** A rectangle on the ground, in tiles, with rounded corners. */
export interface ReachArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  corner: number;
  /** Turned about its middle, as a building's model is; square to the grid
   * where left out. */
  turn?: number;
}

/** A building's reach, and the buildings it helps. */
export interface ViewReach {
  area: ReachArea;
  helped: readonly EntityId[];
}

/** A building being placed. `ok` is the shell's placementProblem() answer. */
export interface Ghost {
  building: BuildingTypeId;
  x: number;
  y: number;
  facing: Facing;
  /** The way its door looks (sim/footprint.ts). */
  angle: number;
  ok: boolean;
}

/**
 * The seat's fog as the view draws it: one byte a tile, 1 for yes. The
 * grids are the view's own and change in place. The minimap draws by them
 * and a solo save keeps `explored`, so that vision is worked out once.
 */
export interface ViewFog {
  /** In sight now. */
  readonly visible: Uint8Array;
  /** Ever seen, which includes what is in sight now. */
  readonly explored: Uint8Array;
  /** Rises each time the grids are worked out again. */
  readonly revision: number;
}

export interface MatchView {
  /** The world changed: the shell has applied a frame to its mirror (and
   * passes it, for its events), or the editor has painted. */
  update(changes: ViewChanges, msg?: StructuralUpdate): void;
  /** Draw if there is something to draw and the GPU is ready; true if a
   * frame was drawn. Called once per animation frame with its time. */
  frame(nowMs: number): boolean;
  /** How fast the game runs: 0 paused (every animation the sim drives
   * stands still), 1 normal, 2 and 4 faster. The camera, selection and
   * hover stay live. */
  setPace(pace: number): void;
  /** Under a pointer at client coordinates; null off the map. */
  pick(clientX: number, clientY: number): Picked | null;
  /** Where a unit was last drawn, in client coordinates; null if it was
   * not. */
  screenOf(unitId: EntityId): {x: number; y: number} | null;
  /** Units drawn inside a client-coordinate rectangle, for band select. */
  unitsInRect(x0: number, y0: number, x1: number, y1: number): EntityId[];
  setSelection(selection: ViewSelection): void;
  /** The building under the pointer, -1 for none: a quiet hint of what a
   * click would take. */
  setHover(buildingId: EntityId): void;
  setGhost(ghost: Ghost | null): void;
  /** The building in hand, null for none: while it is held, the ground it
   * needs is tinted (siteTint.ts), wherever the pointer is. */
  setPlacing(building: BuildingTypeId | null): void;
  /** Draw a reach on the ground; null clears it. */
  setReach(reach: ViewReach | null): void;
  /** Light up these tiles, which a work area being moved would cover; null
   * clears them. */
  setWorkMarks(tiles: readonly number[] | null): void;
  /** Draw the debug overlay's tints and arrows; null clears them. */
  setDebugOverlay(overlay: DebugOverlay | null): void;
  /** Centre the camera on a tile. */
  focusOn(x: number, y: number): void;
  /** Which way the camera looks, in radians clockwise from north as seen
   * from above, from 0 to a whole turn. The view's alone: no save or replay
   * knows it. */
  heading(): number;
  /** Turn the camera by whole steps of fifteen degrees about what it looks
   * at, to the right for more than nothing, over a moment. */
  turn(steps: number): void;
  /** Swing the camera back round to look as it did at the start
   * (START_HEADING), the short way; given a tile, glide the middle of the
   * view to it over the same moment. */
  faceStart(at?: {x: number; y: number}): void;
  /** The shell has a drag of its own under way (a building being turned, a
   * stroke of the editor's brush), or has finished it: held, no drag or
   * pinch moves the camera. The wheel and the keys still do. */
  holdCamera(held: boolean): void;
  /** The ground under the view's four corners, in tiles, for the minimap:
   * top left, top right, bottom right, bottom left, whichever way the camera
   * looks. */
  viewCorners(): {x: number; y: number}[];
  /**
   * Cycles of work done by somebody drawn felling, quarrying, digging or
   * planting, a whole number at each moment that is heard: the audio's cue.
   * Undefined for anyone else, and for one walking up to the work.
   */
  workBeat(id: EntityId): number | undefined;
  /** Null while the view draws no fog: everything it was told shows. */
  fog(): ViewFog | null;
  /** The buildings as the watching seat knows them: a rival's out of sight
   * as it was last seen, and none it has not seen (Fog.known). */
  buildings(): ReadonlyMap<EntityId, BuildingSnap>;
  /** One building as the watching seat knows it, or undefined. */
  building(id: EntityId): BuildingSnap | undefined;
  /** See as another seat, with its fog or with none. A replay's: it needs
   * `seats`, and a world that holds everything. */
  watch(seat: Owner, withFog: boolean): void;
  resize(): void;
  dispose(): void;
}
