/**
 * The way to the player's progress on the main menu: a slim piece of the sticker case under the
 * sets, with the stickers earned last and the one that is nearest, so there is always something
 * to play for in sight.
 */
import { useMemo, type CSSProperties } from 'react';
import { allStickers, isEarned, type Collection } from '@soundwave/core/game/stickers';
import type { SongMeta } from '../storage/db';
import { keysOf } from '../input/bindings';
import { Hint, type useHints } from './actions';
import { Sticker } from './Sticker';

/** How many of the last stickers lie on it, and how each lies. */
const TURN = [-10, 7, -5, 9, -7];

const lastEarned = (collection: Collection, count: number) =>
  allStickers(collection)
    .filter((s) => isEarned(s.finish))
    .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
    .slice(0, count);

/** The stickers earned last, lying as somebody dropped them. */
export function LastStickers({ collection, songs, count = TURN.length }: Pick<Props, 'collection' | 'songs'> & { count?: number }) {
  const last = useMemo(() => lastEarned(collection, count), [collection, count]);
  if (!last.length) return null;
  return (
    <span className="shelf-last" aria-hidden>
      {last.map((s, i) => (
        <span key={s.key} style={{ '--turn': `${TURN[i]}deg` } as CSSProperties}>
          <Sticker sticker={s} cover={s.kind === 'song' ? songs.find((x) => x.id === s.id)?.cover : undefined} />
        </span>
      ))}
    </span>
  );
}

interface Props {
  collection: Collection;
  songs: readonly SongMeta[];
  hints: ReturnType<typeof useHints>;
  onOpen(): void;
}

export function StickerShelf({ collection, songs, hints, onOpen }: Props) {
  const { near, earned } = useMemo(() => {
    const all = allStickers(collection);
    return {
      earned: all.filter((s) => isEarned(s.finish)).length,
      // The one with the least left to do. A secret has no goal to tell.
      near: all.filter((s) => s.next).sort((a, b) => b.next!.share - a.next!.share)[0],
    };
  }, [collection]);
  const next = near?.next;
  return (
    <button
      type="button"
      className="sticker-shelf"
      data-action="progress"
      data-sfx="sticker-lift"
      aria-label={`Your stickers: ${earned} earned.${next ? ` Next: ${near.name}. ${next.goal}, ${next.words}.` : ''}`}
      onClick={onOpen}
    >
      <LastStickers collection={collection} songs={songs} />
      <span className="shelf-title" aria-hidden>
        Stickers
        <Hint {...keysOf('home.progress')} {...hints} />
      </span>
      {next && (
        <span className="shelf-next" aria-hidden>
          <span className="shelf-goal">
            <b>Next: {near.name}</b>
            <span>{next.goal}</span>
          </span>
          <span className="shelf-far">
            <span className="meter thick">
              <span style={{ width: `${next.share * 100}%` }} />
            </span>
            <span className="num">{next.words}</span>
          </span>
        </span>
      )}
    </button>
  );
}
