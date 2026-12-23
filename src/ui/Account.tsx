/**
 * The account on the start screen (docs/login.md): "Sign in" for a guest,
 * the player's picture once signed in, with a little menu to change the
 * name or sign out, and the form that asks for a name the first time. A first
 * sign-in makes no account until that form is sent: the server keeps it
 * waiting as a sign-up, which /api/me reports with a free name to offer.
 *
 * Signing in is optional and changes nothing about play. Where the server
 * has no accounts (the Node server, Vite's dev server, or no Google client
 * set up yet) there is no control at all.
 */
import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createResource,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js';
import {
  herePath,
  landAt,
  lookUpName,
  rename,
  signIn,
  signOut,
  signUp,
  type Named,
} from '../account/account';
import {
  activeAccount,
  clearShortLived,
  switchAccount,
} from '../account/activeAccount';
import {
  answerAsked,
  filesToAsk,
  onFilesChanged,
  roomRefused,
  type Room,
  type Shelf,
} from '../account/fileIndex';
import {
  answerGuestData,
  guestDataOffered,
  type GuestOffer,
} from '../account/guestData';
import {replayShelf} from '../account/replayStore';
import {saveShelf} from '../account/saveStore';
import {
  checkName,
  NAME_INPUT_MAX,
  type NameCheck,
  type SignedIn,
} from '../protocol/account';
import {Glyph} from './icons';
import {TipButton} from './Tooltip';

const ACCOUNT_MENU = 'account-menu';
const NAME_DIALOG = 'name-dialog';

/** What a guest keeps on a device that an account can take in, as far as
 * the account has yet to be asked about it (account/guestData.ts). */
function guestData(offer: GuestOffer): string {
  const parts = [
    ...(offer.saves ? ['saved games'] : []),
    ...(offer.replays ? ['replays'] : []),
    ...(offer.play ? ['progress', 'settings'] : []),
  ];
  return parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
    : (parts[0] ?? '');
}

/** The shelves the account syncs, by what a player calls their files. */
const SHELVES = [
  {shelf: saveShelf, one: 'saved game', many: 'saved games', short: 'saves'},
  {shelf: replayShelf, one: 'replay', many: 'replays', short: 'replays'},
] as const;

/** One file a full listing found missing from the account. */
interface Asked {
  shelf: Shelf;
  name: string;
}

function filesAsked(): Asked[] {
  return SHELVES.flatMap(({shelf}) =>
    filesToAsk(shelf.kind).map(name => ({shelf, name})),
  );
}

/** Why the quota last refused an upload, for each kind. */
type Rooms = readonly Room[];

function roomsRefused(): Rooms {
  return SHELVES.map(({shelf}) => roomRefused(shelf.kind));
}

/** How long typing must pause before the server is asked about a name. */
const CHECK_AFTER_MS = 300;

/** What the form says about the name in its box. */
type Verdict = NameCheck | {status: 'checking'} | {status: 'idle'};

