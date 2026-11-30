/**
 * Control groups: a number holds a band of units or one building. Pure, so
 * the rules can be tested without a page; controls.ts holds the state and
 * the camera.
 *
 * Ctrl+N sets group N to the selection. Shift+N adds the selected units to
 * it (or takes N if it is free). N selects it, and N again brings the camera
 * to it.
 */
import type {EntityId} from '../sim/ids/types';

export type ControlGroup =
  | {readonly units: readonly EntityId[]}
  | {readonly building: EntityId};

export interface GroupSelection {
  unitIds: readonly EntityId[];
  /** The selected building, or -1. */
  buildingId: EntityId;
}

/** The digit a keypress means, or null. `code` before `key`: Shift turns
 * the number row's `key` into punctuation. */
export function keyDigit(e: {code: string; key: string}): number | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (m) return Number(m[1]);
  return e.code === '' && /^[0-9]$/.test(e.key) ? Number(e.key) : null;
}

/** Groups in the order of the number row: 1 first, 0 last. */
export const GROUP_DIGITS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

export class ControlGroups {
  #groups = new Map<number, ControlGroup>();

  get(digit: number): ControlGroup | undefined {
    return this.#groups.get(digit);
  }

  /** Ctrl+N. An empty selection leaves the group as it was. */
  assign(digit: number, selection: GroupSelection): boolean {
    if (selection.unitIds.length > 0) {
      this.#groups.set(digit, {units: [...selection.unitIds]});
    } else if (selection.buildingId >= 0) {
      this.#groups.set(digit, {building: selection.buildingId});
    } else return false;
    return true;
  }

  /** Shift+N: add units to a band, or take a free number. It never
   * overwrites: Ctrl is how a group is replaced. */
  add(digit: number, selection: GroupSelection): boolean {
    const held = this.#groups.get(digit);
    if (!held) return this.assign(digit, selection);
    if (!('units' in held) || selection.unitIds.length === 0) return false;
    const units = [...new Set([...held.units, ...selection.unitIds])];
    this.#groups.set(digit, {units});
    return true;
  }

  /** Drop units that are gone and buildings that are; true if anything
   * changed. */
  prune(
    unitAlive: (id: EntityId) => boolean,
    buildingStands: (id: EntityId) => boolean,
  ): boolean {
    let changed = false;
    for (const [digit, group] of this.#groups) {
      if ('units' in group) {
        const units = group.units.filter(unitAlive);
        if (units.length === group.units.length) continue;
        if (units.length > 0) this.#groups.set(digit, {units});
        else this.#groups.delete(digit);
        changed = true;
      } else if (!buildingStands(group.building)) {
        this.#groups.delete(digit);
        changed = true;
      }
    }
    return changed;
  }

  /** The groups that hold something, in number-row order. */
  list(): {digit: number; group: ControlGroup}[] {
    return GROUP_DIGITS.flatMap(digit => {
      const group = this.#groups.get(digit);
      return group ? [{digit, group}] : [];
    });
  }
}
