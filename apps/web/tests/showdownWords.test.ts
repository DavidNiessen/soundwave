import { describe, expect, it } from 'vitest';
import { PARTY_MAX } from '@soundwave/core/net/protocol';
import { cutGap, nextStakes, posterGrid, setStakes, songStakes } from '../src/ui/showdownWords';

const stakes = (players: number, songs: number) => Array.from({ length: songs }, (_, i) => songStakes(players, i, songs));

describe("a Showdown lobby's words", () => {
  it('says how many go out after each song', () => {
    expect(stakes(16, 4)).toEqual(['4 go out', '4 go out', '4 go out', 'One wins']);
    expect(stakes(5, 2)).toEqual(['1 goes out', 'One wins']);
    expect(stakes(8, 1)).toEqual(['One wins']);
  });

  it('does not promise a small party that anyone goes out early', () => {
    expect(stakes(4, 3)).toEqual(['All stay in', 'All stay in', 'One wins']);
    expect(setStakes(4, 3)).toContain('the last one decides');
    expect(setStakes(5, 3)).toContain('go out until one is left');
    expect(setStakes(2, 1)).toBe('2 players, one song. The best score wins.');
    expect(setStakes(1, 1)).toContain('It takes two');
  });

  it('says what the next song does to those still in', () => {
    // Eight began: five are left after the second song, the third leaves four.
    expect(nextStakes(5, 8, 2, 4)).toBe('1 goes out');
    expect(nextStakes(4, 4, 1, 3)).toBe('All stay in');
    expect(nextStakes(4, 16, 3, 4)).toBe('One wins');
    // Players left on their own: fewer are in than the cut would keep.
    expect(nextStakes(3, 16, 1, 4)).toBe('All stay in');
  });

  it('measures a player against the other side of the cut', () => {
    const line = (id: string, score: number | null, eliminated = false) => ({
      id,
      eliminated,
      result: score === null ? null : { score, stars: 3, accuracy: 0.9, bestStreak: 10, fullCombo: false },
    });
    const field = [line('a', 900), line('b', 700), line('c', 600, true), line('d', 100, true)];
    expect(cutGap(field, 'a')).toBe(300);
    expect(cutGap(field, 'd')).toBe(-600);
    expect(cutGap(field.slice(0, 2), 'a')).toBeNull();
    expect(cutGap([line('a', 900), line('b', null, true)], 'b')).toBeNull();
    expect(cutGap(field, 'someone else')).toBeNull();
  });

  it('has a place for every player of a full party', () => {
    for (let n = 0; n < PARTY_MAX; n++) {
      const { cols, rows, spare } = posterGrid(n);
      expect(cols * rows).toBe(n + spare);
      expect(spare).toBeLessThan(cols + 1);
      expect(cols).toBeLessThanOrEqual(5);
    }
    expect(posterGrid(PARTY_MAX - 1).spare).toBe(0);
  });
});
