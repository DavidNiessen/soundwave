/**
 * Players' profiles (docs/specs/online-play.md, 4.2): for now, their avatar: a character and a few
 * colours stored as a small JSON value, not an image, and the stickers they wear.
 *
 * Of stickers only which one is where is stored. How each looks, and whether others see it at all, is
 * worked out from the server's own count whenever it is shown: nobody can wear one they did not earn.
 */
import { cleanStuck, collectionOf, wornFrom, type Tally } from '@soundwave/core/game/stickers';
import { AVATAR_COLOR, isCharacter, isContentId, type Avatar, type StuckStickers } from '@soundwave/core/net/protocol';
import { Refusal } from './accounts.ts';
import type { Store, UserRow } from './db.ts';

/** An avatar as sent, checked; undefined when it is not one. */
export function avatar(v: unknown): Avatar | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { character, custom, top, bottom, finish } = v as Record<string, unknown>;
  const out: Avatar = {};
  if (character !== undefined) {
    if (!isCharacter(character)) return undefined;
    out.character = character;
  }
  if (custom !== undefined) {
    if (!isContentId(custom)) return undefined;
    out.custom = custom;
  }
  for (const [slot, colour] of Object.entries({ top, bottom, finish }) as ['top' | 'bottom' | 'finish', unknown][]) {
    if (colour === undefined) continue;
    if (typeof colour !== 'string' || !AVATAR_COLOR.test(colour)) return undefined;
    out[slot] = colour;
  }
  // Nothing chosen is no avatar.
  return Object.keys(out).length ? out : undefined;
}

export class Profiles {
  private readonly store: Store;
  private readonly tally: (user: string) => Tally;
  private readonly offers: (character: string) => boolean;

  /** `offers`: whether this server has a character of its own by that id. */
  constructor(store: Store, tally: (user: string) => Tally, offers: (character: string) => boolean = () => false) {
    this.store = store;
    this.tally = tally;
    this.offers = offers;
    store.db.exec(`CREATE TABLE IF NOT EXISTS profiles (
      user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      avatar TEXT,
      stickers TEXT
    )`);
    // A server from before stickers could be worn.
    if (!store.columnsOf('profiles').includes('stickers')) store.db.exec('ALTER TABLE profiles ADD COLUMN stickers TEXT');
  }

  /** A player's avatar, if they made one. */
  avatarOf(user: string): Avatar | undefined {
    const row = this.store.db.prepare('SELECT avatar FROM profiles WHERE user = ?').get(user) as { avatar: string | null } | undefined;
    return row?.avatar ? avatar(JSON.parse(row.avatar)) : undefined;
  }

  /** Which stickers a player stuck where, counted here or not; null when they never chose. */
  stuckOf(user: string): StuckStickers | null {
    const row = this.store.db.prepare('SELECT stickers FROM profiles WHERE user = ?').get(user) as { stickers: string | null } | undefined;
    return row?.stickers ? (cleanStuck(JSON.parse(row.stickers)) ?? null) : null;
  }

  setStuck(user: UserRow, value: unknown): StuckStickers {
    const stuck = cleanStuck(value);
    if (!stuck) throw new Refusal(400, 'Those are not stickers: they come as a list for each part.');
    this.store.db
      .prepare('INSERT INTO profiles (user, stickers) VALUES (?, ?) ON CONFLICT(user) DO UPDATE SET stickers = excluded.stickers')
      .run(user.id, JSON.stringify(stuck));
    return stuck;
  }

  /**
   * A player as the others see them: their avatar, wearing what the server has counted as earned. A
   * character this server does not have (it was removed, or is another server's) is left out.
   */
  lookOf(user: string): Avatar | undefined {
    let avatar = this.avatarOf(user);
    if (avatar?.custom && !this.offers(avatar.custom)) {
      const { custom: _, ...rest } = avatar;
      avatar = Object.keys(rest).length ? rest : undefined;
    }
    const stuck = this.stuckOf(user);
    if (!stuck || !Object.keys(stuck).length) return avatar;
    const stickers = wornFrom(stuck, collectionOf(this.tally(user)));
    return stickers ? { ...avatar, stickers } : avatar;
  }

  /** Stores a player's avatar; null removes it. */
  setAvatar(user: UserRow, value: unknown): Avatar | null {
    const a = value === null ? null : avatar(value);
    if (a === undefined)
      throw new Refusal(400, 'That avatar is not one: it needs a character or a colour for the top, the bottom or the finish.');
    this.store.db
      .prepare('INSERT INTO profiles (user, avatar) VALUES (?, ?) ON CONFLICT(user) DO UPDATE SET avatar = excluded.avatar')
      .run(user.id, a ? JSON.stringify(a) : null);
    return a;
  }
}
