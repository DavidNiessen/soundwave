/**
 * The way onto a Soundwave server: three doors that fill the screen, for how the player got here (a
 * friend's invite, a server's address, or an account they already have). The one they open makes
 * room for itself and asks one thing at a time, in type as large as the screen has room for. The
 * Online tab signed out and the Play together screen are both this scene, so going from one to the
 * other looks like the next question.
 */
import { ArrowLeft, ClipboardPaste, KeyRound, LogIn, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react';
import { keysOf } from '../input/bindings';
import { getInputMode } from '../input/inputMode';
import { dropServer, knownServers, online, readWayIn } from '@soundwave/client/client';
import { EnterHint, EscHint, Hint, useActions, type Action, type useHints } from './actions';
import { bringBackIdentity } from './IdentityDialog';
import { ICON_STROKE } from './icons';
import { Figure, type Who } from './MatchArt';
import { notify } from './notify';

export const hostOf = (server: string) => server.replace(/^https?:\/\//, '');

/**
 * Takes what was typed or pasted and goes there. A party's invite also joins the party once the
 * player is signed in. Throws a sentence for the player.
 */
export async function takeWayIn(text: string, onPartyInvite: (server: string, code: string) => void): Promise<void> {
  const way = readWayIn(text);
  if (way?.kind === 'recovery') return online.recover(way.server, way.code);
  if (way?.kind === 'invite') return online.useInvite({ server: way.server, invite: way.code });
  if (way?.kind === 'party') return onPartyInvite(way.server, way.code);
  if (way?.kind === 'code')
    throw new Error(`${way.code} is a party’s code. Join the server the party is on first: ask your friend for its address or an invite.`);
  await online.choose(text);
}

/** What the text on the line is, said before anything is sent. */
function reading(text: string): { text: ReactNode; warn?: boolean } | null {
  const way = text.trim() ? readWayIn(text) : null;
  switch (way?.kind) {
    case 'invite':
      return { text: <>An invite to {hostOf(way.server)}. It lets you in.</> };
    case 'recovery':
      return { text: <>A recovery link. It brings your account on {hostOf(way.server)} back.</> };
    case 'party':
      return {
        text: (
          <>
            Party {way.code} on {hostOf(way.server)}. You join it once you are signed in.
          </>
        ),
      };
    case 'code':
      return { text: 'That is a party’s code. Join its server first: ask your friend for the address.', warn: true };
    case 'address':
      return { text: <>Connects to {hostOf(way.server)}. Nothing is sent before you go on.</> };
    default:
      return null;
  }
}

/** The doors, left to right. */
export type Door = 'invited' | 'address' | 'before';
const DOORS: { id: Door; title: string; cap: string; who: Who }[] = [
  { id: 'invited', title: 'I was invited', cap: 'A friend sent you a link.', who: 'duo' },
  {
    id: 'address',
    title: 'I know the address',
    cap: 'Parties, leaderboards and shared songs live on a server that you or a friend runs.',
    who: 'lead',
  },
  { id: 'before', title: 'I’ve been here before', cap: 'Bring your account back.', who: 'bass' },
];

/** The door the player came in by, for the questions that follow on the Play together screen. */
let cameBy: Door = 'address';
export const doorTaken = () => cameBy;

/** The scene: `children` is what the open door asks. Without `onOpen` the other doors stay shut. */
export function Doors({ open, onOpen, children }: { open: Door | null; onOpen?(door: Door): void; children?: ReactNode }) {
  return (
    <div className="doors" data-open={open ?? undefined}>
      {DOORS.map((d) => (
        <section key={d.id} className={`door ${open === d.id ? 'open' : ''}`} data-door={d.id} aria-label={d.title}>
          <Figure who={d.who} />
          <h2 className="door-title">{d.title}</h2>
          <p className="door-cap">{d.cap}</p>
          {open === d.id ? (
            <div className="door-in">{children}</div>
          ) : (
            onOpen && (
              <button
                type="button"
                className="door-press"
                aria-label={`${d.title}. ${d.cap}`}
                data-autofocus={(!open && d.id === 'address') || undefined}
                onClick={() => onOpen(d.id)}
              />
            )
          )}
        </section>
      ))}
    </div>
  );
}

type LineProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  id: string;
  label: ReactNode;
  value: string;
  onChange(v: string): void;
  /** What is typed here is often copied from a chat: a button pastes it. */
  pastes?: boolean;
};

/** One question: what is asked, and the answer in type that gets smaller as it gets longer. */
export function DoorLine({ id, label, value, onChange, pastes, placeholder = '', ...rest }: LineProps) {
  const field = useRef<HTMLInputElement>(null);
  // Every question is a line of its own, so typing goes on in it by itself. By touch that would
  // throw the keyboard over the question before it is read.
  useEffect(() => {
    if (getInputMode() !== 'touch') field.current?.focus({ preventScroll: true });
  }, [id]);
  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) onChange(text);
      else notify.info('There is nothing to paste. Copy the address or invite first.');
    } catch {
      notify.info('The game may not read what you copied. Click the line and paste it there.');
    }
  };
  return (
    <div className="door-ask">
      <label htmlFor={id}>{label}</label>
      <span className="door-line" data-ring-box>
        <input
          {...rest}
          id={id}
          ref={field}
          value={value}
          placeholder={placeholder}
          aria-describedby="door-said"
          spellCheck={false}
          data-autofocus
          style={{ '--len': Math.max(8, (value || placeholder).length) } as CSSProperties}
          onChange={(e) => onChange(e.target.value)}
        />
      </span>
      {pastes &&
        (value ? (
          <button type="button" className="door-small" onClick={() => onChange('')}>
            <X strokeWidth={ICON_STROKE} aria-hidden />
            Clear
          </button>
        ) : (
          // Only over HTTPS (and in the app) may a page read what was copied.
          typeof navigator.clipboard?.readText === 'function' && (
            <button type="button" className="door-small" onClick={() => void paste()}>
              <ClipboardPaste strokeWidth={ICON_STROKE} aria-hidden />
              Paste
            </button>
          )
        ))}
    </div>
  );
}

