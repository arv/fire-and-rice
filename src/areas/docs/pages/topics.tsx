import {For, Show, type JSX} from 'solid-js';
import {BUILDING_DEFS, buildingDef} from '../../../sim/defs/buildings';
import {
  CEREMONY_MAX_RANK,
  CEREMONY_MIN_RANK,
  FOLDED_STEEL_START_RANK,
  GARRISON_HEAL_PER_SECOND,
  RANK_BONUS,
  SAKE_MAX_RANK,
  SAKE_MAX_RANK_WITH_CASTLE,
  SIEGE_RADIUS,
  SPEAR_VS_MOUNTED,
  TOWER_ALARM_RADIUS,
  TOWER_ARROW_DAMAGE,
  TOWER_ARROW_TICKS,
  TOWER_BOW_RANGE,
} from '../../../sim/defs/combat';
import {DIFFICULTY_DEFS} from '../../../sim/defs/difficulty';
import {
  BASE_POPULATION_CAP,
  BUILD_TICKS_PER_MATERIAL,
  FOOD_GOODS,
  HEAVY_CYCLES_PER_FOOD,
  RECRUIT_RICE,
  RECRUIT_TICKS,
  SPOIL_TICKS,
  START_SETTLERS,
} from '../../../sim/defs/economy';
import {goodDef} from '../../../sim/defs/goods';
import {
  CLEAR_AFTER_TICKS,
  CLEAR_STACK_AT,
  LED_SPEED,
  MIN_CARRIERS,
  PACK_HORSES_PER_STABLE,
  PACK_STOPS,
  PACK_WORTH_LEADING,
} from '../../../sim/defs/logistics';
import {
  BUY_PRICE_FACTOR,
  CASTLE_TOWN_SALE_BONUS,
  MAX_BUY_TARGET,
  PRICE_DROP_PER_SALE,
  PRICE_RECOVERY,
  PRICE_RECOVERY_TICKS,
  PRICE_RISE_PER_PURCHASE,
  SALE_TICKS,
} from '../../../sim/defs/market';
import {
  FREE_MARKET_PRICE_BONUS,
  GUILD_CRAFTED_BONUS,
} from '../../../sim/defs/policies';
import {
  PRESTIGE_COUNTDOWN_TICKS,
  PRESTIGE_GOAL,
  PRESTIGE_PER_CASTLE_MINUTE,
  PRESTIGE_PER_CEREMONY,
  PRESTIGE_PER_RANK4_SAMURAI,
  PRESTIGE_SAMURAI_RANK,
  SUBMISSION_RATIO,
  SUBMISSION_SEASONS,
} from '../../../sim/defs/prestige';
import {PROFESSION_DEFS} from '../../../sim/defs/professions';
import {
  PADDY_LOADS,
  RAIN_CHANCE,
  SEASON_NAMES,
  SEASON_TICKS,
  TEA_PER_YEAR,
  TYPHOON_LOSS,
  TYPHOON_LOSS_IRRIGATED,
  TYPHOON_RADIUS,
  TYPHOON_WARNING_TICKS,
  TYPHOONS_PER_SUMMER,
} from '../../../sim/defs/seasons';
import {LOADED_SPEED, UNIT_DEFS, unitDef} from '../../../sim/defs/units';
import {UPGRADE_DEFS, UPGRADING_SPEED} from '../../../sim/defs/upgrades';
import * as B from '../../../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../../../sim/ids/goodIdEnum.ts';
import * as Policy from '../../../sim/ids/policyIdEnum.ts';
import * as Job from '../../../sim/ids/professionIdEnum.ts';
import * as Season from '../../../sim/ids/seasonIdEnum.ts';
import * as Tier from '../../../sim/ids/tierIdEnum.ts';
import type {SeasonId, TierId} from '../../../sim/ids/types';
import * as U from '../../../sim/ids/unitTypeIdEnum.ts';
import {TRADE_GOODS} from '../../../sim/market';
import {POLICY_NAMES, TIER_NAMES} from '../../../ui/buildLock';
import {POLICY_CHOICES} from '../../../ui/policyView';
import {
  DEMOLISH_WORDS,
  POLICY_EFFECTS,
  POLICY_TERMS,
  RAID_WORDS,
  RAIN_WORDS,
  STIPEND_WORDS,
  VASSAL_WORDS,
  seasonWords,
  upgradeWords,
} from '../../../ui/tooltipText';
import {
  BuildingLink,
  DocLink,
  GoodLink,
  PageHead,
  Pile,
  UnitLink,
  tierNumeral,
} from '../components';
import {
  AND,
  damagePerMinute,
  fmtTicks,
  percent,
  recipeTier,
  BUILDER_WORKPLACE,
  workplacesOf,
  YEAR_WORDS,
} from '../data';
import {topicHref, type TopicKey} from '../routes';

