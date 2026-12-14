import {For, Show, type JSX} from 'solid-js';
import {BUILD_TABS, buildShortcut} from '../../../input/buildKeys';
import {
  BUILDING_DEFS,
  buildingDef,
  type BuildingDef,
  type RecipeDef,
} from '../../../sim/defs/buildings';
import {RANK_BONUS, SPEAR_VS_MOUNTED} from '../../../sim/defs/combat';
import {FOOD_GOODS} from '../../../sim/defs/economy';
import {GOOD_DEFS, goodDef, goodEntries} from '../../../sim/defs/goods';
import {LED_SPEED} from '../../../sim/defs/logistics';
import {BUY_PRICE_FACTOR} from '../../../sim/defs/market';
import {GUILD_CRAFTED_BONUS} from '../../../sim/defs/policies';
import {professionDef} from '../../../sim/defs/professions';
import {UNIT_DEFS, unitDef, WALK_SPEED} from '../../../sim/defs/units';
import {upgradeDef} from '../../../sim/defs/upgrades';
import * as Ability from '../../../sim/ids/abilityIdEnum.ts';
import * as B from '../../../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../../../sim/ids/goodIdEnum.ts';
import * as Node from '../../../sim/ids/nodeIdEnum.ts';
import * as Tier from '../../../sim/ids/tierIdEnum.ts';
import type {
  AbilityId,
  BuildingTypeId,
  GoodId,
  NodeId,
  UnitTypeId,
} from '../../../sim/ids/types';
import * as U from '../../../sim/ids/unitTypeIdEnum.ts';
import {
  POLICY_NAMES,
  TIER_NAMES,
  footprintWords,
  siteWords,
} from '../../../ui/buildLock';
import {GoodIcon} from '../../../ui/icons';
import {
  CHARGE_WORDS,
  SPEAR_WALL_WORDS,
  VOLLEY_WORDS,
  buildingWords,
  unitWords,
  upgradeWords,
} from '../../../ui/tooltipText';
import {
  BuildingLink,
  CardGrid,
  DocLink,
  Facts,
  GoodLink,
  HistoryNote,
  PageHead,
  Pile,
  TierBadge,
  UnitLink,
  tierNumeral,
} from '../components';
import {
  AND,
  ARMOURIES,
  SOURCES,
  USES,
  damagePerMinute,
  fmtRate,
  fmtTicks,
  percent,
  perMinute,
  recipeTier,
  upgradeInto,
  upgradesOn,
  BUILDER_WORKPLACE,
  workplacesOf,
  yearlyCrop,
  type Source,
  type Use,
} from '../data';
import {BUILDING_HISTORY, GOOD_HISTORY, UNIT_HISTORY} from '../history';
import {Picture} from '../picture';
import {buildingHref, goodHref, topicHref, unitHref} from '../routes';
import {pictured} from '../scene';

const NODE_WORDS: Readonly<Record<NodeId, string>> = {
  [Node.none]: 'nothing',
  [Node.tree]: 'trees',
  [Node.sapling]: 'saplings',
  [Node.rock]: 'rock',
  [Node.sulfurVent]: 'a sulfur vent',
  [Node.ironSand]: 'iron sand',
  [Node.fish]: 'fishing grounds',
};

const ABILITIES: Readonly<Record<AbilityId, {name: string; words: string}>> = {
  [Ability.spearWall]: {name: 'Spear wall', words: SPEAR_WALL_WORDS},
  [Ability.volley]: {name: 'Volley', words: VOLLEY_WORDS},
  [Ability.charge]: {name: 'Charge', words: CHARGE_WORDS},
};

const TIERS = [Tier.village, Tier.domain, Tier.province] as const;

/** The history's own word, unless it only repeats the name. */
const termOf = (name: string, term?: string): string | undefined =>
  term && term !== name.toLowerCase() ? term : undefined;

const tabName = (def: BuildingDef): string =>
  BUILD_TABS.find(t => t.tab === def.tab)?.name ?? '';

/* ---------------------------------------------------------------- buildings */

