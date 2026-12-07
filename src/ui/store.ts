/**
 * Main-thread state the HUD reads. The match screen writes it from the
 * worker's frames; the HUD and input only read it and set their own choices
 * (selection, the building being placed).
 */
import {createSignal} from 'solid-js';
import type {BuildChord} from '../input/buildKeys';
import type {OrderMode} from '../input/orders';
import type {
  BuildingSnap,
  MissionSnap,
  NetStatus,
  OutcomeSnap,
  PlayerSnap,
} from '../protocol/messages';
import type {StatsSample} from '../protocol/statsFeed';
import type {FrameReading} from '../render/frameMeter';
import {nextQuarter, type PlacementProblem} from '../sim/footprint';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import type {
  BuildMenuTab,
  BuildingTypeId,
  EntityId,
  UnitTypeId,
} from '../sim/ids/types';
import type {Weather} from '../sim/systems/weather';
import {setAlerts} from './alertView';
import type {MinimapOverlay} from './minimapPaint';
import type {WorkAim} from './workAreaView';

const CALM: Weather = {rain: false, typhoon: null};

export const [simTick, setSimTick] = createSignal(0);
export const [speed, setSpeed] = createSignal(1);
/** The match is decided, or its recording has run out: it stands still, and
 * nobody can start it again. */
export const [standstill, setStandstill] = createSignal(false);
export const [frameReading, setFrameReading] =
  createSignal<FrameReading | null>(null);
export const [myPlayerId, setMyPlayerId] = createSignal(0);
/** A replay's watcher wants the fog of war. */
export const [replayFog, setReplayFog] = createSignal(true);
export const [players, setPlayers] = createSignal<PlayerSnap[]>([]);
export const [outcome, setOutcome] = createSignal<OutcomeSnap | null>(null);
/** The end screen the player has closed: the one for being out, or the one
 * for the decision. */
export const [endClosed, setEndClosed] = createSignal<'fallen' | 'over' | null>(
  null,
);
/** The campaign mission being played, with its checklist, or null. */
export const [mission, setMission] = createSignal<MissionSnap | null>(null);
/** The briefing on the screen: the one a mission opens on, whose closing
 * starts the clock, or one asked for again. */
export const [briefing, setBriefing] = createSignal<'start' | 'again' | null>(
  null,
);
export const [selectedUnits, setSelectedUnits] = createSignal<
  readonly EntityId[]
>([]);
export const [selectedBuilding, setSelectedBuilding] =
  createSignal<BuildingSnap | null>(null);
/** The order waiting for the click that names its spot, or null. */
export const [orderMode, setOrderMode] = createSignal<OrderMode | null>(null);
/** A finger's next drag draws a selection band and leaves the camera where
 * it is (input/controls.ts). A mouse's always does. */
export const [bandArm, setBandArm] = createSignal(false);
/** The building the player is aiming, or null. */
const [placingType, setPlacingType] = createSignal<BuildingTypeId | null>(null);
export const placing = placingType;
/** The way its door looks, in 256 steps to a turn (sim/footprint.ts). */
export const [placingAngle, setPlacingAngle] = createSignal(0);
/** Where a finger has put the building in hand, to be looked at and turned
 * before it is built: its footprint's corner. A mouse pins nothing: it has
 * the building under its pointer. */
export const [placingPin, setPlacingPin] = createSignal<{
  x: number;
  y: number;
} | null>(null);
/** Another building starts with its door to the camera again, and
 * nowhere yet. */
export function setPlacing(type: BuildingTypeId | null): void {
  if (type !== placingType()) setPlacingAngle(0);
  setPlacingPin(null);
  setPlacingType(type);
  // On a small screen the menu lies over the ground the building goes on.
  if (type !== null) setBuildOpen(false);
}
/** Whether the build menu is open, where it is not always: on a small
 * screen it is behind a button (Hud.tsx), and picking a building puts it
 * away. */
export const [buildOpen, setBuildOpen] = createSignal(false);
/** Turn the building in hand to the next quarter, clockwise as seen on
 * screen. */
export function rotatePlacing(): void {
  setPlacingAngle(nextQuarter);
}
/** Each building's picture, by type, once drawn (render/portraits.ts): only
 * for the floating HUD (?hud=float), and empty until the match is up. */
export const [portraits, setPortraits] = createSignal<
  ReadonlyMap<BuildingTypeId, string>
>(new Map());
/** The build menu's open tab, which a build chord turns too. */
export const [menuTab, setMenuTab] = createSignal<BuildMenuTab>(Tab.materials);
/** The build chord part way typed, or null. */
export const [buildChord, setBuildChord] = createSignal<BuildChord | null>(
  null,
);

