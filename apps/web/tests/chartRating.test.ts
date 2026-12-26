import { describe, expect, it } from 'vitest';
import type { Chart } from '@soundwave/core/chart/types';
import { chartRating } from '../src/game/chartRating';

function pattern(count: number, step = 0.5): Chart {
  return {
    difficulty: 'easy',
    part: 'lead',
    duration: 40,
    lanes: 4,
    secondsPerBeat: 0.5,
    beats: [],
    downbeats: [],
    notes: Array.from({ length: count }, (_, i) => ({ lane: i % 2, t: i * step, dur: 0, phrase: -1 })),
  };
}
describe('chart difficulty', () => {
  it('distinguishes empty charts from the easiest and caps dense charts', () => {
    expect(chartRating(pattern(0))).toBeNull();
    expect(chartRating(pattern(1))).toBe(1);
    expect(chartRating(pattern(400, 0.1))).toBe(10);
  });
  it('rates the notes independently of the level, part and tempo labels', () => {
    const c = pattern(80);
    expect(chartRating(c)).toBe(3);
    expect(chartRating({ ...c, difficulty: 'expert', part: 'drums', secondsPerBeat: 0.2 })).toBe(chartRating(c));
  });
  it('weighs a burst more than the same notes spread evenly', () => {
    expect(chartRating(pattern(80, 0.125))).toBeGreaterThan(chartRating(pattern(80))!);
  });
  it('counts simultaneous keys as chords, not rapid hits', () => {
    const c = pattern(80);
    expect(chartRating({ ...c, notes: c.notes.flatMap((n) => [n, { ...n, lane: 3 }]) })).toBe(5);
  });
  it('accounts for wide fast jumps and timed releases', () => {
    const c = pattern(120, 1 / 3);
    const base = chartRating(c)!;
    expect(chartRating({ ...c, notes: c.notes.map((n) => ({ ...n, lane: 3 * n.lane })) })).toBeGreaterThan(base);
    expect(chartRating({ ...c, notes: c.notes.map((n) => ({ ...n, dur: 0.25, release: true })) })).toBeGreaterThan(base);
  });
});
