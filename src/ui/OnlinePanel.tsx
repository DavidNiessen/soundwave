/**
 * The main menu's Online tab: everything on a Soundwave server in one place. Signed out, a way in;
 * signed in, starting or joining a party (or the one the player is in), the leaderboards, shared
 * songs, the player's look, who is online and their account. The party itself (its lobby and
 * songs) and making an account are on the Play together screen, which this opens.
 */
import {
  ExternalLink,
  LoaderCircle,
  Music,
  Server as ServerIcon,
  Swords,
  Download,
  Gavel,
  LogIn,
  LogOut,
  PartyPopper,
  Pencil,
  Send,
  Shirt,
  Trophy,
  UserPlus,
  UserRound,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { online, parseInvite, parseRecovery } from '../net/client';
import { REPOSITORY_URL } from '../app/release';
import { PARTY_MAX, type Role } from '../net/protocol';
import { Hint, keyName, useActions, useHints, type Action } from './actions';
import type { Part } from '../chart/types';
import { AvatarStand } from './AvatarPortrait';
import { LookEditor, type LookPreview } from './AvatarScreen';
import { Dialog } from './Dialog';
import { HoldButton } from './HoldButton';
import { notify } from './notify';
import { ICON_STROKE } from './icons';
import { Figure, Grooves } from './MatchArt';
import { OnlineSidebar } from './OnlineSidebar';
import { MODES } from './PartyScreen';
import { download, InvitePanel } from './ServerAdmin';

/** A role as players read it: the server's owner is its admin. */
const ROLE_LABEL: Record<Role, string> = { owner: 'Admin', moderator: 'Moderator', player: 'Player' };

export interface OnlinePanelProps {
  settings: Settings;
  /** Opens the Play together screen: signing in, or the party's lobby. */
  onParty(): void;
  onBoards(): void;
  /** Opens the admin page (the owner and moderators). */
  onAdmin(): void;
  /** The part the player plays: their band member stands under the nametag. */
  part: Part;
  /** The main menu's own actions (settings, exit…), kept while this tab declares its own. */
  base: Action[];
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

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: PartyPopper, title: 'Parties', text: `Up to ${PARTY_MAX} friends play the same set at the same moment, each on their own part.` },
  { icon: Swords, title: 'Showdown', text: 'Strike the players above you, survive the cuts, and be the last one standing.' },
  { icon: Trophy, title: 'Leaderboards', text: 'Every song’s best runs on the server, checked from each run. Watch any of them.' },
  { icon: Music, title: 'Shared songs', text: 'The server’s library plays for everyone, and a party’s songs reach whoever lacks them.' },
];

/**
 * Signed out: the Online tab as a page of its own. The way in first (a server's address or an
 * invite link, typed right here, or the server the player was on), what playing online brings
 * beside it, and how to run a server of one's own.
 */
