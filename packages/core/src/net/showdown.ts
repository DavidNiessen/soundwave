/**
 * How a Showdown thins out, song by song. Pure and dependency-free: the server decides who goes out
 * by it (apps/server/src/parties.ts), and the lobby says beforehand what each song will do.
 */
import { SHOWDOWN_FINAL } from './protocol.ts';

/**
 * How many players are left after song `songIndex` of a Showdown that `start` players began with:
 * the field is cut evenly down to a final of four (or fewer, for a small party), and the last song
 * leaves one. 16 players over 4 songs: 12, 8, 4, 1.
 */
export function survivors(start: number, songIndex: number, songs: number): number {
  if (songIndex >= songs - 1) return 1;
  const final = Math.min(SHOWDOWN_FINAL, start);
  return start - Math.round(((songIndex + 1) * (start - final)) / (songs - 1));
}
