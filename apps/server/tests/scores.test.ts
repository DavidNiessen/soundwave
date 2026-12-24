import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Chart } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import { OP, ReplayRecorder, replayResults, type ReplayInputs } from '@soundwave/core/game/replay';
import type { Board, Played, Run, Session, SongBoardEntry } from '@soundwave/core/net/protocol';
import { startServer, type RunningServer } from '../src/app.ts';
import { DEFAULTS } from '../src/config.ts';
import { Store } from '../src/db.ts';
import { chartIdOf } from '../src/scores.ts';
import { players } from './identity.ts';

const SONG = 'd'.repeat(64);
const chart: Chart = {
  part: 'lead',
  difficulty: 'hard',
  lanes: 4,
  notes: Array.from({ length: 40 }, (_, i) => ({ t: 1 + i * 0.4, lane: i % 4, dur: i % 10 === 0 ? 0.3 : 0, phrase: i < 8 ? 0 : -1 })),
  beats: Array.from({ length: 40 }, (_, i) => i * 0.5),
  downbeats: [0, 4, 8],
  secondsPerBeat: 0.5,
  duration: 20,
};

/** A run: most notes hit a little off, a few missed, at 60 frames a second. */
function play(miss = 5) {
  const rec = new ReplayRecorder(new GameSession(chart));
  chart.notes.forEach((n, i) => {
    if (i % miss === 0) return;
    rec.update(n.t - 0.01);
    rec.press(n.lane, n.t + ((i % 3) - 1) * 0.02);
    rec.release(n.lane, n.t + n.dur + 0.03);
  });
  rec.end();
  const inputs = rec.take();
  return { inputs, results: rec.session.results() };
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const timesB64 = (t: Float32Array) => {
  const buf = Buffer.alloc(t.length * 4);
  t.forEach((x, i) => buf.writeFloatLE(x, i * 4));
  return buf.toString('base64');
};
const submission = (inputs: ReplayInputs, result: object, extra: object = {}) => ({
  songId: SONG,
  title: 'Test song',
  artist: 'Band',
  chart,
  ops: b64(inputs.ops),
  times: timesB64(inputs.times),
  result,
  ...extra,
});

let server: RunningServer;
let store: Store;
const api = async <T>(method: string, path: string, body?: unknown, token?: string) => {
  const res = await fetch(server.url + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
};
let signUp: (name: string, extra?: Record<string, unknown>) => Promise<Session>;

const start = async () => {
  store = new Store(':memory:');
  server = await startServer({ ...DEFAULTS, port: 0, host: '127.0.0.1', mode: 'public', dataDir: ':memory:' }, store, () => {});
  signUp = players(server.url).signUp;
};
const stop = async () => {
  await server.close();
  store.close();
};
beforeAll(start);
afterAll(stop);

describe('leaderboards', () => {
  it('take a score only when its run, judged again, gives exactly it', async () => {
    const owner = await signUp('Owner', { invite: server.accounts.ownerCode });
    const ana = await signUp('Ana');
    const run = play();
    const ok = await api<{ id: string; rank: number; best: boolean }>('POST', '/scores', submission(run.inputs, run.results), ana.access);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ rank: 1, best: true });

    // One point more than the run earned is refused.
    const cheat = await api('POST', '/scores', submission(run.inputs, { ...run.results, score: run.results.score + 1 }), ana.access);
    expect(cheat.status).toBe(422);

    const better = play(1000);
    const own = await api<{ id: string }>('POST', '/scores', submission(better.inputs, better.results), owner.access);
    expect(own.status).toBe(200);

    const chartId = chartIdOf(chart);
    const board = await api<Board>('GET', `/boards/${SONG}/${chartId}/lead/hard`, undefined, ana.access);
    expect(board.body.lines.map((l) => l.name)).toEqual(['Owner', 'Ana']);
    expect(board.body.me).toMatchObject({ name: 'Ana', rank: 2 });

    // The song's boards say which chart that is, for a game without the song.
    const all = await api<SongBoardEntry[]>('GET', `/boards/${SONG}`, undefined, ana.access);
    expect(all.body).toEqual([{ chartId, part: 'lead', difficulty: 'hard', players: 2, top: better.results.score }]);

    // A run on the board can be watched, and gives the same result again.
    const watched = await api<Run>('GET', `/scores/${ok.body.id}/run`, undefined, owner.access);
    expect(watched.body.result.score).toBe(run.results.score);
    expect(watched.body.chart.notes).toHaveLength(40);

    // Shared to the server's list of replays.
    expect((await api('POST', `/scores/${ok.body.id}/share`, {}, ana.access)).status).toBe(200);
    expect((await api('POST', `/scores/${ok.body.id}/share`, {}, owner.access)).status).toBe(404);
    const shared = await api<{ name: string }[]>('GET', `/replays?song=${SONG}`, undefined, owner.access);
    expect(shared.body.map((r) => r.name)).toEqual(['Ana']);

    // A moderator removes a cheated run everywhere.
    expect((await api('DELETE', `/scores/${own.body.id}?reason=test`, undefined, owner.access)).status).toBe(200);
    const after = await api<Board>('GET', `/boards/${SONG}/${chartId}/lead/hard`, undefined, ana.access);
    expect(after.body.lines.map((l) => l.name)).toEqual(['Ana']);
  });

  it('refuse a chart no song can have, and inputs no game records', async () => {
    const mo = await signUp('Mo');
    const send = (c: object, ops: number[], times: number[]) => {
      const inputs = { ops: new Uint8Array(ops), times: new Float32Array(times) };
      const r = replayResults(c as Chart, inputs);
      return api('POST', '/scores', submission(inputs, r, { chart: c }), mo.access);
    };
    // One endless hold on a beat of a ten-thousandth of a second.
    const endless = { ...chart, notes: [{ t: 1, lane: 0, dur: 1e7, phrase: 0 }], secondsPerBeat: 1e-4, duration: 1e7 + 2 };
    expect((await send(endless, [OP.press, OP.update], [1, Infinity])).status).toBe(422);
    // A plausible chart, but far more points a second than a song can hold.
    const crammed = { ...chart, notes: Array.from({ length: 800 }, (_, i) => ({ t: 1, lane: i % 4, dur: 18, phrase: -1 })) };
    expect((await send(crammed, [OP.update], [Infinity])).status).toBe(422);

    // Winding back again and again over a held note, without the pause that drops it.
    const hold = { ...chart, notes: [{ t: 1, lane: 0, dur: 2, phrase: -1 }] };
    const ops: number[] = [OP.press];
    const times = [1];
    for (let i = 0; i < 100; i++) {
      ops.push(OP.release, OP.rewind);
      times.push(4.9, 1);
    }
    expect((await send(hold, [...ops, OP.release, OP.update], [...times, 3, Infinity])).status).toBe(422);
    // A pause's wind-back further than the game winds back.
    expect((await send(hold, [OP.press, OP.dropHolds, OP.rewind, OP.update], [1, 6, 1, Infinity])).status).toBe(422);
    // A frame (a finite update), which winds back in an old run's format.
    expect((await send(hold, [OP.press, OP.update, OP.release, OP.update], [1, 0.5, 3, Infinity])).status).toBe(422);
    // An input at no time, or at none in the song.
    expect((await send(hold, [OP.press, OP.overdrive, OP.update], [1, Number.NaN, Infinity])).status).toBe(422);
    expect((await send(hold, [OP.press, OP.release, OP.update], [1, 1e6, Infinity])).status).toBe(422);
    // A lane the chart does not have.
    expect((await send(hold, [OP.press | (6 << 3), OP.update], [1, Infinity])).status).toBe(422);
    // An input stamped well before the one ahead of it.
    expect((await send(hold, [OP.press, OP.release, OP.press, OP.update], [1, 6, 1.5, Infinity])).status).toBe(422);
    // A little before it is fine: an input handled late on a busy machine.
    expect((await send(hold, [OP.press, OP.overdrive, OP.release, OP.update], [1, 3.5, 3, Infinity])).status).toBe(200);

    // A pause in the countdown's first moments winds back to its start, a little after the moment heard.
    expect((await send(hold, [OP.dropHolds, OP.rewind, OP.press, OP.update], [-3.3, -3, 1, Infinity])).status).toBe(200);
    // A note snapped to the beat just after the song's end is a note a song can have.
    const late = { ...chart, notes: [...chart.notes, { t: chart.duration + 0.4, lane: 0, dur: 0, phrase: -1 }] };
    expect((await send(late, [OP.press, OP.update], [1, Infinity])).status).toBe(200);
    // A real pause is fine: the holds dropped, the song wound back a little.
    const rec = new ReplayRecorder(new GameSession(hold as Chart));
    rec.press(0, 1);
    rec.dropHolds(2);
    rec.rewind(0.5);
    rec.press(0, 2.1);
    rec.release(0, 3);
    rec.end();
    const paused = await api('POST', '/scores', submission(rec.take(), rec.session.results(), { chart: hold }), mo.access);
    expect(paused.status).toBe(200);
  });

  it('keep each player’s best few runs on a board, and count only shared charts in the week’s top', async () => {
    const own = { ...chart, difficulty: 'easy' as const };
    const solo = { ...chart, difficulty: 'medium' as const, notes: chart.notes.map((n) => ({ ...n, t: n.t + 0.1 })) };
    const [kim, lu] = [await signUp('Kim'), await signUp('Lu')];
    const submit = (c: Chart, miss: number, token: string) => {
      const rec = new ReplayRecorder(new GameSession(c));
      c.notes.forEach((n, i) => i % miss && (rec.press(n.lane, n.t), rec.release(n.lane, n.t + n.dur + 0.03)));
      rec.end();
      return api('POST', '/scores', submission(rec.take(), rec.session.results(), { chart: c }), token);
    };
    for (let i = 0; i < 8; i++) expect((await submit(own, 2 + i, kim.access)).status).toBe(200);
    const kept = store.db.prepare("SELECT COUNT(*) AS n FROM scores WHERE difficulty = 'easy'").get() as { n: number };
    expect(kept.n).toBe(5);
    // A chart only Lu played counts for nothing in the top; once Kim plays it too, it counts.
    expect((await submit(solo, 1000, lu.access)).status).toBe(200);
    const top = async () => (await api<{ name: string }[]>('GET', '/boards/top', undefined, lu.access)).body.map((t) => t.name);
    expect(await top()).not.toContain('Lu');
    expect((await submit(solo, 3, kim.access)).status).toBe(200);
    expect(await top()).toEqual(expect.arrayContaining(['Lu', 'Kim']));
  });

  it('share a player’s best run by itself in place of the one before, and leave runs shared by hand', async () => {
    const own = { ...chart, part: 'bass' as const };
    const song = 'e'.repeat(64);
    const [nia, oz] = [await signUp('Nia'), await signUp('Oz')];
    const submit = async (miss: number, share?: boolean) => {
      const { inputs, results } = play(miss);
      const res = await api<{ id: string }>(
        'POST',
        '/scores',
        submission(inputs, results, { songId: song, chart: own, share }),
        nia.access,
      );
      expect(res.status).toBe(200);
      return res.body.id;
    };
    const listed = async () =>
      (await api<{ scoreId: string }[]>('GET', `/replays?song=${song}`, undefined, oz.access)).body.map((r) => r.scoreId);

    // Not unless the game asks for it.
    const plain = await submit(3);
    expect(await listed()).toEqual([]);
    const first = await submit(4, true);
    expect(await listed()).toEqual([first]);
    // A worse run changes nothing; a better one takes its place.
    await submit(2, true);
    expect(await listed()).toEqual([first]);
    const better = await submit(8, true);
    expect(await listed()).toEqual([better]);
    // One shared by hand stays when a better run shares itself.
    await api('POST', `/scores/${plain}/share`, {}, nia.access);
    const best = await submit(1000, true);
    expect((await listed()).sort()).toEqual([best, plain].sort());
  });
});