function BuildingCard(props: {def: BuildingDef}): JSX.Element {
  return (
    <DocLink href={buildingHref(props.def.id)} class="card">
      <strong>{props.def.name}</strong>
      <span class="sub">
        {footprintWords(props.def)} · {siteWords(props.def)}
      </span>
      <Pile amounts={props.def.cost} none="never built" />
    </DocLink>
  );
}

export function BuildingsPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="The guide"
        title="Buildings"
        lead="The buildings of your domain, by the tier that opens them. Hold a finished fort and the Domain buildings are yours to raise; hold a castle and so are those of the Province."
      />
      <For each={TIERS}>
        {tier => (
          <section>
            <h2>
              {tierNumeral(tier)} · {TIER_NAMES[tier]}
            </h2>
            <For each={BUILD_TABS}>
              {tab => {
                const defs = BUILDING_DEFS.filter(
                  d => d.tier === tier && d.tab === tab.tab,
                );
                return (
                  <Show when={defs.length > 0}>
                    <h3>{tab.name}</h3>
                    <CardGrid>
                      <For each={defs}>{def => <BuildingCard def={def} />}</For>
                    </CardGrid>
                  </Show>
                );
              }}
            </For>
          </section>
        )}
      </For>
    </>
  );
}

/** One recipe as a row: what goes in, what comes out, how long, how fast. */
function RecipeRow(props: {def: BuildingDef; recipe: RecipeDef}): JSX.Element {
  const r = props.recipe;
  const later = recipeTier(props.def, r) > props.def.tier;
  return (
    <tr>
      <td>
        <Show
          when={r.gather}
          fallback={<Pile amounts={r.inputs} none="nothing" />}
        >
          {g => (
            <span>
              {NODE_WORDS[g().node]}
              {g().radius > 0 ? ` within ${g().radius} tiles` : ' underfoot'}
            </span>
          )}
        </Show>
      </td>
      <td>
        <Pile amounts={r.outputs} none="a ceremony" />
      </td>
      <td class="num">
        {fmtTicks(r.ticks)}
        <Show when={r.winterTicks}>
          {w => <span class="sub">{fmtTicks(w())} in winter</span>}
        </Show>
      </td>
      <td class="num">
        <For each={goodEntries(r.outputs)}>
          {([good, n]) => (
            <span class="rate">
              <GoodIcon good={good} /> {fmtRate(perMinute(n, r.ticks))}
            </span>
          )}
        </For>
        <Show when={later}>
          <span class="sub">
            from tier {tierNumeral(recipeTier(props.def, r))}
          </span>
        </Show>
      </td>
    </tr>
  );
}

/** Only a paddy's crop is raised by bonuses and struck by typhoons (the
 * Seasons page); the guide's figure is the crop without either. */
function paddyCrop(id: BuildingTypeId): string {
  return id === B.ricePaddy ? ', before any bonus or typhoon' : '';
}

function Production(props: {def: BuildingDef}): JSX.Element {
  const crop = yearlyCrop(props.def.id);
  return (
    <Show when={props.def.recipes.length > 0 || goodEntries(crop).length > 0}>
      <section>
        <h2>Production</h2>
        <Show when={props.def.recipes.length > 0}>
          <table class="recipes">
            <thead>
              <tr>
                <th>{props.def.recipes[0]!.gather ? 'From' : 'Takes'}</th>
                <th>Makes</th>
                <th class="num">One cycle</th>
                <th class="num">At full pace</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.def.recipes}>
                {recipe => <RecipeRow def={props.def} recipe={recipe} />}
              </For>
            </tbody>
          </table>
          <Show when={props.def.recipes.some(r => r.gather)}>
            <p class="sub">
              A gatherer’s cycle covers the walk within its building’s own
              reach; a work area moved farther out adds the extra walk.
            </p>
          </Show>
        </Show>
        <Show when={goodEntries(crop).length > 0}>
          <p>
            A year’s crop: <Pile amounts={crop} />
            {paddyCrop(props.def.id)}. See{' '}
            <DocLink href={topicHref('seasons')}>Seasons</DocLink> for when it
            is planted and brought in
            {props.def.id === B.ricePaddy && ', and what raises or ruins it'}.
          </p>
        </Show>
      </section>
    </Show>
  );
}

