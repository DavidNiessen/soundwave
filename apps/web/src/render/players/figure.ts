import { originals } from './materials';
import type { Part } from '@soundwave/core/chart/types';
import { isContentId, type AnyCharacter, type ContentId } from '@soundwave/core/net/protocol';
import { checkFigure, unpackFigure, type Figure } from '@soundwave/core/players/figure';

export * from '@soundwave/core/players/figure';

/** Figures kept unpacked at once: a full ring and someone looking through the roster. */
const KEPT = 28;
const cache = new Map<string, { promise: Promise<Figure>; figure?: Figure }>();
const keyFor = (id: AnyCharacter, part: Part) => `${id}-${part}`;

/** Where the figures of a server's characters come from: the page knows (net/serverContent.ts), and a worker asks its page. */
let supply: (id: ContentId, part: Part) => Promise<ArrayBuffer | null> = () => Promise.resolve(null);
export function supplyFigures(fn: typeof supply) {
  supply = fn;
}

async function fetchFigure(id: AnyCharacter, part: Part): Promise<Figure> {
  if (!isContentId(id)) {
    const r = await fetch(`${import.meta.env.BASE_URL}players/${keyFor(id, part)}.figure`);
    if (!r.ok) throw new Error(`${keyFor(id, part)}: ${r.status}`);
    return unpackFigure(await r.arrayBuffer());
  }
  const file = await supply(id, part);
  if (!file) throw new Error(`${keyFor(id, part)} is not here`);
  const figure = await unpackFigure(file);
  checkFigure(figure);
  if (figure.part !== part) throw new Error(`${keyFor(id, part)} plays ${figure.part}`);
  // Whatever it calls itself, it is known by the id its server gave it: it can never pass for another.
  const own = { ...figure, id };
  originals.set(own, file);
  return own;
}

/** Keeps a figure that is not on any server yet (one an admin is about to add), to be drawn like the others. */
export function putFigure(id: ContentId, figure: Figure) {
  const own = { ...figure, id };
  cache.set(keyFor(id, own.part), { promise: Promise.resolve(own), figure: own });
}

/** A character playing a part, fetched the first time and kept for a while. */
export function loadFigure(id: AnyCharacter, part: Part): Promise<Figure> {
  const key = keyFor(id, part);
  let entry = cache.get(key);
  if (entry) {
    // The ones asked for last stay longest.
    cache.delete(key);
    cache.set(key, entry);
    return entry.promise;
  }
  const promise = fetchFigure(id, part);
  entry = { promise };
  const made = entry;
  cache.set(key, made);
  promise.then(
    (f) => (made.figure = f),
    () => cache.delete(key),
  );
  for (const old of cache.keys()) {
    if (cache.size <= KEPT) break;
    cache.delete(old);
  }
  return promise;
}

/** The same, if it is already here. */
export const figureHere = (id: AnyCharacter, part: Part): Figure | undefined => cache.get(keyFor(id, part))?.figure;
