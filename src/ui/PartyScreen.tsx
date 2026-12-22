/**
 * Playing together on a Soundwave server (docs/specs/online-play.md): connecting and signing in,
 * starting or joining a party, and the party itself, which goes through three stages:
 * - the room: a party is just its players at first, and the host picks what to play (a mode);
 * - the mode's lobby: the set, the mode's options, each player's part, difficulty and ready tick,
 *   and the board while a song plays without you;
 * - the shared results after each song.
 *
 * The connection itself lives in src/net/client.ts; starting a song needs the host's charts, which
 * App makes (onStartSong). A song a player lacks comes to them by itself (src/net/partySongs.ts).
 */
import {
  ArrowLeft,
  Check,
  CloudDownload,
  CloudUpload,
  Copy,
  Crosshair,
  Disc3,
  Pause,
  Scissors,
  Crown,
  Download,
  Link as LinkIcon,
  LoaderCircle,
  ShieldCheck,
  UserRound,
  Gauge,
  ListMusic,
  Lock,
  LockOpen,
  LogIn,
  LogOut,
  MessageCircle,
  Megaphone,
  RefreshCw,
  SkipForward,
  Swords,
  Trophy,
  Undo2,
  UserMinus,
  UserPlus,
  Users,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DIFFICULTIES, PARTS, type Difficulty, type Part } from '../chart/types';
import type { Results } from '../game/GameSession';
import { isCalibrated, type Settings } from '../game/settings';
import { TAB_EVENT } from '../input/menuNav';
import { formatTime, type Pick } from '../game/setlist';
import { keysOf } from '../input/bindings';
import { PadGlyph } from '../input/glyphs';
import { confirmInput } from '../input/pads';
import { online, parseInvite, partyInvite, type OnlineState } from '../net/client';
import { identity, identitySupported } from '../net/identity';
import { partySongs, type Transfer } from '../net/partySongs';
import {
  PARTY_MAX,
  PARTY_MODES,
  picksPerPlayer,
  type BoardLine,
  type Member,
  type PartyMode,
  type PartyState,
  type ResultLine,
  type SetSong,
  type ShowdownOptions,
  type SongResults,
} from '../net/protocol';
import type { SongMeta } from '../storage/db';
import { Hint, keyName, useActions, useHints, type Action } from './actions';
import { Calibration } from './Calibration';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import { playShowdownSfx } from '../audio/showdownSfx';
import { HoldButton } from './HoldButton';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_ICON, PART_LABEL, Pips, Stars } from './icons';
import { Figure, Grooves, SceneGround } from './MatchArt';
import { PartyNews, Podium, Seat, useSeats, type Place } from './PartyArt';
import { copyLink } from './ServerAdmin';
import { useSlide } from './useSlide';
import { useStageCovered } from './useStageCovered';
import { KnownServers, takeWayIn, WayInField, WayPoster, WaySteps } from './WayIn';

interface Props {
  /** The player's library, by song id. */
  library: Map<string, SongMeta>;
  /** Songs the player can play (analysed, with notes): the host can only start these. */
  playable: (id: string) => boolean;
  /** The player's own setlist: the host's is the party's set. */
  setlist: SongMeta[];
  pick: Pick;
  onPick(p: Pick): void;
  /** The host starts song `index` of the set: App makes everyone's charts and sends them. */
  onStartSong(index: number): void;
  settings: Settings;
  onBack(): void;
  /** The host picks the party's songs in their library (their setlist is the party's set). */
  onPickSongs(): void;
  /** Changes settings (the audio offset, calibrated from the lobby). */
  onSettings(patch: Partial<Settings>): void;
  /** Signed in and in no party (just signed in, or left one): the main menu's Online tab takes over. */
  onLeft(): void;
  /** Goes to a friend's party on a server, from its invite (see OnlinePanel). */
  onPartyInvite(server: string, code: string): void;
  /** The player's own last song in this party, for the stats between a Showdown's songs. */
  lastRun?: LastRun;
  /** The parts a song has (in the player's library), for picking one for the next song. */
  partsOf(songId: string): Part[];
}

const useOnline = () => useSyncExternalStore(online.subscribe, online.snapshot);

/** Seconds a lobby counts down once everyone is ready before the next song starts by itself. */
const AUTO_START_S = 5;

/** Whole seconds left of a countdown of `seconds` that runs while `on` (from when it turned on), or null when off. */
function useCountdown(on: boolean, seconds: number): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return setLeft(null);
    const end = performance.now() + seconds * 1000;
    const tick = () => setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [on, seconds]);
  return left;
}
type Hints = ReturnType<typeof useHints>;

/** Each mode as the room offers it: what it is in a sentence, and who it is for. */
export const MODES: Record<
  PartyMode,
  { label: string; icon: LucideIcon; cap: string; who: string; binding: string; steps: [string, string][] }
> = {
  versus: {
    label: 'Versus',
    icon: Trophy,
    cap: 'Everyone plays the set on the part they like. The best score takes each song, and the set.',
    who: `2 to ${PARTY_MAX} players`,
    binding: 'party.versus',
    steps: [
      ['Pick your part', 'Any part, any difficulty: everyone plays at the same moment.'],
      ['Play the set', 'Scores show live beside the highway.'],
      ['Top the board', 'The best score takes each song, and the set.'],
    ],
  },
  showdown: {
    label: 'Showdown',
    icon: Swords,
    cap: 'The lowest go out after each song, and your overdrive strikes the player just above you.',
    who: 'Best with 3 or more',
    binding: 'party.showdown',
    steps: [
      ['Stay above the cut', 'After each song the lowest scores go out.'],
      ['Strike the player above', 'Your overdrive boosts you, hazes their highway and halves their multiplier.'],
      ['Be the last one in', 'The final leaves one winner.'],
    ],
  },
};

/**
 * Back leaves the screen; the party (and the sign-in) stay until left on purpose. Each part of the
 * screen declares its own actions, Back included: a second declaration from the screen around it
 * would cover the part's, or be covered by it, depending on which mounted last.
 */
