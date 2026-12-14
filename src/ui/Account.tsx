/**
 * The account on the start screen (docs/login.md): "Sign in" for a guest,
 * the player's name once signed in, with a little menu to change the name
 * or sign out, and the form that asks for a name the first time. A first
 * sign-in makes no account until that form is sent: the server keeps it
 * waiting as a sign-up, which /api/me reports with a free name to offer.
 *
 * Signing in is optional and changes nothing about play. Where the server
 * has no accounts (the Node server, Vite's dev server, or no Google client
 * set up yet) there is no control at all.
 */
import {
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
} from '../net/account';
import {
  activeAccount,
  clearShortLived,
  switchAccount,
} from '../net/activeAccount';
import {checkName, NAME_INPUT_MAX, type NameCheck} from '../protocol/account';
import {Glyph} from './icons';
import {TipButton} from './Tooltip';

const ACCOUNT_MENU = 'account-menu';
const NAME_DIALOG = 'name-dialog';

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
      class="name-dialog panel"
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

/** "Sign in", or the signed-in player's name: for the start screen's row
 * of tools. */
export function Account(): JSX.Element {
  // Signing in or out reloads the page, so that every module starts afresh
  // as the new account (docs/login.md); only a rename changes it in place.
  // Not knowing who is signed in shows no account control at all.
  const [me, {mutate}] = createResource(() =>
    activeAccount().catch(() => null),
  );
  /** The last sign-out could not close this account's sockets, and so did
   * not happen: the player is still signed in. */
  const [signOutFailed, setSignOutFailed] = createSignal(false);

  const signedInAs = (): string | false => {
    const m = me();
    return m?.signedIn === true && m.name;
  };
  /** The name offered to a first sign-in that has yet to choose one. */
  const signingUp = (): string | false => {
    const m = me();
    return (
      m?.signedIn === false && m.signup !== undefined && m.signup.suggestion
    );
  };

  return (
    <Switch>
      <Match when={signedInAs()} keyed>
        {name => (
          <>
            <TipButton
              class="account"
              tip="Your account: change your name or sign out."
              attr:commandfor={ACCOUNT_MENU}
              attr:command="toggle-popover"
            >
              <Glyph name="person" /> <span class="name">{name}</span>
            </TipButton>
            <div
              id={ACCOUNT_MENU}
              class="account-menu panel"
              attr:popover="auto"
            >
              <p>
                Signed in as <b>{name}</b>
              </p>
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
          </>
        )}
      </Match>
      <Match when={signingUp()} keyed>
        {suggestion => (
          <>
            {/* Back to the form, for a player who said "Not now". */}
            <TipButton
              class="account"
              tip="Choose a name to finish signing in."
              attr:commandfor={NAME_DIALOG}
              attr:command="show-modal"
            >
              <Glyph name="person" /> Sign in
            </TipButton>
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
          </>
        )}
      </Match>
      <Match
        when={(() => {
          const m = me();
          return m?.signedIn === false && m.canSignIn;
        })()}
      >
        <TipButton
          class="account"
          tip="Sign in with Google to keep a name. Playing needs no account."
          onClick={() => void clearShortLived().then(signIn)}
        >
          <Glyph name="person" /> Sign in
        </TipButton>
      </Match>
    </Switch>
  );
}
