/**
 * Players' profiles (docs/specs/online-play.md, 4.2): for now, their avatar: a character and a few
 * colours stored as a small JSON value, not an image.
 */
import { AVATAR_COLOR, isCharacter, type Avatar } from '@soundwave/core/net/protocol';
import { Refusal } from './accounts.ts';
import type { Store, UserRow } from './db.ts';

/** An avatar as sent, checked; undefined when it is not one. */
export function avatar(v: unknown): Avatar | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { character, top, bottom, finish } = v as Record<string, unknown>;
  const out: Avatar = {};
  if (character !== undefined) {
    if (!isCharacter(character)) return undefined;
    out.character = character;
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

  constructor(store: Store) {
    this.store = store;
    store.db.exec(`CREATE TABLE IF NOT EXISTS profiles (
      user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      avatar TEXT
    )`);
  }

  /** A player's avatar, if they made one. */
  avatarOf(user: string): Avatar | undefined {
    const row = this.store.db.prepare('SELECT avatar FROM profiles WHERE user = ?').get(user) as { avatar: string | null } | undefined;
    return row?.avatar ? avatar(JSON.parse(row.avatar)) : undefined;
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
