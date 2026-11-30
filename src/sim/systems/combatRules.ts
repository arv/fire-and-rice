/** The rules of combat that orders and fighting both ask. */
import {buildingDef} from '../defs/buildings.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';

/** Only military buildings and the HQ have a place in a fight. */
export function isAttackable(b: {type: BuildingType}): boolean {
  return (
    b.type === BuildingTypeId.headquarters || buildingDef(b.type).garrison > 0
  );
}
