/**
 * Speed Up: the song starts at its own speed and gets a little faster after every stretch played
 * without a mistake. Where the stretches end, how fast it has become, and the top speed each part of
 * a song was finished at.
 *
 * Only playback speeds up. Notes are judged in song time as ever, so a run is an ordinary one to a
 * replay or a server, and the timing windows shrink with the speed: faster is never easier.
 */
import type { Chart } from '@soundwave/core/chart/types';
import { WINDOWS } from '@soundwave/core/game/judge';

export const SPEED_STEP = 0.05;
export const TOP_SPEED = 1.5;
/** A stretch is this many bars, and longer while it has fewer notes than MIN_NOTES. */
const BARS = 8;
const MIN_NOTES = 8;
/** The length of a bar for a chart without a bar grid, s. */
const PLAIN_BAR = 2;

/** The song times at which the stretches end, each on a bar line. What is left after the last one earns nothing. */
export function stretchEnds(chart: Chart): number[] {
  let bars = chart.downbeats.map((i) => chart.beats[i]).filter((t) => t !== undefined);
  if (bars.length < 2) bars = Array.from({ length: Math.floor(chart.duration / PLAIN_BAR) + 1 }, (_, i) => i * PLAIN_BAR);
  const first = chart.notes[0]?.t ?? Infinity;
  const ends: number[] = [];
  let count = 0;
  let notes = 0;
  let i = 0;
  for (const bar of bars) {
    while (i < chart.notes.length && chart.notes[i].t < bar) {
      i++;
      notes++;
    }
    // The intro before the first note belongs to no stretch.
    if (bar <= first) continue;
    count++;
    if (count < BARS || notes < MIN_NOTES) continue;
    ends.push(bar);
    count = 0;
    notes = 0;
  }
  return ends;
}

/** One run's speed. Told of every mistake and of the song time as it passes. */
export class SpeedUp {
  rate = 1;
  private readonly ends: number[];
  private next = 0;
  private readonly mistakes: number[] = [];

  constructor(chart: Chart) {
    this.ends = stretchEnds(chart);
  }

  /** `at`: the song time of the note or the press that went wrong (see `mistakeAt`). */
  mistake(at: number) {
    this.mistakes.push(at);
  }

  /** The song reached time `t`, with everything up to it judged. True when it gets faster now. */
  reach(t: number): boolean {
    const before = this.rate;
    // A stretch is over once its last note can no longer be hit.
    while (this.next < this.ends.length && t > this.ends[this.next] + WINDOWS.good) {
      const from = this.next > 0 ? this.ends[this.next - 1] : -Infinity;
      const to = this.ends[this.next++];
      if (this.mistakes.some((m) => m >= from && m < to)) continue;
      this.rate = Math.min(TOP_SPEED, Math.round((this.rate + SPEED_STEP) * 100) / 100);
    }
    return this.rate > before;
  }
}

/** "1.15×" */
export const speedLabel = (rate: number) => `${rate.toFixed(2)}×`;

const KEY = 'soundwave.speed-up';

function load(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, number>;
  } catch {
    /* none saved */
  }
  return {};
}

/** The top speed a song was finished at (0: never finished in Speed Up). `key`: see `runKey`. */
export function topSpeed(key: string): number {
  const v = Number(load()[key]);
  return v >= 1 ? Math.min(TOP_SPEED, v) : 0;
}

/** Keeps the speed a finished run reached, if it is the fastest so far. */
export function addSpeedRun(key: string, rate: number) {
  if (rate <= topSpeed(key)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), [key]: rate }));
  } catch {
    /* storage unavailable */
  }
}
