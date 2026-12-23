/**
 * A run's place on the leaderboard after a party's song. Everyone's run is sent as they finish, so
 * the place the server answers with is only the place at that moment: whoever is first to send leads
 * an empty board, and so does the better player a second later. The place is told once the party's
 * runs are in instead.
 */
import type { Difficulty, Part } from '@soundwave/core/chart/types';
import type { Board, PartyState } from '@soundwave/core/net/protocol';

/** How often the party is looked at while the others still play, and the longest that goes on, ms. */
const LOOK_MS = 500;
const PLAYING_MAX_MS = 60_000;
/** How long the better runs may take to reach the board after the results, ms: a player may keep theirs off it. */
const SENDING_MAX_MS = 8_000;

export interface Finished {
  songIndex: number;
  part: Part;
  difficulty: Difficulty;
  score: number;
}

/** The place once the others' runs are in; null when the player has none on the board any more. */
export async function placeAfterParty(
  run: Finished,
  party: () => PartyState | null,
  board: () => Promise<Board>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<number | null> {
  // The server makes the results without players who left or stay away, so this ends by itself.
  const playing = () => {
    const p = party();
    return p?.phase === 'playing' && p.songIndex === run.songIndex;
  };
  for (let t = 0; t < PLAYING_MAX_MS && playing(); t += LOOK_MS) await wait(LOOK_MS);

  // Only a better run of the same chart can take the place: everyone plays the host's charts.
  const p = party();
  const sameChart = new Set(p?.members.filter((m) => m.part === run.part && m.difficulty === run.difficulty).map((m) => m.id));
  const better = (p?.results.find((r) => r.songIndex === run.songIndex)?.lines ?? []).filter(
    (l) => sameChart.has(l.id) && l.result && l.result.score > run.score,
  );
  for (let t = 0; ; t += LOOK_MS * 2) {
    const b = await board();
    const isIn = better.every((l) => b.lines.some((x) => x.name === l.name && x.score >= l.result!.score));
    if (isIn || t >= SENDING_MAX_MS) return b.me?.rank ?? null;
    await wait(LOOK_MS * 2);
  }
}
