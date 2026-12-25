/** Which songs the Leaderboards list, and which board to show of a song that is not on this device. */
import type { Difficulty, Part } from '@soundwave/core/chart/types';
import type { SongBoardEntry } from '@soundwave/core/net/protocol';

/**
 * The songs with a board to look at: the player's own that can be played, then every other song the
 * server has. One of the player's own that is not analysed yet has the server's board too.
 */
export function boardSongs<T extends { id: string }>(own: readonly T[], canPlay: (id: string) => boolean, theirs: readonly T[]): T[] {
  const mine = own.filter((s) => canPlay(s.id));
  const shown = new Set(mine.map((s) => s.id));
  return [...mine, ...theirs.filter((s) => !shown.has(s.id))];
}

/**
 * The chart whose board stands for a part and difficulty of a song that is not on this device, so
 * the game cannot say which chart it would play: the one most players have runs on, then the one
 * with the highest score. Undefined where nobody has played that part and difficulty.
 */
export function mostPlayedChart(boards: readonly SongBoardEntry[], part: Part, difficulty: Difficulty): string | undefined {
  return boards.filter((b) => b.part === part && b.difficulty === difficulty).sort((a, b) => b.players - a.players || b.top - a.top)[0]
    ?.chartId;
}
