import {For, Show, type JSX} from 'solid-js';
import {routeClick} from '../../platform/router';
import {buildingDef} from '../../sim/defs/buildings';
import {goodDef, goodEntries, type GoodAmounts} from '../../sim/defs/goods';
import {unitDef} from '../../sim/defs/units';
import type {
  BuildingTypeId,
  GoodId,
  TierId,
  UnitTypeId,
} from '../../sim/ids/types';
import {TIER_NAMES} from '../../ui/buildLock';
import {GoodIcon} from '../../ui/icons';
import type {History} from './history';
import {buildingHref, goodHref, unitHref} from './routes';

/**
 * A link inside the guide: a real anchor, so a middle click opens a tab and
 * the address can be copied, with the plain click turned into a page turn in
 * this document (platform/router.ts).
 */
export function DocLink(props: {
  href: string;
  class?: string;
  current?: boolean;
  children: JSX.Element;
}): JSX.Element {
  return (
    <a
      href={props.href}
      class={props.class}
      aria-current={props.current ? 'page' : undefined}
      onClick={e => routeClick(e, props.href)}
    >
      {props.children}
    </a>
  );
}

/** A name as a label, or `lower` within a sentence, as the game's own
 * tooltips write it. */
const named = (name: string, lower?: boolean): string =>
  lower ? name.toLowerCase() : name;

export function BuildingLink(props: {
  id: BuildingTypeId;
  lower?: boolean;
}): JSX.Element {
  return (
    <DocLink href={buildingHref(props.id)}>
      {named(buildingDef(props.id).name, props.lower)}
    </DocLink>
  );
}

export function UnitLink(props: {
  id: UnitTypeId;
  lower?: boolean;
}): JSX.Element {
  return (
    <DocLink href={unitHref(props.id)}>
      {named(unitDef(props.id).name, props.lower)}
    </DocLink>
  );
}

/** A good's icon and name, linked to its page, with a count where given. */
export function GoodLink(props: {id: GoodId; n?: number}): JSX.Element {
  return (
    <DocLink href={goodHref(props.id)} class="good">
      <GoodIcon good={props.id} />
      <span>
        <Show when={props.n !== undefined}>
          <span class="n">{props.n}</span>{' '}
        </Show>
        {goodDef(props.id).name.toLowerCase()}
      </span>
    </DocLink>
  );
}

/** A pile of goods as linked icons, or a word for none. */
export function Pile(props: {
  amounts: GoodAmounts;
  none?: string;
}): JSX.Element {
  return (
    <Show
      when={goodEntries(props.amounts).length > 0}
      fallback={<span class="faint">{props.none ?? 'nothing'}</span>}
    >
      <span class="pile">
        <For each={goodEntries(props.amounts)}>
          {([good, n]) => <GoodLink id={good} n={n} />}
        </For>
      </span>
    </Show>
  );
}

export const tierNumeral = (tier: TierId): string => 'I'.repeat(tier);

export function TierBadge(props: {tier: TierId}): JSX.Element {
  return (
    <span class="tier" data-tier={props.tier}>
      {tierNumeral(props.tier)} · {TIER_NAMES[props.tier]}
    </span>
  );
}

/** A page's head: what kind of thing it is, its name, and its own word. */
export function PageHead(props: {
  kicker: JSX.Element;
  title: string;
  term?: string;
  lead?: string;
}): JSX.Element {
  return (
    <header class="page-head">
      <p class="kicker">{props.kicker}</p>
      <h1>
        {props.title}
        <Show when={props.term}>
          {' '}
          <i class="term" lang="ja-Latn">
            {props.term}
          </i>
        </Show>
      </h1>
      <Show when={props.lead}>
        <p class="lead">{props.lead}</p>
      </Show>
    </header>
  );
}

/** One row of a stats card; left out where there is nothing to say. */
export interface Fact {
  label: string;
  value: JSX.Element;
}

export function Facts(props: {
  facts: (Fact | false | undefined)[];
}): JSX.Element {
  return (
    <dl class="facts">
      <For each={props.facts.filter((f): f is Fact => !!f)}>
        {f => (
          <div>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        )}
      </For>
    </dl>
  );
}

export function HistoryNote(props: {history: History}): JSX.Element {
  return (
    <section class="history">
      <h2>Historical context</h2>
      <For each={props.history.text}>{para => <p>{para}</p>}</For>
    </section>
  );
}

/** A titled list of entries, as cards. */
export function CardGrid(props: {children: JSX.Element}): JSX.Element {
  return <div class="cards">{props.children}</div>;
}
