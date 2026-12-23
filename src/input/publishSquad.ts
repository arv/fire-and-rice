/** What the HUD shows of your people: the unit card, the army and the group
 * bar, told only when they have changed. */
import type {BuildingSnap} from '../protocol/messages';
import {auxByte, FLAG_ABILITY, FLAG_COOLING} from '../protocol/sabLayout';
import {unitDef} from '../sim/defs/units';
import * as Ability from '../sim/ids/abilityIdEnum.ts';
import type {BuildingTypeId, EntityId, UnitTypeId} from '../sim/ids/types';
import {
  myPlayerId,
  selectedBuilding,
  selectedUnits,
  setArmy,
  setGroupChips,
  setUnitFaces,
  setUnitSummary,
  type ArmyRow,
  type UnitFace,
  type UnitSummary,
} from '../ui/store';
import type {ControlGroups} from './groups';
import {same} from './selection';
import type {UnitRows} from './unitRows';

type Buildings = ReadonlyMap<EntityId, BuildingSnap>;

/** The most selected units the card shows one by one. */
const MOST_FACES = 24;

export function publishSquad(
  units: UnitRows,
  buildings: Buildings,
  groups: ControlGroups,
): void {
  const selected = selectedUnits();
  publishCard(units, selected);
  publishArmy(units, buildings);
  publishGroups(buildings, groups, selected);
}

function publishGroups(
  buildings: Buildings,
  groups: ControlGroups,
  selected: readonly EntityId[],
): void {
  const building = selectedBuilding()?.id ?? -1;
  const chips = groups.list().map(({digit, group}) => {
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
      building: (buildings.get(group.building)?.type ??
        null) as BuildingTypeId | null,
      current: building === group.building,
    };
  });
  setGroupChips(old => (same(old, chips) ? old : chips));
}

function publishCard(units: UnitRows, selected: readonly EntityId[]): void {
  const {latest} = units;
  const byKind = new Map<UnitTypeId, UnitSummary>();
  const faces: UnitFace[] = [];
  const showFaces = selected.length > 1 && selected.length <= MOST_FACES;
  for (const id of selected) {
    const i = units.row(id);
    if (i === undefined) continue;
    const kind = units.kindOf(id)!;
    const row = byKind.get(kind) ?? {
      kind,
      count: 0,
      health01: 0,
      active: 0,
      ready: 0,
      ammo: 0,
    };
    const health01 = auxByte(latest, i, 'hpPct') / 255;
    const flags = auxByte(latest, i, 'flags');
    const ammo = auxByte(latest, i, 'ammo');
    row.count++;
    // A sum until every one is in.
    row.health01 += health01;
    row.active += flags & FLAG_ABILITY ? 1 : 0;
    const spent = unitDef(kind).ability === Ability.volley && ammo === 0;
    row.ready += flags & FLAG_COOLING || spent ? 0 : 1;
    row.ammo += ammo;
    byKind.set(kind, row);
    if (showFaces) {
      faces.push({id, kind, health01, rank: auxByte(latest, i, 'rank')});
    }
  }
  const summary = [...byKind.values()]
    .sort((a, b) => a.kind - b.kind)
    .map(row => ({...row, health01: row.health01 / row.count}));
  setUnitSummary(old => (same(old, summary) ? old : summary));
  faces.sort((a, b) => a.kind - b.kind || a.id - b.id);
  setUnitFaces(old => (same(old, faces) ? old : faces));
}

/** The watching seat's soldiers by type and rank. */
function publishArmy(units: UnitRows, buildings: Buildings): void {
  const {latest} = units;
  const rows = new Map<UnitTypeId, ArmyRow>();
  for (const id of units.ownSoldiers()) {
    const kind = units.kindOf(id)!;
    const def = unitDef(kind);
    let row = rows.get(kind);
    if (!row) {
      row = {kind, ranks: Array.from({length: def.maxRank + 1}, () => 0)};
      rows.set(kind, row);
    }
    row.ranks[
      Math.min(auxByte(latest, units.row(id)!, 'rank'), def.maxRank)
    ]!++;
  }
  let inside = 0;
  let away = 0;
  for (const b of buildings.values()) {
    if (b.owner !== myPlayerId()) continue;
    inside += b.garrison;
    away += b.away;
  }
  const next = {
    rows: [...rows.values()].sort((a, b) => a.kind - b.kind),
    inside,
    away,
  };
  setArmy(old => (same(old, next) ? old : next));
}
