import { describe, expect, it } from 'vitest';
import type { Play } from '../src/game/progress.ts';
import { FAMILIES } from '../src/game/progress.ts';
import { cleanStuck, collectionOf, GLOW, mergeTallies, newlyEarned, tallyOf, wornFrom, type Collection } from '../src/game/stickers.ts';

const DAY = 86_400_000;
const NOON = Date.UTC(2026, 2, 1, 12);
let made = 0;
/** A song finished at midday of day `day`, by a clock on UTC. */
const play = (day: number, more: Partial<Play> = {}): Play => ({
  id: `p${++made}`,
  date: NOON + day * DAY + made * 1000,
  offset: 0,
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
const now = NOON + 40 * DAY;
const of = (plays: Play[], at = now) => collectionOf(tallyOf(plays, [], at));
const get = (c: Collection, key: string) => [...c.milestones, ...c.songs, ...c.secrets].find((s) => s.key === key)!;
const times = (n: number, more: Partial<Play> = {}) => Array.from({ length: n }, () => play(0, more));

describe('a milestone’s sticker', () => {
  it('goes from normal to holo, and says the number it stands at', () => {
    expect(get(of([]), 'm:plays')).toMatchObject({ finish: -1, next: { goal: 'Finish a song', finish: 0 } });
    expect(get(of(times(1)), 'm:plays')).toMatchObject({ finish: 0, label: '1' });
    expect(get(of(times(50)), 'm:plays')).toMatchObject({ finish: 1, label: '50', next: { words: '50 of 100' } });
    const done = get(of(times(1000)), 'm:plays');
    expect(done).toMatchObject({ finish: 3, label: '1K' });
    expect(done.next).toBeUndefined();
  });

  it('has a finish for every step, and all four of them', () => {
    for (const s of of([]).milestones) {
      expect(s.finishes.map((f) => f.finish)).toEqual([0, 1, 2, 3]);
      expect(s.finishes.every((f) => f.label && !f.label.includes('undefined'))).toBe(true);
    }
  });

  it('counts the way to the next days in a row from the days going on now, not from the longest run', () => {
    const plays = [0, 1, 2, 3, 4, 20, 21].map((d) => play(d));
    const s = get(of(plays, NOON + 21 * DAY + 3600_000), 'm:days');
    expect(s).toMatchObject({ label: '3', finish: 0, next: { words: '2 of 7' } });
    expect(s.finishes[1].left).toBe('5 to go');
  });
});

describe('a song’s own sticker', () => {
  const parts: Play['parts'] = ['lead', 'drums'];
  it('takes every part: finished, five stars, gold, and gold on Expert', () => {
    const lead = play(0, { parts });
    expect(get(of([lead]), 's:a')).toMatchObject({ finish: -1, next: { words: '1 of 2 parts' } });
    const done = [lead, play(0, { parts, part: 'drums', stars: 6 })];
    expect(get(of(done), 's:a')).toMatchObject({ finish: 0, name: 'One' });
    const five = [...done, play(0, { parts, stars: 5 })];
    expect(get(of(five), 's:a').finish).toBe(1);
    const gold = [...five, play(0, { parts, stars: 6, difficulty: 'expert' })];
    expect(get(of(gold), 's:a')).toMatchObject({ finish: 2, next: { words: '1 of 2 parts' } });
    expect(get(of([...gold, play(0, { parts, part: 'drums', stars: 6, difficulty: 'expert' })]), 's:a').finish).toBe(3);
  });

  it('waits for songs never finished, behind the ones that were', () => {
    const c = collectionOf(tallyOf([play(0)], [], now), [
      { id: 'b', title: 'Two', artist: '', parts: 3 },
      { id: 'a', title: 'One', artist: '' },
    ]);
    expect(c.songs.map((s) => s.id)).toEqual(['a', 'b']);
    expect(c.songs[1].next?.words).toBe('0 of 3 parts');
  });
});

describe('the secret ones', () => {
  it('stay a secret until they are found', () => {
    const c = of(times(1));
    expect(c.secrets.every((s) => s.name === 'A secret' && !s.got)).toBe(true);
  });

  it('are found at night by the player’s own clock, by an encore and by four songs of five stars', () => {
    const night = play(0, { date: Date.UTC(2026, 2, 1, 23, 30), offset: 120 });
    expect(get(of([night]), 'x:night').finish).toBe(GLOW);
    expect(get(of([{ ...night, offset: 0 }]), 'x:night').finish).toBe(-1);
    expect(get(of(times(3)), 'x:encore').finish).toBe(GLOW);
    expect(get(of([play(0), play(0), play(0, { songId: 'b' }), play(0)]), 'x:encore').finish).toBe(-1);
    const set = ['a', 'b', 'c', 'd'].map((songId) => play(0, { songId, stars: 5 }));
    expect(get(of(set), 'x:set').finish).toBe(GLOW);
    expect(get(of([...set.slice(0, 3), play(0, { songId: 'a', stars: 5 })]), 'x:set').finish).toBe(-1);
  });
});

describe('two counts of one player', () => {
  it('make one with the further of each', () => {
    const here = tallyOf(times(60), [], now);
    const there = tallyOf([play(0, { songId: 'b', bestStreak: 900 })], [{ id: 'last', date: 5 }], now);
    const both = mergeTallies(here, there);
    expect(both.values).toMatchObject({ plays: 60, bestStreak: 900 });
    expect(both.songs.map((s) => s.id).sort()).toEqual(['a', 'b']);
    expect(both.secrets.map((s) => s.id)).toContain('last');
    expect(mergeTallies(here, null)).toBe(here);
    expect(Object.keys(both.values)).toHaveLength(FAMILIES.length);
  });

  it('take each finish’s share from whichever is further on it', () => {
    const parts: Play['parts'] = ['lead', 'drums'];
    const a = tallyOf([play(0, { parts, stars: 6 }), play(0, { parts, part: 'drums' })], [], now);
    const b = tallyOf([play(0, { parts, part: 'drums', stars: 3 })], [], now);
    expect(mergeTallies(b, a).songs[0]).toMatchObject({ done: [2, 1, 1, 0], parts: 2 });
  });
});

describe('what a song earned', () => {
  it('is what went a step further, the song’s own sticker first', () => {
    const parts: Play['parts'] = ['lead'];
    const nine = Array.from({ length: 9 }, (_, i) => play(0, { songId: `s${i}`, parts: ['lead', 'bass'] }));
    const got = newlyEarned(of(nine), of([...nine, play(1, { parts, stars: 6 })]));
    expect(got[0]).toMatchObject({ sticker: { key: 's:a', finish: 2 }, was: -1 });
    expect(got.map((g) => g.sticker.key)).toEqual(expect.arrayContaining(['m:plays', 'm:gold', 'm:fiveStars']));
    expect(newlyEarned(of(nine), of(nine))).toEqual([]);
  });
});

describe('worn stickers', () => {
  it('are only what has the right shape, one to a place and each once at a part', () => {
    expect(cleanStuck(null)).toBeUndefined();
    expect(cleanStuck([])).toBeUndefined();
    expect(
      cleanStuck({
        lead: [
          { spot: 0, key: 'm:plays', turn: -15, finish: 3 },
          { spot: 0, key: 'm:hits' },
          { spot: 1, key: 'm:plays' },
          { spot: 9, key: 'm:gold' },
        ],
        bass: [null, { spot: 1, key: 'nonsense' }],
        kazoo: [{ spot: 0, key: 'm:plays' }],
      }),
    ).toEqual({ lead: [{ spot: 0, key: 'm:plays', turn: 345 }] });
  });

  it('look as far as they are earned, and are left out before', () => {
    const stuck = {
      drums: [
        { spot: 2, key: 'm:plays', turn: 30 },
        { spot: 0, key: 'x:night' },
      ],
    };
    expect(wornFrom(stuck, of([]))).toBeUndefined();
    const c = of(times(60));
    const s = get(c, 'm:plays');
    expect(wornFrom(stuck, c)).toEqual({ drums: [{ spot: 2, key: 'm:plays', turn: 30, finish: s.finish, label: s.label }] });
  });
});
