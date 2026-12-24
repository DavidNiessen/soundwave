import { describe, expect, it } from 'vitest';
import { FAMILIES, dayStreak, nextGoals, playsPerDay, progressOf, reachedBy, timeWords, type Play } from '@soundwave/core/game/progress';
import { playsFromLibrary } from '../src/storage/plays';
import type { BestScore, SongMeta } from '../src/storage/db';
import type { ReplayMeta } from '../src/storage/replays';

let made = 0;
/** A finished song at midday of the `day`th of March 2026 (the clocks change on the 8th or the 29th). */
const play = (day: number, more: Partial<Play> = {}): Play => ({
  id: `p${++made}`,
  date: new Date(2026, 2, day, 12, 0, made % 60).getTime(),
  songId: 'a',
  title: 'One',
  artist: 'Test',
  part: 'lead',
  difficulty: 'medium',
  score: 1000,
  stars: 3,
  accuracy: 0.8,
  fullCombo: false,
  bestStreak: 20,
  hits: 100,
  seconds: 180,
  mode: 'solo',
  ...more,
});
const at = (day: number, hour = 20) => new Date(2026, 2, day, hour).getTime();
const milestone = (plays: Play[], id: string) => progressOf(plays).milestones.find((m) => m.id === id)!;

describe('days in a row', () => {
  it('count each day once, and stand until the day after is over', () => {
    const plays = [play(3), play(4), play(4), play(5)];
    expect(dayStreak(plays, at(5))).toEqual({ current: 3, longest: 3, today: true });
    expect(dayStreak(plays, at(6))).toEqual({ current: 3, longest: 3, today: false });
    expect(dayStreak(plays, at(7))).toEqual({ current: 0, longest: 3, today: false });
  });

  it('run on over a change of the clocks', () => {
    const plays = Array.from({ length: 31 }, (_, i) => play(i + 1));
    expect(dayStreak(plays, at(31))).toMatchObject({ current: 31, longest: 31 });
    expect(milestone(plays, 'days').value).toBe(31);
  });

  it('say nothing without a song', () => {
    expect(dayStreak([], at(1))).toEqual({ current: 0, longest: 0, today: false });
  });

  it('show how many songs each day had, today last', () => {
    expect(playsPerDay([play(1), play(3), play(3), play(5)], at(5), 4)).toEqual([0, 2, 0, 1]);
  });
});

describe('milestones', () => {
  it('have tiers that rise', () => {
    for (const f of FAMILIES) expect([...f.tiers].sort((a, b) => a - b)).toEqual(f.tiers);
  });

  it('count a chart once, however often it is played', () => {
    const plays = [play(1, { stars: 5 }), play(2, { stars: 6 }), play(3, { stars: 5, difficulty: 'hard' })];
    const { totals } = progressOf(plays);
    expect(totals).toMatchObject({ plays: 3, songs: 1, fiveStars: 2, gold: 1 });
  });

  it('take gold stars on every part the song has, and no others', () => {
    const parts: Play['parts'] = ['lead', 'drums'];
    const lead = play(1, { stars: 6, parts });
    const drums = play(2, { stars: 5, part: 'drums', parts });
    expect(milestone([lead, drums], 'everyPart').value).toBe(1);
    expect(milestone([lead, drums], 'everyGold').value).toBe(0);
    expect(milestone([lead, drums, play(3, { stars: 6, part: 'drums', difficulty: 'easy', parts })], 'everyGold').value).toBe(1);
  });

  it('ask for all four parts where the song’s own are not known', () => {
    const three = (['vocals', 'lead', 'bass'] as const).map((part, i) => play(i + 1, { part }));
    expect(milestone(three, 'everyPart').value).toBe(0);
    expect(milestone([...three, play(4, { part: 'drums' })], 'everyPart').value).toBe(1);
  });

  it('remember the song that reached each, whatever order the history comes in', () => {
    const plays = Array.from({ length: 10 }, (_, i) => play(i + 1));
    const { reached } = progressOf([...plays].reverse());
    expect(reached.find((r) => r.family === 'plays' && r.tier === 10)?.playId).toBe(plays[9].id);
    expect(reached.find((r) => r.family === 'plays' && r.tier === 1)?.playId).toBe(plays[0].id);
    expect(reached[0].date).toBeGreaterThanOrEqual(reached.at(-1)!.date);
  });

  it('name only the highest of a kind that one song reached', () => {
    const p = play(1, { bestStreak: 300 });
    const names = reachedBy(progressOf([p]), p.id);
    expect(names.filter((r) => r.family === 'bestStreak').map((r) => r.goal)).toEqual(['Hit 250 notes in a row']);
  });

  it('put the closest goal first, and leave out what is done', () => {
    const plays = Array.from({ length: 9 }, (_, i) => play(i + 1, { songId: `s${i}` }));
    const goals = nextGoals(progressOf(plays).milestones, 3);
    expect(goals).toHaveLength(3);
    expect(goals[0].next.share).toBeGreaterThanOrEqual(goals[1].next.share);
    const done = progressOf([play(1, { bestStreak: 5000 })]).milestones.find((m) => m.id === 'bestStreak')!;
    expect(done.next).toBeUndefined();
  });

  it('say time as hours and minutes', () => {
    expect([timeWords(59 * 60), timeWords(3600 * 2 + 300)]).toEqual(['59 min', '2 h 5 min']);
  });
});

describe('the runs from before the history', () => {
  const song = { id: 'a', title: 'One', artist: 'Test', duration: 200 } as SongMeta;
  const score = {
    key: 'a:lead:hard',
    songId: 'a',
    part: 'lead',
    difficulty: 'hard',
    score: 500,
    stars: 4,
    accuracy: 0.9,
    fullCombo: false,
    date: 5,
  } as BestScore;
  const replay = {
    id: 'r1',
    date: 6,
    songId: 'a',
    title: 'One',
    artist: 'Test',
    part: 'lead',
    difficulty: 'hard',
    duration: 200,
    results: { score: 500, stars: 4, accuracy: 0.9, fullCombo: false, bestStreak: 30, counts: { perfect: 5, great: 3, good: 1, miss: 1 } },
  } as unknown as ReplayMeta;

  it('come in once, from the replay where there is one', () => {
    const got = playsFromLibrary([score], [replay], [song], []);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ hits: 9, bestStreak: 30, date: 6 });
    expect(playsFromLibrary([score], [replay], [song], got)).toEqual([]);
  });

  it('come in from the best score when its replay is gone', () => {
    expect(playsFromLibrary([score], [], [song], [])).toMatchObject([{ title: 'One', score: 500, seconds: 200, hits: 0 }]);
    expect(playsFromLibrary([score], [], [], [])).toEqual([]);
  });
});
