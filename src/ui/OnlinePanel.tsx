/**
 * The main menu's Online tab: everything on a Soundwave server in one place. Signed out, a way in;
 * signed in, starting or joining a party (or the one the player is in), the leaderboards, shared
 * songs, the player's look, who is online and their account. The party itself (its lobby and
 * songs) and making an account are on the Play together screen, which this opens.
 */
import { ArrowLeft, Download, Gavel, KeyRound, LogIn, PartyPopper, Send, Shirt, Trophy, UserPlus, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { dropServer, knownServers, online, parsePartyInvite } from '../net/client';
import { REPOSITORY_URL } from '../app/release';
import { type Role } from '../net/protocol';
import { EscHint, Hint, keyName, useActions, useHints, type Action } from './actions';
import type { Part } from '../chart/types';
import { LookEditor } from './AvatarScreen';
import { Dialog } from './Dialog';
import { IdentityDialog } from './IdentityDialog';
import { identity } from '../net/identity';
import { HoldButton } from './HoldButton';
import { notify } from './notify';
import { Figure, Grooves, type Who } from './MatchArt';
import { OnlineSidebar } from './OnlineSidebar';
import { MODES } from './PartyScreen';
import { download, InviteCard } from './ServerAdmin';
import { KnownServers, leaveDraft, takeWayIn, WayFields, WayInField, WayScene, type WayDraft } from './WayIn';
import { FitTitle } from './FitTitle';

/** A role as players read it: the server's owner is its admin. */
const ROLE_LABEL: Record<Role, string> = { owner: 'Admin', moderator: 'Moderator', player: 'Player' };

export interface OnlinePanelProps {
  settings: Settings;
  /** Opens the Play together screen: signing in, or the party's lobby. */
  onParty(): void;
  /** Goes to a friend's party on a server, from its invite: signing in there first if need be. */
  onPartyInvite(server: string, code: string): void;
  onBoards(): void;
  /** Opens the admin page (the owner and moderators). */
  onAdmin(): void;
  /** The part the player plays: their band member stands under the nametag. */
  part: Part;
  /** The main menu's own actions (settings, exit…), kept while this tab declares its own. */
  base: Action[];
  /** Counts the presses of the player's name in the menu's head, which opens their account. */
  accountSignal: number;
}

export function OnlinePanel(props: OnlinePanelProps) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  // A stored sign-in connects by itself.
  useEffect(() => online.resume(), []);
  // The server can end a sign-in (signed in elsewhere, banned): the account is still known then,
  // but the way back in is the signed-out page, with the server's reason.
  const signedIn = !!s.account && (s.status === 'online' || s.status === 'reconnecting');
  return signedIn ? <SignedIn {...props} /> : <SignedOut {...props} />;
}

/** Where to read how to run a server of one's own. */
const SERVER_GUIDE_URL = `${REPOSITORY_URL}/tree/main/server#readme`;

/** Opens a web page in the player's browser (the desktop app's window never leaves the game). */
function openExternal(url: string) {
  if ('__TAURI_INTERNALS__' in window)
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('open_in_browser', { url })).catch(() => {});
  else window.open(url, '_blank', 'noopener');
}

/**
 * Signed out: the Online tab is one bright scene with the way in on it: a server's address or an
 * invite and the name to play under, or the server the player was on.
 */
