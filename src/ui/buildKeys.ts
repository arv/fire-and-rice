/**
 * The build menu's keys: B, then a category's letter, then a building's.
 * This is the one table of them. controls.ts reads the keys pressed against
 * it, and the menu prints it; anything else that names a shortcut should ask
 * `buildShortcut`. Pure, so the rules can be tested without a page.
 *
 * The old game took B and one letter. One letter is not enough now: of the
 * 25 buildings at most 22 can have a letter of their own name to themselves
 * (no name has a J, V, X or Z). With the category first, a letter only has
 * to be unique within its tab, so every one is in the name it picks and most
 * are the first letter of a word.
 *
 * The chord takes the letters it is given, so these may repeat the letters
 * the unit orders use (orders.ts).
 */
import {buildingDef} from '../sim/defs/buildings';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import type {BuildMenuTab, BuildingTypeId} from '../sim/ids/types';

export const BUILD_CHORD_KEY = 'B';
/** Turns the building being placed. Otherwise it arms a raid (orders.ts). */
export const ROTATE_KEY = 'R';

export interface BuildTab {
  tab: BuildMenuTab;
  name: string;
  /** Pressed after B. */
  key: string;
}

/** The menu's tabs, in the order it shows them. */
export const BUILD_TABS: readonly BuildTab[] = [
  {tab: Tab.food, name: 'Food', key: 'F'},
  {tab: Tab.materials, name: 'Materials and iron', key: 'M'},
  {tab: Tab.logistics, name: 'Trade and logistics', key: 'T'},
  // M is Materials'.
  {tab: Tab.military, name: 'Military', key: 'A'},
  {tab: Tab.culture, name: 'Culture and admin', key: 'C'},
];

/** Pressed after the category's letter. The headquarters has none: it is
 * never built. */
export const BUILD_KEYS: Readonly<Partial<Record<BuildingTypeId, string>>> = {
  // Food
  [B.ricePaddy]: 'R',
  [B.fishery]: 'F',
  [B.granary]: 'G',
  [B.sakeBrewery]: 'S',
  // Materials and iron
  [B.woodcutter]: 'W',
  [B.charcoalKiln]: 'C',
  [B.quarry]: 'Q',
  [B.forester]: 'F',
  [B.ironSandPit]: 'I',
  [B.tatara]: 'T',
  [B.smithy]: 'S',
  // S is the smithy's and W the woodcutter's.
  [B.swordsmith]: 'D',
  // Trade and logistics
  [B.market]: 'M',
  [B.stable]: 'S',
  [B.harbour]: 'H',
  [B.castleTown]: 'C',
  // Military
  [B.watchtower]: 'W',
  [B.fort]: 'F',
  [B.castle]: 'C',
  [B.powderMill]: 'P',
  // Culture and admin
  [B.shrine]: 'S',
  // S is the shrine's.
  [B.scribeHouse]: 'C',
  [B.temple]: 'T',
  [B.teaPlantation]: 'P',
  [B.teaHouse]: 'H',
};

/** The building's own letter, or '' for one the menu never offers. */
export function buildKey(type: BuildingTypeId): string {
  return BUILD_KEYS[type] ?? '';
}

export function buildTab(tab: BuildMenuTab): BuildTab {
  return BUILD_TABS.find(t => t.tab === tab)!;
}

/** Every key that picks a building, in the order pressed; empty for one the
 * menu never offers. */
export function buildShortcut(type: BuildingTypeId): readonly string[] {
  const key = buildKey(type);
  if (key === '') return [];
  return [BUILD_CHORD_KEY, buildTab(buildingDef(type).tab).key, key];
}

/** A chord part way typed: B alone (`tab` null), or B and a category. */
export interface BuildChord {
  tab: BuildMenuTab | null;
}

export type ChordStep =
  | {kind: 'tab'; tab: BuildMenuTab}
  | {kind: 'building'; building: BuildingTypeId}
  /** B again: back to waiting for a category. */
  | {kind: 'restart'}
  /** A letter that means nothing here. */
  | {kind: 'stray'};

/** What the next letter of a chord means. */
export function chordStep(chord: BuildChord, letter: string): ChordStep {
  if (letter === BUILD_CHORD_KEY) return {kind: 'restart'};
  if (chord.tab === null) {
    const found = BUILD_TABS.find(t => t.key === letter);
    return found ? {kind: 'tab', tab: found.tab} : {kind: 'stray'};
  }
  for (const [id, key] of Object.entries(BUILD_KEYS)) {
    const building = Number(id) as BuildingTypeId;
    if (key === letter && buildingDef(building).tab === chord.tab) {
      return {kind: 'building', building};
    }
  }
  return {kind: 'stray'};
}
