import { useEffect, useState, type RefObject } from 'react';
import band from '@soundwave/brand/band/live/band.webp';
import bass from '@soundwave/brand/band/live/bass.webp';
import drums from '@soundwave/brand/band/live/drums.webp';
import duo from '@soundwave/brand/band/live/duo.webp';
import lead from '@soundwave/brand/band/live/lead.webp';
import vocals from '@soundwave/brand/band/live/vocals.webp';
import type { Who } from './MatchArt';

/**
 * The band's cut-outs playing: loops of a few seconds, rendered from the stage's own band with the
 * same camera and light as the still pictures. Each begins in the still's pose, so a figure starts
 * to move where it stood.
 */
const LIVE: Record<Who, string> = { vocals, lead, bass, drums, duo, band };
/** Loops that have loaded: a figure shown again moves from the start. */
const loaded = new Set<Who>();

/** Machines with little memory, and players who asked for calm motion, keep the still pictures. */
const wanted = () => {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  return document.documentElement.dataset.motion !== 'reduced' && !(memory !== undefined && memory < 4);
};

/**
 * The picture for a figure: `still` until its loop has loaded, then the loop. It is fetched once the
 * figure is on screen and the page has settled, so it never holds up a screen coming in.
 */
export function useLiveFigure(who: Who, still: string, ref: RefObject<HTMLImageElement | null>, on: boolean): string {
  const [live, setLive] = useState<Who | null>(() => (on && loaded.has(who) && wanted() ? who : null));
  useEffect(() => {
    if (!on || !wanted()) return setLive(null);
    if (loaded.has(who)) return setLive(who);
    let gone = false;
    let timer = 0;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      timer = window.setTimeout(() => {
        const img = new Image();
        img.src = LIVE[who];
        img.decode().then(
          () => {
            loaded.add(who);
            if (!gone) setLive(who);
          },
          () => undefined, // The still stays.
        );
      }, 500);
    });
    if (ref.current) seen.observe(ref.current);
    return () => {
      gone = true;
      seen.disconnect();
      clearTimeout(timer);
    };
  }, [who, on, ref]);
  return live === who ? LIVE[who] : still;
}
