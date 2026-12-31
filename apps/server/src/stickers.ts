/**
 * The server's own count of what each player has played, which their stickers are worked out from
 * (packages/core/src/game/stickers.ts).
 *
 * A player's game counts too, but its history lies on their computer and can be edited, so nothing
 * it says about stickers is taken: only runs that came through POST /scores, judged again from
 * their inputs, are counted here, with the server's clock. A run that is a true one but not one a
 * person just played (see `refused`) still has its place on the boards and counts for no sticker.
 *
 * What this cannot tell: a program that plays a chart as unevenly as a person would, in the time a
 * person takes.
 */
import { createHash } from 'node:crypto';
import type { Chart } from '@soundwave/core/chart/types';
import type { Results } from '@soundwave/core/game/GameSession';
import type { Play } from '@soundwave/core/game/progress';
import { OP, ReplayPlayback, type ReplayInputs } from '@soundwave/core/game/replay';
import { PHOTO_POINTS, tallyOf, type FeatId, type Tally } from '@soundwave/core/game/stickers';
import type { Difficulty, Part, PartyMode, ResultLine, ScoreSubmission } from '@soundwave/core/net/protocol';
import type { Store } from './db.ts';

const PARTS: readonly Part[] = ['vocals', 'lead', 'bass', 'drums'];

/** A chart shorter than this, or with fewer notes, is no song to finish. */
const SECONDS_MIN = 30;
const NOTES_MIN = 20;
/** Notes that count per second of song: the game's own charts stay under it, a chart stuffed with notes does not. */
const HITS_PER_S = 15;
/** How long after its last hit a run still counts as time played: the rest of a chart nobody plays is not. */
const TAIL_S = 60;
/** The least part of a song's length that must have gone by since the player's last one: songs cannot be played at the same time. */
const PACE = 0.5;
/** Nobody hits note after note this evenly (the spread of how far off they are, seconds). */
const MACHINE_S = 0.002;
const MACHINE_NOTES = 40;
/** Two runs with the same presses in the same order, this close in time throughout, are one run sent twice. */
const COPY_S = 0.002;
/** A win in a party and the winner's run reach the server apart, by this much at most. */
const WIN_MS = 10 * 60_000;

/** What judging a run again says about it. */
export interface Measured {
  results: Results;
  hits: number;
  /** The song time of the last hit. */
  lastHit: number;
  /** How unevenly the notes were hit: the standard deviation of how far off each was, seconds. */
  spread: number;
}

/** Judges a run again, and looks at how it was played. */
export function measure(chart: Chart, inputs: ReplayInputs): Measured {
  const p = new ReplayPlayback(chart, inputs);
  let hits = 0;
  let lastHit = 0;
  let sum = 0;
  let squares = 0;
  p.session.on((e) => {
    if (e.type !== 'hit') return;
    hits++;
    lastHit = Math.max(lastHit, chart.notes[e.noteIndex].t);
    sum += e.delta;
    squares += e.delta * e.delta;
  });
  p.finish();
  return { results: p.session.results(), hits, lastHit, spread: hits ? Math.sqrt(Math.max(0, squares / hits - (sum / hits) ** 2)) : 0 };
}

interface PlayRow {
  id: string;
  user: string;
  at: number;
  offset: number;
  song_id: string;
  title: string;
  artist: string;
  part: Part;
  difficulty: Difficulty;
  score: number;
  stars: number;
  accuracy: number;
  full_combo: number;
  best_streak: number;
  hits: number;
  seconds: number;
  mode: Play['mode'];
  /** The parts the song has, as the player's game says, with commas between them. */
  parts: string;
}

/** A run as it was sent, once it is known to be a true one. */
export interface Taken {
  id: string;
  user: string;
  songId: string;
  chartId: string;
  chart: Chart;
  inputs: ReplayInputs;
  measured: Measured;
  sent: Pick<ScoreSubmission, 'title' | 'artist' | 'offset' | 'parts' | 'mode'>;
}

export class Stickers {
  private readonly store: Store;
  private readonly now: () => number;
  /** Wins in a party whose run is not here yet: by player, the score they won with. */
  private readonly wins = new Map<string, { feat: FeatId; score: number; at: number }[]>();