/** What the line was read as, or what is missing or went wrong. It keeps its place when empty. */
export function DoorSaid({ problem, children }: { problem?: string | null; children?: ReactNode }) {
  return (
    <p id="door-said" className={`door-said ${problem ? 'problem' : ''}`} role={problem ? 'alert' : undefined} aria-live="polite">
      {problem ?? children}
    </p>
  );
}

const LINES: Record<Door, { label: string; placeholder: string }> = {
  invited: { label: 'Your invite link', placeholder: 'Paste it here' },
  address: { label: 'Server address', placeholder: 'play.example.com' },
  before: { label: 'Recovery link', placeholder: 'https://…' },
};

interface WhereProps {
  hints: ReturnType<typeof useHints>;
  onPartyInvite(server: string, code: string): void;
  /** The server is found (or signed in to): what follows is the Play together screen's. */
  onServer(): void;
  /** An identity was brought back, for the server the player is on. */
  onIdentity?(): void;
  /** Leaves the scene with every door shut; without it, Back is left to the screen. */
  onBack?: Action;
  /** The door open at first, and the address on its line. */
  first?: Door | null;
  address?: string;
  /** The screen's own actions, kept beside these. */
  base?: Action[];
  /** At the foot of the address door. */
  foot?: ReactNode;
}

