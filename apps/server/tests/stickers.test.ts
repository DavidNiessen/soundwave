import { beforeEach, describe, expect, it } from 'vitest';
import type { Chart, Difficulty, Part } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import { ReplayRecorder } from '@soundwave/core/game/replay';
import type { ResultLine, ScoreSubmission, SongScore } from '@soundwave/core/net/protocol';
import { Store, type UserRow } from '../src/db.ts';
import { Profiles } from '../src/profiles.ts';
import { Scores } from '../src/scores.ts';

const chartOf = (part: Part = 'lead', difficulty: Difficulty = 'hard', seconds = 60, every = 0.5): Chart => ({
  part,
  difficulty,
  lanes: 4,
  notes: Array.from({ length: Math.floor((seconds - 2) / every) }, (_, i) => ({ t: 1 + i * every, lane: i % 4, dur: 0, phrase: -1 })),
  beats: Array.from({ length: seconds * 2 }, (_, i) => i * 0.5),
  downbeats: [0, 4, 8],
  secondsPerBeat: 0.5,
  duration: seconds,
});

/** A run a person could have played: each note a little off, differently for each `seed`. */
function run(chart: Chart, { seed = 1, uneven = 0.015, notes = chart.notes.length } = {}) {
  const rec = new ReplayRecorder(new GameSession(chart));
  chart.notes.slice(0, notes).forEach((n, i) => {
    const off = Math.sin((i + 1) * 12.9898 * seed) * uneven;
    rec.press(n.lane, n.t + off);
    rec.release(n.lane, n.t + off + 0.05);
  });
  rec.end();
  return { inputs: rec.take(), results: rec.session.results() };
}
const SONG = 'd'.repeat(64);
function send(chart: Chart, r: ReturnType<typeof run>, more: Partial<ScoreSubmission> = {}): ScoreSubmission {
  const { score, stars, accuracy, bestStreak, fullCombo } = r.results;
  return {
    songId: SONG,
    title: 'Song',
    artist: 'Band',
    chart,
    ops: Buffer.from(r.inputs.ops).toString('base64'),
    times: Buffer.from(r.inputs.times.buffer, 0, r.inputs.times.byteLength).toString('base64'),
    result: { score, stars, accuracy, bestStreak, fullCombo },
    parts: ['lead', 'drums'],
    offset: 0,
    ...more,
  };
}

let store: Store;
let scores: Scores;
let clock: number;
const later = (seconds: number) => (clock += seconds * 1000);
const user = (name: string): UserRow => {
  store.addUser({ id: name, name, pubkey: name, role: 'player', created: 0 });
  return store.userById(name)!;
};
const played = (u: UserRow) => scores.stickers.tally(u.id);

beforeEach(() => {
  store = new Store(':memory:');
  clock = Date.UTC(2026, 2, 1, 12);
  scores = new Scores(store, () => clock);
});

