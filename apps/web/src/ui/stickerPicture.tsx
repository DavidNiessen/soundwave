/**
 * Turns a sticker into pixels, for the figures that wear it (render/players/stickers.ts). A drawing
 * made into a picture sees nothing of the page, so its letters and images go into it as data.
 */
import bold from '@soundwave/brand/fonts/bai-jamjuree/bai-jamjuree-latin-700-normal.woff2?url';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { WornSticker } from '@soundwave/core/net/protocol';
import { isDrawn, StickerSheet } from './Sticker';

/** Pixels on a side: a sticker on a figure close up is about this large on a big screen. */
const SIZE = 384;
const KINDS = { m: 'milestone', s: 'song', x: 'secret' } as const;

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error ?? new Error('A file could not be read.'));
    r.readAsDataURL(blob);
  });
const files = new Map<string, Promise<string>>();
/** A file of the game's as data, read once. */
function asData(url: string) {
  let p = files.get(url);
  if (!p) {
    p = fetch(url).then(async (r) => dataUrl(await r.blob()));
    files.set(url, p);
    p.catch(() => files.delete(url));
  }
  return p;
}

/** A cover as small as a sticker shows it. */
async function smallCover(cover: Blob): Promise<string | undefined> {
  try {
    const picture = await createImageBitmap(cover);
    const canvas = document.createElement('canvas');
    const side = Math.min(picture.width, picture.height);
    canvas.width = canvas.height = 280;
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 280, 280);
    picture.close();
    return canvas.toDataURL('image/webp', 0.9);
  } catch {
    // One that cannot be read: the paper shapes made from the title stand in.
    return undefined;
  }
}

/** Draws a sticker as it is worn; null for one this game does not know. `coverOf` finds a song's cover art. */
export async function drawSticker(s: WornSticker, coverOf: (song: string) => Promise<Blob | undefined>): Promise<ImageBitmap | null> {
  const kind = KINDS[s.key[0] as keyof typeof KINDS] as (typeof KINDS)[keyof typeof KINDS] | undefined;
  const id = s.key.slice(2);
  if (!kind || !isDrawn({ kind, id })) return null;
  const cover = kind === 'song' ? await coverOf(id).catch(() => undefined) : undefined;
  // Asked for from an effect, React is still at work: it draws this one after that.
  await new Promise((r) => setTimeout(r));
  const box = document.createElement('div');
  const root = createRoot(box);
  try {
    const small = cover && (await smallCover(cover));
    flushSync(() =>
      root.render(<StickerSheet s={{ kind, id, name: s.name ?? '', artist: s.artist }} finish={s.finish} label={s.label} cover={small} />),
    );
    const svg = box.querySelector('svg')!;
    svg.setAttribute('width', String(SIZE));
    svg.setAttribute('height', String(SIZE));
    await Promise.all(
      [...svg.querySelectorAll('image')].map(async (image) => {
        const href = image.getAttribute('href') ?? '';
        if (href && !href.startsWith('data:')) image.setAttribute('href', await asData(new URL(href, document.baseURI).href));
      }),
    );
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = `@font-face{font-family:"Bai Jamjuree";font-weight:700;src:url("${await asData(bold)}") format("woff2")}`;
    svg.prepend(style);
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.getContext('2d')!.drawImage(image, 0, 0, SIZE, SIZE);
    return await createImageBitmap(canvas, { premultiplyAlpha: 'premultiply' });
  } finally {
    root.unmount();
  }
}
