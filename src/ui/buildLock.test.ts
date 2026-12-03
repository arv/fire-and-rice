import {describe, expect, it} from 'vitest';
import {buildingDef} from '../sim/defs/buildings';
import {upgradeDef} from '../sim/defs/upgrades';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import * as Policy from '../sim/ids/policyIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types';
import * as U from '../sim/ids/upgradeIdEnum.ts';
import {
  buildingLock,
  menuBuildings,
  siteWords,
  upgradeLock,
  type Standing,
} from './buildLock';

const standing = (
  patch: Partial<Standing> = {},
  ...owned: BuildingTypeId[]
): Standing => ({
  tier: Tier.village,
  owned: new Set(owned),
  warriorPolicy: 0,
  ...patch,
});

describe('buildingLock', () => {
  it('leaves tier I open', () => {
    expect(buildingLock(buildingDef(B.woodcutter), standing())).toBeNull();
    expect(buildingLock(buildingDef(B.fort), standing())).toBeNull();
  });

  it('opens tier II with a fort or a castle', () => {
    const smithy = buildingDef(B.smithy);
    expect(buildingLock(smithy, standing())).toBe('Needs a fort');
    expect(buildingLock(smithy, standing({}, B.fort))).toBeNull();
    expect(buildingLock(smithy, standing({}, B.castle))).toBeNull();
  });

  it('wants the building again once it is lost', () => {
    const lost = standing({tier: Tier.domain});
    expect(buildingLock(buildingDef(B.smithy), lost)).toBe(
      'Needs a fort again',
    );
  });

  it('opens tier III with a castle only', () => {
    const mill = buildingDef(B.powderMill);
    expect(buildingLock(mill, standing({}, B.fort))).toBe('Needs a castle');
    expect(buildingLock(mill, standing({}, B.castle))).toBeNull();
  });

  it('names the policy a building needs', () => {
    const town = buildingDef(B.castleTown);
    expect(buildingLock(town, standing({}, B.castle))).toBe(
      'Needs the warrior class policy',
    );
    const open = standing({warriorPolicy: Policy.warriorClass}, B.castle);
    expect(buildingLock(town, open)).toBeNull();
  });
});

describe('a mission’s build menu', () => {
  it('shows only its own buildings', () => {
    expect(menuBuildings(Tab.materials, 0).map(d => d.id)).toEqual([
      B.woodcutter,
      B.charcoalKiln,
      B.quarry,
    ]);
    expect(menuBuildings(Tab.food, 0)).toEqual([]);
  });

  it('shows everything in any other match', () => {
    expect(menuBuildings(Tab.food).map(d => d.id)).toContain(B.sakeBrewery);
  });

  it('refuses the rest, whatever the seat holds', () => {
    const open = standing({mission: 0}, B.castle);
    expect(buildingLock(buildingDef(B.smithy), open)).toBe(
      'Not in this mission',
    );
    expect(buildingLock(buildingDef(B.quarry), open)).toBeNull();
  });
});

describe('upgradeLock', () => {
  it('lets a watchtower become a fort in tier I', () => {
    expect(upgradeLock(upgradeDef(U.fort), standing())).toBeNull();
    expect(upgradeLock(upgradeDef(U.castle), standing())).toBe('Needs a fort');
  });
});

describe('site words', () => {
  it('tell where small, medium and large buildings go', () => {
    expect(siteWords(buildingDef(B.woodcutter))).toBe(
      'Flat, sloped or forest ground',
    );
    expect(siteWords(buildingDef(B.forester))).toBe(
      'Flat, sloped or forest ground',
    );
    expect(siteWords(buildingDef(B.market))).toBe('Flat or sloped ground');
    expect(siteWords(buildingDef(B.headquarters))).toBe('Flat ground');
    expect(siteWords(buildingDef(B.quarry))).toBe('By rock or sulfur');
  });
});
