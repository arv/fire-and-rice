/**
 * Pointer and keys into selection, control groups and orders. The camera's
 * gestures are the view's (render/viewApi.ts).
 *
 * - Click or drag selects your people; Shift adds or takes out. A second
 *   click on one selects all of its kind in view. A click on a building
 *   opens its panel.
 * - Right-click sends the selected units. S stops them, H holds them.
 * - Ctrl+1…0 makes a control group, Shift+1…0 adds to one, 1…0 selects it,
 *   and the same number again goes there.
 * - Space pauses; Escape backs out.
 */
import type {WorldMirror} from '../app/mirror';
import {auxByte, type SabReader} from '../protocol/sabLayout';
import type {MatchView} from '../render/viewApi';
import type {SimCommand} from '../sim/commands';
import {buildingDef} from '../sim/defs/buildings';
import {
  FACE_SOUTH,
  footprintCentre,
  footprintOf,
  placementProblem,
} from '../sim/footprint';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {BuildingTypeId, EntityId, UnitTypeId} from '../sim/ids/types';
import {
  myPlayerId,
  placing,
  selectedBuilding,
  selectedUnits,
  setGroupChips,
  setPlacing,
  setPlacingProblem,
  setSelectedBuilding,
  setSelectedUnits,
  setUnitSummary,
  type UnitSummary,
} from '../ui/store';
import {ControlGroups, keyDigit, type ControlGroup} from './groups';
import {combine} from './selection';
import {typingInto} from './typing';

