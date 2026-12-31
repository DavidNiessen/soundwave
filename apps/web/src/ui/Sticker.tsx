/**
 * One sticker: its drawing on a white, silver, gold or holographic ground, and over it the foil,
 * cut to the sticker's own outline. The light on the foil comes from two CSS variables, `--x` and
 * `--y` (0 to 1), set by whatever the sticker lies in as that is tilted (StickerHold.tsx) or
 * pointed at (StickerCase.tsx).
 */
import { memo, type CSSProperties } from 'react';
import type { FamilyId } from '@soundwave/core/game/progress';
import { GLOW, isEarned, type Finish, type SecretId, type Sticker as StickerData } from '@soundwave/core/game/stickers';
import { PaperCover } from './Cover';
import { posterTitle } from './posterTitle';
import { MILESTONE_ART, SECRET_ART, SLEEVE, Word, type Art } from './stickerArt';
import { useObjectUrl } from './useObjectUrl';

const artOf = (s: Pick<StickerData, 'kind' | 'id'>): Art | null =>
  s.kind === 'milestone' ? MILESTONE_ART[s.id as FamilyId] : s.kind === 'secret' ? SECRET_ART[s.id as SecretId] : null;
/** Whether this game has a drawing for it: a newer one may know more stickers. */
export const isDrawn = (s: Pick<StickerData, 'kind' | 'id'>) => s.kind === 'song' || !!artOf(s);
/** The outline a sticker is cut along. A secret that is not found keeps its shape to itself. */
export const outlineOf = (s: StickerData) => (s.kind === 'secret' && s.finish < 0 ? SLEEVE : (artOf(s)?.d ?? SLEEVE));

