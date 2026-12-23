/**
 * What a Showdown adds to the HUD where the player already looks: the Strike in overdrive's place on
 * the deck, and a hit on them right above the highway. The standings and the cut stand
 * bottom right (ShowdownBoard); by touch a small card stands in for them.
 */
import { Crosshair, Swords } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { online } from '@soundwave/client/client';
import { standing } from '../net/standing';
import { ICON_STROKE } from './icons';
import { ordinal } from './ordinal';

/** The player's own Strike: on whom, when it went (performance.now ms) and how long its hit lasts. */
export interface StrikeNote {
  target: string;
  at: number;
  ms: number;
}

/** A hit on this player: who struck, when it lands (performance.now ms) and for how long. */
export interface HitNote {
  from: string;
  at: number;
  ms: number;
}

export interface ShowdownHudProps {
  /** The player's id. */
  me: string;
  /** How many go through after this song (1 in the final). */
  cut: number;
  /** Strikes are on. */
  hits: boolean;
  /** The player's last Strike. */
  fired: StrikeNote | null;
}

const nameOf = (id: string) => online.snapshot().party?.members.find((m) => m.id === id)?.name ?? 'the player above';

/**
 * Whom the player's Strike would hit now; with a Strike of theirs still lasting, whom it hit. No
 * name: everyone above them is being struck already. Null: nobody is above them (first place).
 */
function useAim({ me, hits, fired }: ShowdownHudProps) {
  const board = useSyncExternalStore(online.subscribeBoard, online.board);
  const [over, setOver] = useState(0);
  useEffect(() => {
    if (!fired) return;
    const timer = window.setTimeout(() => setOver(fired.at), Math.max(0, fired.at + fired.ms - performance.now()) + 20);
    return () => clearTimeout(timer);
  }, [fired]);
  if (!hits) return null;
  if (fired && over !== fired.at) return { name: nameOf(fired.target), struck: true };
  const mine = board?.lines.find((l) => l.id === me);
  if (!mine || mine.done || mine.out) return null;
  if (mine.aim) return { name: nameOf(mine.aim), struck: false };
  const first = !board!.lines.some((l) => !l.out && !l.done && l.score > mine.score);
  return first ? null : { name: '', struck: false };
}

/** The words on the overdrive card: a Strike and whom it hits, or plain overdrive in first place. */
export function StrikeWord(props: ShowdownHudProps) {
  const aim = useAim(props);
  if (!aim) return <>Overdrive</>;
  return (
    <span className="sd-strike">
      <Crosshair strokeWidth={ICON_STROKE} aria-hidden />
      <span className="sd-strike-name">
        {aim.struck ? 'Struck' : 'Strike'} {aim.name}
      </span>
    </span>
  );
}

/** By touch, where the standings have no room: the player's place and how far they are from going out, red as soon as they would. */
export function PlaceCard(props: ShowdownHudProps) {
  const board = useSyncExternalStore(online.subscribeBoard, online.board);
  const aim = useAim(props);
  const { ranked, at, cut, safe, margin } = standing(board?.lines ?? [], props.me, props.cut);
  if (at < 0) return null;
  const points = Math.abs(margin ?? 0).toLocaleString();
  const [word, long] =
    margin === null
      ? [`of ${ranked.length}`, `of ${ranked.length}`]
      : cut === 1
        ? [safe ? 'Ahead by' : 'Behind by', `${safe ? 'Ahead' : 'Behind'} by ${points}`]
        : [safe ? 'Safe by' : 'Out by', `${safe ? 'Safe' : 'Out'} by ${points}`];
  return (
    <div
      className="sd-place"
      data-state={margin === null ? 'even' : safe ? 'safe' : 'out'}
      role="img"
      aria-label={`${ordinal(at + 1)}. ${long}`}
    >
      <b className="sd-place-rank">{ordinal(at + 1)}</b>
      <span className="sd-place-gap">
        {word} {margin !== null && <b>{points}</b>}
      </span>
      {/* By touch the overdrive button is too small for a name, so it stands here. */}
      {aim && (
        <span className="sd-place-aim">
          <Crosshair strokeWidth={ICON_STROKE} aria-hidden />
          <span className="sd-strike-name">{aim.name || 'No target'}</span>
        </span>
      )}
    </div>
  );
}

/**
 * A hit on this player, right above the highway's far end, where the notes come from: who is
 * striking just before it lands, then what it does and how long it still lasts. The
 * edges of the screen glow meanwhile.
 */
export function HitBanner({ hit, onOver }: { hit: HitNote; onOver(): void }) {
  const [now, setNow] = useState(() => performance.now());
  const over = useRef(onOver);
  over.current = onOver;
  useEffect(() => {
    const timer = window.setInterval(() => {
      const t = performance.now();
      setNow(t);
      if (t >= hit.at + hit.ms) over.current();
    }, 100);
    return () => clearInterval(timer);
  }, [hit]);
  const coming = now < hit.at;
  const left = Math.max(0, hit.at + hit.ms - now);
  return (
    <>
      {!coming && <div className="showdown-edge" aria-hidden />}
      {!coming && <HitBurst key={hit.at} />}
      <div className={`sd-hit ${coming ? 'coming' : ''}`}>
        <span className="sd-hit-icon" aria-hidden>
          <Swords strokeWidth={ICON_STROKE} />
        </span>
        <span className="sd-hit-word" role="alert">
          <small>{coming ? 'Incoming strike' : 'Struck by'}</small> <b>{hit.from}</b>
        </span>
        {!coming && (
          <>
            <span className="sd-hit-what">Half multiplier</span>
            <b className="sd-hit-left">{Math.ceil(left / 1000)}</b>
          </>
        )}
      </div>
    </>
  );
}

/** The moment a hit lands: bright streaks fly across the screen through a violet flash. */
const STREAKS = Array.from({ length: 16 }, (_, i) => ({
  // Spread over the screen, each with its own size, delay and speed.
  x: (i * 37) % 100,
  y: (i * 61) % 100,
  w: 7 + ((i * 13) % 9),
  d: (i % 5) * 45,
  s: 520 + ((i * 7) % 4) * 90,
}));
function HitBurst() {
  return (
    <div className="sd-burst" aria-hidden>
      {STREAKS.map((t, i) => (
        <span
          key={i}
          style={{
            left: `${t.x}%`,
            top: `${t.y}%`,
            ['--w' as string]: `${t.w}rem`,
            animationDelay: `${t.d}ms`,
            animationDuration: `${t.s}ms`,
          }}
        />
      ))}
    </div>
  );
}
