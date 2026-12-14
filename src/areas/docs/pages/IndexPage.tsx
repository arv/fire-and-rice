import {For, type JSX} from 'solid-js';
import {BUILDING_DEFS} from '../../../sim/defs/buildings';
import {GOOD_DEFS} from '../../../sim/defs/goods';
import {UNIT_DEFS} from '../../../sim/defs/units';
import {DocLink, PageHead} from '../components';
import {TOPICS, topicHref, type TopicKey} from '../routes';

const TOPIC_ABOUT: Readonly<Record<TopicKey, string>> = {
  tiers: 'Village, Domain and Province, and what opens each.',
  trades: 'Who works where, and the tool each trade takes.',
  upgrades: 'What a finished building can become.',
  policies: 'The two permanent choices of tier II.',
  seasons: 'The year, the harvest, typhoons and rain.',
  logistics: 'Carriers, pack horses, boats and building sites.',
  market: 'Markets, prices and coin.',
  war: 'Soldiers, ranks, garrisons and pay.',
  winning: 'Conquest, prestige and submission.',
  difficulty: 'The computer players.',
};

export function IndexPage(): JSX.Element {
  const sections = [
    {
      href: '/docs/buildings',
      title: 'Buildings',
      about: `${BUILDING_DEFS.length} buildings in ${new Set(BUILDING_DEFS.map(d => d.tier)).size} tiers.`,
    },
    {
      href: '/docs/units',
      title: 'Units',
      about: `${UNIT_DEFS.length} kinds of people, soldiers and transport.`,
    },
    {
      href: '/docs/goods',
      title: 'Goods',
      about: `${GOOD_DEFS.length} goods, from logs to swords.`,
    },
  ];
  return (
    <>
      <PageHead
        kicker="Fire and Rice"
        title="The Guide"
        lead="Welcome to the Guide. Here you will find every building, unit and good of the Sengoku age as Fire and Rice knows it, and how the game works. Every figure is read from the game’s own tables, so the numbers here are the ones your match is played by."
      />
      <div class="cards big">
        <For each={sections}>
          {s => (
            <DocLink href={s.href} class="card">
              <strong>{s.title}</strong>
              <span class="sub">{s.about}</span>
            </DocLink>
          )}
        </For>
      </div>
      <section>
        <h2>How it works</h2>
        <div class="cards">
          <For each={TOPICS}>
            {t => (
              <DocLink href={topicHref(t.key)} class="card">
                <strong>{t.title}</strong>
                <span class="sub">{TOPIC_ABOUT[t.key]}</span>
              </DocLink>
            )}
          </For>
        </div>
      </section>
    </>
  );
}
