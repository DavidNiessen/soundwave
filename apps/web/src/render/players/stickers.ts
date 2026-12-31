/**
 * The pictures of the stickers worn on stage. They are drawings of the menus' (ui/stickerPicture.tsx),
 * which only a page can turn into pixels: a page draws them when a figure first needs them, and
 * the stage's worker is handed each one by its page (StageView). A figure is drawn without a sticker
 * until its picture is here.
 */
import type { WornSticker } from '@soundwave/core/net/protocol';

/** More than a full ring wears. */
const KEPT = 160;
const pictures = new Map<string, ImageBitmap>();
const asked = new Map<string, Promise<ImageBitmap | null>>();
const listeners = new Set<() => void>();
let draw: ((s: WornSticker) => Promise<ImageBitmap | null>) | null = null;

/** Everything that changes how a sticker looks. */
export const pictureId = (s: WornSticker) => [s.key, s.finish, s.label, s.name, s.artist].join('\n');

/** The page says how to draw one. */
export function drawStickersWith(fn: typeof draw) {
  draw = fn;
}

export function putPicture(id: string, picture: ImageBitmap) {
  pictures.delete(id);
  pictures.set(id, picture);
  for (const old of pictures.keys()) {
    if (pictures.size <= KEPT) break;
    pictures.delete(old);
    asked.delete(old);
  }
  for (const fn of listeners) fn();
}

/** The picture of a sticker, drawn if it is not here yet; null where it cannot be drawn. */
export function stickerPicture(s: WornSticker): Promise<ImageBitmap | null> {
  const id = pictureId(s);
  const here = pictures.get(id);
  if (here) return Promise.resolve(here);
  let p = asked.get(id);
  if (!p) {
    if (!draw) return Promise.resolve(null);
    p = draw(s).catch(() => null);
    asked.set(id, p);
    void p.then((picture) => (picture ? putPicture(id, picture) : asked.delete(id)));
  }
  return p;
}

/** The same, if it is already here; otherwise it is on its way (see onPicture). */
export function pictureHere(s: WornSticker): ImageBitmap | undefined {
  const here = pictures.get(pictureId(s));
  if (!here) void stickerPicture(s);
  return here;
}

export function onPicture(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
