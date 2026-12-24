import { describe, expect, it } from 'vitest';
import type { Chart } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import { mistakeAt, noMissKey, percentThrough, toggled } from '../src/game/noMiss';

const chart = {
  part: 'lead',
  difficulty: 'easy',
  lanes: 4,
  duration: 20,
  secondsPerBeat: 0.5,
  notes: [
    { t: 2, lane: 0, dur: 0, phrase: -1 },
    { t: 4, lane: 1, dur: 2, phrase: -1 },
    { t: 8, lane: 2, dur: 1, phrase: -1, release: true },
    { t: 12, lane: 3, dur: 0, phrase: -1 },
  ],
} as unknown as Chart;

/** Plays `play` on a session and gives the song time the run ended at, or null. */
function run(play: (s: GameSession) => void, forgiven?: number) {
  const s = new GameSession(chart);
  let out: number | null = null;
  s.on((e) => (out ??= mistakeAt(e, chart, s.time, s.counts.perfect + s.counts.great + s.counts.good > 0, forgiven)));
  play(s);
  return out;
}

describe('No Miss', () => {
  it('ends at the first note that is not played', () => {
    expect(run((s) => (s.press(0, 2), s.release(0, 2.1), s.update(6)))).toBe(4);
  });
  it('ends at a press with no note there', () => {
    expect(run((s) => (s.press(0, 2), s.press(3, 3)))).toBe(3);
  });
  it('lets presses before the first hit go', () => {
    expect(run((s) => (s.press(3, 0.5), s.press(0, 2)))).toBeNull();
  });
  it('forgives a held note let go early, and a release at the wrong moment', () => {
    expect(
      run((s) => {
        s.press(0, 2);
        s.press(1, 4);
        s.release(1, 4.5);
        s.press(2, 8);
        s.release(2, 8.3);
        s.press(3, 12);
        s.update(20);
      }),
    ).toBeNull();
  });
  it('lets notes be played along again after a resume, and no longer', () => {
    const again = (s: GameSession) => {
      s.press(0, 2);
      s.dropHolds(2.5);
      s.rewind(1);
      s.press(0, 2);
    };
    expect(run(again)).toBe(2);
    expect(run(again, 2.77)).toBeNull();
    expect(run((s) => (again(s), s.press(3, 3)), 2.77)).toBe(3);
  });
  it('never calls a run that ended a full one', () => {
    expect(percentThrough(0.999)).toBe(99);
    expect(percentThrough(1)).toBe(100);
    expect(percentThrough(0.734)).toBe(73);
  });
  it('goes on and off by itself, beside Speed Up', () => {
    expect(toggled([], 'speed-up')).toEqual(['speed-up']);
    expect(toggled(['speed-up'], 'no-miss')).toEqual(['no-miss', 'speed-up']);
    expect(toggled(['no-miss', 'speed-up'], 'no-miss')).toEqual(['speed-up']);
  });
  it('keeps a record of its own with Speed Up on', () => {
    expect(noMissKey('song:lead:easy', ['no-miss'])).toBe('song:lead:easy');
    expect(noMissKey('song:lead:easy', ['no-miss', 'speed-up'])).not.toBe('song:lead:easy');
  });
});
