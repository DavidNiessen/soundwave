/**
 * The way onto a Soundwave server, shared by the Online tab signed out and the Play together screen:
 * the field that takes an address or anything a friend can send, what it was read as, the servers
 * the player has been on, and the steps from here to playing with friends.
 */
import { Check, ClipboardPaste, Server as ServerIcon, X } from 'lucide-react';
import { useState, type ReactNode, type Ref } from 'react';
import { dropServer, knownServers, online, readWayIn } from '../net/client';
import { ICON_STROKE } from './icons';
import { Figure, Grooves, type Who } from './MatchArt';
import { notify } from './notify';

const hostOf = (server: string) => server.replace(/^https?:\/\//, '');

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

/** What the text in the field is, said before anything is sent. */
function reading(text: string): { text: ReactNode; warn?: boolean } {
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
      return { text: <>Connects to {hostOf(way.server)}. Nothing is sent before you press Connect.</> };
    default:
      return { text: 'An address looks like play.example.com. An invite is the whole link you were sent.' };
  }
}

/** The field for a server's address or an invite, with Paste beside it. */
export function WayInField({
  value,
  onChange,
  inputRef,
  children,
}: {
  value: string;
  onChange(v: string): void;
  inputRef?: Ref<HTMLInputElement>;
  /** The button that goes there. */
  children: ReactNode;
}) {
  const read = reading(value);
  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) onChange(text);
      else notify.info('There is nothing to paste. Copy the address or invite first.');
    } catch {
      notify.info('The game may not read what you copied. Click the field and paste it there.');
    }
  };
  return (
    <div className="way-field">
      <label className="way-label" htmlFor="way-in">
        Server address or invite
      </label>
      <div className="way-bar">
        <span className="way-input" data-ring-box>
          <ServerIcon strokeWidth={ICON_STROKE} aria-hidden />
          <input
            id="way-in"
            ref={inputRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="play.example.com"
            aria-describedby="way-read"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="url"
            data-autofocus
          />
          {value ? (
            <button type="button" className="way-in-btn" aria-label="Clear the field" onClick={() => onChange('')}>
              <X strokeWidth={ICON_STROKE} aria-hidden />
            </button>
          ) : (
            // Only over HTTPS (and in the app) may a page read what was copied.
            typeof navigator.clipboard?.readText === 'function' && (
              <button type="button" className="way-in-btn" onClick={() => void paste()}>
                <ClipboardPaste strokeWidth={ICON_STROKE} aria-hidden />
                Paste
              </button>
            )
          )}
        </span>
        {children}
      </div>
      <p id="way-read" className={`way-read ${read.warn ? 'warn' : ''}`} aria-live="polite">
        {read.text}
      </p>
    </div>
  );
}

/** The servers the player has been on: a press goes back, the cross takes one off the list. */
export function KnownServers({ busy, onPick }: { busy: boolean; onPick(server: string): void }) {
  const [list, setList] = useState(knownServers);
  if (!list.length) return null;
  return (
    <div className="way-known" role="group" aria-label="Servers you have been on">
      <span className="way-label">Servers you have been on</span>
      <ul>
        {list.map((k) => (
          <li key={k.server}>
            <button type="button" className="way-known-go" disabled={busy} onClick={() => onPick(k.server)}>
              <span className="way-known-name">{k.name}</span>
              {k.name !== hostOf(k.server) && <span className="way-known-host">{hostOf(k.server)}</span>}
            </button>
            <button
              type="button"
              className="way-known-drop"
              aria-label={`Take ${k.name} off the list`}
              onClick={() => (dropServer(k.server), setList(knownServers()))}
            >
              <X strokeWidth={ICON_STROKE} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const STEPS: [string, string][] = [
  ['Join a server', 'A friend who runs one sends you its address or an invite.'],
  ['Pick your name', 'No email and no password: this device signs you in.'],
  ['Play together', 'Start a party, or type the code of a friend’s.'],
];

/** From here to playing with friends, with the step the player is at. */
export function WaySteps({ at }: { at: 1 | 2 }) {
  return (
    <ol className="way-steps" aria-label="How it works">
      {STEPS.map(([title, text], i) => {
        const done = i + 1 < at;
        return (
          <li key={title} className={done ? 'done' : i + 1 === at ? 'on' : ''} aria-current={i + 1 === at ? 'step' : undefined}>
            <span className="way-num">{done ? <Check strokeWidth={ICON_STROKE} aria-label="Done" /> : i + 1}</span>
            <span>
              <span className="way-step-title">{title}</span>
              <span className="way-step-text">{text}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The poster the way in stands on, with the steps and whatever else beside it. */
export function WayPoster({
  who,
  title,
  lead,
  children,
  side,
}: {
  who: Who;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
  side: ReactNode;
}) {
  return (
    <div className="way">
      <section className="poster lit way-poster" aria-label={title}>
        <Grooves />
        <Figure who={who} />
        <div className="way-text">
          <h2 className="way-title">{title}</h2>
          {lead && <p className="way-lead">{lead}</p>}
          {children}
        </div>
      </section>
      <aside className="way-side">{side}</aside>
    </div>
  );
}
