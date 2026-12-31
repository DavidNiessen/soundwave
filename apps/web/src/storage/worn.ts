/**
 * The player's look and which stickers they wear where. Both are kept on this device, so the
 * player's own band member has them signed in or not; a server keeps them for the account too, and
 * shows the others only the stickers it has counted as earned.
 */
import { cleanStuck } from '@soundwave/core/game/stickers';
import { isContentId, type Avatar, type StuckStickers, type WornStickers } from '@soundwave/core/net/protocol';

const KEYS = { look: 'soundwave.look', stickers: 'soundwave.stickers-worn' } as const;
export type Own = keyof typeof KEYS;

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* no room: it lasts until the game is closed */
  }
};

export const keptStuck = (): StuckStickers => cleanStuck(read(KEYS.stickers) ?? {}) ?? {};

/** The look as kept: only words where words belong, and null when nothing of it is the player's own. */
export function cleanLook(raw: unknown): Avatar | null {
  if (!raw || typeof raw !== 'object') return null;
  const from = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of ['character', 'custom', 'top', 'bottom', 'finish']) if (typeof from[k] === 'string' && from[k]) out[k] = from[k];
  if (!isContentId(out.custom)) delete out.custom;
  return Object.keys(out).length ? (out as Avatar) : null;
}
export const keptLook = () => cleanLook(read(KEYS.look));

export const keepOwn = (own: Own, value: unknown) => write(KEYS[own], value);
/** Whether it was changed here and no server has it yet. */
export const isUnsent = (own: Own) => read(`${KEYS[own]}.unsent`) === true;
export const setUnsent = (own: Own, unsent: boolean) => write(`${KEYS[own]}.unsent`, unsent);

/**
 * What to do when a server says what the account has: a change made here that it never got goes to
 * it; else its word counts, as it may have been changed on another device; and an account that never
 * chose anything starts with what is worn here.
 */
export function settle(theirs: unknown, mine: unknown, unsent: boolean): 'send' | 'take' | 'keep' {
  if (theirs === undefined) return 'keep';
  if (unsent) return 'send';
  if (theirs) return 'take';
  return mine && Object.keys(mine).length ? 'send' : 'keep';
}

/** A look of the player's own with their stickers on it. */
export const dressed = (look: Avatar | null | undefined, stickers: WornStickers | undefined): Avatar | null =>
  stickers ? { ...look, stickers } : (look ?? null);
