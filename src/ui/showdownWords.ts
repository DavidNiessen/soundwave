/** What a Showdown's lobby says about the set: what each song does to the field, and the whole of it in a line. */
import { survivors } from '../net/showdown';

/** How many players a song sends out, of `players` who begin the set. */
const outAfter = (players: number, i: number, songs: number) =>
  (i ? survivors(players, i - 1, songs) : players) - survivors(players, i, songs);

/** What song `i` of the set decides. */
export function songStakes(players: number, i: number, songs: number): string {
  if (i === songs - 1) return 'One wins';
  const out = outAfter(players, i, songs);
  return out ? `${out} ${out === 1 ? 'goes' : 'go'} out` : 'All stay in';
}

/** The set in a line. A small party plays every song: nobody goes out before the last one. */
export function setStakes(players: number, songs: number): string {
  if (players < 2) return 'Friends join with the code. It takes two to start.';
  const who = `${players} players`;
  if (!songs) return `${who}. The last one in wins.`;
  if (songs === 1) return `${who}, one song. The best score wins.`;
  const early = Array.from({ length: songs - 1 }, (_, i) => outAfter(players, i, songs)).some((n) => n > 0);
  return early
    ? `${who}, ${songs} songs. The lowest scores go out until one is left.`
    : `${who}, ${songs} songs. Everyone plays them all, and the last one decides.`;
}

/**
 * How the others' cards fill their space: columns and rows for `others` cards, and how many places
 * are left over at the end (the free seat takes them).
 */
export function posterGrid(others: number): { cols: number; rows: number; spare: number } {
  const cols =
    others <= 3 ? Math.max(1, others) : others === 4 ? 2 : others <= 6 ? 3 : others <= 8 ? 4 : others <= 10 ? 5 : others <= 12 ? 4 : 5;
  const rows = Math.max(1, Math.ceil(others / cols));
  return { cols, rows, spare: cols * rows - others };
}
