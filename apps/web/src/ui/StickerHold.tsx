/**
 * A sticker in the hand: it tilts with the pointer (or the controller's right stick) and its foil
 * catches the light, a drag spins it, and it can be turned over and looked at with the lights off.
 * Every finish can be looked at before it is earned.
 */
import { ChevronLeft, ChevronRight, FlipHorizontal2, Lightbulb, Shirt } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import {
  FINISHES,
  GLOW,
  isEarned,
  type Collection,
  type Finish,
  type Sticker as StickerData,
  allStickers,
} from '@soundwave/core/game/stickers';
import { playSfx } from '../audio/sfx';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { getInputMode, usesFocus } from '../input/inputMode';
import { NAV_EVENT, type Dir } from '../input/menuNav';
import { rightStick } from '../input/pads';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { CONFIRM_HINT, Hint, useHints } from './actions';
import { Dialog } from './Dialog';
import { ICON_STROKE } from './icons';
import { outlineOf, Sticker } from './Sticker';
import { finishName, StickerState } from './StickerCase';

/** What a server has counted of the player, and its name: only that is shown to others. */
export interface Checked {
  server: string;
  collection: Collection;
}

const longDate = (ms: number) => new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
const reduced = () => document.documentElement.dataset.motion === 'reduced';

/** Whether a server has seen the sticker earned too. */
function checkWords(s: StickerData, checked: Checked | null, sends: boolean): string {
  if (!checked) return 'Counted on this device. Signed in to a server, your songs are checked there too.';
  const there = allStickers(checked.collection).find((x) => x.key === s.key)?.finish ?? -1;
  if (there >= s.finish) return `Checked by ${checked.server}.`;
  if (!sends) return `Counted on this device. Your scores are not sent to ${checked.server}, so it cannot check it.`;
  return `Counted on this device. ${checked.server} has ${isEarned(there) ? `seen it reach ${FINISHES[there].toLowerCase()}` : 'not seen it earned yet'}.`;
}

/** The turning: it eases to where it is tilted, a drag or a flip spins it, and left alone it sways. */
function useTurning() {
  const turn = useRef<HTMLDivElement>(null);
  const m = useRef({ rx: 0, ry: 0, toX: 0, toY: 0, at: 0, spin: 0, spinTo: 0, drag: null as { x: number; from: number } | null });
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const v = m.current;
      const el = turn.current;
      if (!el) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const still = reduced();
      const { x, y } = rightStick();
      if (x || y) {
        v.toY = x * 45;
        v.toX = -y * 32;
        v.at = now;
      }
      if (!v.drag && now - v.at > 1600) {
        v.toX = still ? 0 : Math.sin(now / 1100) * 9;
        v.toY = still ? 0 : Math.sin(now / 1500) * 20;
      }
      const ease = 1 - Math.exp(-8 * dt);
      v.rx += (v.toX - v.rx) * ease;
      v.ry += (v.toY - v.ry) * ease;
      v.spin += (v.spinTo - v.spin) * (still ? 1 : ease);
      const near = ((((v.spin + 90) % 180) + 180) % 180) - 90;
      el.style.setProperty('--rx', `${v.rx.toFixed(2)}deg`);
      el.style.setProperty('--ry', `${(v.ry + v.spin).toFixed(2)}deg`);
      el.style.setProperty('--x', (0.5 + (v.ry + near) / 70).toFixed(3));
      el.style.setProperty('--y', (0.5 + v.rx / 40).toFixed(3));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return {
    turn,
    flip() {
      m.current.spinTo += 180;
      m.current.at = 0;
    },
    /** Another sticker comes in turning, its front ahead. */
    enter(d: number) {
      const v = m.current;
      v.spinTo = 0;
      v.spin = reduced() ? 0 : d * 110;
      v.at = 0;
    },
    handlers: {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.button !== 0) return;
        m.current.drag = { x: e.clientX, from: m.current.spinTo };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const v = m.current;
        const r = e.currentTarget.getBoundingClientRect();
        if (v.drag) v.spinTo = v.drag.from + (e.clientX - v.drag.x) * 0.55;
        else if (e.pointerType === 'mouse' && !reduced()) v.toY = ((e.clientX - r.left) / r.width - 0.5) * 56;
        if (v.drag || (e.pointerType === 'mouse' && !reduced())) v.toX = -((e.clientY - r.top) / r.height - 0.5) * 40;
        v.at = performance.now();
      },
      onPointerUp() {
        const v = m.current;
        // It comes to rest on whichever side is nearer.
        if (v.drag) v.spinTo = Math.round(v.spinTo / 180) * 180;
        v.drag = null;
      },
      onPointerCancel() {
        const v = m.current;
        v.spinTo = Math.round(v.spinTo / 180) * 180;
        v.drag = null;
      },
    },
  };
}

