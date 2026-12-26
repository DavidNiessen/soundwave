import { describe, expect, it } from 'vitest';
import type { Chart } from '@soundwave/core/chart/types';
import { SongClock } from '../src/audio/songClock';
import { SpeedUp, stretchEnds, TOP_SPEED } from '../src/game/speedUp';

/** 120 bpm in 4/4: a bar is 2 s, and there is a note on every beat from `from` on. */
function chart({ bars = 40, from = 0, every = 0.5, grid = true } = {}): Chart {
  const duration = bars * 2;
  const notes = [];
  for (let t = from; t < duration; t += every) notes.push({ t, lane: 0, dur: 0, phrase: -1 });
  const beats = grid ? Array.from({ length: bars * 4 }, (_, i) => i * 0.5) : [];
  const downbeats = grid ? Array.from({ length: bars }, (_, i) => i * 4) : [];
  return { part: 'lead', difficulty: 'easy', lanes: 4, duration, secondsPerBeat: 0.5, beats, downbeats, notes };
}

describe('Speed Up', () => {
  it('ends a stretch every eight bars, with a bar grid or without', () => {
    expect(stretchEnds(chart())).toEqual([16, 32, 48, 64]);
    expect(stretchEnds(chart({ grid: false }))).toEqual([16, 32, 48, 64, 80]);
  });
  it('starts counting at the first note, and waits for enough notes', () => {
    expect(stretchEnds(chart({ from: 10 }))[0]).toBe(26);
    expect(stretchEnds(chart({ every: 4 }))[0]).toBe(30);
    expect(stretchEnds({ ...chart(), notes: [] })).toEqual([]);
  });
  it('gets faster once a clean stretch is over, and only once', () => {
    const s = new SpeedUp(chart());
    expect(s.reach(16.1)).toBe(false);
    expect(s.reach(16.2)).toBe(true);
    expect(s.rate).toBe(1.05);
    // A pause winds the song back over the end of the stretch.
    expect(s.reach(15)).toBe(false);
    expect(s.reach(16.2)).toBe(false);
  });
  it('keeps its speed through a stretch with a mistake', () => {
    const s = new SpeedUp(chart());
    s.reach(17);
    s.mistake(20);
    expect(s.reach(33)).toBe(false);
    expect(s.rate).toBe(1.05);
    expect(s.reach(49)).toBe(true);
    expect(s.rate).toBe(1.1);
  });
  it('counts a mistake just past the end toward the next stretch', () => {
    const s = new SpeedUp(chart());
    s.mistake(16.05);
    expect(s.reach(16.2)).toBe(true);
    expect(s.reach(33)).toBe(false);
  });
  it('stops at the top speed', () => {
    const s = new SpeedUp(chart({ bars: 200 }));
    s.reach(Infinity);
    expect(s.rate).toBe(TOP_SPEED);
  });
});

describe('the clock of a song that changes speed', () => {
  it('runs on without a jump, and still knows the time before the change', () => {
    const c = new SongClock();
    c.start(100, -2, 1);
    c.change(110, 1.5);
    c.change(120, 2);
    expect(c.songAt(99)).toBe(-3);
    expect(c.songAt(109)).toBe(7);
    expect(c.songAt(110)).toBe(8);
    expect(c.songAt(112)).toBe(11);
    expect(c.songAt(121)).toBe(25);
    for (const at of [101, 110, 115, 120, 130]) expect(c.contextAt(c.songAt(at))).toBeCloseTo(at);
  });
});