/** A press that travels less than this is a click, not a band. */
const CLICK_SLOP = 5;
/** A second click, or a second press of a group's number, within this. */
const REPEAT_MS = 400;
/** How often the unit card and the group bar are brought up to date. */
const REFRESH_MS = 250;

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
  #groups = new ControlGroups();
  #lastClick: {id: EntityId; at: number} | null = null;
  #lastRecall: {digit: number; at: number} | null = null;
  #refreshedAt = 0;

  constructor(init: ControlsInit) {
    this.#init = init;
    const {canvas} = init;
    const signal = this.#off.signal;
    this.#band.className = 'select-band';
    this.#band.hidden = true;
    document.body.append(this.#band);
    canvas.addEventListener('pointerdown', e => this.#down(e), {signal});
    canvas.addEventListener('pointermove', e => this.#move(e), {signal});
    canvas.addEventListener('pointerup', e => this.#up(e), {signal});
    canvas.addEventListener('pointercancel', () => this.#endBand(), {signal});
    canvas.addEventListener('pointerleave', () => (this.#pointer = null), {
      signal,
    });
    window.addEventListener('keydown', e => this.#key(e), {signal});
  }

  /** Once a frame: keep the ghost under the pointer and drop what died. */
  frame(now: number): void {
    this.#ghost();
    const held = selectedUnits();
    const alive = held.filter(id => this.#unitRow(id) !== undefined);
    if (alive.length !== held.length) this.#select(alive, -1);
    if (now - this.#refreshedAt >= REFRESH_MS) {
      this.#refreshedAt = now;
      this.#prune();
      this.#publish();
    }
  }

  /** The selected building as the newest frame has it. */
  refreshSelection(): void {
    const selected = selectedBuilding();
    if (!selected) return;
    const now = this.#init.mirror.buildings.get(selected.id);
    if (!now) this.#select([], -1);
    else if (now !== selected) setSelectedBuilding(now);
  }

  /** Select a control group; the same number again goes to it. */
  recall(digit: number): void {
    const group = this.#groups.get(digit);
    if (!group) return;
    const now = performance.now();
    const again =
      this.#lastRecall?.digit === digit &&
      now - this.#lastRecall.at < REPEAT_MS;
    this.#lastRecall = again ? null : {digit, at: now};
    if ('units' in group) {
      this.#select(
        group.units.filter(id => this.#unitRow(id) !== undefined),
        -1,
      );
    } else this.#select([], group.building);
    if (again) this.#goTo(group);
  }

  dispose(): void {
    this.#off.abort();
    this.#band.remove();
  }

  /** Where a living unit is in the newest publish. */
  #unitRow(id: EntityId): number | undefined {
    const {latest} = this.#init.units;
    const i = latest.index.get(id);
    return i !== undefined && auxByte(latest, i, 'hpPct') > 0 ? i : undefined;
  }

  #isOwn(id: EntityId): boolean {
    const i = this.#unitRow(id);
    return (
      i !== undefined &&
      auxByte(this.#init.units.latest, i, 'owner') === myPlayerId()
    );
  }

  #kindOf(id: EntityId): UnitTypeId | undefined {
    const i = this.#unitRow(id);
    return i === undefined
      ? undefined
      : (auxByte(this.#init.units.latest, i, 'kind') as UnitTypeId);
  }

  #goTo(group: ControlGroup): void {
    const {view, mirror, units} = this.#init;
    if ('building' in group) {
      const b = mirror.buildings.get(group.building);
      if (!b) return;
      const centre = footprintCentre(footprintOf(b));
      view.focusOn(centre.x, centre.y);
      return;
    }
    let x = 0;
    let y = 0;
    let n = 0;
    for (const id of group.units) {
      const i = this.#unitRow(id);
      if (i === undefined) continue;
      x += units.latest.xs[i]!;
      y += units.latest.ys[i]!;
      n++;
    }
    if (n > 0) view.focusOn(x / n, y / n);
  }

  /** A group forgets the dead. Someone merely out of sight, such as a
   * soldier inside a fort, is not published and stays in. */
  #prune(): void {
    const {latest} = this.#init.units;
    this.#groups.prune(
      id => {
        const i = latest.index.get(id);
        return i === undefined || auxByte(latest, i, 'hpPct') > 0;
      },
      id => this.#init.mirror.buildings.has(id),
    );
  }

  /** The unit card and the group bar. */
  #publish(): void {
    const {mirror, units} = this.#init;
    const selected = selectedUnits();
    const byKind = new Map<UnitTypeId, {count: number; health: number}>();
    for (const id of selected) {
      const i = this.#unitRow(id);
      if (i === undefined) continue;
      const kind = this.#kindOf(id)!;
      const row = byKind.get(kind) ?? {count: 0, health: 0};
      row.count++;
      row.health += auxByte(units.latest, i, 'hpPct') / 255;
      byKind.set(kind, row);
    }
    const summary: UnitSummary[] = [...byKind]
      .sort(([a], [b]) => a - b)
      .map(([kind, {count, health}]) => ({
        kind,
        count,
        health01: health / count,
      }));
    setUnitSummary(old => (same(old, summary) ? old : summary));

    const building = selectedBuilding()?.id ?? -1;
    const chips = this.#groups.list().map(({digit, group}) => {
      if ('units' in group) {
        const set = new Set(group.units);
        return {
          digit,
          count: group.units.length,
          building: null,
          current:
            selected.length === set.size && selected.every(id => set.has(id)),
        };
      }
      return {
        digit,
        count: 0,
        building: (mirror.buildings.get(group.building)?.type ??
          null) as BuildingTypeId | null,
        current: building === group.building,
      };
    });
    setGroupChips(old => (same(old, chips) ? old : chips));
  }

  #ghost(): void {
    const {view, mirror} = this.#init;
    const type = placing();
    const at =
      type !== null && this.#pointer
        ? view.pick(this.#pointer.x, this.#pointer.y)
        : null;
    if (type === null || !at) {
      view.setGhost(null);
      setPlacingProblem(null);
      return;
    }
    const {x, y} = this.#siteAt(type, at);
    const problem = placementProblem(
      {map: mirror.map, buildings: mirror.buildings.values()},
      myPlayerId(),
      type,
      x,
      y,
    );
    setPlacingProblem(problem);
    view.setGhost({
      building: type,
      x,
      y,
      facing: FACE_SOUTH,
      ok: problem === null,
    });
  }

  /** A footprint centred on the pointer. */
  #siteAt(
    type: BuildingTypeId,
    at: {x: number; y: number},
  ): {x: number; y: number} {
    const side = buildingDef(type).size;
    return {
      x: Math.max(0, Math.round(at.x - side / 2)),
      y: Math.max(0, Math.round(at.y - side / 2)),
    };
  }

  #select(unitIds: readonly EntityId[], buildingId: EntityId): void {
    setSelectedUnits(unitIds);
    setSelectedBuilding(this.#init.mirror.buildings.get(buildingId) ?? null);
    this.#init.view.setSelection({unitIds, buildingId});
    this.#publish();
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
            queue: e.shiftKey,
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
    this.#band.hidden = false;
    Object.assign(this.#band.style, {
      left: `${Math.min(x, e.clientX)}px`,
      top: `${Math.min(y, e.clientY)}px`,
      width: `${Math.abs(e.clientX - x)}px`,
      height: `${Math.abs(e.clientY - y)}px`,
    });
  }

  #endBand(): void {
    this.#press = null;
    this.#band.hidden = true;
  }

  #up(e: PointerEvent): void {
    const press = this.#press;
    if (!press || e.button !== 0) return;
    this.#endBand();
    const {view, mirror} = this.#init;
    const travelled =
      Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y);
    if (travelled > CLICK_SLOP) {
      const caught = view
        .unitsInRect(press.x, press.y, e.clientX, e.clientY)
        .filter(id => this.#isOwn(id));
      this.#select(combine(selectedUnits(), caught, e.shiftKey, false), -1);
      return;
    }
    const at = view.pick(e.clientX, e.clientY);
    if (at && at.unitId >= 0 && this.#isOwn(at.unitId)) {
      const now = performance.now();
      const again =
        this.#lastClick?.id === at.unitId &&
        now - this.#lastClick.at < REPEAT_MS;
      this.#lastClick = {id: at.unitId, at: now};
      if (again) {
        const kind = this.#kindOf(at.unitId);
        const alike = view
          .unitsInRect(0, 0, window.innerWidth, window.innerHeight)
          .filter(id => this.#isOwn(id) && this.#kindOf(id) === kind);
        this.#select(combine(selectedUnits(), alike, e.shiftKey, false), -1);
      } else {
        this.#select(
          combine(selectedUnits(), [at.unitId], e.shiftKey, true),
          -1,
        );
      }
      return;
    }
    // Shift on empty ground keeps what is selected.
    if (e.shiftKey) return;
    this.#select(
      [],
      at && mirror.buildings.has(at.buildingId) ? at.buildingId : -1,
    );
  }

  #key(e: KeyboardEvent): void {
    // Chords with Meta or Alt are the browser's; Ctrl is ours only with a
    // number.
    if (typingInto(e.target) || e.metaKey || e.altKey || e.isComposing) return;
    const digit = keyDigit(e);
    if (digit !== null) {
      e.preventDefault();
      const selection = {
        unitIds: selectedUnits(),
        buildingId: selectedBuilding()?.id ?? -1,
      };
      if (e.ctrlKey) this.#groups.assign(digit, selection);
      else if (e.shiftKey) this.#groups.add(digit, selection);
      else if (!e.repeat) this.recall(digit);
      this.#publish();
      return;
    }
    if (e.ctrlKey) return;
    if (e.code === 'Escape') {
      if (placing() !== null) setPlacing(null);
      else this.#select([], -1);
    } else if (e.code === 'Space') {
      // A focused button answers Space by itself.
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      this.#init.togglePause();
    } else if (
      (e.code === 'KeyS' || e.code === 'KeyH') &&
      selectedUnits().length > 0
    ) {
      this.#init.send([
        {
          kind:
            e.code === 'KeyS'
              ? CommandKind.stopUnits
              : CommandKind.holdPosition,
          unitIds: [...selectedUnits()],
        },
      ]);
    }
  }
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
