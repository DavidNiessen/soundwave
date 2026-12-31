/**
 * What this server adds to the game for the players on it: characters, so far. Only its admins add,
 * rename and remove things, everyone signed in can use them, and a change reaches every game at once
 * (the topic `content`). Everything is data and media, checked here before it is kept and by every
 * game again before it is used: never code, and never anything that is handed out unread.
 *
 * Files live in the data folder as content/<id>/<file>, where <id> is drawn at random (see
 * `ContentId`). What a kind's files are and how they are checked is in `KINDS`: a new kind of thing
 * is one more entry there.
 */
import { canonicalMaterials, rolePackage } from './materials.ts';
import { MATERIAL_MAX } from '@soundwave/core/players/material';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PARTS } from '@soundwave/core/chart/types';
import {
  CONTENT_NAME_MAX,
  CONTENT_PICTURE_MAX,
  type ContentFile,
  type ContentItem,
  type ContentKind,
  type ContentList,
} from '@soundwave/core/net/protocol';
import { checkFigure, FIGURE_MAX, unpackFigure } from '@soundwave/core/players/figure';
import { Refusal } from './accounts.ts';
import type { Config } from './config.ts';
import type { Store, UserRow } from './db.ts';

const MB = 1024 * 1024;
/** The biggest request that adds something: a character on every part and its picture, in base64. */
export const CONTENT_BODY_MAX = Math.ceil(((FIGURE_MAX * PARTS.length + CONTENT_PICTURE_MAX + MATERIAL_MAX) * 4) / 3) + 4096;

type Files = Map<string, Buffer>;

/** What a picture is by its first bytes: the kinds every browser shows, and no others (an SVG can carry a script). */
function pictureType(b: Buffer): string | undefined {
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return undefined;
}

/** Each kind of thing: what it is called, and what refuses files that are not what they should be. */
const KINDS: Record<ContentKind, { word: string; check(files: Files): Promise<void> }> = {
  character: {
    word: 'character',
    async check(files) {
      const parts = PARTS.filter((p) => files.has(p));
      if (!parts.length) throw new Refusal(400, 'A character needs a figure for at least one part.');
      for (const part of parts) {
        const b = files.get(part)!;
        if (b.length > FIGURE_MAX)
          throw new Refusal(413, `A figure can be at most ${FIGURE_MAX / 1024} KB. The one for ${part} is bigger.`);
        try {
          const figure = await unpackFigure(new Uint8Array(b).buffer);
          checkFigure(figure);
          if (figure.part !== part) throw new Error(`It was made to play ${figure.part}.`);
        } catch (e) {
          // What the check says is a sentence of its own; what fails before it (not a figure at all) is not.
          const why = (e as Error).message;
          throw new Refusal(400, `The file for ${part} is not a figure the stage can show.${/^[A-Z].*\.$/.test(why) ? ` ${why}` : ''}`);
        }
      }
      const picture = files.get('picture');
      if (!picture || !pictureType(picture)) throw new Refusal(400, 'A character needs a picture: a WebP, PNG or JPEG.');
      if (picture.length > CONTENT_PICTURE_MAX) throw new Refusal(413, `A picture can be at most ${CONTENT_PICTURE_MAX / 1024} KB.`);
      for (const name of files.keys())
        if (name !== 'materials' && name !== 'picture' && !(PARTS as string[]).includes(name))
          throw new Refusal(400, `A character has no file called "${name.slice(0, 40)}".`);
    },
  },
};

interface Row {
  id: string;
  kind: ContentKind;
  name: string;
  files: string;
  size: number;
  created: number;
}

export class Content {
  private readonly store: Store;
  private readonly config: Config;
  private readonly dir: string;
  private readonly now: () => number;

  constructor(store: Store, config: Config, now: () => number = Date.now) {
    this.store = store;
    this.config = config;
    this.now = now;
    // A server whose database is in memory (the tests) keeps its files in a temporary folder.
    const base = config.dataDir === ':memory:' ? mkdtempSync(join(tmpdir(), 'soundwave-')) : config.dataDir;
    this.dir = join(base, 'content');
    mkdirSync(this.dir, { recursive: true });
    store.db.exec(`CREATE TABLE IF NOT EXISTS content (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      files TEXT NOT NULL,
      size INTEGER NOT NULL,
      created INTEGER NOT NULL
    )`);
  }

  private get on() {
    return this.config.contentItems > 0;
  }

  private row(id: string): Row | undefined {
    return this.store.db.prepare('SELECT * FROM content WHERE id = ?').get(id) as unknown as Row | undefined;
  }
  private rows(): Row[] {
    return this.store.db.prepare('SELECT * FROM content ORDER BY created, id').all() as unknown as Row[];
  }

  /** Whether the server offers a thing by that id now. */
  has(id: string): boolean {
    return this.on && !!this.row(id);
  }

  /** Switched off, nothing is offered; what is there stays on the disk for when it is on again. */
  list(): ContentList {
    const rows = this.rows();
    return {
      items: this.on ? rows.map(itemOf) : [],
      most: this.config.contentItems,
      used: rows.reduce((n, r) => n + r.size, 0),
      room: this.config.contentMb * MB,
    };
  }

