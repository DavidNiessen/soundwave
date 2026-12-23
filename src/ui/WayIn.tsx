/**
 * The way onto a Soundwave server, shared by the Online tab signed out and the Play together screen:
 * the field that takes an address or anything a friend can send, what it was read as, the servers
 * the player has been on, and the rest it may ask for.
 */
import { ClipboardPaste, X } from 'lucide-react';
import { useState, type ReactNode, type Ref } from 'react';
import { dropServer, knownServers, online, readWayIn } from '../net/client';
import { ICON_STROKE } from './icons';
import { Figure, type Who } from './MatchArt';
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
      return { text: null };
  }
}

/** The field for a server's address or an invite, with Paste beside it. */
export function WayInField({ value, onChange, inputRef }: { value: string; onChange(v: string): void; inputRef?: Ref<HTMLInputElement> }) {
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
        Server address or invite link
      </label>
      <div className="way-bar">
        <span className="way-input" data-ring-box>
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
      </div>
      <p id="way-read" className={`way-read ${read.warn ? 'warn' : ''}`} aria-live="polite" hidden={!read.text}>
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

/** What was typed on the Online tab, taken along to the Play together screen, which signs in with it. */
export interface WayDraft {
  name: string;
  password: string;
  code: string;
}
let draft: WayDraft | null = null;
export const leaveDraft = (d: WayDraft) => void (draft = d);
export const readDraft = () => draft;
export const dropDraft = () => void (draft = null);

/** The name and what the server may ask for, on the same page as its address, so most join with one press. */
export function WayFields({ value, onChange }: { value: WayDraft; onChange(v: WayDraft): void }) {
  /** Whoever set the server up has a code for it, and nobody else needs the field. */
  const [own, setOwn] = useState(!!value.code);
  return (
    <>
      <div className="way-pair">
        <label className="way-field">
          <span className="way-label">Your name here</span>
          <span className="way-input" data-ring-box>
            <input
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              maxLength={24}
              placeholder="What the others see"
              autoComplete="nickname"
              spellCheck={false}
            />
          </span>
        </label>
        <label className="way-field">
          <span className="way-label">The server’s password</span>
          <span className="way-input" data-ring-box>
            <input
              type="password"
              value={value.password}
              placeholder="Only if it asks"
              autoComplete="off"
              onChange={(e) => onChange({ ...value, password: e.target.value })}
            />
          </span>
        </label>
      </div>
      {own && (
        <label className="way-field">
          <span className="way-label">Set-up code the server printed</span>
          <span className="way-input" data-ring-box>
            <input value={value.code} spellCheck={false} autoFocus onChange={(e) => onChange({ ...value, code: e.target.value })} />
          </span>
        </label>
      )}
      <button
        type="button"
        className="text-link way-own-link"
        onClick={() => {
          setOwn(!own);
          if (own) onChange({ ...value, code: '' });
        }}
      >
        {own ? 'I am joining someone else’s server' : 'I am setting up this server'}
      </button>
    </>
  );
}

/** The bright scene the way in stands on: what to do in large at the left, the band at the right. */
export function WayScene({ who = 'band', title, lead, children }: { who?: Who; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <div className="way-scene">
      <Figure who={who} />
      <section className="way-text" aria-label={title}>
        <h2 className="way-title" data-long={title.length > 16 || undefined}>
          {title}
        </h2>
        {lead && <p className="way-lead">{lead}</p>}
        {children}
      </section>
    </div>
  );
}