interface Props {
  list: StickerData[];
  /** Which of them is picked up first. */
  start: number;
  songs: ReadonlyMap<string, SongMeta>;
  settings: Settings;
  checked: Checked | null;
  /** Sticks one on (StickerHold closes for it). */
  onWear(s: StickerData): void;
  onClose(): void;
}

export function StickerHold({ list, start, songs, settings, checked, onWear, onClose }: Props) {
  const hints = useHints(settings);
  const [index, setIndex] = useState(start);
  const s = list[index];
  /** The finish looked at. */
  const [look, setLook] = useState<Finish>(() => Math.max(0, s.finish) as Finish);
  const [dark, setDark] = useState(false);
  const { turn, flip, enter, handlers } = useTurning();
  const enterRef = useRef(enter);
  useEffect(() => enterRef.current(-1), []);

  /** Light runs over the foil of a finish that is earned: silver, gold, holo and glow each have their own sound. */
  const shine = (f: Finish | -1) => {
    if (f > 0 && f <= s.finish) playSfx('sticker-shine', { index: f - 1 });
  };
  const shineRef = useRef(shine);
  shineRef.current = shine;
  useEffect(() => {
    // After the sound of it being picked up, or of the one before being laid aside.
    const t = window.setTimeout(() => shineRef.current(s.finish), 220);
    return () => clearTimeout(t);
  }, [s.key, s.finish]);
  const lookAt = (f: Finish) => {
    if (f !== look) shine(f);
    setLook(f);
  };

  const several = list.length > 1;
  const go = (d: -1 | 1) => {
    if (!several) return;
    const to = (index + d + list.length) % list.length;
    playSfx('move');
    menuPulse(d < 0 ? 'tab-left' : 'tab-right');
    setIndex(to);
    setLook(Math.max(0, list[to].finish) as Finish);
    enter(d);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const body = useRef<HTMLDivElement>(null);
  // Left and right are the stickers beside this one, wherever the focus stands.
  useEffect(() => {
    const el = body.current!;
    const move = (e: Event) => {
      const { dir } = (e as CustomEvent<{ dir: Dir }>).detail;
      if (dir !== 'left' && dir !== 'right') return;
      e.preventDefault();
      goRef.current(dir === 'left' ? -1 : 1);
    };
    el.addEventListener(NAV_EVENT, move);
    return () => el.removeEventListener(NAV_EVENT, move);
  }, []);
  // Another sticker: the focus goes along to the finish it has.
  useEffect(() => {
    if (body.current?.contains(document.activeElement))
      body.current.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
  }, [index]);

  const secret = s.kind === 'secret';
  const finish = secret ? s.finish : look;
  const step = s.finishes[look];
  const locked = secret ? s.finish < 0 : look > s.finish;
  const label = finish === s.finish ? s.label : (step?.label ?? '');
  const cover = s.kind === 'song' ? songs.get(s.id)?.cover : undefined;
  const d = outlineOf(s);
  const turnOver = () => {
    playSfx('sticker-flip');
    menuPulse('select');
    flip();
  };
  const how =
    hints.mode === 'pad'
      ? 'Tilt it with the right stick'
      : hints.mode === 'keyboard'
        ? ''
        : hints.mode === 'touch'
          ? 'Drag to spin it'
          : 'Move to tilt it, drag to spin it';

  return (
    <Dialog
      title={secret ? 'Secret sticker' : 'Sticker'}
      variant="page"
      className={`sticker-hold ${dark ? 'dark' : ''}`}
      hints={hints}
      headEnd={several && <span className="num">{`${index + 1} of ${list.length}`}</span>}
      closeLabel="Put it back"
      onClose={onClose}
      actions={[
        { id: 'sticker-flip', label: 'Turn it over', icon: FlipHorizontal2, ...keysOf('stickers.flip'), bar: false, run: turnOver },
        {
          id: 'sticker-wear',
          label: 'Wear it',
          icon: Shirt,
          ...keysOf('stickers.wear'),
          bar: false,
          disabled: s.finish < 0,
          run: () => onWear(s),
        },
        { id: 'sticker-lights', label: 'Lights', icon: Lightbulb, ...keysOf('stickers.lights'), bar: false, run: () => setDark((x) => !x) },
        {
          id: 'sticker-prev',
          label: 'Previous sticker',
          icon: ChevronLeft,
          ...keysOf('stickers.prev'),
          bar: false,
          disabled: !several,
          run: () => go(-1),
        },
        {
          id: 'sticker-next',
          label: 'Next sticker',
          icon: ChevronRight,
          ...keysOf('stickers.next'),
          bar: false,
          disabled: !several,
          run: () => go(1),
        },
        { id: CONFIRM_HINT, label: '', icon: ChevronRight, run: () => {} },
      ]}
    >
      <div className="sticker-hand" ref={body}>
        <div
          className="sticker-stage"
          {...handlers}
          tabIndex={secret ? 0 : -1}
          data-autofocus={secret ? '' : undefined}
          data-ring="none"
          role="group"
          aria-label={`${s.name}, ${finishName(finish)}`}
        >
          {several &&
            ([-1, 1] as const).map((way) => (
              <button
                key={way}
                type="button"
                className={`sticker-arrow ${way < 0 ? 'prev' : 'next'}`}
                data-action={way < 0 ? 'sticker-prev' : 'sticker-next'}
                data-sfx="none"
                data-nav-skip
                aria-label={way < 0 ? 'Previous sticker' : 'Next sticker'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => go(way)}
              >
                {way < 0 ? <ChevronLeft strokeWidth={ICON_STROKE} aria-hidden /> : <ChevronRight strokeWidth={ICON_STROKE} aria-hidden />}
                <Hint {...keysOf(way < 0 ? 'stickers.prev' : 'stickers.next')} {...hints} />
              </button>
            ))}
          <div className="sticker-turn" ref={turn}>
            <div className="sticker-front">
              <Sticker sticker={s} finish={finish} label={label} dim={locked && !secret} cover={cover} />
            </div>
            <div className="sticker-back">
              <svg viewBox="-8 -8 216 216" aria-hidden style={{ transform: 'scaleX(-1)' } as CSSProperties}>
                <path d={d} fill="#efeaf6" stroke="#efeaf6" strokeWidth={24} strokeLinejoin="round" />
                <path d={d} fill="none" stroke="#c9c1da" strokeWidth={2.5} strokeDasharray="7 6" />
              </svg>
              <div className="sticker-note">
                {s.finish < 0 ? (
                  <>
                    <b>Still blank</b>
                    Earn it and your date goes here
                  </>
                ) : (
                  <>
                    <b>{s.name}</b>
                    {s.date ? longDate(s.date) : ''}
                    <br />
                    {finishName(s.finish)}
                  </>
                )}
              </div>
            </div>
          </div>
          <p className="sticker-how">
            {locked ? <span className="tag">{secret ? 'Not found yet' : `${FINISHES[look]}: ${step.left || 'not yet'}`}</span> : how}
          </p>
        </div>
        <section className="sticker-info" aria-label={s.name}>
          <StickerState finish={s.finish} />
          <h2>{s.name}</h2>
          <p>
            {s.finish === GLOW
              ? `${s.got}. Printed in ink that glows: switch the lights off.`
              : secret
                ? 'There is a way to find this one. Other players may know it.'
                : s.finish < 0
                  ? s.next && `${s.next.goal}. ${s.next.words} so far.`
                  : `${s.got}.${s.date ? ` Earned on ${longDate(s.date)}.` : ''}`}
          </p>
          {s.finish >= 0 && <p className="sticker-check">{checkWords(s, checked, settings.postScores)}</p>}
          {!secret && (
            <div className="sticker-steps" role="group" aria-label="Finishes">
              {s.finishes.map((f) => (
                <button
                  key={f.finish}
                  type="button"
                  className={f.finish === look ? 'on' : ''}
                  aria-pressed={f.finish === look}
                  data-autofocus={f.finish === look ? '' : undefined}
                  data-sfx="move"
                  onFocus={() => usesFocus(getInputMode()) && lookAt(f.finish)}
                  onClick={() => lookAt(f.finish)}
                >
                  <Sticker sticker={s} finish={f.finish} label={f.label} cover={cover} />
                  <span>
                    <b>{FINISHES[f.finish]}</b>
                    <small>{f.goal}</small>
                  </span>
                  <em>{f.finish <= s.finish ? 'Yours' : f.left}</em>
                </button>
              ))}
            </div>
          )}
          <div className="sticker-acts">
            {s.finish >= 0 && (
              <button
                type="button"
                className="btn"
                data-action="sticker-wear"
                data-sfx="sticker-lift"
                data-nav-skip
                onClick={() => onWear(s)}
              >
                <Shirt strokeWidth={ICON_STROKE} aria-hidden />
                Wear it
                <Hint {...keysOf('stickers.wear')} {...hints} />
              </button>
            )}
            <button type="button" className="btn" data-action="sticker-flip" data-sfx="none" data-nav-skip onClick={turnOver}>
              <FlipHorizontal2 strokeWidth={ICON_STROKE} aria-hidden />
              Turn it over
              <Hint {...keysOf('stickers.flip')} {...hints} />
            </button>
            <button
              type="button"
              className="btn"
              data-action="sticker-lights"
              data-sfx={dark ? 'toggle-on' : 'toggle-off'}
              data-nav-skip
              aria-pressed={dark}
              onClick={() => setDark((x) => !x)}
            >
              <Lightbulb strokeWidth={ICON_STROKE} aria-hidden />
              {dark ? 'Lights on' : 'Lights off'}
              <Hint {...keysOf('stickers.lights')} {...hints} />
            </button>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
