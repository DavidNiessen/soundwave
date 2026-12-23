import { ListChecks } from 'lucide-react';
import { useRef } from 'react';
import { percentThrough, type GameMode } from '../game/noMiss';
import { keysOf } from '../input/bindings';
import { Dialog } from './Dialog';

export const MODE_LABEL: Record<GameMode, string> = { standard: 'Standard', 'no-miss': 'No Miss' };

const MODES: { id: GameMode; rule: string }[] = [
  { id: 'standard', rule: 'A miss breaks your streak, and the song plays on.' },
  { id: 'no-miss', rule: 'One miss and the song is over. A press with no note there counts too.' },
];

/** The notes in the pictures: lane, and height from the bottom up. */
const NOTES = [0, 2, 1, 3, 0, 2].map((lane, i) => ({ lane, x: 30 + lane * 62, y: 258 - i * 48 }));

/** A rule as a picture made of notes: one missed and the rest played on, or the one that broke and nothing after it. */
function ModeArt({ mode }: { mode: GameMode }) {
  return (
    <svg className="mode-art" viewBox="0 0 300 290" aria-hidden>
      {NOTES.map(({ lane, x, y }, i) => {
        const fill = { fill: `var(--lane-${lane})` };
        if (mode === 'standard')
          return (
            <rect key={i} className={i === 2 ? 'gone' : ''} style={i === 2 ? undefined : fill} x={x} y={y} width="54" height="20" rx="10" />
          );
        if (i < 3) return <rect key={i} style={fill} x={x} y={y} width="54" height="20" rx="10" />;
        if (i > 3) return null;
        return (
          <g key={i} style={fill} transform={`translate(${x - 26} ${y - 14}) scale(1.6)`} strokeWidth="2.5">
            <path transform="rotate(-24 14 14)" d="M10 4H28L22 12 29 18 23 24H10A10 10 0 0 1 10 4Z" />
            <path transform="translate(34 6) rotate(22)" d="M4 0H20A10 10 0 0 1 20 20H-1L5 13-2 7Z" />
          </g>
        );
      })}
    </svg>
  );
}

interface Props {
  mode: GameMode;
  /** The best accuracy on the chosen part and difficulty (undefined: not played). */
  accuracy: number | undefined;
  /** The furthest No Miss run, 0..1 (undefined for a set of several songs, where each has its own). */
  furthest: number | undefined;
  onMode(mode: GameMode): void;
  onClose(): void;
}

/** The rules a set is played by, in a drawer over Ready up: a press on one takes it and closes the drawer. */
export function ModeDrawer({ mode, accuracy, furthest, onMode, onClose }: Props) {
  const closeRef = useRef<() => void>(() => {});
  const record = (id: GameMode) => {
    if (id === 'standard') return accuracy === undefined ? 'Not played yet' : `Best accuracy ${Math.round(accuracy * 100)}%`;
    if (furthest === undefined) return 'Each song of the set starts over by itself';
    return furthest >= 1 ? 'Played to the end' : furthest > 0 ? `Best run ${percentThrough(furthest)}%` : 'Not played yet';
  };
  return (
    <Dialog
      title="Game mode"
      className="mode-drawer"
      onClose={onClose}
      // The key that opened the drawer closes it too.
      actions={[
        {
          id: 'mode-close',
          label: 'Close',
          icon: ListChecks,
          ...keysOf('lobby.mode'),
          sfx: 'back',
          bar: false,
          run: () => closeRef.current(),
        },
      ]}
    >
      {(close) => {
        closeRef.current = close;
        return (
          <>
            <h2 className="mode-title">Game mode</h2>
            <div className="mode-row" role="radiogroup" aria-label="Game mode">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`poster mode-poster ${m.id === mode ? 'lit' : ''}`}
                  role="radio"
                  aria-checked={m.id === mode}
                  data-autofocus={m.id === mode ? '' : undefined}
                  onClick={() => {
                    onMode(m.id);
                    close();
                  }}
                >
                  <span className="tile-text">
                    <span className="tile-title">{MODE_LABEL[m.id]}</span>
                    <span className="tile-cap">{m.rule}</span>
                  </span>
                  <span className="mode-record">{record(m.id)}</span>
                  <ModeArt mode={m.id} />
                </button>
              ))}
            </div>
          </>
        );
      }}
    </Dialog>
  );
}
