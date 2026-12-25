import { describe, expect, it } from 'vitest';
import { boardSongs, mostPlayedChart } from '../src/net/boards';

const ids = (songs: { id: string }[]) => songs.map((s) => s.id);
const song = (id: string) => ({ id });

describe('the songs on the leaderboards', () => {
  it('are the server’s for a player without songs of their own', () => {
    expect(ids(boardSongs([], () => false, [song('a'), song('b')]))).toEqual(['a', 'b']);
  });

  it('are the player’s own first, each song once', () => {
    expect(ids(boardSongs([song('mine'), song('both')], () => true, [song('both'), song('theirs')]))).toEqual(['mine', 'both', 'theirs']);
  });

  it('keep a song the player has not analysed only where the server has it', () => {
    expect(ids(boardSongs([song('new'), song('shared')], () => false, [song('shared')]))).toEqual(['shared']);
  });
});

describe('the board of a song that is not on the device', () => {
  const boards = [
    { chartId: 'old', part: 'lead', difficulty: 'hard', players: 1, top: 900 },
    { chartId: 'now', part: 'lead', difficulty: 'hard', players: 3, top: 500 },
    { chartId: 'low', part: 'bass', difficulty: 'hard', players: 2, top: 100 },
    { chartId: 'high', part: 'bass', difficulty: 'hard', players: 2, top: 200 },
  ] as const;

  it('is of the chart most players have runs on, then of the highest score', () => {
    expect(mostPlayedChart(boards, 'lead', 'hard')).toBe('now');
    expect(mostPlayedChart(boards, 'bass', 'hard')).toBe('high');
  });

  it('is none where nobody has played the part at that difficulty', () => {
    expect(mostPlayedChart(boards, 'lead', 'easy')).toBeUndefined();
    expect(mostPlayedChart([], 'lead', 'hard')).toBeUndefined();
  });
});