const backAction = (run: () => void): Action => ({ id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', run });

export function PartyScreen(props: Props) {
  const s = useOnline();
  const { settings, onBack } = props;
  // A stored sign-in connects by itself; until it has, the screen says so.
  useEffect(() => online.resume(), []);

  const party = s.account ? s.party : null;
  let title = 'Play together';
  let sub: string = s.info?.name ?? 'On a Soundwave server';
  let body: React.ReactNode;
  /** On the way in the poster carries the title. */
  const wayIn = s.status === 'off' || s.status === 'signed-out' || !s.account;
  if (s.status === 'off' || s.status === 'signed-out' || !s.account) {
    body =
      s.status === 'connecting' || (s.status === 'reconnecting' && !s.account) ? (
        <Waiting s={s} onBack={onBack} />
      ) : (
        <Connect s={s} settings={settings} onBack={onBack} onPartyInvite={props.onPartyInvite} />
      );
  } else if (!party) body = <NoParty onLeft={props.onLeft} />;
  else {
    title = party.mode ? MODES[party.mode].label : 'Your party';
    const n = party.members.length;
    sub = `Party ${party.code} · ${n} ${n === 1 ? 'player' : 'players'}${s.info ? ` · ${s.info.name}` : ''}`;
    body = <InParty {...props} s={s} party={party} />;
  }

  if (party?.showdown && party.phase === 'results')
    return (
      <div className="page party sd-between">
        {s.error && (
          <p className="party-error" role="alert">
            {s.error}
            <button type="button" className="btn small" onClick={() => online.clearError()}>
              OK
            </button>
          </p>
        )}
        {body}
      </div>
    );

  // A Versus song's results stand on a bright ground of their own, in the song's colours.
  const podium = party?.phase === 'results' && party.members.some((m) => m.id === s.account?.id);
  if (podium) return <PodiumPage song={props.library.get(party.set[party.songIndex]?.id) ?? party.set[party.songIndex]}>{body}</PodiumPage>;

  return (
    <div className={`page party ${wayIn ? 'way-page' : party ? '' : 'centered'}`}>
      <header className="page-head">
        <h1 className="page-title">{title}</h1>
        <p className="head-count">
          {wayIn ? '' : sub}
          {s.status === 'reconnecting' && s.account && (
            <span className="warn">
              {' · '}
              <WifiOff strokeWidth={ICON_STROKE} aria-hidden />
              Connection lost, trying again…
            </span>
          )}
        </p>
      </header>
      {s.error && (
        <p className="party-error" role="alert">
          {s.error}
          <button type="button" className="btn small" onClick={() => online.clearError()}>
            OK
          </button>
        </p>
      )}
      {body}
    </div>
  );
}

function PodiumPage({ song, children }: { song?: { cover?: Blob; title: string }; children: React.ReactNode }) {
  const s = useOnline();
  // A press shows the whole result at once.
  const [skipped, setSkipped] = useState(false);
  useStageCovered();
  return (
    <>
      <SceneGround song={song} />
      <div className="page party results podium-page" data-skipped={skipped || undefined} onPointerDown={() => setSkipped(true)}>
        {s.error && (
          <p className="party-error" role="alert">
            {s.error}
            <button type="button" className="btn small" onClick={() => online.clearError()}>
              OK
            </button>
          </p>
        )}
        {children}
      </div>
    </>
  );
}

function Waiting({ s, onBack }: { s: OnlineState; onBack(): void }) {
  useActions([backAction(onBack)]);
  const host = s.server?.replace(/^https?:\/\//, '');
  return (
    <WayPoster who="duo" title={s.info?.name ?? host ?? 'Play together'} side={<WaySteps at={2} />}>
      <p className="connect-wait" role="status">
        <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
        Connecting to {host}…
      </p>
      {/* The server stays among the ones the player has been on, so this can be taken back with a press. */}
      <button type="button" className="btn way-back" onClick={() => online.forget()}>
        Use another server
      </button>
    </WayPoster>
  );
}

/* Connecting and signing in --------------------------------------------------------------- */

function Connect({
  s,
  onBack,
  onPartyInvite,
}: {
  s: OnlineState;
  settings: Settings;
  onBack(): void;
  onPartyInvite(server: string, code: string): void;
}) {
  useActions([backAction(onBack)]);
  const me = useSyncExternalStore(identity.subscribe, identity.snapshot);
  const [address, setAddress] = useState(s.server?.replace(/^https?:\/\//, '') ?? '');
  const [name, setName] = useState(me?.name ?? '');
  const [serverPassword, setServerPassword] = useState('');
  /** The invite field: filled in from an invite link the game was opened with, or typed. */
  const [code, setCode] = useState(s.invite ?? '');
  /** The invite field is open: the player has one, on a server that does not ask for it. */
  const [hasCode, setHasCode] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'connect' | 'account' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The player chose to type another address while one is known. */
  const [changing, setChanging] = useState(false);
  /**
   * Where signing in is at: the identity being tried on the server, waiting for a player who signed
   * out to sign in again, or making an account for the identity.
   */
  const [step, setStep] = useState<'checking' | 'out' | 'join'>('checking');
  /** This browser cannot sign with Ed25519 (from before 2023): no signing in at all. */
  const [unsupported, setUnsupported] = useState(false);
  const info = changing ? null : s.info;

  const run = async (what: 'connect' | 'account', task: () => Promise<unknown>) => {
    setBusy(what);
    setProblem(null);
    try {
      await task();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => void identitySupported().then((ok) => setUnsupported(!ok)), []);
  // A store that cannot be read says so where the identity is tried, below.
  useEffect(() => void identity.load().catch(() => {}), []);
  useEffect(() => {
    if (me?.name && !name) setName(me.name);
  }, [me?.name, name]);
  // The server is asked what it is once it is known (a stored address, or an invite link opened).
  useEffect(() => {
    if (s.server && !s.info) void run('connect', () => online.choose(s.server!));
  }, [s.server, s.info]);
  // An invite link opened elsewhere (a click, the web game's address) lands here ready to join.
  useEffect(() => {
    if (!s.invite) return;
    setCode(s.invite);
    setChanging(false);
    if (s.server) setAddress(s.server.replace(/^https?:\/\//, ''));
  }, [s.invite, s.server]);
  // With the server known, the identity is tried there first: an account it has signs in at once,
  // unless the player signed out, who signs in again with a press.
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!info || unsupported || tried.current === s.server) return;
    tried.current = s.server;
    setStep('checking');
    void (async () => {
      try {
        if (!(await identity.load())) setStep('join');
        else if (s.signedOut) setStep('out');
        else if (!(await online.signInWithIdentity())) setStep('join');
      } catch (e) {
        setProblem((e as Error).message);
        setStep('join');
      }
    })();
  }, [info, s.server, s.signedOut, unsupported]);

  const connect = (to = address) =>
    run('connect', async () => {
      if (!to.trim()) throw new Error('Type or paste the server’s address first.');
      await takeWayIn(to, onPartyInvite);
      setChanging(false);
    });

  const mode = info?.mode;
  /** A code typed or pasted (a whole link works too), else the invite a link brought. */
  const invite = (code.trim() && (parseInvite(code)?.invite ?? code.trim())) || s.invite || undefined;
  const join = () => {
    // What is missing is said, with the field it goes in, rather than a button that does nothing.
    const [missing, field]: [string, React.RefObject<HTMLInputElement | null>] | [null, null] =
      name.trim().length < 2
        ? ['Pick a name of at least 2 letters. The other players see it.', nameField]
        : needsCode
          ? ['This server lets people in with an invite. Paste the link or code someone on it sent you.', codeField]
          : mode === 'password' && !invite && !serverPassword
            ? ['Type the server’s password. Whoever runs the server has it.', passwordField]
            : [null, null];
    if (missing) {
      setProblem(missing);
      return field.current?.focus();
    }
    return run('account', () =>
      online.join({ name: name.trim(), ...(invite ? { invite } : mode === 'password' ? { serverPassword } : {}) }),
    );
  };
  /** Signs in again after signing out; an identity with no account here (deleted, say) goes on to join. */
  const signInAgain = () =>
    run('account', async () => {
      if (!(await online.signInWithIdentity())) setStep('join');
    });
  const needsCode = mode === 'invite' && !invite;

  const problemLine = problem && (
    <p className="way-problem" role="alert">
      {problem}
    </p>
  );
  const keeps = (
    <p className="way-note">
      A server keeps your name, a public key that only recognises you, and what its features need. You can save all of it, or delete your
      account, at any time.
    </p>
  );

  if (unsupported)
    return (
      <WayPoster
        who="lead"
        title="Update your browser"
        lead="Playing online signs you in with a key this browser cannot make: it is from before 2023. Update it, or use the Soundwave app."
        side={<WaySteps at={1} />}
      >
        {null}
      </WayPoster>
    );

  if (!info)
    return (
      <WayPoster
        who="duo"
        title="Join a server"
        lead="Join the server your friends are on. They send you its address or an invite."
        side={<WaySteps at={1} />}
      >
        <form
          className="way-form"
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <WayInField value={address} onChange={(v) => (setAddress(v), setProblem(null))}>
            <button type="submit" className="btn way-go" disabled={!!busy}>
              {busy === 'connect' ? (
                <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
              ) : (
                <LogIn strokeWidth={ICON_STROKE} aria-hidden />
              )}
              {busy === 'connect' ? 'Connecting…' : 'Connect'}
            </button>
          </WayInField>
          <KnownServers busy={!!busy} onPick={(server) => (setAddress(server), void connect(server))} />
          {changing && (
            <button type="button" className="btn way-back" onClick={() => setChanging(false)}>
              Back to {s.info?.name ?? 'the server I had'}
            </button>
          )}
        </form>
        {problemLine}
      </WayPoster>
    );

  const other = (
    <button type="button" className="btn" onClick={() => setChanging(true)}>
      Use another server
    </button>
  );
  const about = [info.description, `${info.online} online now`].filter(Boolean).join(' · ');
  /** An invite that came with a link: said in a line, not shown as a code to puzzle over. */
  const invited = !!s.invite && code.trim() === s.invite;

  if (step === 'checking')
    return (
      <WayPoster who="vocals" title={info.name} lead={about} side={<WaySteps at={2} />}>
        <p className="connect-wait" role="status">
          <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
          Signing you in…
        </p>
      </WayPoster>
    );

  if (step === 'out')
    return (
      <WayPoster who="vocals" title="Welcome back" lead={`You signed out of ${info.name}. ${about}`} side={<WaySteps at={2} />}>
        <form
          className="way-form"
          onSubmit={(e) => {
            e.preventDefault();
            void signInAgain();
          }}
        >
          <div className="way-buttons">
            <button type="submit" className="btn way-go" data-autofocus disabled={!!busy}>
              {busy === 'account' ? (
                <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
              ) : (
                <LogIn strokeWidth={ICON_STROKE} aria-hidden />
              )}
              {busy === 'account' ? 'Signing in…' : 'Sign in'}
            </button>
            {other}
          </div>
          <p className="way-read">This device signs you in. There is no password to remember.</p>
        </form>
        {problemLine}
      </WayPoster>
    );

  return (
    <WayPoster
      who="vocals"
      title={`Join ${info.name}`}
      lead={about}
      side={
        <>
          <WaySteps at={2} />
          <p className="way-note">
            <b>Played here before on another device?</b> Bring your sign-in over with a backup, under Settings, Online. Lost it? An admin of
            the server can send you a recovery link.
          </p>
          {keeps}
        </>
      }
    >
      <form
        className="way-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void join();
        }}
      >
        <label className="way-field">
          <span className="way-label">Your name</span>
          <span className="way-input" data-ring-box>
            <UserRound strokeWidth={ICON_STROKE} aria-hidden />
            <input
              ref={nameField}
              value={name}
              onChange={(e) => (setName(e.target.value), setProblem(null))}
              maxLength={24}
              placeholder="What the others see"
              autoComplete="nickname"
              spellCheck={false}
              data-autofocus
            />
          </span>
        </label>
        {mode === 'password' && !invite && (
          <label className="way-field">
            <span className="way-label">The server’s password</span>
            <span className="way-input" data-ring-box>
              <ShieldCheck strokeWidth={ICON_STROKE} aria-hidden />
              <input
                ref={passwordField}
                type="password"
                value={serverPassword}
                placeholder="From whoever runs it"
                onChange={(e) => (setServerPassword(e.target.value), setProblem(null))}
              />
            </span>
          </label>
        )}
        {invited ? (
          <p className="way-read">
            <Check strokeWidth={ICON_STROKE} aria-hidden /> Your invite is in. It lets you onto the server.
          </p>
        ) : mode === 'invite' || hasCode ? (
          <label className="way-field">
            <span className="way-label">Invite link or code</span>
            <span className="way-input" data-ring-box>
              <LinkIcon strokeWidth={ICON_STROKE} aria-hidden />
              <input
                ref={codeField}
                value={code}
                placeholder="Paste what you were sent"
                autoFocus={hasCode}
                spellCheck={false}
                onChange={(e) => (setCode(e.target.value), setProblem(null))}
              />
            </span>
            <span className="way-read">Setting up this server yourself? Its set-up code goes here.</span>
          </label>
        ) : null}
        <div className="way-buttons">
          <button type="submit" className="btn way-go" disabled={!!busy}>
            {busy === 'account' ? (
              <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
            ) : (
              <LogIn strokeWidth={ICON_STROKE} aria-hidden />
            )}
            {busy === 'account' ? 'One moment…' : 'Join'}
          </button>
          {!invited && !hasCode && mode !== 'invite' && (
            <button type="button" className="btn" onClick={() => setHasCode(true)}>
              I have an invite or set-up code
            </button>
          )}
          {other}
        </div>
      </form>
      {problemLine}
    </WayPoster>
  );
}

/* Signed in, in no party ------------------------------------------------------------------- */

/** Signed in, in no party: the Online tab is where parties start, so the screen hands over to it. */
function NoParty({ onLeft }: { onLeft(): void }) {
  useEffect(() => onLeft(), [onLeft]);
  return null;
}

/* In a party ------------------------------------------------------------------------------ */

type PartyProps = Props & { s: OnlineState; party: PartyState };

/** Whichever stage the party is at, and the player's choices and songs, reported as they change. */
function InParty(props: PartyProps) {
  const { party, s, library, pick, settings } = props;
  const me = party.members.find((m) => m.id === s.account!.id);
  const calibrated = isCalibrated(settings);
  const have = useMemo(() => party.set.filter((song) => library.has(song.id)).map((song) => song.id), [party.set, library]);
  const haveKey = have.join(',');

  // On joining, the player's own part and difficulty go to the party; the songs they have follow the set.
  const sentFor = useRef<string | null>(null);
  useEffect(() => {
    if (!me) return;
    const key = `${party.code}|${haveKey}|${calibrated}`;
    if (sentFor.current === key) return;
    const first = !sentFor.current?.startsWith(`${party.code}|`);
    sentFor.current = key;
    online.ready(first ? pick.part : me.part, first ? pick.difficulty : me.difficulty, first ? false : me.ready, have, calibrated);
  }, [party.code, haveKey, me, pick, have, calibrated]);

  usePartySounds(party, s.account!.id);

  if (!me) return null;
  if (party.phase === 'results')
    return party.showdown ? <ShowdownBetween key={party.songIndex} {...props} me={me} have={have} /> : <PartyResults {...props} me={me} />;
  if (!party.mode) return <PartyRoom {...props} me={me} />;
  return <ModeLobby {...props} me={me} have={have} />;
}

/**
 * The party's comings and goings, heard: a chime when someone joins or leaves, a pop when someone
 * gets ready (in a mode's lobby). Nothing on the first look at a party, and nothing for this player's
 * own joining: they know.
 */
function usePartySounds(party: PartyState, me: string) {
  const seen = useRef<{ code: string; ids: Set<string>; ready: Set<string> } | null>(null);
  useEffect(() => {
    const ids = new Set(party.members.map((m) => m.id));
    const ready = new Set(party.members.filter((m) => m.ready).map((m) => m.id));
    const before = seen.current;
    seen.current = { code: party.code, ids, ready };
    if (!before || before.code !== party.code || party.phase !== 'lobby') return;
    if ([...ids].some((id) => !before.ids.has(id) && id !== me)) playShowdownSfx('join');
    else if ([...before.ids].some((id) => !ids.has(id))) playShowdownSfx('leave');
    else if (party.mode && [...ready].some((id) => !before.ready.has(id))) playShowdownSfx('ready');
    else if (party.mode && [...before.ready].some((id) => ids.has(id) && !ready.has(id))) playShowdownSfx('unready');
  }, [party, me]);
}

/** Copies a line that brings a friend to the party: they paste it on their Online tab. */
const copyPartyInvite = (server: string, code: string) =>
  void copyLink(partyInvite(server, code), 'The invite', 'Invite copied. Your friend pastes it on the Online tab.');
const copyAction = (server: string, code: string): Action => ({
  id: 'party-copy',
  label: 'Copy invite',
  icon: Copy,
  ...keysOf('party.copy'),
  bar: false,
  run: () => copyPartyInvite(server, code),
});

/**
 * The party's code, to invite friends with; the host's switch that keeps it off Discord; and, in the
 * desktop app, each player's own switch for showing it on their Discord status (which Discord's
 * Join, Ask to Join and chat invites need).
 */
function PartyCode({
  party,
  host,
  settings,
  hints,
  onCopy,
  onDiscord,
}: {
  party: PartyState;
  host: boolean;
  settings: Settings;
  hints: Hints;
  onCopy(): void;
  onDiscord(): void;
}) {
  const toggle = () => online.setPrivate(!party.private);
  const desktop = '__TAURI_INTERNALS__' in window;
  return (
    <section className="party-code" aria-label="Party code">
      <span className="label">Party code</span>
      <span className="display party-code-text">{party.code}</span>
      <span className="dim">
        Friends on this server type it on their Online tab. For anyone else, copy an invite: it brings them to the server too.
        {party.private ? ' Private: never offered on Discord.' : settings.discordJoin ? ' Discord friends can join from your status.' : ''}
      </span>
      <button type="button" className="btn small primary party-copy" data-action="party-copy" onClick={onCopy}>
        <Hint {...keysOf('party.copy')} {...hints} />
        <Copy strokeWidth={ICON_STROKE} aria-hidden />
        Copy invite
      </button>
      {host && (
        <button type="button" className="btn small party-private" data-action="party-private" onClick={toggle}>
          <Hint {...keysOf('party.private')} {...hints} />
          {party.private ? <Lock strokeWidth={ICON_STROKE} aria-hidden /> : <LockOpen strokeWidth={ICON_STROKE} aria-hidden />}
          {party.private ? 'Private' : 'Open to friends'}
        </button>
      )}
      {desktop && !party.private && (
        <button
          type="button"
          className={`btn small party-discord ${settings.discordJoin ? 'is-on' : ''}`}
          data-action="party-discord"
          aria-pressed={settings.discordJoin}
          onClick={onDiscord}
        >
          <Hint {...keysOf('party.discord')} {...hints} />
          <MessageCircle strokeWidth={ICON_STROKE} aria-hidden />
          {settings.discordJoin ? 'On Discord: friends can join' : 'Let Discord friends join'}
        </button>
      )}
    </section>
  );
}

/**
 * The players as cards, each in their look's colours with their part, difficulty and ready state;
 * the host can remove one. While there is room, a last card says how friends join.
 */
function Players({
  party,
  me,
  host,
  showReady,
  hints,
  onCopy,
}: {
  party: PartyState;
  me: Member;
  host: boolean;
  showReady: boolean;
  hints: Hints;
  onCopy(): void;
}) {
  const ready = party.members.filter((m) => m.ready).length;
  const n = party.members.length;
  /** The player the host asked to remove, waiting for them to say yes. */
  const [removing, setRemoving] = useState<Member | null>(null);
  const seats = useSeats(party.members.map((m) => m.id));
  return (
    <section className="party-players" aria-label="Players">
      <h2 className="label">
        <Users strokeWidth={ICON_STROKE} aria-hidden /> Players · {n}
        {showReady && (
          <span className={`label-note ${ready === n ? 'all-ready' : ''}`} aria-live="polite">
            {ready === n ? 'Everyone is ready' : `${ready} of ${n} ready`}
          </span>
        )}
      </h2>
      <PartyNews party={party} me={me.id} />
      <ul className={`seats ${n > 3 ? 'full' : ''} ${n > 5 ? 'many' : ''}`} ref={seats.ref}>
        {party.members.map((m, i) => (
          <PlayerSeat
            key={m.id}
            m={m}
            i={i}
            host={m.id === party.host}
            me={m.id === me.id}
            setSize={party.set.length}
            showReady={showReady}
            landed={seats.landed(m.id)}
            onRemove={host && m.id !== me.id ? () => setRemoving(m) : undefined}
          />
        ))}
        {n < PARTY_MAX && (
          <li className="seat-free" data-seat="free">
            <UserPlus strokeWidth={ICON_STROKE} aria-hidden />
            <span className="player-name">Room for {PARTY_MAX - n} more</span>
            <span className="player-pick">
              Friends join with <span className="party-code-chip">{party.code}</span>
            </span>
            {/* The room has this button beside the code; in a mode's lobby it stands here. */}
            {showReady && (
              <button type="button" className="btn small party-copy" data-action="party-copy" onClick={onCopy}>
                <Hint {...keysOf('party.copy')} {...hints} />
                <Copy strokeWidth={ICON_STROKE} aria-hidden />
                Copy invite
              </button>
            )}
          </li>
        )}
      </ul>
      {removing && (
        <Dialog title="Remove a player" variant="card" closeLabel="Keep them" onClose={() => setRemoving(null)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Remove {removing.name}?</h2>
              <p className="hint">They leave the party at once. They can join again with its code.</p>
              <button type="button" className="btn wide" data-autofocus data-sfx="back" onClick={close}>
                Keep them
              </button>
              <button
                type="button"
                className="btn primary wide danger"
                onClick={() => {
                  online.kick(removing.id);
                  close();
                }}
              >
                Remove
              </button>
            </div>
          )}
        </Dialog>
      )}
    </section>
  );
}

function PlayerSeat({
  m,
  i,
  host,
  me,
  setSize,
  showReady,
  landed,
  onRemove,
}: {
  m: Member;
  i: number;
  host: boolean;
  me: boolean;
  setSize: number;
  showReady: boolean;
  /** They joined while this screen was open. */
  landed: boolean;
  /** The host removes this player from the party (absent for the host's own card, and for everyone else). */
  onRemove?: () => void;
}) {
  const missing = setSize - m.have.length;
  const notes = [
    !m.connected ? 'Reconnecting…' : '',
    missing > 0 && setSize > 0 ? `Missing ${missing} ${missing === 1 ? 'song' : 'songs'}` : '',
    m.calibrated ? '' : 'Not calibrated',
  ].filter(Boolean);
  // In a lobby a seat lights up when its player is ready; in the room, where nobody gets ready, yours is lit.
  return (
    <Seat id={m.id} i={i} part={m.part} look={m.avatar} lit={showReady ? m.ready : me} landed={landed} gone={!m.connected}>
      <span className="tile-text">
        <span className="tile-title player-name">
          <span className="player-name-text">{m.name}</span>
          {host && <Crown strokeWidth={ICON_STROKE} aria-label="Host" />}
          {me && <span className="player-you">You</span>}
        </span>
        <span className="player-pick">
          {PART_LABEL[m.part]} <Pips difficulty={m.difficulty} /> <span className="sr-only">{DIFFICULTY_LABEL[m.difficulty]}</span>
        </span>
        {notes.length > 0 && <span className="player-notes">{notes.join(' · ')}</span>}
      </span>
      {showReady && (
        <span className={`seat-ready ${m.ready ? 'on' : ''}`}>
          <Check strokeWidth={ICON_STROKE} aria-hidden />
          {m.ready ? 'Ready' : <span className="sr-only">Not ready</span>}
        </span>
      )}
      {onRemove && (
        <button type="button" className="icon-btn party-remove" aria-label={`Remove ${m.name} from the party`} onClick={onRemove}>
          <UserMinus strokeWidth={ICON_STROKE} aria-hidden />
        </button>
      )}
    </Seat>
  );
}

/**
 * Leaving the party. The host's leaving ends it for everyone, so they hold it (its key too); everyone
 * else leaves with a press.
 */
function LeaveButton({ host, hints }: { host: boolean; hints: Hints }) {
  const key = keysOf('party.leave').kbd;
  // Quiet, at the bottom: it is the way out, not what the screen is for.
  if (host)
    return (
      <div className="party-end">
        <HoldButton
          label="End the party"
          hint={hints.mode === 'keyboard' && key ? `Hold ${keyName(key)} · for everyone` : 'Hold · for everyone'}
          tone="danger"
          holdKey={key}
          autoFocus={false}
          glyphStyle={hints.style}
          onComplete={() => online.leaveParty()}
        />
      </div>
    );
  return (
    <button type="button" className="btn wide" data-action="party-leave" data-sfx="back" onClick={() => online.leaveParty()}>
      <Hint kbd={key} {...hints} />
      <LogOut strokeWidth={ICON_STROKE} aria-hidden />
      Leave the party
    </button>
  );
}

const leaveAction = (host: boolean): Action[] =>
  // The host ends the party for everyone, so they hold it (LeaveButton); the others leave with a press.
  host
    ? []
    : [
        {
          id: 'party-leave',
          label: 'Leave the party',
          icon: LogOut,
          ...keysOf('party.leave'),
          bar: false,
          sfx: 'back',
          run: () => online.leaveParty(),
        },
      ];

/* The room: just the players, and the host picks a mode ------------------------------------ */

function PartyRoom({ party, s, settings, onBack, onSettings, me }: PartyProps & { me: Member }) {
  const hints = useHints(settings);
  const host = party.host === s.account!.id;
  const hostName = party.members.find((m) => m.id === party.host)?.name ?? 'The host';
  const n = party.members.length;

  useActions([
    backAction(onBack),
    copyAction(s.server!, party.code),
    ...(host
      ? PARTY_MODES.map((m) => ({
          id: `party-mode-${m}`,
          label: MODES[m].label,
          icon: MODES[m].icon,
          ...keysOf(MODES[m].binding),
          bar: false,
          run: () => online.setMode(m),
        }))
      : []),
    ...(host
      ? [
          {
            id: 'party-private',
            label: 'Private',
            icon: Lock,
            ...keysOf('party.private'),
            bar: false,
            run: () => online.setPrivate(!party.private),
          },
        ]
      : []),
    ...('__TAURI_INTERNALS__' in window && !party.private
      ? [
          {
            id: 'party-discord',
            label: 'Discord',
            icon: MessageCircle,
            ...keysOf('party.discord'),
            bar: false,
            run: () => onSettings({ discordJoin: !settings.discordJoin }),
          },
        ]
      : []),
    ...leaveAction(host),
  ]);

  /** A word under a mode for this party as it is: who would sit out, or what it needs. */
  const fit = (m: PartyMode) => (m === 'showdown' && n < 3 ? 'Works with 2, better with more' : n < 2 ? 'Waiting for friends to join' : '');

  return (
    <div className="lobby-body party-room">
      <div className="party-main">
        <Players party={party} me={me} host={host} showReady={false} hints={hints} onCopy={() => copyPartyInvite(s.server!, party.code)} />
        <h2 className="label">{host ? 'Pick what to play' : `${hostName} picks what to play`}</h2>
        <div className="mode-tiles" role="list" data-nav-group="modes">
          {PARTY_MODES.map((m, i) => {
            const { label, icon: Icon, cap, who, binding } = MODES[m];
            const note = fit(m);
            return (
              <button
                key={m}
                type="button"
                role="listitem"
                className="tile mode-tile"
                data-mode={m}
                data-action={`party-mode-${m}`}
                data-autofocus={i === 0 && host ? true : undefined}
                style={{ ['--i' as string]: i }}
                disabled={!host}
                onClick={() => online.setMode(m)}
              >
                <span className="mode-art" aria-hidden>
                  <Grooves />
                  <Figure who={m === 'showdown' ? 'band' : 'duo'} />
                  <Icon strokeWidth={ICON_STROKE} />
                </span>
                <span className="tile-text">
                  <span className="tile-title">
                    {label}
                    {host && <Hint {...keysOf(binding)} {...hints} />}
                  </span>
                  <span className="tile-cap">{cap}</span>
                  {/* How it plays, in three steps. */}
                  <span className="mode-steps">
                    {MODES[m].steps.map(([head, text], k) => (
                      <span key={head} className="mode-step">
                        <span className="hero-num">{k + 1}</span>
                        <span>
                          <span className="mode-step-head">{head}</span>
                          <span className="mode-step-text">{text}</span>
                        </span>
                      </span>
                    ))}
                  </span>
                  <span className="tile-meta">{who}</span>
                  {note && <span className="tile-meta warn">{note}</span>}
                </span>
              </button>
            );
          })}
        </div>
        {!host && <p className="hint">You choose your own part and difficulty once the mode is picked.</p>}
      </div>

      <section className="ready-panel" data-nav-group="ready" aria-label="The party">
        <PartyCode
          party={party}
          host={host}
          settings={settings}
          hints={hints}
          onCopy={() => copyPartyInvite(s.server!, party.code)}
          onDiscord={() => onSettings({ discordJoin: !settings.discordJoin })}
        />
        <LeaveButton host={host} hints={hints} />
      </section>
    </div>
  );
}

/* A mode's lobby: the set, its options, and ready up --------------------------------------- */

function ModeLobby({
  library,
  playable,
  setlist,
  onPick,
  onStartSong,
  onPickSongs,
  settings,
  onBack,
  onSettings,
  s,
  party,
  me,
  have,
}: PartyProps & { me: Member; have: string[] }) {
  const hints = useHints(settings);
  const calibrated = isCalibrated(settings);
  const [calibrating, setCalibrating] = useState(false);
  const transfers = useSyncExternalStore(partySongs.subscribe, partySongs.transfers);
  const held = useSyncExternalStore(partySongs.subscribe, partySongs.songs);
  const pad = hints.mode === 'pad';
  const host = party.host === s.account!.id;
  const sd = party.showdown;
  const mode = party.mode!;
  const nextIndex = party.songIndex + 1 < party.set.length ? party.songIndex + 1 : 0;
  const watching = party.phase === 'playing';
  const serverOn = !!s.info?.partySongs;

  // The host's setlist is the party's set: picked in the library, sent here as it changes. A
  // Showdown on the server's rotation plays that instead. With everyone picking (Versus), each
  // player's setlist gives their picks instead: its first songs, as many as each player puts in.
  const everyone = mode === 'versus' && !!party.everyonePicks;
  const quota = picksPerPlayer(party.members.length);
  const asSet = (x: SongMeta): SetSong => ({ id: x.id, title: x.title, artist: x.artist, duration: x.duration });
  const setKey = setlist.map((x) => x.id).join(',');
  const partyKey = party.set.map((x) => x.id).join(',');
  useEffect(() => {
    if (everyone || !host || sd?.rotation || party.phase !== 'lobby' || setKey === partyKey) return;
    online.setSet(setlist.map(asSet));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyone, host, sd?.rotation, party.phase, setKey, partyKey, setlist]);
  const mine = setlist.slice(0, quota);
  const mineKey = mine.map((x) => x.id).join(',');
  const sentKey = (me.picks ?? []).map((x) => x.id).join(',');
  useEffect(() => {
    if (!everyone || party.phase === 'playing' || mineKey === sentKey) return;
    online.setPicks(mine.map(asSet));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyone, party.phase, mineKey, sentKey]);
  const toggleEveryone = () => online.setEveryonePicks(!everyone);
  /** Who put each song in, with everyone picking. */
  const pickedBy = (id: string) => (everyone ? party.members.find((m) => m.picks?.some((p) => p.id === id))?.name : undefined);

  const choose = (part: Part, difficulty: Difficulty) => {
    onPick({ part, difficulty });
    online.ready(part, difficulty, me.ready, have, calibrated);
  };
  const toggleReady = () => online.ready(me.part, me.difficulty, !me.ready, have, calibrated);
  const locked = sd?.part ?? null;
  const nextPart = () => !locked && choose(PARTS[(PARTS.indexOf(me.part) + 1) % PARTS.length], me.difficulty);
  const nextDifficulty = () => choose(me.part, DIFFICULTIES[(DIFFICULTIES.indexOf(me.difficulty) + 1) % DIFFICULTIES.length]);
  // The host's Showdown switches: each changes one option and keeps the rest.
  const setShowdown = (o: Partial<ShowdownOptions>) => sd && online.setShowdown({ ...sd, ...o });
  const toggleHits = () => setShowdown({ hits: !sd?.hits });
  const toggleOnePart = () => setShowdown({ part: sd?.part ? null : me.part });
  const toggleRotation = () => setShowdown({ rotation: !sd?.rotation });
  const changeMode = () => online.setMode(null);

  const everyoneReady = party.members.every((m) => m.ready || !m.connected);
  const nextSong = party.set[nextIndex];
  const canStart = host && !watching && !!nextSong && playable(nextSong.id);
  // Whether the host has the next song: everyone plays their charts, so without it nothing starts.
  const hostHas =
    !!nextSong && (host ? playable(nextSong.id) : !!party.members.find((m) => m.id === party.host)?.have.includes(nextSong.id));
  const total = formatTime(party.set.reduce((t, x) => t + x.duration, 0));
  // Everyone ready (two or more): the next song counts down and starts by itself; the host can still start it now.
  // Not while the host cannot start it: a count that runs out on nothing says something that is not so.
  const counting = !watching && hostHas && party.members.filter((m) => m.connected).length >= 2 && everyoneReady;
  const left = useCountdown(counting, AUTO_START_S);
  const started = useRef(false);
  // The count is heard: a tick a second, and a go as it runs out.
  useEffect(() => {
    if (left === null) return;
    playShowdownSfx(left === 0 ? 'go' : 'tick');
  }, [left]);
  useEffect(() => {
    if (!counting) started.current = false;
    else if (left === 0 && canStart && !started.current) {
      started.current = true;
      onStartSong(nextIndex);
    }
  }, [counting, left, canStart, nextIndex, onStartSong]);

  useActions([
    backAction(onBack),
    copyAction(s.server!, party.code),
    {
      id: 'party-ready',
      label: me.ready ? 'Not ready' : 'Ready',
      icon: Check,
      ...keysOf('party.ready'),
      bar: false,
      primary: !host,
      run: toggleReady,
    },
    { id: 'party-part', label: 'Next part', icon: PART_ICON[me.part], ...keysOf('party.part'), bar: false, run: nextPart },
    { id: 'party-difficulty', label: 'Next difficulty', icon: Gauge, ...keysOf('party.difficulty'), bar: false, run: nextDifficulty },
    ...(!calibrated
      ? [
          {
            id: 'party-calibrate',
            label: 'Calibrate',
            icon: Gauge,
            ...keysOf('party.calibrate'),
            bar: false,
            run: () => setCalibrating(true),
          },
        ]
      : []),
    ...(everyone && !host
      ? [{ id: 'party-pick-songs', label: 'Pick songs', icon: ListMusic, ...keysOf('party.pickSongs'), bar: false, run: onPickSongs }]
      : []),
    ...(host
      ? [
          ...(sd?.rotation
            ? []
            : [
                {
                  id: 'party-pick-songs',
                  label: 'Pick songs',
                  icon: ListMusic,
                  ...keysOf('party.pickSongs'),
                  bar: false,
                  run: onPickSongs,
                },
              ]),
          ...(mode === 'versus'
            ? [
                {
                  id: 'party-everyone-picks',
                  label: everyone ? 'Host picks' : 'Everyone picks',
                  icon: Users,
                  ...keysOf('party.everyonePicks'),
                  bar: false,
                  run: toggleEveryone,
                },
              ]
            : []),
          { id: 'party-change-mode', label: 'Other mode', icon: Undo2, ...keysOf('party.changeMode'), bar: false, run: changeMode },
          ...(sd
            ? [
                { id: 'party-hits', label: 'Hits', icon: Crosshair, ...keysOf('party.hits'), bar: false, run: toggleHits },
                {
                  id: 'party-one-part',
                  label: 'One part',
                  icon: PART_ICON[me.part],
                  ...keysOf('party.onePart'),
                  bar: false,
                  run: toggleOnePart,
                },
                { id: 'party-rotation', label: 'Rotation', icon: ListMusic, ...keysOf('party.rotation'), bar: false, run: toggleRotation },
              ]
            : []),
        ]
      : []),
    ...(watching
      ? [{ id: 'party-cheer', label: 'Cheer', icon: Megaphone, ...keysOf('party.cheer'), bar: false, run: () => online.cheer() }]
      : []),
    ...leaveAction(host),
  ]);

  const partRow = useSlide<HTMLDivElement>(me.part);
  const diffRow = useSlide<HTMLDivElement>(me.difficulty);

  return (
    <div className={`lobby-body party-lobby ${sd ? 'ringside' : ''}`}>
      <div className="party-main">
        <div className="party-set-head">
          <h2 className="label">
            {sd?.rotation ? 'The server’s rotation' : 'The set'}
            {party.set.length > 0 && (
              <span className="label-note">
                {party.set.length} {party.set.length === 1 ? 'song' : 'songs'}
                {total && ` · ${total}`}
              </span>
            )}
          </h2>
          {(host || everyone) && !sd?.rotation && (
            <button type="button" className="btn small" data-action="party-pick-songs" onClick={onPickSongs}>
              <Hint {...keysOf('party.pickSongs')} {...hints} />
              <ListMusic strokeWidth={ICON_STROKE} aria-hidden />
              {everyone ? `Your picks · ${Math.min(mine.length, quota)} of ${quota}` : 'Pick songs'}
            </button>
          )}
          {host && mode === 'versus' && (
            <button
              type="button"
              className={`btn small ${everyone ? 'is-on' : ''}`}
              data-action="party-everyone-picks"
              aria-pressed={everyone}
              disabled={watching}
              onClick={toggleEveryone}
            >
              <Hint {...keysOf('party.everyonePicks')} {...hints} />
              <Users strokeWidth={ICON_STROKE} aria-hidden />
              {everyone ? 'Everyone picks' : 'You pick all'}
            </button>
          )}
          {host && (
            <button type="button" className="btn small" data-action="party-change-mode" disabled={watching} onClick={changeMode}>
              <Hint {...keysOf('party.changeMode')} {...hints} />
              <Undo2 strokeWidth={ICON_STROKE} aria-hidden />
              Other mode
            </button>
          )}
        </div>
        {party.set.length === 0 ? (
          <div className="set-card party-empty">
            <span className="slot-num" aria-hidden>
              <ListMusic strokeWidth={ICON_STROKE} />
            </span>
            <span className="song-text">
              <span className="song-title">
                {everyone ? 'Everyone picks the songs' : host ? 'No songs yet' : 'The host is picking the songs'}
              </span>
              <span className="song-artist">
                {everyone
                  ? `Each of you puts in ${quota === 1 ? 'one song' : `${quota} songs`}: the first of your setlist. They are played in turn, and players who lack one get it through the server.`
                  : host
                    ? 'Pick up to four from your library. Players who lack one get it from you through the server.'
                    : 'Songs you lack come to you by themselves.'}
              </span>
            </span>
          </div>
        ) : (
          <ol className="set-cards" aria-label="The party’s set">
            {party.set.map((song, i) => (
              <SetCard
                key={song.id}
                song={song}
                i={i}
                party={party}
                mine={library.get(song.id)}
                next={!watching && i === nextIndex}
                serverOn={serverOn}
                transfer={transfers[song.id]}
                held={!!held[song.id]}
                by={pickedBy(song.id)}
              />
            ))}
          </ol>
        )}

        {mode === 'showdown' && sd && (
          <ShowdownOptionsPanel party={party} host={host} me={me} hints={hints} on={{ toggleHits, toggleOnePart, toggleRotation }} />
        )}
        <Players party={party} me={me} host={host} showReady hints={hints} onCopy={() => copyPartyInvite(s.server!, party.code)} />
      </div>
      {sd && <div className="ring-window" aria-hidden />}

      <section className="ready-panel" data-nav-group="ready" aria-label="Your part and difficulty">
        {watching && <PartyBoardPanel s={s} party={party} hints={hints} />}
        <h2 className="label" id="party-part-label">
          Your part
          {!pad && !locked && (
            <span className="label-hints" aria-hidden>
              <Hint kbd={keysOf('party.part').kbd} {...hints} />
            </span>
          )}
        </h2>
        <div className="pick-line">
          {pad && (
            <span className="pick-hint" aria-hidden>
              <PadGlyph input={keysOf('party.part').pad ?? 'b3'} style={hints.style} />
            </span>
          )}
          <div className="part-row slide" ref={partRow} role="radiogroup" aria-labelledby="party-part-label">
            <span className="sel" aria-hidden />
            {PARTS.map((p) => {
              const Icon = PART_ICON[p];
              const on = me.part === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-on={on}
                  className={`choice part ${on ? 'on' : ''}`}
                  disabled={!!locked && p !== locked}
                  onClick={() => choose(p, me.difficulty)}
                >
                  <Icon strokeWidth={ICON_STROKE} aria-hidden />
                  <span>{PART_LABEL[p]}</span>
                </button>
              );
            })}
          </div>
        </div>
        <h2 className="label" id="party-diff-label">
          Difficulty
          {!pad && (
            <span className="label-hints" aria-hidden>
              <Hint kbd={keysOf('party.difficulty').kbd} {...hints} />
            </span>
          )}
        </h2>
        <div className="pick-line">
          {pad && (
            <span className="pick-hint" aria-hidden>
              <PadGlyph input={keysOf('party.difficulty').pad ?? 'b2'} style={hints.style} />
            </span>
          )}
          <div className="diff-row slide" ref={diffRow} role="radiogroup" aria-labelledby="party-diff-label">
            <span className="sel" aria-hidden />
            {DIFFICULTIES.map((d) => {
              const on = me.difficulty === d;
              return (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-on={on}
                  className={`choice diff ${on ? 'on' : ''}`}
                  onClick={() => choose(me.part, d)}
                >
                  <Pips difficulty={d} />
                  <span>{DIFFICULTY_LABEL[d]}</span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="lane-info">
          <span className="dim">
            {locked
              ? `Everyone plays ${PART_LABEL[locked].toLowerCase()} in this Showdown.`
              : 'A song without your part is played on one it has.'}
          </span>
        </p>
        {!calibrated && (
          <p className="hint party-calibrate">
            <span>Your audio offset was never calibrated on this output, and scores are compared here.</span>
            <button type="button" className="btn small" data-action="party-calibrate" onClick={() => setCalibrating(true)}>
              <Hint {...keysOf('party.calibrate')} {...hints} />
              <Gauge strokeWidth={ICON_STROKE} aria-hidden />
              Calibrate
            </button>
          </p>
        )}
        {calibrating && (
          <Calibration
            onDone={(ms) => {
              setCalibrating(false);
              if (ms !== null) onSettings({ offsetMs: ms, calibratedOn: settings.outputDevice });
            }}
          />
        )}

        <button
          type="button"
          className={`btn wide ${me.ready ? 'is-ready' : host ? '' : 'primary'}`}
          data-action="party-ready"
          onClick={toggleReady}
        >
          <Hint {...keysOf('party.ready')} {...hints} />
          <Check strokeWidth={ICON_STROKE} aria-hidden />
          {me.ready ? 'Ready' : 'I’m ready'}
          {me.ready && <span className="btn-note">Press again if you are not</span>}
        </button>

        {counting && left !== null && (
          <p className="party-countdown" role="status" style={{ ['--left' as string]: left / AUTO_START_S }}>
            <span className="party-countdown-num" key={left}>
              {left}
            </span>
            <span className="party-countdown-text">
              Everyone is ready
              <span className="dim">{nextSong ? `${nextSong.title} starts by itself` : 'Starting'}</span>
            </span>
          </p>
        )}
        {host ? (
          <HoldButton
            label={nextSong ? `Start ${nextSong.title}` : 'Start'}
            hint={
              watching
                ? 'A song is playing.'
                : !nextSong
                  ? 'Pick the songs first.'
                  : !playable(nextSong.id)
                    ? 'You need this song, with notes, to start it: everyone plays your charts.'
                    : everyoneReady
                      ? hints.mode === 'keyboard'
                        ? 'Hold Enter to start now'
                        : 'Hold to start now'
                      : 'Not everyone is ready. Hold to start anyway.'
            }
            disabled={!canStart}
            glyph={pad ? <PadGlyph input={confirmInput(hints.style)} style={hints.style} /> : undefined}
            glyphStyle={hints.style}
            onComplete={() => onStartSong(nextIndex)}
          />
        ) : (
          <p className="hint party-wait">
            <Crown strokeWidth={ICON_STROKE} aria-hidden /> {party.members.find((m) => m.id === party.host)?.name ?? 'The host'} starts each
            song{nextSong && !hostHas ? ', and needs this one first.' : everyoneReady ? '.' : ' once everyone is ready.'}
          </p>
        )}
        <LeaveButton host={host} hints={hints} />
      </section>
    </div>
  );
}

/** One song of the set: who has it, and the song on its way to this player (or from the host). */
function SetCard({
  song,
  i,
  party,
  mine,
  next,
  serverOn,
  transfer,
  held,
  by,
}: {
  song: SetSong;
  i: number;
  party: PartyState;
  mine: SongMeta | undefined;
  next: boolean;
  serverOn: boolean;
  transfer: Transfer | undefined;
  /** Downloaded for this party only: it goes when the player leaves, unless they keep it. */
  held: boolean;
  /** With everyone picking: who put it in. */
  by?: string;
}) {
  const done = party.results.some((r) => r.songIndex === i);
  const count = party.members.filter((m) => m.have.includes(song.id)).length;
  let note: React.ReactNode;
  if (transfer?.state === 'getting')
    note = (
      <span className="transfer">
        <CloudDownload strokeWidth={ICON_STROKE} aria-hidden />
        Getting it · {Math.round(transfer.done * 100)}%
        <span className="transfer-bar" style={{ ['--done' as string]: transfer.done }} aria-hidden />
      </span>
    );
  else if (transfer?.state === 'sending')
    note = (
      <span className="transfer">
        <CloudUpload strokeWidth={ICON_STROKE} aria-hidden />
        Sending it to the players who lack it…
      </span>
    );
  else if (transfer?.state === 'failed')
    note = (
      <span className="warn">
        {transfer.message}
        <button type="button" className="btn small" onClick={() => partySongs.retry(song.id)}>
          <RefreshCw strokeWidth={ICON_STROKE} aria-hidden />
          Try again
        </button>
      </span>
    );
  else if (!mine)
    note = (
      <span className="warn">
        {serverOn
          ? 'Not in your library yet: it comes from the host’s game, unless they keep their songs to themselves.'
          : 'Not in your library, and this server does not pass songs on: add it yourself, or you sit it out.'}
      </span>
    );
  else if (held)
    note = (
      <span className="transfer held">
        <CloudDownload strokeWidth={ICON_STROKE} aria-hidden />
        Here for this party
        <button type="button" className="btn small" onClick={() => void partySongs.keep(song.id)}>
          <Download strokeWidth={ICON_STROKE} aria-hidden />
          Keep it
        </button>
      </span>
    );
  else note = count === party.members.length ? 'Everyone has it' : `${count} of ${party.members.length} have it`;
  return (
    <li className={`set-card ${mine ? '' : 'skipped'} ${next ? 'next' : ''}`} style={{ ['--i' as string]: i }}>
      <span className="slot-num" aria-hidden>
        {i + 1}
      </span>
      <Cover blob={mine?.cover} title={song.title} />
      <span className="song-text">
        <span className="song-title">{song.title}</span>
        <span className="song-artist">
          {song.artist}
          {song.duration > 0 && ` · ${formatTime(song.duration)}`}
          {by && ` · picked by ${by}`}
        </span>
        <span className="set-notes">{note}</span>
      </span>
      <span className="set-best">{done ? <span className="dim">Played</span> : next ? <span className="next-tag">Next</span> : null}</span>
    </li>
  );
}

/** The Showdown's options: the host switches them, everyone else sees them. */
function ShowdownOptionsPanel({
  party,
  host,
  me,
  hints,
  on,
}: {
  party: PartyState;
  host: boolean;
  me: Member;
  hints: Hints;
  on: { toggleHits(): void; toggleOnePart(): void; toggleRotation(): void };
}) {
  const sd = party.showdown!;
  const left = party.members.filter((m) => !m.eliminated).length;
  const onePart = sd.part ?? me.part;
  const chips: { id: string; binding: string; icon: LucideIcon; label: string; value: string; run(): void }[] = [
    { id: 'party-hits', binding: 'party.hits', icon: Crosshair, label: 'Hits', value: sd.hits ? 'On' : 'Off', run: on.toggleHits },
    {
      id: 'party-one-part',
      binding: 'party.onePart',
      icon: PART_ICON[onePart],
      label: sd.part ? 'Only part' : 'Parts',
      value: sd.part ? PART_LABEL[onePart] : 'Any',
      run: on.toggleOnePart,
    },
    {
      id: 'party-rotation',
      binding: 'party.rotation',
      icon: ListMusic,
      label: 'Songs',
      value: sd.rotation ? 'Rotation' : 'Host’s',
      run: on.toggleRotation,
    },
  ];
  return (
    <section className="showdown-rules" aria-label="Showdown options">
      <h2 className="label">
        <Swords strokeWidth={ICON_STROKE} aria-hidden /> Showdown
        {party.songIndex >= 0 && (
          <span className="label-note">
            {left} of {party.members.length} still in
          </span>
        )}
      </h2>
      <ol className="mode-steps compact">
        {MODES.showdown.steps
          .filter((_, k) => k !== 1 || sd.hits)
          .map(([head, text], k) => (
            <li key={head} className="mode-step">
              <span className="hero-num">{k + 1}</span>
              <span>
                <span className="mode-step-head">{head}</span>
                <span className="mode-step-text">{text}</span>
              </span>
            </li>
          ))}
      </ol>
      <div className="option-chips">
        {chips.map(({ id, binding, icon: Icon, label, value, run }) => (
          <button
            key={id}
            type="button"
            className="option-chip"
            data-action={id}
            disabled={!host}
            aria-label={`${label}: ${value}${host ? ', change' : ''}`}
            onClick={run}
          >
            {host && <Hint {...keysOf(binding)} {...hints} />}
            <Icon strokeWidth={ICON_STROKE} aria-hidden />
            <span className="option-chip-label">{label}</span>
            <span className="option-chip-value">{value}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* While a song plays ---------------------------------------------------------------------- */

const nameOf = (party: PartyState | null, id: string) => party?.members.find((m) => m.id === id)?.name ?? 'Left';

/** The party's board beside the highway: every player's score and streak, live. */

export function PartyBoard({ me }: { me: string }) {
  const s = useOnline();
  const board = useSyncExternalStore(online.subscribeBoard, online.board);
  const showdown = !!s.party?.showdown;
  if (showdown) return <ShowdownBoard me={me} />;
  const all = [...(board?.lines ?? [])].filter((l) => !l.out || l.score > 0).sort((a, b) => b.score - a.score);
  if (!all.length) return null;
  const mine = all.find((l) => l.id === me);
  // A Showdown's board keeps to the top five and the players around you, and says how many play.
  const at = all.findIndex((l) => l.id === me);
  const lines = showdown ? all.filter((_, i) => i < 5 || (at >= 0 && Math.abs(i - at) <= 1)) : all;
  return (
    <ol className="party-board" aria-label="Scores">
      {lines.map((l) => (
        <BoardRow
          key={l.id}
          l={l}
          rank={all.indexOf(l) + 1}
          name={nameOf(s.party, l.id)}
          me={l.id === me}
          target={!!mine?.aim && mine.aim === l.id}
          threat={l.aim === me}
        />
      ))}
      {showdown && <li className="party-board-left dim">{all.filter((l) => !l.out).length} playing</li>}
    </ol>
  );
}

/** "1st", "2nd", "13th". */
export const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};

/** A player's badge: a disc in their look's colours with their initial (violet without a look). */
export function PlayerFace({ id, className = '' }: { id: string; className?: string }) {
  const m = online.snapshot().party?.members.find((x) => x.id === id);
  const top = m?.avatar?.top ?? '#5b3ee0';
  const bottom = m?.avatar?.bottom ?? '#ff4d9d';
  return (
    <span className={`sd-face ${className}`} style={{ background: `linear-gradient(140deg, ${top}, ${bottom})` }} aria-hidden>
      {(m?.name ?? '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

/**
 * A Showdown's board beside the highway: big pills, the leader under a crown, then the players
 * around you, yours in gold; the cut line with how far above (+) or below (−) it you are; and your
 * place, large, in the corner. The pills glide to their new places as the order changes.
 */
function ShowdownBoard({ me }: { me: string }) {
  const s = useOnline();
  const board = useSyncExternalStore(online.subscribeBoard, online.board);
  const listRef = useRef<HTMLOListElement>(null);
  const ranked = [...(board?.lines ?? [])].filter((l) => !l.out).sort((a, b) => b.score - a.score);
  const at = ranked.findIndex((l) => l.id === me);
  const order = ranked.map((l) => l.id).join(',');
  // The pills glide from where they were to where they are now (FLIP).
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    for (const el of list.querySelectorAll<HTMLElement>('[data-id]')) {
      const id = el.dataset.id!;
      const top = el.offsetTop;
      const was = tops.current.get(id);
      tops.current.set(id, top);
      if (was === undefined || was === top) continue;
      el.animate([{ transform: `translateY(${was - top}px)` }, { transform: 'translateY(0)' }], {
        duration: 420,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      });
    }
  }, [order]);
  if (!ranked.length) return null;
  const mine = ranked[at];
  const cut = Math.min(s.party?.cut ?? ranked.length, ranked.length);
  // The leader, then the two above you and the one below (more when you lead).
  const shown = new Set<number>([0]);
  if (at >= 0) for (let i = Math.max(0, at - 2); i <= Math.min(ranked.length - 1, at + 1); i++) shown.add(i);
  else for (let i = 1; i < Math.min(4, ranked.length); i++) shown.add(i);
  const rows = [...shown].sort((a, b) => a - b);
  // How far you are from the cut, in points: above it, ahead of the first who would go out;
  // below it, behind the last who would stay.
  const safe = at >= 0 && at < cut;
  const margin =
    at < 0 || cut >= ranked.length ? null : safe ? mine.score - (ranked[cut]?.score ?? 0) : mine.score - (ranked[cut - 1]?.score ?? 0);
  const cutRow = (
    <li key="cut" className={`sd-cut ${safe ? 'safe' : 'danger'}`} aria-label={`The cut: ${cut} go through`}>
      <Scissors strokeWidth={ICON_STROKE} aria-hidden />
      <span className="sd-cut-line" aria-hidden />
      {margin !== null && (
        <span className="sd-cut-margin num">
          <span className="sd-cut-arrow" aria-hidden>
            {safe ? '▲' : '▼'}
          </span>
          {margin >= 0 ? '+' : '−'}
          {Math.abs(margin).toLocaleString()}
        </span>
      )}
      <span className="sd-cut-line" aria-hidden />
    </li>
  );
  const items: React.ReactNode[] = [];
  rows.forEach((i, k) => {
    if (k > 0 && i - rows[k - 1] > 1) items.push(<li key={`gap-${i}`} className="sd-gap" aria-hidden />);
    if (i === cut && cut < ranked.length && (k === 0 || rows[k - 1] < cut)) items.push(cutRow);
    const l = ranked[i];
    items.push(
      <li key={l.id} data-id={l.id} className={`sd-row ${l.id === me ? 'me' : ''} ${i === 0 ? 'lead' : ''} ${l.hit ? 'hit' : ''}`}>
        <span className="sd-rank num">{i + 1}</span>
        <span className="sd-pill">
          <span className="sd-who">
            <span className="sd-name">
              {!!mine?.aim && mine.aim === l.id && (
                <Crosshair className="aim" strokeWidth={ICON_STROKE} aria-label="Your Strike would hit them" />
              )}
              {l.aim === me && <Swords className="aim" strokeWidth={ICON_STROKE} aria-label="Their Strike would hit you" />}
              {nameOf(s.party, l.id)}
            </span>
            <span className="sd-share num">{l.score.toLocaleString()}</span>
          </span>
          <span className="sd-face-wrap">
            {i === 0 && <Crown className="sd-crown" strokeWidth={ICON_STROKE} aria-label="First" />}
            <PlayerFace id={l.id} />
          </span>
        </span>
      </li>,
    );
  });
  // The cut below everyone shown: drawn at the bottom.
  if (cut < ranked.length && rows[rows.length - 1] < cut) items.push(cutRow);
  return (
    <>
      <ol className="sd-board" aria-label="Showdown standings" ref={listRef}>
        {items}
        <li className="sd-left">
          {ranked.length} playing · {cut === 1 ? 'the best one wins' : `top ${cut} go through`}
        </li>
      </ol>
      {at >= 0 && (
        <p className={`sd-place ${safe ? '' : 'danger'}`} key={at} aria-label={`You are ${ordinal(at + 1)}`}>
          {ordinal(at + 1)}
        </p>
      )}
    </>
  );
}

function BoardRow({
  l,
  rank,
  name,
  me,
  target,
  threat,
}: {
  l: BoardLine;
  rank: number;
  name: string;
  me: boolean;
  /** Showdown: your Strike would hit this player. */
  target: boolean;
  /** Showdown: this player's Strike would hit you. */
  threat: boolean;
}) {
  return (
    <li className={`party-board-row ${me ? 'me' : ''} ${l.out ? 'out' : ''} ${l.hit ? 'hit' : ''}`}>
      <span className="num rank">{rank}</span>
      <span className="party-name">
        {target && <Crosshair className="aim" strokeWidth={ICON_STROKE} aria-label="Your Strike would hit them" />}
        {threat && <Swords className="aim" strokeWidth={ICON_STROKE} aria-label="Their Strike would hit you" />} {name}
      </span>
      <span className="num">{l.score.toLocaleString()}</span>
      <span className="dim num">{l.done ? 'done' : l.out ? 'left' : l.hit ? 'hit' : `×${l.streak}`}</span>
    </li>
  );
}

/** The board in the lobby, for a player sitting the song out or out of the Showdown: they watch, and can cheer. */
function PartyBoardPanel({ s, party, hints }: { s: OnlineState; party: PartyState; hints: ReturnType<typeof useHints> }) {
  const song = party.set[party.songIndex];
  return (
    <div className="party-watch">
      <h2 className="label">Playing now: {song?.title ?? `song ${party.songIndex + 1}`}</h2>
      <PartyBoard me={s.account!.id} />
      <button type="button" className="btn small" data-action="party-cheer" onClick={() => online.cheer()}>
        <Hint {...keysOf('party.cheer')} {...hints} />
        <Megaphone strokeWidth={ICON_STROKE} aria-hidden />
        Cheer them on
      </button>
    </div>
  );
}

/* After a song ----------------------------------------------------------------------------- */

/** How long a Showdown waits between songs before the host's game starts the next one, s. */
const AUTO_NEXT_S = 20;
/** Of that, how long the results show before Next up takes over, s. */
const RESULTS_S = 8;

/** The player's own last song in this party, as their game judged it (for the stats card). */
export interface LastRun {
  songIndex: number;
  results: Results;
  part: Part;
  difficulty: Difficulty;
}

/**
 * Between the songs of a Showdown, over the stage: two tabs that turn by themselves. Results first
 * (the round, everyone in order, the cut line), then Next up (the next song and your part and
 * difficulty for it on the left, your card and stats on the right, the stage between). A countdown
 * in the corner starts the next song; Esc asks to leave the party.
 */
function ShowdownBetween({
  party,
  s,
  settings,
  onStartSong,
  onPick,
  me,
  have,
  lastRun,
  partsOf,
}: PartyProps & { me: Member; have: string[] }) {
  const hints = useHints(settings);
  const host = party.host === s.account!.id;
  const calibrated = isCalibrated(settings);
  const results = party.results.find((r) => r.songIndex === party.songIndex);
  const member = (id: string) => party.members.find((m) => m.id === id);
  const lines = results?.lines ?? [];
  const stays = lines.filter((l) => !member(l.id)?.eliminated);
  const outNow = lines.filter((l) => l.eliminated);
  const outBefore = lines.filter((l) => member(l.id)?.eliminated && !l.eliminated);
  const decided = stays.length <= 1;
  const last = party.songIndex + 1 >= party.set.length || decided;
  const nextSong = party.set[party.songIndex + 1];
  const [left, setLeft] = useState(AUTO_NEXT_S);
  const [held, setHeld] = useState(false);
  const [tab, setTab] = useState<'results' | 'next'>('results');
  const [asking, setAsking] = useState(false);
  const next = () => onStartSong(party.songIndex + 1);
  // The countdown; the results turn into Next up (or, after the final, The end) on their own after a
  // while. After the final it stops there: no song comes next.
  const turnAt = AUTO_NEXT_S - RESULTS_S;
  useEffect(() => {
    if (held) return;
    const t = window.setInterval(() => setLeft((n) => Math.max(last ? turnAt : 0, n - 1)), 1000);
    return () => clearInterval(t);
  }, [held, last, turnAt]);
  useEffect(() => {
    if (left === turnAt) setTab('next');
  }, [left, turnAt]);
  const startRef = useRef(next);
  startRef.current = next;
  useEffect(() => {
    if (host && !last && !held && left === 0) startRef.current();
  }, [host, last, held, left]);
  // The tab buttons (Q and E) turn the tabs.
  useEffect(() => {
    const onTab = () => setTab((t) => (t === 'results' ? 'next' : 'results'));
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  // Your part and difficulty for the next song, as in a lobby.
  const locked = party.showdown?.part ?? null;
  const choose = (part: Part, difficulty: Difficulty) => {
    onPick({ part, difficulty });
    online.ready(part, difficulty, true, have, calibrated);
  };
  const nextParts = nextSong ? partsOf(nextSong.id) : PARTS;

  useActions([
    // Esc leaves the party, after asking: there is no going back to the menus mid-Showdown.
    { id: 'back', label: host ? 'End the party' : 'Leave the party', icon: LogOut, kbd: 'Escape', sfx: 'back', run: () => setAsking(true) },
    ...(host && !last
      ? [
          { id: 'party-next', label: 'Start now', icon: SkipForward, ...keysOf('party.next'), run: next },
          { id: 'party-hold', label: held ? 'Count down' : 'Hold', icon: Pause, ...keysOf('party.hold'), run: () => setHeld((h) => !h) },
        ]
      : []),
    ...(host && last
      ? [
          {
            id: 'party-lobby',
            label: 'Back to the lobby',
            icon: Undo2,
            ...keysOf('party.lobby'),
            primary: true,
            run: () => online.backToLobby(),
          },
        ]
      : []),
    {
      id: 'party-part',
      label: 'Next part',
      icon: PART_ICON[me.part],
      ...keysOf('party.part'),
      bar: false,
      run: () => !locked && choose(nextParts[(nextParts.indexOf(me.part) + 1) % nextParts.length] ?? me.part, me.difficulty),
    },
    {
      id: 'party-difficulty',
      label: 'Next difficulty',
      icon: Gauge,
      ...keysOf('party.difficulty'),
      bar: false,
      run: () => choose(me.part, DIFFICULTIES[(DIFFICULTIES.indexOf(me.difficulty) + 1) % DIFFICULTIES.length]),
    },
  ]);

  // Everyone in the order they ended up in: those still in, then the latest out.
  const places: Place[] = [...stays, ...outNow, ...outBefore].map((l) => ({
    id: l.id,
    name: l.name,
    part: member(l.id)?.part ?? 'lead',
    look: member(l.id)?.avatar,
    score: l.result?.score ?? null,
  }));
  const mineAt = stays.findIndex((l) => l.id === me.id);
  const mineLine = lines.find((l) => l.id === me.id);
  const place = mineAt >= 0 ? mineAt + 1 : lines.findIndex((l) => l.id === me.id) + 1;
  // Out in this round shows as out, even without a result (the player left the song); out
  // before it, they only watch.
  const outHere = !!mineLine?.eliminated;
  const played = !!mineLine?.result || outHere;
  const status = !played
    ? { text: me.eliminated ? 'Watching' : 'Sat it out', tone: '' }
    : outHere
      ? { text: `Out · ${ordinal(place)}`, tone: 'out' }
      : decided && mineAt === 0
        ? { text: 'Winner', tone: 'win' }
        : mineAt >= 0
          ? { text: `Through · ${ordinal(place)}`, tone: 'through' }
          : { text: `Out · ${ordinal(place)}`, tone: 'out' };
  const mine = lastRun && lastRun.songIndex === party.songIndex ? lastRun : null;
  // The result in sound as the results open; the tabs turning; the last seconds ticking.
  useEffect(() => {
    if (status.tone === 'win') playShowdownSfx('win');
    else if (status.tone === 'through') playShowdownSfx('through');
    else if (status.tone === 'out') playShowdownSfx('out');
    // Once, as the results open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const firstTab = useRef(true);
  useEffect(() => {
    if (firstTab.current) return void (firstTab.current = false);
    playShowdownSfx('turn');
  }, [tab]);
  useEffect(() => {
    if (!held && left > 0 && left <= 5) playShowdownSfx('tick');
  }, [left, held]);

  const row = (l: ResultLine, rank: number, i: number) => {
    const m = member(l.id);
    const Icon = m ? PART_ICON[m.part] : null;
    return (
      <li key={l.id} className={`sdr-row ${l.id === me.id ? 'me' : ''} ${l.eliminated ? 'out' : ''}`} style={{ ['--i' as string]: i }}>
        <span className="sdr-rank num">{rank === 1 && !l.eliminated ? <Crown strokeWidth={ICON_STROKE} aria-label="First" /> : rank}</span>
        <span className="sdr-name">{l.name}</span>
        <span className={`sdr-acc ${l.result && l.result.accuracy >= 1 ? 'perfect' : ''}`}>
          {l.result ? `${Math.round(l.result.accuracy * 100)}%` : '–'}
        </span>
        <span className="sdr-share num">{l.result ? l.result.score.toLocaleString() : '–'}</span>
        <span className="sdr-part">{Icon && <Icon strokeWidth={ICON_STROKE} aria-label={PART_LABEL[m!.part]} />}</span>
      </li>
    );
  };
  const pct = (n: number, of: number) => (of > 0 ? ` (${Math.round((n / of) * 100)}%)` : '');
  // A few players fit in one column, in the middle; a full party takes two.
  const few = lines.length <= 8;

  return (
    <div className="sdb">
      <nav className="sdb-tabs" aria-label="Between songs">
        <Hint {...keysOf('menus.tabPrev')} {...hints} />
        <div className="tab-row" role="tablist">
          {(
            [
              ['results', 'Results'],
              ['next', last ? 'The end' : 'Next up'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`tab ${tab === id ? 'on' : ''}`}
              onClick={() => setTab(id)}
            >
              <span className="tab-label">{label}</span>
            </button>
          ))}
        </div>
        <Hint {...keysOf('menus.tabNext')} {...hints} />
        {!held && (!last || left > turnAt) && (
          <span className="sdb-progress" aria-hidden>
            <span
              style={{ ['--p' as string]: tab === 'results' ? (AUTO_NEXT_S - left) / RESULTS_S : 1 - left / (AUTO_NEXT_S - RESULTS_S) }}
            />
          </span>
        )}
      </nav>

      {tab === 'results' ? (
        <section className="sdb-results" key="results" aria-label="Results">
          <header className="sdr-head">
            <span className="sdr-kicker">{decided ? 'The Showdown is decided' : last ? 'The final' : `Top ${stays.length} continue`}</span>
            <h2 className="sdr-title">{last && party.songIndex > 0 ? 'Final' : `Round ${party.songIndex + 1}`}</h2>
          </header>
          <ol className={`sdr-grid ${few ? 'few' : ''}`} aria-label="Standings after this song">
            {stays.map((l, i) => row(l, i + 1, i))}
          </ol>
          {outNow.length > 0 && (
            <>
              <div className={`sdr-cut ${few ? 'few' : ''}`} aria-label="The cut">
                <Scissors strokeWidth={ICON_STROKE} aria-hidden />
                <span />
              </div>
              <ol className={`sdr-grid ${few ? 'few' : ''}`} aria-label="Out after this song">
                {outNow.map((l, i) => row(l, stays.length + i + 1, stays.length + i))}
              </ol>
            </>
          )}
          {outBefore.length > 0 && <p className="sdr-earlier">Out earlier: {outBefore.map((l) => l.name).join(', ')}</p>}
        </section>
      ) : (
        <section className={`sdb-next ${last ? 'over' : ''}`} key="next" aria-label={last ? 'The end' : 'Next up'}>
          {last && places.length > 0 && <Podium places={places} />}
          <div className="sdb-col">
            {nextSong && !last ? (
              <>
                <h2 className="sdb-heading">Next song</h2>
                <div className="sdb-card sdb-song">
                  <Cover title={nextSong.title} />
                  <span className="song-text">
                    <span className="song-title">{nextSong.title}</span>
                    <span className="song-artist">{nextSong.artist}</span>
                    <span className="sdb-parts">
                      {PARTS.map((p) => {
                        const Icon = PART_ICON[p];
                        return (
                          <span key={p} className={nextParts.includes(p) ? '' : 'off'} title={PART_LABEL[p]}>
                            <Icon strokeWidth={ICON_STROKE} aria-label={PART_LABEL[p]} />
                          </span>
                        );
                      })}
                    </span>
                  </span>
                </div>
                {me.eliminated ? (
                  <p className="sdb-card sdb-note">You are out: you watch the rest, and can cheer the others on.</p>
                ) : (
                  <>
                    <div className="sdb-card">
                      <span className="sdb-label">
                        {DIFFICULTY_LABEL[me.difficulty]}
                        <Hint {...keysOf('party.difficulty')} {...hints} />
                      </span>
                      <div className="diff-row" role="radiogroup" aria-label="Difficulty">
                        {DIFFICULTIES.map((d) => (
                          <button
                            key={d}
                            type="button"
                            role="radio"
                            aria-checked={me.difficulty === d}
                            className={`choice diff ${me.difficulty === d ? 'on' : ''}`}
                            onClick={() => choose(me.part, d)}
                          >
                            <Pips difficulty={d} />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="sdb-card">
                      <span className="sdb-label">
                        {PART_LABEL[me.part]}
                        {!locked && <Hint {...keysOf('party.part')} {...hints} />}
                      </span>
                      <div className="part-row" role="radiogroup" aria-label="Part">
                        {PARTS.map((p) => {
                          const Icon = PART_ICON[p];
                          return (
                            <button
                              key={p}
                              type="button"
                              role="radio"
                              aria-checked={me.part === p}
                              aria-label={PART_LABEL[p]}
                              className={`choice ${me.part === p ? 'on' : ''}`}
                              disabled={(!!locked && p !== locked) || !nextParts.includes(p)}
                              onClick={() => choose(p, me.difficulty)}
                            >
                              <Icon strokeWidth={ICON_STROKE} aria-hidden />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <h2 className="sdb-heading">{decided ? 'The winner' : 'The end'}</h2>
                <div className="sdb-card sdb-note">
                  <span className="song-title">
                    <Crown strokeWidth={ICON_STROKE} aria-hidden /> {stays[0]?.name ?? '–'}
                  </span>
                  <span className="song-artist">{host ? 'Back to the lobby to play another.' : 'The host picks what comes next.'}</span>
                </div>
              </>
            )}
          </div>

          <div className="sdb-col sdb-right">
            <div className={`sdb-card sdb-me ${status.tone}`}>
              <span className="sdb-me-name">{me.name}</span>
              <span className="sdr-me-status">{status.text}</span>
              {mineLine?.result && (
                <span className="sdb-me-score">
                  <Stars n={mineLine.result.stars} />
                  <span className={`sdr-acc ${mineLine.result.accuracy >= 1 ? 'perfect' : ''}`}>
                    {Math.round(mineLine.result.accuracy * 100)}%
                  </span>
                </span>
              )}
              {mineLine?.result && (
                <span className="sdb-me-line">
                  <span className="num">{mineLine.result.score.toLocaleString()}</span>
                  {mine && (
                    <span className="sdb-me-pick">
                      {(() => {
                        const Icon = PART_ICON[mine.part];
                        return <Icon strokeWidth={ICON_STROKE} aria-label={PART_LABEL[mine.part]} />;
                      })()}
                      <span className="board-diff">{DIFFICULTY_LABEL[mine.difficulty].slice(0, 1)}</span>
                    </span>
                  )}
                </span>
              )}
            </div>
            {mineLine?.result?.fullCombo && <span className="sdb-badge">Full combo!</span>}
            {mineLine?.result && (
              <div className="sdb-card">
                <h3 className="sdb-heading small">Stats</h3>
                <dl className="sdr-stats">
                  {mine && (
                    <>
                      <dt>Total notes</dt>
                      <dd className="num">{mine.results.totalNotes}</dd>
                      <dt>Perfect</dt>
                      <dd className="num">
                        {mine.results.counts.perfect}
                        {pct(mine.results.counts.perfect, mine.results.totalNotes)}
                      </dd>
                      <dt>Great</dt>
                      <dd className="num">
                        {mine.results.counts.great}
                        {pct(mine.results.counts.great, mine.results.totalNotes)}
                      </dd>
                      <dt>Good</dt>
                      <dd className="num">
                        {mine.results.counts.good}
                        {pct(mine.results.counts.good, mine.results.totalNotes)}
                      </dd>
                      <dt>Missed</dt>
                      <dd className="num">
                        {mine.results.counts.miss}
                        {pct(mine.results.counts.miss, mine.results.totalNotes)}
                      </dd>
                      <dt>Overdrives</dt>
                      <dd className="num">{mine.results.overdriveActivations}</dd>
                    </>
                  )}
                  <dt>Longest streak</dt>
                  <dd className="num">{mineLine.result.bestStreak}</dd>
                </dl>
              </div>
            )}
          </div>
        </section>
      )}

      {(!last || left > turnAt) && (
        <p className={`sdb-count ${held ? 'held' : ''}`} aria-live="polite">
          <Disc3 strokeWidth={ICON_STROKE} aria-hidden />
          <span>
            <span className="sdb-count-label">
              {held ? 'On hold' : last ? 'The end in' : tab === 'results' ? 'Next up in' : 'Next song in'}
            </span>
            {!held && <span className="sdb-count-num num">{last || tab === 'results' ? left - turnAt : left}</span>}
          </span>
        </p>
      )}

      {asking && (
        <Dialog title={host ? 'End the party' : 'Leave the party'} variant="card" closeLabel="Stay" onClose={() => setAsking(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">{host ? 'End the party?' : 'Leave the party?'}</h2>
              <p className="hint">{host ? 'It ends for everyone in it.' : 'You leave the Showdown. The others play on.'}</p>
              <button type="button" className="btn wide" data-autofocus data-sfx="back" onClick={close}>
                Stay
              </button>
              <button type="button" className="btn primary wide" onClick={() => online.leaveParty()}>
                {host ? 'End the party' : 'Leave'}
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}

function PartyResults({ party, s, settings, onBack, onStartSong }: PartyProps & { me: Member }) {
  const hints = useHints(settings);
  const me = s.account!.id;
  const host = party.host === me;
  const results = party.results.find((r) => r.songIndex === party.songIndex);
  const last = party.songIndex + 1 >= party.set.length;
  const song = party.set[party.songIndex];
  const next = () => onStartSong(party.songIndex + 1);
  const lobby = () => online.backToLobby();

  useActions([
    backAction(onBack),
    ...(host && !last
      ? [{ id: 'party-next', label: 'Next song', icon: SkipForward, ...keysOf('party.next'), primary: true, run: next }]
      : []),
    ...(host ? [{ id: 'party-lobby', label: 'Back to the lobby', icon: Undo2, ...keysOf('party.lobby'), run: lobby }] : []),
    ...leaveAction(host),
  ]);

  // After the last of several songs the podium is the whole set's; before that, this song's.
  const whole = last && party.results.length > 1;
  const ranked = whole
    ? totalsOf(party)
    : (results?.lines ?? []).filter((l) => l.result).map((l) => ({ id: l.id, name: l.name, score: l.result!.score }));
  const places: Place[] = ranked.map((r) => {
    const m = party.members.find((x) => x.id === r.id);
    return { ...r, part: m?.part ?? 'lead', look: m?.avatar };
  });
  const [first, second] = ranked;
  const wins = whole
    ? party.set.filter((_, i) => party.results.find((r) => r.songIndex === i)?.lines.find((l) => l.result)?.id === me).map((x) => x.title)
    : [];
  const at = ranked.findIndex((r) => r.id === me);
  const lines = [
    first && second && (first.score > second.score ? `By ${(first.score - second.score).toLocaleString()} points.` : 'Level on points.'),
    at > 0 && `You are ${ordinal(at + 1)}.`,
    at > 0 && wins.length > 0 && `You won ${wins.join(' and ')}.`,
  ].filter(Boolean);

  return (
    <div className="podium-body">
      <Podium places={places} />
      <div className="podium-main">
        <p className="podium-kicker">
          {whole ? `The set, ${party.set.length} songs` : `Song ${party.songIndex + 1} of ${party.set.length}: ${song?.title}`}
        </p>
        <h1 className="podium-title">{first ? (first.id === me ? 'You take it' : `${first.name} takes it`) : 'Nobody finished'}</h1>
        {lines.length > 0 && <p className="podium-line">{lines.join(' ')}</p>}
        <div className="podium-tables">
          {whole && <Standings party={party} me={me} />}
          {whole && <h2 className="label">Last song: {song?.title}</h2>}
          {results && <ResultTable lines={results.lines} me={me} />}
        </div>
        <div className="podium-actions">
          {host ? (
            <>
              {!last && (
                <button type="button" className="btn primary" data-action="party-next" data-autofocus onClick={next}>
                  <Hint {...keysOf('party.next')} {...hints} />
                  <SkipForward strokeWidth={ICON_STROKE} aria-hidden />
                  Next song: {party.set[party.songIndex + 1]?.title}
                </button>
              )}
              <button
                type="button"
                className={`btn ${last ? 'primary' : ''}`}
                data-action="party-lobby"
                data-autofocus={last || undefined}
                onClick={lobby}
              >
                <Hint {...keysOf('party.lobby')} {...hints} />
                <Undo2 strokeWidth={ICON_STROKE} aria-hidden />
                Back to the lobby
              </button>
            </>
          ) : (
            <p className="hint">{last ? 'That was the set. The host picks what comes next.' : 'The host starts the next song.'}</p>
          )}
          <LeaveButton host={host} hints={hints} />
        </div>
      </div>
    </div>
  );
}

function ResultTable({ lines, me }: { lines: ResultLine[]; me: string }) {
  return (
    <ol className="set-cards party-results">
      {lines.map((l, i) => (
        <li
          key={l.id}
          className={`set-card party-result ${l.id === me ? 'me' : ''} ${l.result ? '' : 'skipped'}`}
          style={{ ['--i' as string]: i }}
        >
          <span className="slot-num">{l.result ? i + 1 : '–'}</span>
          <span className="song-text">
            <span className="song-title">
              {l.name}
              {l.eliminated && <span className="dim"> · out</span>}
            </span>
            <span className="song-artist">
              {l.result
                ? `${Math.round(l.result.accuracy * 100)}% · best streak ${l.result.bestStreak}${l.result.fullCombo ? ' · full combo' : ''}`
                : l.missing === 'sat-out'
                  ? 'Sat this one out'
                  : 'Left the song'}
            </span>
          </span>
          <span className="set-best">
            {l.result && (
              <>
                <Stars n={l.result.stars} />
                <span className="num">{l.result.score.toLocaleString()}</span>
              </>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The whole set: every player's songs added up, the best first. */
function totalsOf(party: PartyState) {
  const totals = new Map<string, { id: string; name: string; score: number; songs: number }>();
  for (const r of party.results as SongResults[])
    for (const l of r.lines) {
      const t = totals.get(l.id) ?? { id: l.id, name: l.name, score: 0, songs: 0 };
      if (l.result) {
        t.score += l.result.score;
        t.songs++;
      }
      totals.set(l.id, t);
    }
  return [...totals.values()].sort((a, b) => b.score - a.score);
}

function Standings({ party, me }: { party: PartyState; me: string }) {
  const rows = totalsOf(party);
  return (
    <ol className="set-cards party-results">
      {rows.map((t, i) => (
        <li key={t.id} className={`set-card party-result ${t.id === me ? 'me' : ''}`} style={{ ['--i' as string]: i }}>
          <span className="slot-num">{i === 0 ? <Crown strokeWidth={ICON_STROKE} aria-label="Winner" /> : i + 1}</span>
          <span className="song-text">
            <span className="song-title">{t.name}</span>
            <span className="song-artist">
              {t.songs} of {party.results.length} songs
            </span>
          </span>
          <span className="set-best">
            <span className="num">{t.score.toLocaleString()}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