const TIERS: readonly TierId[] = [Tier.village, Tier.domain, Tier.province];

const List = (props: {children: JSX.Element}): JSX.Element => (
  <span class="list">{props.children}</span>
);

/* -------------------------------------------------------------------- tiers */

function TiersPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Tiers"
        lead="Your domain does not grow by research but by holding ground. The buildings come in three tiers, and holding a finished fort or castle opens the next."
      />
      <For each={TIERS}>
        {tier => {
          const openers = BUILDING_DEFS.filter(d => d.unlocksTier === tier);
          const recipes = BUILDING_DEFS.flatMap(d =>
            d.recipes
              .filter(r => recipeTier(d, r) === tier && d.tier < tier)
              .map(r => ({def: d, recipe: r})),
          );
          return (
            <section>
              <h2>
                {tierNumeral(tier)} · {TIER_NAMES[tier]}
              </h2>
              <p>
                <Show when={openers.length > 0} fallback="Open from the start.">
                  Opened by holding a finished{' '}
                  <List>
                    <For each={openers}>{d => <BuildingLink id={d.id} />}</For>
                  </List>
                  .
                </Show>
              </p>
              <p>
                Buildings:{' '}
                <List>
                  <For each={BUILDING_DEFS.filter(d => d.tier === tier)}>
                    {d => <BuildingLink id={d.id} />}
                  </For>
                </List>
              </p>
              <Show when={UPGRADE_DEFS.some(u => u.tier === tier)}>
                <p>
                  Upgrades:{' '}
                  <List>
                    <For each={UPGRADE_DEFS.filter(u => u.tier === tier)}>
                      {u => (
                        <DocLink href={topicHref('upgrades', u.key)}>
                          {u.name}
                        </DocLink>
                      )}
                    </For>
                  </List>
                </p>
              </Show>
              <For each={recipes}>
                {({def, recipe}) => (
                  <p>
                    The <BuildingLink id={def.id} /> starts making{' '}
                    <Pile amounts={recipe.outputs} />.
                  </p>
                )}
              </For>
              <Show when={tier === Tier.domain}>
                <p>
                  The two{' '}
                  <DocLink href={topicHref('policies')}>policies</DocLink> are
                  chosen from here.
                </p>
              </Show>
            </section>
          );
        }}
      </For>
      <section>
        <h2>Losing a tier’s building</h2>
        <p>
          A seat that loses its last fort or castle keeps the tier it reached,
          but may place that tier’s buildings again only once it holds such a
          building again. A watchtower becomes a fort, and a fort a castle,
          where it stands: see{' '}
          <DocLink href={topicHref('upgrades')}>Upgrades</DocLink>.
        </p>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------- trades */

function TradesPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Trades"
        lead="A carrier who takes up a post becomes a worker in that trade, taking its tool from store if it needs one. The tool goes back to store if the post is ever given up."
      />
      <table class="recipes">
        <thead>
          <tr>
            <th>Trade</th>
            <th>Tool</th>
            <th>Works at</th>
          </tr>
        </thead>
        <tbody>
          <For each={PROFESSION_DEFS}>
            {trade => (
              <tr id={trade.key}>
                <td>
                  <strong>{trade.name}</strong>
                  <Show when={trade.heavy}>
                    <span class="sub">heavy work</span>
                  </Show>
                </td>
                <td>
                  <Show
                    when={trade.tool || undefined}
                    fallback={<span class="faint">none</span>}
                  >
                    {tool => <GoodLink id={tool()} />}
                  </Show>
                </td>
                <td>
                  <Show
                    when={workplacesOf(trade).length > 0}
                    fallback={
                      <span class="faint">
                        {trade.id === Job.none
                          ? 'everywhere: hauls goods, and takes up trades'
                          : trade.id === Job.builder
                            ? BUILDER_WORKPLACE
                            : 'none'}
                      </span>
                    }
                  >
                    <List>
                      <For each={workplacesOf(trade)}>
                        {b => <BuildingLink id={b.id} />}
                      </For>
                    </List>
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <section id="heavy">
        <h2>Heavy work</h2>
        <p>
          A heavy worker eats one{' '}
          <List>
            <For each={FOOD_GOODS}>{g => <GoodLink id={g} />}</For>
          </List>{' '}
          for every {HEAVY_CYCLES_PER_FOOD} jobs, brought to the workplace by
          carriers. Without food the work stops.
        </p>
      </section>
      <section>
        <h2>Carriers</h2>
        <p>
          A seat starts with {START_SETTLERS} carriers, or as many as its
          mission gives. The <BuildingLink lower id={B.headquarters} /> and each{' '}
          <BuildingLink lower id={B.castle} /> turn {RECRUIT_RICE} rice into a
          new one every {fmtTicks(RECRUIT_TICKS)}, up to the population limit,
          which starts at {BASE_POPULATION_CAP}. Taking up a trade never leaves
          a seat with fewer than {MIN_CARRIERS} carriers.
        </p>
      </section>
    </>
  );
}

/* ----------------------------------------------------------------- upgrades */

function UpgradesPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Upgrades"
        lead={`Bought at a finished building and built there like a site. While a builder installs an upgrade, once its materials are in, the building works at ${percent(UPGRADING_SPEED)} of its speed.`}
      />
      <For each={UPGRADE_DEFS}>
        {u => (
          <section id={u.key}>
            <h2>{u.name}</h2>
            <p class="sub">
              At a <BuildingLink id={u.on} /> · tier {tierNumeral(u.tier)} ·{' '}
              <Pile amounts={u.cost} />
              {u.oncePerPlayer ? ' · once per seat' : ''}
            </p>
            <p>{upgradeWords(u.id)}</p>
            <Show when={u.becomes}>
              {b => (
                <p>
                  Becomes a <BuildingLink id={b()} />, keeping its garrison.
                </p>
              )}
            </Show>
          </section>
        )}
      </For>
    </>
  );
}

/* ----------------------------------------------------------------- policies */

function PoliciesPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Policies"
        lead="Two permanent choices, open from tier II. Each picks one of two ways to run the domain, for the rest of the match. A mission allows them only if it teaches them."
      />
      <For each={POLICY_CHOICES}>
        {choice => (
          <section>
            <h2>{choice.title}</h2>
            <div class="choices">
              <For each={choice.options}>
                {policy => (
                  <div class="choice">
                    <h3>
                      {POLICY_NAMES[policy]}
                      <Show when={POLICY_TERMS[policy]}>
                        {' '}
                        <i class="term" lang="ja-Latn">
                          {POLICY_TERMS[policy]}
                        </i>
                      </Show>
                    </h3>
                    <ul>
                      <For each={POLICY_EFFECTS[policy]}>
                        {line => <li>{line}</li>}
                      </For>
                    </ul>
                  </div>
                )}
              </For>
            </div>
          </section>
        )}
      </For>
      <section>
        <h2>Stipends</h2>
        <p>{STIPEND_WORDS}</p>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ seasons */

const SEASONS: readonly SeasonId[] = [
  Season.spring,
  Season.summer,
  Season.autumn,
  Season.winter,
];

function SeasonsPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Seasons"
        lead={`A year is ${YEAR_WORDS}, ${fmtTicks(SEASON_TICKS)} a season. A match opens at the start of spring; a mission may begin in another season.`}
      />
      <dl class="facts">
        <For each={SEASONS}>
          {s => (
            <div>
              <dt>{SEASON_NAMES[s]}</dt>
              <dd>{seasonWords(s)}</dd>
            </div>
          )}
        </For>
      </dl>
      <section>
        <h2>Crops</h2>
        <p>
          A <BuildingLink lower id={B.ricePaddy} /> gives {PADDY_LOADS} rice and{' '}
          {PADDY_LOADS} straw a year, all of it at the autumn harvest, so the
          winter lives on what went into store. A field not planted when spring
          ends waits a year. A <BuildingLink lower id={B.teaPlantation} /> gives{' '}
          {TEA_PER_YEAR} tea a year, picked in spring and summer.
        </p>
        <p>
          The <BuildingLink lower id={B.scribeHouse} />
          ’s survey and the{' '}
          <DocLink href={topicHref('upgrades', 'irrigationWeir')}>
            irrigation weir
          </DocLink>{' '}
          and{' '}
          <DocLink href={topicHref('upgrades', 'fertilising')}>
            fertilising
          </DocLink>{' '}
          upgrades raise a paddy’s crop, as do ashigaru garrisoned nearby under
          the warrior-farmers policy; their bonuses multiply. The survey, the
          weir and the garrisons count when a field is planted, fertilising when
          it ripens.
        </p>
      </section>
      <section>
        <h2>Weather</h2>
        <p>
          Each summer brings {TYPHOONS_PER_SUMMER.min} or{' '}
          {TYPHOONS_PER_SUMMER.max} typhoons, announced{' '}
          {fmtTicks(TYPHOON_WARNING_TICKS)} ahead. One strikes every rice paddy
          within {TYPHOON_RADIUS} tiles of its eye and takes{' '}
          {percent(TYPHOON_LOSS)} of each growing crop it hits (
          {percent(TYPHOON_LOSS_IRRIGATED)} with an irrigation weir).
        </p>
        <p>
          A summer day is a rain day {percent(RAIN_CHANCE)} of the time. In the
          rain, {RAIN_WORDS.charAt(0).toLowerCase() + RAIN_WORDS.slice(1)}
        </p>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- logistics */

