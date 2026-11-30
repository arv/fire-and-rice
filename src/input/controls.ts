import type {WorldMirror} from '../app/mirror';
import type {SabReader} from '../protocol/sabLayout';
import {auxByte} from '../protocol/sabLayout';
/**
 * Pointer and keys into selection and orders. The camera's gestures are the
 * view's (render/viewApi.ts). Task 1D owns this directory; control groups,
 * order modes and touch are still to come.
 */
import type {MatchView} from '../render/viewApi';
import type {SimCommand} from '../sim/commands';
import {buildingDef} from '../sim/defs/buildings';
import {FACE_SOUTH, placementProblem} from '../sim/footprint';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import {
  myPlayerId,
  placing,
  selectedBuilding,
  selectedUnits,
  setPlacing,
  setSelectedBuilding,
  setSelectedUnits,
} from '../ui/store';

/** A press that travels less than this is a click, not a band. */
const CLICK_SLOP = 5;

export interface ControlsInit {
  canvas: HTMLCanvasElement;
  view: MatchView;
  mirror: WorldMirror;
  units: SabReader;
  send: (commands: SimCommand[]) => void;
  togglePause: () => void;
}

export class Controls {
  #init: ControlsInit;
  #off = new AbortController();
  #press: {x: number; y: number} | null = null;
  #pointer: {x: number; y: number} | null = null;
  #band = document.createElement('div');

  constructor(init: ControlsInit) {
    this.#init = init;
    const {canvas} = init;
    const signal = this.#off.signal;
    Object.assign(this.#band.style, {
      position: 'fixed',
      border: '1px solid #ffe27a',
      background: 'rgba(255, 226, 122, 0.12)',
      pointerEvents: 'none',
      display: 'none',
    });
    document.body.append(this.#band);
    canvas.addEventListener('pointerdown', e => this.#down(e), {signal});
    canvas.addEventListener('pointermove', e => this.#move(e), {signal});
    canvas.addEventListener('pointerup', e => this.#up(e), {signal});
    window.addEventListener('keydown', e => this.#key(e), {signal});
  }

  /** Once a frame: keep the ghost under the pointer and drop what died. */
  frame(): void {
    const {view, mirror, units} = this.#init;
    const type = placing();
    const at =
      type !== null && this.#pointer
        ? view.pick(this.#pointer.x, this.#pointer.y)
        : null;
    if (type === null || !at) {
      view.setGhost(null);
    } else {
      const {x, y} = this.#siteAt(type, at);
      view.setGhost({
        building: type,
        x,
        y,
        facing: FACE_SOUTH,
        ok:
          placementProblem(
            {map: mirror.map, buildings: mirror.buildings.values()},
            myPlayerId(),
            type,
            x,
            y,
          ) === null,
      });
    }
    const alive = selectedUnits().filter(id => units.latest.index.has(id));
    if (alive.length !== selectedUnits().length) this.#select(alive, -1);
  }

  /** The selected building as the newest frame has it. */
  refreshSelection(): void {
    const selected = selectedBuilding();
    if (!selected) return;
    const now = this.#init.mirror.buildings.get(selected.id);
    if (now) setSelectedBuilding(now);
    else this.#select([], -1);
  }

  dispose(): void {
    this.#off.abort();
    this.#band.remove();
  }

  /** A footprint centred on the pointer. */
  #siteAt(
    type: Parameters<typeof buildingDef>[0],
    at: {x: number; y: number},
  ): {x: number; y: number} {
    const side = buildingDef(type).size;
    return {
      x: Math.max(0, Math.round(at.x - side / 2)),
      y: Math.max(0, Math.round(at.y - side / 2)),
    };
  }

  #select(unitIds: readonly number[], buildingId: number): void {
    setSelectedUnits(unitIds);
    setSelectedBuilding(this.#init.mirror.buildings.get(buildingId) ?? null);
    this.#init.view.setSelection({unitIds, buildingId});
  }

  #down(e: PointerEvent): void {
    const {view, send} = this.#init;
    if (e.button === 2) {
      if (placing() !== null) {
        setPlacing(null);
        return;
      }
      const at = view.pick(e.clientX, e.clientY);
      if (at && selectedUnits().length > 0) {
        send([
          {
            kind: CommandKind.moveUnits,
            unitIds: [...selectedUnits()],
            x: at.tileX,
            y: at.tileY,
          },
        ]);
      }
      return;
    }
    if (e.button !== 0) return;
    const type = placing();
    if (type !== null) {
      const at = view.pick(e.clientX, e.clientY);
      if (!at) return;
      const {x, y} = this.#siteAt(type, at);
      send([
        {kind: CommandKind.build, building: type, x, y, facing: FACE_SOUTH},
      ]);
      if (!e.shiftKey) setPlacing(null);
      return;
    }
    this.#init.canvas.setPointerCapture(e.pointerId);
    this.#press = {x: e.clientX, y: e.clientY};
  }

  #move(e: PointerEvent): void {
    this.#pointer = {x: e.clientX, y: e.clientY};
    if (!this.#press) return;
    const {x, y} = this.#press;
    Object.assign(this.#band.style, {
      display: 'block',
      left: `${Math.min(x, e.clientX)}px`,
      top: `${Math.min(y, e.clientY)}px`,
      width: `${Math.abs(e.clientX - x)}px`,
      height: `${Math.abs(e.clientY - y)}px`,
    });
  }

  #up(e: PointerEvent): void {
    const press = this.#press;
    if (!press || e.button !== 0) return;
    this.#press = null;
    this.#band.style.display = 'none';
    const {view, mirror, units} = this.#init;
    const own = (id: number): boolean => {
      const i = units.latest.index.get(id);
      return (
        i !== undefined && auxByte(units.latest, i, 'owner') === myPlayerId()
      );
    };
    if (
      Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) >
      CLICK_SLOP
    ) {
      this.#select(
        view.unitsInRect(press.x, press.y, e.clientX, e.clientY).filter(own),
        -1,
      );
      return;
    }
    const at = view.pick(e.clientX, e.clientY);
    if (at && at.unitId >= 0 && own(at.unitId)) this.#select([at.unitId], -1);
    else
      this.#select(
        [],
        at && mirror.buildings.has(at.buildingId) ? at.buildingId : -1,
      );
  }

  #key(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape') {
      if (placing() !== null) setPlacing(null);
      else this.#select([], -1);
    } else if (e.code === 'Space') {
      e.preventDefault();
      this.#init.togglePause();
    }
  }
}
