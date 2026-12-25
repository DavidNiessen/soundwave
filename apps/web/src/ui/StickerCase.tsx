/**
 * The sticker case: every sticker there is to earn, stuck into the lid of a flight case, the ones
 * still to come as dashed outlines. The one pointed at (or focused) stands on the panel beside the
 * case with what its next finish takes; picking it up opens it in the hand (StickerHold.tsx).
 */
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, Shirt } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import {
  allStickers,
  FINISHES,
  GLOW,
  isEarned,
  type Collection,
  type Finish,
  type Sticker as StickerData,
} from '@soundwave/core/game/stickers';
import { playSfx } from '../audio/sfx';
import { keysOf } from '../input/bindings';
import { getInputMode, usesFocus } from '../input/inputMode';
import { focusEl, NAV_EVENT, type Dir } from '../input/menuNav';
import { confirmInput } from '../input/pads';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { Hint, useActions, type Action, type useHints } from './actions';
import { ICON_STROKE } from './icons';
import { Sticker } from './Sticker';

type Kind = keyof Collection;
const KINDS: [Kind, string][] = [
  ['milestones', 'Milestones'],
  ['songs', 'Your songs'],
  ['secrets', 'Secrets'],
];
/** Stickers in the case at once. */
const PAGE = 12;
/** How each place in the case lies: nobody sticks them on straight. */
const TURN = [-9, 6, -5, 8, 5, -7, 4, -4, 7, -6, -8, 5];

/** Where the case was left, for coming back to it. */
let left: { kind: Kind; key?: string } = { kind: 'milestones' };

export const finishName = (f: Finish | -1) => (isEarned(f) ? FINISHES[f] : 'Not earned yet');

/** A finish as a small disc of its metal, with a word or a number. */
export const FinishChip = ({ finish, children }: { finish: Finish; children: string | number }) => (
  <span className="finish-chip" title={FINISHES[finish]}>
    <i data-finish={finish} aria-hidden />
    <span className="sr-only">{typeof children === 'number' ? `${FINISHES[finish]}: ` : ''}</span>
    {children}
  </span>
);

/** The finish a sticker has, over its name. */
export const StickerState = ({ finish }: { finish: Finish | -1 }) =>
  isEarned(finish) ? (
    <FinishChip finish={finish}>{FINISHES[finish]}</FinishChip>
  ) : (
    <span className="sticker-not">{finishName(finish)}</span>
  );

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

interface Props {
  collection: Collection;
  songs: ReadonlyMap<string, SongMeta>;
  hints: ReturnType<typeof useHints>;
  /** Actions of the page around it. */
  actions: Action[];
  onPick(list: StickerData[], index: number): void;
  onWear(): void;
  /** Opens what the stickers are counted from: totals, streaks and every song finished. */
  onRecord(): void;
}

