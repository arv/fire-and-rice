/**
 * Accounts on the wire (docs/login.md): what /api/me and the name routes
 * answer, and the rules for a display name. The rules are the server's to
 * enforce (server/worker/accounts.ts); the client runs the same ones only to
 * say early what the server would say anyway.
 */

/** GET /api/me. `canSignIn` is false where this server has no sign-in set
 * up (no Google client), so the start screen offers none. `signup` is
 * there while a first sign-in waits for its name, with a free one to
 * offer. A signed-in player's `id` keys the account's data in this
 * browser. */
export type Me =
  | {signedIn: false; canSignIn: boolean; signup?: {suggestion: string}}
  | SignedIn;

export interface SignedIn {
  signedIn: true;
  id: string;
  name: string;
  /** Where on this site the player's picture is, when they have one. */
  avatar?: string;
}

/** POST /api/signup, when the account is made: where to land now. */
export interface SignedUp extends SignedIn {
  returnTo: string;
}

/** GET /api/names/:name, and the refusal of a name by POST /api/signup
 * or PUT /api/me/name. */
export type NameCheck =
  | {status: 'free'}
  /** A free name close to the one asked for, when one was found. */
  | {status: 'taken'; suggestion?: string}
  | {status: 'invalid'; reason: string};

export const NAME_MIN = 2;
export const NAME_MAX = 20;
/** The most UTF-16 units a name as typed may run to: past any name of
 * NAME_MAX characters, however many marks each holds, so that the server
 * refuses a huge paste before it costs a look, and the form's input stops
 * there rather than cutting a real name short. */
export const NAME_INPUT_MAX = NAME_MAX * 16;

/** What a name may be made of: letters of any script with their marks,
 * digits, spaces and a little punctuation. */
const NAME_CHAR = /^[\p{L}\p{M}\p{N} \-_.'・･]$/u;
/** Characters that draw nothing, which would let two names look alike:
 * zero-width spaces and joiners, variation selectors, Hangul fillers. */
const INVISIBLE_OR_CONTROL = /[\p{Default_Ignorable_Code_Point}\p{C}]/u;
/** More marks than this on one letter is a pile-up, not a script. */
const MAX_MARKS = 4;

/** A name's characters as a reader counts them: a letter with its
 * accents is one. */
const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});

function charactersOf(s: string): string[] {
  return Array.from(graphemes.segment(s), g => g.segment);
}

/** Runs of white space as one space, nothing at either end. */
function squeeze(s: string): string {
  return s.replace(/\s+/gu, ' ').trim();
}

/**
 * The form two names are compared in: Unicode NFKC, case-folded, runs of
 * spaces made one. "Kenji", "kenji" and "ＫＥＮＪＩ" share a key.
 * Upper then lower is the full case fold (ß and ss meet, as do σ and ς),
 * which a lone toLowerCase is not.
 */
export function nameKey(name: string): string {
  return squeeze(
    name.normalize('NFKC').toUpperCase().toLowerCase().normalize('NFKC'),
  );
}

/** A name as typed, cleaned up and checked: what is stored and shown, and
 * its key; or why it cannot be had. */
export function checkName(
  typed: string,
): {ok: true; name: string; key: string} | {ok: false; reason: string} {
  if (typed.length > NAME_INPUT_MAX)
    return {ok: false, reason: `At most ${NAME_MAX} characters.`};
  // Before spaces are tidied, which would make a tab or a newline one.
  if (INVISIBLE_OR_CONTROL.test(typed))
    return {ok: false, reason: 'No invisible characters.'};
  const name = squeeze(typed.normalize('NFC'));
  const length = charactersOf(name).length;
  if (length < NAME_MIN)
    return {ok: false, reason: `At least ${NAME_MIN} characters.`};
  if (length > NAME_MAX)
    return {ok: false, reason: `At most ${NAME_MAX} characters.`};
  let marks = 0;
  let letters = 0;
  /** What came before: a mark may only follow a letter, a digit or more
   * marks. */
  let base = false;
  // Code point by code point: a mark is judged by what it sits on.
  for (const c of name) {
    if (!NAME_CHAR.test(c))
      return {ok: false, reason: `"${c}" cannot be in a name.`};
    if (/\p{M}/u.test(c)) {
      if (!base) return {ok: false, reason: 'An accent must sit on a letter.'};
      if (++marks > MAX_MARKS)
        return {ok: false, reason: 'Too many accents on one letter.'};
      continue;
    }
    marks = 0;
    base = /[\p{L}\p{N}]/u.test(c);
    if (base) letters++;
  }
  if (letters === 0)
    return {ok: false, reason: 'A name needs a letter or a digit.'};
  return {ok: true, name, key: nameKey(name)};
}

/** `name` with a number after it, cut to fit. */
export function nameVariant(name: string, n: number): string {
  const tail = ` ${n}`;
  const room = NAME_MAX - tail.length;
  return squeeze(charactersOf(name).slice(0, room).join('')) + tail;
}
