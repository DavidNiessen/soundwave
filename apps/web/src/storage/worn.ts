/**
 * Which stickers the player wears where. Kept on this device, so they are on the player's own band
 * member signed in or not; a server keeps them for the account too, and shows the others only those
 * it has counted as earned.
 */
import { useSyncExternalStore } from 'react';
import { cleanStuck } from '@soundwave/core/game/stickers';
import type { Avatar, StuckStickers, WornStickers } from '@soundwave/core/net/protocol';

const KEY = 'soundwave.stickers-worn';

export function keptStuck(): StuckStickers {
  try {
    return cleanStuck(JSON.parse(localStorage.getItem(KEY) ?? '{}')) ?? {};
  } catch {
    return {};
  }
}

export function keepStuck(stuck: StuckStickers) {
  try {
    localStorage.setItem(KEY, JSON.stringify(stuck));
  } catch {
    /* no room: they are worn until the game is closed */
  }
}

let worn: WornStickers | undefined;
const listeners = new Set<() => void>();
/** What the player wears now, as the app works it out from their stickers. */
export function setMyWorn(now: WornStickers | undefined) {
  worn = now;
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** A look of the player's own with their stickers on it. */
export const dressed = (look: Avatar | null | undefined, stickers: WornStickers | undefined): Avatar | null =>
  stickers ? { ...look, stickers } : (look ?? null);
export const useMyWorn = () => useSyncExternalStore(subscribe, () => worn);
