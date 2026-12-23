/**
 * Lost connections: the heartbeat that finds them (a connection can die without either side being
 * told), and a party's song for a player who drops in the middle of it.
 */
import { createServer, connect, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as ServerSocket } from 'ws';
import {
  PROTOCOL_VERSION,
  RECONNECT_GRACE_MS,
  START_LEAD_MS,
  type ClientMessage,
  type ServerMessage,
  type WireChart,
} from '@soundwave/core/net/protocol';
import { startServer, type RunningServer } from '../src/app.ts';
import { DEFAULTS } from '../src/config.ts';
import { Store } from '../src/db.ts';
import { Parties } from '../src/parties.ts';
import { players } from './identity.ts';

const storage = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  },
});
const { online } = await import('@soundwave/client/client');

const SONG = 'a'.repeat(64);
const SONG2 = 'b'.repeat(64);
const chart: WireChart = {
  part: 'lead',
  difficulty: 'medium',
  lanes: 4,
  notes: [{ t: 1, lane: 0, dur: 0, phrase: 0 }],
  beats: [0, 0.5, 1],
  downbeats: [0],
  secondsPerBeat: 0.5,
  duration: 120,
};
const result = (score: number) => ({ score, stars: 1, accuracy: 1, bestStreak: 1, fullCombo: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (test: () => boolean, ms = 8000) => {
  for (const end = Date.now() + ms; !test(); await sleep(20)) if (Date.now() > end) throw new Error('never came');
};

describe('a song a player drops out of', () => {
  function party(mode: 'versus' | 'showdown' = 'versus') {
    let now = 1000;
    const inbox: [string, ServerMessage][] = [];
    const parties = new Parties(
      (to, msg) => inbox.push([to, structuredClone(msg)]),
      () => now,
    );
    const say = (id: string, m: ClientMessage) => parties.handle({ id, name: id }, m);
    say('host', { type: 'party-create' });
    const code = parties.stateOf('host')!.code;
    for (const id of ['ben', 'cleo']) say(id, { type: 'party-join', code });
    say('host', { type: 'mode', mode });
    say('host', { type: 'set', songs: [SONG, SONG2].map((id) => ({ id, title: id[0], artist: '', duration: 120 })) });
    for (const id of ['host', 'ben', 'cleo'])
      say(id, { type: 'ready', part: 'lead', difficulty: 'medium', ready: true, have: [SONG, SONG2] });
    say('host', { type: 'start', songIndex: 0, charts: [chart], assign: { host: 0, ben: 0, cleo: 0 } });
    const starts = (id: string) => inbox.flatMap(([to, m]) => (to === id && m.type === 'start' ? [m] : []));
    return {
      parties,
      say,
      starts,
      state: () => parties.stateOf('cleo'),
      advance: (ms: number) => ((now += ms), parties.tick()),
      finish: (id: string, score: number) => say(id, { type: 'finish', songIndex: 0, result: result(score) }),
    };
  }

  it('keeps their place and their result however long they are gone during it', () => {
    const p = party();
    p.parties.disconnected('ben');
    p.advance(RECONNECT_GRACE_MS * 3);
    expect(p.state()!.members.find((m) => m.id === 'ben')).toMatchObject({ connected: false });
    p.parties.reconnected('ben', p.starts('ben')[0].at);
    for (const id of ['host', 'ben', 'cleo']) p.finish(id, 100);
    expect(p.state()!.results[0].lines.every((l) => l.result?.score === 100)).toBe(true);
  });

  it('goes on when the host drops, and the party with it', () => {
    const p = party();
    p.parties.disconnected('host');
    p.advance(RECONNECT_GRACE_MS + 1000);
    expect(p.state()!.phase).toBe('playing');
    p.parties.reconnected('host', p.starts('host')[0].at);
    expect(p.state()!.members).toHaveLength(3);
  });

  it('does not keep those who finished waiting for one who is not back, and lets them go after a while', () => {
    const p = party();
    p.parties.disconnected('ben');
    p.advance(60_000);
    p.finish('host', 100);
    p.advance(50);
    expect(p.state()!.phase).toBe('playing');
    p.finish('cleo', 90);
    p.advance(50);
    expect(p.state()!.phase).toBe('results');
    expect(p.state()!.members).toHaveLength(3);
    p.advance(RECONNECT_GRACE_MS + 100);
    expect(p.state()!.members).toHaveLength(2);
  });

  it('puts a score that comes after the results into them in Versus, and leaves a Showdown’s as decided', () => {
    for (const mode of ['versus', 'showdown'] as const) {
      const p = party(mode);
      p.parties.disconnected('ben');
      p.advance(60_000);
      p.finish('host', 100);
      p.finish('cleo', 90);
      p.advance(50);
      p.parties.reconnected('ben', p.starts('ben')[0].at);
      p.finish('ben', 200);
      const lines = p.state()!.results[0].lines;
      if (mode === 'versus') expect(lines.map((l) => l.id)).toEqual(['ben', 'host', 'cleo']);
      else expect(lines.find((l) => l.id === 'ben')!.result).toBeNull();
    }
  });

  it('sends the start again to a game that lost it, and to no other', () => {
    const p = party();
    const { at } = p.starts('ben')[0];
    const again = (started?: number) => {
      const before = p.starts('ben').length;
      p.parties.disconnected('ben');
      p.parties.reconnected('ben', started);
      return p.starts('ben').slice(before);
    };
    p.advance(START_LEAD_MS + 10_000);
    expect(again(at)).toEqual([]);
    // An older game does not say what it got, and would leave the song on a second start.
    expect(again()).toEqual([]);
    expect(again(0)).toEqual([{ type: 'start', songIndex: 0, at, chart }]);
    p.say('ben', { type: 'quit', songIndex: 0 });
    expect(again(0)).toEqual([]);
  });

  it('does not send a start for a song that is over', () => {
    const p = party();
    p.advance(START_LEAD_MS + 125_000);
    p.parties.disconnected('ben');
    p.parties.reconnected('ben', 0);
    expect(p.starts('ben')).toHaveLength(1);
  });
});

describe('a host who is gone too long', () => {
  function lobby() {
    let now = 1000;
    const errors: string[] = [];
    const parties = new Parties(
      (_to, msg) => msg.type === 'error' && errors.push(msg.message),
      () => now,
    );
    const say = (id: string, m: ClientMessage) => parties.handle({ id, name: id }, m);
    say('host', { type: 'party-create' });
    const code = parties.stateOf('host')!.code;
    for (const id of ['ben', 'cleo']) say(id, { type: 'party-join', code });
    return { parties, say, errors, code, advance: (ms: number) => ((now += ms), parties.tick()) };
  }

  it('hands the party to the connected player who has been in it longest', () => {
    const p = lobby();
    p.parties.disconnected('ben');
    p.advance(1000);
    p.parties.disconnected('host');
    p.advance(1000);
    p.parties.reconnected('host');
    expect(p.parties.stateOf('cleo')!.host).toBe('host');
    p.parties.disconnected('host');
    p.parties.reconnected('ben');
    p.parties.disconnected('ben');
    p.advance(RECONNECT_GRACE_MS - 100);
    expect(p.parties.stateOf('cleo')!.host).toBe('host');
    p.advance(200);
    expect(p.parties.stateOf('cleo')).toMatchObject({ host: 'cleo', phase: 'lobby' });
    // The new host can do what a host does, and the old one comes back as any player.
    p.say('cleo', { type: 'mode', mode: 'versus' });
    p.say('host', { type: 'party-join', code: p.code });
    p.say('host', { type: 'mode', mode: 'showdown' });
    expect(p.errors).toEqual(['Only the host picks what the party plays.']);
    expect(p.parties.stateOf('host')).toMatchObject({ host: 'cleo', mode: 'versus' });
  });

  it('hands it on after the song when they dropped during one', () => {
    const p = lobby();
    p.say('host', { type: 'mode', mode: 'versus' });
    p.say('host', { type: 'set', songs: [{ id: SONG, title: 'One', artist: '', duration: 120 }] });
    for (const id of ['host', 'ben']) p.say(id, { type: 'ready', part: 'lead', difficulty: 'medium', ready: true, have: [SONG] });
    p.say('host', { type: 'start', songIndex: 0, charts: [chart], assign: { host: 0, ben: 0 } });
    p.parties.disconnected('host');
    p.advance(60_000);
    p.say('ben', { type: 'finish', songIndex: 0, result: result(100) });
    p.advance(50);
    expect(p.parties.stateOf('ben')).toMatchObject({ host: 'host', phase: 'results' });
    p.advance(RECONNECT_GRACE_MS + 100);
    expect(p.parties.stateOf('ben')).toMatchObject({ host: 'ben', phase: 'results' });
  });

  it('ends the party once everyone is gone', () => {
    const p = lobby();
    for (const id of ['host', 'ben', 'cleo']) p.parties.disconnected(id);
    p.advance(RECONNECT_GRACE_MS + 100);
    expect(p.parties.count).toBe(0);
  });
});

describe('the heartbeat', () => {
  let server: RunningServer;
  let store: Store;
  /** A network between the game and the server that can go silent, without closing anything. */
  let dead = false;
  const pairs: Socket[] = [];
  const network = createServer((a) => {
    const b = connect(server.port, '127.0.0.1');
    pairs.push(a, b);
    a.on('data', (d) => !dead && b.write(d));
    b.on('data', (d) => !dead && a.write(d));
    a.on('error', () => {});
    b.on('error', () => {});
    a.on('close', () => !dead && b.destroy());
    b.on('close', () => !dead && a.destroy());
  });
  const inside = online as unknown as { heartbeatMs: number; lastStart: number; clockAnswers: number; offset: number };

  beforeAll(async () => {
    store = new Store(':memory:');
    const config = { ...DEFAULTS, port: 0, host: '127.0.0.1', mode: 'public' as const, dataDir: ':memory:' };
    server = await startServer(config, store, () => {}, 200);
    await new Promise<void>((r) => network.listen(0, '127.0.0.1', () => r()));
    inside.heartbeatMs = 200;
    await online.choose(`http://127.0.0.1:${(network.address() as { port: number }).port}`);
    await online.join({ name: 'ana' });
    await until(() => online.snapshot().status === 'online');
  });
  afterAll(async () => {
    online.forget();
    for (const s of pairs) s.destroy();
    network.close();
    await server.close();
    store.close();
  });

  it('leaves a quiet connection alone, a player’s who does nothing', async () => {
    const quiet = await players(server.url).signUp('Quiet');
    const ws = new ServerSocket(server.url.replace('http', 'ws') + '/ws');
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, token: quiet.access }));
    await sleep(1500);
    expect(ws.readyState).toBe(ws.OPEN);
    expect(online.snapshot().status).toBe('online');
    ws.close();
  });

  it('finds a silent drop on both sides, and gets the player back into their party', async () => {
    online.createParty();
    await until(() => !!online.snapshot().party);
    const { id } = online.snapshot().account!;
    const code = online.snapshot().party!.code;
    dead = true;
    await until(() => online.snapshot().status === 'reconnecting');
    await until(() => server.parties.stateOf(id)?.members[0].connected === false);
    dead = false;
    await until(() => online.snapshot().status === 'online' && server.parties.stateOf(id)!.members[0].connected);
    expect(online.snapshot().party?.code).toBe(code);
  }, 20_000);

  it('gives a game that was closed during a song its start again, timed by the server’s clock', async () => {
    online.setMode('versus');
    online.setSet([{ id: SONG, title: 'One', artist: '', duration: 120 }]);
    online.ready('lead', 'medium', true, [SONG]);
    const got: { at: number }[] = [];
    const off = online.onStart((s) => got.push(s));
    online.start(0, [chart], { [online.snapshot().account!.id]: 0 });
    await until(() => got.length === 1);
    // As after a restart: nothing is known of the song or of the server's clock.
    Object.assign(inside, { lastStart: 0, clockAnswers: 0, offset: 1e9 });
    (online as unknown as { ws: WebSocket }).ws.close();
    await until(() => got.length === 2);
    off();
    expect(Math.abs(got[1].at - got[0].at)).toBeLessThan(100);
  }, 20_000);
});
