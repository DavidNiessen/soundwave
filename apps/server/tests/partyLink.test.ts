/**
 * The link a player copies in their party, followed by a friend's game (packages/client/src/client.ts) to a real
 * server: it alone brings them onto the server and into the party, in each of the server's modes.
 */
import { afterEach, expect, it } from 'vitest';
import { WebSocket as ServerSocket } from 'ws';
import { PROTOCOL_VERSION, type PartyInvite, type ServerMessage } from '@soundwave/core/net/protocol';
import { startServer, type RunningServer } from '../src/app.ts';
import { DEFAULTS, type Config } from '../src/config.ts';
import { Store } from '../src/db.ts';
import { players } from './identity.ts';

// What the client needs of a browser: a window for its timers, and storage.
const storage = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  },
});
const { online, parseInvite, readWayIn } = await import('@soundwave/client/client');
const { forgetLoadedIdentity } = await import('@soundwave/client/identity');

let server: RunningServer;
let store: Store;
let host: ServerSocket | null = null;

/** A server in `mode`, its owner, and a player on it who hosts a party. */
async function hosting(config: Partial<Config>) {
  store = new Store(':memory:');
  server = await startServer({ ...DEFAULTS, port: 0, host: '127.0.0.1', dataDir: ':memory:', ...config }, store, () => {});
  const who = players(server.url);
  const owner = await who.signUp('Owner', { invite: server.accounts.ownerCode });
  const invite = server.accounts.makeInvite(store.userByName('Owner')!, 1, 1).code;
  const player = await who.signUp('Host', { invite });
  const code = await party(player.access);
  return { owner, player, code };
}

/** Opens a party for the player signed in with `token`: its code. */
async function party(token: string) {
  host?.close();
  const ws = (host = new ServerSocket(server.url.replace('http', 'ws') + '/ws'));
  await new Promise((r) => ws.once('open', r));
  return new Promise<string>((resolve) => {
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMessage;
      if (m.type === 'welcome') ws.send(JSON.stringify({ type: 'party-create' }));
      if (m.type === 'party' && m.party) resolve(m.party.code);
    });
    ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, token }));
  });
}

async function partyInvite(token: string) {
  const res = await fetch(`${server.url}/party/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: '{}',
  });
  return { status: res.status, body: (await res.json()) as PartyInvite };
}

/** Waits until the client's state passes `test`. */
async function until(test: (s: ReturnType<typeof online.snapshot>) => boolean) {
  for (let i = 0; i < 200; i++) {
    if (test(online.snapshot())) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`state never came: ${JSON.stringify(online.snapshot())}`);
}

const names = () =>
  online
    .snapshot()
    .party!.members.map((m) => m.name)
    .sort();

afterEach(async () => {
  online.forget();
  host?.close();
  host = null;
  storage.clear();
  forgetLoadedIdentity();
  await server.close();
  store.close();
});

it('signs up from a pasted server URL with an invite query and no join path', async () => {
  await hosting({ mode: 'invite' });
  const { code } = server.accounts.makeInvite(store.userByName('Owner')!, 1, 1);
  const way = readWayIn(`${server.url}/?invite=${encodeURIComponent(code)}`);
  if (way?.kind !== 'invite') throw new Error('Dropped the pasted invite');
  await online.accept(way);
  expect(online.snapshot().invite).toBe(code);
  await online.join({ name: 'Friend', invite: online.snapshot().invite! });
  await until((s) => s.status === 'online');
  expect(online.snapshot().invite).toBeNull();
});

it('brings a friend new to an invite-only server into the party, asking only their name', async () => {
  const { player, code } = await hosting({ mode: 'invite' });
  const { body } = await partyInvite(player.access);
  expect(body.party).toBe(code);
  const link = `${server.url}/join?party=${body.party}&invite=${body.invite}`;
  await online.accept(parseInvite(link)!);
  // The sign-up screen asks for no code: the link's invite is there.
  const { invite } = online.snapshot();
  expect(invite).toBe(body.invite);
  await online.join({ name: 'Friend', invite: invite! });
  await until((s) => s.party?.code === code);
  expect(names()).toEqual(['Friend', 'Host']);
  // Spent: another server is not offered it.
  expect(online.snapshot().invite).toBeNull();
});

it('takes a player already signed in to the party at once, and leaves them signed in', async () => {
  const { player, code } = await hosting({ mode: 'public' });
  await online.choose(server.url);
  await online.join({ name: 'Friend' });
  await until((s) => s.status === 'online');
  // An invite to the server alone changes nothing for them.
  await online.accept({ server: server.url, invite: 'any' });
  expect(online.snapshot()).toMatchObject({ status: 'online', invite: null });
  const { body } = await partyInvite(player.access);
  expect(body).toEqual({ party: code, invite: null });
  await online.accept({ server: server.url, party: body.party });
  await until((s) => s.party?.code === code);
  expect(online.snapshot().status).toBe('online');
});

it('gives an invite only from a player who may, and the same one when copied again', async () => {
  const { owner, player } = await hosting({ mode: 'password', password: 'letmein' });
  // A password server's player cannot let a friend past the password.
  expect((await partyInvite(player.access)).body.invite).toBeNull();
  // Outside a party there is nothing to link to.
  expect((await partyInvite(owner.access)).status).toBe(409);
  await party(owner.access);
  const first = (await partyInvite(owner.access)).body.invite;
  expect(first).toBeTruthy();
  expect((await partyInvite(owner.access)).body.invite).toBe(first);
});

it('copies a link its own game can follow, and the line of text on a server from before links', async () => {
  const { code: other } = await hosting({ mode: 'invite' });
  const invite = server.accounts.makeInvite(store.userByName('Owner')!, 1, 1).code;
  await online.accept({ server: server.url, invite });
  await online.join({ name: 'Second', invite });
  await until((s) => s.status === 'online');
  online.createParty();
  await until((s) => !!s.party);
  const { code } = online.snapshot().party!;
  expect(code).not.toBe(other);
  expect(parseInvite(await online.partyLink())).toEqual({ server: server.url, party: code, invite: expect.any(String) });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) =>
    String(url).endsWith('/party/invite') ? Response.json({ error: 'There is nothing here.' }, { status: 404 }) : real(url, init);
  try {
    expect(parseInvite(await online.partyLink())).toEqual({ server: server.url, party: code });
  } finally {
    globalThis.fetch = real;
  }
});

it('keeps nothing of an invite whose server does not answer', async () => {
  await hosting({ mode: 'public' });
  await expect(online.accept({ server: 'http://127.0.0.1:9', invite: 'a', party: 'B7KQX' })).rejects.toThrow(/could not be reached/);
  expect(online.snapshot().invite).toBeNull();
});
