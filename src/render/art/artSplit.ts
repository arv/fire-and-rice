/**
 * A build's pack comes in two parts: first what the village behind the menu
 * shows (render/menuVillage.ts), with all the goods and the landscape, and
 * then every other building and person. The village is half of what a match
 * needs, and is seen that much sooner.
 */
import type {BuildingSnap} from '../../protocol/messages.ts';
import type {UnitRow} from '../../protocol/sabLayout.ts';
import {NO_GOOD} from '../../sim/defs/goods.ts';
import type {ProfessionId, UnitTypeId} from '../../sim/ids/types.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import type {ArtModel, BuildingSnapshot} from './buildingKit.ts';
import {designOf} from './peopleLayer.ts';
import type {PersonModel, UnitKit} from './unitKit.ts';

/** The designs a world draws, by the names the kits keep them under. */
export interface Cast {
  buildings: ReadonlySet<string>;
  people: ReadonlySet<string>;
}

/** Who and what stands in a world. A carrier changes his look with his load,
 * so all three of the looks are in any cast. */
export function castOf(
  buildings: Iterable<BuildingSnap>,
  units: Iterable<Pick<UnitRow, 'kind' | 'profession'>>,
): Cast {
  const people = new Set(['carrier', 'carrierPole', 'carrierSling']);
  for (const unit of units) {
    // A horse is no person: the horses come with the first part.
    if (unit.kind === U.packHorse) continue;
    people.add(
      designOf(
        unit.kind as UnitTypeId,
        unit.profession as ProfessionId,
        NO_GOOD,
      ),
    );
  }
  return {
    buildings: new Set([...buildings].map(b => String(b.type))),
    people,
  };
}

/** The designs that come after, and the relief of every texture: the village
 * is seen without it until then. */
export interface LaterArt {
  relief: Uint8Array;
  buildings: ReadonlyMap<string, ArtModel>;
  people: ReadonlyMap<string, PersonModel>;
}

interface Splittable {
  relief?: Uint8Array;
  buildings: BuildingSnapshot;
  units: UnitKit;
}

/** `kits` with the models of `cast` alone, and the rest apart. */
export function splitKits<K extends Splittable>(
  {relief, ...kits}: K,
  cast: Cast,
): {first: Omit<K, 'relief'>; later: LaterArt} {
  const part = <V>(
    all: ReadonlyMap<string, V>,
    names: ReadonlySet<string>,
  ): [Map<string, V>, Map<string, V>] => {
    const first = new Map<string, V>();
    const later = new Map<string, V>();
    for (const [name, model] of all) {
      (names.has(name) ? first : later).set(name, model);
    }
    return [first, later];
  };
  if (!relief) throw new Error('art with no relief');
  const [buildings, otherBuildings] = part(
    kits.buildings.models,
    cast.buildings,
  );
  const [people, otherPeople] = part(kits.units.people, cast.people);
  return {
    first: {
      ...kits,
      buildings: {...kits.buildings, models: buildings},
      units: {...kits.units, people},
    },
    later: {relief, buildings: otherBuildings, people: otherPeople},
  };
}