/** Whether there is anything to go back out of, a step at a time: what
 * Escape and the HUD's Back button leave (Controls.back). */
export const underWay = (): boolean =>
  buildChord() !== null ||
  buildOpen() ||
  bandArm() ||
  orderMode() !== null ||
  placing() !== null ||
  selectedUnits().length > 0 ||
  selectedBuilding() !== null;

/** Why it cannot go under the pointer; null if it can, or the pointer is off
 * the map. */
export const [placingProblem, setPlacingProblem] =
  createSignal<PlacementProblem | null>(null);
/** Where a work area is being put, or null. */
export const [workAim, setWorkAim] = createSignal<WorkAim | null>(null);
/** The types of the watching seat's finished buildings: what unlocks. */
export const [ownedTypes, setOwnedTypes] = createSignal<
  ReadonlySet<BuildingTypeId>
>(new Set(), {equals: sameSet});

/** What the unit card shows: how many of each type, and their health. */
export interface UnitSummary {
  kind: UnitTypeId;
  count: number;
  /** Mean health, 0..1. */
  health01: number;
  /** How many have their ability running (a spear wall set, charging). */
  active: number;
  /** How many could use theirs now. */
  ready: number;
  /** Gunpowder carried between them. */
  ammo: number;
}
export const [unitSummary, setUnitSummary] = createSignal<UnitSummary[]>([]);

/** One selected unit, for the card's portraits. */
export interface UnitFace {
  id: EntityId;
  kind: UnitTypeId;
  health01: number;
  rank: number;
}
/** The portraits of a small selection; empty for one or for a crowd. */
export const [unitFaces, setUnitFaces] = createSignal<UnitFace[]>([]);

/** The watching seat's soldiers of one type. */
export interface ArmyRow {
  kind: UnitTypeId;
  /** How many on the map at each rank, rank 0 first. */
  ranks: number[];
}
export interface Army {
  rows: ArmyRow[];
  /** Soldiers inside buildings, who are in no row. */
  inside: number;
  /** Warrior-farmers away at the autumn harvest, in no row either. */
  away: number;
}
export const [army, setArmy] = createSignal<Army>({
  rows: [],
  inside: 0,
  away: 0,
});

/** One control group as the bar shows it. */
export interface GroupChip {
  digit: number;
  /** Units in it, or 0 for a building. */
  count: number;
  building: BuildingTypeId | null;
  /** It is exactly what is selected now. */
  current: boolean;
}
export const [groupChips, setGroupChips] = createSignal<GroupChip[]>([]);

/** The statistics history, as far as this screen may know it. */
export const [stats, setStats] = createSignal<readonly StatsSample[]>([]);

/** What is laid over the minimap, if anything. */
export const [minimapOverlay, setMinimapOverlay] = createSignal<
  MinimapOverlay['kind'] | null
>(null);

/** Rain and the typhoon announced or raging. */
export const [weather, setWeather] = createSignal<Weather>(CALM);
/** One line of news from the shell ("Saved"), or ''. */
export const [notice, setNotice] = createSignal('');
export const [netStatus, setNetStatus] = createSignal<NetStatus | null>(null);
export const [debugLines, setDebugLines] = createSignal<string[]>([]);
export const [violations, setViolations] = createSignal<string[]>([]);

function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  return a.size === b.size && [...a].every(v => b.has(v));
}

/** Between matches the page owns nothing. */
export function resetMatchState(): void {
  setSimTick(0);
  setSpeed(1);
  setStandstill(false);
  setFrameReading(null);
  setMyPlayerId(0);
  setPortraits(new Map());
  setReplayFog(true);
  setPlayers([]);
  setOutcome(null);
  setEndClosed(null);
  setMission(null);
  setBriefing(null);
  setSelectedUnits([]);
  setSelectedBuilding(null);
  setPlacing(null);
  setMenuTab(Tab.materials);
  setBuildChord(null);
  setBuildOpen(false);
  setOrderMode(null);
  setBandArm(false);
  setWorkAim(null);
  setPlacingProblem(null);
  setOwnedTypes(new Set<BuildingTypeId>());
  setUnitSummary([]);
  setUnitFaces([]);
  setArmy({rows: [], inside: 0, away: 0});
  setGroupChips([]);
  setStats([]);
  setMinimapOverlay(null);
  setAlerts([]);
  setWeather(CALM);
  setNotice('');
  setNetStatus(null);
  setDebugLines([]);
  setViolations([]);
}
