/**
 * Playing together on a Soundwave server (docs/specs/online-play.md): connecting and signing in,
 * starting or joining a party, and the party itself, which goes through three stages:
 * - the room: a party is just its players at first, and the host picks what to play (a mode);
 * - the mode's lobby: the set, the mode's options, each player's part, difficulty and ready tick,
 *   and the board while a song plays without you;
 * - the shared results after each song.
 *
 * The connection itself lives in packages/client/src/client.ts; starting a song needs the host's charts, which
 * App makes (onStartSong). A song a player lacks comes to them by itself (src/net/partySongs.ts).
 */
import {
  ArrowLeft,
  Check,
  Copy,
  Crosshair,
  Scissors,
  Crown,
  LoaderCircle,
  Gauge,
  ListMusic,
  Lock,
  LockOpen,
  LogOut,
  MessageCircle,
  Megaphone,
  SkipForward,
  Swords,
  Trophy,
  Undo2,
  UserMinus,
  Users,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { analysisManager } from '../analysis/manager';
import { DIFFICULTIES, PARTS, type Difficulty, type Part } from '@soundwave/core/chart/types';
import { isCalibrated, type Settings } from '../game/settings';
import type { Pick } from '../game/setlist';
import { keysOf } from '../input/bindings';
import { PadGlyph } from '../input/glyphs';
import { confirmInput } from '../input/pads';
import { online, parseInvite, type Invitation, type OnlineState } from '@soundwave/client/client';
import { standing } from '../net/standing';
import { identity, identitySupported } from '@soundwave/client/identity';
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
} from '@soundwave/core/net/protocol';
import type { SongMeta } from '../storage/db';
import { EnterHint, EscHint, Hint, useActions, useHints, type Action } from './actions';
import { Calibration } from './Calibration';
import { Dialog } from './Dialog';
import { playShowdownSfx } from '../audio/showdownSfx';
import { HoldButton } from './HoldButton';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_ICON, PART_LABEL, Stars } from './icons';
import ringPicture from '@soundwave/brand/band/ring.webp';
import { Grooves, SceneGround } from './MatchArt';
import { PageBack, PageHead } from './PageHead';
import { characterOf } from './roster';
import { ServerFace } from './ServerCharacters';
import { PartyNews, Podium, Seat, useSeats, type Place } from './PartyArt';
import { Seg } from './Seg';
import { ShowdownBetween, type LastRun } from './ShowdownBetween';
import { ShowdownLobby, type Rule } from './ShowdownLobby';
import { copyLink } from './ServerAdmin';
import { useStageCovered } from './useStageCovered';
import { DoorLine, Doors, DoorSaid, doorTaken, hostOf, WhereDoors, type Door } from './WayIn';
import { ordinal } from './ordinal';
import { posterTitle } from './posterTitle';
import { VersusLobby } from './VersusLobby';
import { totalsOf } from './versusWords';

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
  onPartyInvite(invite: Invitation): void;
  /** The player's own last song in this party, for the stats between a Showdown's songs. */
  lastRun?: LastRun;
  /** The wipe into the party's next song is closing over this screen. */
  launching: boolean;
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
  const hints = useHints(settings);
  // A stored sign-in connects by itself; until it has, the screen says so.
  useEffect(() => online.resume(), []);

  // The party is already playing while the wipe into its song closes: what was on screen stays there
  // until it is covered, rather than turning into the lobby for a moment.
  const now = s.account ? s.party : null;
  const before = useRef(now);
  if (!(props.launching && now?.phase === 'playing' && before.current?.code === now.code)) before.current = now;
  const party = before.current;
  const finished = useSyncExternalStore(
    online.subscribeBoard,
    () => !!party && !!s.account && finishedSong(party, s.account.id, props.lastRun),
  );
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
    body = <InParty {...props} s={s} party={party} finished={finished} />;
  }

  if (party?.showdown && party.phase === 'results') return <div className="page party in-party">{body}</div>;

  // A Versus song's results stand on a bright ground of their own, in the song's colours.
  const podium = party?.phase === 'results' && party.members.some((m) => m.id === s.account?.id);
  if (podium) return <PodiumPage song={props.library.get(party.set[party.songIndex]?.id) ?? party.set[party.songIndex]}>{body}</PodiumPage>;

  if (party && finished)
    return <PodiumPage song={props.library.get(party.set[party.songIndex]?.id) ?? party.set[party.songIndex]}>{body}</PodiumPage>;

  // Why the sign-in did not work stays by it. Everything else that goes wrong is a notification.
  const problem = wayIn && s.error && s.info && (
    <p className="party-error" role="alert">
      {s.error}
      <button type="button" className="btn small" onClick={() => online.clearError()}>
        OK
      </button>
    </p>
  );
  // In a party each of its screens has a head of its own, with the way back and what the host can change.
  if (party)
    return (
      <div className="page party in-party">
        {s.status === 'reconnecting' && (
          <p className="party-error" role="status">
            <WifiOff strokeWidth={ICON_STROKE} aria-hidden />
            Connection lost, trying again…
          </p>
        )}
        {body}
      </div>
    );
  return (
    <div className={`page party ${wayIn ? 'way-page' : 'centered'}`}>
      <header className="page-head">
        {wayIn ? (
          <PageBack hints={hints} onBack={onBack} label="Main menu" text="Main menu" />
        ) : (
          <h1 className="page-title">Play together</h1>
        )}
      </header>
      {problem}
      {body}
    </div>
  );
}

