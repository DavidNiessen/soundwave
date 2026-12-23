/**
 * Where the player was in a long list of songs: how far it was scrolled, the song they were on and
 * what they searched for. The editor, a song and the lobby each take the whole screen, so the list is
 * built anew on the way back; it then opens as it was left, not at its top.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

export interface ListPlace {
  /** The song the player was on. */
  id: string | null;
  query: string;
  /** The song the scrolling is measured from, and how far below the list's top edge it stood, px. */
  anchor: string | null;
  offset: number;
}

const places = new Map<string, ListPlace>();

/** Forgets a list's place: the player left it for good, and it starts at its top next time. */
export const forgetPlace = (list: string) => places.delete(list);

const songs = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('[data-preview]')];

/** The place a list was left at (as it was when this screen opened), or null. */
export function useLeftPlace(list: string): ListPlace | null {
  return useState(() => places.get(list) ?? null)[0];
}

/** Opens the list where it was left, and notes where it is left now. */
export function useListPlace(list: string, scroller: RefObject<HTMLElement | null>, now: { id: string | null; query: string }) {
  const latest = useRef(now);
  latest.current = now;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const left = places.get(list);
    const restore = () => {
      const at = left && songs(el).find((x) => x.dataset.preview === left.anchor);
      if (at) el.scrollTop += at.getBoundingClientRect().top - el.getBoundingClientRect().top - left.offset;
    };
    restore();
    // Cards off the screen are only as high as they are guessed to be until they are drawn, which
    // takes a frame or two, so the song is put right again over the first few.
    let frames = 5;
    let raf = 0;
    const settle = () => {
      restore();
      if (--frames > 0) raf = requestAnimationFrame(settle);
    };
    if (left) raf = requestAnimationFrame(settle);
    return () => {
      cancelAnimationFrame(raf);
      const box = el.getBoundingClientRect();
      const rows = songs(el);
      const inView = (x: HTMLElement) => {
        const r = x.getBoundingClientRect();
        return r.bottom > box.top && r.top < box.bottom;
      };
      // From the song the player was on where it shows, else (scrolled away from it) the first that does.
      const mine = rows.find((x) => x.dataset.preview === latest.current.id);
      const anchor = mine && inView(mine) ? mine : rows.find(inView);
      places.set(list, {
        ...latest.current,
        anchor: anchor?.dataset.preview ?? null,
        offset: anchor ? anchor.getBoundingClientRect().top - box.top : 0,
      });
    };
  }, [list, scroller]);
}
