/**
 * The player's look (docs/specs/online-play.md, 4.2), on a bright page of its own: who they are on
 * stage, large, playing, wearing each choice at once. The player picks a character, gives what it
 * wears and its instrument colours of their own, tries it at each part, and saves it to the server,
 * where their party sees it.
 */
import { Check, Dices, Palette, RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { TAB_EVENT } from '../input/menuNav';
import { online } from '@soundwave/client/client';
import type { Avatar, CharacterId } from '@soundwave/core/net/protocol';
import { DEFAULT_BAND } from '../render/players/roster';
import { dressed, useMyWorn } from '../storage/worn';
import { Hint, useHints, type Action } from './actions';
import { AvatarStand } from './AvatarPortrait';
import { Dialog } from './Dialog';
import { PART_ICON, PART_LABEL } from './icons';
import { Grooves } from './MatchArt';
import { characterOf, ROSTER } from './roster';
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
type Slot = 'top' | 'bottom' | 'finish';
const SLOTS: { id: Slot; label: string; what: string }[] = [
  { id: 'top', label: 'Top', what: 'Shirt, jacket or dress' },
  { id: 'bottom', label: 'Bottom', what: 'Trousers or skirt' },
  { id: 'finish', label: 'Instrument', what: 'The finish of their instrument' },
];
const same = (a: Avatar | null, b: Avatar | null) =>
  (['character', 'top', 'bottom', 'finish'] as const).every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

/** The look editor. `onClose` ends it, after asking about changes not saved. */
export function LookEditor({ part, settings, onClose }: { part: Part; settings: Settings; onClose(): void }) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  const saved = s.avatar;
  // null: nothing chosen, each part's own band member.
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
    // Without anything of the player's own it is no look.
    setLook_(l && Object.values(l).some(Boolean) ? l : null);
    setNote(null);
  };
  const worn = useMyWorn();
  const figure = useMemo(() => dressed(look, worn), [look, worn]);
  /** Who stands there now: the character chosen, or the part's own. */
  const who = characterOf(look?.character ?? DEFAULT_BAND[shown]);
  const pick = (color: string | undefined) => {
    const { [slot]: _, ...rest } = look ?? {};
    setLook(color ? { ...rest, [slot]: color } : rest);
  };
  const be = (character: CharacterId) => setLook({ ...look, character });
  const coloured = SLOTS.some((x) => look?.[x.id]);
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
    const other = ROSTER.filter((c) => c.id !== who.id);
    setLook({ character: other[Math.floor(Math.random() * other.length)].id, top: any(), bottom: any(), finish: any() });
  };

  const ownColours = () => setLook(look?.character ? { character: look.character } : null);

  const save = async () => {
    setBusy(true);
    try {
      await online.saveAvatar(look);
      if (!asking) setNote(look ? 'Saved. Your party sees you like this.' : 'Saved. Your part’s own band member plays for you.');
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

  /** The menus' tab keys and shoulder buttons go through the characters. */
  const turn = useRef((_by: number) => {});
  turn.current = (by) => {
    if (!asking) be(step(ROSTER, who, by).id);
  };
  useEffect(() => {
    const onTab = (e: Event) => turn.current((e as CustomEvent<number>).detail);
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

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
    { id: 'look-own', label: 'Their own colours', icon: RotateCcw, ...keysOf('look.own'), bar: false, run: ownColours },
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
                <AvatarStand part={shown} avatar={figure} spin={spin} />
              </div>
              <section className="look-words">
                <h2 className="look-title">Your look</h2>
                <p className="look-lead">
                  Who you are on stage, and what you wear. Everyone{s.info ? ` on ${s.info.name}` : ''} sees it too.
                </p>
                <h3 className="look-label">
                  <span aria-live="polite">{who.name}</span>
                  <Hint {...keysOf('menus.tabPrev')} {...hints} />
                  <Hint {...keysOf('menus.tabNext')} {...hints} />
                </h3>
                <div className="look-cast" role="radiogroup" aria-label="Your character">
                  {ROSTER.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={c.id === who.id}
                      aria-label={c.name}
                      title={c.name}
                      className={c.id === who.id ? 'on' : ''}
                      onClick={() => be(c.id)}
                    >
                      <img src={c.face} alt="" draggable={false} />
                    </button>
                  ))}
                </div>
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
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!look?.[slot]}
                    aria-label="Their own colour"
                    title="Their own colour"
                    className={`own ${look?.[slot] ? '' : 'on'}`}
                    onClick={() => pick(undefined)}
                  />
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
                  <button type="button" className="btn big" data-action="look-own" disabled={!coloured} onClick={ownColours}>
                    Their own colours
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