  constructor(store: Store, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
    const first = !store.columnsOf('plays').length;
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS plays (
        id TEXT PRIMARY KEY,
        user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        offset INTEGER NOT NULL,
        song_id TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        part TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        score INTEGER NOT NULL,
        stars INTEGER NOT NULL,
        accuracy REAL NOT NULL,
        full_combo INTEGER NOT NULL,
        best_streak INTEGER NOT NULL,
        hits INTEGER NOT NULL,
        seconds REAL NOT NULL,
        mode TEXT NOT NULL,
        parts TEXT NOT NULL,
        run TEXT NOT NULL UNIQUE
      );
      CREATE INDEX IF NOT EXISTS plays_user ON plays (user, at);
      CREATE INDEX IF NOT EXISTS plays_song ON plays (song_id, part);
      CREATE TABLE IF NOT EXISTS feats (
        user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        at INTEGER NOT NULL,
        play TEXT NOT NULL,
        PRIMARY KEY (user, id)
      );
    `);
    if (first) this.fromScores();
  }

  /**
   * A server from before stickers has its players' best runs, judged when they came: they are where
   * the count starts. Their presses stand for the notes hit, which were not kept.
   */
  private fromScores() {
    if (!this.store.columnsOf('scores').length) return;
    const rows = this.store.db
      .prepare('SELECT s.*, c.json AS chart FROM scores s JOIN charts c ON c.id = s.chart_id ORDER BY s.at')
      .iterate() as unknown as Iterable<PlayRow & { chart_id: string; chart: string; ops: Uint8Array; times: Uint8Array }>;
    const found: [PlayRow, string][] = [];
    for (const { ops, times, chart: json, chart_id, ...r } of rows) {
      const chart = JSON.parse(json) as Chart;
      if (chart.duration < SECONDS_MIN || chart.notes.length < NOTES_MIN) continue;
      let presses = 0;
      for (const op of ops) if ((op & 7) === OP.press) presses++;
      const hits = Math.round(Math.min(presses, chart.notes.length, chart.duration * HITS_PER_S));
      found.push([{ ...r, offset: 0, hits, seconds: chart.duration, mode: 'solo', parts: '' }, runKey(chart_id, ops, times)]);
    }
    this.store.db.exec('BEGIN');
    for (const [row, run] of found) this.insert(row, run);
    this.store.db.exec('COMMIT');
  }

  private insert(r: PlayRow, run: string) {
    this.store.db
      .prepare(
        `INSERT OR IGNORE INTO plays (id, user, at, offset, song_id, title, artist, part, difficulty, score, stars, accuracy,
           full_combo, best_streak, hits, seconds, mode, parts, run)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        r.id,
        r.user,
        r.at,
        r.offset,
        r.song_id,
        r.title,
        r.artist,
        r.part,
        r.difficulty,
        r.score,
        r.stars,
        r.accuracy,
        r.full_combo,
        r.best_streak,
        r.hits,
        r.seconds,
        r.mode,
        r.parts,
        run,
      );
  }

  /**
   * Why a run judged true still counts for no sticker, or null when it counts. Asked before the run
   * is written down with the scores, which it is compared with.
   */
  private refused(t: Taken, run: string, seconds: number): 'short' | 'machine' | 'copy' | 'pace' | null {
    const { chart, inputs, measured, user } = t;
    if (measured.results.score <= 0 || chart.duration < SECONDS_MIN || chart.notes.length < NOTES_MIN) return 'short';
    if (measured.hits >= MACHINE_NOTES && measured.spread < MACHINE_S) return 'machine';
    if (this.store.db.prepare('SELECT 1 FROM plays WHERE run = ?').get(run)) return 'copy';
    // Anyone can watch a run on a board, so its inputs are there to be sent again a little shifted.
    const alike = this.store.db.prepare('SELECT times FROM scores WHERE chart_id = ? AND ops = ?').all(t.chartId, inputs.ops) as {
      times: Uint8Array;
    }[];
    if (alike.some((r) => sameRun(r.times, inputs.times))) return 'copy';
    const last = this.store.db.prepare('SELECT MAX(at) AS at FROM plays WHERE user = ?').get(user) as { at: number | null };
    if (last.at !== null && this.now() - last.at < seconds * PACE * 1000) return 'pace';
    return null;
  }

  /** Counts a run for its player's stickers; false when it is one that does not count. */
  count(t: Taken): boolean {
    const { results, hits, lastHit } = t.measured;
    const run = runKey(t.chartId, t.inputs.ops, bytesOf(t.inputs.times));
    const seconds = Math.min(t.chart.duration, lastHit + TAIL_S);
    if (this.refused(t, run, seconds)) return false;
    const { offset, mode, parts } = t.sent;
    this.insert(
      {
        id: t.id,
        user: t.user,
        at: this.now(),
        // The furthest any clock on Earth is from UTC.
        offset: Number.isInteger(offset) ? Math.max(-12 * 60, Math.min(14 * 60, offset!)) : 0,
        song_id: t.songId,
        title: String(t.sent.title ?? '').slice(0, 200),
        artist: String(t.sent.artist ?? '').slice(0, 200),
        part: t.chart.part,
        difficulty: t.chart.difficulty,
        score: results.score,
        stars: results.stars,
        accuracy: results.accuracy,
        full_combo: results.fullCombo ? 1 : 0,
        best_streak: results.bestStreak,
        hits: Math.round(Math.min(hits, seconds * HITS_PER_S)),
        seconds,
        mode: mode === 'versus' || mode === 'showdown' ? mode : 'solo',
        parts: Array.isArray(parts) ? PARTS.filter((p) => parts.includes(p)).join(',') : '',
      },
      run,
    );
    this.settle(t.user);
    return true;
  }

  /** A player did something only the server can say happened, with one of the runs it counted. */
  feat(user: string, id: FeatId, play: string) {
    this.store.db
      .prepare('INSERT OR IGNORE INTO feats (user, id, at, play) SELECT user, ?, ?, id FROM plays WHERE id = ? AND user = ?')
      .run(id, this.now(), play, user);
  }

  /**
   * A party's song is over. Its scores are what the players' games said, so a win only counts once
   * the winner's run, judged here, has the very score they won with.
   */
  partyResults(mode: PartyMode, lines: readonly ResultLine[], standing: readonly string[]) {
    let win: { user: string; feat: FeatId; score: number } | undefined;
    if (mode === 'showdown') {
      const last = standing.length === 1 && lines.length > 1 ? lines.find((l) => l.id === standing[0]) : undefined;
      if (last?.result) win = { user: last.id, feat: 'last', score: last.result.score };
    } else {
      const [a, b] = lines.filter((l) => l.result).sort((x, y) => y.result!.score - x.result!.score);
      const by = a && b ? a.result!.score - b.result!.score : 0;
      if (by > 0 && by <= PHOTO_POINTS) win = { user: a.id, feat: 'photo', score: a.result!.score };
    }
    if (!win) return;
    this.wins.set(win.user, [...(this.wins.get(win.user) ?? []), { feat: win.feat, score: win.score, at: this.now() }]);
    this.settle(win.user);
  }

  /** Gives a player the wins whose runs are here, and drops the ones whose run never came. */
  private settle(user: string) {
    const open = this.wins.get(user);
    if (!open) return;
    const left = open.filter((w) => {
      if (this.now() - w.at > WIN_MS) return false;
      const play = this.store.db
        .prepare('SELECT id FROM plays WHERE user = ? AND score = ? AND mode = ? AND at >= ? ORDER BY at DESC LIMIT 1')
        .get(user, w.score, w.feat === 'last' ? 'showdown' : 'versus', w.at - WIN_MS) as { id: string } | undefined;
      if (play) this.feat(user, w.feat, play.id);
      return !play;
    });
    if (left.length) this.wins.set(user, left);
    else this.wins.delete(user);
  }

  /** A moderator removed a run: it counts for nothing any more. */
  forget(id: string) {
    this.store.db.prepare('DELETE FROM plays WHERE id = ?').run(id);
    this.store.db.prepare('DELETE FROM feats WHERE play = ?').run(id);
  }

  private rowsOf(user: string) {
    return this.store.db.prepare('SELECT * FROM plays WHERE user = ? ORDER BY at').all(user) as unknown as PlayRow[];
  }

  /** What a player's stickers are worked out from. */
  tally(user: string): Tally {
    // Which parts a song has only a game can say. One that leaves some out to have fewer to play is
    // put right by everyone who has played the others.
    const proven = new Map<string, Set<string>>();
    for (const r of this.store.db
      .prepare('SELECT DISTINCT song_id, part FROM plays WHERE song_id IN (SELECT song_id FROM plays WHERE user = ?)')
      .all(user) as { song_id: string; part: string }[]) {
      const has = proven.get(r.song_id) ?? new Set();
      proven.set(r.song_id, has.add(r.part));
    }
    const plays = this.rowsOf(user).map((r): Play => {
      const said = r.parts ? r.parts.split(',') : [];
      return {
        id: r.id,
        date: r.at,
        offset: r.offset,
        songId: r.song_id,
        title: r.title,
        artist: r.artist,
        part: r.part,
        difficulty: r.difficulty,
        score: r.score,
        stars: r.stars,
        accuracy: r.accuracy,
        fullCombo: !!r.full_combo,
        bestStreak: r.best_streak,
        hits: r.hits,
        seconds: r.seconds,
        mode: r.mode,
        ...(said.length ? { parts: PARTS.filter((p) => said.includes(p) || proven.get(r.song_id)?.has(p)) } : {}),
      };
    });
    const feats = this.store.db.prepare('SELECT id, at AS date FROM feats WHERE user = ?').all(user) as { id: FeatId; date: number }[];
    return tallyOf(plays, feats, this.now());
  }

  /** What a player's data export carries of it. */
  exportOf(user: string) {
    return {
      songsFinished: this.rowsOf(user).map(({ user: _, at, full_combo, ...r }) => ({
        ...r,
        full_combo: !!full_combo,
        at: new Date(at).toISOString(),
      })),
      withOthers: this.store.db.prepare('SELECT id, at, play FROM feats WHERE user = ?').all(user),
    };
  }
}

const bytesOf = (times: Float32Array) => new Uint8Array(times.buffer, times.byteOffset, times.byteLength);
const runKey = (chartId: string, ops: Uint8Array, times: Uint8Array) =>
  createHash('sha256').update(chartId).update(ops).update(times).digest('hex');

/** Whether two runs with the same presses are one: each time apart by the same amount, all the way through. */
function sameRun(stored: Uint8Array, times: Float32Array): boolean {
  if (stored.byteLength !== times.byteLength) return false;
  const a = new Float32Array(stored.slice().buffer);
  let n = 0;
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - times[i];
    if (!Number.isFinite(d)) continue;
    n++;
    sum += d;
    squares += d * d;
  }
  return n > 0 && Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)) < COPY_S;
}