describe('what counts for stickers', () => {
  it('is each run judged again, with the server’s own numbers', () => {
    const ana = user('ana');
    const chart = chartOf();
    const r = run(chart);
    expect(scores.submit(ana, send(chart, r))).toMatchObject({ rank: 1, counted: true });
    const t = played(ana);
    expect(t.values).toMatchObject({ plays: 1, songs: 1, hits: chart.notes.length, fullCombos: 1, gold: 1 });
    expect(t.songs[0]).toMatchObject({ id: SONG, parts: 2, done: [1, 1, 1, 0] });
    expect(played(user('ben')).values.plays).toBe(0);
  });

  it('is counted for every run, not only the best ones the boards keep', () => {
    const ana = user('ana');
    const chart = chartOf();
    for (let i = 1; i <= 12; i++) {
      scores.submit(ana, send(chart, run(chart, { seed: i })));
      later(60);
    }
    expect(played(ana).values.plays).toBe(12);
  });

  it('is not the same run twice, whoever sends it, nor one shifted a little', () => {
    const [ana, ben] = [user('ana'), user('ben')];
    const chart = chartOf();
    const r = run(chart);
    scores.submit(ana, send(chart, r));
    later(3600);
    expect(scores.submit(ana, send(chart, r)).counted).toBe(false);
    expect(scores.submit(ben, send(chart, r)).counted).toBe(false);
    // Every press ten milliseconds later: another run to a hash, the same one to an eye.
    const rec = new ReplayRecorder(new GameSession(chart));
    r.inputs.ops.forEach((op, i) => {
      const t = r.inputs.times[i] + 0.01;
      if ((op & 7) === 1) rec.press(op >> 3, t);
      if ((op & 7) === 2) rec.release(op >> 3, t);
    });
    rec.end();
    const shifted = { inputs: rec.take(), results: rec.session.results() };
    expect(scores.submit(ben, send(chart, shifted)).counted).toBe(false);
    expect(scores.submit(ben, send(chart, run(chart, { seed: 7 }))).counted).toBe(true);
  });

  it('is not a run played by a machine', () => {
    const chart = chartOf();
    expect(scores.submit(user('bot'), send(chart, run(chart, { uneven: 0.0005 }))).counted).toBe(false);
  });

  it('takes the time a song takes: runs cannot be sent one after another', () => {
    const ana = user('ana');
    const chart = chartOf();
    expect(scores.submit(ana, send(chart, run(chart, { seed: 1 }))).counted).toBe(true);
    later(5);
    expect(scores.submit(ana, send(chart, run(chart, { seed: 2 }))).counted).toBe(false);
    later(55);
    expect(scores.submit(ana, send(chart, run(chart, { seed: 3 }))).counted).toBe(true);
  });

  it('is not a scrap of a chart, and a chart stuffed with notes or left empty earns no more than a real one', () => {
    const ana = user('ana');
    const scrap = chartOf('lead', 'hard', 12);
    expect(scores.submit(ana, send(scrap, run(scrap))).counted).toBe(false);
    const dense = chartOf('lead', 'hard', 60, 0.04);
    expect(scores.submit(ana, send(dense, run(dense, { uneven: 0.008 }))).counted).toBe(true);
    expect(played(ana).values.hits).toBeLessThanOrEqual(15 * 60);
    later(7200);
    const long = { ...chartOf(), duration: 7000 };
    expect(scores.submit(user('ben'), send(long, run(long))).counted).toBe(true);
    expect(played(store.userById('ben')!).values.hours).toBeLessThan(0.05);
  });

  it('knows a song’s other parts from the players who played them', () => {
    const [ana, ben] = [user('ana'), user('ben')];
    const drums = chartOf('drums');
    scores.submit(ben, send(drums, run(drums)));
    const lead = chartOf('lead');
    scores.submit(ana, send(lead, run(lead, { seed: 2 }), { parts: ['lead'] }));
    expect(played(ana).songs[0]).toMatchObject({ parts: 2, dates: [] });
  });

  it('ends a day at the player’s midnight, by a clock that exists', () => {
    const ana = user('ana');
    const chart = chartOf();
    clock = Date.UTC(2026, 2, 1, 23, 30);
    scores.submit(ana, send(chart, run(chart, { seed: 1 }), { offset: 120 }));
    expect(played(ana).secrets.map((s) => s.id)).toContain('night');
    later(3600);
    scores.submit(ana, send(chart, run(chart, { seed: 2 }), { offset: 1e9 }));
    expect(store.db.prepare('SELECT MAX(offset) AS o FROM plays').get()).toEqual({ o: 840 });
  });

  it('goes when a moderator removes the run, and when the account does', () => {
    const [ana, mod] = [user('ana'), user('mod')];
    store.setRole('mod', 'moderator');
    const chart = chartOf();
    const { id } = scores.submit(ana, send(chart, run(chart)));
    scores.remove(store.userById(mod.id)!, id, 'cheated');
    expect(played(ana).values.plays).toBe(0);
    later(100);
    scores.submit(ana, send(chart, run(chart, { seed: 2 })));
    store.deleteUser(ana.id);
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM plays').get()).toEqual({ n: 0 });
  });
});