function Upgrades(props: {id: BuildingTypeId}): JSX.Element {
  const from = upgradeInto(props.id);
  return (
    <Show when={upgradesOn(props.id).length > 0 || from}>
      <section>
        <h2>Upgrades</h2>
        <Show when={from}>
          {f => (
            <p>
              Also made from a <BuildingLink lower id={f().on} /> where it
              stands, for <Pile amounts={f().cost} />.
            </p>
          )}
        </Show>
        <ul class="plain">
          <For each={upgradesOn(props.id)}>
            {u => (
              <li>
                <strong>
                  <Show when={u.becomes} fallback={u.name}>
                    {b => <BuildingLink id={b()} />}
                  </Show>
                </strong>{' '}
                <span class="sub">
                  tier {tierNumeral(u.tier)} · <Pile amounts={u.cost} />
                </span>
                <p>{upgradeWords(u.id)}</p>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

function workerFact(def: BuildingDef): JSX.Element {
  if (def.workers === 0) return <span class="faint">none</span>;
  const trade = professionDef(def.worker);
  return (
    <span>
      <DocLink href={topicHref('trades', trade.key)}>
        {def.workers > 1 ? `${def.workers} × ` : ''}
        {trade.name.toLowerCase()}
      </DocLink>
      <Show when={trade.tool || undefined}>
        {tool => (
          <>
            {' with '}
            <GoodLink id={tool()} />
          </>
        )}
      </Show>
      <Show when={trade.heavy}>
        {', '}
        <DocLink href={topicHref('trades', 'heavy')}>heavy work</DocLink>
      </Show>
    </span>
  );
}

export function BuildingPage(props: {id: BuildingTypeId}): JSX.Element {
  const def = buildingDef(props.id);
  const history = BUILDING_HISTORY[props.id];
  const keys = buildShortcut(props.id);
  const military = def.garrison > 0 || def.recruits;
  return (
    <article>
      <PageHead
        kicker={
          <>
            <DocLink href="/docs/buildings">Building</DocLink> ·{' '}
            <TierBadge tier={def.tier} /> · {tabName(def)}
          </>
        }
        title={def.name}
        term={termOf(def.name, history.term)}
        lead={buildingWords(props.id)}
      />
      <Picture
        subject={{kind: 'building', id: props.id}}
        label={`A ${def.name.toLowerCase()} at work`}
      />
      <Facts
        facts={[
          {
            label: 'Cost',
            value: def.buildable ? (
              <Pile amounts={def.cost} />
            ) : (
              <span class="faint">
                never built: each seat starts with one, unless its mission
                starts it in a camp
              </span>
            ),
          },
          {
            label: 'Ground',
            value: `${footprintWords(def)} tiles · ${siteWords(def).toLowerCase()}`,
          },
          {label: 'Worker', value: workerFact(def)},
          def.store !== 'none' && {
            label: 'Stores',
            value:
              def.store === 'all'
                ? 'every good'
                : AND.format(
                    FOOD_GOODS.map(g => goodDef(g).name.toLowerCase()),
                  ),
          },
          military && {label: 'Hit points', value: String(def.hp)},
          def.garrison > 0 && {
            label: 'Garrison',
            value: `${def.garrison} soldiers`,
          },
          def.recruits && {
            label: 'Recruits',
            value: 'new carriers appear here, and carriers are armed here',
          },
          def.popCap > 0 && {
            label: 'Population',
            value: `+${def.popCap} to the limit`,
          },
          def.unlocksTier > 0 && {
            label: 'Opens',
            value: (
              <DocLink href={topicHref('tiers')}>
                tier {tierNumeral(def.unlocksTier as 1 | 2 | 3)} ·{' '}
                {TIER_NAMES[def.unlocksTier as 1 | 2 | 3]}
              </DocLink>
            ),
          },
          def.speedAura > 0 && {
            label: 'Blessing',
            value: `+${percent(def.speedAura)} speed within ${def.radius} tiles`,
          },
          def.requiresPolicy !== undefined && {
            label: 'Needs',
            value: (
              <DocLink href={topicHref('policies')}>
                the {POLICY_NAMES[def.requiresPolicy].toLowerCase()} policy
              </DocLink>
            ),
          },
          {label: 'Sight', value: `${def.sight} tiles`},
          keys.length > 0 && {
            label: 'Keys',
            value: (
              <span>
                <For each={keys}>{k => <kbd>{k}</kbd>}</For>
              </span>
            ),
          },
        ]}
      />
      <Production def={def} />
      <Upgrades id={props.id} />
      <HistoryNote history={history} />
    </article>
  );
}

/* -------------------------------------------------------------------- units */

function UnitCard(props: {id: UnitTypeId}): JSX.Element {
  const def = unitDef(props.id);
  return (
    <DocLink href={unitHref(props.id)} class="card">
      <strong>{def.name}</strong>
      <span class="sub">
        {def.soldier
          ? `${def.hp} hp · ${def.damage} damage${def.mounted ? ' · mounted' : ''}`
          : def.carry > 0
            ? `carries ${def.carry}`
            : ''}
      </span>
      <Show when={def.equipment}>{e => <Pile amounts={e()} />}</Show>
    </DocLink>
  );
}

export function UnitsPage(): JSX.Element {
  const soldiers = UNIT_DEFS.filter(d => d.soldier);
  const people = UNIT_DEFS.filter(d => !d.soldier);
  return (
    <>
      {/* A mission's script musters soldiers ready-made (sim/muster.ts). */}
      <PageHead
        kicker="The guide"
        title="Units"
        lead="Everyone your town raises begins as a carrier. Hand a carrier a tool and you have a worker; hand one weapons and you have a soldier. A mission may bring soldiers ready-made."
      />
      <section>
        <h2>Soldiers</h2>
        <CardGrid>
          <For each={soldiers}>{d => <UnitCard id={d.id} />}</For>
        </CardGrid>
      </section>
      <section>
        <h2>People and transport</h2>
        <CardGrid>
          <For each={people}>{d => <UnitCard id={d.id} />}</For>
        </CardGrid>
      </section>
    </>
  );
}

export function UnitPage(props: {id: UnitTypeId}): JSX.Element {
  const def = unitDef(props.id);
  const history = UNIT_HISTORY[props.id];
  const ability = def.ability !== undefined ? ABILITIES[def.ability] : null;
  return (
    <article>
      <PageHead
        kicker={
          <>
            <DocLink href="/docs/units">Unit</DocLink> ·{' '}
            {def.soldier ? 'Soldier' : 'Civilian'}
          </>
        }
        title={def.name}
        term={termOf(def.name, history.term)}
        lead={unitWords(props.id)}
      />
      <Show when={pictured({kind: 'unit', id: props.id})}>
        <Picture
          subject={{kind: 'unit', id: props.id}}
          label={`${def.name} standing ready`}
        />
      </Show>
      <Facts
        facts={[
          {
            label: 'Hit points',
            // Nobody may strike a boat (mayStrike), whatever its def says.
            value:
              props.id === U.boat
                ? 'none: it cannot be harmed'
                : String(def.hp),
          },
          def.damage > 0 && {
            label: 'Damage',
            value: `${def.damage} every ${fmtTicks(def.attackTicks)} (${Number((damagePerMinute(props.id) / 60).toFixed(1))} a second)`,
          },
          def.soldier && {
            label: 'Reach',
            value: `${def.reach} tiles; goes for enemies within ${def.acquireRadius}`,
          },
          {
            label: 'Speed',
            // A led horse goes at the rope's end, at its leader's pace
            // (movement.ts), not at a pace of its own.
            value:
              props.id === U.packHorse
                ? `its leader’s: ${Number((LED_SPEED * WALK_SPEED).toFixed(2))} tiles a second, ${percent(LED_SPEED)} of a person’s pace`
                : `${Number((def.speed * WALK_SPEED).toFixed(2))} tiles a second${def.mounted ? ', mounted' : ''}`,
          },
          def.carry > 0 && {label: 'Carries', value: `${def.carry} goods`},
          {label: 'Sight', value: `${def.sight} tiles`},
          def.maxRank > 0 && {
            label: 'Ranks',
            value: `up to ${def.maxRank}, each +${percent(RANK_BONUS)} hit points and damage`,
          },
          def.equipment && {
            label: 'Armed with',
            value: <Pile amounts={def.equipment} />,
          },
          def.equipment && {
            label: 'Armed at',
            value: (
              <span class="list">
                <For each={ARMOURIES}>{b => <BuildingLink id={b.id} />}</For>
              </span>
            ),
          },
          def.stipendTicks > 0 && {
            label: 'Stipend',
            value: (
              <span>
                <GoodLink id={Good.rice} n={1} /> every{' '}
                {fmtTicks(def.stipendTicks)}
                {def.stipendOnlyWarriorClass ? (
                  <>
                    {', under the '}
                    <DocLink href={topicHref('policies')}>
                      warrior-class policy
                    </DocLink>
                  </>
                ) : (
                  ', always'
                )}
              </span>
            ),
          },
        ]}
      />
      <Show when={ability}>
        {a => (
          <section>
            <h2>Ability: {a().name}</h2>
            <p>{a().words}</p>
          </section>
        )}
      </Show>
      <Show when={def.ability === Ability.spearWall}>
        <p>
          Ashigaru deal {SPEAR_VS_MOUNTED}× damage to mounted enemies such as
          the <UnitLink lower id={U.samurai} />.
        </p>
      </Show>
      <HistoryNote history={history} />
    </article>
  );
}

/* -------------------------------------------------------------------- goods */

const ARMS: ReadonlySet<GoodId> = new Set(
  UNIT_DEFS.flatMap(d => goodEntries(d.equipment ?? {}).map(([good]) => good)),
);

/** The goods page's shelves, each good on exactly one. */
const SHELVES: readonly {title: string; has: (id: GoodId) => boolean}[] = [
  {title: 'Food', has: id => goodDef(id).food},
  {title: 'Tools', has: id => goodDef(id).tool},
  {title: 'Arms', has: id => ARMS.has(id)},
  {
    title: 'Materials and wares',
    has: id => !goodDef(id).food && !goodDef(id).tool && !ARMS.has(id),
  },
];

export function GoodsPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="The guide"
        title="Goods"
        lead="Nothing in your domain moves by itself: every good is carried by a person, a led pack horse or a boat. Each entry tells you where a good comes from and where it goes."
      />
      <For each={SHELVES}>
        {shelf => (
          <section>
            <h2>{shelf.title}</h2>
            <CardGrid>
              <For each={GOOD_DEFS.filter(d => shelf.has(d.id))}>
                {d => (
                  <DocLink href={goodHref(d.id)} class="card good-card">
                    <GoodIcon good={d.id} />
                    <strong>{d.name}</strong>
                    <span class="sub">
                      {d.marketValue > 0
                        ? `sells for ${d.marketValue}`
                        : 'not traded'}
                    </span>
                  </DocLink>
                )}
              </For>
            </CardGrid>
          </section>
        )}
      </For>
    </>
  );
}

function SourceLine(props: {source: Source}): JSX.Element {
  const s = props.source;
  switch (s.kind) {
    case 'recipe':
      return (
        <li>
          <BuildingLink id={s.building} />:{' '}
          {s.recipe.gather ? (
            `${s.n} from ${NODE_WORDS[s.recipe.gather.node]}`
          ) : (
            <>
              {s.n} from <Pile amounts={s.recipe.inputs} />
            </>
          )}
          , every {fmtTicks(s.recipe.ticks)}{' '}
          <span class="sub">
            ({fmtRate(perMinute(s.n, s.recipe.ticks))}
            {recipeTier(buildingDef(s.building), s.recipe) >
            buildingDef(s.building).tier
              ? `, from tier ${tierNumeral(recipeTier(buildingDef(s.building), s.recipe))}`
              : ''}
            )
          </span>
        </li>
      );
    case 'crop':
      return (
        <li>
          <BuildingLink id={s.building} />: {s.n} a year, from its crop
          {paddyCrop(s.building)} (
          <DocLink href={topicHref('seasons')}>Seasons</DocLink>).
        </li>
      );
    case 'start':
      return (
        <li>
          Each seat starts with {s.n} at its headquarters, or what its mission
          gives.
        </li>
      );
    case 'rule':
      return (
        <li>
          <Show when={s.building}>
            {b => (
              <>
                <BuildingLink id={b()} />:{' '}
              </>
            )}
          </Show>
          {s.words}
        </li>
      );
  }
}

function UseLine(props: {use: Use}): JSX.Element {
  const u = props.use;
  switch (u.kind) {
    case 'build':
      return (
        <li>
          Building a <BuildingLink lower id={u.building} />: {u.n}
        </li>
      );
    case 'upgrade': {
      const up = upgradeDef(u.upgrade);
      return (
        <li>
          {up.name}, an upgrade at a <BuildingLink lower id={up.on} />: {u.n}
        </li>
      );
    }
    case 'recipe':
      return (
        <li>
          <BuildingLink id={u.building} />: {u.n} for{' '}
          <Pile amounts={u.recipe.outputs} none="a ceremony" />
        </li>
      );
    case 'tool':
      return (
        <li>
          The{' '}
          <DocLink href={topicHref('trades', u.trade.key)}>
            {u.trade.name.toLowerCase()}
          </DocLink>
          ’s tool, at{' '}
          <Show
            when={workplacesOf(u.trade).length > 0}
            fallback={BUILDER_WORKPLACE}
          >
            <span class="list">
              <For each={workplacesOf(u.trade)}>
                {b => <BuildingLink id={b.id} />}
              </For>
            </span>
          </Show>
        </li>
      );
    case 'arms':
      return (
        <li>
          Arming a <UnitLink lower id={u.unit} />: {u.n}
        </li>
      );
    case 'rule':
      return (
        <li>
          <Show when={u.building}>
            {b => (
              <>
                <BuildingLink id={b()} />:{' '}
              </>
            )}
          </Show>
          <Show when={u.unit}>
            {un => (
              <>
                <UnitLink id={un()} />:{' '}
              </>
            )}
          </Show>
          {u.words}
          <Show when={u.topic}>
            {t => (
              <>
                {' '}
                <DocLink href={topicHref(t())}>More</DocLink>
              </>
            )}
          </Show>
        </li>
      );
  }
}

export function GoodPage(props: {id: GoodId}): JSX.Element {
  const def = goodDef(props.id);
  const history = GOOD_HISTORY[props.id];
  const sources = SOURCES.get(props.id) ?? [];
  const uses = USES.get(props.id) ?? [];
  const shelf = SHELVES.find(s => s.has(props.id))!.title;
  return (
    <article>
      <PageHead
        kicker={
          <>
            <DocLink href="/docs/goods">Good</DocLink> · {shelf}
          </>
        }
        title={def.name}
        term={termOf(def.name, history.term)}
      />
      <div class="good-hero">
        <GoodIcon good={props.id} />
        <Facts
          facts={[
            {
              label: 'Market',
              value:
                def.marketValue > 0 ? (
                  <DocLink href={topicHref('market')}>
                    sells for {def.marketValue} coin, buys for{' '}
                    {def.marketValue * BUY_PRICE_FACTOR}
                  </DocLink>
                ) : (
                  <span class="faint">not traded</span>
                ),
            },
            def.crafted && {
              label: 'Crafted',
              value: (
                <DocLink href={topicHref('policies')}>
                  +{percent(GUILD_CRAFTED_BONUS)} under the guilds policy
                </DocLink>
              ),
            },
            def.food && {
              label: 'Food',
              value:
                'spoils if left outdoors too long; keeps in a granary or the headquarters',
            },
            def.tool && {
              label: 'Tool',
              value: 'a carrier takes one from store to take up a trade',
            },
          ]}
        />
      </div>
      <section>
        <h2>Comes from</h2>
        <Show
          when={sources.length > 0}
          fallback={<p class="faint">Nowhere: it cannot be had.</p>}
        >
          <ul>
            <For each={sources}>{s => <SourceLine source={s} />}</For>
          </ul>
        </Show>
      </section>
      <section>
        <h2>Used for</h2>
        <Show
          when={uses.length > 0}
          fallback={<p class="faint">Nothing but selling.</p>}
        >
          <ul>
            <For each={uses}>{u => <UseLine use={u} />}</For>
          </ul>
        </Show>
      </section>
      <HistoryNote history={history} />
    </article>
  );
}
