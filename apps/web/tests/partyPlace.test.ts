import { describe, expect, it } from 'vitest';
import type { Board, PartyState } from '@soundwave/core/net/protocol';
import { placeAfterParty } from '../src/net/partyPlace';

const RUN = { songIndex: 0, part: 'lead', difficulty: 'hard' } as const;
type Player = { name: string; score: number | null; sends: number; part?: 'lead' | 'bass' };

/** A party whose song ends at `ends` ms, and the board its players' runs reach at their own times. */
function evening(players: Player[], ends = 0) {
  let now = 0;
  const result = (score: number) => ({ score, stars: 5, accuracy: 1, bestStreak: 1, fullCombo: false });
  const party = () =>
    ({
      phase: now >= ends ? 'results' : 'playing',
      songIndex: 0,
      members: players.map((p) => ({ id: p.name, name: p.name, part: p.part ?? 'lead', difficulty: 'hard' })),
      results:
        now >= ends
          ? [{ songIndex: 0, lines: players.map((p) => ({ id: p.name, name: p.name, result: p.score === null ? null : result(p.score) })) }]
          : [],
    }) as unknown as PartyState;
  const board = (me: string) => async () => {
    const lines = players
      .filter((p) => p.score !== null && p.sends <= now && (p.part ?? 'lead') === 'lead')
      .sort((a, b) => b.score! - a.score!)
      .map((p, i) => ({ rank: i + 1, name: p.name, score: p.score }));
    return { lines, me: lines.find((l) => l.name === me) ?? null } as unknown as Board;
  };
  return {
    place: (me: string) =>
      placeAfterParty({ ...RUN, score: players.find((p) => p.name === me)!.score! }, party, board(me), async (ms) => void (now += ms)),
    now: () => now,
  };
}

describe('the place told after a party’s song', () => {
  it.each([
    ['the lower run arrives first', 0, 3000],
    ['the higher run arrives first', 3000, 0],
  ])('tells only the better player they lead when %s', async (_, low, high) => {
    const players = [
      { name: 'Ash', score: 400, sends: low },
      { name: 'Bo', score: 450, sends: high },
    ];
    expect(await evening(players, 3000).place('Ash')).toBe(2);
    expect(await evening(players, 3000).place('Bo')).toBe(1);
  });

  it('waits for a better run that is still on its way when the results are made', async () => {
    const e = evening([
      { name: 'Ash', score: 400, sends: 0 },
      { name: 'Bo', score: 450, sends: 4000 },
    ]);
    expect(await e.place('Ash')).toBe(2);
  });

  it('does not wait for a player who left, or for one on another part', async () => {
    const e = evening([
      { name: 'Ash', score: 400, sends: 0 },
      { name: 'Bo', score: null, sends: Infinity },
      { name: 'Cy', score: 900, sends: Infinity, part: 'bass' },
    ]);
    expect(await e.place('Ash')).toBe(1);
    expect(e.now()).toBe(0);
  });

  it('gives up on a better run that never comes, as its player keeps scores off the boards', async () => {
    const e = evening([
      { name: 'Ash', score: 400, sends: 0 },
      { name: 'Bo', score: 450, sends: Infinity },
    ]);
    expect(await e.place('Ash')).toBe(1);
    expect(e.now()).toBeLessThanOrEqual(10_000);
  });

  it('does not wait forever for a party stuck in its song', async () => {
    const e = evening([{ name: 'Ash', score: 400, sends: 0 }], Infinity);
    expect(await e.place('Ash')).toBe(1);
  });
});
