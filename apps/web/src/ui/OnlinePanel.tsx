/**
 * The main menu's Online tab: everything on a Soundwave server in one place. Signed out, a way in;
 * signed in, starting or joining a party (or the one the player is in), the leaderboards, shared
 * songs, the player's look, who is online and their account. The party itself (its lobby and
 * songs) and making an account are on the Play together screen, which this opens.
 */
import { Download, Gavel, PartyPopper, Send, Shirt, Trophy, UserPlus, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { dropServer, knownServers, online, parseInvite, type Invitation } from '@soundwave/client/client';
import { REPOSITORY_URL } from '../app/release';
import { type Role } from '@soundwave/core/net/protocol';
import { EscHint, Hint, keyName, useActions, useHints, type Action } from './actions';
import type { Part } from '@soundwave/core/chart/types';
import { LookEditor } from './AvatarScreen';
import { Dialog } from './Dialog';
import { IdentityDialog } from './IdentityDialog';
import { identity } from '@soundwave/client/identity';
import { HoldButton } from './HoldButton';
import { notify } from './notify';
import { Figure, Grooves, type Who } from './MatchArt';
import { OnlineSidebar } from './OnlineSidebar';
import { MODES } from './PartyScreen';
import { download, InviteCard } from './ServerAdmin';
import { hostOf, WhereDoors } from './WayIn';
import { FitTitle } from './FitTitle';
import { LastStickers } from './StickerShelf';
import type { SongMeta } from '../storage/db';
import type { Collection } from '@soundwave/core/game/stickers';

/** A role as players read it: the server's owner is its admin. */
const ROLE_LABEL: Record<Role, string> = { owner: 'Admin', moderator: 'Moderator', player: 'Player' };

export interface OnlinePanelProps {
  settings: Settings;
  /** Opens the Play together screen: signing in, or the party's lobby. */
  onParty(): void;
  /** Goes to a friend's party on a server, from its invite: signing in there first if need be. */
  onPartyInvite(invite: Invitation): void;
  onBoards(): void;
  /** Opens the admin page (the owner and moderators). */
  onAdmin(): void;
  /** The part the player plays: their band member stands under the nametag. */
  part: Part;
  /** The main menu's own actions (settings, exit…), kept while this tab declares its own. */
  base: Action[];
  /** The player's stickers: a few lie on the way to their case. */
  collection: Collection;
  songs: readonly SongMeta[];
  onStickers(): void;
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
 * Signed out: the three doors onto a server. A player who has been on one finds the door to it open.
 */
function SignedOut({ settings, onParty, onPartyInvite, base }: OnlinePanelProps) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  useEffect(() => void identity.load().catch(() => {}), []);
  const [been] = useState(() => knownServers().length > 0);
  return (
    <div className="online-panel signed-out">
      <WhereDoors
        hints={hints}
        base={base}
        onPartyInvite={onPartyInvite}
        onServer={onParty}
        first={been ? 'before' : null}
        address={s.server && !knownServers().some((k) => k.server === s.server) ? hostOf(s.server) : ''}
        foot={
          !been && (
            <button type="button" className="text-link" onClick={() => openExternal(SERVER_GUIDE_URL)}>
              Nobody has a server yet? Run your own
            </button>
          )
        }
      />
    </div>
  );
}

/** Signed in: the party, the server's boards and songs, who is online, and the account. */
function SignedIn({
  settings,
  onParty,
  onPartyInvite,
  onBoards,
  onAdmin,
  base,
  part,
  collection,
  songs,
  onStickers,
  accountSignal,
}: OnlinePanelProps) {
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
  const more: [string, string, Who | null, string, () => void][] = [
    ['party-boards', 'party.boards', 'lead', 'Leaderboards', onBoards],
    ['party-avatar', 'party.avatar', 'vocals', 'Your look', onAvatar],
    // The menu's own shortcut to the case works here too, and presses this.
    ['progress', 'home.progress', null, 'Stickers', onStickers],
    ['party-invite', 'party.invite', 'bass', 'Invite friends', () => setModal('invite')],
  ];
  if (mod) more.push(['party-admin', 'party.admin', 'drums', 'Run the server', onAdmin]);
  const players = party ? party.members.length : 0;
  const poster = ([id, binding, who, label, run]: (typeof more)[number]) => (
    <button key={id} type="button" className="tile poster online-poster" data-action={id} onClick={run}>
      <Grooves />
      {who ? <Figure who={who} /> : <LastStickers collection={collection} songs={songs} count={3} />}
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
                        const invite = parseInvite(e.clipboardData.getData('text'));
                        if (!invite?.party) return;
                        e.preventDefault();
                        onPartyInvite(invite);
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
        {modal === 'invite' && (
          <InviteCard server={s.info?.name ?? 'this server'} mod={mod} party={party?.code} hints={hints} onClose={() => setModal(null)} />
        )}
      </div>
    </>
  );
}
