/**
 * Wearing stickers: the player's own band member up close, playing, and the stickers they have to
 * stick on them and their instrument. The sticker goes onto the figure itself (render/players), so
 * what is seen here is what is on stage. Each part has places of its own.
 */
import { RefreshCw, RotateCcw, RotateCw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import { allStickers, isEarned, wornFrom, type Collection, type Sticker as StickerData } from '@soundwave/core/game/stickers';
import type { Avatar, StuckOn, StuckStickers } from '@soundwave/core/net/protocol';
import { playSfx } from '../audio/sfx';
import type { Settings } from '../game/settings';
import { bound, keysOf, pressed } from '../input/bindings';
import { getInputMode, isTextField, usesFocus } from '../input/inputMode';
import { focusEl, TAB_EVENT } from '../input/menuNav';
import { confirmInput, pads, rightStick } from '../input/pads';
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
/** Held down, it goes on turning: after this long, and then this often, ms. */
const HOLD = [340, 90] as const;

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

  const tray = useRef<HTMLDivElement>(null);
  const spots = useRef<HTMLDivElement>(null);
  const toTray = () => {
    const el = tray.current?.querySelector<HTMLElement>('[data-autofocus]');
    if (el && usesFocus(getInputMode())) focusEl(el, false);
  };

  const save = (list: StuckOn[]) => onChange({ ...stuck, [part]: list });
  const takeOff = () => {
    if (!here) return;
    playSfx('sticker-peel');
    menuPulse('back');
    // Its button cannot be pressed any more: the focus would be lost with it.
    if ((document.activeElement as HTMLElement | null)?.dataset.action === 'wear-off') toTray();
    save(on.filter((x) => x !== here));
  };
  const stick = (s: StickerData) => {
    // Pressed again it comes off. A sticker is on one place at a time.
    if (here?.key === s.key) return takeOff();
    playSfx('sticker-stick');
    if (s.finish > 0) window.setTimeout(() => playSfx('sticker-shine', { index: s.finish - 1 }), 210);
    menuPulse('star');
    save([...on.filter((x) => x.spot !== spot && x.key !== s.key), { spot, key: s.key }]);
  };
  const turn = (d: -1 | 1) => {
    if (!here) return;
    playSfx('sticker-turn');
    menuPulse('move');
    save(on.map((x) => (x === here ? { ...x, turn: ((x.turn ?? 0) + d * TURN + 360) % 360 } : x)));
  };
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
      const d = (e as CustomEvent<number>).detail;
      playSfx('tab');
      menuPulse(d < 0 ? 'tab-left' : 'tab-right');
      setSpot((n) => (n + d + 4) % 4);
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  /** A drag turns the figure; another place is seen from the front again. */
  const turned = useRef(0);
  const drag = useRef<{ x: number; from: number } | null>(null);
  useEffect(() => void (turned.current = 0), [spot, part]);
  const around = () => {
    playSfx('tab');
    turned.current += Math.PI / 2;
  };
  // A focus that stands on the places goes along to the one that is chosen.
  useEffect(() => {
    if (!spots.current?.contains(document.activeElement)) return;
    const el = spots.current.querySelector<HTMLElement>('[aria-checked=true]');
    if (el && el !== document.activeElement) focusEl(el, false);
  }, [spot]);

  const turnRef = useRef(turn);
  turnRef.current = turn;
  /** The right stick turns the player, and a turn of the sticker goes on while its button or key is held. */
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let held: { d: -1 | 1; input: string; next: number } | null = null;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      turned.current += rightStick().x * dt * 3.2;
      if (held && now >= held.next) {
        held.next = now + HOLD[1];
        turnRef.current(held.d);
      }
    };
    raf = requestAnimationFrame(tick);
    // The first step is the action's own (useActions); this only watches how long it is held.
    const watch = (input: string, d: -1 | 1) => (held = { d, input, next: performance.now() + HOLD[0] });
    const release = pads.capture((e) => {
      if (!e.down) {
        if (held?.input === e.input) held = null;
      } else if (e.input === bound('wear.left').pad) watch(e.input, -1);
      else if (e.input === bound('wear.right').pad) watch(e.input, 1);
      return false;
    });
    const down = (e: KeyboardEvent) => {
      if (e.repeat || isTextField(e.target)) return;
      if (pressed(e, 'wear.left')) watch(e.code, -1);
      else if (pressed(e, 'wear.right')) watch(e.code, 1);
    };
    const up = (e: KeyboardEvent) => {
      if (held?.input === e.code) held = null;
    };
    const stop = () => (held = null);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', stop);
    return () => {
      cancelAnimationFrame(raf);
      release();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', stop);
    };
  }, []);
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
        { id: 'wear-around', label: 'Turn around', icon: RefreshCw, ...keysOf('wear.around'), bar: false, run: around },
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
      <div className="wear-around">
        {hints.mode === 'pad' && (
          <span>
            <Hint pad="a2+" {...hints} />
            Look round
          </span>
        )}
        <button type="button" className="btn" data-action="wear-around" data-sfx="none" data-nav-skip onClick={around}>
          Turn around
          <Hint {...keysOf('wear.around')} {...hints} />
        </button>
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
        <div className="wear-spots" role="radiogroup" aria-label="Where" data-nav-group="wear-spots" data-nav-enter="chosen" ref={spots}>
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
                onFocus={() => usesFocus(getInputMode()) && setSpot(n)}
                onClick={() => {
                  setSpot(n);
                  // Chosen by moving onto it, so a press goes on to what goes there.
                  toTray();
                }}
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
          {usesFocus(hints.mode) && mine.length > 0 && <Hint kbd="Enter" pad={confirmInput(hints.style)} {...hints} />}
        </h3>
        {mine.length ? (
          <div className="wear-tray" ref={tray} data-nav-group="wear-tray" role="group" aria-label={`Stickers for: ${SPOTS[part][spot]}`}>
            {mine.map((s) => (
              <button
                key={s.key}
                type="button"
                className={s.key === here?.key ? 'on' : ''}
                aria-pressed={s.key === here?.key}
                aria-label={`${s.name}, ${finishName(s.finish)}`}
                title={s.name}
                data-ring="none"
                data-sfx="none"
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
          <button type="button" className="btn" data-action="wear-off" data-sfx="none" disabled={!here} onClick={takeOff}>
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
