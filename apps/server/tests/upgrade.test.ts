/**
 * A server updated over the data folder of an earlier build: its tables are brought to the current
 * shape on start (db.ts migrate, songs.ts), and joining, invites and the songs it already has work.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it } from 'vitest';
import type { Session } from '@soundwave/core/net/protocol';
import { startServer, type RunningServer } from '../src/app.ts';
import { DEFAULTS } from '../src/config.ts';
import { Store } from '../src/db.ts';
import { tallyOf } from '@soundwave/core/game/stickers';
import { Profiles } from '../src/profiles.ts';
import { Scores } from '../src/scores.ts';
import { players } from './identity.ts';

let dir = '';
let server: RunningServer | null = null;
let store: Store | null = null;
afterEach(async () => {
  await server?.close();
  store?.close();
  server = store = null;
  rmSync(dir, { recursive: true, force: true });
});

const COVER = new Uint8Array([255, 216, 255, 4]);

/** The tables as a server made them before identities replaced passwords, with a player and a song in them. */
function oldDatabase(at: string) {
  const db = new DatabaseSync(join(at, 'soundwave.db'));
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, hash TEXT NOT NULL,
      role TEXT NOT NULL, created INTEGER NOT NULL, banned_until INTEGER, ban_reason TEXT
    );
    CREATE TABLE invites (
      code TEXT PRIMARY KEY, by TEXT REFERENCES users(id) ON DELETE SET NULL, uses INTEGER, expires INTEGER,
      role TEXT NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE songs (
      id TEXT PRIMARY KEY, uploader TEXT REFERENCES users(id) ON DELETE SET NULL, title TEXT NOT NULL,
      artist TEXT NOT NULL, duration REAL NOT NULL, size INTEGER NOT NULL, audio INTEGER NOT NULL,
      cover_type TEXT, created INTEGER NOT NULL
    );
    INSERT INTO users VALUES ('u-old', 'Old', 'old', 'argon2-hash', 'player', 1, NULL, NULL);
    INSERT INTO invites VALUES ('OLDCODE', 'u-old', 1, NULL, 'player', 'invite', 1);
    INSERT INTO songs VALUES ('${'a'.repeat(64)}', 'u-old', 'Old song', 'Band', 120, 1000, 0, 'image/jpeg', 1);
  `);
  db.close();
  // Its details and cover, as that server kept them.
  for (const folder of ['charts', 'covers']) mkdirSync(join(at, folder));
  writeFileSync(
    join(at, 'charts', `${'a'.repeat(64)}.json`),
    JSON.stringify({ meta: { title: 'Old song', artist: 'Band', album: 'Old album' }, analysis: null, edits: null }),
  );
  writeFileSync(join(at, 'covers', 'a'.repeat(64)), COVER);
}

it('takes a data folder from an earlier build: an owner joins, makes invites, and a friend joins with one', async () => {
  dir = mkdtempSync(join(tmpdir(), 'soundwave-upgrade-'));
  oldDatabase(dir);
  store = new Store(dir);
  server = await startServer(
    { ...DEFAULTS, port: 0, host: '127.0.0.1', mode: 'invite', dataDir: dir, songSharing: 'charts' },
    store,
    () => {},
  );
  expect(store.columnsOf('users')).not.toContain('hash');
  expect(store.columnsOf('users')).toContain('pubkey');
  expect(store.columnsOf('invites')).not.toContain('kind');

  const { signUp } = players(server.url);
  const owner = await signUp('Owner', { invite: server.accounts.ownerCode });
  const made = await fetch(`${server.url}/invites`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.access}` },
    body: '{}',
  });
  expect(made.status).toBe(200);
  const { code } = (await made.json()) as { code: string };
  const friend: Session = await signUp('Friend', { invite: code });
  expect(friend.user.name).toBe('Friend');
  // The invite the old server made still lets someone in.
  expect((await signUp('Third', { invite: 'OLDCODE' })).user.name).toBe('Third');

  // The song it had got an id of its own and a file hash, and is listed.
  const row = store.db.prepare('SELECT uid, hash FROM songs').get() as { uid: string | null; hash: string | null };
  expect(row.uid).toBeTruthy();
  expect(row.hash).not.toBeNull();
  const listed = await fetch(`${server.url}/songs`, { headers: { Authorization: `Bearer ${owner.access}` } });
  // With its album and its cover's hash, read from its files.
  expect(await listed.json()).toMatchObject([
    { title: 'Old song', album: 'Old album', coverHash: createHash('sha256').update(COVER).digest('hex') },
  ]);
  // It can have characters of its own now, and has none yet.
  const content = await fetch(`${server.url}/content`, { headers: { Authorization: `Bearer ${owner.access}` } });
  expect(await content.json()).toMatchObject({ items: [], most: DEFAULTS.contentItems });
});

it('starts the count for the stickers from the runs an earlier build kept', () => {
  const old = new Store(':memory:');
  const first = new Scores(old);
  old.addUser({ id: 'ana', name: 'ana', pubkey: 'k', role: 'player', created: 0 });
  const chart = {
    part: 'lead',
    difficulty: 'hard',
    lanes: 4,
    notes: Array.from({ length: 30 }, (_, i) => ({ t: 1 + i, lane: 0, dur: 0, phrase: -1 })),
    beats: [],
    downbeats: [],
    secondsPerBeat: 0.5,
    duration: 40,
  };
  old.db.prepare('INSERT INTO charts VALUES (?, ?)').run('c', JSON.stringify(chart));
  old.db
    .prepare(`INSERT INTO scores VALUES ('r', 'ana', 's', 'c', 'lead', 'hard', 900, 5, 0.9, 25, 0, 1000, 0, 'Song', 'Band', ?, ?)`)
    .run(new Uint8Array(25).fill(1), new Uint8Array(100));
  // As it was before stickers: no count at all.
  old.db.exec('DROP TABLE plays; DROP TABLE feats');
  expect(first.exportOf(old.userById('ana')!)).toHaveLength(1);
  const now = new Scores(old);
  expect(now.stickers.tally('ana').values).toMatchObject({ plays: 1, fiveStars: 1, hits: 25, bestStreak: 25 });
  // Once: starting again adds nothing.
  expect(new Scores(old).stickers.tally('ana').values.plays).toBe(1);
  old.close();
});

it('keeps the looks of an earlier build when stickers can be worn', () => {
  const old = new Store(':memory:');
  old.addUser({ id: 'ana', name: 'ana', pubkey: 'k', role: 'player', created: 0 });
  old.db.exec('CREATE TABLE profiles (user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, avatar TEXT)');
  old.db.prepare('INSERT INTO profiles VALUES (?, ?)').run('ana', '{"top":"#ff5a72"}');
  const profiles = new Profiles(old, () => tallyOf([]));
  expect(profiles.lookOf('ana')).toEqual({ top: '#ff5a72' });
  expect(profiles.stuckOf('ana')).toBeNull();
  profiles.setStuck(old.userById('ana')!, { bass: [{ spot: 0, key: 'm:plays' }] });
  expect(profiles.avatarOf('ana')).toEqual({ top: '#ff5a72' });
  expect(profiles.stuckOf('ana')).toEqual({ bass: [{ spot: 0, key: 'm:plays' }] });
  old.close();
});
