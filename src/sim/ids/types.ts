/**
 * The value types of every id enum, in one place. Types only: import the
 * members from the enum module itself (shared/enum.ts says why).
 */
import type {Enum} from '../../shared/enum.ts';
import type * as AbilityIdNs from './abilityIdEnum.ts';
import type * as AdminActionNs from './adminActionEnum.ts';
import type * as BuildingStateNs from './buildingStateEnum.ts';
import type * as BuildingStatusNs from './buildingStatusEnum.ts';
import type * as BuildingTypeIdNs from './buildingTypeIdEnum.ts';
import type * as BuildMenuTabNs from './buildMenuTabEnum.ts';
import type * as CommandKindNs from './commandKindEnum.ts';
import type * as ConsumerIdNs from './consumerIdEnum.ts';
import type * as CropStageNs from './cropStageEnum.ts';
import type * as DifficultyNs from './difficultyEnum.ts';
import type * as EventKindNs from './eventKindEnum.ts';
import type * as FootprintSizeNs from './footprintSizeEnum.ts';
import type * as ForgeReasonNs from './forgeReasonEnum.ts';
import type * as GoodIdNs from './goodIdEnum.ts';
import type * as MatchStateNs from './matchStateEnum.ts';
import type * as NodeIdNs from './nodeIdEnum.ts';
import type * as PathLevelNs from './pathLevelEnum.ts';
import type * as PlayerKindNs from './playerKindEnum.ts';
import type * as PolicyIdNs from './policyIdEnum.ts';
import type * as ProfessionIdNs from './professionIdEnum.ts';
import type * as SeasonIdNs from './seasonIdEnum.ts';
import type * as SiteRuleNs from './siteRuleEnum.ts';
import type * as TerrainIdNs from './terrainIdEnum.ts';
import type * as TierIdNs from './tierIdEnum.ts';
import type * as UnitActionNs from './unitActionEnum.ts';
import type * as UnitOrderNs from './unitOrderEnum.ts';
import type * as UnitTypeIdNs from './unitTypeIdEnum.ts';
import type * as UpgradeIdNs from './upgradeIdEnum.ts';

export type AbilityId = Enum<typeof AbilityIdNs>;
export type AdminAction = Enum<typeof AdminActionNs>;
export type BuildingState = Enum<typeof BuildingStateNs>;
export type BuildingStatus = Enum<typeof BuildingStatusNs>;
export type BuildingTypeId = Enum<typeof BuildingTypeIdNs>;
export type BuildMenuTab = Enum<typeof BuildMenuTabNs>;
export type CommandKind = Enum<typeof CommandKindNs>;
export type ConsumerId = Enum<typeof ConsumerIdNs>;
export type CropStage = Enum<typeof CropStageNs>;
export type DifficultyId = Enum<typeof DifficultyNs>;
export type EventKind = Enum<typeof EventKindNs>;
export type FootprintSize = Enum<typeof FootprintSizeNs>;
export type ForgeReason = Enum<typeof ForgeReasonNs>;
export type GoodId = Enum<typeof GoodIdNs>;
export type MatchState = Enum<typeof MatchStateNs>;
export type NodeId = Enum<typeof NodeIdNs>;
export type PathLevel = Enum<typeof PathLevelNs>;
export type PlayerKind = Enum<typeof PlayerKindNs>;
export type PolicyId = Enum<typeof PolicyIdNs>;
export type ProfessionId = Enum<typeof ProfessionIdNs>;
export type SeasonId = Enum<typeof SeasonIdNs>;
export type SiteRule = Enum<typeof SiteRuleNs>;
export type TerrainId = Enum<typeof TerrainIdNs>;
export type TierId = Enum<typeof TierIdNs>;
export type UnitAction = Enum<typeof UnitActionNs>;
export type UnitOrder = Enum<typeof UnitOrderNs>;
export type UnitTypeId = Enum<typeof UnitTypeIdNs>;
export type UpgradeId = Enum<typeof UpgradeIdNs>;

/** An entity id. Units and buildings share one 32-bit counter. */
export type EntityId = number;
/** A seat index, 0..3. */
export type Owner = number;
/** Where an id field means "nothing". */
export const NO_ID = -1;
