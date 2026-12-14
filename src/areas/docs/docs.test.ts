import {describe, expect, it} from 'vitest';
import {BUILDING_DEFS} from '../../sim/defs/buildings';
import {GOOD_IDS} from '../../sim/defs/goods';
import {PROFESSION_DEFS} from '../../sim/defs/professions';
import {UNIT_DEFS} from '../../sim/defs/units';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {
  SOURCES,
  UNSOURCED,
  USES,
  fmtTicks,
  perMinute,
  workplacesOf,
} from './data';
import {BUILDING_HISTORY, GOOD_HISTORY, UNIT_HISTORY} from './history';
import {
  TOPICS,
  buildingHref,
  goodHref,
  parseDocsPath,
  topicHref,
  unitHref,
} from './routes';
import {pictured, sceneOf} from './scene';

describe('the guide’s addresses', () => {
  it('reads every page’s own address back as that page', () => {
    for (const d of BUILDING_DEFS) {
      expect(parseDocsPath(buildingHref(d.id))).toEqual({
        page: 'building',
        id: d.id,
      });
    }
    for (const d of UNIT_DEFS) {
      expect(parseDocsPath(unitHref(d.id))).toEqual({page: 'unit', id: d.id});
    }
    for (const id of GOOD_IDS) {
      expect(parseDocsPath(goodHref(id))).toEqual({page: 'good', id});
    }
    for (const t of TOPICS) {
      expect(parseDocsPath(topicHref(t.key))).toEqual({
        page: 'topic',
        key: t.key,
      });
    }
  });

  it('reads the front page and the lists', () => {
    expect(parseDocsPath('/docs')).toEqual({page: 'index'});
    expect(parseDocsPath('/docs/')).toEqual({page: 'index'});
    expect(parseDocsPath('/docs/buildings')).toEqual({page: 'buildings'});
    expect(parseDocsPath('/docs/units/')).toEqual({page: 'units'});
    expect(parseDocsPath('/docs/goods')).toEqual({page: 'goods'});
  });

  it('answers a typo with a missing page, never a throw', () => {
    for (const path of [
      '/docs/buildings/castel',
      '/docs/nope',
      '/docs/tiers/extra',
      '/docs/goods/rice/more',
      '/docs/units/__proto__',
      '/elsewhere',
    ]) {
      expect(parseDocsPath(path)).toEqual({page: 'missing', path});
    }
  });
});

describe('the cross-references', () => {
  it('finds a source for every good', () => {
    expect(UNSOURCED).toEqual([]);
  });

  it('finds a use for every good', () => {
    for (const id of GOOD_IDS) {
      expect(USES.get(id)?.length ?? 0, `good ${id}`).toBeGreaterThan(0);
    }
  });

  it('reads the rates off the recipes', () => {
    // The woodcutter: one log a cycle.
    const log = SOURCES.get(Good.log)!.find(
      s => s.kind === 'recipe' && s.building === B.woodcutter,
    );
    expect(log?.kind).toBe('recipe');
    if (log?.kind !== 'recipe') return;
    expect(perMinute(log.n, log.recipe.ticks)).toBeCloseTo(
      (60 * log.n) / (log.recipe.ticks / 20),
    );
  });

  it('names the smithy among the users of pig iron and charcoal', () => {
    for (const good of [Good.pigIron, Good.charcoal]) {
      expect(
        USES.get(good)!.some(
          u => u.kind === 'recipe' && u.building === B.smithy,
        ),
      ).toBe(true);
    }
  });

  it('puts every trade with a tool somewhere, the builder at any site', () => {
    for (const trade of PROFESSION_DEFS) {
      if (!trade.tool || trade.id === Job.builder) continue;
      expect(workplacesOf(trade).length, trade.name).toBeGreaterThan(0);
    }
  });

  it('formats times the way the game counts them', () => {
    expect(fmtTicks(20)).toBe('1 s');
    expect(fmtTicks(450)).toBe('22.5 s');
    expect(fmtTicks(1800)).toBe('1 min 30 s');
    expect(fmtTicks(9600)).toBe('8 min');
  });
});

describe('the history notes', () => {
  /** A number from the game would go stale after a balance change, so the
   * prose carries none: only years, which do not. */
  const NOT_A_YEAR = /(?<!\d)(?!1[0-9]{3}(?!\d))\d+/;

  it('say no number but a year', () => {
    for (const h of [
      ...Object.values(BUILDING_HISTORY),
      ...Object.values(UNIT_HISTORY),
      ...Object.values(GOOD_HISTORY),
    ]) {
      expect(h.text.length).toBeGreaterThan(0);
      for (const para of h.text) expect(para).not.toMatch(NOT_A_YEAR);
    }
  });
});

describe('the pictures', () => {
  it('stand every building, at work where it has a worker', () => {
    for (const def of BUILDING_DEFS) {
      const scene = sceneOf({kind: 'building', id: def.id});
      expect(scene, def.key).not.toBeNull();
      const [b] = scene!.town.buildings.values();
      expect(b!.type, def.key).toBe(def.id);
      const working = scene!.town.units.some(u => u.role === 'worker');
      expect(working, def.key).toBe(def.workers > 0);
    }
  });

  it('show every unit but the boat, which wants open water', () => {
    for (const def of UNIT_DEFS) {
      const subject = {kind: 'unit', id: def.id} as const;
      expect(pictured(subject), def.key).toBe(def.id !== U.boat);
      const scene = sceneOf(subject);
      expect(scene !== null, def.key).toBe(pictured(subject));
      if (scene && def.id !== U.worker) {
        expect(
          scene.town.units.some(u => u.kind === def.id),
          def.key,
        ).toBe(true);
      }
    }
  });
});
