import { describe, expect, it } from 'vitest';
import type { Chart, Note } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import { ReplayRecorder, replayResults } from '@soundwave/core/game/replay';
import { clock, runDetail, sectionAccuracy, sectionChart, timingWords } from '../src/game/runDetail';

/** 80 seconds of one note every half second, in turn on four lanes. */
function chartOf(notes?: Note[]): Chart {
  const beats = Array.from({ length: 161 }, (_, i) => i * 0.5);
  return {
    part: 'lead',
    difficulty: 'medium',
    lanes: 4,
    notes: notes ?? Array.from({ length: 158 }, (_, i) => ({ t: 1 + i * 0.5, lane: i % 4, dur: 0, phrase: -1 })),
    beats,
    downbeats: beats.map((_, i) => i).filter((i) => i % 4 === 0),
    secondsPerBeat: 0.5,
    duration: 80,
  };
}

/** Plays every note `off` seconds from its time, but the ones `skip` names. */
function play(chart: Chart, off: (n: Note, i: number) => number, skip: (n: Note) => boolean = () => false) {
  const rec = new ReplayRecorder(new GameSession(chart));
  chart.notes.forEach((n, i) => {
    if (skip(n)) return;
    const t = n.t + off(n, i);
    rec.press(n.lane, t);
    rec.release(n.lane, t + 0.05);
  });
  rec.end();
  return rec.take();
}

const FOUND = [{ start: 0 }, { start: 20 }, { start: 40 }, { start: 60 }];

describe('the timing of a run', () => {
  it('says early for presses before the beat, and late for ones after it', () => {
    const chart = chartOf();
    expect(
      runDetail(
        chart,
        play(chart, () => -0.03),
      ).timing!.medianMs,
    ).toBeCloseTo(-30, 0);
    expect(
      runDetail(
        chart,
        play(chart, () => 0.02),
      ).timing!.medianMs,
    ).toBeCloseTo(20, 0);
  });

  it('counts every hit once, the ones on the beat in the middle', () => {
    const chart = chartOf();
    const { bins } = runDetail(
      chart,
      play(chart, () => 0),
    ).timing!;
    expect(bins.length % 2).toBe(1);
    expect(bins[(bins.length - 1) / 2]).toBe(chart.notes.length);
    const spread = runDetail(
      chart,
      play(chart, (_, i) => (i % 2 ? 0.12 : -0.12)),
    ).timing!.bins;
    expect(spread.reduce((a, b) => a + b, 0)).toBe(chart.notes.length);
    expect(spread.slice(0, 7).reduce((a, b) => a + b, 0)).toBe(chart.notes.length / 2);
  });

  it('says nothing after a handful of hits', () => {
    const chart = chartOf();
    expect(
      runDetail(
        chart,
        play(
          chart,
          () => 0,
          (n) => n.t > 4,
        ),
      ).timing,
    ).toBeUndefined();
  });

  it('is said in words', () => {
    expect(timingWords(-14.4)).toBe('14 ms early');
    expect(timingWords(22)).toBe('22 ms late');
    expect(timingWords(5)).toBe('Right on the beat');
  });
});

describe('the sections of a run', () => {
  it('hold every note of the chart, and add up to the accuracy of the run', () => {
    const chart = chartOf();
    const inputs = play(
      chart,
      () => 0,
      (n) => n.t >= 40 && n.t < 47,
    );
    const { sections, worst } = runDetail(chart, inputs, FOUND);
    expect(sections.map((s) => s.start)).toEqual([0, 20, 40, 60]);
    expect(sections.at(-1)!.end).toBe(80);
    expect(worst).toBe(2);
    expect(sectionAccuracy(sections[2])).toBeCloseTo(26 / 40);
    const hits = sections.reduce((n, s) => n + s.hits, 0);
    expect(hits / chart.notes.length).toBeCloseTo(replayResults(chart, inputs).accuracy);
  });

  it('have no worst one when nothing was missed', () => {
    const chart = chartOf();
    expect(
      runDetail(
        chart,
        play(chart, () => 0),
        FOUND,
      ).worst,
    ).toBeUndefined();
  });

  it('join a neighbour when they have hardly any notes', () => {
    const chart = chartOf();
    const { sections } = runDetail(
      chart,
      play(chart, () => 0),
      [{ start: 0 }, { start: 2 }, { start: 40 }, { start: 78 }],
    );
    expect(sections.map((s) => [s.start, s.end])).toEqual([
      [0, 40],
      [40, 80],
    ]);
  });

  it('are cut on bar lines when the analysis found none', () => {
    const chart = chartOf();
    const { sections } = runDetail(
      chart,
      play(chart, () => 0),
    );
    expect(sections.length).toBeGreaterThan(3);
    const bars = new Set(chart.downbeats.map((i) => chart.beats[i]));
    for (const s of sections) expect(bars.has(s.start)).toBe(true);
    expect(sections.reduce((n, s) => n + s.notes, 0)).toBe(chart.notes.length);
  });

  it('manage a chart without notes', () => {
    const chart = chartOf([]);
    const d = runDetail(
      chart,
      play(chart, () => 0),
      FOUND,
    );
    expect(d.worst).toBeUndefined();
    expect(d.timing).toBeUndefined();
  });
});

describe('a section to practice', () => {
  it('has the notes the section was measured on, so before and after compare', () => {
    const chart = chartOf();
    const { sections } = runDetail(
      chart,
      play(
        chart,
        () => 0,
        (n) => n.t < 10,
      ),
      FOUND,
    );
    for (const s of sections) {
      const cut = sectionChart(chart, s);
      expect(cut.notes).toHaveLength(s.notes);
      expect(cut.duration).toBe(s.end);
    }
  });

  it('ends a hold that runs past it', () => {
    const chart = chartOf([
      { t: 5, lane: 0, dur: 0, phrase: -1 },
      { t: 19, lane: 1, dur: 4, release: true, phrase: -1 },
    ]);
    const cut = sectionChart(chart, { start: 0, end: 20 });
    expect(cut.notes[1]).toMatchObject({ dur: 1, release: false });
    expect(chart.notes[1].dur).toBe(4);
  });
});

it('tells the time of the very start too', () => {
  expect([clock(0), clock(59.9), clock(80)]).toEqual(['0:00', '0:59', '1:20']);
});
