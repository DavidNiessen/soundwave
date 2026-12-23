/**
 * The player's look (docs/specs/online-play.md, 4.2), on a bright page of its own: at every part
 * stands that part's band member, wearing each choice at once. The player chooses what they wear and
 * the finish of their instrument, tries it on at each part, and saves it to the server, where their
 * party sees it.
 */
import { Check, Dices, Palette, RotateCcw, Undo2 } from 'lucide-react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { PARTS, type Part } from '../chart/types';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { online } from '../net/client';
import type { Avatar } from '../net/protocol';
import { Hint, useHints, type Action } from './actions';
import { AvatarStand } from './AvatarPortrait';
import { Dialog } from './Dialog';
import { PART_ICON, PART_LABEL } from './icons';
import { Grooves } from './MatchArt';
import { Seg } from './Seg';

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
/** What a first choice starts the other two from. */
const START: Avatar = { top: '#ff4f9a', bottom: '#1b1530', finish: '#5df2d6' };
type Slot = keyof Avatar;
const SLOTS: { id: Slot; label: string; what: string }[] = [
  { id: 'top', label: 'Top', what: 'Shirt, jacket or dress' },
  { id: 'bottom', label: 'Bottom', what: 'Trousers or skirt' },
  { id: 'finish', label: 'Instrument', what: 'The finish of their instrument' },
];
const same = (a: Avatar | null, b: Avatar | null) => JSON.stringify(a) === JSON.stringify(b);

