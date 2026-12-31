/** What a server adds to the game: who may change it, what is refused, and that a removal reaches everyone. */
import { readFileSync } from 'node:fs';
import { crc32, digest, materialHeader, readMaterials } from '@soundwave/core/players/material';
import { unpackFigure } from '@soundwave/core/players/figure';
import { deflateSync, gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type ContentItem, type ContentList } from '@soundwave/core/net/protocol';
import { startServer, type RunningServer } from '../src/app.ts';
import { DEFAULTS, type Config } from '../src/config.ts';
import { Store } from '../src/db.ts';
import { Profiles } from '../src/profiles.ts';
import { players } from './identity.ts';

const figure = (name: string) => readFileSync(new URL(`../../web/public/players/${name}.figure`, import.meta.url));
const LEAD = figure('ace-lead');
const PICTURE = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(40)]);
const files = (more: Record<string, Buffer> = {}) =>
  Object.fromEntries(Object.entries({ lead: LEAD, picture: PICTURE, ...more }).map(([k, b]) => [k, b.toString('base64')]));
/** A figure with its head changed. */
const changed = (b: Buffer, change: (head: Record<string, unknown>) => void) => {
  const plain = gunzipSync(b);
  const n = plain.readUInt32LE(0);
  const head = JSON.parse(plain.toString('utf8', 4, 4 + n)) as Record<string, unknown>;
  change(head);
  const text = Buffer.from(JSON.stringify(head));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(text.length);
  return gzipSync(Buffer.concat([size, text, plain.subarray(4 + n)]));
};

