import type {CommandOf} from '../commands.ts';
import {addGoods, GOOD_IDS} from '../defs/goods.ts';
/** Sandbox switches. Honoured only where the world allows admin, which a
 * networked match does not. */
import {UNIT_TYPE_IDS, unitDef} from '../defs/units.ts';
import * as Admin from '../ids/adminActionEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import type {GoodId, Owner, UnitTypeId} from '../ids/types.ts';
import {spawnUnit, walkableTilesNear, type World} from '../world.ts';
import type {System} from './system.ts';

const MAX_SPAWN = 500;

function applyAdmin(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.admin>,
): void {
  if (!world.admin.enabled) return;
  switch (cmd.action) {
    case Admin.toggleInstantBuild:
      world.admin.instantBuild = !world.admin.instantBuild;
      break;
    case Admin.grantGoods: {
      if (!GOOD_IDS.includes(cmd.arg as GoodId)) return;
      for (const b of world.buildings.values()) {
        if (b.owner !== playerId || b.type !== BuildingTypeId.headquarters) {
          continue;
        }
        addGoods(b.stock, cmd.arg as GoodId, cmd.count);
        break;
      }
      break;
    }
    case Admin.spawnUnit: {
      if (!UNIT_TYPE_IDS.includes(cmd.arg as UnitTypeId)) return;
      const kind = unitDef(cmd.arg as UnitTypeId).id;
      const count = Math.min(cmd.count, MAX_SPAWN);
      const size = world.map.size;
      for (const idx of walkableTilesNear(world.map, cmd.x, cmd.y, count)) {
        spawnUnit(
          world,
          kind,
          playerId,
          (idx % size) + 0.5,
          ((idx / size) | 0) + 0.5,
        );
      }
      break;
    }
  }
}

export function adminSystem(): System {
  return {name: 'admin', commands: {[K.admin]: applyAdmin}};
}
