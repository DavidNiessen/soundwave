import { describe, expect, it } from 'vitest';
import type { BoardLine } from '@soundwave/core/net/protocol';
import { standing } from '../src/net/standing';

const line = (id: string, score: number, more: Partial<BoardLine> = {}): BoardLine => ({ id, score, streak: 0, stars: 0, ...more });
const board = [line('c', 300), line('a', 500), line('d', 200), line('b', 400)];

describe('a Showdown’s standing', () => {
  it('ranks by score and leaves out players who are not playing', () => {
    const s = standing([...board, line('gone', 900, { out: true })], 'b', 2);
    expect(s.ranked.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(s.at).toBe(1);
  });

  it('above the cut, measures the lead over the first who would go out', () => {
    expect(standing(board, 'a', 2)).toMatchObject({ safe: true, margin: 200 });
    expect(standing(board, 'b', 2)).toMatchObject({ safe: true, margin: 100 });
  });

  it('below the cut, measures how far behind the last who would stay', () => {
    expect(standing(board, 'c', 2)).toMatchObject({ safe: false, margin: -100 });
  });

  it('has no margin when nobody goes out, or for a player who is not on the board', () => {
    expect(standing(board, 'd', 9)).toMatchObject({ safe: true, margin: null, cut: 4 });
    expect(standing(board, 'x', 2)).toMatchObject({ at: -1, safe: false, margin: null });
    expect(standing([], 'x')).toMatchObject({ at: -1, margin: null });
  });
});
