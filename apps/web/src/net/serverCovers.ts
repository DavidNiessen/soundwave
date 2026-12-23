/**
 * Covers of a server's songs, fetched signed in (a server only serves them to anyone where its owner
 * allows it) and kept while the game runs, by server, song and the cover's hash.
 */
import { online } from '@soundwave/client/client';
import type { SharedSong } from '@soundwave/core/net/protocol';

const covers = new Map<string, Promise<Blob | null>>();

/** A shared song's cover; null without one, or where it could not be fetched (asked for again the next time). */
export function serverCover(song: Pick<SharedSong, 'id' | 'cover' | 'coverHash'>): Promise<Blob | null> {
  if (!song.cover) return Promise.resolve(null);
  const key = `${online.snapshot().server}:${song.id}:${song.coverHash ?? ''}`;
  const had = covers.get(key);
  if (had) return had;
  const cover = online.songCover(song.id, song.coverHash).catch(() => {
    // A connection lost for a moment must not leave the song without its cover until a restart.
    covers.delete(key);
    return null;
  });
  covers.set(key, cover);
  return cover;
}
