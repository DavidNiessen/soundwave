/**
 * A party as people: the seats its players take, each on a card with who they are on stage, and the
 * podium the best three end up on.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Part } from '@soundwave/core/chart/types';
import type { Avatar, PartyState } from '@soundwave/core/net/protocol';
import { Figure, Grooves } from './MatchArt';
import { usePlayerPicture } from './playerPicture';

const still = () => document.documentElement.dataset.motion === 'reduced';

/**
 * A player as drawn: their character in their colours, at the part they play. Until that picture is
 * there the place stays empty (it takes a moment, once); without a look it is the part's band member.
 */
export function PlayerFigure({ part, look }: { part: Part; look?: Avatar | null }) {
  const picture = usePlayerPicture(part, look);
  if (picture === undefined) return null;
  if (picture === null) return <Figure who={part} />;
  return <img className="figure taken" data-who={part} src={picture} alt="" draggable={false} />;
}

/**
 * The seats' motion. Those there on the first look come up with the screen; a player who joins later
 * lands in their place while the others make room, and those left close the gap when one leaves.
 * `landed` says whether a seat's player came later; `ref` goes on the list, `data-seat` on each seat.
 */
export function useSeats(ids: string[]) {
  const ref = useRef<HTMLUListElement>(null);
  const first = useRef<Set<string> | null>(null);
  first.current ??= new Set(ids);
  const was = useRef(new Map<string, { x: number; y: number }>());
  const key = ids.join();
  useLayoutEffect(() => {
    const now = new Map<string, { x: number; y: number }>();
    for (const el of ref.current?.querySelectorAll<HTMLElement>('[data-seat]') ?? []) {
      const id = el.dataset.seat!;
      const at = { x: el.offsetLeft, y: el.offsetTop };
      now.set(id, at);
      const from = was.current.get(id);
      if (!from || still() || (from.x === at.x && from.y === at.y)) continue;
      el.animate([{ translate: `${from.x - at.x}px ${from.y - at.y}px` }, { translate: '0 0' }], {
        duration: 380,
        easing: 'cubic-bezier(0.77, 0, 0.175, 1)',
      });
    }
    was.current = now;
  }, [key]);
  return { ref, landed: (id: string) => !first.current!.has(id) };
}

/** "Wren joined the party", said for a moment to everyone already in it. */
export function PartyNews({ party, me }: { party: PartyState; me: string }) {
  const seen = useRef<Map<string, string> | null>(null);
  const [news, setNews] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    const now = new Map(party.members.map((m) => [m.id, m.name]));
    const before = seen.current;
    seen.current = now;
    if (!before) return;
    const came = [...now].filter(([id]) => !before.has(id) && id !== me).map(([, name]) => name);
    const went = [...before].filter(([id]) => !now.has(id)).map(([, name]) => name);
    const who = came.length ? came : went;
    if (!who.length) return;
    const names = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0];
    setNews({ text: `${names} ${came.length ? 'joined' : 'left'} the party`, key: performance.now() });
  }, [party.members, me]);
  useEffect(() => {
    if (!news) return;
    const t = window.setTimeout(() => setNews(null), 2600);
    return () => clearTimeout(t);
  }, [news]);
  return (
    <div className="party-news" role="status">
      {news && <span key={news.key}>{news.text}</span>}
    </div>
  );
}

/** A seat: the player's card. `lit` lights it violet (this player in the room, whoever is ready in a lobby). */
export function Seat({
  id,
  i,
  part,
  look,
  lit,
  landed,
  gone,
  children,
}: {
  id: string;
  i: number;
  part: Part;
  look?: Avatar | null;
  lit: boolean;
  landed: boolean;
  gone: boolean;
  children: ReactNode;
}) {
  return (
    <li
      className={`tile poster seat ${lit ? 'lit' : ''} ${landed ? 'landed' : ''} ${gone ? 'gone' : ''}`}
      data-seat={id}
      style={{ ['--i' as string]: Math.min(i, 5) }}
    >
      <Grooves />
      {/* Keyed by part: changing it brings the other band member on. */}
      <span className="seat-figure" key={part} aria-hidden>
        <PlayerFigure part={part} look={look} />
      </span>
      {children}
    </li>
  );
}

export interface Place {
  id: string;
  name: string;
  part: Part;
  look?: Avatar | null;
  score: number | null;
}

/** The best three on their steps: third comes up first, the winner last, each carried by their step. */
export function Podium({ places }: { places: Place[] }) {
  return (
    <ol className="podium" aria-label="The podium" data-n={Math.min(3, places.length)}>
      {places.slice(0, 3).map((p, i) => (
        <li key={p.id} className="podium-step" data-place={i + 1}>
          <PlayerFigure part={p.part} look={p.look} />
          <span className="podium-block">
            <span className="podium-place num">{i + 1}</span>
            <span className="podium-name">{p.name}</span>
            {p.score !== null && <span className="podium-score num">{p.score.toLocaleString()}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