let store: Store;
let server: RunningServer;
let admin: string;
let player: string;
const open = async (config: Partial<Config> = {}) => {
  store = new Store(':memory:');
  server = await startServer({ ...DEFAULTS, port: 0, host: '127.0.0.1', mode: 'public', dataDir: ':memory:', ...config }, store, () => {});
  const who = players(server.url);
  await who.join('Admin');
  await who.join('Player');
  store.db.prepare("UPDATE users SET role = 'owner' WHERE name = 'Admin'").run();
  const tokens = await Promise.all(['Admin', 'Player'].map((name) => who.signIn(name)));
  [admin, player] = tokens.map((t) => t.body.access);
};
const ask = async <T>(method: string, path: string, token: string, body?: unknown) => {
  const res = await fetch(server.url + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
};
const add = (token: string, f = files(), name = 'Zed') =>
  ask<ContentItem>('POST', '/content', token, { kind: 'character', name, files: f });

beforeEach(() => open());
afterEach(async () => {
  await server.close();
  store.close();
});

it('lets an admin add a character, and everyone signed in get it', async () => {
  const added = await add(admin);
  expect(added.status).toBe(200);
  expect(added.body.id).toMatch(/^[0-9a-f]{32}$/);
  const list = await ask<ContentList>('GET', '/content', player);
  expect(list.body.items).toEqual([added.body]);
  expect(Object.keys(added.body.files).sort()).toEqual(['lead', 'picture']);
  const got = await fetch(`${server.url}/content/${added.body.id}/lead`, { headers: { Authorization: `Bearer ${player}` } });
  expect(Buffer.from(await got.arrayBuffer()).equals(LEAD)).toBe(true);
  expect((await fetch(`${server.url}/content/${added.body.id}/lead`)).status).toBe(401);
  // A file it was not added with, or a way out of its folder, is nothing.
  expect((await ask('GET', `/content/${added.body.id}/drums`, player)).status).toBe(404);
  expect((await ask('GET', `/content/${added.body.id}/constructor`, player)).status).toBe(404);
});

it('keeps players and moderators from changing anything', async () => {
  const { id } = (await add(admin)).body;
  store.db.prepare("UPDATE users SET role = 'moderator' WHERE name = 'Player'").run();
  expect((await add(player)).status).toBe(403);
  expect((await ask('POST', `/content/${id}/name`, player, { name: 'Mine' })).status).toBe(403);
  expect((await ask('DELETE', `/content/${id}`, player)).status).toBe(403);
});

it('refuses files that are not what they say', async () => {
  const wrong: [string, Record<string, string>][] = [
    ['no figure at all', { picture: PICTURE.toString('base64') }],
    ['no picture', { lead: LEAD.toString('base64') }],
    ['a page as a figure', files({ lead: gzipSync('<!doctype html>') })],
    ['a figure cut short', files({ lead: gzipSync(gunzipSync(LEAD).subarray(0, 90_000)) })],
    ['a figure for another part', files({ lead: figure('ace-bass') })],
    ['a drawing that can carry a script', files({ picture: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') })],
    ['a file nobody asked for', files({ script: Buffer.from('alert(1)') })],
    ['a figure that unpacks to far too much', files({ lead: gzipSync(Buffer.alloc(30 * 1024 * 1024)) })],
    ['a palette its vertices point past', files({ lead: changed(LEAD, (h) => (h.palette = (h.palette as unknown[]).slice(0, 2))) })],
    ['a size no player has', files({ lead: changed(LEAD, (h) => (h.size = [1, 900, 1])) })],
    ['a loop of no beats', files({ lead: changed(LEAD, (h) => (h.beats = 0)) })],
    ['a colour that is not one', files({ lead: changed(LEAD, (h) => (h.finish = 'url(x)')) })],
    ['a sticker place off the figure', files({ lead: changed(LEAD, (h) => (h.spots = [[1e9, 0, 1, 0, 0.05]])) })],
  ];
  for (const [what, f] of wrong) expect([what, (await add(admin, f)).status]).toEqual([what, 400]);
  expect((await add(admin, files(), ' \u202e ')).status).toBe(400);
  expect((await ask<ContentList>('GET', '/content', admin)).body.items).toEqual([]);
});

it('holds to the most it may offer, and offers nothing when switched off', async () => {
  await server.close();
  store.close();
  await open({ contentItems: 1 });
  expect((await add(admin)).status).toBe(200);
  expect((await add(admin)).body.error).toContain('room for 1');
  await server.close();
  store.close();
  await open({ contentMb: 0.1 });
  expect((await add(admin)).body.error).toContain('0.1 MB');
  await server.close();
  store.close();
  await open({ contentItems: 0 });
  expect((await add(admin)).status).toBe(403);
  expect((await ask<ContentList>('GET', '/content', player)).body).toMatchObject({ items: [], most: 0 });
});

it('takes a character off everyone in a party the moment it is removed', async () => {
  const { id } = (await add(admin)).body;
  await ask('PUT', '/me/profile', player, { avatar: { custom: id } });
  const ws = new WebSocket(server.url.replace('http', 'ws') + '/ws');
  const heard: { type: string; topics?: string[]; party?: { members: { avatar?: unknown }[] } }[] = [];
  ws.onmessage = (m) => heard.push(JSON.parse(String(m.data)));
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ type: 'hello', token: player, protocol: PROTOCOL_VERSION, started: 0 }));
  const look = () => heard.filter((m) => m.type === 'party').at(-1)?.party?.members[0].avatar;
  await expect.poll(() => heard.some((m) => m.type === 'welcome')).toBe(true);
  ws.send(JSON.stringify({ type: 'party-create' }));
  await expect.poll(look).toEqual({ custom: id });
  await ask('DELETE', `/content/${id}`, admin);
  await expect.poll(look).toBeUndefined();
  await expect.poll(() => heard.some((m) => m.type === 'changed' && m.topics?.includes('content'))).toBe(true);
  ws.close();
});

it('shows others a character of its own until it is removed, and never one it does not have', async () => {
  const { id } = (await add(admin)).body;
  const look = { custom: id, top: '#3ddc84' };
  expect((await ask('PUT', '/me/profile', player, { avatar: look })).body).toEqual({ avatar: look });
  const user = store.userByName('Player')!.id;
  const has = (x: string) => !!store.db.prepare('SELECT 1 FROM content WHERE id = ?').get(x);
  const profiles = new Profiles(store, () => ({}) as never, has);
  expect(profiles.lookOf(user)).toEqual(look);
  expect((await ask<ContentItem>('POST', `/content/${id}/name`, admin, { name: ' New   name ' })).body.name).toBe('New name');
  expect((await ask('DELETE', `/content/${id}`, admin)).status).toBe(200);
  expect(profiles.lookOf(user)).toEqual({ top: '#3ddc84' });
  expect((await ask('GET', `/content/${id}/lead`, player)).status).toBe(404);
  // Another server's character is kept for the player, and shown to nobody here.
  const theirs = { custom: 'a'.repeat(32) };
  expect((await ask('PUT', '/me/profile', player, { avatar: theirs })).body).toEqual({ avatar: theirs });
  expect(profiles.lookOf(user)).toBeUndefined();
  expect((await ask('PUT', '/me/profile', player, { avatar: { custom: '../../etc' } })).status).toBe(400);
  const log = await ask<{ action: string }[]>('GET', '/mod/audit', admin);
  expect(log.body.map((x) => x.action)).toEqual([
    'remove character "New name"',
    'rename character "Zed" to "New name"',
    'add character "Zed"',
  ]);
});

async function companion() {
  const block = (name: string, data: Buffer) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length);
    b.write(name, 4);
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  };
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    block('IHDR', Buffer.from('00000200000002000806000000', 'hex')),
    block('IDAT', deflateSync(Buffer.alloc(512 * 2049))),
    block('IEND', Buffer.alloc(0)),
  ]);
  const f = await unpackFigure(new Uint8Array(LEAD).buffer);
  const corners = Buffer.alloc(f.tris * 24, Buffer.from([0, 0, 0, 0, 127, 0, 0, 127]));
  const maps = [0, 1, 2].map((i) => ({ offset: i * png.length, length: png.length, hash: '' }));
  for (const m of maps) m.hash = await digest(png);
  const roles = [
    {
      part: 'lead',
      figure: await digest(new Uint8Array(LEAD)),
      tris: f.tris,
      types: f.palette.map(() => 0),
      hash: await digest(corners),
      length: corners.length,
      offset: png.length * 3,
    },
  ];
  const head = Buffer.from(JSON.stringify({ v: 1, size: 512, encoding: 'png-rgba8', maps, roles }));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(head.length);
  return Buffer.concat([length, head, png, png, png, corners]);
}

