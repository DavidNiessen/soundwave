/**
 * The You tab: the player as they are on stage, in the middle of a room of their own, with a label
 * at each thing that can be changed. A label opens into a card beside them with everything about
 * that thing (who they are, or its colour and the stickers on it), and every choice is on them at
 * once. Their stickers and their stats come in from the side.
 *
 * A sticker in the hand ("Wear it") asks where it goes first. Picked up somewhere else (over a
 * song's results), the same room opens over that screen just for this (YouOver).
 */
import { Check, ChartNoAxesColumn, Dices, Medal, RefreshCw, RotateCcw, RotateCw, Undo2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import { dayStreak, type Play } from '@soundwave/core/game/progress';
import { allStickers, isEarned, wornFrom, type Collection, type Sticker as StickerData } from '@soundwave/core/game/stickers';
import { online } from '@soundwave/client/client';
import { isContentId, type AnyCharacter, type Avatar, type StuckOn, type StuckStickers } from '@soundwave/core/net/protocol';
import { playSfx } from '../audio/sfx';
import type { Settings } from '../game/settings';
import { bound, keysOf, pressed } from '../input/bindings';
import { getInputMode, isTextField, usesFocus } from '../input/inputMode';
import { focusables, focusEl, focusStart, NAV_EVENT, nearest, TAB_EVENT, type Dir } from '../input/menuNav';
import { backInput, pads, rightStick } from '../input/pads';
import { menuPulse } from '../input/rumble';
import { seenIn } from '../net/serverContent';
import { DEFAULT_BAND } from '../render/players/roster';
import type { SongMeta } from '../storage/db';
import { cleanLook, dressed } from '../storage/worn';
import { Hint, useActions, useHints, type Action } from './actions';
import { AvatarStand } from './AvatarPortrait';
import { Dialog } from './Dialog';
import { PART_ICON, PART_LABEL } from './icons';
import { Grooves } from './MatchArt';
import { characterOf, ROSTER } from './roster';
import { Seg } from './Seg';
import { ServerFace } from './ServerCharacters';
import { useServerCharacters, useServerContent } from './useServerContent';
import { Sticker } from './Sticker';
import { usePlayerPicture } from './playerPicture';
import { finishName, StickerCase } from './StickerCase';
import type { Checked } from './StickerHold';
import { Stats } from './Stats';
import { SPOTS, THINGS, thingWith, type Thing, type ThingId } from './youThings';

/** The colours to choose from, by name (for screen readers). */
const PALETTE: [string, string][] = [
  ['#f4f1ff', 'White'],
  ['#1b1530', 'Black'],
  ['#ff4f9a', 'Pink'],
  ['#ff5a72', 'Red'],
  ['#ff8a3d', 'Orange'],
  ['#ffd23d', 'Gold'],
  ['#3ddc84', 'Green'],
  ['#5df2d6', 'Mint'],
  ['#2a8cff', 'Blue'],
  ['#6b5bd6', 'Violet'],
];
/** One press turns a sticker by this much, degrees. */
const TURN = 15;
/** Held down, it goes on turning: after this long, and then this often, ms. */
const HOLD = [340, 90] as const;

/** What the player is and has: the same for the tab and for the room over another screen. */
export interface You {
  collection: Collection;
  songs: ReadonlyMap<string, SongMeta>;
  settings: Settings;
  /** The part they play: they stand there with it first. */
  part: Part;
  /** Their look without stickers (null: each part's own band member). */
  look: Avatar | null;
  onLook(look: Avatar | null): void;
  stuck: StuckStickers;
  onStuck(stuck: StuckStickers): void;
  /** What a server has counted, which is what the others see. */
  checked: Checked | null;
}

interface Props extends You {
  /** Every song finished, the latest first. */
  plays: Play[];
  /** The page's own actions, kept while nothing is being changed. */
  base: Action[];
  /** A sticker looking for its place. */
  hand: StickerData | null;
  onHand(s: StickerData | null): void;
  /** Picks a sticker of the case up. */
  onPick(list: StickerData[], index: number): void;
  /** Sets a song from the history up to be played again. */
  onPlay(songId: string): void;
  /** The room is over another screen, and closes when the player is done. */
  onDone?(): void;
}

/** What a label is about, up close as it is on the player now: its colour, and the sticker on it. */
function ThingPicture({ part, avatar, spot, colour }: { part: Part; avatar: Avatar; spot?: number; colour?: string }) {
  const url = usePlayerPicture(part, spot === undefined ? null : avatar, spot);
  // The one before stays until the new one is taken.
  const last = useRef(url);
  if (url) last.current = url;
  const src = spot === undefined ? null : (url ?? last.current);
  return src ? <img src={src} alt="" draggable={false} /> : <i className={colour ? '' : 'own'} style={{ background: colour }} />;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function YouRoom(props: Props) {
  const { collection, songs, settings, look, onLook, stuck, onStuck, checked, plays, base, hand, onHand, onPick, onPlay, onDone } = props;
  const hints = useHints(settings);
  const [part, setPart] = useState(props.part);
  const [opened, setOpened] = useState<ThingId | null>(null);
  const [spot, setSpot] = useState<number | null>(null);
  const [side, setSide] = useState<'stickers' | 'stats' | null>(null);
  const things = THINGS[part];
  /** The thing whose card is open. */
  const thing = hand ? undefined : things.find((t) => t.id === opened);
  const mode = hand ? 'asking' : thing ? 'open' : 'home';
  // A sticker to be worn closes the case it came from.
  const sheet = hand ? null : side;
  useEffect(() => {
    if (!hand) return;
    setSide(null);
    setOpened(null);
    setSpot(null);
  }, [hand]);

  const on = useMemo(() => stuck[part] ?? [], [stuck, part]);
  const all = useMemo(() => allStickers(collection), [collection]);
  const mine = useMemo(() => all.filter((s) => isEarned(s.finish)), [all]);
  const at = (n: number) => {
    const it = on.find((s) => s.spot === n);
    return it && mine.find((s) => s.key === it.key);
  };
  const here = spot === null ? undefined : on.find((s) => s.spot === spot);
  const added = useServerContent();
  const server = useSyncExternalStore(online.subscribe, () => online.snapshot().info?.name) ?? 'the server';
  const theirs = useServerCharacters();
  /** The look as it is shown: a server's character only while that server has it (the choice itself is kept). */
  const seen = useMemo(() => seenIn(added, look), [look, added]);
  const avatar = useMemo(() => dressed(seen, wornFrom(stuck, collection)), [seen, stuck, collection]);
  const custom = theirs.find((c) => c.id === seen?.custom);
  const own = characterOf(seen?.character ?? DEFAULT_BAND[part]);
  const who: { id: AnyCharacter; name: string; face?: string } = seen?.custom
    ? { id: seen.custom, name: custom?.name ?? 'From a server' }
    : own;
  const cover = (s: StickerData) => (s.kind === 'song' ? songs.get(s.id)?.cover : undefined);
  const [now] = useState(Date.now);
  const streak = useMemo(() => dayStreak(plays, now), [plays, now]);

  const room = useRef<HTMLDivElement>(null);
  const focusIn = (selector: string) => {
    const el = room.current?.querySelector<HTMLElement>(selector);
    if (el && usesFocus(getInputMode())) focusEl(el, false);
  };
  /** To the stickers to pick from; without any, to the top of the card. */
  const toTray = () => focusIn(mine.length ? '.wear-tray [data-autofocus]' : '.you-card [data-autofocus]');

  /* Stickers ---------------------------------------------------------------------------------- */
  const save = (list: StuckOn[]) => onStuck({ ...stuck, [part]: list });
  const takeOff = () => {
    if (!here) return;
    playSfx('sticker-peel');
    menuPulse('back');
    // Its button cannot be pressed any more: the focus would be lost with it.
    if ((document.activeElement as HTMLElement | null)?.dataset.action === 'wear-off') toTray();
    save(on.filter((x) => x !== here));
  };
  const stick = (s: StickerData, n: number) => {
    // It is there already. Pressed twice it stays on: taking it off has a button of its own.
    if (on.some((x) => x.spot === n && x.key === s.key)) return;
    playSfx('sticker-stick');
    if (s.finish > 0) window.setTimeout(() => playSfx('sticker-shine', { index: s.finish - 1 }), 210);
    menuPulse('star');
    // A sticker is on one place at a time.
    save([...on.filter((x) => x.spot !== n && x.key !== s.key), { spot: n, key: s.key }]);
  };
  const turn = (d: -1 | 1) => {
    if (!here) return;
    playSfx('sticker-turn');
    menuPulse('move');
    save(on.map((x) => (x === here ? { ...x, turn: ((x.turn ?? 0) + d * TURN + 360) % 360 } : x)));
  };
  /** The sticker in the hand goes here, and what it is on now opens, to turn it or colour what is under it. */
  const place = (n: number) => {
    if (!hand) return;
    stick(hand, n);
    setOpened(thingWith(part, n).id);
    setSpot(n);
    onHand(null);
  };

  /* The look ---------------------------------------------------------------------------------- */
  // Without anything of the player's own it is no look.
  const wearLook = (next: Avatar) => onLook(cleanLook(next));
  /** Someone as a look has them. */
  const being = (id: AnyCharacter): Avatar => (isContentId(id) ? { custom: id } : { character: id });
  /** Goes up when the figure should turn round once, to show a whole new look. */
  const [spin, setSpin] = useState(0);
  /** The look before the first "Surprise me", to go back to. */
  const [before, setBefore] = useState<{ look: Avatar | null } | null>(null);
  const surprise = () => {
    const any = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
    const colour = () => any(PALETTE)[0];
    setBefore((b) => b ?? { look });
    setSpin((n) => n + 1);
    const others = [...ROSTER, ...theirs].map((c) => c.id).filter((id) => id !== who.id);
    wearLook({ ...being(any(others)), top: colour(), bottom: colour(), finish: colour() });
  };
  const undo = () => {
    if (!before) return;
    if ((document.activeElement as HTMLElement | null)?.dataset.action === 'look-undo') focusIn('.look-cast [aria-checked=true]');
    onLook(before.look);
    setBefore(null);
  };

  /* Going from one to the next ---------------------------------------------------------------- */
  const open = (id: ThingId) => {
    setOpened(id);
    // Straight to the stickers for its first place: the way to put one on is open it, and press.
    const { spots } = things.find((t) => t.id === id)!;
    setSpot(spots.length === 1 || mine.length ? (spots[0] ?? null) : null);
    setBefore(null);
  };
  const done = () => {
    if (hand) onHand(null);
    setOpened(null);
    setSpot(null);
    onDone?.();
  };
  const nextPart = () => {
    setPart(PARTS[(PARTS.indexOf(part) + 1) % PARTS.length]);
  };

  // The focus goes along: into the card, to the stickers for a place, and back to the label it came from.
  const last = useRef<{ mode: string; id: ThingId | null; spot: number | null }>({ mode: 'home', id: null, spot: null });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { mode, id: opened, spot };
    // In a card too long for the window, the stickers to pick from come into view with their place.
    if (mode === 'open' && spot !== null && spot !== was.spot) {
      const box = room.current?.querySelector('.you-scroll');
      const from = box?.querySelector('.you-on');
      if (box && from) box.scrollTop += from.getBoundingClientRect().top - box.getBoundingClientRect().top;
    }
    if (!usesFocus(getInputMode())) return;
    if (mode === 'asking') {
      // Not scrolled to: it is still sliding in, and the whole app would be moved to meet it.
      if (was.mode !== 'asking') room.current?.querySelector<HTMLElement>('.wear-spots [data-autofocus]')?.focus({ preventScroll: true });
    } else if (mode === 'open') {
      if (spot !== null && spot !== was.spot) toTray();
      else if (was.mode !== 'open' || was.id !== opened) focusIn('.you-card [data-autofocus]');
    } else if (was.mode !== 'home') {
      if (was.id) focusIn(`[data-thing=${was.id}]`);
      else if (room.current) focusStart(room.current);
    }
  }, [mode, opened, spot]);

  // Left and right stay in the room: from a label the tabs over it are nearer than the label across.
  useEffect(() => {
    const el = room.current!;
    const move = (e: Event) => {
      const { dir } = (e as CustomEvent<{ dir: Dir }>).detail;
      if (dir !== 'left' && dir !== 'right') return;
      const from = e.target as HTMLElement;
      const others = focusables(el).filter((x) => x !== from);
      const i = nearest(
        from.getBoundingClientRect(),
        dir,
        others.map((x) => x.getBoundingClientRect()),
      );
      e.preventDefault();
      if (i >= 0) focusEl(others[i]);
    };
    el.addEventListener(NAV_EVENT, move);
    return () => el.removeEventListener(NAV_EVENT, move);
  }, []);

  /** With a card open, the menus' tab keys and shoulder buttons go from thing to thing. */
  const tabs = useRef((_d: number) => {});
  tabs.current = (d) => {
    if (mode !== 'open' || !thing) return;
    playSfx('tab');
    menuPulse(d < 0 ? 'tab-left' : 'tab-right');
    open(things[(things.indexOf(thing) + d + things.length) % things.length].id);
  };
  useEffect(() => {
    const onTab = (e: Event) => tabs.current((e as CustomEvent<number>).detail);
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  /* Looking closer ---------------------------------------------------------------------------- */
  const near = mode === 'open' && spot !== null;
  /** A drag turns the figure; another place is seen from the front again. */
  const turned = useRef(0);
  const drag = useRef<{ x: number; from: number } | null>(null);
  useEffect(() => void (turned.current = 0), [spot, part]);
  const around = () => {
    playSfx('tab');
    turned.current += Math.PI / 2;
  };
  const turnRef = useRef(turn);
  turnRef.current = turn;
  /** The right stick turns the player, and a turn of the sticker goes on while its button or key is held. */
  useEffect(() => {
    if (!near) return;
    let raf = 0;
    let before = performance.now();
    let held: { d: -1 | 1; input: string; next: number } | null = null;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (t - before) / 1000);
      before = t;
      turned.current += rightStick().x * dt * 3.2;
      if (held && t >= held.next) {
        held.next = t + HOLD[1];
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
  }, [near]);
  const closeup = useMemo(() => (near ? { spot: spot!, turned } : undefined), [near, spot]);

  /** What the others see of the stickers here. */
  const others = useMemo(() => {
    if (!checked || !on.length) return null;
    const seen = wornFrom({ [part]: on }, checked.collection)?.[part]?.length ?? 0;
    if (seen === on.length) return `Everyone on ${checked.server} sees your stickers.`;
    const left = on.length - seen;
    return `${checked.server} has not counted ${plural(left, 'sticker')} you wear here yet: others see ${seen === 0 ? 'none' : seen} until it has.`;
  }, [checked, on, part]);

  /* What the keys do -------------------------------------------------------------------------- */
  const partAction: Action = {
    id: 'you-part',
    label: 'Next part',
    icon: PART_ICON[part],
    ...keysOf('you.part'),
    bar: false,
    run: nextPart,
  };
  const doneAction = (label: string): Action => ({ id: 'you-done', label, icon: Check, kbd: 'Escape', sfx: 'back', bar: false, run: done });
  useActions(
    mode === 'asking'
      ? [partAction, doneAction('Not now')]
      : mode === 'home'
        ? [
            ...base,
            partAction,
            { id: 'you-stickers', label: 'Stickers', icon: Medal, ...keysOf('you.stickers'), bar: false, run: () => setSide('stickers') },
            { id: 'you-stats', label: 'Stats', icon: ChartNoAxesColumn, ...keysOf('you.stats'), bar: false, run: () => setSide('stats') },
          ]
        : [
            doneAction('Done'),
            ...(near
              ? [
                  {
                    id: 'wear-left',
                    label: 'Turn left',
                    icon: RotateCcw,
                    ...keysOf('wear.left'),
                    bar: false,
                    disabled: !here,
                    run: () => turn(-1),
                  },
                  {
                    id: 'wear-right',
                    label: 'Turn right',
                    icon: RotateCw,
                    ...keysOf('wear.right'),
                    bar: false,
                    disabled: !here,
                    run: () => turn(1),
                  },
                  { id: 'wear-off', label: 'Take it off', icon: X, ...keysOf('wear.off'), bar: false, disabled: !here, run: takeOff },
                  { id: 'wear-around', label: 'Turn around', icon: RefreshCw, ...keysOf('wear.around'), bar: false, run: around },
                ]
              : []),
            ...(thing!.id === 'who'
              ? [
                  { id: 'look-random', label: 'Surprise me', icon: Dices, ...keysOf('look.random'), bar: false, run: surprise },
                  { id: 'look-undo', label: 'Undo', icon: Undo2, ...keysOf('look.undo'), bar: false, disabled: !before, run: undo },
                ]
              : []),
          ],
  );

  /* The room ---------------------------------------------------------------------------------- */
  const partPick = <Seg label="Part" value={part} options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p] }))} onPick={setPart} />;
  const doneButton = (label: string, className: string) => (
    <button type="button" className={`btn ${className}`} data-action="you-done" data-sfx="back" onClick={done}>
      {label}
      <Hint kbd="Escape" pad={backInput(hints.style)} {...hints} />
    </button>
  );

  const label = (t: Thing) => {
    const count = t.spots.filter((n) => at(n)).length;
    const colour = t.id === 'who' ? undefined : look?.[t.id];
    const name = t.id === 'who' ? who.name : t.label;
    const more = t.id === 'who' ? 'Change character' : count ? plural(count, 'sticker') : t.spots.length ? 'Colour and stickers' : 'Colour';
    return (
      <button
        key={t.id}
        type="button"
        className={`you-label ${t.side}`}
        style={{ '--at': `${t.at}%` } as CSSProperties}
        data-thing={t.id}
        aria-label={`${name}: ${more}`}
        onClick={() => open(t.id)}
      >
        {t.id === 'who' ? (
          isContentId(who.id) ? (
            <ServerFace id={who.id} />
          ) : (
            <img src={who.face} alt="" draggable={false} />
          )
        ) : (
          <ThingPicture
            key={part}
            part={part}
            avatar={avatar ?? {}}
            spot={t.spots.find((n) => at(n)) ?? t.shows ?? t.spots[0]}
            colour={colour}
          />
        )}
        <span>
          <b>{name}</b>
          <small>{more}</small>
        </span>
      </button>
    );
  };

  const places = (list: readonly number[], pick: (n: number) => void) => (
    <div className="wear-spots" role="group" aria-label="Places for stickers" data-nav-group={`you-places-${mode}`}>
      {list.map((n, i) => {
        const s = at(n);
        return (
          <button
            key={n}
            type="button"
            aria-pressed={mode === 'open' ? n === spot : undefined}
            aria-label={`${SPOTS[part][n]}: ${s ? s.name : 'nothing on it'}`}
            className={n === spot ? 'on' : ''}
            data-sfx={hand ? 'none' : 'tab'}
            // The first place with nothing on it.
            data-autofocus={hand && n === (list.find((x) => !at(x)) ?? list[0]) ? '' : undefined}
            style={{ '--i': i } as CSSProperties}
            onClick={() => pick(n)}
          >
            <span className="wear-thumb">{s && <Sticker sticker={s} cover={cover(s)} />}</span>
            {SPOTS[part][n]}
          </button>
        );
      })}
    </div>
  );

  const cast = () => (
    <>
      <h3 className="look-label" aria-live="polite">
        {who.name}
      </h3>
      {custom && !custom.files[part] && (
        <p className="look-note">
          {custom.name} does not play {PART_LABEL[part].toLowerCase()}: the band’s own stands in.
        </p>
      )}
      <div className="look-cast" role="radiogroup" aria-label="Your character" data-nav-group="you-cast">
        {ROSTER.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={c.id === who.id}
            aria-label={c.name}
            title={c.name}
            className={c.id === who.id ? 'on' : ''}
            data-autofocus={c.id === who.id ? '' : undefined}
            onClick={() => wearLook({ ...look, custom: undefined, ...being(c.id) })}
          >
            <img src={c.face} alt="" draggable={false} />
          </button>
        ))}
        {theirs.length > 0 && <span className="look-from">From {server}</span>}
        {theirs.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={c.id === who.id}
            aria-label={`${c.name}, from ${server}`}
            title={c.name}
            className={c.id === who.id ? 'on' : ''}
            data-autofocus={c.id === who.id ? '' : undefined}
            onClick={() => wearLook({ ...look, character: undefined, ...being(c.id) })}
          >
            <ServerFace id={c.id} />
          </button>
        ))}
      </div>
      <div className="wear-acts">
        <button type="button" className="btn" data-action="look-random" onClick={surprise}>
          Surprise me
          <Hint {...keysOf('look.random')} {...hints} />
        </button>
        <button type="button" className="btn" data-action="look-undo" disabled={!before} onClick={undo}>
          Undo
          <Hint {...keysOf('look.undo')} {...hints} />
        </button>
      </div>
    </>
  );

  const colours = (slot: Exclude<ThingId, 'who'>) => {
    const chosen = look?.[slot];
    // A colour from somewhere else than here is none of these: the first one is where to start.
    const listed = !chosen || PALETTE.some(([c]) => c === chosen);
    return (
      <>
        <h3 className="look-label">Colour</h3>
        <div className="look-colours" role="radiogroup" aria-label="Colour" data-nav-group="you-colours">
          {([[undefined, 'Their own colour'], ...PALETTE] as [string | undefined, string][]).map(([c, name]) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={c === chosen}
              aria-label={name}
              title={name}
              className={`${c ? '' : 'own'} ${c === chosen ? 'on' : ''}`}
              style={{ background: c }}
              // With stickers to pick from, those are where to start.
              data-autofocus={!(spot !== null && mine.length) && (listed ? c === chosen : !c) ? '' : undefined}
              onClick={() => wearLook({ ...look, [slot]: c })}
            />
          ))}
        </div>
      </>
    );
  };

  const tray = (n: number, only: boolean) => {
    const worn = here && mine.find((s) => s.key === here.key);
    return (
      <>
        <h3 className={`look-label ${only ? 'you-on' : ''}`} aria-live="polite">
          {worn ? worn.name : 'Pick a sticker'}
        </h3>
        {mine.length ? (
          <div className="wear-tray" data-nav-group="wear-tray" role="group" aria-label={`Stickers for: ${SPOTS[part][n]}`}>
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
                data-autofocus={s.key === (worn?.key ?? mine[0].key) ? '' : undefined}
                onClick={() => stick(s, n)}
              >
                <Sticker sticker={s} cover={cover(s)} />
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
      </>
    );
  };

  return (
    <>
      <div
        className={`you-room ${mode} ${thing ? `card-${thing.side}` : ''} ${near ? 'near' : ''}`}
        ref={room}
        // What is open takes the keys and the focus, as a dialog does.
        data-modal={mode === 'home' ? undefined : ''}
      >
        <div className="you-scene" aria-hidden>
          <Grooves />
        </div>
        <div
          className="you-figure"
          aria-hidden
          onPointerDown={(e) => {
            if (!near) return;
            drag.current = { x: e.clientX, from: turned.current };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current) turned.current = drag.current.from + (e.clientX - drag.current.x) * 0.008;
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          <AvatarStand part={part} avatar={avatar} spin={spin} closeup={closeup} />
        </div>
        {mode === 'home' && things.map(label)}
        {/* The labels on the player's other side stay, to go straight to them. */}
        {thing && things.filter((t) => t.side !== thing.side).map(label)}
        {mode === 'home' && (
          <>
            <div className="you-more" data-nav-group="you-more">
              <button type="button" data-action="you-stickers" onClick={() => setSide('stickers')}>
                <span className="you-fan" aria-hidden>
                  {(mine.length ? mine : all).slice(0, 3).map((s) => (
                    <Sticker key={s.key} sticker={s} cover={cover(s)} />
                  ))}
                </span>
                <span>
                  <b>Stickers</b>
                  <small>
                    {mine.length} of {all.length}
                  </small>
                </span>
                <Hint {...keysOf('you.stickers')} {...hints} />
              </button>
              <button type="button" data-action="you-stats" onClick={() => setSide('stats')}>
                <em className="num">{streak.current}</em>
                <span>
                  <b>{streak.current === 1 ? 'Day in a row' : 'Days in a row'}</b>
                  <small>Stats and history</small>
                </span>
                <Hint {...keysOf('you.stats')} {...hints} />
              </button>
            </div>
            <div className="you-part" data-nav-group="you-part">
              {partPick}
              <Hint {...keysOf('you.part')} {...hints} />
            </div>
          </>
        )}
        {hand && (
          <section className="you-place" aria-label="Where does it go?">
            <span className="you-hand">
              <Sticker sticker={hand} cover={cover(hand)} />
            </span>
            <div className="you-asks">
              <header>
                <h2 className="you-title">Where does it go?</h2>
                {doneButton('Not now', '')}
              </header>
              <p>{hand.name}</p>
              <div className="you-part">
                {partPick}
                <Hint {...keysOf('you.part')} {...hints} />
              </div>
              {places([0, 1, 2, 3], place)}
            </div>
          </section>
        )}
        {thing && (
          <section className={`you-card ${thing.side}`} key={thing.id} aria-label={thing.label}>
            <header>
              <h2 className="you-title">{thing.label}</h2>
              <Hint {...keysOf('menus.tabPrev')} {...hints} />
              <Hint {...keysOf('menus.tabNext')} {...hints} />
              {doneButton('Done', 'primary')}
            </header>
            <div className="you-scroll">
              {thing.id === 'who' ? cast() : colours(thing.id)}
              {thing.spots.length > 1 && (
                <>
                  <h3 className="look-label you-on">Stickers on it</h3>
                  {places(thing.spots, (n) => (n === spot ? toTray() : setSpot(n)))}
                </>
              )}
              {spot !== null && tray(spot, thing.spots.length === 1)}
              {thing.spots.length > 0 && (
                <p className="look-note" role="status">
                  {others}
                </p>
              )}
            </div>
          </section>
        )}
        {near && (
          <div className={`wear-around ${thing!.side}`}>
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
        )}
      </div>
      {sheet === 'stickers' && (
        <Dialog title="Stickers" className="you-sheet" passive onClose={() => setSide(null)}>
          {(close) => (
            <>
              <h2 className="you-title">Stickers</h2>
              <StickerCase
                collection={collection}
                songs={songs}
                hints={hints}
                actions={[{ id: 'close', label: 'Close', icon: X, kbd: 'Escape', sfx: 'back', run: close }]}
                onPick={onPick}
                onWear={onHand}
              />
            </>
          )}
        </Dialog>
      )}
      {sheet === 'stats' && (
        <Dialog title="Stats" className="you-sheet" onClose={() => setSide(null)}>
          <h2 className="you-title">Stats</h2>
          <Stats plays={plays} songs={songs} onPlay={onPlay} />
        </Dialog>
      )}
    </>
  );
}

/** The room over another screen, for a sticker picked up there: it closes when the player is done. */
export function YouOver({ first, onClose, ...you }: You & { first: StickerData; onClose(): void }) {
  const [hand, setHand] = useState<StickerData | null>(first);
  // The focus goes back to where the sticker was picked up.
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    return () => {
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="overlay page you-over">
      <YouRoom {...you} plays={[]} base={[]} hand={hand} onHand={setHand} onPick={() => {}} onPlay={() => {}} onDone={onClose} />
    </div>
  );
}
