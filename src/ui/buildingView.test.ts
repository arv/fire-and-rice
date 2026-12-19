import {describe, expect, it} from 'vitest';
import type {BuildingSnap} from '../protocol/messages';
import {previewBuilding} from '../protocol/snapshot';
import {buildingDef} from '../sim/defs/buildings';
import {GOOD_IDS, goodDef} from '../sim/defs/goods';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types';
import * as Unit from '../sim/ids/unitTypeIdEnum.ts';
import * as U from '../sim/ids/upgradeIdEnum.ts';
import {
  auraBonus,
  ceremonyLine,
  auraReach,
  forgeView,
  inputLines,
  paddyReach,
  produces,
  saleLines,
  shelves,
  statusLine,
  upgradeOffers,
  workerLine,
} from './buildingView';

const make = (
  type: BuildingTypeId,
  patch: Partial<BuildingSnap> = {},
): BuildingSnap => ({...previewBuilding(1, type, 0, 0, 0), ...patch});

const standing = {tier: Tier.village, owned: new Set<BuildingTypeId>()};

describe('building panel lines', () => {
  it('marks the inputs a cycle is short of', () => {
    const kiln = make(B.charcoalKiln, {inputs: {[Good.log]: 1}});
    expect(inputLines(kiln)).toEqual([
      {good: Good.log, need: 2, have: 1, missing: true},
    ]);
  });

  it('adds food for heavy work', () => {
    const tatara = make(B.tatara, {
      inputs: {[Good.ironSand]: 2, [Good.charcoal]: 2, [Good.fish]: 1},
    });
    expect(inputLines(tatara).at(-1)).toEqual({
      good: 0,
      need: 1,
      have: 1,
      missing: false,
    });
    expect(inputLines(tatara).every(l => !l.missing)).toBe(true);
  });

  it('names the missing good in the status', () => {
    const kiln = make(B.charcoalKiln, {
      status: Status.noInput,
      missing: Good.log,
    });
    expect(statusLine(kiln)).toEqual({
      text: 'Waiting for goods: log',
      good: Good.log,
      tone: 'warn',
    });
    expect(statusLine({...kiln, paused: true}).tone).toBe('idle');
  });

  it('describes the worker and the tool', () => {
    expect(workerLine(make(B.woodcutter, {staffed: true}))).toMatchObject({
      name: 'Woodcutter',
      tool: Good.axe,
      staffed: true,
      toolMissing: false,
    });
    expect(workerLine(make(B.granary))).toBeNull();
    expect(
      workerLine(make(B.woodcutter, {state: BuildingState.site})),
    ).toBeNull();
  });

  it('does not offer what is installed, and offers a drill once a game', () => {
    const weir = make(B.ricePaddy, {upgrades: [U.irrigationWeir]});
    const open = {...standing, warriorPolicy: 0 as const};
    expect(upgradeOffers(weir, open).map(o => o.def.id)).toEqual([
      U.fertilising,
    ]);
    const drilled = make(B.castle, {id: 2, upgrades: [U.volleyDrill]});
    const other = make(B.castle, {id: 3, x: 20});
    const drill = upgradeOffers(
      other,
      {...open, tier: Tier.province, owned: new Set([B.castle])},
      [drilled, other],
    ).find(o => o.def.id === U.volleyDrill);
    expect(drill!.lock).toBe('One per game: you have it');
  });

  it('says where a shared upgrade is going in', () => {
    const paying = make(B.swordsmith, {id: 2, upgrade: U.foldedSteel});
    const other = make(B.swordsmith, {id: 3, x: 20});
    const [offer] = upgradeOffers(
      other,
      {
        ...standing,
        tier: Tier.province,
        owned: new Set([B.castle]),
        warriorPolicy: 0 as const,
      },
      [paying, other],
    );
    expect(offer!.lock).toBe('Going in at another swordsmith');
  });

  it('words a market’s wait by what it was told to sell', () => {
    const market = make(B.market, {status: Status.noInput});
    expect(statusLine(market).text).toBe('Choose what to trade');
    expect(statusLine({...market, sales: [Good.log]}).text).toBe(
      'Nothing to sell yet',
    );
    expect(produces(market)).toBe(true);
    const lines = saleLines({[Good.log]: 0.5}, 0);
    expect(lines.find(l => l.good === Good.log)!.price).toBe(0.5);
    expect(lines.some(l => l.good === Good.coin)).toBe(false);
  });

  it('counts what a scribe and a shrine reach', () => {
    const scribe = make(B.scribeHouse, {x: 10, y: 10});
    const paddy = make(B.ricePaddy, {id: 2, x: 14, y: 10, surveyed: true});
    const far = make(B.ricePaddy, {id: 3, x: 30, y: 10});
    expect(paddyReach(scribe, [scribe, paddy, far])).toEqual({
      count: 1,
      done: 1,
    });
    const shrine = make(B.shrine, {id: 4, x: 12, y: 12, staffed: true});
    const kiln = make(B.charcoalKiln, {id: 5, x: 13, y: 13});
    expect(auraBonus(kiln, [shrine], 0).bonus).toBe(0.1);
    expect(auraBonus(kiln, [{...shrine, staffed: false}], 0).bonus).toBe(0);
    expect(auraBonus(paddy, [shrine], 0).bonus).toBe(0);
    expect(auraReach(shrine, [shrine, paddy, kiln], 0)).toBe(1);
  });

  it('offers no upgrade into what the mission leaves out', () => {
    const fort = make(B.fort);
    const seat = {...standing, warriorPolicy: 0 as const};
    const ids = (mission: number) =>
      upgradeOffers(fort, {...seat, mission}).map(o => o.def.id);
    expect(ids(2)).toEqual([]);
    expect(ids(5)).toEqual([U.castle]);
  });

  it('offers upgrades with what locks them', () => {
    const tower = upgradeOffers(make(B.watchtower), {
      ...standing,
      warriorPolicy: 0,
    });
    expect(tower.map(o => [o.def.id, o.lock])).toEqual([[U.fort, null]]);
    const paddy = upgradeOffers(make(B.ricePaddy), {
      ...standing,
      warriorPolicy: 0,
    });
    expect(paddy.map(o => o.lock)).toEqual(['Needs a fort', 'Needs a fort']);
  });
});