/** Whether the player is through the song the party still plays: they wait for the others' scores, not in the lobby. */
function finishedSong(party: PartyState, me: string, lastRun?: LastRun) {
  if (party.phase !== 'playing') return false;
  const board = online.board();
  const mine = board?.songIndex === party.songIndex ? board.lines.find((l) => l.id === me) : undefined;
  return !!mine?.done || (!mine?.out && lastRun?.songIndex === party.songIndex);
}

function PodiumPage({ song, children }: { song?: { cover?: Blob; title: string }; children: React.ReactNode }) {
  // A press shows the whole result at once.
  const [skipped, setSkipped] = useState(false);
  useStageCovered();
  return (
    <>
      <SceneGround song={song} />
      <div className="page party results podium-page" data-skipped={skipped || undefined} onPointerDown={() => setSkipped(true)}>
        {children}
      </div>
    </>
  );
}

function Waiting({ s, onBack }: { s: OnlineState; onBack(): void }) {
  // The way back is at the head of the scene.
  useActions([{ ...backAction(onBack), bar: false }]);
  const host = s.server && hostOf(s.server);
  return (
    <Doors open={doorTaken()}>
      <p className="connect-wait" role="status">
        <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
        Connecting to {host}…
      </p>
      {/* The server stays among the ones the player has been on, so this can be taken back with a press. */}
      <button type="button" className="btn dark" onClick={() => online.forget()}>
        Use another server
      </button>
    </Doors>
  );
}

/* Connecting and signing in --------------------------------------------------------------- */

/** What is still asked once the server is known: one question at a time. */
type Question = 'name' | 'password' | 'code';

