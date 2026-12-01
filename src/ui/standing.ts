/** The watching seat, as the menu and the panel need it. */
import {createMemo} from 'solid-js';
import type {PlayerSnap} from '../protocol/messages';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {Standing} from './buildLock';
import {mission, myPlayerId, ownedTypes, players} from './store';

export function useMe(): () => PlayerSnap | undefined {
  return createMemo(() => players().find(p => p.id === myPlayerId()));
}

export function useStanding(): () => Standing {
  const me = useMe();
  return createMemo(() => standingOf(me()));
}

/** The same, read once: for a key press, which is outside any component. */
export function standingNow(): Standing {
  return standingOf(players().find(p => p.id === myPlayerId()));
}

function standingOf(me: PlayerSnap | undefined): Standing {
  return {
    tier: me?.tier ?? Tier.village,
    warriorPolicy: me?.warriorPolicy ?? 0,
    owned: ownedTypes(),
    mission: mission()?.id,
  };
}
