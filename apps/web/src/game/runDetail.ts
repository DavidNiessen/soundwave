/**
 * What a finished run says beyond its score: whether its presses came early or late, and how each
 * section of the song went. Both are read by judging the recorded run again (a run's inputs are
 * all there is to it, see replay.ts), so nothing has to be kept while the song is played.
 */
import type { Chart } from '@soundwave/core/chart/types';
import { WINDOWS } from '@soundwave/core/game/judge';
import { ReplayPlayback, type ReplayInputs } from '@soundwave/core/game/replay';

/** How the presses that hit sat around the beat. */
export interface RunTiming {
  /** The middle press, in ms: negative came early, positive late. */
  medianMs: number;
  /** Hits by how far off they were, from the earliest a hit can be to the latest, in equal steps. */
  bins: number[];
}

export interface RunSection {
  /** Song time, seconds. */
  start: number;
  end: number;
  notes: number;
  hits: number;
}

export interface RunDetail {
  /** Missing when too few notes were hit to say anything about them. */
  timing?: RunTiming;
  sections: RunSection[];
  /** The section to practice: the one with the largest share of its notes missed. Missing when none was. */
  worst?: number;
}

/** An odd number, so that one step stands on the beat. */
const BINS = 15;
/** With fewer hits than this, the middle one says more about luck than about the player. */
const MIN_HITS = 12;
/** A section with fewer notes joins the one beside it: one miss in three notes is no "33% section". */
const MIN_NOTES = 10;
const MAX_SECTIONS = 12;
/** The number of stretches a song is cut into when its analysis found no sections. */
const EVEN_SECTIONS = 8;
/** This close to the beat is on it, ms: nobody can feel or correct less. */
const ON_TIME_MS = 8;

export const sectionAccuracy = (s: RunSection) => (s.notes ? s.hits / s.notes : 1);

/** "1:20", for the ends of a section (the song's very start included). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Where the player's presses tend to fall, in words. */
export function timingWords(medianMs: number): string {
  const off = Math.round(Math.abs(medianMs));
  if (off <= ON_TIME_MS) return 'Right on the beat';
  return `${off} ms ${medianMs < 0 ? 'early' : 'late'}`;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** The song cut into stretches of about the same length, on its bar lines. */
function evenStarts(chart: Chart): number[] {
  const bars = chart.downbeats.map((i) => chart.beats[i]).filter((t) => t !== undefined);
  const step = Math.ceil(bars.length / EVEN_SECTIONS);
  return step >= 2 ? bars.filter((_, i) => i % step === 0) : [];
}

/**
 * The song's sections with the notes of each. `found` is what the analysis heard (none for a song
 * charted by hand). Neighbours are joined until each has enough notes to speak of.
 */
function sectionsOf(chart: Chart, hit: boolean[], found: readonly { start: number }[]): RunSection[] {
  const starts = found.length >= 2 ? found.map((s) => s.start) : evenStarts(chart);
  const edges = [0, ...starts.filter((t) => t > 0 && t < chart.duration)];
  const out: RunSection[] = edges.map((start, i) => ({ start, end: edges[i + 1] ?? chart.duration, notes: 0, hits: 0 }));
  let at = 0;
  chart.notes.forEach((n, i) => {
    while (at < out.length - 1 && n.t >= out[at].end) at++;
    out[at].notes++;
    if (hit[i]) out[at].hits++;
  });
  while (out.length > 1) {
    let least = 0;
    for (let i = 1; i < out.length; i++) if (out[i].notes < out[least].notes) least = i;
    if (out[least].notes >= MIN_NOTES && out.length <= MAX_SECTIONS) break;
    // Into the smaller neighbour, so that the sections stay about as long as each other.
    const before = out[least - 1];
    const after = out[least + 1];
    const from = !after || (before && before.notes <= after.notes) ? least - 1 : least;
    const [a, b] = [out[from], out[from + 1]];
    out.splice(from, 2, { start: a.start, end: b.end, notes: a.notes + b.notes, hits: a.hits + b.hits });
  }
  return out;
}

export function runDetail(chart: Chart, inputs: ReplayInputs, found: readonly { start: number }[] = []): RunDetail {
  const run = new ReplayPlayback(chart, inputs);
  const hit = new Array<boolean>(chart.notes.length).fill(false);
  const deltas: number[] = [];
  run.session.on((e) => {
    if (e.type !== 'hit') return;
    hit[e.noteIndex] = true;
    deltas.push(e.delta);
  });
  run.finish();

  const sections = sectionsOf(chart, hit, found);
  let worst: number | undefined;
  sections.forEach((s, i) => {
    if (s.hits < s.notes && (worst === undefined || sectionAccuracy(s) < sectionAccuracy(sections[worst]))) worst = i;
  });

  let timing: RunTiming | undefined;
  if (deltas.length >= MIN_HITS) {
    const bins = new Array<number>(BINS).fill(0);
    for (const d of deltas) {
      const k = Math.floor(((d + WINDOWS.good) / (2 * WINDOWS.good)) * BINS);
      bins[Math.max(0, Math.min(BINS - 1, k))]++;
    }
    timing = { medianMs: median(deltas) * 1000, bins };
  }
  return { timing, sections, worst };
}

/**
 * The chart cut down to one section, to practice it. It keeps the song's own times; a hold that
 * runs on past the section ends with it.
 */
export function sectionChart(chart: Chart, s: Pick<RunSection, 'start' | 'end'>): Chart {
  const last = s.end >= chart.duration;
  return {
    ...chart,
    duration: s.end,
    notes: chart.notes
      .filter((n) => n.t >= s.start && (n.t < s.end || last))
      .map((n) => (n.t + n.dur > s.end && !last ? { ...n, dur: Math.max(0, s.end - n.t), release: false } : n)),
  };
}