function Connect({
  s,
  settings,
  onBack,
  onPartyInvite,
}: {
  s: OnlineState;
  settings: Settings;
  onBack(): void;
  onPartyInvite(invite: Invitation): void;
}) {
  const me = useSyncExternalStore(identity.subscribe, identity.snapshot);
  const hints = useHints(settings);
  const [name, setName] = useState(me?.name || '');
  const [serverPassword, setServerPassword] = useState('');
  /** An invite or the set-up code: filled in from an invite link the game was opened with, or typed. */
  const [code, setCode] = useState(s.invite || '');
  const [question, setQuestion] = useState<Question>('name');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The player chose to go to another server while one is known. */
  const [changing, setChanging] = useState(false);
  /**
   * Where signing in is at: the identity being tried on the server, waiting for a player who signed
   * out to sign in again, or making an account for the identity.
   */
  const [step, setStep] = useState<'checking' | 'out' | 'join'>('checking');
  /** This browser cannot sign with Ed25519 (from before 2023): no signing in at all. */
  const [unsupported, setUnsupported] = useState(false);
  const info = changing ? null : s.info;
  const where = !info && !unsupported;
  const door: Door = s.invite ? 'invited' : step === 'out' ? 'before' : doorTaken();

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await task();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const ask = (q: Question) => {
    setProblem(null);
    setQuestion(q);
  };

  useEffect(() => void identitySupported().then((ok) => setUnsupported(!ok)), []);
  // A store that cannot be read says so where the identity is tried, below.
  useEffect(() => void identity.load().catch(() => {}), []);
  // The name used elsewhere is offered here too, once: a player who empties the line wants another.
  const named = useRef(!!name);
  useEffect(() => {
    if (!me?.name || named.current) return;
    named.current = true;
    setName(me.name);
  }, [me?.name]);
  // The server is asked what it is once it is known (a stored address, or an invite link opened).
  useEffect(() => {
    if (s.server && !s.info) void run(() => online.choose(s.server!));
  }, [s.server, s.info]);
  // An invite link opened elsewhere (a click, the web game's address) lands here ready to join.
  useEffect(() => {
    if (!s.invite) return;
    setCode(s.invite);
    setChanging(false);
    setQuestion('name');
  }, [s.invite, s.server]);
  // With the server known, the identity is tried there first: an account it has signs in at once,
  // unless the player signed out, who signs in again with a press.
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!info || unsupported || tried.current === s.server) return;
    tried.current = s.server;
    setStep('checking');
    setQuestion('name');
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

  const mode = info?.mode;
  /** A code typed or pasted (a whole link works too), else the invite a link brought. */
  const pasted = parseInvite(code);
  const invite = (pasted ? pasted.invite : code.trim()) || s.invite || undefined;
  /** What the server wants besides a name. */
  const gate: Question | null = invite ? null : mode === 'invite' ? 'code' : mode === 'password' ? 'password' : null;
  const last = question !== 'name' || !gate;
  const join = () => {
    // What is missing is said on its own line, rather than by a button that does nothing.
    if (name.trim().length < 2) {
      setQuestion('name');
      return setProblem('Pick a name of at least 2 letters. The other players see it.');
    }
    if (question === 'name' && gate) return ask(gate);
    if (question === 'code' && !invite)
      return setProblem('Paste the link or code someone on this server sent you. The server prints a set-up code for whoever runs it.');
    // A link to a party pasted here leads into it too, once the account is made.
    if (pasted?.party && pasted.server === s.server) online.waitForParty(pasted.party);
    if (gate === 'password' && !serverPassword) return setProblem('Type the server’s password. Whoever runs the server has it.');
    void run(() => online.join({ name: name.trim(), ...(invite ? { invite } : mode === 'password' ? { serverPassword } : {}) }));
  };
  /** Signs in again after signing out; an identity with no account here (deleted, say) goes on to join. */
  const signInAgain = () =>
    run(async () => {
      if (!(await online.signInWithIdentity())) setStep('join');
    });
  // Back goes one question back, then to the doors, which have a way back of their own.
  const back = () => {
    if (question === 'name') return setChanging(true);
    // A code given up is not sent after all.
    if (question === 'code') setCode(s.invite || '');
    ask('name');
  };
  useActions(
    [
      unsupported || step === 'checking'
        ? { ...backAction(onBack), bar: false }
        : { ...backAction(step === 'out' ? onBack : back), id: 'door-back', bar: false },
    ],
    { passive: where },
  );

  if (unsupported)
    return (
      <Doors open="address">
        <p className="door-server">
          <b>Update your browser</b>
          Playing online signs you in with a key this browser cannot make: it is from before 2023. Update it, or use the Soundwave app.
        </p>
      </Doors>
    );

  if (!info)
    return (
      <WhereDoors
        hints={hints}
        onPartyInvite={onPartyInvite}
        onServer={() => setChanging(false)}
        onIdentity={() => {
          // It may have an account where the one before had none.
          tried.current = null;
          setChanging(false);
        }}
        onBack={{ ...backAction(changing && s.info ? () => setChanging(false) : onBack), bar: false }}
        first={s.server ? doorTaken() : null}
        address={s.server ? hostOf(s.server) : ''}
      />
    );

  const server = (
    <p className="door-server">
      <b>{info.name}</b>
      {[info.description, `${info.online} online now`].filter(Boolean).join(' · ')}
    </p>
  );
  const other = (
    <button type="button" className="btn dark" onClick={() => setChanging(true)}>
      Use another server
    </button>
  );

  if (step === 'checking')
    return (
      <Doors open={door}>
        {server}
        <p className="connect-wait" role="status">
          <LoaderCircle className="spin" strokeWidth={ICON_STROKE} aria-hidden />
          Signing you in…
        </p>
      </Doors>
    );

  if (step === 'out')
    return (
      <Doors open={door}>
        <form
          className="door-form"
          onSubmit={(e) => {
            e.preventDefault();
            void signInAgain();
          }}
        >
          {server}
          <DoorSaid problem={problem}>You signed out here. This device signs you in: there is no password to remember.</DoorSaid>
          <div className="door-buttons">
            <button type="submit" className="btn primary" data-autofocus disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
              {!busy && <EnterHint />}
            </button>
            {other}
          </div>
        </form>
      </Doors>
    );

  const change = (set: (v: string) => void) => (v: string) => {
    set(v);
    setProblem(null);
  };
  return (
    <Doors open={door}>
      <form
        className="door-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) join();
        }}
      >
        {server}
        {question === 'name' ? (
          <DoorLine
            key="name"
            id="door-name"
            label="What do they call you?"
            value={name}
            onChange={change(setName)}
            maxLength={24}
            placeholder="Your name"
            autoComplete="nickname"
          />
        ) : question === 'password' ? (
          <DoorLine
            key="password"
            id="door-password"
            type="password"
            label="The server’s password"
            value={serverPassword}
            onChange={change(setServerPassword)}
            placeholder="••••••••"
            autoComplete="off"
          />
        ) : (
          <DoorLine
            key="code"
            id="door-code"
            label="Your invite, or the set-up code the server printed"
            value={code}
            onChange={change(setCode)}
            placeholder="Paste it here"
            autoCapitalize="off"
            autoComplete="off"
            pastes
          />
        )}
        <DoorSaid problem={problem}>{s.invite && question === 'name' && 'Your invite is in. It lets you onto the server.'}</DoorSaid>
        <div className="door-buttons">
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'One moment…' : last ? 'Join' : 'Next'}
            {!busy && <EnterHint />}
          </button>
          <button type="button" className="btn dark" data-action="door-back" data-sfx="back" onClick={back}>
            Back
            <EscHint />
          </button>
        </div>
        {!s.invite && question !== 'code' && mode !== 'invite' && (
          <button type="button" className="text-link" onClick={() => ask('code')}>
            I have an invite or set-up code
          </button>
        )}
        {question === 'name' && (
          <p className="door-note">
            A server keeps your name, a public key that only recognises you, and what its features need. You can save all of it, or delete
            your account, at any time.
          </p>
        )}
      </form>
    </Doors>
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
function InParty(props: PartyProps & { finished: boolean }) {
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
    return party.showdown ? (
      <ShowdownBetween key={party.songIndex} {...props} me={me} host={party.host === me.id} have={have} />
    ) : (
      <PartyResults {...props} me={me} />
    );
  if (props.finished) return <WaitingForScores {...props} me={me} />;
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

/** Copies a link that brings a friend all the way into the party. */
const copyPartyInvite = () => void copyLink(online.partyLink(), 'The invite', 'Invite copied. Whoever opens it joins your party.');
const copyAction: Action = {
  id: 'party-copy',
  label: 'Copy invite',
  icon: Copy,
  ...keysOf('party.copy'),
  bar: false,
  run: copyPartyInvite,
};

/** The code friends type to join, and the button that copies an invite for those not on the server yet. */
function CodeTag({ party, hints, onCopy }: { party: PartyState; hints: Hints; onCopy(): void }) {
  const n = party.members.length;
  return (
    <>
      <span className="party-tag">
        <span className="num-tag">{party.code}</span>
        {n} {n === 1 ? 'player' : 'players'}
      </span>
      <button type="button" className="btn" data-action="party-copy" onClick={onCopy}>
        Copy invite
        <Hint {...keysOf('party.copy')} {...hints} />
      </button>
    </>
  );
}

/** Asks the host before a player is taken out of the party. */
function RemovePlayer({ player, onClose }: { player: Member; onClose(): void }) {
  return (
    <Dialog title="Remove a player" variant="card" closeLabel="Keep them" onClose={onClose}>
      {(close) => (
        <div className="pause-card">
          <h2 className="display">Remove {player.name}?</h2>
          <p className="hint">They leave the party at once. They can join again with its code.</p>
          <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
            Keep them
            <EscHint />
          </button>
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              online.kick(player.id);
              close();
            }}
          >
            Remove from the party
          </button>
        </div>
      )}
    </Dialog>
  );
}