/** The white (or metal) edge around the drawing, on the 200 by 200 sheet. */
const EDGE = 24;
const BOX = '-8 -8 216 216';
const masks = new Map<string, string>();
function maskOf(d: string) {
  let m = masks.get(d);
  if (!m) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BOX}"><path d="${d}" stroke="#000" stroke-width="${EDGE}" stroke-linejoin="round"/></svg>`;
    masks.set(d, (m = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`));
  }
  return m;
}

/** Each sticker catches the light a little apart from its neighbours. */
function shift(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 997;
  return (h / 997) * 0.5 - 0.25;
}

/** The metals the finishes are printed on. */
const Metals = () => (
  <defs>
    {(
      [
        ['ground-1', '#e9edf3', '#a7b0bf', '#dfe4ec', '#8b95a6', '#c8cfda'],
        ['ground-2', '#ffe88c', '#eeb01c', '#ffdf6b', '#d18f08', '#ffd447'],
        ['ground-3', '#9aa2b2', '#8f97a8', '#858d9e', '#939bac', '#a1a9b9'],
        ['edge-1', '#fff', '#b6bfcc', '#fff', '#c4ccd8', '#9ba5b5'],
        ['edge-2', '#fff3bd', '#f2b929', '#fff0ab', '#eab33a', '#dc9c12'],
        ['edge-3', '#c3c9d5', '#bdc4d0', '#b6bdcb', '#b0b7c6', '#a9b1c1'],
      ] as const
    ).map(([id, ...stops]) => (
      <linearGradient key={id} id={`sticker-${id}`} x1="0" y1="0" x2="1" y2="1">
        {stops.map((color, i) => (
          <stop key={i} offset={[0, 0.3, 0.52, 0.76, 1][i]} stopColor={color} />
        ))}
      </linearGradient>
    ))}
  </defs>
);
/** Once on the page, for every sticker on it. */
export const StickerInks = () => (
  <svg className="sticker-inks" aria-hidden>
    <Metals />
  </svg>
);

const cut = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const titleOf = (s: Drawable) => cut(posterTitle(s.name, s.artist ?? ''), 22);

/** What of a sticker is drawn. */
type Drawable = Pick<StickerData, 'kind' | 'id' | 'name' | 'artist'>;

/** An earned sticker's drawing without its foil: `cover` is the address of a song's cover art. */
function Drawing({ s, finish, label, cover }: { s: Drawable; finish: Finish; label: string; cover?: string }) {
  const art = artOf(s);
  const d = art?.d ?? SLEEVE;
  const metal = finish > 0 && finish < GLOW;
  const ground = finish === GLOW ? '#d6f7c4' : metal ? `url(#sticker-ground-${finish})` : (art?.ground ?? '#fff');
  const edge = finish === GLOW ? '#f2ffe9' : metal ? `url(#sticker-edge-${finish})` : '#fff';
  const title = titleOf(s);
  return (
    <>
      <path className="glows" d={d} fill={edge} stroke={edge} strokeWidth={EDGE} strokeLinejoin="round" />
      <path className="glows" d={d} fill={ground} stroke="#0b0a0f" strokeWidth={5} strokeLinejoin="round" />
      {s.kind === 'song' ? (
        <>
          {cover ? (
            <image href={cover} x={26} y={24} width={148} height={134} preserveAspectRatio="xMidYMid slice" />
          ) : (
            <PaperCover title={s.name} x={26} y={24} width={148} height={134} />
          )}
          <rect x={26} y={24} width={148} height={134} rx={4} fill="none" stroke="#0b0a0f" strokeWidth={4} />
          <Word x={100} y={178} size={Math.min(20, 270 / title.length)}>
            {title.toUpperCase()}
          </Word>
        </>
      ) : (
        art?.draw(label)
      )}
    </>
  );
}

/** An earned sticker as a picture of its own, with everything it is drawn with: see stickerPicture.tsx. */
export const StickerSheet = (props: { s: Drawable; finish: Finish; label: string; cover?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox={BOX} fontFamily="Bai Jamjuree">
    <Metals />
    <Drawing {...props} />
  </svg>
);

interface Props {
  sticker: StickerData;
  /** Another finish than the one it has, to look at. */
  finish?: Finish | -1;
  label?: string;
  /** Darkened: a finish that is not earned yet. */
  dim?: boolean;
  /** A song's cover art. */
  cover?: Blob;
}

export const Sticker = memo(function Sticker({ sticker: s, finish = s.finish, label = s.label, dim, cover }: Props) {
  const url = useObjectUrl(cover);
  const d = outlineOf(s);
  const song = s.kind === 'song';
  const title = song ? titleOf(s) : '';
  const metal = finish > 0 && finish < GLOW;
  return (
    <span
      className={`sticker ${finish < 0 ? 'blank' : `f${finish}`}`}
      style={{ '--mask': maskOf(d), '--shift': shift(s.key).toFixed(2) } as CSSProperties}
      aria-hidden
    >
      <svg viewBox={BOX}>
        {/* The mark of the one that is chosen: its own shape, larger, with a dark line between (styles.css). */}
        {finish >= 0 && (
          <g className="sticker-ring">
            <path d={d} />
            <path d={d} />
          </g>
        )}
        {!isEarned(finish) ? (
          <>
            <path className="sticker-slot" d={d} />
            {s.kind === 'secret' ? (
              <Word x={100} y={128} size={82} fill="#e9e2ff">
                ?
              </Word>
            ) : song ? (
              <>
                <Word x={100} y={98} size={Math.min(20, 270 / title.length)} fill="#e9e2ff">
                  {title}
                </Word>
                <Word x={100} y={122} size={15} fill="#cfc2f7">
                  {s.next?.words ?? ''}
                </Word>
              </>
            ) : (
              <Word x={100} y={108} size={26} fill="#e9e2ff">
                Not yet
              </Word>
            )}
          </>
        ) : (
          <Drawing s={s} finish={finish} label={label} cover={url} />
        )}
      </svg>
      {metal && (
        <>
          <i className="sticker-foil" />
          <i className="sticker-glare" />
        </>
      )}
      {dim && <i className="sticker-dim" />}
    </span>
  );
});
