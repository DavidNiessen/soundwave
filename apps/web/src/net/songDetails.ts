/**
 * What a player's own copy of a song says differently from the server's: its title, artist, album
 * and cover. The admin page lists these, and overwrites the server's with the player's.
 */
import type { SongMeta } from '../storage/db';
import { hashBytes } from '../storage/hash';
import { COVER_TYPES } from '@soundwave/core/storage/soundwaveFile';
import type { SharedSong } from '@soundwave/core/net/protocol';

/** The most a server keeps of a title, an artist or an album, and the biggest cover it takes (apps/server/src/songs.ts). */
const TEXT_MAX = 200;
const COVER_MAX = 4 * 1024 * 1024;

export interface DetailsDiff {
  title?: { from: string; to: string };
  artist?: { from: string; to: string };
  album?: { from: string; to: string };
  /** The player's cover, for a cover that differs; null where theirs has none. */
  cover?: { to: Blob | null };
}

const kept = (v: string | undefined) => (v ?? '').trim().slice(0, TEXT_MAX);
/** A song file without an artist says so in words, a library may leave it empty: the same thing. */
const artistOf = (v: string) => (v === 'Unknown artist' ? '' : v);

/** What differs, or null. `coverHash`: the SHA-256 of the player's cover ('' for none); undefined leaves the cover out. */
export function detailsDiff(mine: SongMeta, there: SharedSong, coverHash?: string): DetailsDiff | null {
  const diff: DetailsDiff = {};
  const title = kept(mine.title);
  if (title && title !== there.title) diff.title = { from: there.title, to: title };
  const artist = kept(mine.artist);
  if (artistOf(artist) !== artistOf(there.artist)) diff.artist = { from: there.artist, to: artist };
  // A server that does not say what album or cover it has cannot take another one either.
  const album = kept(mine.album);
  if (there.album !== undefined && album !== there.album) diff.album = { from: there.album, to: album };
  if (coverHash !== undefined && there.coverHash !== undefined && coverHash !== there.coverHash) diff.cover = { to: mine.cover ?? null };
  return Object.keys(diff).length ? diff : null;
}

/** Each cover's hash, worked out once. */
const hashes = new WeakMap<Blob, Promise<string>>();

/** A cover's hash as a server would have it; undefined for a picture servers do not take. */
export async function coverHashOf(cover: Blob | undefined): Promise<string | undefined> {
  if (!cover) return '';
  if (cover.size > COVER_MAX || !COVER_TYPES.includes(cover.type.toLowerCase())) return undefined;
  let hash = hashes.get(cover);
  if (!hash) hashes.set(cover, (hash = cover.arrayBuffer().then(hashBytes)));
  return hash;
}
