/**
 * What the player's server had counted for their stickers when they were last signed in, kept so the
 * stickers only a server can give (a Showdown won) are in the case offline too. Changing it here
 * changes only what this device shows: others see what the server counts.
 */
import { collectionOf, type Tally } from '@soundwave/core/game/stickers';

const KEY = 'soundwave.server-stickers';

export function keptTally(): Tally | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Tally | null;
    // One from another version may lack something: then it is worth nothing until the next sign-in.
    if (t) collectionOf(t);
    return t;
  } catch {
    return null;
  }
}

export function keepTally(t: Tally) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* no room: it is asked for again at the next sign-in */
  }
}