function NameDialog(props: {
  /** The name held now, or the one offered to a sign-up. */
  name: string;
  /** A first sign-in choosing its name: it opens at once. */
  signup: boolean;
  send(name: string): Promise<Named>;
  onNamed(named: Named & {ok: true}): void;
}): JSX.Element {
  let dialog!: HTMLDialogElement;
  const [typed, setTyped] = createSignal(props.name);
  const [verdict, setVerdict] = createSignal<Verdict>({status: 'idle'});
  const [busy, setBusy] = createSignal(false);

  // Asked as the player types, once they pause: the client's own rules
  // first, which need no server, then whether the name is free.
  createEffect(() => {
    const name = typed();
    const local = checkName(name);
    if (!local.ok) {
      setVerdict({status: 'invalid', reason: local.reason});
      return;
    }
    if (local.name === props.name) {
      setVerdict({status: 'idle'});
      return;
    }
    setVerdict({status: 'checking'});
    const abort = new AbortController();
    const timer = setTimeout(() => {
      lookUpName(local.name, abort.signal)
        .then(check => setVerdict(check ?? {status: 'idle'}))
        .catch(() => {});
    }, CHECK_AFTER_MS);
    onCleanup(() => {
      clearTimeout(timer);
      abort.abort();
    });
  });

  const say = (): string => {
    const v = verdict();
    switch (v.status) {
      case 'free':
        return 'Free.';
      case 'taken':
        return 'Someone has that name.';
      case 'invalid':
        return v.reason;
      case 'checking':
        return 'Looking…';
      case 'idle':
        return '';
    }
  };

  const submit = async (e: SubmitEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await props.send(typed());
      if (result.ok) {
        dialog.close();
        props.onNamed(result);
      } else {
        setVerdict(
          result.check ?? {status: 'invalid', reason: 'That did not work.'},
        );
      }
    } catch {
      // The server could not be reached, or answered nothing readable.
      setVerdict({status: 'invalid', reason: 'That did not work.'});
    } finally {
      setBusy(false);
    }
  };

  onMount(() => {
    if (props.signup) dialog.showModal();
  });

  return (
    <dialog
      id={NAME_DIALOG}
      ref={dialog}
      class="account-dialog panel"
      aria-labelledby="name-title"
      attr:closedby="any"
      // Opened again later, it starts from the name held then.
      onClose={() => setTyped(props.name)}
    >
      <h1 id="name-title">
        {props.signup ? 'Choose your name' : 'Change your name'}
      </h1>
      <p>
        {props.signup
          ? 'Other players see it at the table. You can change it later.'
          : 'Your old name stays yours for 30 days.'}
      </p>
      <form onSubmit={e => void submit(e)}>
        <input
          type="text"
          aria-label="Name"
          autocomplete="nickname"
          spellcheck={false}
          maxLength={NAME_INPUT_MAX}
          value={typed()}
          onInput={e => setTyped(e.currentTarget.value)}
          aria-describedby="name-verdict"
        />
        <output id="name-verdict" aria-live="polite">
          {say()}
          <Show
            when={(() => {
              const v = verdict();
              return v.status === 'taken' && v.suggestion;
            })()}
            keyed
          >
            {suggestion => (
              <>
                {' '}
                <button type="button" onClick={() => setTyped(suggestion)}>
                  Take “{suggestion}”
                </button>
              </>
            )}
          </Show>
        </output>
        <div class="actions">
          <button
            type="submit"
            class="primary"
            disabled={
              busy() ||
              verdict().status === 'invalid' ||
              verdict().status === 'taken'
            }
          >
            {props.signup ? 'Make my account' : 'Change'}
          </button>
          <button type="button" onClick={() => dialog.close()}>
            {props.signup ? 'Not now' : 'Cancel'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Asked once, at the first sign-in on a device a guest has played on:
 * whether the guest's data goes into the account (account/guestData.ts).
 * Dismissed without an answer, it asks again on the next visit. */
function GuestDataDialog(props: {
  offer: GuestOffer;
  onClose(): void;
}): JSX.Element {
  let dialog!: HTMLDialogElement;
  const answer = (keep: boolean): void => {
    // Closed at once: copying the saves goes on behind it.
    void answerGuestData(keep, props.offer);
    dialog.close();
  };
  onMount(() => dialog.showModal());
  return (
    <dialog
      ref={dialog}
      onClose={() => props.onClose()}
      class="account-dialog panel"
      aria-labelledby="guest-data-title"
      aria-describedby="guest-data-about"
      attr:closedby="closerequest"
    >
      <h1 id="guest-data-title">Keep this device’s play?</h1>
      <p id="guest-data-about">
        This device has {guestData(props.offer)} from playing without an
        account. Kept in your account, they follow you to every device you sign
        in on. Either way, they stay here for playing signed out.
      </p>
      <div class="actions">
        <button type="button" class="primary" onClick={() => answer(true)}>
          Keep in my account
        </button>
        <button type="button" onClick={() => answer(false)}>
          Leave on this device
        </button>
      </div>
    </dialog>
  );
}

/** What the account says when the quota refused a file: plainly, and
 * what becomes of the files (the rooms are by kind, as SHELVES has them). */
export function roomNote(rooms: Rooms): string {
  if (rooms.includes('full'))
    return 'Your account is full. New saves and replays stay on this device until you delete some.';
  return SHELVES.filter((_, i) => rooms[i] === 'too-many')
    .map(
      ({many, short}) =>
        `Your account holds as many ${many} as it can, counting those deleted in the last six months. New ${short} stay on this device.`,
    )
    .join(' ');
}

/** Files the account no longer has, found by a full listing: they may
 * have been deleted on another device, so they are neither uploaded nor
 * deleted until the player says (account/fileSync.ts). */
function PutBackDialog(props: {files: Asked[]; onClose(): void}): JSX.Element {
  let dialog!: HTMLDialogElement;
  const answer = async (putBack: boolean): Promise<void> => {
    // Every answer first: closed before, a removal still running would
    // find names left and open the dialog again. One that failed stays
    // to be asked next time.
    await Promise.all(
      props.files.map(({shelf, name}) => answerAsked(shelf, name, putBack)),
    );
    dialog.close();
  };
  const what = (): string => {
    const kinds = SHELVES.filter(({shelf}) =>
      props.files.some(f => f.shelf === shelf),
    );
    const one = props.files.length === 1;
    return kinds.length === 1
      ? `${one ? 'this' : 'these'} ${one ? kinds[0]!.one : kinds[0]!.many}`
      : 'these saved games and replays';
  };
  onMount(() => dialog.showModal());
  return (
    <dialog
      ref={dialog}
      onClose={() => props.onClose()}
      class="account-dialog panel"
      aria-labelledby="put-back-title"
      aria-describedby="put-back-about"
      attr:closedby="closerequest"
    >
      <h1 id="put-back-title">Put these back?</h1>
      <p id="put-back-about">
        Your account no longer has {what()}. They may have been deleted on
        another device.
      </p>
      <ul class="names">
        <For each={props.files}>{file => <li>{file.name}</li>}</For>
      </ul>
      <div class="actions">
        <button type="button" class="primary" onClick={() => void answer(true)}>
          Put back in my account
        </button>
        <button type="button" onClick={() => void answer(false)}>
          Delete from this device
        </button>
      </div>
    </dialog>
  );
}

/** How the player shows on the account button: their picture, over the
 * glyph that shows where there is none or it will not load. */
function Face(props: {avatar?: string | undefined}): JSX.Element {
  return (
    <>
      <Glyph name="person" />
      <Show when={props.avatar}>
        {src => <img class="avatar" src={src()} alt="" />}
      </Show>
    </>
  );
}

/**
 * The account, in two parts: the button, which stands beside full screen
 * in the page's corner, and what it opens (the little menu, the name form),
 * which lie over the page and take its look. "Sign in" for a guest, the
 * player's picture once signed in. Nothing at all until /api/me answers,
 * or where it answers that there are no accounts; the corner is out of the
 * flow, so its coming moves nothing.
 */
export function accountControl(): {
  Button: () => JSX.Element;
  Panels: () => JSX.Element;
} {
  // Signing in or out reloads the page, so that every module starts afresh
  // as the new account (docs/login.md); only a rename changes it in place.
  // Not knowing who is signed in shows no account control at all.
  const [me, {mutate}] = createResource(() =>
    activeAccount().catch(() => null),
  );
  /** The last sign-out could not close this account's sockets, and so did
   * not happen: the player is still signed in. */
  const [signOutFailed, setSignOutFailed] = createSignal(false);
  /** Whether to ask about the guest's data: once a visit, outside the
   * panels a rename redraws. */
  const [offerGuestData, {mutate: setOfferGuestData}] = createResource(() =>
    guestDataOffered().catch(() => null),
  );

  /** What the files' sync has to tell: the quota refused one, or some
   * wait on the player. Read again whenever it changes. */
  const [room, setRoom] = createSignal(roomNote(roomsRefused()));
  const [toAsk, setToAsk] = createSignal(filesAsked());
  onCleanup(
    onFilesChanged(() => {
      setRoom(roomNote(roomsRefused()));
      setToAsk(filesAsked());
    }),
  );

  const signedIn = (): SignedIn | false => {
    const m = me();
    return m?.signedIn === true && m;
  };
  const signedInName = (): string | false => {
    const account = signedIn();
    return account && account.name;
  };
  /** The name offered to a first sign-in that has yet to choose one. */
  const signingUp = (): string | false => {
    const m = me();
    return (
      m?.signedIn === false && m.signup !== undefined && m.signup.suggestion
    );
  };
  const canSignIn = (): boolean => {
    const m = me();
    return m?.signedIn === false && m.canSignIn;
  };

  const Button = (): JSX.Element => (
    <Switch>
      <Match when={signedIn()}>
        {account => (
          <TipButton
            class="account"
            aria-label={`Your account, ${account().name}`}
            tip={`Signed in as ${account().name}. ${room() || 'Change your name or sign out.'}`}
            data-notice={room() ? '' : undefined}
            attr:commandfor={ACCOUNT_MENU}
            attr:command="toggle-popover"
          >
            <Face avatar={account().avatar} />
          </TipButton>
        )}
      </Match>
      <Match when={signingUp()}>
        {/* Back to the form, for a player who said "Not now". */}
        <TipButton
          class="account"
          aria-label="Sign in"
          tip="Choose a name to finish signing in."
          attr:commandfor={NAME_DIALOG}
          attr:command="show-modal"
        >
          <Face />
        </TipButton>
      </Match>
      <Match when={canSignIn()}>
        <TipButton
          class="account"
          aria-label="Sign in"
          tip="Sign in with Google to keep a name. Playing needs no account."
          onClick={() => void clearShortLived().then(signIn)}
        >
          <Face />
        </TipButton>
      </Match>
    </Switch>
  );

  const Panels = (): JSX.Element => (
    <Switch>
      <Match when={signedInName()} keyed>
        {name => (
          <>
            <div
              id={ACCOUNT_MENU}
              class="account-menu panel"
              attr:popover="auto"
            >
              <p>
                Signed in as <b>{name}</b>
              </p>
              <Show when={room()}>{r => <p class="note">{r()}</p>}</Show>
              <button
                type="button"
                attr:commandfor={NAME_DIALOG}
                attr:command="show-modal"
              >
                Change name
              </button>
              <button
                type="button"
                onClick={() =>
                  void signOut().then(async ok => {
                    if (!ok) {
                      setSignOutFailed(true);
                      return;
                    }
                    await switchAccount(null);
                    location.reload();
                  })
                }
              >
                Sign out
              </button>
              <output aria-live="polite">
                {signOutFailed() && 'Could not sign out. Try again.'}
              </output>
            </div>
            <NameDialog
              name={name}
              signup={false}
              send={rename}
              onNamed={named => mutate(named.me)}
            />
            <Show
              when={
                toAsk().length > 0 &&
                !offerGuestData.loading &&
                !offerGuestData()
              }
            >
              <PutBackDialog files={toAsk()} onClose={() => setToAsk([])} />
            </Show>
            <Show when={offerGuestData()} keyed>
              {offer => (
                <GuestDataDialog
                  offer={offer}
                  onClose={() => setOfferGuestData(null)}
                />
              )}
            </Show>
          </>
        )}
      </Match>
      <Match when={signingUp()} keyed>
        {suggestion => (
          <NameDialog
            name={suggestion}
            signup={true}
            send={signUp}
            onNamed={named =>
              void switchAccount(named.me.id).then(() =>
                landAt(named.returnTo ?? herePath()),
              )
            }
          />
        )}
      </Match>
    </Switch>
  );

  return {Button, Panels};
}