it('serves validated materials separately and leaves v1 intact', async () => {
  const materials = await companion();
  const added = await add(admin, files({ materials }));
  expect(added.status).toBe(200);
  expect(Object.keys(added.body.files).sort()).toEqual(['lead', 'picture']);
  const url = '/materials/' + added.body.id + '/lead';
  const info = await ask<{ size: number; hash: string }>('GET', url, player);
  expect(info.status).toBe(200);
  const path = server.url + url + '/' + info.body.hash;
  expect((await fetch(path)).status).toBe(401);
  const data = await (await fetch(path, { headers: { Authorization: 'Bearer ' + player } })).arrayBuffer();
  expect(data.byteLength).toBe(info.body.size);
  expect(await digest(new Uint8Array(data))).toBe(info.body.hash);
  const f = await unpackFigure(new Uint8Array(LEAD).buffer);
  const decoded = await readMaterials(data, f, await digest(new Uint8Array(LEAD)));
  expect(decoded.mesh.index).toEqual(f.index);
  await expect(readMaterials(data, f, '0'.repeat(64))).rejects.toThrow('Invalid character materials.');
  expect((await ask('GET', '/content/' + added.body.id + '/materials', player)).status).toBe(404);
}, 30000);

it('rejects broken packages and mismatched figures before storage', async () => {
  const materials = await companion();
  expect(() => materialHeader(materials.subarray(0, -1))).toThrow('Invalid character materials.');
  expect((await add(admin, files({ materials, lead: changed(LEAD, (h) => (h.id = 'other')) }))).status).toBe(400);
  materials[materials.length - 1] ^= 1;
  expect((await add(admin, files({ materials }))).status).toBe(400);
  expect((await ask<ContentList>('GET', '/content', player)).body.items).toHaveLength(0);
}, 30000);
