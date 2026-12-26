/**
 * The songs the player has finished, one entry each time: what their progress is worked out from
 * (src/game/progress.ts). They live in a database of their own, beside the songs': it never changes
 * the songs' database or its version. Entries keep the song's name, so they stay when it is deleted.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { DIFFICULTIES, PARTS, type Difficulty, type Part } from '@soundwave/core/chart/types';
import { GOLD_STARS } from '@soundwave/core/game/scoring';
import type { Play } from '@soundwave/core/game/progress';
import { listAllScores, listReplays, listSongs, type BestScore, type SongMeta } from './db';
import type { ReplayMeta } from './replays';

interface PlaysDB extends DBSchema {
  plays: { key: string; value: Play };
  /** `begun`: the runs from before there was a history are in it. */
  marks: { key: string; value: number };
}

const NAME = 'soundwave-progress';
let db: Promise<IDBPDatabase<PlaysDB>> | null = null;
const open = () =>
  (db ??= openDB<PlaysDB>(NAME, 1, {
    upgrade(d) {
      d.createObjectStore('plays', { keyPath: 'id' });
      d.createObjectStore('marks');
    },
  }));

export const newPlayId = (date: number) => `play-${date.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** The same run, as the scores, the replays and the history each know it. */
const runKey = (r: Pick<Play, 'songId' | 'part' | 'difficulty' | 'score'>) => `${r.songId}:${r.part}:${r.difficulty}:${r.score}`;

/**
 * The runs the library remembers that the history does not: its saved replays, and the best scores
 * whose replay is gone (of those, the notes hit and the longest streak are not known).
 */
export function playsFromLibrary(
  scores: readonly BestScore[],
  replays: readonly ReplayMeta[],
  songs: readonly SongMeta[],
  have: readonly Play[],
): Play[] {
  const known = new Set(have.map(runKey));
  const byId = new Map(songs.map((s) => [s.id, s]));
  const out: Play[] = [];
  for (const r of replays) {
    const { score, stars, accuracy, fullCombo, bestStreak, counts } = r.results;
    const key = runKey({ ...r, score });
    if (score <= 0 || known.has(key)) continue;
    known.add(key);
    out.push({
      id: `play-of-${r.id}`,
      date: r.date,
      songId: r.songId,
      title: r.title,
      artist: r.artist,
      part: r.part,
      difficulty: r.difficulty,
      score,
      stars,
      accuracy,
      fullCombo,
      bestStreak,
      hits: counts.perfect + counts.great + counts.good,
      seconds: r.duration,
      mode: r.mode ?? 'solo',
    });
  }
  for (const s of scores) {
    const song = byId.get(s.songId);
    if (!song || s.score <= 0 || known.has(runKey(s))) continue;
    out.push({
      id: `play-of-${s.key}`,
      date: s.date,
      songId: s.songId,
      title: song.title,
      artist: song.artist,
      part: s.part,
      difficulty: s.difficulty,
      score: s.score,
      stars: s.stars,
      accuracy: s.accuracy,
      fullCombo: s.fullCombo,
      bestStreak: 0,
      hits: 0,
      seconds: song.duration,
      mode: 'solo',
    });
  }
  return out;
}

/** Brings the runs the library remembers into the history: once on its own, and after a backup was imported. */
export async function fillFromLibrary(again = false): Promise<void> {
  const d = await open();
  if (!again && (await d.get('marks', 'begun'))) return;
  const [scores, replays, songs, have] = await Promise.all([listAllScores(), listReplays(), listSongs(), d.getAll('plays')]);
  const found = playsFromLibrary(scores, replays, songs, have);
  const tx = d.transaction(['plays', 'marks'], 'readwrite');
  for (const p of found) void tx.objectStore('plays').put(p);
  void tx.objectStore('marks').put(Date.now(), 'begun');
  await tx.done;
}

let filled: Promise<void> | null = null;
/** Everything waits for the first fill, so a song finished meanwhile is not found there a second time. */
const ready = () =>
  (filled ??= fillFromLibrary().catch((e) => {
    // Tried again the next time the history is read.
    filled = null;
    console.warn('could not bring earlier runs into the history', e);
  }));

/** Every song finished, the latest first. */
export async function listPlays(): Promise<Play[]> {
  await ready();
  return (await (await open()).getAll('plays')).sort((a, b) => b.date - a.date);
}

/** Adds entries; ones already there (by id) are left as they are. */
export async function addPlays(plays: readonly Play[]): Promise<void> {
  if (!plays.length) return;
  await ready();
  const tx = (await open()).transaction('plays', 'readwrite');
  for (const p of plays) if (!(await tx.store.getKey(p.id))) void tx.store.put(p);
  await tx.done;
}

/** Deletes the whole history (with the library). */
export async function deletePlays(): Promise<void> {
  const opened = db;
  db = null;
  filled = null;
  if (opened) (await opened.catch(() => undefined))?.close();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Your progress could not be deleted.'));
    req.onblocked = () => reject(new Error('The game is open in another tab or window. Close it, then try again.'));
  });
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 500) : '');
const count = (v: unknown) => (finite(v) ? Math.max(0, Math.round(v)) : 0);

/** Entries read from a backup: whatever is not a well-formed one is dropped. */
export function cleanPlays(raw: unknown): Play[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): Play[] => {
    if (!r || typeof r !== 'object') return [];
    const p = r as Record<string, unknown>;
    if (typeof p.id !== 'string' || !p.id || p.id.length > 200 || typeof p.songId !== 'string' || p.songId.length > 200) return [];
    if (!PARTS.includes(p.part as Part) || !DIFFICULTIES.includes(p.difficulty as Difficulty)) return [];
    if (!finite(p.date) || p.date <= 0 || p.date > 8.64e15 || !finite(p.score) || !finite(p.stars) || !finite(p.accuracy)) return [];
    const parts = Array.isArray(p.parts) ? PARTS.filter((x) => (p.parts as unknown[]).includes(x)) : [];
    return [
      {
        id: p.id,
        date: p.date,
        songId: p.songId,
        title: text(p.title),
        artist: text(p.artist),
        part: p.part as Part,
        difficulty: p.difficulty as Difficulty,
        score: count(p.score),
        stars: Math.min(GOLD_STARS, count(p.stars)),
        accuracy: Math.min(1, Math.max(0, p.accuracy)),
        fullCombo: p.fullCombo === true,
        bestStreak: count(p.bestStreak),
        hits: count(p.hits),
        seconds: finite(p.seconds) ? Math.max(0, p.seconds) : 0,
        mode: p.mode === 'versus' || p.mode === 'showdown' ? p.mode : 'solo',
        ...(parts.length ? { parts } : {}),
      },
    ];
  });
}