export function StickerCase({ collection, songs, hints, actions, onPick, onWear, onRecord }: Props) {
  const [kind, setKind] = useState<Kind>(left.kind);
  const list = collection[kind];
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      list.findIndex((s) => s.key === left.key),
    ),
  );
  const at = Math.min(index, list.length - 1);
  const s = list[at] as StickerData | undefined;
  const pages = Math.ceil(list.length / PAGE);
  const page = Math.floor(Math.max(0, at) / PAGE);
  useEffect(() => {
    left = { kind, key: s?.key };
  }, [kind, s?.key]);

  const counts = useMemo(() => {
    const out = [0, 0, 0, 0, 0];
    for (const x of allStickers(collection)) if (x.finish >= 0) out[x.finish]++;
    return out;
  }, [collection]);

  const show = (k: Kind) => {
    setKind(k);
    setIndex(0);
  };
  const grid = useRef<HTMLDivElement>(null);
  /** The stickers changed under the focus: it goes along to the one that is chosen now. */
  const follow = useRef(false);
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    if (!usesFocus(getInputMode())) return;
    const el = grid.current?.querySelector<HTMLElement>('[data-autofocus]');
    if (el) focusEl(el, false);
  }, [kind, page]);
  const turnPage = (d: -1 | 1, place = at % PAGE) => {
    const to = page + d;
    if (to < 0 || to >= pages) return false;
    playSfx('tab');
    menuPulse(d < 0 ? 'tab-left' : 'tab-right');
    follow.current = true;
    // The same place on the other page, or its last sticker.
    setIndex(Math.min(list.length - 1, to * PAGE + place));
    return true;
  };
  const turnRef = useRef(turnPage);
  turnRef.current = turnPage;
  // Left and right run on over the edge of a page onto the next one.
  useEffect(() => {
    const el = grid.current!;
    const move = (e: Event) => {
      const { dir } = (e as CustomEvent<{ dir: Dir }>).detail;
      if (dir !== 'left' && dir !== 'right') return;
      const all = Array.from(el.children) as HTMLElement[];
      const n = all.indexOf((e.target as HTMLElement).closest<HTMLElement>('.sticker-place')!);
      if (n < 0) return;
      const wide = all.filter((x) => x.offsetTop === all[0].offsetTop).length;
      const row = Math.floor(n / wide) * wide;
      const last = Math.min(row + wide, all.length) - 1;
      if (dir === 'right' ? n === last && turnRef.current(1, row) : n === row && turnRef.current(-1, row + wide - 1)) e.preventDefault();
    };
    el.addEventListener(NAV_EVENT, move);
    return () => el.removeEventListener(NAV_EVENT, move);
  }, []);
  const several = pages > 1;
  useActions([
    ...actions,
    { id: 'sticker-wear', label: 'Wear your stickers', icon: Shirt, ...keysOf('stickers.wear'), bar: false, run: onWear },
    { id: 'sticker-record', label: 'Your record', icon: ChartNoAxesColumn, ...keysOf('stickers.record'), bar: false, run: onRecord },
    {
      id: 'sticker-kind',
      label: 'Other stickers',
      icon: ChevronRight,
      ...keysOf('stickers.kind'),
      bar: false,
      run: () => {
        playSfx('tab');
        follow.current = true;
        show(KINDS[(KINDS.findIndex(([k]) => k === kind) + 1) % KINDS.length][0]);
      },
    },
    {
      id: 'sticker-prev',
      label: 'Previous page',
      icon: ChevronLeft,
      ...keysOf('stickers.prev'),
      bar: false,
      disabled: !several,
      run: () => turnPage(-1),
    },
    {
      id: 'sticker-next',
      label: 'Next page',
      icon: ChevronRight,
      ...keysOf('stickers.next'),
      bar: false,
      disabled: !several,
      run: () => turnPage(1),
    },
  ]);

  const lid = useRef<HTMLDivElement>(null);
  /** The light over the case follows the pointer. */
  const shine = (e: PointerEvent) => {
    const r = lid.current!.getBoundingClientRect();
    lid.current!.style.setProperty('--x', ((e.clientX - r.left) / r.width).toFixed(3));
    lid.current!.style.setProperty('--y', ((e.clientY - r.top) / r.height).toFixed(3));
  };
  const cover = (x: StickerData) => (x.kind === 'song' ? songs.get(x.id)?.cover : undefined);

  return (
    <div className="sticker-page">
      <div className="sticker-bar">
        <div className="tab-row sticker-kinds" role="group" aria-label="Which stickers" data-nav-group="sticker-kinds">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`tab ${k === kind ? 'on' : ''}`}
              aria-pressed={k === kind}
              data-sfx="tab"
              onClick={() => show(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <Hint {...keysOf('stickers.kind')} {...hints} />
        <div className="sticker-counts" aria-label="Stickers earned">
          {counts.map((n, f) => (
            <FinishChip key={f} finish={f as Finish}>
              {n}
            </FinishChip>
          ))}
        </div>
        <button type="button" className="btn small" data-action="sticker-wear" data-sfx="sticker-lift" onClick={onWear}>
          <Shirt strokeWidth={ICON_STROKE} aria-hidden />
          Wear them
          <Hint {...keysOf('stickers.wear')} {...hints} />
        </button>
        <button type="button" className="btn small" data-action="sticker-record" onClick={onRecord}>
          <ChartNoAxesColumn strokeWidth={ICON_STROKE} aria-hidden />
          Your record
          <Hint {...keysOf('stickers.record')} {...hints} />
        </button>
      </div>
      <div className="sticker-room">
        <div className={`sticker-lid ${kind}`} ref={lid} onPointerMove={shine}>
          <span className="sticker-corners" aria-hidden />
          {!s && <p className="sticker-none">Every song you add is one more sticker to earn.</p>}
          <div className="sticker-grid" data-nav-group="stickers" ref={grid}>
            {list.slice(page * PAGE, (page + 1) * PAGE).map((x, i) => {
              const n = page * PAGE + i;
              return (
                <button
                  key={i}
                  type="button"
                  className={`sticker-place ${n === at ? 'on' : ''}`}
                  style={{ '--turn': `${TURN[i]}deg` } as CSSProperties}
                  data-ring="none"
                  data-sfx="sticker-lift"
                  data-autofocus={n === at ? '' : undefined}
                  aria-label={`${x.name}, ${finishName(x.finish)}`}
                  onFocus={() => setIndex(n)}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setIndex(n)}
                  onClick={() => onPick(list, n)}
                >
                  <Sticker sticker={x} cover={cover(x)} />
                </button>
              );
            })}
          </div>
          {several && (
            <div className="sticker-pages">
              <button
                type="button"
                className="btn small"
                data-action="sticker-prev"
                data-sfx="none"
                data-nav-skip
                disabled={page === 0}
                onClick={() => turnPage(-1)}
              >
                <ChevronLeft strokeWidth={ICON_STROKE} aria-hidden />
                <Hint {...keysOf('stickers.prev')} {...hints} />
                <span className="sr-only">Previous page</span>
              </button>
              <span className="num">
                {page + 1} of {pages}
              </span>
              <button
                type="button"
                className="btn small"
                data-action="sticker-next"
                data-sfx="none"
                data-nav-skip
                disabled={page === pages - 1}
                onClick={() => turnPage(1)}
              >
                <span className="sr-only">Next page</span>
                <Hint {...keysOf('stickers.next')} {...hints} />
                <ChevronRight strokeWidth={ICON_STROKE} aria-hidden />
              </button>
            </div>
          )}
        </div>
        {s && <Panel s={s} cover={cover(s)} hints={hints} onPick={() => onPick(list, at)} />}
      </div>
    </div>
  );
}

