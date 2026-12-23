/** Where a Showdown stands during a song, worked out from the board the server sends. */
import type { BoardLine } from '@soundwave/core/net/protocol';

export interface Standing {
  /** Everyone playing the song, the best first. */
  ranked: BoardLine[];
  /** The player's place in `ranked`, from 0; -1 while they are not on the board. */
  at: number;
  /** How many go through, never more than are playing. */
  cut: number;
  /** The player would go through as it stands. */
  safe: boolean;
  /**
   * Points to the cut: above it, the lead over the first who would go out; below it, how far behind
   * the last who would stay (negative). Null when nobody goes out, or the player is not on the board.
   */
  margin: number | null;
}

export function standing(lines: BoardLine[], me: string, through?: number): Standing {
  const ranked = lines.filter((l) => !l.out).sort((a, b) => b.score - a.score);
  const at = ranked.findIndex((l) => l.id === me);
  const cut = Math.min(through ?? ranked.length, ranked.length);
  const safe = at >= 0 && at < cut;
  const margin = at < 0 || cut >= ranked.length ? null : ranked[at].score - ranked[safe ? cut : cut - 1].score;
  return { ranked, at, cut, safe, margin };
}