describe('removing a player', () => {
  // A server of its own: one lets only so many join at once.
  beforeAll(async () => {
    await stop();
    await start();
  });

  it('deletes their runs too, and asks for the word once they have played over a minute', async () => {
    const admin = await signUp('Remover', { invite: server.accounts.ownerCode });
    const mod = await signUp('Keeper');
    await api('POST', '/mod/role', { name: 'Keeper', role: 'moderator' }, admin.access);
    const idle = await signUp('Idle');
    const busy = await signUp('Busy');
    const remove = (body: object, by = admin) => api('POST', '/mod/remove', body, by.access);
    const played = async (name: string) => (await api<Played>('POST', '/mod/played', { name }, admin.access)).body;

    // Only an admin, and never another admin.
    expect((await remove({ name: 'Idle' }, mod)).status).toBe(403);
    expect((await api('POST', '/mod/played', { name: 'Idle' }, mod.access)).status).toBe(403);
    expect((await remove({ name: 'Remover' })).status).toBe(409);

    // One who never played goes at once, and their sign-in with them.
    expect(await played('Idle')).toEqual({ runs: 0, seconds: 0 });
    expect((await remove({ name: 'Idle', reason: 'Never came back' })).status).toBe(200);
    expect((await api('GET', '/me', undefined, idle.access)).status).toBe(401);
    const users = await api<{ name: string }[]>('GET', '/mod/users', undefined, admin.access);
    expect(users.body.map((u) => u.name)).not.toContain('Idle');
    const log = await api<{ action: string; reason: string }[]>('GET', '/mod/audit', undefined, admin.access);
    expect(log.body[0]).toMatchObject({ action: 'remove', reason: 'Idle: Never came back' });

    // Four runs of a 20 second song: more than a minute.
    const song = '9'.repeat(64);
    for (const [i, miss] of [3, 4, 5, 6].entries()) {
      const { inputs, results } = play(miss);
      const run = submission(inputs, results, { songId: song.slice(1) + i });
      expect((await api('POST', '/scores', run, busy.access)).status).toBe(200);
    }
    expect(await played('Busy')).toEqual({ runs: 4, seconds: 80 });
    expect((await remove({ name: 'Busy' })).status).toBe(409);
    expect((await remove({ name: 'Busy', confirm: 'yes' })).status).toBe(409);
    expect(store.userByName('Busy')).toBeDefined();
    expect((await remove({ name: 'Busy', confirm: 'DELETE' })).status).toBe(200);
    expect(store.userByName('Busy')).toBeUndefined();
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM scores WHERE user = ?').get(busy.user.id)).toEqual({ n: 0 });
  });
});