/** The sticker pointed at, beside the case: how far it is, and what its next finish takes. */
function Panel({ s, cover, hints, onPick }: { s: StickerData; cover?: Blob; hints: Props['hints']; onPick(): void }) {
  const next = s.next;
  return (
    <section className="pane light sticker-panel" aria-label={s.name}>
      <div className="sticker-large">
        <Sticker sticker={s} cover={cover} />
      </div>
      <StickerState finish={s.finish} />
      <h2 className="pane-title">{s.name}</h2>
      {next ? (
        <>
          <p>
            {next.finish === s.finish ? 'Next: ' : `For ${lower(FINISHES[next.finish])}: `}
            {lower(next.goal)}
          </p>
          <span className="meter thick" aria-hidden>
            <span style={{ width: `${next.share * 100}%` }} />
          </span>
          <p className="sticker-far num">{next.words}</p>
        </>
      ) : (
        <p>
          {s.finish === GLOW
            ? `${s.got}.`
            : s.kind === 'secret'
              ? 'Nobody tells you how. Keep playing, in every way there is.'
              : 'As far as it goes. Nothing shines more than this.'}
        </p>
      )}
      <div className="sticker-foot">
        {s.finishes.length > 0 && (
          <ul className="sticker-four">
            {s.finishes.map((f) => (
              <li key={f.finish} className={f.finish === s.finish ? 'at' : f.finish > s.finish ? 'ahead' : ''}>
                <Sticker sticker={s} finish={f.finish} label={f.label} cover={cover} />
                {FINISHES[f.finish]}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn primary wide" data-sfx="sticker-lift" onClick={onPick}>
          Pick it up
          {usesFocus(hints.mode) && <Hint kbd="Enter" pad={confirmInput(hints.style)} {...hints} />}
        </button>
      </div>
    </section>
  );
}
