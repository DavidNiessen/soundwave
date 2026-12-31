/**
 * After a song: the stickers it earned, on a card over the results. The first one turns over from
 * the finish it had to the one it has now; the others lie beneath it.
 */
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FINISHES, isEarned, type Finish, type Sticker as StickerData } from '@soundwave/core/game/stickers';
import { playSfx } from '../audio/sfx';
import type { Settings } from '../game/settings';
import { bound, keysOf, mouseInput, pressed } from '../input/bindings';
import { isTextField } from '../input/inputMode';
import { pads } from '../input/pads';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { Hint, useHints } from './actions';
import { ICON_STROKE } from './icons';
import { Sticker } from './Sticker';

export type Earned = { sticker: StickerData; was: Finish | -1 };

/** The results' stars and score come in first. */
const WAIT_MS = 1500;
const MORE = 3;

function words({ sticker: s, was }: Earned) {
  if (s.kind === 'secret') return `You found a secret: ${s.name}`;
  if (!isEarned(was) || !isEarned(s.finish)) return 'A new sticker';
  return s.finish > was ? `Your sticker turned ${FINISHES[s.finish].toLowerCase()}` : `Your sticker says ${s.label} now`;
}

interface Props {
  earned: Earned[];
  songs: ReadonlyMap<string, SongMeta>;
  settings: Settings;
  /** Picks one of them up. */
  onPick(index: number): void;
  onClose(): void;
}

export function StickerDrop({ earned, songs, settings, onPick, onClose }: Props) {
  const hints = useHints(settings);
  const [up, setUp] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setUp(true);
      playSfx('best');
      menuPulse('star');
    }, WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  const pick = useRef(onPick);
  pick.current = onPick;
  // It lies over a screen that has its own actions, so it listens for its key itself.
  useEffect(() => {
    if (!up) return;
    const open = () => {
      if (document.querySelector('[data-modal]')) return false;
      playSfx('sticker-lift');
      menuPulse('select');
      pick.current(0);
      return true;
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || isTextField(e.target) || !pressed(e, 'results.sticker')) return;
      if (open()) e.preventDefault();
    };
    const mouse = (e: MouseEvent) => {
      const input = mouseInput(e.button);
      if (input && input === bound('results.sticker').mouse && open()) e.preventDefault();
    };
    const release = pads.capture((e) => e.down && e.input === bound('results.sticker').pad && open());
    window.addEventListener('keydown', key);
    window.addEventListener('mousedown', mouse);
    return () => {
      release();
      window.removeEventListener('keydown', key);
      window.removeEventListener('mousedown', mouse);
    };
  }, [up]);

  const [first, ...rest] = earned;
  if (!up || !first) return null;
  const s = first.sticker;
  const cover = (x: StickerData) => (x.kind === 'song' ? songs.get(x.id)?.cover : undefined);
  return (
    <aside className="sticker-drop pane" aria-label="Stickers earned" role="status">
      <button type="button" className="icon-btn sticker-drop-close" data-sfx="back" data-nav-skip aria-label="Close" onClick={onClose}>
        <X strokeWidth={ICON_STROKE} aria-hidden />
      </button>
      <div className="sticker-flip">
        <div className="sticker-turned">
          <div className="sticker-front">
            <Sticker sticker={s} finish={first.was} cover={cover(s)} />
          </div>
          <div className="sticker-back">
            <Sticker sticker={s} cover={cover(s)} />
          </div>
        </div>
      </div>
      <div className="sticker-said">
        <h2>{words(first)}</h2>
        <p>{s.kind === 'song' ? `${s.name}: ${s.got?.toLowerCase()}` : s.got}</p>
        {rest.length > 0 && (
          <div className="sticker-more">
            {rest.slice(0, MORE).map(({ sticker: x }, i) => (
              <button
                key={x.key}
                type="button"
                data-ring="none"
                data-nav-skip
                data-sfx="sticker-lift"
                aria-label={`Pick up ${x.name}`}
                title={x.got}
                onClick={() => onPick(i + 1)}
              >
                <Sticker sticker={x} cover={cover(x)} />
              </button>
            ))}
            {rest.length > MORE && <span className="num">+{rest.length - MORE}</span>}
          </div>
        )}
        <button type="button" className="btn primary" data-sfx="sticker-lift" data-nav-skip onClick={() => onPick(0)}>
          Pick it up
          <Hint {...keysOf('results.sticker')} {...hints} />
        </button>
      </div>
    </aside>
  );
}
