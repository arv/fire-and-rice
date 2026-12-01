/** What the policy sheet shows (Policies.tsx), worked out apart from it. */
import type {PlayerSnap} from '../protocol/messages';
import * as Policy from '../sim/ids/policyIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {PolicyId} from '../sim/ids/types';

/** One of the two choices, and its two options. */
export interface PolicyChoice {
  title: string;
  /** Which of a player's two fields holds it. */
  field: 'economyPolicy' | 'warriorPolicy';
  options: readonly [PolicyId, PolicyId];
}

export const POLICY_CHOICES: readonly PolicyChoice[] = [
  {
    title: 'Trade',
    field: 'economyPolicy',
    options: [Policy.guilds, Policy.freeMarkets],
  },
  {
    title: 'Army',
    field: 'warriorPolicy',
    options: [Policy.warriorFarmers, Policy.warriorClass],
  },
];

/** Whether the choices are open to this seat: tier II reached, and it still
 * playing. */
export function policiesOpen(me: PlayerSnap | undefined): boolean {
  return !!me && me.alive && me.tier >= Tier.domain;
}

/** How many of the two choices a seat can make now. */
export function choicesWaiting(me: PlayerSnap | undefined): number {
  if (!policiesOpen(me)) return 0;
  return POLICY_CHOICES.filter(c => me![c.field] === 0).length;
}

/** The policies a seat has chosen, trade first. */
export function chosenPolicies(me: PlayerSnap | undefined): PolicyId[] {
  if (!me) return [];
  return POLICY_CHOICES.flatMap(c => {
    const chosen = me[c.field];
    return chosen === 0 ? [] : [chosen];
  });
}
