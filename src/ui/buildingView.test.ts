import {describe, expect, it} from 'vitest';
import type {BuildingSnap} from '../protocol/messages';
import {previewBuilding} from '../protocol/snapshot';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Reason from '../sim/ids/forgeReasonEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types';
import * as Unit from '../sim/ids/unitTypeIdEnum.ts';
import * as U from '../sim/ids/upgradeIdEnum.ts';
import {
  auraBonus,
  auraReach,
  forgeView,
  inputLines,
  paddyReach,
  produces,
  saleLines,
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
      text: 'Waiting for input: log',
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
    expect(drill!.lock).toBe('Only once a game, and you have it');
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
    expect(statusLine(market).text).toBe('Choose what to sell');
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

  it('names the good in hand, how far along, and the post it is for', () => {
    const view = forgeView(
      smithy({
        progress01: 0.45,
        forge: {
          recipe: SHOVEL,
          inHand: true,
          why: Reason.post,
          whom: B.ironSandPit,
        },
      }),
    );
    expect(view).toEqual({
      good: Good.shovel,
      head: 'Forging: shovel',
      progress: 0.45,
      inHand: true,
      wait: '',
      why: 'For an iron-sand pit, which stands empty without one.',
    });
  });

  it('says what comes next and what it waits for', () => {
    const view = forgeView(
      smithy({
        status: Status.noInput,
        missing: Good.pigIron,
        forge: {
          recipe: SHOVEL,
          inHand: false,
          why: Reason.soldier,
          whom: Unit.ashigaru,
        },
      }),
    )!;
    expect(view.head).toBe('Next: shovel');
    expect(view.wait).toBe('Waiting for pig iron.');
    expect(view.why).toBe('For an ashigaru in training.');
    expect(view.progress).toBe(0);
  });

  it('gives the list and a builder as reasons', () => {
    const list = {recipe: SHOVEL, inHand: false, why: Reason.list, whom: 0};
    expect(forgeView(smithy({forge: list}))!.why).toBe(
      'Your list wants more of it in store.',
    );
    const site = {...list, why: Reason.site, whom: B.castle};
    expect(forgeView(smithy({forge: site}))!.why).toBe(
      'For a builder: a castle site waits for one.',
    );
  });

  it('rests when everything is kept', () => {
    const view = forgeView(smithy())!;
    expect(view.good).toBe(0);
    expect(view.head).toBe('Resting');
    expect(view.wait).toBe('Everything on your list is in store.');
    expect(view.why).toBe('Nobody waits for a tool or weapon either.');
  });

  it('shows the inputs of the good it has chosen, not the last one made', () => {
    const lines = inputLines(
      smithy({
        recipe: SHOVEL,
        forge: {recipe: MATCHLOCK, inHand: false, why: Reason.list, whom: 0},
      }),
    );
    expect(lines.find(l => l.good === Good.pigIron)?.need).toBe(2);
  });

  it('does not call a smith walking to his next good resting', () => {
    const next = {recipe: SHOVEL, inHand: false, why: Reason.list, whom: 0};
    expect(statusLine(smithy({forge: next})).text).toBe('Working');
  });
});
