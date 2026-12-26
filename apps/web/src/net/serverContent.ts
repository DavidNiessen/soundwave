/**
 * What the server the player is signed in to adds to the game: characters, so far. The list comes on
 * signing in and again the moment the server says it changed; a character's files come when someone
 * wearing it is first seen, are checked against the list, and are kept on this device (the browser's
 * Cache Storage), so a replay opened later without the server still has them. What the server has
 * removed goes from here too. Players who want none of it switch it off (`settings.serverContent`).
 *
 * The file of a figure is only ever read as numbers and colours, and looked at closely before it is
 * drawn (packages/core/src/players/figure.ts).
 */
import { detail, observeDetail, supplyMaterials } from '../render/players/materials';
import { digest, MATERIAL_MAX } from '@soundwave/core/players/material';
import { isContentId } from '@soundwave/core/net/protocol';
import { online } from '@soundwave/client/client';
import type { Part } from '@soundwave/core/chart/types';
import { CONTENT_PICTURE_MAX, type Avatar, type ContentId, type ContentItem, type ContentList } from '@soundwave/core/net/protocol';
import { FIGURE_MAX } from '@soundwave/core/players/figure';
import { supplyFigures } from '../render/players/figure';

const NAME = 'soundwave-content';
/** How many files are kept on the device: a server's whole offer, and some of others'. */
const KEEP = 400;
const ROOT = 'https://content.soundwave.invalid/';
const prefixOf = (server: string) => `${ROOT}${encodeURIComponent(server)}/`;

export interface ContentState {
  /** Whether the player wants any of it. */
  on: boolean;
  /** The server it is from; null while signed in to none. */
  server: string | null;
  /** What the server offers; null while it has not said. */
  items: ContentItem[] | null;
  most: number;
  used: number;
  room: number;
}

async function open(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(NAME);
  } catch {
    return null;
  }
}

/** SHA-256 as hex; null where the browser has none (a page without HTTPS). */
async function sha256(data: ArrayBuffer): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const NOTHING = { items: null, most: 0, used: 0, room: 0 };

/** Whether a thing may be shown: wanted, and on the server the player is on (away from any, whatever is kept here). */
const allows = (s: ContentState, id: ContentId) => s.on && (!s.items || s.items.some((i) => i.id === id));

/** A look as it is shown here: without a character of a server's that is switched off, removed, or another server's. */
export function seenIn<T extends Avatar | null | undefined>(s: ContentState, look: T): T {
  if (!look?.custom || allows(s, look.custom)) return look;
  const { custom: _, ...rest } = look;
  return rest as T;
}

class ServerContent {
  private readonly jobs = new Map<string, { id: string; controller: AbortController; promise: Promise<ArrayBuffer | null> }>();
  private slots = 0;
  private queue: (() => void)[] = [];
  private capability?: Promise<boolean>;

  constructor() {
    observeDetail(() => {
      if (detail.quality === 'classic') for (const job of this.jobs.values()) job.controller.abort();
    });
  }

