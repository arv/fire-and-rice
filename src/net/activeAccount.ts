/**
 * The active-account store (docs/login.md): which account this page is
 * signed in as, or none, and so where it keeps that account's data. Every
 * module that stores account data asks here for its key rather than naming
 * a fixed one. Signing in and signing out reload the page, so the answer is
 * asked of the server once and never changes under a module that read it.
 */
import type {Me} from '../protocol/account';
import {fetchMe} from './account';

let active: Promise<Me | null> | undefined;

/** Who this page is signed in as (null where the server has no accounts). */
export function activeAccount(): Promise<Me | null> {
  return (active ??= fetchMe());
}

/** Where this page keeps `key`: a signed-in account's data lives under its
 * own `u:<id>:` prefix, so one account never reads another's; a guest's
 * keys are bare. */
export async function accountKey(key: string): Promise<string> {
  const me = await activeAccount();
  return me?.signedIn ? `u:${me.id}:${key}` : key;
}
