import { detail, observeDetail } from '../render/players/materials';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Part } from '@soundwave/core/chart/types';
import type { Avatar } from '@soundwave/core/net/protocol';
import type { Studio } from '../render/players/studio';

/**
 * Pictures of players in their own look, for the cards that stand for them (a party's seats, the
 * podium): taken from the stage's figures as they are needed, one at a time, and kept. The band as
 * it comes has pictures of its own (MatchArt).
 */
const KEPT = 80;
const WIDTH = 760;
/** A close-up of one place on them is a small square. */
const CLOSE_WIDTH = 192;
const taken = new Map<string, Promise<string>>();
const ready = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();
let studio: Studio | null = null;
let closing = 0;

const keyOf = (part: Part, look: Avatar, spot?: Shot) =>
  [
    detail.quality,
    detail.shading,
    part,
    spot,
    look.custom,
    look.character,
    look.top,
    look.bottom,
    look.finish,
    JSON.stringify(look.stickers?.[part]),
  ].join('|');

/** What a picture is of: all of them, their face, or one of the places for stickers on them. */
type Shot = number | 'face' | undefined;

/** A character's face for the menus, as the picture a server keeps of it: the caller has it taken by itself. */
export async function facePicture(part: Part, look: Avatar): Promise<Blob> {
  const url = await pictureOf(part, look, 'face');
  return (await fetch(url)).blob();
}

async function take(part: Part, look: Avatar, spot?: Shot): Promise<string> {
  const { Studio, closeFrame, frameFor } = await import('../render/players/studio');
  clearTimeout(closing);
  studio ??= new Studio();
  try {
    const sitting = await studio.seat([{ part, look }]);
    if (look.custom && detail.quality === 'high' && spot !== 'face')
      await Promise.race([sitting.materialsReady(), new Promise((resolve) => setTimeout(resolve, 900))]);
    const [figure] = sitting.figures;
    if (spot === 'face') sitting.draw(Studio.faceFrame(figure), 0, 192);
    else if (spot === undefined) sitting.draw(frameFor(figure), 0, WIDTH);
    else sitting.draw(closeFrame(figure, spot), 0, CLOSE_WIDTH);
    const canvas = studio.canvas;
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.9));
    sitting.done();
    if (!blob) throw new Error('no picture');
    return URL.createObjectURL(blob);
  } finally {
    // A drawing context is held only while there are pictures to take: a browser has few of them.
    closing = window.setTimeout(() => {
      studio?.dispose();
      studio = null;
    }, 4000);
  }
}

function pictureOf(part: Part, look: Avatar, spot?: Shot): Promise<string> {
  const key = keyOf(part, look, spot);
  let p = taken.get(key);
  if (!p) {
    p = queue.then(() => take(part, look, spot));
    queue = p.catch(() => undefined);
    taken.set(key, p);
    p.then(
      (url) => ready.set(key, url),
      () => taken.delete(key),
    );
    if (taken.size > KEPT) {
      const [old, url] = taken.entries().next().value!;
      taken.delete(old);
      ready.delete(old);
      // Whoever still shows it has it decoded; it is let go once nobody can be loading it.
      void url.then((u) => setTimeout(() => URL.revokeObjectURL(u), 10_000)).catch(() => undefined);
    }
  }
  return p;
}

/**
 * The picture of a player in their look, or a close-up of one of their places for a sticker:
 * undefined until it is taken, null where it cannot be.
 */
export function usePlayerPicture(part: Part, look: Avatar | null | undefined, spot?: number): string | null | undefined {
  useSyncExternalStore(observeDetail, () => detail);
  const key = look ? keyOf(part, look, spot) : '';
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!look || ready.has(key)) return;
    let live = true;
    pictureOf(part, look, spot).then(
      (url) => live && setGot({ key, url }),
      () => live && setGot({ key, url: null }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says everything about the part and the look
  }, [key]);
  if (!look) return null;
  return ready.get(key) ?? (got?.key === key ? got.url : undefined);
}