describe("the smith's line", () => {
  // Shovel and matchlock, as the smithy's recipes number them.
  const SHOVEL = 1;
  const MATCHLOCK = 8;
  const smithy = (patch: Partial<BuildingSnap> = {}): BuildingSnap =>
    make(B.smithy, patch);

  it('is for smithies only', () => {
    expect(forgeView(make(B.charcoalKiln))).toBeNull();
    expect(forgeView(smithy({state: BuildingState.site}))).toBeNull();
  });

  it('names the good in hand and how far along it is', () => {
    const forge = {recipe: SHOVEL, inHand: true};
    expect(forgeView(smithy({progress01: 0.45, forge}))).toEqual({
      good: Good.shovel,
      head: 'Forging: shovel',
      progress: 0.45,
    });
  });

  it('names the next good, leaving what it waits for to the inputs', () => {
    const view = forgeView(
      smithy({
        status: Status.noInput,
        missing: Good.pigIron,
        forge: {recipe: SHOVEL, inHand: false},
      }),
    );
    expect(view).toEqual({
      good: Good.shovel,
      head: 'Next: shovel',
      progress: 0,
    });
  });

  it('rests when everything is kept, and says when paused', () => {
    expect(forgeView(smithy())).toEqual({
      good: 0,
      head: 'Resting',
      progress: 0,
    });
    expect(forgeView(smithy({paused: true}))!.head).toBe('Paused');
  });

  it('shows the inputs of the good it has chosen, not the last one made', () => {
    // All a smithy makes takes the same today: for this, a matchlock takes
    // one pig iron more.
    const {inputs} = buildingDef(B.smithy).recipes[MATCHLOCK]!;
    const given = inputs[Good.pigIron]!;
    const need = (): number | undefined =>
      inputLines(
        smithy({recipe: SHOVEL, forge: {recipe: MATCHLOCK, inHand: false}}),
      ).find(l => l.good === Good.pigIron)?.need;
    try {
      inputs[Good.pigIron] = 2;
      expect(need()).toBe(2);
    } finally {
      inputs[Good.pigIron] = given;
    }
    expect(need()).toBe(1);
  });

  it('does not call a smith walking to his next good resting', () => {
    const next = {recipe: SHOVEL, inHand: false};
    expect(statusLine(smithy({forge: next})).text).toBe('Working');
  });
});

describe('the shelves of a store', () => {
  it('keeps a place for every good the headquarters takes', () => {
    const hq = make(B.headquarters, {stock: {[Good.rice]: 4}});
    expect(shelves(hq).length).toBe(GOOD_IDS.length);
    expect(shelves(hq).find(([g]) => g === Good.rice)).toEqual([Good.rice, 4]);
    expect(shelves(hq).find(([g]) => g === Good.log)).toEqual([Good.log, 0]);
  });

  it('keeps a place for food alone in a granary, and shows what else is there', () => {
    const granary = make(B.granary, {stock: {[Good.log]: 2}});
    const goods = shelves(granary).map(([g]) => g);
    expect(goods.slice(0, -1).every(g => goodDef(g).food)).toBe(true);
    expect(goods).toContain(Good.rice);
    expect(shelves(granary).at(-1)).toEqual([Good.log, 2]);
  });
});

describe('the tea house line', () => {
  const house = make(B.teaHouse, {x: 0, y: 0});
  const fort = make(B.fort, {
    x: 6,
    y: 0,
    troops: [{kind: Unit.samurai, rank: 2}],
  });

  it('names whom the next ceremony raises', () => {
    expect(ceremonyLine(house, [house, fort], false)).toMatch(
      /rank 2 samurai .* rises to rank 3/,
    );
  });

  it('raises nobody while rice is owed, as the sim judges it', () => {
    expect(ceremonyLine(house, [house, fort], true)).toMatch(
      /rice is owed.*prestige only/i,
    );
  });
});