function SignedOut({ settings, onParty, base }: OnlinePanelProps) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** A server is known (the player was on it): the way back in, unless they chose to type another. */
  const [other, setOther] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const known = !other && s.server ? s.server.replace(/^https?:\/\//, '') : null;
  const waiting = s.status === 'connecting' || s.status === 'reconnecting';
  /** Back to the server known: a player who signed out asked to sign in, so the identity may again. */
  const signIn = () => {
    online.letIdentitySignIn();
    onParty();
  };

  const connect = async () => {
    if (!address.trim()) return field.current?.focus();
    setBusy(true);
    setProblem(null);
    try {
      // A recovery link an admin sent is pasted here too (its page says to): it signs in at once.
      const recovery = parseRecovery(address);
      const invite = parseInvite(address);
      if (recovery) await online.recover(recovery.server, recovery.code);
      else if (invite) await online.useInvite(invite);
      else await online.choose(address);
      onParty();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useActions([
    ...base,
    {
      id: 'online-connect',
      label: known ? 'Sign in' : 'Connect',
      icon: LogIn,
      ...keysOf('party.create'),
      bar: false,
      run: () => (known ? signIn() : void connect()),
    },
  ]);

  return (
    <>
      <h2 className="page-title">Play online</h2>
      <div className="online-panel signed-out">
        <div className="online-landing">
          <section className="landing-hero" aria-label="Play together">
            <h2 className="landing-title">Play together</h2>
            <p className="landing-lead">
              Soundwave servers are run by players, for their friends. Join one with its address, or the invite link someone sent you.
            </p>

            {known ? (
              <div className="landing-back">
                <div className="landing-server">
                  <span className={`online-dot ${waiting ? '' : 'on'}`} aria-hidden />
                  <span className="landing-server-text">
                    <span className="landing-server-name">{s.info?.name ?? known}</span>
                    <span className="dim">{waiting ? 'Connecting…' : known}</span>
                  </span>
                </div>
                <button type="button" className="btn primary landing-go" data-action="online-connect" data-autofocus onClick={signIn}>
                  <LogIn strokeWidth={ICON_STROKE} aria-hidden />
                  Sign in
                  <Hint {...keysOf('party.create')} {...hints} />
                </button>
                <button type="button" className="btn quiet" onClick={() => setOther(true)}>
                  Use another server
                </button>
              </div>
            ) : (
              <form
                className="landing-connect"
                onSubmit={(e) => {
                  e.preventDefault();
                  void connect();
                }}
              >
                <label className="landing-field" data-ring-box>
                  <ServerIcon strokeWidth={ICON_STROKE} aria-hidden />
                  <input
                    ref={field}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Server address or invite link"
                    aria-label="Server address or invite link"
                    spellCheck={false}
                    autoComplete="url"
                    inputMode="url"
                    data-autofocus
                  />
                </label>
                <button type="submit" className="btn primary landing-go" data-action="online-connect" disabled={busy}>
                  {busy ? (
                    <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
                  ) : (
                    <LogIn strokeWidth={ICON_STROKE} aria-hidden />
                  )}
                  {busy ? 'Connecting…' : 'Connect'}
                  {!busy && <Hint {...keysOf('party.create')} {...hints} />}
                </button>
                {other && (
                  <button type="button" className="btn quiet" onClick={() => setOther(false)}>
                    Back to {s.info?.name ?? s.server?.replace(/^https?:\/\//, '')}
                  </button>
                )}
              </form>
            )}
            {problem ? (
              <p className="party-error" role="alert">
                {problem}
              </p>
            ) : (
              s.error && (
                <p className="party-error" role="alert">
                  {s.error}
                  <button type="button" className="btn small" onClick={() => online.clearError()}>
                    OK
                  </button>
                </p>
              )
            )}
            {!known && (
              <p className="landing-small">
                Looks like <code>play.example.com</code>, or a link ending in <code>/join?invite=…</code>. Nothing is sent anywhere until
                you connect.
              </p>
            )}
          </section>

          <aside className="landing-side" aria-label="What playing online brings">
            <ul className="landing-features">
              {FEATURES.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="landing-feature" style={{ ['--i' as string]: i }}>
                  <span className="landing-feature-icon" aria-hidden>
                    <Icon strokeWidth={ICON_STROKE} />
                  </span>
                  <span className="landing-feature-text">
                    <span className="landing-feature-title">{title}</span>
                    <span className="landing-feature-cap">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
            <button type="button" className="landing-own" onClick={() => openExternal(SERVER_GUIDE_URL)}>
              <span className="landing-feature-icon" aria-hidden>
                <ServerIcon strokeWidth={ICON_STROKE} />
              </span>
              <span className="landing-feature-text">
                <span className="landing-feature-title">Run your own server</span>
                <span className="landing-feature-cap">
                  One small program for you and your friends, on a PC or any host. Your data stays yours.
                </span>
              </span>
              <ExternalLink className="landing-own-out" strokeWidth={ICON_STROKE} aria-hidden />
            </button>
          </aside>
        </div>
      </div>
    </>
  );
}

/** Signed in: the party, the server's boards and songs, who is online, and the account. */
function SignedIn({ settings, onParty, onBoards, onAdmin, base, part }: OnlinePanelProps) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  /** The window open over the tab: the account, an invite, or the server's tools. */
  const [modal, setModal] = useState<'account' | 'forget' | 'invite' | null>(null);
  const [newName, setNewName] = useState(s.account?.name ?? '');
  const [renameNote, setRenameNote] = useState<string | null>(null);
  /** Editing the look in place (the tiles give way to the editor): what the character wears meanwhile. */
  const [look, setLook] = useState<LookPreview | null>(null);
  const onAvatar = () => setLook({ part, look: s.avatar });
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
  useEffect(() => {
    if (s.error) asked.current = false;
  }, [s.error]);

  useActions(
    [
      ...base,
      {
        id: 'party-create',
        label: party ? 'Your party' : 'Start a party',
        icon: PartyPopper,
        ...keysOf('party.create'),
        bar: false,
        disabled: !party && away,
        run: start,
      },
      {
        id: 'party-join',
        label: 'Join a party',
        icon: UserPlus,
        ...keysOf('party.join'),
        bar: false,
        disabled: away,
        run: () => (code.trim() ? join() : codeInput.current?.focus()),
      },
      {
        id: 'party-account',
        label: 'Your account',
        icon: UserRound,
        ...keysOf('party.signOut'),
        bar: false,
        run: () => setModal('account'),
      },
      // Invite and the server's tools stand in the action bar, each with a key and a controller button.
      { id: 'party-invite', label: 'Invite', icon: Send, ...keysOf('party.invite'), run: () => setModal('invite') },
      { id: 'party-boards', label: 'Leaderboards', icon: Trophy, ...keysOf('party.boards'), bar: false, run: onBoards },
      { id: 'party-avatar', label: 'Your look', icon: Shirt, ...keysOf('party.avatar'), bar: false, run: onAvatar },
      ...(mod ? [{ id: 'party-admin', label: 'Admin', icon: Gavel, ...keysOf('party.admin'), run: onAdmin }] : []),
    ],
    { passive: !!look },
  );

  // Each is a tile as well as a shortcut, so a controller and a finger reach it too.
  const more: [string, string, LucideIcon, string, string, () => void][] = [
    ['party-boards', 'party.boards', Trophy, 'Leaderboards', 'The best runs of every song here.', onBoards],
    ['party-avatar', 'party.avatar', Shirt, 'Your look', 'Your colours, on stage for everyone.', onAvatar],
  ];
  const players = party ? party.members.length : 0;

  return (
    <>
      {/* The look editor has a title of its own, and needs the room. */}
      {!look && <h2 className="page-title">Play online</h2>}
      <div className={`online-panel ${look ? 'editing' : ''}`}>
        {s.error && (
          <p className="party-error" role="alert">
            {s.error}
            <button type="button" className="btn small" onClick={() => online.clearError()}>
              OK
            </button>
          </p>
        )}
        <div className="online-stage">
          {/* Left: the bento, playing together and the server's boards, with the week's best under it;
            or, while the look is edited, the editor. */}
          {look && <LookEditor part={part} settings={settings} onPreview={setLook} onClose={() => setLook(null)} />}
          <div className="online-bento" hidden={!!look}>
            <div className="tiles party-tiles" data-nav-group="tiles">
              <button
                type="button"
                className={`tile hero ${party ? 'in-party' : ''}`}
                data-action="party-create"
                data-autofocus
                disabled={!party && away}
                onClick={start}
              >
                <span className="mosaic blank" aria-hidden>
                  <Grooves />
                  <Figure who="vocals" />
                </span>
                <span className="tile-text">
                  <span className="tile-title">
                    {party ? 'Your' : 'Start a'}{' '}
                    <span className="nowrap">
                      party
                      <Hint {...keysOf('party.create')} {...hints} />
                    </span>
                  </span>
                  {party ? (
                    <>
                      <span className="display party-code-text">{party.code}</span>
                      <span className="tile-cap">
                        {players} {players === 1 ? 'player' : 'players'}
                        {party.mode ? ` · ${MODES[party.mode].label}` : ' · picking what to play'}
                      </span>
                      <span className="tile-meta">Open the lobby</span>
                    </>
                  ) : away ? (
                    <>
                      <span className="tile-cap">
                        The connection to the server is lost. Starting or joining a party waits until it is back.
                      </span>
                      <span className="tile-meta">
                        <WifiOff strokeWidth={ICON_STROKE} aria-hidden /> Trying again…
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="tile-cap">Friends join with its code. Then you pick what to play together.</span>
                      <span className="tile-meta">Versus or Showdown · up to {PARTY_MAX} players</span>
                    </>
                  )}
                </span>
              </button>
              <div className="tile-stack">
                {!party && (
                  <form
                    className="tile party-join"
                    style={{ ['--i' as string]: 1 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      join();
                    }}
                  >
                    <span className="tile-text">
                      <span className="tile-title">
                        Join a party
                        <Hint {...keysOf('party.join')} {...hints} />
                      </span>
                      <span className="party-join-row">
                        <input
                          ref={codeInput}
                          value={code}
                          disabled={away}
                          onChange={(e) =>
                            setCode(
                              e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9]/g, '')
                                .slice(0, 5),
                            )
                          }
                          placeholder="B7KQX"
                          aria-label="The party’s code, from its host"
                          maxLength={12}
                          spellCheck={false}
                          autoCapitalize="characters"
                        />
                        {/* Its shortcut presses it only with a code typed; without one, the shortcut goes to the field. */}
                        <button
                          type="submit"
                          className="btn primary"
                          data-action={code.trim() ? 'party-join' : undefined}
                          disabled={!code.trim() || away}
                        >
                          <UserPlus strokeWidth={ICON_STROKE} aria-hidden />
                          Join
                        </button>
                      </span>
                    </span>
                  </form>
                )}
                {more.map(([id, binding, Icon, label, cap, run], i) => (
                  <button key={id} type="button" className="tile small" data-action={id} style={{ ['--i' as string]: i + 2 }} onClick={run}>
                    <span className="tile-icon" aria-hidden>
                      <Icon strokeWidth={ICON_STROKE} />
                    </span>
                    <span className="tile-text">
                      <span className="tile-title">
                        {label}
                        <Hint {...keysOf(binding)} {...hints} />
                      </span>
                      <span className="tile-cap">{cap}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <OnlineSidebar onBoards={onBoards} />
          </div>

          {/* Right: the player themselves, their band member on stage in their look, the nametag over them. */}
          <div className="online-me">
            {/* The player's character, standing over the menu as in a lobby: a light on them, their
              shadow on the floor, and their nametag floating over their head. */}
            {/* While the look is edited they stand on a poster of their own. */}
            {look && (
              <span className="look-poster" aria-hidden>
                <Grooves />
              </span>
            )}
            <span className="lobby-light" aria-hidden />
            <span className="lobby-shadow" aria-hidden />
            <AvatarStand part={look?.part ?? part} avatar={look ? look.look : s.avatar} spin={look?.spin} />
            <button type="button" className="nametag" data-action="party-account" onClick={() => setModal('account')}>
              <span className="nametag-name">
                <span className={`online-dot ${s.status === 'online' ? 'on' : ''}`} aria-hidden />
                <span className="nametag-text">{s.account!.name}</span>
                <Hint {...keysOf('party.signOut')} {...hints} />
              </span>
              <span className="nametag-sub">
                {mod ? `${ROLE_LABEL[s.account!.role].toLowerCase()} · ` : ''}
                {(s.status === 'online' ? (s.info?.name ?? 'soundwave server') : 'reconnecting…').toLowerCase()}
              </span>
            </button>
          </div>
        </div>

        {modal === 'account' && (
          <Dialog
            title="Your account"
            variant="card"
            onClose={() => setModal(null)}
            actions={[
              {
                id: 'party-export',
                label: 'Save my data',
                icon: Download,
                ...keysOf('party.export'),
                bar: false,
                run: () => void saveData(),
              },
            ]}
          >
            {(close) => (
              <div className="pause-card account-card">
                <span className="online-dot on" aria-hidden />
                <h2 className="display">{s.account!.name}</h2>
                <p className="hint">
                  {mod ? `${ROLE_LABEL[s.account!.role]} · ` : ''}
                  {s.status === 'online' ? `Signed in to ${s.info?.name ?? s.server}` : 'Connection lost, trying again…'}
                </p>
                <form
                  className="rename-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setRenameNote(null);
                    void online.rename(newName.trim()).then(
                      () => setRenameNote('Your name here is changed.'),
                      (err: Error) => setRenameNote(err.message),
                    );
                  }}
                >
                  <label className="meta-field">
                    <span className="dim">Your name on {s.info?.name ?? 'this server'}</span>
                    <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={24} spellCheck={false} />
                  </label>
                  <button type="submit" className="btn small" disabled={newName.trim().length < 2 || newName.trim() === s.account!.name}>
                    <Pencil strokeWidth={ICON_STROKE} aria-hidden />
                    Rename
                  </button>
                </form>
                {renameNote && <p className="hint">{renameNote}</p>}
                <button type="button" className="btn wide" data-action="party-export" data-autofocus onClick={() => void saveData()}>
                  <Download strokeWidth={ICON_STROKE} aria-hidden />
                  Save my data
                  <Hint {...keysOf('party.export')} {...hints} />
                </button>
                <button type="button" className="btn wide" data-sfx="back" onClick={() => online.signOut()}>
                  <LogOut strokeWidth={ICON_STROKE} aria-hidden />
                  Sign out
                </button>
                <button type="button" className="btn wide quiet" data-sfx="back" onClick={() => setModal('forget')}>
                  Forget this server
                </button>
                {/* Held, not pressed: a second press of the button above it can never delete the account. */}
                {s.account!.role !== 'owner' && (
                  <HoldButton
                    label="Delete my account"
                    hint={hints.mode === 'keyboard' ? `Hold ${keyName('Enter')} · with all my scores` : 'Hold · with all my scores'}
                    tone="danger"
                    autoFocus={false}
                    glyphStyle={hints.style}
                    onComplete={deleteAccount}
                  />
                )}
                <button type="button" className="btn primary wide" onClick={close}>
                  Done
                </button>
              </div>
            )}
          </Dialog>
        )}
        {modal === 'forget' && (
          <Dialog title="Forget this server" variant="card" closeLabel="Keep it" onClose={() => setModal('account')}>
            {(close) => (
              <div className="pause-card">
                <h2 className="display">Forget this server?</h2>
                <p className="hint">
                  You are signed out and the game no longer knows {s.info?.name ?? s.server}. Your account and scores stay on it; to come
                  back you need its address or an invite again.
                </p>
                <button type="button" className="btn wide" data-autofocus data-sfx="back" onClick={close}>
                  Keep it
                </button>
                <button type="button" className="btn primary wide danger" onClick={() => online.forget()}>
                  Forget it
                </button>
              </div>
            )}
          </Dialog>
        )}
        {modal === 'invite' && (
          <Dialog title="Invite friends" variant="card" className="wide-card" onClose={() => setModal(null)}>
            {(close) => (
              <div className="window-body">
                <InvitePanel mod={mod} />
                <button type="button" className="btn primary wide" onClick={close}>
                  Done
                </button>
              </div>
            )}
          </Dialog>
        )}
      </div>
    </>
  );
}