function LogisticsPage(): JSX.Element {
  const horse = unitDef(U.packHorse);
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Carrying"
        lead="There are no roads to lay and no goods that move by themselves: every load is carried by a person, a led pack horse or a boat, so a jam can be seen on the map."
      />
      <section>
        <h2>Carriers</h2>
        <p>
          A <UnitLink lower id={U.settler} /> carries {unitDef(U.settler).carry}{' '}
          goods and walks at {percent(LOADED_SPEED)} of their pace while loaded.
          Paths wear into trails where people walk often, and a trail is quicker
          underfoot.
        </p>
        <p>
          A finished good nobody asks for waits at its building’s door until{' '}
          {CLEAR_STACK_AT} are piled there or {fmtTicks(CLEAR_AFTER_TICKS)} have
          passed, then goes to a store. Food goes at once: left outdoors for{' '}
          {fmtTicks(SPOIL_TICKS)} it spoils, and in any store, such as a{' '}
          <BuildingLink lower id={B.granary} />, it keeps.
        </p>
      </section>
      <section>
        <h2>Pack horses</h2>
        <p>
          Each <BuildingLink lower id={B.stable} /> keeps{' '}
          {PACK_HORSES_PER_STABLE} of its horses at work as pack horses,
          replacing any that die. A <UnitLink lower id={U.packHorse} /> carries{' '}
          {horse.carry} goods, led on foot by a carrier at {percent(LED_SPEED)}{' '}
          of a person’s pace, calling at up to {PACK_STOPS} doors a trip. It is
          fetched only for a trip of at least {PACK_WORTH_LEADING} goods.
        </p>
      </section>
      <section>
        <h2>Boats</h2>
        <p>
          A <UnitLink lower id={U.boat} /> carries {unitDef(U.boat).carry} goods
          between a seat’s <BuildingLink lower id={B.harbour} />
          s, when sailing saves more than the loading costs.
        </p>
      </section>
      <section>
        <h2>Building</h2>
        <p>
          A site is levelled where it needs it, its materials are carried in,
          and a builder with a <GoodLink id={Good.hammer} /> works{' '}
          {fmtTicks(BUILD_TICKS_PER_MATERIAL)} for each material after the last
          delivery. In winter, carriers and building work more slowly.
        </p>
        <p>{DEMOLISH_WORDS}</p>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------- market */

function MarketPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Trade"
        lead={`A market sells and buys goods for coin, one trade every ${fmtTicks(SALE_TICKS)}. A seat may trade a good while the tier it holds would let it make the good, whether or not it does. In a mission, only goods made by a building the mission allows can be traded.`}
      />
      <section>
        <h2>Prices</h2>
        <p>
          Each sale lowers that good’s price by {percent(PRICE_DROP_PER_SALE)}{' '}
          and each purchase raises it by {percent(PRICE_RISE_PER_PURCHASE)};
          prices come back by {percent(PRICE_RECOVERY)} every{' '}
          {fmtTicks(PRICE_RECOVERY_TICKS)}. Buying costs {BUY_PRICE_FACTOR}× the
          good’s value, and a market buys a good until your stores hold the
          number you set, at most {MAX_BUY_TARGET}.
        </p>
        <p>
          Free markets pay +{percent(FREE_MARKET_PRICE_BONUS)} on every sale;
          guilds pay +{percent(GUILD_CRAFTED_BONUS)} on crafted goods and keep
          prices from falling. A <BuildingLink lower id={B.castleTown} /> adds +
          {percent(CASTLE_TOWN_SALE_BONUS)} to the sales of its owner’s markets
          within {buildingDef(B.castleTown).radius} tiles of it, while a
          merchant works there. See{' '}
          <DocLink href={topicHref('policies')}>Policies</DocLink>.
        </p>
        <table class="recipes">
          <thead>
            <tr>
              <th>Good</th>
              <th class="num">Sells for</th>
              <th class="num">Free markets</th>
              <th class="num">Guilds</th>
              <th class="num">Buys for</th>
            </tr>
          </thead>
          <tbody>
            <For each={TRADE_GOODS}>
              {g => {
                const d = goodDef(g);
                const fmt = (n: number): string => String(Number(n.toFixed(1)));
                return (
                  <tr>
                    <td>
                      <GoodLink id={g} />
                    </td>
                    <td class="num">{d.marketValue}</td>
                    <td class="num">
                      {fmt(d.marketValue * (1 + FREE_MARKET_PRICE_BONUS))}
                    </td>
                    <td class="num">
                      {fmt(
                        d.marketValue *
                          (d.crafted ? 1 + GUILD_CRAFTED_BONUS : 1),
                      )}
                    </td>
                    <td class="num">{d.marketValue * BUY_PRICE_FACTOR}</td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------------- war */

function WarPage(): JSX.Element {
  const soldiers = UNIT_DEFS.filter(d => d.soldier);
  // Who is paid in rice under either army policy, and who only under the
  // warrior class (unitDef's stipendOnlyWarriorClass).
  const paid = soldiers.filter(d => d.stipendTicks > 0);
  const always = paid.filter(d => !d.stipendOnlyWarriorClass);
  const classOnly = paid.filter(d => d.stipendOnlyWarriorClass);
  const names = (defs: readonly {name: string}[]): string =>
    AND.format(defs.map(d => d.name.toLowerCase()));
  const lead =
    // A mission's script musters soldiers ready-made (sim/muster.ts).
    'Your town’s soldiers are carriers armed at the headquarters or a castle; a mission may bring some ready-made. ' +
    `Each ${names(always)} is paid in rice under either army policy` +
    (classOnly.length
      ? `, each ${names(classOnly)} only under the ${POLICY_NAMES[Policy.warriorClass].toLowerCase()}.`
      : '.');
  return (
    <>
      <PageHead kicker="How it works" title="War" lead={lead} />
      <table class="recipes">
        <thead>
          <tr>
            <th>Soldier</th>
            <th class="num">Hit points</th>
            <th class="num">Damage a second</th>
            <th class="num">Speed</th>
            <th>Armed with</th>
          </tr>
        </thead>
        <tbody>
          <For each={soldiers}>
            {d => (
              <tr>
                <td>
                  <UnitLink id={d.id} />
                </td>
                <td class="num">{d.hp}</td>
                <td class="num">
                  {Number((damagePerMinute(d.id) / 60).toFixed(1))}
                </td>
                <td class="num">{d.speed}×</td>
                <td>
                  <Pile amounts={d.equipment ?? {}} />
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <p class="sub">
        Ashigaru deal {SPEAR_VS_MOUNTED}× damage to mounted soldiers. Speed is
        against a carrier’s walk.
      </p>
      <section>
        <h2>Ranks</h2>
        <p>
          Each rank adds {percent(RANK_BONUS)} of a soldier’s base hit points
          and damage. A <GoodLink id={Good.sake} /> brought to a garrison raises
          a soldier one rank, up to rank {SAKE_MAX_RANK}, or{' '}
          {SAKE_MAX_RANK_WITH_CASTLE} for ashigaru and musketeers while a castle
          is held. A ceremony at a <BuildingLink lower id={B.teaHouse} /> raises
          a samurai of rank {CEREMONY_MIN_RANK} to {CEREMONY_MAX_RANK - 1} in
          the nearest garrison that has one, one more. Neither raises anyone
          while rice is owed. With{' '}
          <DocLink href={topicHref('upgrades', 'foldedSteel')}>
            folded steel
          </DocLink>
          , new samurai start at rank {FOLDED_STEEL_START_RANK}.
        </p>
      </section>
      <section>
        <h2>Garrisons and towers</h2>
        <p>
          Soldiers inside a building heal {GARRISON_HEAL_PER_SECOND} hit points
          a second. When an enemy soldier comes within {TOWER_ALARM_RADIUS}{' '}
          tiles of a <BuildingLink lower id={B.watchtower} />, the nearest
          workers within as many tiles drop their work and run in to fill its
          empty places (not builders, carriers, nor anyone carrying a load), and
          everyone inside but a <UnitLink lower id={U.musketeer} />, who fires
          his own gun, shoots the kept bows at enemy soldiers within{' '}
          {TOWER_BOW_RANGE} tiles: {TOWER_ARROW_DAMAGE} damage every{' '}
          {fmtTicks(TOWER_ARROW_TICKS)}.
        </p>
        <p>
          An enemy soldier within {SIEGE_RADIUS} tiles besieges a castle. A
          castle heals and repairs only while it has rice, and one besieged
          without it wears down.
        </p>
      </section>
      <section>
        <h2>Pay</h2>
        <p>{STIPEND_WORDS}</p>
      </section>
      <section>
        <h2>Raids</h2>
        <p>
          The raid order:{' '}
          {RAID_WORDS.charAt(0).toLowerCase() + RAID_WORDS.slice(1)}
        </p>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ winning */

function WinningPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Winning"
        lead="A seat left with neither a headquarters nor a castle is out of the match. The last seat standing wins, unless one wins on prestige first. A mission with goals is won by meeting them."
      />
      <section>
        <h2>Prestige</h2>
        <ul>
          <li>
            +{PRESTIGE_PER_CASTLE_MINUTE} a minute for each{' '}
            <BuildingLink lower id={B.castle} /> held
          </li>
          <li>
            +{PRESTIGE_PER_RANK4_SAMURAI} for each{' '}
            <UnitLink lower id={U.samurai} /> reaching rank{' '}
            {PRESTIGE_SAMURAI_RANK}
          </li>
          <li>
            +{PRESTIGE_PER_CEREMONY} for each ceremony at a{' '}
            <BuildingLink lower id={B.teaHouse} />
          </li>
        </ul>
        <p>
          The first to {PRESTIGE_GOAL} starts a{' '}
          {fmtTicks(PRESTIGE_COUNTDOWN_TICKS)} countdown. Still leading with a
          castle when it ends wins. To stop it, pass their prestige or take
          their last castle. Some missions are conquest only.
        </p>
      </section>
      <section>
        <h2>Submission</h2>
        <p>
          A computer player whose army and yearly rice are both under{' '}
          {Math.round(SUBMISSION_RATIO * 100)}% of yours for{' '}
          {SUBMISSION_SEASONS} seasons running offers to submit. {VASSAL_WORDS}
        </p>
      </section>
    </>
  );
}

/* --------------------------------------------------------------- difficulty */

function DifficultyPage(): JSX.Element {
  return (
    <>
      <PageHead
        kicker="How it works"
        title="Opponents"
        lead="Computer players play by the same rules and the same orders as a person, and see only what their own people see, except a mission’s war bands, which know where they were sent."
      />
      <dl class="facts">
        <For each={DIFFICULTY_DEFS}>
          {d => (
            <div>
              <dt>{d.name}</dt>
              <dd>{d.summary}</dd>
            </div>
          )}
        </For>
      </dl>
    </>
  );
}

export const TOPIC_PAGES: Readonly<Record<TopicKey, () => JSX.Element>> = {
  tiers: TiersPage,
  trades: TradesPage,
  upgrades: UpgradesPage,
  policies: PoliciesPage,
  seasons: SeasonsPage,
  logistics: LogisticsPage,
  market: MarketPage,
  war: WarPage,
  winning: WinningPage,
  difficulty: DifficultyPage,
};
