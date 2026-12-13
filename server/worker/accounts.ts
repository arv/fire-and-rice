/**
 * Accounts in D1 (docs/login.md, migrations/): who a Google identity is,
 * and the display names, which are unique on their folded key. A name left
 * by a rename is held for its old owner for 30 days, so nobody can take it
 * the moment it is let go.
 */
import {
  checkName,
  nameVariant,
  type NameCheck,
} from '../../src/protocol/account.ts';
import {
  SESSION_MS,
  createSession,
  hashToken,
  randomToken,
  readCookie,
} from './session.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a name let go by a rename stays its old owner's. */
export const NAME_HOLD_MS = 30 * DAY_MS;

/** What a new player is offered as a name. */
const SUGGESTION_WORDS = [
  'Ronin',
  'Ashigaru',
  'Farmer',
  'Potter',
  'Smith',
  'Archer',
  'Fisher',
  'Weaver',
  'Miller',
  'Scout',
  'Monk',
  'Carpenter',
] as const;

/** How many random names to try before giving up. */
const TRIES = 8;

/** A whole number in [0, n). */
export type Random = (n: number) => number;

export const cryptoRandom: Random = n =>
  crypto.getRandomValues(new Uint32Array(1))[0]! % n;

/** D1 and SQLite word a broken UNIQUE constraint alike. */
function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/.test(err.message);
}

/**
 * Whether a name, by its key, is someone else's: an account's, or held
 * from a rename that has not run out. A name is never taken from its own
 * account, so its owner may change its case or take a held one back.
 */