  readonly material = async (id: string, part: Part, hash: string): Promise<ArrayBuffer | null> => {
    if (!isContentId(id) || !allows(this.state, id) || detail.quality === 'classic') return null;
    const { server } = this.state;
    const key = [server, id, part, hash].join('/');
    const existing = this.jobs.get(key);
    if (existing && !existing.controller.signal.aborted) return existing.promise;
    const controller = new AbortController();
    const run = async () => {
      if (this.slots >= 2) await new Promise<void>((resolve) => this.queue.push(resolve));
      else this.slots++;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
        const active = () => !signal.aborted && this.state.server === server && allows(this.state, id) && detail.quality !== 'classic';
        if (!active()) return null;
        const cache = await open();
        const suffix = '/' + id + '/materials-v1/' + part + '/' + hash + '/';
        const prefix = server ? prefixOf(server) + suffix.slice(1) : null;
        let info: { size: number; hash: string } | undefined;
        if (server) {
          if (!this.item(id) || !(await (this.capability ??= online.supportsMaterials())) || !active()) return null;
          info = await online.materialInfo(id, part, signal);
          if (!Number.isInteger(info.size) || info.size < 4 || info.size > MATERIAL_MAX || !/^[a-f0-9]{64}$/.test(info.hash)) return null;
        }
        const url = info ? prefix + info.hash : (await cache?.keys())?.find((k) => k.url.includes(suffix))?.url;
        if (!url || !active()) return null;
        const expected = url.split('/').pop();
        const cached = await cache?.match(url);
        if (cached) {
          const bytes = await cached.arrayBuffer();
          if (
            bytes.byteLength <= MATERIAL_MAX &&
            (!info || bytes.byteLength === info.size) &&
            (await digest(new Uint8Array(bytes))) === expected &&
            active()
          )
            return bytes;
          await cache?.delete(url);
        }
        if (!info || !active()) return null;
        const data = await online.materialFile(id, part, info.hash, info.size, signal);
        if ((await digest(new Uint8Array(data))) !== info.hash || !active()) return null;
        if (cache) {
          try {
            await cache.put(url, new Response(data));
            const keys = (await cache.keys()).filter((k) => k.url.includes('/materials-v1/'));
            for (const old of keys.slice(0, Math.max(0, keys.length - 16))) await cache.delete(old);
            if (!active()) await cache.delete(url);
          } catch {
            /* Storage is optional. */
          }
        }
        return active() ? data : null;
      } finally {
        const next = this.queue.shift();
        if (next) next();
        else this.slots--;
      }
    };
    const promise = run()
      .catch(() => null)
      .finally(() => {
        if (this.jobs.get(key)?.controller === controller) this.jobs.delete(key);
      });
    this.jobs.set(key, { id, controller, promise });
    return promise;
  };

  private state: ContentState = { on: true, server: null, ...NOTHING };
  private readonly listeners = new Set<() => void>();
  private loading: Promise<void> = Promise.resolve();
  private stop = () => {};
  /** Files on their way or used since the game was opened, by thing and name. */
  private readonly files = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly pictures = new Map<ContentId, Promise<string | null>>();

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  readonly snapshot = () => this.state;

  private set(change: Partial<ContentState>) {
    this.state = { ...this.state, ...change };
    for (const job of this.jobs.values()) if (!allows(this.state, job.id)) job.controller.abort();
    for (const l of this.listeners) l();
    // The others' looks are seen through this: they change with it at once, wherever they are shown.
    online.seeLooksAs(this.seen);
  }

  setOn(on: boolean) {
    if (on !== this.state.on) this.set({ on });
  }

  /** Follows what `server` offers, or nothing (null). Called again on every sign-in. */
  connect(server: string | null) {
    this.stop();
    for (const job of this.jobs.values()) job.controller.abort();
    this.capability = undefined;
    this.files.clear();
    this.set({ server, ...NOTHING });
    this.stop = server ? online.onChanged(['content'], () => void this.refresh()) : () => {};
    if (server) void this.refresh();
  }

  refresh(): Promise<void> {
    const { server } = this.state;
    this.loading = online.content().then(
      (list: ContentList) => {
        if (!server || this.state.server !== server) return;
        this.set({ items: list.items, most: list.most, used: list.used, room: list.room });
        void this.forget(server, new Set(list.items.map((i) => i.id)));
      },
      // Not reached: what is kept here still counts, and the list is asked for again after the reconnect.
      () => {},
    );
    return this.loading;
  }

  item(id: ContentId): ContentItem | undefined {
    return this.state.items?.find((i) => i.id === id);
  }

  readonly seen = <T extends Avatar | null | undefined>(look: T): T => seenIn(this.state, look);

  /** A character's figure for a part, as its file; null where there is none, and the band's own stands in. */
  readonly figure = async (id: ContentId, part: Part): Promise<ArrayBuffer | null> => {
    if (this.state.server && !this.state.items) await this.loading;
    return allows(this.state, id) ? this.file(id, part) : null;
  };

  /** A thing's picture for the menus, as an address to show; null without one. */
  picture(id: ContentId): Promise<string | null> {
    let p = this.pictures.get(id);
    if (!p) {
      p = this.file(id, 'picture').then((b) => (b ? URL.createObjectURL(new Blob([b])) : null));
      this.pictures.set(id, p);
      // Asked for again the next time: it may only have been the connection.
      void p.then((url) => url || this.pictures.delete(id));
    }
    return p;
  }

  private file(id: ContentId, name: string): Promise<ArrayBuffer | null> {
    const key = `${id}/${name}`;
    let p = this.files.get(key);
    if (!p) {
      p = this.fetch(id, name).catch(() => null);
      this.files.set(key, p);
      // Held only while it is on its way: whoever asked keeps what they made of it.
      void p.then(() => this.files.delete(key));
    }
    return p;
  }

  private async fetch(id: ContentId, name: string): Promise<ArrayBuffer | null> {
    const { server } = this.state;
    const kept = await this.kept(server, id, name);
    if (kept) return kept;
    const listed = this.item(id)?.files[name];
    if (!server || !listed || listed.size > Math.max(FIGURE_MAX, CONTENT_PICTURE_MAX)) return null;
    const data = await (await online.contentFile(id, name)).arrayBuffer();
    if (data.byteLength !== listed.size) return null;
    const hash = await sha256(data);
    if (hash && hash !== listed.hash) return null;
    void this.keep(server, id, name, data);
    return data;
  }

  /** A file kept here: from this server, or, away from any, from whichever it came from. */
  private async kept(server: string | null, id: ContentId, name: string): Promise<ArrayBuffer | null> {
    const cache = await open();
    if (!cache) return null;
    try {
      const url = server ? `${prefixOf(server)}${id}/${name}` : (await cache.keys()).find((req) => req.url.endsWith(`/${id}/${name}`))?.url;
      return url ? ((await (await cache.match(url))?.arrayBuffer()) ?? null) : null;
    } catch {
      return null;
    }
  }

  private async keep(server: string, id: ContentId, name: string, data: ArrayBuffer) {
    const cache = await open();
    if (!cache) return;
    try {
      await cache.put(`${prefixOf(server)}${id}/${name}`, new Response(data));
      // In the order they came: the oldest go first.
      const all = await cache.keys();
      for (const req of all.slice(0, Math.max(0, all.length - KEEP))) await cache.delete(req);
    } catch {
      /* storage full or refused: it is shown all the same, only not kept */
    }
  }

  /** Lets go of what `server` has removed. */
  private async forget(server: string, still: ReadonlySet<ContentId>) {
    const cache = await open();
    if (!cache) return;
    const prefix = prefixOf(server);
    try {
      for (const req of await cache.keys())
        if (req.url.startsWith(prefix) && !still.has(req.url.slice(prefix.length).split('/')[0])) await cache.delete(req);
    } catch {
      /* what stays is not shown: it is not on the list */
    }
  }
}

export const serverContent = new ServerContent();
supplyFigures(serverContent.figure);
supplyMaterials(serverContent.material);
