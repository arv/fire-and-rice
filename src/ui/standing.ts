/** The watching seat, as the menu and the panel need it. */
import {createMemo} from 'solid-js';
import type {PlayerSnap} from '../protocol/messages';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {Standing} from './buildLock';
import {myPlayerId, ownedTypes, players} from './store';

export function useMe(): () => PlayerSnap | undefined {
  return createMemo(() => players().find(p => p.id === myPlayerId()));
}

export function useStanding(): () => Standing {
  const me = useMe();
  return createMemo(() => ({
    tier: me()?.tier ?? Tier.village,
    warriorPolicy: me()?.warriorPolicy ?? 0,
    owned: ownedTypes(),
  }));
}