function SignedOut({ settings, onParty, onPartyInvite, base }: OnlinePanelProps) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** A server is known (the player was on it): the way back in, unless they chose to type another. */
  const [other, setOther] = useState(false);
  const [draft, setDraft] = useState<WayDraft>({ name: '', password: '', code: '' });
  const [bringing, setBringing] = useState(false);
  const me = useSyncExternalStore(identity.subscribe, identity.snapshot);
  useEffect(() => void identity.load().catch(() => {}), []);
  useEffect(() => {
    if (me?.name) setDraft((d) => (d.name ? d : { ...d, name: me.name! }));
  }, [me?.name]);
  const field = useRef<HTMLInputElement>(null);
  const known = !other && s.server ? s.server.replace(/^https?:\/\//, '') : null;
  /** The player has an account there, as far as this device knows: else they only chose the server. */
  const been = s.signedOut || knownServers().some((k) => k.server === s.server);
  const name = s.info?.name ?? knownServers().find((k) => k.server === s.server)?.name ?? known;
  const waiting = s.status === 'connecting' || s.status === 'reconnecting';
  /** Back to the server known: a player who signed out asked to sign in, so the identity may again. */
  const signIn = () => {
    online.letIdentitySignIn();
    onParty();
  };

  const connect = async (to = address) => {
    if (!to.trim()) {
      setProblem('Type or paste the server’s address first.');
      return field.current?.focus();
    }
    setBusy(true);
    setProblem(null);
    try {
      await takeWayIn(to, onPartyInvite);
      leaveDraft(draft);
      onParty();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useActions([
    ...base,
    // From another server's address back to the one known, not out of the game.
    ...(other
      ? [
          {
            id: 'online-known',
            label: 'Back',
            icon: ArrowLeft,
            kbd: 'Escape',
            sfx: 'back' as const,
            bar: false,
            run: () => setOther(false),
          },
        ]
      : []),
    {
      id: 'online-connect',
      label: known ? (been ? 'Sign in' : 'Go on') : 'Connect',
      icon: LogIn,
      ...keysOf('party.create'),
      bar: false,
      run: () => (known ? signIn() : void connect()),
    },
    {
      id: 'online-identity',
      label: 'Bring back an identity',
      icon: KeyRound,
      ...keysOf('party.backup'),
      bar: false,
      run: () => setBringing(true),
    },
  ]);

  return (
    <div className="online-panel signed-out">
      <WayScene
        title="Play together"
        lead={
          known
            ? been
              ? 'You have been here before. Sign in and pick up where you left off.'
              : 'You found the server. Next you pick the name the others see.'
            : 'Parties, leaderboards and shared songs live on a server that you or a friend runs.'
        }
      >
        {known ? (
          <>
            <div className="way-server">
              <span className="way-server-name">{name}</span>
              {(waiting || name !== known) && <span>{waiting ? 'Connecting…' : known}</span>}
            </div>
            <div className="way-buttons">
              <button type="button" className="btn primary way-go" data-action="online-connect" data-autofocus onClick={signIn}>
                {been ? 'Sign in' : 'Go on'}
                <Hint {...keysOf('party.create')} {...hints} />
              </button>
              <button type="button" className="btn dark" onClick={() => setOther(true)}>
                Use another server
              </button>
            </div>
          </>
        ) : (
          <form
            className="way-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          >
            <WayInField
              value={address}
              onChange={(v) => (setAddress(v), setProblem(null), s.error && online.clearError())}
              inputRef={field}
            />
            <WayFields value={draft} onChange={setDraft} />
            <div className="way-buttons">
              <button type="submit" className="btn primary way-go" data-action="online-connect" disabled={busy}>
                {busy ? 'Connecting…' : 'Connect'}
                {!busy && <Hint {...keysOf('party.create')} {...hints} />}
              </button>
              <button type="button" className="btn dark" data-action="online-identity" onClick={() => setBringing(true)}>
                Bring back an identity
                <Hint {...keysOf('party.backup')} {...hints} />
              </button>
            </div>
            <KnownServers busy={busy} onPick={(server) => (setAddress(server), void connect(server))} />
            {other && (
              <button type="button" className="btn dark" onClick={() => setOther(false)}>
                Back to {s.info?.name ?? s.server?.replace(/^https?:\/\//, '')}
              </button>
            )}
          </form>
        )}
        {(problem || s.error) && (
          <p className="way-problem" role="alert">
            {problem ?? s.error}
          </p>
        )}
        {!known && !knownServers().length && (
          <button type="button" className="text-link" onClick={() => openExternal(SERVER_GUIDE_URL)}>
            Nobody has a server yet? Run your own
          </button>
        )}
      </WayScene>
      {bringing && <IdentityDialog kind="import" onClose={() => setBringing(false)} onDone={(m) => notify.success(m)} />}
    </div>
  );
}

/** Signed in: the party, the server's boards and songs, who is online, and the account. */
function SignedIn({ settings, onParty, onPartyInvite, onBoards, onAdmin, base, part, accountSignal }: OnlinePanelProps) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  /** The window open over the tab: the account, an invite, or the server's tools. */
  const [modal, setModal] = useState<'account' | 'backup' | 'forget' | 'invite' | null>(null);
  const presses = useRef(accountSignal);
  useEffect(() => {
    if (presses.current === accountSignal) return;
    presses.current = accountSignal;
    setModal('account');
  }, [accountSignal]);
  const [newName, setNewName] = useState(s.account?.name ?? '');
  const [renameNote, setRenameNote] = useState<string | null>(null);
  /** The page for the player's look is open. */
  const [look, setLook] = useState(false);
  const onAvatar = () => setLook(true);
  const mod = s.account!.role !== 'player';
  const party = s.party;
  /** The connection is gone and being tried again: a party cannot be started or joined until it is back. */
  const away = s.status !== 'online';
  const [code, setCode] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  // Said in a notification: the account window stays open over the tab, and would hide a note on it.
  const saveData = async () => {
    try {
      const data = await online.exportData();
      const name = `soundwave-${s.info?.name ?? 'server'}-my-data.zip`.replace(/[^\w.-]+/g, '-');
      download(name, data);
      notify.success(`Your data from ${s.info?.name ?? 'the server'} is saved as ${name}.`);
    } catch (e) {
      notify.error(`Your data could not be saved: ${(e as Error).message}`);
    }
  };
  const deleteAccount = () => void online.deleteAccount().catch((e: Error) => notify.error(`Your account was not deleted: ${e.message}`));
  // Starting or joining a party from here opens its lobby as soon as the party is there.
  const asked = useRef(false);
  const join = () => {
    if (!code.trim() || away) return;
    asked.current = true;
    online.joinParty(code);
  };
  const start = () => {
    if (party) return onParty();
    if (away) return;
    asked.current = true;
    online.createParty();
  };
  useEffect(() => {
    if (party && asked.current) {
      asked.current = false;
      onParty();
    }
  }, [party, onParty]);
  useEffect(() => online.onServerError(() => (asked.current = false)), []);

  useActions(
    [
      ...base,
      {
        id: 'party-create',
        label: party ? 'Your party' : 'Start a party',
        icon: PartyPopper,
        ...keysOf('party.create'),
        disabled: !party && away,
        run: start,
      },
      ...(party
        ? []
        : [
            {
              id: 'party-join',
              label: 'Join a party',
              icon: UserPlus,
              ...keysOf('party.join'),
              disabled: away,
              run: () => (code.trim() ? join() : codeInput.current?.focus()),
            },
          ]),
      {
        id: 'party-account',
        label: 'Your account',
        icon: UserRound,
        ...keysOf('party.signOut'),
        bar: false,
        run: () => setModal('account'),
      },
      { id: 'party-invite', label: 'Invite', icon: Send, ...keysOf('party.invite'), bar: false, run: () => setModal('invite') },
      { id: 'party-boards', label: 'Leaderboards', icon: Trophy, ...keysOf('party.boards'), bar: false, run: onBoards },
      { id: 'party-avatar', label: 'Your look', icon: Shirt, ...keysOf('party.avatar'), bar: false, run: onAvatar },
      ...(mod ? [{ id: 'party-admin', label: 'Admin', icon: Gavel, ...keysOf('party.admin'), bar: false, run: onAdmin }] : []),
    ],
    { passive: look },
  );

  // Each is a poster as well as a shortcut, so a controller and a finger reach it too.
  const more: [string, string, Who, string, () => void][] = [
    ['party-boards', 'party.boards', 'lead', 'Leaderboards', onBoards],
    ['party-avatar', 'party.avatar', 'vocals', 'Your look', onAvatar],
    ['party-invite', 'party.invite', 'bass', 'Invite friends', () => setModal('invite')],
  ];
  if (mod) more.push(['party-admin', 'party.admin', 'drums', 'Run the server', onAdmin]);
  const players = party ? party.members.length : 0;
  const poster = ([id, binding, who, label, run]: (typeof more)[number]) => (
    <button key={id} type="button" className="tile poster online-poster" data-action={id} onClick={run}>
      <Grooves />
      <Figure who={who} />
      <span className="tile-text">
        {/* A long word may break where it is spelled apart. */}
        <span className="tile-title">{label === 'Leaderboards' ? 'Leader\u00adboards' : label}</span>
      </span>
      <span className="corner-hint">
        <Hint {...keysOf(binding)} {...hints} />
      </span>
    </button>
  );

  return (
    <>
      <h2 className="sr-only">Play online</h2>
      <div className="online-panel">
        <div className="panes">
          <div className="online-posters" data-nav-group="tiles">
            <div className="online-row">
              <button
                type="button"
                className={`tile poster lit online-poster main ${party ? 'yours' : ''}`}
                data-action="party-create"
                data-autofocus
                disabled={!party && away}
                onClick={start}
              >
                <Grooves />
                <Figure who="band" />
                <span className="tile-text">
                  <span className="tile-title">{party ? 'Your party' : 'Start a party'}</span>
                  {party ? (
                    <>
                      <span className="party-tiles" role="img" aria-label={`Code ${party.code}`}>
                        {[...party.code].map((c, i) => (
                          <span key={i} aria-hidden>
                            {c}
                          </span>
                        ))}
                      </span>
                      <span className="party-crew">
                        {party.members.slice(0, 4).map((m) => (
                          <span key={m.id}>{m.id === s.account!.id ? 'You' : m.name}</span>
                        ))}
                        {players > 4 && <span>{players - 4} more</span>}
                      </span>
                      <span className="tile-cap">
                        {players === 1 ? 'Friends join with this code. ' : ''}
                        {party.mode ? `Playing ${MODES[party.mode].label}.` : 'The mode is not picked yet.'}
                      </span>
                    </>
                  ) : (
                    <span className="tile-cap">
                      {away
                        ? 'The connection is lost. This waits until it is back.'
                        : 'Friends join with its code. Then you pick what to play together.'}
                    </span>
                  )}
                </span>
                {party ? (
                  <span className="party-open">
                    Open the lobby
                    <Hint {...keysOf('party.create')} {...hints} />
                  </span>
                ) : (
                  <span className="corner-hint">
                    <Hint {...keysOf('party.create')} {...hints} />
                  </span>
                )}
              </button>
              {!party && (
                <form
                  className="pane light online-join"
                  onSubmit={(e) => {
                    e.preventDefault();
                    join();
                  }}
                >
                  <span className="corner-hint">
                    <Hint {...keysOf('party.join')} {...hints} />
                  </span>
                  <h3 className="pane-title">Join a party</h3>
                  <label className="field">
                    The party’s code, from its host
                    <input
                      ref={codeInput}
                      value={code}
                      disabled={away}
                      // A whole invite pasted here goes straight to its party, on whichever server that is.
                      onPaste={(e) => {
                        const invite = parsePartyInvite(e.clipboardData.getData('text'));
                        if (!invite) return;
                        e.preventDefault();
                        if (invite.server === s.server) {
                          setCode(invite.code);
                          asked.current = true;
                          online.joinParty(invite.code);
                        } else onPartyInvite(invite.server, invite.code);
                      }}
                      onChange={(e) =>
                        setCode(
                          e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, '')
                            .slice(0, 5),
                        )
                      }
                      placeholder="B7KQX"
                      maxLength={12}
                      spellCheck={false}
                      autoCapitalize="characters"
                    />
                  </label>
                  {/* Its shortcut presses it only with a code typed; without one, the shortcut goes to the field. */}
                  <button
                    type="submit"
                    className="btn primary wide"
                    data-action={code.trim() ? 'party-join' : undefined}
                    disabled={!code.trim() || away}
                  >
                    Join
                    {hints.mode === 'keyboard' && <Hint kbd="Enter" {...hints} />}
                  </button>
                </form>
              )}
              {poster(more[0])}
            </div>
            <div className="online-row">{more.slice(1).map(poster)}</div>
          </div>
          <OnlineSidebar onBoards={onBoards} />
        </div>
        {look && <LookEditor part={part} settings={settings} onClose={() => setLook(false)} />}
        {modal === 'account' && (
          <Dialog
            title="Your account"
            variant="page"
            hints={hints}
            closeLabel="Back"
            onClose={() => setModal(null)}
            actions={[
              {
                id: 'party-backup',
                label: 'Back up',
                icon: Download,
                ...keysOf('party.backup'),
                bar: false,
                run: () => setModal('backup'),
              },
              {
                id: 'party-export',
                label: 'Save my data',
                icon: Download,
                ...keysOf('party.export'),
                bar: false,
                run: () => void saveData(),
              },
              {
                id: 'account-look',
                label: 'Change your look',
                icon: Shirt,
                ...keysOf('party.avatar'),
                bar: false,
                run: () => (setModal(null), onAvatar()),
              },
            ]}
          >
            <div className="panes">
              <section className="tile poster lit account-poster">
                <Grooves />
                <Figure who={part} />
                <div className="tile-text">
                  <FitTitle className="tile-title" title={s.account!.name} />
                  <p className="tile-cap">
                    {s.status === 'online'
                      ? `${mod ? `${ROLE_LABEL[s.account!.role]} of` : 'Signed in to'} ${s.info?.name ?? s.server}`
                      : 'The connection is lost. Trying again…'}
                  </p>
                </div>
                <button type="button" className="btn white" data-action="account-look" onClick={() => (setModal(null), onAvatar())}>
                  Change your look
                  <Hint {...keysOf('party.avatar')} {...hints} />
                </button>
              </section>
              <section className="pane option-list" data-nav-group="account">
                <form
                  className="option"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setRenameNote(null);
                    void online.rename(newName.trim()).then(
                      () => setRenameNote('Your name here is changed.'),
                      (err: Error) => setRenameNote(err.message),
                    );
                  }}
                >
                  <label className="option-text">
                    <span className="option-name">Your name here</span>
                    <span role="status">{renameNote ?? 'What the others on this server see.'}</span>
                    <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={24} spellCheck={false} />
                  </label>
                  <button type="submit" className="btn" disabled={newName.trim().length < 2 || newName.trim() === s.account!.name}>
                    Rename
                  </button>
                </form>
                <div className="option">
                  <span className="option-text">
                    <span className="option-name">Back up your identity</span>
                    <span>A file, locked with a passphrase, that signs you in on another device.</span>
                  </span>
                  <button type="button" className="btn" data-action="party-backup" data-autofocus onClick={() => setModal('backup')}>
                    Back up
                    <Hint {...keysOf('party.backup')} {...hints} />
                  </button>
                </div>
                <div className="option">
                  <span className="option-text">
                    <span className="option-name">Save my data</span>
                    <span>Everything this server keeps about you, as one file.</span>
                  </span>
                  <button type="button" className="btn" data-action="party-export" onClick={() => void saveData()}>
                    Save
                    <Hint {...keysOf('party.export')} {...hints} />
                  </button>
                </div>
                <div className="option">
                  <span className="option-text">
                    <span className="option-name">Sign out</span>
                    <span>Your scores stay here. This device keeps your identity.</span>
                  </span>
                  <button type="button" className="btn" data-sfx="back" onClick={() => online.signOut()}>
                    Sign out
                  </button>
                </div>
                <div className="option">
                  <span className="option-text">
                    <span className="option-name">Forget this server</span>
                    <span>Takes it off this device’s list. Your account stays.</span>
                  </span>
                  <button type="button" className="btn" data-sfx="back" onClick={() => setModal('forget')}>
                    Forget
                  </button>
                </div>
                {/* Held, not pressed: a second press of the button above it can never delete the account. */}
                {s.account!.role !== 'owner' && (
                  <div className="option">
                    <span className="option-text">
                      <span className="option-name">Delete my account</span>
                      <span>Your scores, look and shared songs leave this server for good.</span>
                    </span>
                    <HoldButton
                      label="Delete"
                      hint={hints.mode === 'keyboard' ? `Hold ${keyName('Enter')}` : 'Hold'}
                      tone="danger"
                      autoFocus={false}
                      glyphStyle={hints.style}
                      onComplete={deleteAccount}
                    />
                  </div>
                )}
              </section>
            </div>
          </Dialog>
        )}
        {modal === 'backup' && <IdentityDialog kind="export" onClose={() => setModal('account')} onDone={(m) => notify.success(m)} />}
        {modal === 'forget' && (
          <Dialog title="Forget this server" variant="card" closeLabel="Keep it" onClose={() => setModal('account')}>
            {(close) => (
              <div className="pause-card">
                <h2 className="display">Forget this server?</h2>
                <p className="hint">
                  You are signed out and the game no longer knows {s.info?.name ?? s.server}. Your account and scores stay on it; to come
                  back you need its address or an invite again.
                </p>
                <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                  Keep it
                  <EscHint />
                </button>
                <button type="button" className="btn danger wide" onClick={() => (s.server && dropServer(s.server), online.forget())}>
                  Forget it
                </button>
              </div>
            )}
          </Dialog>
        )}
        {modal === 'invite' && <InviteCard server={s.info?.name ?? 'this server'} mod={mod} hints={hints} onClose={() => setModal(null)} />}
      </div>
    </>
  );
}