/** The first question: which server, by whichever door. */
export function WhereDoors({
  hints,
  onPartyInvite,
  onServer,
  onIdentity,
  onBack,
  first = null,
  address = '',
  base = [],
  foot,
}: WhereProps) {
  const s = online.snapshot();
  const [door, setDoor] = useState<Door | null>(first);
  const [text, setText] = useState(address);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [known, setKnown] = useState(knownServers);
  /** With servers to go back to, the line for a recovery link waits until it is asked for. */
  const [recovering, setRecovering] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pass, setPass] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const line = door === 'before' && known.length > 0 && !recovering ? null : door && LINES[door];

  const open = (d: Door | null) => {
    setDoor(d);
    setText(d === 'address' ? address : '');
    setProblem(null);
    setFile(null);
    setPass('');
    setRecovering(false);
    if (s.error) online.clearError();
  };
  const back = () => {
    if (file || (recovering && known.length)) {
      setFile(null);
      setRecovering(false);
      setProblem(null);
    } else open(null);
  };
  const run = async (task: () => Promise<void>) => {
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
  const go = (to: string) =>
    run(async () => {
      if (!to.trim())
        throw new Error(
          door === 'address'
            ? 'Type or paste the server’s address first.'
            : door === 'invited'
              ? 'Paste the invite first.'
              : 'Paste the recovery link first.',
        );
      await takeWayIn(to, onPartyInvite);
      cameBy = door ?? 'address';
      onServer();
    });
  /** Back to a server the player has been on. Signed out of it, they ask to sign in with this. */
  const goBackTo = (server: string) => {
    if (server === s.server) online.letIdentitySignIn();
    void go(server);
  };
  const unlock = () =>
    run(async () => {
      if (!pass) throw new Error('Type the passphrase you picked for the file.');
      const me = await bringBackIdentity(file!, pass);
      notify.success(`Welcome back${me.name ? `, ${me.name}` : ''}. Your accounts sign in with this identity now.`);
      cameBy = 'before';
      if (online.snapshot().server) (onIdentity ?? onServer)();
      // On a new device the game does not know yet which server to sign in to.
      else open('address');
    });
  const submit = () => {
    if (!busy) void (file ? unlock() : go(text));
  };

  useActions([
    ...base,
    ...(door
      ? [{ id: 'door-back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back' as const, bar: false, run: back }]
      : onBack
        ? [onBack]
        : []),
    ...(line || file ? [{ id: 'online-connect', label: 'Go on', icon: LogIn, ...keysOf('party.create'), bar: false, run: submit }] : []),
    {
      id: 'online-identity',
      label: 'Bring back an identity',
      icon: KeyRound,
      ...keysOf('party.backup'),
      bar: false,
      run: () => open('before'),
    },
  ]);

  const said = text && line ? reading(text) : null;
  return (
    <Doors open={door} onOpen={open}>
      <form
        className="door-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {door === 'before' && (
          <input
            ref={picker}
            type="file"
            accept=".soundwave-id,application/json"
            hidden
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPass('');
              setProblem(null);
              // The same file can be picked again after going back.
              e.target.value = '';
            }}
          />
        )}
        {file ? (
          <DoorLine
            id="door-pass"
            type="password"
            label={`The passphrase of ${file.name}`}
            value={pass}
            placeholder="••••••••"
            autoComplete="current-password"
            onChange={(v) => (setPass(v), setProblem(null))}
          />
        ) : (
          <>
            {door === 'before' && (
              <>
                {known.length > 0 && !recovering && (
                  <ul className="door-known" aria-label="Servers you have been on">
                    {known.map((k, i) => (
                      <li key={k.server}>
                        <button type="button" disabled={busy} data-autofocus={!i || undefined} onClick={() => goBackTo(k.server)}>
                          <b>{k.name}</b>
                          {k.name !== hostOf(k.server) && <span>{hostOf(k.server)}</span>}
                        </button>
                        <button
                          type="button"
                          className="door-drop"
                          aria-label={`Take ${k.name} off the list`}
                          onClick={() => (dropServer(k.server), setKnown(knownServers()))}
                        >
                          <X strokeWidth={ICON_STROKE} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {!recovering && (
                  <div className="door-buttons">
                    <button type="button" className="btn" data-action="online-identity" onClick={() => picker.current?.click()}>
                      Open my backup file
                      <Hint {...keysOf('party.backup')} {...hints} />
                    </button>
                    {!line && (
                      <button type="button" className="btn dark" onClick={() => setRecovering(true)}>
                        I have a recovery link
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {line && (
              <DoorLine
                key={door}
                id={`door-${door}`}
                label={door === 'before' && !recovering ? 'Or paste a recovery link' : line.label}
                value={text}
                placeholder={line.placeholder}
                autoCapitalize="off"
                autoComplete={door === 'address' ? 'url' : 'off'}
                pastes
                onChange={(v) => (setText(v), setProblem(null))}
              />
            )}
          </>
        )}
        <DoorSaid problem={problem ?? s.error ?? (said?.warn ? (said.text as string) : null)}>
          {busy && !line && !file ? 'Connecting…' : said?.text}
        </DoorSaid>
        <div className="door-buttons">
          {(line || file) && (
            <button type="submit" className="btn primary" data-action="online-connect" disabled={busy}>
              {busy ? 'One moment…' : file ? 'Unlock' : 'Next'}
              {!busy && <EnterHint />}
            </button>
          )}
          <button type="button" className="btn dark" data-sfx="back" onClick={back}>
            Back
            <EscHint />
          </button>
        </div>
        {door === 'address' && foot}
      </form>
    </Doors>
  );
}
