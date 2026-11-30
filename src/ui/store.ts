/**
 * Main-thread state the HUD reads. The match screen writes it from the
 * worker's frames; the HUD and input only read it and set their own choices
 * (selection, the building being placed).
 */
import {createSignal} from 'solid-js';
import type {
  BuildingSnap,
  NetStatus,
  OutcomeSnap,
  PlayerSnap,
} from '../protocol/messages';
import type {FrameReading} from '../render/frameMeter';
import type {BuildingTypeId, EntityId} from '../sim/ids/types';

export const [simTick, setSimTick] = createSignal(0);
export const [speed, setSpeed] = createSignal(1);
export const [frameReading, setFrameReading] =
  createSignal<FrameReading | null>(null);
export const [myPlayerId, setMyPlayerId] = createSignal(0);
export const [players, setPlayers] = createSignal<PlayerSnap[]>([]);
export const [outcome, setOutcome] = createSignal<OutcomeSnap | null>(null);
export const [selectedUnits, setSelectedUnits] = createSignal<
  readonly EntityId[]
>([]);
export const [selectedBuilding, setSelectedBuilding] =
  createSignal<BuildingSnap | null>(null);
/** The building the player is aiming, or null. */
export const [placing, setPlacing] = createSignal<BuildingTypeId | null>(null);
/** One line of news from the shell ("Saved"), or ''. */
export const [notice, setNotice] = createSignal('');
export const [netStatus, setNetStatus] = createSignal<NetStatus | null>(null);
export const [debugLines, setDebugLines] = createSignal<string[]>([]);
export const [violations, setViolations] = createSignal<string[]>([]);

/** Between matches the page owns nothing. */
export function resetMatchState(): void {
  setSimTick(0);
  setSpeed(1);
  setFrameReading(null);
  setMyPlayerId(0);
  setPlayers([]);
  setOutcome(null);
  setSelectedUnits([]);
  setSelectedBuilding(null);
  setPlacing(null);
  setNotice('');
  setNetStatus(null);
  setDebugLines([]);
  setViolations([]);
}
