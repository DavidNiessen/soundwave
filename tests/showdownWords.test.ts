import { describe, expect, it } from 'vitest';
import { PARTY_MAX } from '../src/net/protocol';
import { posterGrid, setStakes, songStakes } from '../src/ui/showdownWords';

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
