/**
 * Which stretch of a replay goes into its video: how the run went over the song, drawn as the
 * timeline of the export screen, and the stretches it offers.
 */
import type { Chart } from '@soundwave/core/chart/types';
import { ReplayPlayback, type ReplayInputs } from '@soundwave/core/game/replay';
import type { VideoClip } from '../game/videoExport';

/** The shortest clip, seconds. */
export const MIN_CLIP = 5;
/** How finely the run is looked at, seconds. */
const STEP = 0.1;

/** How a run went, looked at every `STEP` seconds of the song. */
export interface RunShape {
  length: number;
  /** The score and the streak at each step. */
  score: number[];
  streak: number[];
  overdrive: boolean[];
  /** Song times of the notes hit and missed. */
  hits: number[];
  misses: number[];
}

export function runShape(chart: Chart, inputs: ReplayInputs, length: number): RunShape {
  const playback = new ReplayPlayback(chart, inputs);
  const s = playback.session;
  const run: RunShape = { length, score: [], streak: [], overdrive: [], hits: [], misses: [] };
  s.on((e) => {
    if (e.type === 'hit') run.hits.push(chart.notes[e.noteIndex].t);
    else if (e.type === 'miss') run.misses.push(chart.notes[e.noteIndex].t);
    else if (e.type === 'release-miss') run.misses.push(chart.notes[e.noteIndex].t + chart.notes[e.noteIndex].dur);
  });
  for (let i = 0; i * STEP <= length; i++) {
    playback.advance(i * STEP);
    run.score.push(s.score);
    run.streak.push(s.streak);
    run.overdrive.push(s.overdriveActive);
  }
  return run;
}

export interface RunBar {
  /** How busy it is, 0..1. */
  level: number;
  kind: 'hit' | 'miss' | 'overdrive';
}

/** The run as `count` bars along the song: tall where there is much to play, and how it went there. */
export function runBars(run: RunShape, count: number): RunBar[] {
  const at = (t: number) => Math.min(count - 1, Math.max(0, Math.floor((t / run.length) * count)));
  const notes = Array.from({ length: count }, () => 0);
  const missed = new Set(run.misses.map(at));
  for (const t of run.hits) notes[at(t)]++;
  for (const t of run.misses) notes[at(t)]++;
  // Each bar takes a little of those beside it: a bar holds only a note or two, which alone would jitter.
  const smooth = notes.map((n, i) => n * 0.5 + ((notes[i - 1] ?? 0) + (notes[i + 1] ?? 0)) * 0.25);
  const most = Math.max(...smooth, 1e-6);
  return smooth.map((n, i) => ({
    level: (n / most) ** 0.7,
    kind: missed.has(i) ? 'miss' : run.overdrive[Math.floor(((i + 0.5) / count) * run.overdrive.length)] ? 'overdrive' : 'hit',
  }));
}

/** The last bar line at or before `t`, unless it is more than a few seconds back: a clip starts with the music. */
function onBar(chart: Chart, t: number): number {
  let best = t;
  for (const i of chart.downbeats) {
    const b = chart.beats[i];
    if (b !== undefined && b <= t + 1e-6 && t - b < 4) best = b;
  }
  return Math.max(0, best);
}

/** The `seconds` in which the run scored most. Null when the song is not longer than that. */
export function bestClip(chart: Chart, run: RunShape, seconds = 30): VideoClip | null {
  const span = Math.round(seconds / STEP);
  if (run.score.length <= span + 1) return null;
  let best = 0;
  let most = -1;
  for (let i = 0; i + span < run.score.length; i++) {
    const got = run.score[i + span] - run.score[i];
    if (got > most) [best, most] = [i, got];
  }
  const from = onBar(chart, best * STEP);
  return { from, to: Math.min(run.length, from + seconds) };
}

/** The run's longest streak, from just before its first note to just after its last. Null without one worth showing. */
export function streakClip(chart: Chart, run: RunShape): VideoClip | null {
  let end = 0;
  for (let i = 1; i < run.streak.length; i++) if (run.streak[i] > run.streak[end]) end = i;
  if (run.streak[end] < 10) return null;
  let start = end;
  while (start > 0 && run.streak[start - 1] > 0 && run.streak[start - 1] <= run.streak[start]) start--;
  const from = onBar(chart, Math.max(0, start * STEP - 1));
  const to = Math.min(run.length, end * STEP + 1.5);
  return to - from < MIN_CLIP ? null : { from, to };
}

/** A clip with one end, or all of it, moved to `t`: kept inside the song, and long enough. */
export function moveClip(clip: VideoClip, part: 'from' | 'to' | 'all', t: number, length: number): VideoClip {
  if (part === 'all') {
    const long = clip.to - clip.from;
    const from = Math.max(0, Math.min(length - long, t));
    return { from, to: from + long };
  }
  const least = Math.min(MIN_CLIP, length);
  if (part === 'from') return { ...clip, from: Math.max(0, Math.min(clip.to - least, t)) };
  return { ...clip, to: Math.min(length, Math.max(clip.from + least, t)) };
}

/** Whether a clip is the whole song, which then comes with its lead-in and the finale. */
export const isWhole = (clip: VideoClip, length: number) => clip.from < 0.05 && clip.to > length - 0.05;
