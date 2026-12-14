/**
 * Accounts in D1 (docs/login.md, migrations/): who a Google identity is,
 * and the display names. Every taken name, current or held, is one row of
 * `names`, keyed by its folded form, so the primary key alone settles who
 * gets a name: taking one is a single INSERT in the batch that makes or
 * renames the user. A name left by a rename is held for its old owner for
 * 30 days, so nobody can take it the moment it is let go.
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

/** D1 and SQLite word a broken UNIQUE or PRIMARY KEY constraint alike. */
function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/.test(err.message);
}

/** Drops a hold on `key` that has run out, so the INSERT after it may take
 * the name. Binds ?1 = key, ?2 = now. */
const DROP_EXPIRED_HOLD =
  'DELETE FROM names WHERE name_key = ?1 AND held_until <= ?2';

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
      `SELECT 1 FROM names WHERE name_key = ?1 AND user_id IS NOT ?2
       AND (held_until IS NULL OR held_until > ?3)`,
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
  /** The address of the Google picture, fetched once the account is made. */
  picture: string | null;
}

/** Drop the sign-ups left at the form past their time, and with them
 * what they kept of Google: run at every Google sign-in. */
export async function sweepSignups(db: D1Database, now: number): Promise<void> {
  await db.prepare('DELETE FROM signups WHERE expires_at <= ?').bind(now).run();
}

/**
 * A first Google sign-in: nothing goes into `users` until a name is
 * chosen, so every account has one. Answers the token for SIGNUP_COOKIE.
 */
export async function startSignup(
  db: D1Database,
  sub: string,
  returnTo: string,
  now: number,
  picture?: string,
): Promise<string> {
  const token = randomToken();
  await db
    .prepare(
      "INSERT INTO signups (token_hash, kind, subject, return_to, expires_at, picture) VALUES (?, 'google', ?, ?, ?, ?)",
    )
    .bind(
      await hashToken(token),
      sub,
      returnTo,
      now + SIGNUP_MS,
      picture ?? null,
    )
    .run();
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
      `SELECT token_hash AS tokenHash, kind, subject, return_to AS returnTo, picture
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
  | {ok: true; token: string; userId: string; name: string}
  | {ok: false; check: NameCheck}
> {
  const checked = checkName(typed);
  if (!checked.ok)
    return {ok: false, check: {status: 'invalid', reason: checked.reason}};
  const {name, key} = checked;
  const userId = crypto.randomUUID();
  const token = randomToken();
  try {
    // All or nothing: a name someone has, or a Google account another tab
    // just signed up, breaks a key and with it the whole batch.
    await db.batch([
      db.prepare(DROP_EXPIRED_HOLD).bind(key, now),
      db
        .prepare(
          'INSERT INTO users (id, created_at, display_name) VALUES (?, ?, ?)',
        )
        .bind(userId, now, name),
      db
        .prepare(
          'INSERT INTO names (name_key, user_id, held_until) VALUES (?, ?, NULL)',
        )
        .bind(key, userId),
      db
        .prepare(
          `INSERT INTO credentials (id, user_id, kind, subject, data, created_at, last_used_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          userId,
          signup.kind,
          signup.subject,
          now,
          now,
        ),
      db
        .prepare(
          'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
        )
        .bind(await hashToken(token), userId, now, now + SESSION_MS),
      db
        .prepare('DELETE FROM signups WHERE token_hash = ?')
        .bind(signup.tokenHash),
    ]);
    return {ok: true, token, userId, name};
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
      return {ok: true, token: session, userId: existing, name: row!.name};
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

/** How often a rename starts over when another rename of the same account
 * got in first. */
const RENAME_TRIES = 3;

/**
 * Rename an account. The old name stays its own, held for NAME_HOLD_MS; a
 * name the account itself holds is taken back. Answers the stored name, or
 * why not, with a free name near the one asked for when it was taken.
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
  const {name, key} = checked;
  const setName = db
    .prepare('UPDATE users SET display_name = ? WHERE id = ?')
    .bind(name, userId);
  for (let i = 0; i < RENAME_TRIES; i++) {
    const current = await db
      .prepare(
        'SELECT name_key AS key FROM names WHERE user_id = ? AND held_until IS NULL',
      )
      .bind(userId)
      .first<{key: string}>();
    if (!current) throw new Error('no such user');
    if (current.key === key) {
      // The same name, written another way: only while it is still the
      // current one, or a rename that got in first would be undone here.
      const {meta} = await db
        .prepare(
          `UPDATE users SET display_name = ?1 WHERE id = ?2 AND EXISTS (
             SELECT 1 FROM names
             WHERE name_key = ?3 AND user_id = ?2 AND held_until IS NULL)`,
        )
        .bind(name, userId, key)
        .run();
      if ((meta.changes ?? 0) === 1) return {ok: true, name};
      continue;
    }
    try {
      await db.batch([
        // A hold of its own on the new name is taken back; one that ran out
        // is anybody's.
        db
          .prepare(
            'DELETE FROM names WHERE name_key = ?1 AND (held_until <= ?2 OR user_id = ?3)',
          )
          .bind(key, now, userId),
        db
          .prepare(
            'UPDATE names SET held_until = ? WHERE name_key = ? AND user_id = ? AND held_until IS NULL',
          )
          .bind(now + NAME_HOLD_MS, current.key, userId),
        // Someone else's name, current or held, breaks the primary key; a
        // rename of this account that got in first leaves it a current name
        // and breaks names_current. Either undoes the whole batch.
        db
          .prepare(
            'INSERT INTO names (name_key, user_id, held_until) VALUES (?, ?, NULL)',
          )
          .bind(key, userId),
        setName,
      ]);
      return {ok: true, name};
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      if (await nameTaken(db, key, now, userId)) break;
    }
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
