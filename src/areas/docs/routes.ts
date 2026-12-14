import {BUILDING_DEFS} from '../../sim/defs/buildings';
import {GOOD_DEFS} from '../../sim/defs/goods';
import {UNIT_DEFS} from '../../sim/defs/units';
import type {BuildingTypeId, GoodId, UnitTypeId} from '../../sim/ids/types';

/**
 * The guide's pages that are about an idea rather than a thing: one page
 * each, in the order the side list shows them.
 */
export const TOPICS = [
  {key: 'tiers', title: 'Tiers'},
  {key: 'trades', title: 'Trades'},
  {key: 'upgrades', title: 'Upgrades'},
  {key: 'policies', title: 'Policies'},
  {key: 'seasons', title: 'Seasons'},
  {key: 'logistics', title: 'Carrying'},
  {key: 'market', title: 'Trade'},
  {key: 'war', title: 'War'},
  {key: 'winning', title: 'Winning'},
  {key: 'difficulty', title: 'Opponents'},
] as const;

export type TopicKey = (typeof TOPICS)[number]['key'];

/**
 * What a /docs address names. Pure: the screen feeds it location.pathname
 * and tests feed it strings. A typo in a hand-edited address is a page that
 * says so, never a throw.
 */
export type DocsRoute =
  | {page: 'index'}
  | {page: 'buildings'}
  | {page: 'building'; id: BuildingTypeId}
  | {page: 'units'}
  | {page: 'unit'; id: UnitTypeId}
  | {page: 'goods'}
  | {page: 'good'; id: GoodId}
  | {page: 'topic'; key: TopicKey}
  | {page: 'missing'; path: string};

const byKey = <T extends {key: string; id: number}>(
  defs: readonly T[],
): ReadonlyMap<string, T['id']> => new Map(defs.map(d => [d.key, d.id]));

const BUILDING_BY_KEY = byKey(BUILDING_DEFS);
const UNIT_BY_KEY = byKey(UNIT_DEFS);
const GOOD_BY_KEY = byKey(GOOD_DEFS);
const TOPIC_KEYS: ReadonlySet<string> = new Set(TOPICS.map(t => t.key));

export function parseDocsPath(pathname: string): DocsRoute {
  const missing = {page: 'missing', path: pathname} as const;
  const parts = pathname.split('/').filter(p => p !== '');
  if (parts[0] !== 'docs' || parts.length > 3) return missing;
  const [, section, key] = parts;
  if (section === undefined) return {page: 'index'};
  const one = <Id>(
    table: ReadonlyMap<string, Id>,
    list: DocsRoute,
    make: (id: Id) => DocsRoute,
  ): DocsRoute => {
    if (key === undefined) return list;
    const id = table.get(key);
    return id === undefined ? missing : make(id);
  };
  switch (section) {
    case 'buildings':
      return one(BUILDING_BY_KEY, {page: 'buildings'}, id => ({
        page: 'building',
        id,
      }));
    case 'units':
      return one(UNIT_BY_KEY, {page: 'units'}, id => ({page: 'unit', id}));
    case 'goods':
      return one(GOOD_BY_KEY, {page: 'goods'}, id => ({page: 'good', id}));
  }
  if (key === undefined && TOPIC_KEYS.has(section)) {
    return {page: 'topic', key: section as TopicKey};
  }
  return missing;
}

export const buildingHref = (id: BuildingTypeId): string =>
  `/docs/buildings/${BUILDING_DEFS[id - 1]!.key}`;
export const unitHref = (id: UnitTypeId): string =>
  `/docs/units/${UNIT_DEFS[id - 1]!.key}`;
export const goodHref = (id: GoodId): string =>
  `/docs/goods/${GOOD_DEFS[id - 1]!.key}`;
export const topicHref = (key: TopicKey, anchor?: string): string =>
  `/docs/${key}${anchor ? `#${anchor}` : ''}`;
