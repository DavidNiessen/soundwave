/**
 * Wearing stickers: the player's own band member up close, playing, and the stickers they have to
 * stick on them and their instrument. The sticker goes onto the figure itself (render/players), so
 * what is seen here is what is on stage. Each part has places of its own.
 */
import { RotateCcw, RotateCw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import { allStickers, isEarned, wornFrom, type Collection, type Sticker as StickerData } from '@soundwave/core/game/stickers';
import type { Avatar, StuckOn, StuckStickers } from '@soundwave/core/net/protocol';
import { playSfx } from '../audio/sfx';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { TAB_EVENT } from '../input/menuNav';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { dressed } from '../storage/worn';
import { Hint, useHints } from './actions';
import { AvatarStand } from './AvatarPortrait';
import { Dialog } from './Dialog';
import { PART_ICON, PART_LABEL } from './icons';
import { Grooves } from './MatchArt';
import { Seg } from './Seg';
import { Sticker } from './Sticker';
import { finishName } from './StickerCase';
import type { Checked } from './StickerHold';

/** What the places are at each part, in the order of tools/stage/players/find_spots.mjs. */
const SPOTS: Record<Part, readonly string[]> = {
  vocals: ['Chest', 'Left arm', 'Right arm', 'Leg'],
  lead: ['Guitar, high', 'Guitar, low', 'Top', 'Leg'],
  bass: ['Bass, high', 'Bass, low', 'Top', 'Leg'],
  drums: ['Kick drum', 'Tom', 'Floor tom', 'Top'],
};
/** One press turns a sticker by this much, degrees. */
const TURN = 15;

interface Props {
  collection: Collection;
  songs: ReadonlyMap<string, SongMeta>;
  settings: Settings;
  /** The part to dress first. */
  part: Part;
  /** The player's look without stickers. */
  look: Avatar | null;
  stuck: StuckStickers;
  checked: Checked | null;
  /** A sticker to put on right away: it was in the hand. */
  first?: StickerData;
  onChange(stuck: StuckStickers): void;
  onClose(): void;
}

export function WearScreen({ collection, songs, settings, part: startPart, look, stuck, checked, first, onChange, onClose }: Props) {
  const hints = useHints(settings);
  const [part, setPart] = useState(startPart);
  const on = useMemo(() => stuck[part] ?? [], [stuck, part]);
  const [spot, setSpot] = useState(() => {
    const has = (n: number) => on.some((s) => s.spot === n);
    const its = first && on.find((s) => s.key === first.key);
    return its
      ? its.spot
      : first
        ? Math.max(
            0,
            [0, 1, 2, 3].findIndex((n) => !has(n)),
          )
        : 0;
  });
  const mine = useMemo(() => allStickers(collection).filter((s) => isEarned(s.finish)), [collection]);
  const here = on.find((s) => s.spot === spot);
  const worn = here && mine.find((s) => s.key === here.key);
  const avatar = useMemo(() => dressed(look, wornFrom(stuck, collection)), [look, stuck, collection]);

  const save = (list: StuckOn[]) => onChange({ ...stuck, [part]: list });
  const stick = (s: StickerData) => {
    // Pressed again it comes off. A sticker is on one place at a time.
    if (here?.key === s.key) return save(on.filter((x) => x !== here));
    playSfx('launch');
    menuPulse('select');
    save([...on.filter((x) => x.spot !== spot && x.key !== s.key), { spot, key: s.key }]);
  };
  const turn = (d: -1 | 1) => {
    if (!here) return;
    playSfx('move');
    save(on.map((x) => (x === here ? { ...x, turn: ((x.turn ?? 0) + d * TURN + 360) % 360 } : x)));
  };
  const takeOff = () => here && save(on.filter((x) => x !== here));
  const nextPart = () => setPart(PARTS[(PARTS.indexOf(part) + 1) % PARTS.length]);

  const firstRef = useRef(first);
  const stickRef = useRef(stick);
  stickRef.current = stick;
  useEffect(() => {
    const s = firstRef.current;
    firstRef.current = undefined;
    if (s && isEarned(s.finish) && here?.key !== s.key) stickRef.current(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the sticker it was opened with
  }, []);

  /** The menus' tab keys and shoulder buttons go from place to place. */
  useEffect(() => {
    const onTab = (e: Event) => {
      playSfx('tab');
      setSpot((n) => (n + (e as CustomEvent<number>).detail + 4) % 4);
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  /** A drag turns the figure; another place is seen from the front again. */
  const turned = useRef(0);
  const drag = useRef<{ x: number; from: number } | null>(null);
  useEffect(() => void (turned.current = 0), [spot, part]);
  const closeup = useMemo(() => ({ spot, turned }), [spot]);

  /** What the others see of it. */
  const others = useMemo(() => {
    if (!checked || !on.length) return null;
    const seen = wornFrom({ [part]: on }, checked.collection)?.[part]?.length ?? 0;
    if (seen === on.length) return `Everyone on ${checked.server} sees them.`;
    const left = on.length - seen;
    return `${checked.server} has not counted ${left === 1 ? 'one of these' : `${left} of these`} yet: others see ${seen === 0 ? 'none of them' : seen === 1 ? 'one' : seen} until it has.`;
  }, [checked, on, part]);

  return (
    <Dialog
      title="Wear your stickers"
      variant="page"
      className="bright look-page wear-page"
      hints={hints}
      backText="Back"
      onClose={onClose}
      actions={[
        { id: 'wear-part', label: 'Next part', icon: PART_ICON[part], ...keysOf('wear.part'), bar: false, run: nextPart },
        { id: 'wear-left', label: 'Turn left', icon: RotateCcw, ...keysOf('wear.left'), bar: false, disabled: !here, run: () => turn(-1) },
        { id: 'wear-right', label: 'Turn right', icon: RotateCw, ...keysOf('wear.right'), bar: false, disabled: !here, run: () => turn(1) },
        { id: 'wear-off', label: 'Take it off', icon: X, ...keysOf('wear.off'), bar: false, disabled: !here, run: takeOff },
      ]}
    >
      <div className="song-scene" aria-hidden>
        <Grooves />
      </div>
      <div
        className="wear-figure"
        aria-hidden
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, from: turned.current };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) turned.current = drag.current.from + (e.clientX - drag.current.x) * 0.008;
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <AvatarStand part={part} avatar={avatar} closeup={closeup} />
      </div>
      <section className="look-words wear-words">
        <h2 className="look-title">Wear them</h2>
        <h3 className="look-label">
          At
          <Hint {...keysOf('wear.part')} {...hints} />
        </h3>
        <Seg label="Part to dress" value={part} options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p] }))} onPick={setPart} />
        <h3 className="look-label">
          Where
          <Hint {...keysOf('menus.tabPrev')} {...hints} />
          <Hint {...keysOf('menus.tabNext')} {...hints} />
        </h3>
        <div className="wear-spots" role="radiogroup" aria-label="Where" data-nav-group="wear-spots">
          {SPOTS[part].map((name, n) => {
            const it = on.find((s) => s.spot === n);
            const s = it && mine.find((x) => x.key === it.key);
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={n === spot}
                aria-label={`${name}: ${s ? s.name : 'nothing on it'}`}
                className={n === spot ? 'on' : ''}
                data-sfx="tab"
                onClick={() => setSpot(n)}
              >
                <span className="wear-thumb">
                  {s && <Sticker sticker={s} cover={s.kind === 'song' ? songs.get(s.id)?.cover : undefined} />}
                </span>
                {name}
              </button>
            );
          })}
        </div>
        <h3 className="look-label">
          <span aria-live="polite">{worn ? worn.name : 'Pick a sticker'}</span>
        </h3>
        {mine.length ? (
          <div className="wear-tray" data-nav-group="wear-tray" role="group" aria-label={`Stickers for: ${SPOTS[part][spot]}`}>
            {mine.map((s) => (
              <button
                key={s.key}
                type="button"
                className={s.key === here?.key ? 'on' : ''}
                aria-pressed={s.key === here?.key}
                aria-label={`${s.name}, ${finishName(s.finish)}`}
                title={s.name}
                data-ring="none"
                data-autofocus={s.key === (here?.key ?? mine[0].key) ? '' : undefined}
                onClick={() => stick(s)}
              >
                <Sticker sticker={s} cover={s.kind === 'song' ? songs.get(s.id)?.cover : undefined} />
              </button>
            ))}
          </div>
        ) : (
          <p className="look-note">You have no stickers yet. Finish a song, and your first one is here.</p>
        )}
        <div className="wear-acts">
          <button type="button" className="btn" data-action="wear-left" data-sfx="none" disabled={!here} onClick={() => turn(-1)}>
            Turn left
            <Hint {...keysOf('wear.left')} {...hints} />
          </button>
          <button type="button" className="btn" data-action="wear-right" data-sfx="none" disabled={!here} onClick={() => turn(1)}>
            Turn right
            <Hint {...keysOf('wear.right')} {...hints} />
          </button>
          <button type="button" className="btn" data-action="wear-off" disabled={!here} onClick={takeOff}>
            Take it off
            <Hint {...keysOf('wear.off')} {...hints} />
          </button>
        </div>
        <p className="look-note" role="status">
          {others}
        </p>
      </section>
    </Dialog>
  );
}
