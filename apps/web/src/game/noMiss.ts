/**
 * No Miss: the first miss ends the song, and it is played again from the start. What counts as a
 * miss here, and how far each part of a song was ever played without one.
 */
import type { Chart, Difficulty, Part } from '@soundwave/core/chart/types';
import type { GameEvent } from '@soundwave/core/game/GameSession';
import { WINDOWS } from '@soundwave/core/game/judge';

/** How a set is played: the standard rules, No Miss (here) or Speed Up (see speedUp). */
export type GameMode = 'standard' | 'no-miss' | 'speed-up';
const MODES: GameMode[] = ['standard', 'no-miss', 'speed-up'];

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

export function loadGameMode(): GameMode {
  try {
    return MODES.find((m) => m === localStorage.getItem(MODE_KEY)) ?? 'standard';
  } catch {
    return 'standard';
  }
}

export function saveGameMode(mode: GameMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* storage unavailable */
  }
}