/** What stands in a player's way, in a few words: the songs they lack, an offset never set, a lost connection. */
const troubles = (m: Member, setSize: number) => {
  const missing = setSize - m.have.length;
  return [
    !m.connected ? 'Reconnecting…' : '',
    missing > 0 && setSize > 0 ? `Missing ${missing} ${missing === 1 ? 'song' : 'songs'}` : '',
    m.calibrated ? '' : 'Not calibrated',
  ].filter(Boolean);
};

/** The room's players as posters, each with the band member they play, and a free place while there is room. */
function Seats({
  party,
  me,
  host,
  settings,
  hints,
  onCopy,
  onDiscord,
}: {
  party: PartyState;
  me: Member;
  host: boolean;
  settings: Settings;
  hints: Hints;
  onCopy(): void;
  onDiscord(): void;
}) {
  const n = party.members.length;
  const [removing, setRemoving] = useState<Member | null>(null);
  const seats = useSeats(party.members.map((m) => m.id));
  const free = PARTY_MAX - n;
  const discord = '__TAURI_INTERNALS__' in window && !party.private;
  return (
    <>
      <PartyNews party={party} me={me.id} />
      <ul
        className="seats"
        ref={seats.ref}
        aria-label="Players"
        // Up to seven players and the free place stand in one row, more in two.
        style={{ ['--cols' as string]: n + 1 <= 8 ? Math.min(n + 1, PARTY_MAX) : Math.ceil(Math.min(n + 1, PARTY_MAX) / 2) }}
      >
        {party.members.map((m, i) => (
          <Seat
            key={m.id}
            id={m.id}
            i={i}
            part={m.part}
            look={m.avatar}
            lit={m.id === me.id}
            landed={seats.landed(m.id)}
            gone={!m.connected}
          >
            <span className="tile-text">
              <span className="tile-title player-name">{m.name}</span>
              <span className="player-pick">
                {[m.id === party.host ? 'Host' : '', m.id === me.id ? 'You' : ''].filter(Boolean).join('. ') || PART_LABEL[m.part]}
              </span>
              {!m.connected && <span className="player-notes">Reconnecting…</span>}
            </span>
            {host && m.id !== me.id && (
              <button
                type="button"
                className="icon-btn party-remove"
                aria-label={`Remove ${m.name} from the party`}
                onClick={() => setRemoving(m)}
              >
                <UserMinus strokeWidth={ICON_STROKE} aria-hidden />
              </button>
            )}
          </Seat>
        ))}
        {free > 0 && (
          <li className="seat-free" data-seat="free">
            <span className="player-name">Room for {['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][free] ?? free} more</span>
            <span className="player-pick">Friends join with the code</span>
            {/* Discord offers the party on the player's status; without it, a friend gets a line to paste. */}
            {discord ? (
              <button type="button" className="btn" data-action="party-discord" aria-pressed={settings.discordJoin} onClick={onDiscord}>
                {settings.discordJoin ? 'On your Discord' : 'Invite on Discord'}
                <Hint {...keysOf('party.discord')} {...hints} />
              </button>
            ) : (
              <button type="button" className="btn" onClick={onCopy}>
                Copy an invite
              </button>
            )}
          </li>
        )}
      </ul>
      {removing && <RemovePlayer player={removing} onClose={() => setRemoving(null)} />}
    </>
  );
}

/**
 * Leaving the party. The host's leaving ends it for everyone, so they hold it (its key too); everyone
 * else leaves with a press.
 */
function LeaveButton({ host, hints }: { host: boolean; hints: Hints }) {
  const key = keysOf('party.leave').kbd;
  // Quiet, in the head: it is the way out, not what the screen is for.
  if (host)
    return (
      <div className="party-end">
        <HoldButton
          label="Hold to end the party"
          hint={null}
          glyph={hints.mode !== 'pad' ? <Hint kbd={key} {...hints} /> : undefined}
          tone="danger"
          holdKey={key}
          autoFocus={false}
          glyphStyle={hints.style}
          onComplete={() => online.leaveParty()}
        />
      </div>
    );
  return (
    <button type="button" className="btn" data-action="party-leave" data-sfx="back" onClick={() => online.leaveParty()}>
      Leave
      <Hint kbd={key} {...hints} />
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
    { ...backAction(onBack), bar: false },
    copyAction,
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
            label: party.private ? 'Let friends on Discord join' : 'Only friends with the code',
            icon: party.private ? LockOpen : Lock,
            ...keysOf('party.private'),
            bar: '__TAURI_INTERNALS__' in window,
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
    <>
      <PageHead title="Your party" hints={hints} onBack={onBack}>
        <span className="party-code-word">Party code</span>
        <span className="party-code-text">{party.code}</span>
        <button type="button" className="btn" data-action="party-copy" onClick={copyPartyInvite}>
          Copy invite
          <Hint {...keysOf('party.copy')} {...hints} />
        </button>
        <LeaveButton host={host} hints={hints} />
      </PageHead>
      <div className="party-room">
        <Seats
          party={party}
          me={me}
          host={host}
          settings={settings}
          hints={hints}
          onCopy={copyPartyInvite}
          onDiscord={() => onSettings({ discordJoin: !settings.discordJoin })}
        />
        <h2 className="room-title">{host ? 'What do you play?' : `${hostName} picks what to play`}</h2>
        <div className="mode-cards" data-nav-group="modes">
          {PARTY_MODES.map((m, i) => {
            const { label, cap, binding } = MODES[m];
            const note = fit(m);
            return (
              <button
                key={m}
                type="button"
                className="mode-card"
                data-mode={m}
                data-action={`party-mode-${m}`}
                data-autofocus={i === 0 && host ? true : undefined}
                style={{ ['--i' as string]: i }}
                disabled={!host}
                onClick={() => online.setMode(m)}
              >
                {m === 'versus' ? <Grooves /> : <img className="mode-picture" src={ringPicture} alt="" draggable={false} />}
                <span className="mode-words">
                  <span className="mode-name">{label}</span>
                  <span className="mode-cap">{cap}</span>
                  {note && <span className="mode-note">{note}</span>}
                </span>
                {host && <Hint {...keysOf(binding)} {...hints} />}
              </button>
            );
          })}
        </div>
      </div>
    </>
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
  /** The player the host is about to remove. */
  const [removing, setRemoving] = useState<Member | null>(null);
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
  // The way back goes one step at a time: the host came here from choosing the mode, so that is what
  // it goes back to (and from there to the Online tab). Not while a song of the party is played.
  const toModes = host && !watching;
  const back = toModes ? changeMode : onBack;

  const everyoneReady = party.members.every((m) => m.ready || !m.connected);
  const nextSong = party.set[nextIndex];
  const canStart = host && !watching && !!nextSong && playable(nextSong.id);
  // Whether the host has the next song: everyone plays their charts, so without it nothing starts.
  const hostHas =
    !!nextSong && (host ? playable(nextSong.id) : !!party.members.find((m) => m.id === party.host)?.have.includes(nextSong.id));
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
    { ...backAction(back), bar: false },
    copyAction,
    {
      id: 'party-ready',
      label: me.ready ? 'Not ready' : 'Ready',
      icon: Check,
      ...keysOf('party.ready'),
      bar: false,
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

  // The notes the player has on their part over the set, once every song of it is here to be counted.
  const [notes, setNotes] = useState<number | null>(null);
  const countKey = party.set.every((x) => library.has(x.id)) ? partyKey : '';
  useEffect(() => {
    setNotes(null);
    if (!countKey) return;
    let live = true;
    void Promise.all(countKey.split(',').map((id) => analysisManager.chart(id, me.part, me.difficulty)))
      .then((charts) => live && setNotes(charts.reduce((t, c) => t + (c?.notes.length ?? 0), 0)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [countKey, me.part, me.difficulty]);

  const waiting = party.members.filter((m) => !m.ready && m.connected && m.id !== me.id);
  const readyWords = !me.ready
    ? 'Ready'
    : counting
      ? 'Ready'
      : waiting.length === 1
        ? `Ready. Waiting for ${waiting[0].name}`
        : waiting.length > 1
          ? `Ready. Waiting for ${waiting.length} players`
          : 'Ready';
  const canPick = (host || everyone) && !sd?.rotation;
  const hostName = party.members.find((m) => m.id === party.host)?.name ?? 'The host';

  const head = (
    <>
      {host && (
        <button type="button" className="btn" data-action="party-change-mode" disabled={watching} onClick={changeMode}>
          Other mode
          <Hint {...keysOf('party.changeMode')} {...hints} />
        </button>
      )}
      <CodeTag party={party} hints={hints} onCopy={copyPartyInvite} />
      <LeaveButton host={host} hints={hints} />
    </>
  );
  const partSeg = (
    <Seg
      label="Your part"
      value={me.part}
      options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p], disabled: !!locked && p !== locked }))}
      onPick={(p) => choose(p, me.difficulty)}
    />
  );
  const diffSeg = (
    <Seg
      label="Your difficulty"
      value={me.difficulty}
      options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
      onPick={(d) => choose(me.part, d)}
    />
  );
  const calibrate = !calibrated && (
    <p className="party-calibrate">
      <span>Your audio offset was never set on this output, and scores are compared here.</span>
      <button type="button" className="btn" data-action="party-calibrate" onClick={() => setCalibrating(true)}>
        Calibrate
        <Hint {...keysOf('party.calibrate')} {...hints} />
      </button>
    </p>
  );
  const go = (
    <div className="party-go">
      <button
        type="button"
        className={`btn big ${me.ready ? 'is-ready' : 'primary'}`}
        data-action="party-ready"
        data-autofocus
        onClick={toggleReady}
      >
        {readyWords}
        <Hint {...keysOf('party.ready')} {...hints} />
      </button>
      {host ? (
        <HoldButton
          label={counting && left !== null ? `Starts in ${left}` : 'Start now'}
          hint={
            watching
              ? 'A song is playing'
              : !nextSong
                ? 'Pick the songs first'
                : !playable(nextSong.id)
                  ? 'You need this song, with notes: everyone plays your charts'
                  : everyoneReady
                    ? `Hold to start ${nextSong.title}`
                    : 'Hold to start without the rest'
          }
          disabled={!canStart}
          autoFocus={false}
          glyph={pad ? <PadGlyph input={confirmInput(hints.style)} style={hints.style} /> : undefined}
          glyphStyle={hints.style}
          onComplete={() => onStartSong(nextIndex)}
        />
      ) : (
        <p className="party-wait" role="status">
          {counting && left !== null
            ? `${nextSong?.title ?? 'The song'} starts in ${left}`
            : `${hostName} starts each song${nextSong && !hostHas ? ', and needs this one first.' : ' once everyone is ready.'}`}
        </p>
      )}
    </div>
  );
  const calibration = calibrating && (
    <Calibration
      onDone={(ms) => {
        setCalibrating(false);
        if (ms !== null) onSettings({ offsetMs: ms, calibratedOn: settings.outputDevice });
      }}
    />
  );

  const wrong = songNotes({ party, library, serverOn, transfers, held });
  /** What both lobbies are given. */
  const shared = {
    party,
    me,
    host,
    hints,
    library,
    left: counting ? left : null,
    nextIndex,
    partSeg,
    diffSeg,
    board: watching && <PartyBoardPanel s={s} party={party} hints={hints} />,
    notes: (wrong.length > 0 || calibrate) && (
      <div className="sd-notes">
        {wrong}
        {calibrate}
      </div>
    ),
    go,
    onPickSongs: canPick ? onPickSongs : undefined,
    troubles: (m: Member) => troubles(m, party.set.length),
    onRemove: setRemoving,
  };

  let lobby;
  if (sd) {
    const onePart = sd.part ?? me.part;
    const rules: Rule[] = [
      {
        id: 'party-hits',
        binding: 'party.hits',
        on: sd.hits,
        label: 'Hits',
        text: 'Your overdrive fogs the highway of the player just above you, and halves their multiplier.',
        run: toggleHits,
      },
      {
        id: 'party-one-part',
        binding: 'party.onePart',
        on: !!sd.part,
        label: 'One part',
        text: sd.part ? `Everyone plays ${PART_LABEL[onePart].toLowerCase()}.` : 'Off: everyone plays the part they like.',
        run: toggleOnePart,
      },
      {
        id: 'party-rotation',
        binding: 'party.rotation',
        on: sd.rotation,
        label: 'Server’s rotation',
        text: `The songs ${s.info?.name ?? 'the server'} has on, instead of the host’s.`,
        run: toggleRotation,
      },
    ];
    lobby = <ShowdownLobby {...shared} rules={rules} />;
  } else lobby = <VersusLobby {...shared} notesInSet={notes} onEveryonePicks={toggleEveryone} />;

  return (
    <>
      <header className="page-head sub-head">
        <PageBack hints={hints} onBack={back} label={toModes ? 'Other mode' : 'Back'} />
        <div className="head-end">{head}</div>
      </header>
      <PartyNews party={party} me={me.id} />
      {lobby}
      {removing && <RemovePlayer player={removing} onClose={() => setRemoving(null)} />}
      {calibration}
    </>
  );
}

/**
 * What there is to say about the set's songs for this player: which are missing, and how they are
 * coming. Songs with the same thing to say share a line, so a long set does not push the lobby off
 * the screen; songs everyone has say nothing.
 */
function songNotes({
  party,
  library,
  serverOn,
  transfers,
  held,
}: {
  party: PartyState;
  library: Map<string, SongMeta>;
  serverOn: boolean;
  transfers: Record<string, Transfer | undefined>;
  /** Songs downloaded for this party only: they go when the player leaves, unless they keep them. */
  held: Record<string, unknown>;
}): React.ReactNode[] {
  const groups = new Map<string, SetSong[]>();
  const having = (song: SetSong) => party.members.filter((m) => m.have.includes(song.id)).length;
  for (const song of party.set) {
    const kind =
      transfers[song.id]?.state ??
      (!library.has(song.id) ? 'lacking' : held[song.id] ? 'held' : having(song) < party.members.length ? 'some' : null);
    if (kind) groups.set(kind, [...(groups.get(kind) ?? []), song]);
  }
  return [...groups].map(([kind, songs]) => {
    const one = songs.length === 1;
    const [it, comes] = one ? ['it', 'It comes'] : ['them', 'They come'];
    let said: React.ReactNode;
    if (kind === 'getting') {
      const far = (x: SetSong) => {
        const now = transfers[x.id];
        return now?.state === 'getting' ? now.done : 0;
      };
      const done = songs.reduce((sum, x) => sum + far(x), 0) / songs.length;
      said = (
        <>
          Coming to you, {Math.round(done * 100)}%
          <span className="transfer-bar" style={{ ['--done' as string]: done }} aria-hidden />
        </>
      );
    } else if (kind === 'sending') said = `Sending ${it} to the players who lack ${it}…`;
    else if (kind === 'failed') {
      const first = transfers[songs[0].id];
      said = (
        <>
          <span className="warn">{first?.state === 'failed' && first.message}</span>
          <button type="button" className="link" onClick={() => songs.forEach((x) => partySongs.retry(x.id))}>
            Try again
          </button>
        </>
      );
    } else if (kind === 'lacking')
      said = serverOn
        ? `You lack ${it}. ${comes} from the host’s game, unless they keep their songs to themselves.`
        : `You lack ${it}, and this server does not pass songs on. Add ${it} yourself, or sit ${it} out.`;
    else if (kind === 'held')
      said = (
        <>
          Here for this party.
          <button type="button" className="link" onClick={() => songs.forEach((x) => void partySongs.keep(x.id))}>
            Keep {it}
          </button>
        </>
      );
    else said = one ? `${having(songs[0])} of ${party.members.length} have it` : 'Not everyone has them yet.';
    return (
      <p key={kind} className="sd-song-note">
        <b title={songs.map((x) => x.title).join(', ')}>
          {songs.length > 2 ? `${songs.length} songs` : songs.map((x) => x.title).join(' and ')}
        </b>{' '}
        {said}
      </p>
    );
  });
}

/* While a song plays ---------------------------------------------------------------------- */

const nameOf = (party: PartyState | null, id: string) => party?.members.find((m) => m.id === id)?.name ?? 'Left';

/** Whether a player still in the song lost their connection: their score stands still until they are back. */
const isAway = (party: PartyState | null, l: BoardLine) =>
  !l.done && !l.out && party?.members.find((m) => m.id === l.id)?.connected === false;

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
          away={isAway(s.party, l)}
          target={!!mine?.aim && mine.aim === l.id}
          threat={l.aim === me}
        />
      ))}
      {showdown && <li className="party-board-left dim">{all.filter((l) => !l.out).length} playing</li>}
    </ol>
  );
}

