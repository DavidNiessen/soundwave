/**
 * A party as people: the seats its players take, each on a card with the band member they play, and
 * the podium the best three end up on. A look's colour is laid over the violet of the drawn figure,
 * so a player's card wears it as their band member does on stage.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Part } from '../chart/types';
import type { Avatar, PartyState } from '../net/protocol';
import { Figure, Grooves } from './MatchArt';

const still = () => document.documentElement.dataset.motion === 'reduced';

/** Which of a look's three colours the violet on each drawn figure stands for. */
const TONED: Record<Part, keyof Avatar> = { vocals: 'top', lead: 'top', bass: 'finish', drums: 'finish' };

/** A band member as drawn, in a player's look where they made one. */
export function PlayerFigure({ part, look, id }: { part: Part; look?: Avatar | null; id: string }) {
  const color = look?.[TONED[part]];
  if (!color) return <Figure who={part} />;
  const filter = `tone-${id.replace(/[^\w-]/g, '')}-${part}`;
  const [r, g, b] = [1, 3, 5].map((i) => ((parseInt(color.slice(i, i + 2), 16) / 255) * 1.12).toFixed(3));
  return (
    <>
      <svg width="0" height="0" className="tone" aria-hidden>
        <filter id={filter} colorInterpolationFilters="sRGB" x="0" y="0" width="1" height="1">
          {/* Where the picture is violet (much more blue than red), and only there. */}
          <feColorMatrix in="SourceGraphic" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -4 0 4 0 -.55" result="violet" />
          <feComposite in="violet" in2="SourceAlpha" operator="in" result="mask" />
          <feColorMatrix in="SourceGraphic" values={`0 0 ${r} 0 0  0 0 ${g} 0 0  0 0 ${b} 0 0  0 0 0 1 0`} result="toned" />
          <feComposite in="toned" in2="mask" operator="in" result="paint" />
          <feMerge>
            <feMergeNode in="SourceGraphic" />
            <feMergeNode in="paint" />
          </feMerge>
        </filter>
      </svg>
      <Figure who={part} filter={`url(#${filter})`} />
    </>
  );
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
        <PlayerFigure part={part} look={look} id={id} />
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
          <PlayerFigure part={p.part} look={p.look} id={`podium-${p.id}`} />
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
