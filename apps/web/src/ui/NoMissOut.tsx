import { useEffect, useRef } from 'react';
import { percentThrough } from '../game/noMiss';
import { speedLabel } from '../game/speedUp';
import { keysOf } from '../input/bindings';
import { focusStart } from '../input/menuNav';
import { backInput } from '../input/pads';
import { Hint, type useHints } from './actions';

/** A No Miss run that ended: how far through the song it came, the furthest before it, and which try it was. */
export interface OutRun {
  at: number;
  best: number;
  tries: number;
  /** How fast the song had become, with Speed Up on too. */
  speed?: number;
}

interface Props {
  run: OutRun;
  song: string;
  /** The song is one of a set. */
  set: boolean;
  hints: ReturnType<typeof useHints>;
  onAgain(): void;
  /** The next song of the set (absent on the last one). */
  onSkip?(): void;
  onLeave(): void;
}

/** The end of a No Miss run: how far it came, against the best one, and going again in one press. */
export function NoMissOut({ run, song, set, hints, onAgain, onSkip, onLeave }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const at = percentThrough(run.at);
  const best = percentThrough(run.best);
  const further = run.at > run.best;
  useEffect(() => {
    focusStart(box.current!);
    // Tab stays on these buttons: the song's own controls are still there underneath.
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const all = Array.from(box.current!.querySelectorAll<HTMLElement>('button'));
      const i = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
    };
    window.addEventListener('keydown', trap, true);
    return () => window.removeEventListener('keydown', trap, true);
  }, []);
  return (
    <div className="overlay out" data-modal="" ref={box}>
      <div className="out-body" role="dialog" aria-modal="true" aria-label={`Out at ${at} percent`}>
        <p className="out-song">
          {song}, try {run.tries}
          {run.speed !== undefined && `, at ${speedLabel(run.speed)}`}
        </p>
        <h2 className="out-title">
          Out at <b>{at}%</b>
        </h2>
        <div className="out-line" aria-hidden>
          <span className="out-fill" style={{ ['--at' as string]: run.at }} />
          {run.best > 0 && run.best < 1 && <span className="out-best" style={{ left: `${run.best * 100}%` }} />}
        </div>
        <p className="out-note">
          {run.best >= 1
            ? 'You have played this one to the end before.'
            : run.best <= 0
              ? 'One miss ends the song.'
              : further
                ? `Your furthest yet. It was ${best}% before.`
                : `Your best is ${best}%.`}
        </p>
        <div className="out-buttons">
          <button type="button" className="btn big primary" data-action="retry" data-autofocus onClick={onAgain}>
            Go again
            <Hint {...keysOf('results.retry')} {...hints} />
          </button>
          {onSkip && (
            <button type="button" className="btn big" onClick={onSkip}>
              Next song
            </button>
          )}
          <button type="button" className="btn big" data-action="leave" data-sfx="back" onClick={onLeave}>
            {set ? 'Leave the set' : 'Leave the song'}
            <Hint kbd="Escape" pad={backInput(hints.style)} {...hints} />
          </button>
        </div>
      </div>
    </div>
  );
}