describe('the stickers that take other players', () => {
  const line = (u: UserRow, result: SongScore | null): ResultLine => ({ id: u.id, name: u.name, result });
  const secrets = (u: UserRow) => played(u).secrets.map((s) => s.id);

  it('give the top spot to the first of two or more', () => {
    const [ana, ben] = [user('ana'), user('ben')];
    const chart = chartOf();
    scores.submit(ana, send(chart, run(chart, { notes: 60 })));
    expect(secrets(ana)).not.toContain('top');
    scores.submit(ben, send(chart, run(chart, { seed: 3 })));
    expect(secrets(ben)).toContain('top');
  });

  it('give a photo finish only once the winner’s run has the score they won with', () => {
    const [ana, ben] = [user('ana'), user('ben')];
    const chart = chartOf();
    const r = run(chart, { notes: 60 });
    const close = { ...r.results, score: r.results.score - 50 };
    scores.stickers.partyResults('versus', [line(ana, r.results), line(ben, close)], [ana.id, ben.id]);
    expect(secrets(ana)).not.toContain('photo');
    scores.submit(ana, send(chart, r, { mode: 'versus' }));
    expect(secrets(ana)).toContain('photo');
    // A score made up in the party finds no run.
    scores.stickers.partyResults('versus', [line(ben, { ...r.results, score: 999_999 }), line(ana, { ...r.results, score: 999_950 })], []);
    later(100);
    scores.submit(ben, send(chart, run(chart, { seed: 3, notes: 50 }), { mode: 'versus' }));
    expect(secrets(ben)).not.toContain('photo');
  });

  it('give a Showdown to the last one in it, and keep its runs off the boards', () => {
    const [ana, ben] = [user('ana'), user('ben')];
    const chart = chartOf();
    const r = run(chart);
    expect(scores.submit(ana, send(chart, r, { mode: 'showdown' }))).toMatchObject({ rank: 0, counted: true });
    expect(scores.boardsOf(SONG)).toEqual([]);
    const lines = [line(ana, r.results), line(ben, { ...r.results, score: 10 })];
    scores.stickers.partyResults('showdown', lines, [ana.id, ben.id]);
    expect(secrets(ana)).not.toContain('last');
    scores.stickers.partyResults('showdown', lines, [ana.id]);
    expect(secrets(ana)).toContain('last');
  });
});

it('lets others see a sticker worn only as far as its player has earned it here', async () => {
  const ana = user('ana');
  const profiles = new Profiles(store, (id) => scores.stickers.tally(id));
  profiles.setAvatar(ana, { top: '#ff5a72' });
  profiles.setStuck(ana, {
    lead: [
      { spot: 1, key: 'm:plays' },
      { spot: 2, key: 'x:last' },
      { spot: 3, key: `s:${SONG}` },
    ],
  });
  expect(profiles.lookOf('ana')).toEqual({ top: '#ff5a72' });

  for (let i = 1; i <= 10; i++) {
    const chart = chartOf(i % 2 ? 'lead' : 'drums');
    await scores.submit(ana, send(chart, run(chart, { seed: i })));
    later(90);
  }
  // Ten songs, and the one song on both of its parts. Nobody won a Showdown.
  const worn = profiles.lookOf('ana')!.stickers!.lead!;
  expect(worn.map((s) => s.key)).toEqual(['m:plays', `s:${SONG}`]);
  expect(worn[0]).toMatchObject({ spot: 1, label: '10' });
  expect(worn[1]).toMatchObject({ spot: 3, name: 'Song', artist: 'Band' });

  // A moderator takes the runs back: the stickers go with them.
  for (const { id } of store.db.prepare('SELECT id FROM plays').all() as { id: string }[]) scores.stickers.forget(id);
  expect(profiles.lookOf('ana')).toEqual({ top: '#ff5a72' });
});
