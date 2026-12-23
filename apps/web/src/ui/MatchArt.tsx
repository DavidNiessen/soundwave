/**
 * The art the menus are made of: the band as cut-out figures (rendered from the stage's own band),
 * the grooves of a record behind them, a song as a card in its cover's colours, and the hexagon that
 * holds a best accuracy.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Part } from '@soundwave/core/chart/types';
import type { SongMeta } from '../storage/db';
import band from '@soundwave/brand/band/band.webp';
import bass from '@soundwave/brand/band/bass.webp';
import drums from '@soundwave/brand/band/drums.webp';
import duo from '@soundwave/brand/band/duo.webp';
import lead from '@soundwave/brand/band/lead.webp';
import vocals from '@soundwave/brand/band/vocals.webp';
import { Cover } from './Cover';
import { coverArt } from './coverArt';
import { useLiveFigure } from './liveFigures';
import { posterTitle } from './posterTitle';

export type Who = Part | 'duo' | 'band';
const FIGURE: Record<Who, string> = { vocals, lead, bass, drums, duo, band };

/**
 * A band member (or two, or all of them), cut out and playing: decoration, so it says nothing to a
 * screen reader. `still` keeps it from moving; one recoloured by a filter never does, as the filter
 * would run again for every frame.
 */
export function Figure({ who, className = '', filter, still = false }: { who: Who; className?: string; filter?: string; still?: boolean }) {
  const ref = useRef<HTMLImageElement>(null);
  const src = useLiveFigure(who, FIGURE[who], ref, !still && !filter);
  return (
    <img
      ref={ref}
      className={`figure ${className}`}
      data-who={who}
      src={src}
      alt=""
      draggable={false}
      style={filter ? { filter } : undefined}
    />
  );
}

/** The rings of a record: radius, stroke and whether the groove is broken. */
const RINGS: [number, number, string?][] = [
  [196, 1],
  [184, 3, '570 166'],
  [176, 1],
  [164, 1, '230 49'],
  [150, 5],
  [142, 1, '440 128'],
  [128, 1],
  [112, 3, '157 34'],
  [104, 1],
  [88, 1, '273 79'],
  [70, 6],
  [62, 1, '87 19'],
  [40, 2],
];

/** The grooves of a record, drawn very large behind the art. It turns where its card is lit. */
export function Grooves() {
  return (
    <span className="grooves" aria-hidden>
      <svg viewBox="0 0 400 400" fill="none" stroke="currentColor">
        {RINGS.map(([r, w, dash], i) => (
          <circle key={r} cx="200" cy="200" r={r} strokeWidth={w} strokeDasharray={dash} transform={`rotate(${i * 47} 200 200)`} />
        ))}
      </svg>
    </span>
  );
}

/** A best accuracy in its hexagon, or "New" for a song not played yet. */
export function Hex({ value, label }: { value: number | undefined; label?: string }) {
  return (
    <span className={`hex ${value === undefined ? 'new' : ''}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label}>
      {value === undefined ? 'New' : Math.round(value * 100)}
    </span>
  );
}

/** A cover's colours: a strong one and a light one of the same hue. */
export type Tint = readonly [string, string];
const tint = (h: number, s: number): Tint => [`hsl(${h} ${s}% 56%)`, `hsl(${h} ${Math.round(s * 0.95)}% 85%)`];
const found = new WeakMap<Blob, Promise<Tint>>();
/** One cover is read at a time, so a big library scrolling past never decodes dozens at once. */
let queue: Promise<unknown> = Promise.resolve();

/** The hue most of a cover's colour is in, weighed by how strong the colour is. */
async function readTint(blob: Blob): Promise<Tint> {
  const n = 16;
  const bmp = await createImageBitmap(blob, { resizeWidth: n, resizeHeight: n, resizeQuality: 'medium' });
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx.getImageData(0, 0, n, n).data;
  const bins = new Float32Array(24);
  let strong = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (d < 0.08) continue;
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    bins[Math.floor(h * 4) % 24] += d;
    strong += d;
  }
  // A cover in black, white and greys stays grey.
  if (strong / (n * n) < 0.05) return tint(262, 12);
  let best = 0;
  bins.forEach((v, i) => v > bins[best] && (best = i));
  return tint(best * 15 + 7, 74);
}

/** The colours of a song's cover, once they are read (null until then). `on` holds it off until the card is near. */
export function useTint(song: { cover?: Blob; title: string } | undefined, on = true): Tint | null {
  const blob = song?.cover;
  const [state, setState] = useState<{ blob?: Blob; tint: Tint } | null>(null);
  useEffect(() => {
    if (!blob || !on) return;
    let live = true;
    let p = found.get(blob);
    if (!p) {
      p = queue.then(() => readTint(blob)).catch(() => tint(262, 40));
      queue = p;
      found.set(blob, p);
    }
    void p.then((t) => live && setState({ blob, tint: t }));
    return () => {
      live = false;
    };
  }, [blob, on]);
  if (!song) return null;
  if (!blob) return tint(coverArt(song.title).hue, 72);
  return state?.blob === blob ? state.tint : null;
}
export const tintStyle = (t: Tint | null): CSSProperties => (t ? { ['--t1' as string]: t[0], ['--t2' as string]: t[1] } : {});

/** Whether an element has come near the screen (it stays true). */
export function useNear<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver !== 'function') return setNear(true);
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setNear(true), io.disconnect()), {
      rootMargin: '300px',
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return [ref, near] as const;
}

/** A song as a small card in its cover's colours. */
export function SongCard({
  song,
  accuracy,
  className = '',
  style,
  children,
}: {
  song: SongMeta;
  /** Its best accuracy; null leaves the hexagon off. */
  accuracy?: number | null;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const t = useTint(song);
  return (
    <span className={`song-card ${className}`} style={{ ...tintStyle(t), ...style }}>
      <Cover blob={song.cover} title={song.title} />
      {accuracy !== null && <Hex value={accuracy} />}
      <span className="song-card-title">{posterTitle(song.title, song.artist)}</span>
      {children}
    </span>
  );
}

/** The bright full-screen ground of the results: a song's colours, or the game's violet. */
export function SceneGround({ song }: { song?: { cover?: Blob; title: string } }) {
  const t = useTint(song);
  return (
    <div className="scene-ground" style={tintStyle(t)} aria-hidden>
      <Grooves />
    </div>
  );
}

/** A list with nothing in it yet: a band member on a pale card, and what fills it. */
export function EmptyPoster({ who, title, children }: { who: Who; title: string; children: ReactNode }) {
  return (
    <div className="tile poster empty-poster">
      <Grooves />
      <Figure who={who} />
      <div className="tile-text">
        <h2 className="tile-title">{title}</h2>
        <div className="tile-cap">{children}</div>
      </div>
    </div>
  );
}