  materials(id: string, part: string) {
    const row = this.on && this.row(id);
    if (!row || !Object.hasOwn(JSON.parse(row.files), 'materials')) throw new Refusal(404, 'No materials.');
    return rolePackage(new Uint8Array(readFileSync(join(this.dir, id, 'materials'))), part);
  }

  file(id: string, name: string): { type: string; body: Buffer } {
    const r = this.on ? this.row(id) : undefined;
    // Only a name it was added with leads to a file.
    if (!r || !Object.hasOwn(itemOf(r).files, name)) throw new Refusal(404, 'The server does not have that (any more).');
    const body = readFileSync(join(this.dir, id, name));
    return { type: name === 'picture' ? (pictureType(body) ?? 'application/octet-stream') : 'application/octet-stream', body };
  }

  /** Refuses whoever may not change what the server offers. */
  mayChange(actor: UserRow) {
    if (actor.role !== 'owner') throw new Refusal(403, 'Only an admin changes what this server adds to the game.');
    if (!this.on) throw new Refusal(403, 'This server is set up to add nothing to the game. Its owner can change that (contentItems).');
  }

  async add(actor: UserRow, upload: Record<string, unknown>): Promise<ContentItem> {
    this.mayChange(actor);
    const kind = Object.hasOwn(KINDS, String(upload.kind)) ? (upload.kind as ContentKind) : undefined;
    if (!kind) throw new Refusal(400, 'This server does not know that kind of thing.');
    const name = nameOf(upload.name);
    const files: Files = new Map();
    if (typeof upload.files !== 'object' || !upload.files) throw new Refusal(400, 'There are no files in that.');
    for (const [file, data] of Object.entries(upload.files as Record<string, unknown>)) {
      if (typeof data !== 'string') throw new Refusal(400, 'One of its files is not one.');
      files.set(file, Buffer.from(data, 'base64'));
    }
    await KINDS[kind].check(files);
    const materials = files.get('materials');
    if (materials) {
      if (materials.length > MATERIAL_MAX) throw new Refusal(413, 'Materials exceed 8 MiB.');
      files.set('materials', await canonicalMaterials(materials, files));
    }
    const size = [...files.values()].reduce((n, b) => n + b.length, 0);
    // Asked after the checks, with nothing awaited between here and the row: two at once cannot both take the last place.
    const { most, used, room } = this.list();
    if (this.rows().length >= most) throw new Refusal(409, `This server has room for ${most} of these. Remove one first.`);
    if (used + size > room)
      throw new Refusal(409, `That would take more than the ${this.config.contentMb} MB this server keeps for these.`);
    const id = randomBytes(16).toString('hex');
    mkdirSync(join(this.dir, id));
    const listed: Record<string, ContentFile> = {};
    for (const [file, body] of files) {
      writeFileSync(join(this.dir, id, file), body);
      listed[file] = { hash: createHash('sha256').update(body).digest('hex'), size: body.length };
    }
    const row: Row = { id, kind, name, files: JSON.stringify(listed), size, created: this.now() };
    this.store.db
      .prepare('INSERT INTO content (id, kind, name, files, size, created) VALUES (?, ?, ?, ?, ?, ?)')
      .run(row.id, row.kind, row.name, row.files, row.size, row.created);
    this.log(actor, `add ${KINDS[kind].word} "${name}"`);
    return itemOf(row);
  }

  rename(actor: UserRow, id: string, to: unknown): ContentItem {
    const r = this.changeable(actor, id);
    const name = nameOf(to);
    this.store.db.prepare('UPDATE content SET name = ? WHERE id = ?').run(name, id);
    this.log(actor, `rename ${KINDS[r.kind].word} "${r.name}" to "${name}"`);
    return itemOf({ ...r, name });
  }

  remove(actor: UserRow, id: string) {
    const r = this.changeable(actor, id);
    this.store.db.prepare('DELETE FROM content WHERE id = ?').run(id);
    rmSync(join(this.dir, id), { recursive: true, force: true });
    this.log(actor, `remove ${KINDS[r.kind].word} "${r.name}"`);
  }

  private changeable(actor: UserRow, id: string): Row {
    this.mayChange(actor);
    const r = this.row(id);
    if (!r) throw new Refusal(404, 'The server does not have that (any more).');
    return r;
  }

  private log(actor: UserRow, action: string) {
    this.store.log({ at: this.now(), actor: actor.id, action, target: actor.id, reason: '' });
  }
}

const itemOf = (r: Row): ContentItem => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  files: Object.fromEntries(Object.entries(JSON.parse(r.files) as Record<string, ContentFile>).filter(([key]) => key !== 'materials')),
  created: r.created,
});

function nameOf(v: unknown): string {
  // Control characters and the marks that turn text round would let one name pass for another.
  // oxlint-disable-next-line no-control-regex -- control characters are not allowed in names
  const hidden = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g;
  const name = typeof v === 'string' ? v.replace(hidden, '').replace(/\s+/g, ' ').trim() : '';
  if (!name) throw new Refusal(400, 'It needs a name.');
  if (name.length > CONTENT_NAME_MAX) throw new Refusal(400, `A name can be at most ${CONTENT_NAME_MAX} characters.`);
  return name;
}