/** The look editor. `onClose` ends it, after asking about changes not saved. */
export function LookEditor({ part, settings, onClose }: { part: Part; settings: Settings; onClose(): void }) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  const saved = s.avatar;
  // null: the band member's own look (nothing chosen).
  const [look, setLook_] = useState<Avatar | null>(saved);
  const [shown, setShown] = useState(part);
  const [slot, setSlot] = useState<Slot>('top');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const dirty = !same(look, saved);

  /** Goes up when the figure should turn round once, to show a whole new look. */
  const [spin, setSpin] = useState(0);
  const setLook = (l: Avatar | null) => {
    setLook_(l);
    setNote(null);
  };
  const pick = (color: string) => setLook({ ...(look ?? START), [slot]: color });
  const step = <T,>(list: T[], at: T, by: number) => list[(list.indexOf(at) + by + list.length) % list.length];
  const nextSlot = () =>
    setSlot(
      step(
        SLOTS,
        SLOTS.find((x) => x.id === slot)!,
        1,
      ).id,
    );
  const surprise = () => {
    const any = () => PALETTE[Math.floor(Math.random() * PALETTE.length)][0];
    setSpin((n) => n + 1);
    setLook({ top: any(), bottom: any(), finish: any() });
  };

  const save = async () => {
    setBusy(true);
    try {
      await online.saveAvatar(look);
      if (!asking) setNote(look ? 'Saved. Your party sees it at your part.' : 'Saved. Your band member plays in their own look.');
      return true;
    } catch (e) {
      setNote((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** The player answered the question: the page may go now. */
  const answered = useRef(false);
  const closePage = useRef(() => {});
  const finish = () => {
    answered.current = true;
    setAsking(false);
    closePage.current();
  };

  const actions: Action[] = [
    { id: 'look-save', label: 'Save', icon: Check, ...keysOf('look.save'), bar: false, run: () => void save() },
    {
      id: 'look-part',
      label: 'Try it on at the next part',
      icon: PART_ICON[shown],
      ...keysOf('look.part'),
      bar: false,
      run: () => setShown(step(PARTS, shown, 1)),
    },
    { id: 'look-slot', label: 'Colour the next thing', icon: Palette, ...keysOf('look.slot'), bar: false, run: nextSlot },
    { id: 'look-random', label: 'Surprise me', icon: Dices, ...keysOf('look.random'), bar: false, run: surprise },
    { id: 'look-undo', label: 'Undo changes', icon: Undo2, ...keysOf('look.undo'), bar: false, run: () => setLook(saved) },
    { id: 'look-own', label: 'Their own look', icon: RotateCcw, ...keysOf('look.own'), bar: false, run: () => setLook(null) },
  ];

  const current = SLOTS.find((x) => x.id === slot)!;
  const noFinish = slot === 'finish' && shown === 'vocals';
  return (
    <>
      <Dialog
        title="Your look"
        variant="page"
        className="bright look-page"
        hints={hints}
        backText="Back"
        actions={actions}
        onClose={onClose}
        mayClose={() => {
          if (!dirty || answered.current) return true;
          setAsking(true);
          return false;
        }}
        headEnd={
          <>
            <button type="button" className="btn" data-action="look-random" onClick={surprise}>
              Surprise me
              <Hint {...keysOf('look.random')} {...hints} />
            </button>
            <button type="button" className="btn" data-action="look-undo" disabled={!dirty} onClick={() => setLook(saved)}>
              Undo
              <Hint {...keysOf('look.undo')} {...hints} />
            </button>
          </>
        }
      >
        {(close) => {
          closePage.current = close;
          return (
            <>
              <div className="song-scene" aria-hidden>
                <Grooves />
              </div>
              <div className="look-figure" aria-hidden>
                <AvatarStand part={shown} avatar={look} spin={spin} />
              </div>
              <section className="look-words">
                <h2 className="look-title">Your look</h2>
                <p className="look-lead">What your band member wears on stage. Everyone{s.info ? ` on ${s.info.name}` : ''} sees it too.</p>
                <h3 className="look-label">
                  Try it on at
                  <Hint {...keysOf('look.part')} {...hints} />
                </h3>
                <Seg
                  label="Try it on at"
                  value={shown}
                  options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p] }))}
                  onPick={setShown}
                />
                <h3 className="look-label">
                  What to colour
                  <Hint {...keysOf('look.slot')} {...hints} />
                </h3>
                <Seg label="What to colour" value={slot} options={SLOTS.map((x) => ({ value: x.id, label: x.label }))} onPick={setSlot} />
                <div className="look-colours" role="radiogroup" aria-label={current.what}>
                  {PALETTE.map(([color, name]) => (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={look?.[slot] === color}
                      aria-label={name}
                      title={name}
                      className={look?.[slot] === color ? 'on' : ''}
                      style={{ background: color }}
                      onClick={() => pick(color)}
                    />
                  ))}
                </div>
                {noFinish && <p className="look-note">A microphone has no finish to show. Try it on at another part.</p>}
                <ul className="look-now">
                  {SLOTS.map((x) => (
                    <li key={x.id}>
                      <span className={look ? '' : 'own'} style={look ? { background: look[x.id] } : undefined} aria-hidden />
                      {x.label}
                      {!look && <span className="sr-only">: their own</span>}
                    </li>
                  ))}
                </ul>
                <div className="look-buttons">
                  <button
                    type="button"
                    className="btn primary big"
                    data-action="look-save"
                    data-autofocus
                    disabled={!dirty || busy}
                    onClick={() => void save()}
                  >
                    {dirty ? 'Save' : 'Saved'}
                    <Hint {...keysOf('look.save')} {...hints} />
                  </button>
                  <button type="button" className="btn big" data-action="look-own" disabled={!look} onClick={() => setLook(null)}>
                    Their own look
                    <Hint {...keysOf('look.own')} {...hints} />
                  </button>
                </div>
                <p className="look-note" role="status">
                  {note}
                </p>
              </section>
            </>
          );
        }}
      </Dialog>

      {asking && (
        <Dialog title="Save your look" variant="card" closeLabel="Keep editing" onClose={() => setAsking(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Save your look?</h2>
              <p className="hint">You changed it and have not saved it yet.</p>
              <button type="button" className="btn primary big" data-autofocus onClick={() => void save().then((ok) => ok && finish())}>
                Save
              </button>
              <button type="button" className="btn" data-sfx="back" onClick={finish}>
                Leave it as it was
              </button>
              <button type="button" className="btn" onClick={close}>
                Keep editing
              </button>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
