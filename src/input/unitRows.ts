import {auxByte, type SabReader} from '../protocol/sabLayout';
import {unitDef} from '../sim/defs/units';
import type {EntityId, Owner, UnitTypeId} from '../sim/ids/types';
import {myPlayerId} from '../ui/store';

/** The units of the newest publish, asked after by id. */
export class UnitRows {
  readonly #units: SabReader;

  constructor(units: SabReader) {
    this.#units = units;
  }

  get latest(): SabReader['latest'] {
    return this.#units.latest;
  }

  /** Where a living unit is in it. */
  row(id: EntityId): number | undefined {
    const {latest} = this.#units;
    const i = latest.index.get(id);
    return i !== undefined && auxByte(latest, i, 'hpPct') > 0 ? i : undefined;
  }

  /** The living ones of these. */
  alive(ids: readonly EntityId[]): EntityId[] {
    return ids.filter(id => this.row(id) !== undefined);
  }

  /** Published as dead. Someone merely out of sight, such as a soldier inside
   * a fort, is not published, and is not. */
  isDead(id: EntityId): boolean {
    return this.latest.index.has(id) && this.row(id) === undefined;
  }

  ownerOf(id: EntityId): Owner | undefined {
    const i = this.row(id);
    return i === undefined ? undefined : auxByte(this.latest, i, 'owner');
  }

  isOwn(id: EntityId): boolean {
    return this.ownerOf(id) === myPlayerId();
  }

  kindOf(id: EntityId): UnitTypeId | undefined {
    const i = this.row(id);
    return i === undefined
      ? undefined
      : (auxByte(this.latest, i, 'kind') as UnitTypeId);
  }

  /** Your soldiers on the map, or those of one type. */
  ownSoldiers(kind?: UnitTypeId): EntityId[] {
    const {latest} = this;
    const ids: EntityId[] = [];
    for (let i = 0; i < latest.count; i++) {
      const id = latest.ids[i]!;
      if (!this.isOwn(id)) continue;
      const found = this.kindOf(id)!;
      if (unitDef(found).soldier && (kind === undefined || found === kind)) {
        ids.push(id);
      }
    }
    return ids;
  }
}