export async function nameTaken(
  db: D1Database,
  key: string,
  now: number,
  self?: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM users WHERE name_key = ?1 AND id IS NOT ?2
       UNION ALL
       SELECT 1 FROM name_holds WHERE name_key = ?1 AND user_id IS NOT ?2 AND until > ?3
       LIMIT 1`,
    )
    .bind(key, self ?? null, now)
    .first();
  return row !== null;
}

/** A free name near `name`, or none after a few tries. */
async function freeVariant(
  db: D1Database,
  name: string,
  now: number,
  random: Random,
  self?: string,
): Promise<string | undefined> {
  for (let i = 0; i < TRIES; i++) {
    const variant = nameVariant(name, 2 + random(i < 4 ? 98 : 9998));
    const checked = checkName(variant);
    if (checked.ok && !(await nameTaken(db, checked.key, now, self)))
      return checked.name;
  }
  return undefined;
}

/** What GET /api/names/:name answers. */
export async function lookUpName(
  db: D1Database,
  typed: string,
  now: number,
  random: Random,
  self?: string,
): Promise<NameCheck> {
  const checked = checkName(typed);
  if (!checked.ok) return {status: 'invalid', reason: checked.reason};
  if (!(await nameTaken(db, checked.key, now, self))) return {status: 'free'};
  const suggestion = await freeVariant(db, checked.name, now, random, self);
  return suggestion !== undefined
    ? {status: 'taken', suggestion}
    : {status: 'taken'};
}

/** A free name to offer a new player: words of the game, never anything
 * Google said about them. */
export async function suggestName(
  db: D1Database,
  now: number,
  random: Random = cryptoRandom,
): Promise<string> {
  for (let i = 0; i < TRIES; i++) {
    const word = SUGGESTION_WORDS[random(SUGGESTION_WORDS.length)]!;
    const checked = checkName(`${word} ${1000 + random(9000)}`);
    if (checked.ok && !(await nameTaken(db, checked.key, now)))
      return checked.name;
  }
  throw new Error('no free name found');
}

/** The account a Google identity signs in to, if it has one. */
export async function googleUser(
  db: D1Database,
  sub: string,
  now: number,
): Promise<string | null> {
  const found = await db
    .prepare(
      "UPDATE credentials SET last_used_at = ? WHERE kind = 'google' AND subject = ? RETURNING user_id",
    )
    .bind(now, sub)
    .first<{user_id: string}>();
  return found?.user_id ?? null;
}

/** How long a first sign-in may take to choose a name. */
export const SIGNUP_MS = 30 * 60 * 1000;
/** Holds the token of a pending sign-up. */
export const SIGNUP_COOKIE = '__Host-signup';

/** A first sign-in waiting for its name (the `signups` table). */
export interface Signup {
  tokenHash: string;
  kind: string;
  subject: string;
  returnTo: string;
}

/**
 * A first Google sign-in: nothing goes into `users` until a name is
 * chosen, so every account has one. Answers the token for SIGNUP_COOKIE.
 * Sign-ups left at the form expire; the old ones are swept here.
 */
export async function startSignup(
  db: D1Database,
  sub: string,
  returnTo: string,
  now: number,
): Promise<string> {
  const token = randomToken();
  await db.batch([
    db.prepare('DELETE FROM signups WHERE expires_at <= ?').bind(now),
    db
      .prepare(
        "INSERT INTO signups (token_hash, kind, subject, return_to, expires_at) VALUES (?, 'google', ?, ?, ?)",
      )
      .bind(await hashToken(token), sub, returnTo, now + SIGNUP_MS),
  ]);
  return token;
}

/** The live sign-up the request's cookie names, or null. */
export async function readSignup(
  db: D1Database,
  request: Request,
  now: number,
): Promise<Signup | null> {
  const token = readCookie(request, SIGNUP_COOKIE);
  if (!token) return null;
  return db
    .prepare(
      `SELECT token_hash AS tokenHash, kind, subject, return_to AS returnTo
       FROM signups WHERE token_hash = ? AND expires_at > ?`,
    )
    .bind(await hashToken(token), now)
    .first<Signup>();
}

/**
 * Finish a sign-up with the chosen name: the user, its credential and a
 * session in one batch, and the sign-up gone. If the name was just taken,
 * nothing is written. Answers the session's token, or why not.
 */
export async function finishSignup(
  db: D1Database,
  signup: Signup,
  typed: string,
  now: number,
  random: Random = cryptoRandom,
): Promise<
  {ok: true; token: string; name: string} | {ok: false; check: NameCheck}
> {
  const checked = checkName(typed);
  if (!checked.ok)
    return {ok: false, check: {status: 'invalid', reason: checked.reason}};
  const {name, key} = checked;
  const userId = crypto.randomUUID();
  const token = randomToken();
  const made = 'EXISTS (SELECT 1 FROM users WHERE id = ?1)';
  try {
    const [user] = await db.batch([
      // Not over a name someone holds; a name another account has breaks
      // the unique key and with it the whole batch.
      db
        .prepare(
          `INSERT INTO users (id, created_at, display_name, name_key)
           SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (
             SELECT 1 FROM name_holds WHERE name_key = ?4 AND until > ?2)`,
        )
        .bind(userId, now, name, key),
      db
        .prepare(
          `INSERT INTO credentials (id, user_id, kind, subject, data, created_at, last_used_at)
           SELECT ?2, ?1, ?3, ?4, NULL, ?5, ?5 WHERE ${made}`,
        )
        .bind(userId, crypto.randomUUID(), signup.kind, signup.subject, now),
      db
        .prepare(
          `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
           SELECT ?2, ?1, ?3, ?4 WHERE ${made}`,
        )
        .bind(userId, await hashToken(token), now, now + SESSION_MS),
      db
        .prepare(`DELETE FROM signups WHERE token_hash = ?2 AND ${made}`)
        .bind(userId, signup.tokenHash),
    ]);
    if ((user!.meta.changes ?? 0) === 1) return {ok: true, token, name};
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // The same Google account finished signing up in another tab: this one
    // signs in to that account instead.
    const existing = await googleUser(db, signup.subject, now);
    if (existing) {
      const session = await createSession(db, existing, now);
      await db
        .prepare('DELETE FROM signups WHERE token_hash = ?')
        .bind(signup.tokenHash)
        .run();
      const row = await db
        .prepare('SELECT display_name AS name FROM users WHERE id = ?')
        .bind(existing)
        .first<{name: string}>();
      return {ok: true, token: session, name: row!.name};
    }
  }
  const suggestion = await freeVariant(db, name, now, random);
  return {
    ok: false,
    check:
      suggestion !== undefined
        ? {status: 'taken', suggestion}
        : {status: 'taken'},
  };
}

/**
 * Rename an account. The old name is held for it for NAME_HOLD_MS; a name
 * the account itself holds is taken back. Answers the stored name, or why
 * not, with a free name near the one asked for when it was taken.
 */
export async function renameUser(
  db: D1Database,
  userId: string,
  typed: string,
  now: number,
  random: Random = cryptoRandom,
): Promise<{ok: true; name: string} | {ok: false; check: NameCheck}> {
  const checked = checkName(typed);
  if (!checked.ok)
    return {ok: false, check: {status: 'invalid', reason: checked.reason}};
  const current = await db
    .prepare('SELECT name_key AS key FROM users WHERE id = ?')
    .bind(userId)
    .first<{key: string}>();
  if (!current) throw new Error('no such user');
  const {name, key} = checked;
  const renamed =
    'EXISTS (SELECT 1 FROM users WHERE id = ?1 AND name_key = ?2)';
  try {
    const [, update] = await db.batch([
      db.prepare('DELETE FROM name_holds WHERE until <= ?').bind(now),
      // Only if nobody else holds the name: one statement, so no rename
      // can slip in between the look and the leap.
      db
        .prepare(
          `UPDATE users SET display_name = ?1, name_key = ?2
           WHERE id = ?3 AND name_key = ?4 AND NOT EXISTS (
             SELECT 1 FROM name_holds WHERE name_key = ?2 AND user_id <> ?3)`,
        )
        .bind(name, key, userId, current.key),
      // A new key lets the old one go: held for its owner.
      db
        .prepare(
          `INSERT OR REPLACE INTO name_holds (name_key, user_id, until)
           SELECT ?3, ?1, ?4 WHERE ?3 <> ?2 AND ${renamed}`,
        )
        .bind(userId, key, current.key, now + NAME_HOLD_MS),
      db
        .prepare(
          `DELETE FROM name_holds WHERE name_key = ?2 AND user_id = ?1 AND ${renamed}`,
        )
        .bind(userId, key),
    ]);
    if ((update!.meta.changes ?? 0) === 1) return {ok: true, name};
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
  }
  const suggestion = await freeVariant(db, name, now, random, userId);
  return {
    ok: false,
    check:
      suggestion !== undefined
        ? {status: 'taken', suggestion}
        : {status: 'taken'},
  };
}
