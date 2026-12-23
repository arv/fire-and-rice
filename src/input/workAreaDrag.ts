/** A building's work area moved by hand: taken up by its ring or with the
 * right button, shown where it would lie, and ordered there when put down. */
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {EntityId} from '../sim/ids/types';
import {clampWorkCentre, workCentre} from '../sim/workArea';
import {reachArea} from '../ui/reachView';
import {
  myPlayerId,
  orderMode,
  placing,
  selectedBuilding,
  selectedUnits,
  setWorkAim,
  workAim,
} from '../ui/store';
import {WORK_AREA_FAR_WORDS} from '../ui/tooltipText';
import {aimedBuilding, workPreview, type WorkAim} from '../ui/workAreaView';
import type {ControlsInit} from './controls';
import {showPulse} from './pulse';

/** From the area's middle to where it is held, in tiles. */
interface Offset {
  dx: number;
  dy: number;
}

/** A hold on a building's area. */
export interface Grip extends Offset {
  id: EntityId;
}

interface Point {
  x: number;
  y: number;
}

/** How near a work area's ring, in tiles, a press takes hold of it. */
const RING_GRIP = 0.7;
/** How often what the area covers is worked out again while it lies still. */
const REFRESH_MS = 250;

export class WorkAreaDrag {
  readonly #init: Pick<ControlsInit, 'view' | 'mirror' | 'send' | 'canOrder'>;
  readonly #say: (notice: string) => void;
  #moving: {
    id: EntityId;
    button: 0 | 2;
    dx: number;
    dy: number;
    /** An order for it still unanswered when this move began. */
    ordered: WorkAim | null;
  } | null = null;
  #marksKey = '';
  #marksAt = 0;

  constructor(
    init: Pick<ControlsInit, 'view' | 'mirror' | 'send' | 'canOrder'>,
    say: (notice: string) => void,
  ) {
    this.#init = init;
    this.#say = say;
  }

  /** The button that holds the area being moved, if one is. */
  get moving(): {readonly button: 0 | 2} | null {
    return this.#moving;
  }

  /** Once a frame, with the pointer where it is now. */
  frame(now: number, pointer: Point | null): void {
    this.#aim(pointer);
    this.#showMarks(now);
  }

  /** The selected building, if its work area is the player's to move just
   * now. */
  movable(): BuildingSnap | undefined {
    if (!this.#init.canOrder || selectedUnits().length > 0) return undefined;
    if (placing() !== null || orderMode() !== null) return undefined;
    const b = this.#init.mirror.buildings.get(selectedBuilding()?.id ?? -1);
    return b?.owner === myPlayerId() && buildingDef(b.type).movableArea
      ? b
      : undefined;
  }

  /** The ring's edge under a pointer, as the offset from the area's middle;
   * null anywhere else, and on somebody or another building. */
  ringAt(px: number, py: number): Offset | null {
    const b = this.movable();
    if (!b) return null;
    const at = this.#init.view.pick(px, py);
    if (!at || at.unitId >= 0) return null;
    if (at.buildingId >= 0 && at.buildingId !== b.id) return null;
    const area = reachArea(aimedBuilding(b, workAim()))!;
    const dx = at.x - (area.x0 + area.x1) / 2;
    const dy = at.y - (area.y0 + area.y1) / 2;
    const off = Math.hypot(dx, dy) - (area.x1 - area.x0) / 2;
    return Math.abs(off) > RING_GRIP ? null : {dx, dy};
  }

  start(button: 0 | 2, {id, dx, dy}: Grip, pointer: Point): void {
    const b = this.#init.mirror.buildings.get(id);
    if (!b) return;
    const pending = workAim();
    const shown = aimedBuilding(b, pending);
    const ordered = pending?.buildingId === id ? pending : null;
    this.#moving = {id, button, dx, dy, ordered};
    setWorkAim({
      buildingId: id,
      ...workCentre(shown),
      moving: true,
      clamped: false,
      was: {workX: b.workX, workY: b.workY},
    });
    this.#aim(pointer);
  }

  /** Keep the area being moved under the pointer; and let go of one that was
   * ordered once the sim has answered. */
  #aim(pointer: Point | null): void {
    const aim = workAim();
    if (!aim) return;
    const {mirror, view} = this.#init;
    const b = mirror.buildings.get(aim.buildingId);
    const move = this.#moving;
    if (!move) {
      const answered =
        !b ||
        aim.moving ||
        b.workX !== aim.was.workX ||
        b.workY !== aim.was.workY ||
        (workCentre(b).x === aim.x && workCentre(b).y === aim.y);
      if (answered) setWorkAim(null);
      return;
    }
    // Gone, or no longer the one in hand.
    if (!b || this.movable()?.id !== move.id) {
      this.drop();
      return;
    }
    const at = pointer && view.pick(pointer.x, pointer.y);
    if (!at) return;
    // The right button on the building itself means home.
    const home = move.button === 2 && at.buildingId === b.id;
    const wanted = home
      ? {x: b.x, y: b.y}
      : {x: Math.floor(at.x - move.dx), y: Math.floor(at.y - move.dy)};
    const to = clampWorkCentre(mirror.map, b, wanted.x, wanted.y);
    const clamped = to.x !== wanted.x || to.y !== wanted.y;
    if (to.x === aim.x && to.y === aim.y && clamped === aim.clamped) return;
    setWorkAim({...aim, ...to, clamped});
  }

  /** Order the area to where it has been put. */
  put(pointer: Point): void {
    this.#aim(pointer);
    const aim = workAim();
    const b = aim && this.#init.mirror.buildings.get(aim.buildingId);
    const ordered = this.#moving?.ordered ?? null;
    this.#moving = null;
    if (!aim || !b) {
      setWorkAim(null);
      return;
    }
    // Where it already is, or has last been told to go.
    const now = ordered ?? workCentre(b);
    if (aim.x === now.x && aim.y === now.y) {
      setWorkAim(ordered);
    } else {
      setWorkAim({...aim, moving: false});
      this.#init.send([
        {kind: CommandKind.setWorkArea, buildingId: b.id, x: aim.x, y: aim.y},
      ]);
      showPulse('move', pointer.x, pointer.y);
    }
    if (aim.clamped) this.#say(WORK_AREA_FAR_WORDS);
  }

  /** Let go of it: it stays where it was, or was last told to go. */
  drop(): void {
    if (!this.#moving) return;
    const {ordered} = this.#moving;
    this.#moving = null;
    setWorkAim(ordered);
  }

  /** While it is moved, light what it would cover. */
  #showMarks(now: number): void {
    const aim = workAim();
    const b = aim?.moving && this.#init.mirror.buildings.get(aim.buildingId);
    const key = b ? `${b.id},${aim.x},${aim.y}` : '';
    if (key === this.#marksKey && now - this.#marksAt < REFRESH_MS) return;
    if (key === '' && this.#marksKey === '') return;
    this.#marksKey = key;
    this.#marksAt = now;
    const {map, buildings} = this.#init.mirror;
    const preview = b
      ? workPreview(
          {map, buildings: buildings.values()},
          aimedBuilding(b, aim),
          {winter: false, bonus: 0},
        )
      : null;
    this.#init.view.setWorkMarks(preview?.tiles ?? null);
  }
}
