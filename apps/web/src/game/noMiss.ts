/**
 * No Miss: the first miss ends the song, and it is played again from the start. What counts as a
 * miss here, and how far each part of a song was ever played without one.
 */
import type { Chart, Difficulty, Part } from '@soundwave/core/chart/types';
import type { GameEvent } from '@soundwave/core/game/GameSession';
import { WINDOWS } from '@soundwave/core/game/judge';

/**
 * What changes the rules a set is played by: No Miss (here) and Speed Up (see speedUp). Any of them
 * can be on together; with none on, the standard rules hold.
 */
export type Modifier = 'no-miss' | 'speed-up';
const MODIFIERS: Modifier[] = ['no-miss', 'speed-up'];

/** `on` with `m` switched on or off, always in the same order. */
export const toggled = (on: Modifier[], m: Modifier) => MODIFIERS.filter((x) => on.includes(x) !== (x === m));

/**
 * The song time of the mistake `e` tells of, or null when it is none: what ends a No Miss run, and
 * costs a Speed Up run its next step. A note not played is one, and so is a press with no note there
 * (or the lanes could be mashed). Letting a held note go early or late is forgiven, as it is for a full combo, and so are presses before the first
 * note is hit. `now` is the song time of the event; `forgiven` the time up to which a press without
 * a note is let off: resuming winds the song back over notes already hit, and playing them along
 * again is no mistake.
 */
export function mistakeAt(e: GameEvent, chart: Chart, now: number, started: boolean, forgiven = -Infinity): number | null {
  if (e.type === 'miss') return chart.notes[e.noteIndex].t;
  if (e.type === 'ghost' && started && now > forgiven) return now;
  return null;
}

/** How long after the moment a song was paused at a press may still belong to a note hit before it. */
export const RESUME_GRACE = 2 * WINDOWS.good;

export interface NoMissRecord {
  /** The furthest a run came, as a share of the song (0..1; 1 once it was played to the end). */
  best: number;
  /** Runs that ended, in a miss or at the end of the song. */
  tries: number;
}

const KEY = 'soundwave.no-miss';
const MODE_KEY = 'soundwave.game-mode';
/** What a song's records in the game modes are kept under: each part and difficulty has its own. */
export const runKey = (songId: string, part: Part, difficulty: Difficulty) => `${songId}:${part}:${difficulty}`;

/** Where a No Miss run's record is kept: coming as far while the song speeds up is a record of its own. */
export const noMissKey = (key: string, modifiers: Modifier[]) => (modifiers.includes('speed-up') ? `${key}:speed-up` : key);

function load(): Record<string, NoMissRecord> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, NoMissRecord>;
  } catch {
    /* none saved */
  }
  return {};
}

export function noMissRecord(key: string): NoMissRecord {
  const r = load()[key];
  const best = Number(r?.best);
  const tries = Number(r?.tries);
  return { best: best > 0 ? Math.min(1, best) : 0, tries: tries > 0 ? Math.floor(tries) : 0 };
}

/** Counts a run that came as far as `at` (0..1), and gives the record as it was before it. */
export function addNoMissRun(key: string, at: number): NoMissRecord {
  const before = noMissRecord(key);
  const best = Math.max(before.best, Math.min(1, Math.max(0, at)));
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), [key]: { best, tries: before.tries + 1 } }));
  } catch {
    /* storage unavailable */
  }
  return before;
}

/** A share of the song in whole percent; never 100 for a run that did not reach the end. */
export const percentThrough = (at: number) => (at >= 1 ? 100 : Math.min(99, Math.max(0, Math.floor(at * 100))));

/** The modifiers chosen last (kept as their names with commas between; anything else counts as none). */
export function loadModifiers(): Modifier[] {
  try {
    const saved = (localStorage.getItem(MODE_KEY) ?? '').split(',');
    return MODIFIERS.filter((m) => saved.includes(m));
  } catch {
    return [];
  }
}

export function saveModifiers(modifiers: Modifier[]) {
  try {
    localStorage.setItem(MODE_KEY, modifiers.join(','));
  } catch {
    /* storage unavailable */
  }
}