/** A player's badge: their character's face, or a disc with their initial for who chose none (in their colours, or violet). */
export function PlayerFace({ id, className = '' }: { id: string; className?: string }) {
  const m = online.snapshot().party?.members.find((x) => x.id === id);
  const theirs = m?.avatar?.custom;
  if (theirs)
    return (
      <span className={`sd-face who ${className}`} style={{ background: m.avatar?.top ?? '#b9a4ff' }} aria-hidden>
        <ServerFace id={theirs} />
      </span>
    );
  const who = m?.avatar?.character;
  if (who)
    return (
      <span className={`sd-face who ${className}`} style={{ background: m.avatar?.top ?? '#b9a4ff' }} aria-hidden>
        <img src={characterOf(who).face} alt="" draggable={false} />
      </span>
    );
  const top = m?.avatar?.top ?? '#5b3ee0';
  const bottom = m?.avatar?.bottom ?? '#ff4d9d';
  return (
    <span className={`sd-face ${className}`} style={{ background: `linear-gradient(140deg, ${top}, ${bottom})` }} aria-hidden>
      {(m?.name ?? '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

/**
 * A Showdown's board at the bottom right: big pills, the leader under a crown, then the players
 * around you, yours in violet, and the cut line with how far above
 * (+) or below (−) it you are. (By touch PlaceCard stands in for the board.) The pills glide to their new places as the order changes.
 */
function ShowdownBoard({ me }: { me: string }) {
  const s = useOnline();
  const board = useSyncExternalStore(online.subscribeBoard, online.board);
  const listRef = useRef<HTMLOListElement>(null);
  const { ranked, at, cut, safe, margin } = standing(board?.lines ?? [], me, s.party?.cut);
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
  // The leader, then the two above you and the one below (more when you lead).
  const shown = new Set<number>([0]);
  if (at >= 0) for (let i = Math.max(0, at - 2); i <= Math.min(ranked.length - 1, at + 1); i++) shown.add(i);
  else for (let i = 1; i < Math.min(4, ranked.length); i++) shown.add(i);
  const rows = [...shown].sort((a, b) => a - b);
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
      <li
        key={l.id}
        data-id={l.id}
        className={`sd-row ${l.id === me ? 'me' : ''} ${i === 0 ? 'lead' : ''} ${l.hit ? 'hit' : ''} ${isAway(s.party, l) ? 'away' : ''}`}
      >
        <span className="sd-rank num">{i + 1}</span>
        <span className="sd-pill">
          <span className="sd-who">
            <span className="sd-name">
              {!!mine?.aim && mine.aim === l.id && (
                <Crosshair className="aim" strokeWidth={ICON_STROKE} aria-label="Your Strike would hit them" />
              )}
              {l.aim === me && <Swords className="aim" strokeWidth={ICON_STROKE} aria-label="Their Strike would hit you" />}
              {isAway(s.party, l) && <WifiOff className="aim" strokeWidth={ICON_STROKE} aria-label="Reconnecting" />}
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
    </>
  );
}

function BoardRow({
  l,
  rank,
  name,
  me,
  away,
  target,
  threat,
}: {
  l: BoardLine;
  rank: number;
  name: string;
  me: boolean;
  /** Their connection is gone for now. */
  away: boolean;
  /** Showdown: your Strike would hit this player. */
  target?: boolean;
  /** Showdown: this player's Strike would hit you. */
  threat?: boolean;
}) {
  return (
    <li className={`party-board-row ${me ? 'me' : ''} ${l.out ? 'out' : ''} ${away ? 'away' : ''} ${l.hit ? 'hit' : ''}`}>
      <span className="num rank">{rank}</span>
      <span className="party-name">
        {target && <Crosshair className="aim" strokeWidth={ICON_STROKE} aria-label="Your Strike would hit them" />}
        {threat && <Swords className="aim" strokeWidth={ICON_STROKE} aria-label="Their Strike would hit you" />} {name}
      </span>
      <span className="num">{l.score.toLocaleString()}</span>
      <span className="dim num">{l.done ? 'done' : l.out ? 'left' : away ? 'reconnecting' : l.hit ? 'hit' : `${l.streak} streak`}</span>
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

/** Through the song before the others: their scores as they come in, until the results are made. */
function WaitingForScores({ party, me, settings, onBack }: PartyProps & { me: Member }) {
  const hints = useHints(settings);
  const board = useSyncExternalStore(online.subscribeBoard, online.board);
  const host = party.host === me.id;
  const song = party.set[party.songIndex];
  const lines = board?.lines ?? [];
  const left = lines.filter((l) => l.id !== me.id && !l.done && !l.out);
  const ranked = party.showdown
    ? standing(lines, me.id, party.cut).ranked
    : lines.filter((l) => !l.out || l.score > 0).sort((a, b) => b.score - a.score);
  useActions([
    { ...backAction(onBack), bar: false },
    { id: 'party-cheer', label: 'Cheer', icon: Megaphone, ...keysOf('party.cheer'), bar: false, run: () => online.cheer() },
    ...leaveAction(host),
  ]);
  return (
    <div className="scores-wait">
      <header className="podium-head">
        <PageBack hints={hints} onBack={onBack} label="Main menu" text="Main menu" />
        <span className="dark-tag">
          Song {party.songIndex + 1} of {party.set.length}, {song?.title}
        </span>
        <LeaveButton host={host} hints={hints} />
      </header>
      <h1 className="podium-title" role="status">
        {left.length === 1
          ? `Waiting for ${nameOf(party, left[0].id)}`
          : left.length
            ? `Waiting for ${left.length} players`
            : 'Adding up the scores'}
      </h1>
      <ol className="party-board" aria-label="Scores">
        {ranked.map((l, i) => (
          <BoardRow key={l.id} l={l} rank={i + 1} name={nameOf(party, l.id)} me={l.id === me.id} away={isAway(party, l)} />
        ))}
      </ol>
      {left.length > 0 && (
        <button type="button" className="btn" data-action="party-cheer" data-autofocus onClick={() => online.cheer()}>
          <Megaphone strokeWidth={ICON_STROKE} aria-hidden />
          Cheer them on
          <Hint {...keysOf('party.cheer')} {...hints} />
        </button>
      )}
    </div>
  );
}

/* After a song ----------------------------------------------------------------------------- */

function PartyResults({ party, s, settings, onBack, onStartSong, library }: PartyProps & { me: Member }) {
  const hints = useHints(settings);
  const me = s.account!.id;
  const host = party.host === me;
  const results = party.results.find((r) => r.songIndex === party.songIndex);
  const last = party.songIndex + 1 >= party.set.length;
  const song = party.set[party.songIndex];
  const next = () => onStartSong(party.songIndex + 1);
  const lobby = () => online.backToLobby();

  useActions([
    // The host's way back from a result is the lobby; the others follow the host, and can only go to the menu.
    host ? { ...backAction(lobby), label: 'Back to the lobby' } : backAction(onBack),
    ...(host && !last ? [{ id: 'party-next', label: 'Next song', icon: SkipForward, ...keysOf('party.next'), bar: false, run: next }] : []),
    ...(host ? [{ id: 'party-lobby', label: 'Back to the lobby', icon: Undo2, ...keysOf('party.lobby'), bar: false, run: lobby }] : []),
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
      <header className="podium-head">
        <span className="wordmark">Soundwave</span>
        <span className="dark-tag">
          {whole ? `Versus, ${party.set.length} songs` : `Song ${party.songIndex + 1} of ${party.set.length}, ${song?.title}`}
        </span>
      </header>
      <Podium places={places} />
      <div className="podium-main">
        <h1 className="podium-title">{first ? (first.id === me ? 'You take it' : `${first.name} takes it`) : 'Nobody finished'}</h1>
        {lines.length > 0 && <p className="podium-line">{lines.join(' ')}</p>}
        <div className="podium-tables">
          {whole ? (
            <SetTable party={party} ranked={ranked} me={me} library={library} />
          ) : (
            results && <ResultTable lines={results.lines} me={me} />
          )}
        </div>
        <div className="podium-actions">
          {host ? (
            <>
              {!last && (
                <button type="button" className="btn primary big" data-action="party-next" data-autofocus onClick={next}>
                  Next song
                  <Hint {...keysOf('party.next')} {...hints} />
                </button>
              )}
              <button
                type="button"
                className={`btn big ${last ? 'primary' : ''}`}
                data-action="party-lobby"
                data-autofocus={last || undefined}
                onClick={lobby}
              >
                Back to the lobby
                <Hint {...keysOf('party.lobby')} {...hints} />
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

/** The set song by song: a column for each of the first four (and you), each song's best on black. */
function SetTable({
  party,
  ranked,
  me,
  library,
}: {
  party: PartyState;
  ranked: { id: string; name: string }[];
  me: string;
  library: Map<string, SongMeta>;
}) {
  const at = ranked.findIndex((r) => r.id === me);
  const cols = ranked.filter((_, i) => i < (at >= 4 ? 3 : 4) || i === at);
  return (
    <table className="set-table">
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Song</span>
          </th>
          {cols.map((c) => (
            <th key={c.id} scope="col">
              {c.id === me ? 'You' : c.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {party.set.map((song, i) => {
          const lines = party.results.find((r) => r.songIndex === i)?.lines ?? [];
          const top = Math.max(0, ...lines.map((l) => l.result?.score ?? 0));
          return (
            <tr key={song.id}>
              <th scope="row">{posterTitle(library.get(song.id)?.title ?? song.title, song.artist)}</th>
              {cols.map((c) => {
                const score = lines.find((l) => l.id === c.id)?.result?.score;
                return (
                  <td key={c.id}>
                    {score === undefined ? '–' : <span className={score === top ? 'best' : ''}>{score.toLocaleString()}</span>}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
