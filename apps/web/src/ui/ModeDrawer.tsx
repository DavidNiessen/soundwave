import { Check, ListChecks } from 'lucide-react';
import { useRef } from 'react';
import { percentThrough, toggled, type Modifier } from '../game/noMiss';
import { speedLabel, TOP_SPEED } from '../game/speedUp';
import { keysOf } from '../input/bindings';
import { Dialog } from './Dialog';
import { ICON_STROKE } from './icons';

type Mode = 'standard' | Modifier;
export const MODE_LABEL: Record<Mode, string> = { standard: 'Standard', 'no-miss': 'No Miss', 'speed-up': 'Speed Up' };

const MODES: { id: Mode; rule: string }[] = [
  { id: 'standard', rule: 'A miss breaks your streak, and the song plays on.' },
  { id: 'no-miss', rule: 'One miss and the song is over. A press with no note there counts too.' },
  { id: 'speed-up', rule: `Eight bars without a mistake and the song gets faster, up to ${TOP_SPEED}×.` },
];

/** The notes in the pictures: lane, and height from the bottom up. */
const NOTES = [0, 2, 1, 3, 0, 2].map((lane, i) => ({ lane, x: 30 + lane * 62, y: 258 - i * 48 }));

/** Speed Up's notes: each comes faster than the one below it, with a longer trail and more room. */
const FAST = [
  { lane: 0, y: 264, trail: 0 },
  { lane: 2, y: 218, trail: 22 },
  { lane: 1, y: 158, trail: 48 },
  { lane: 3, y: 84, trail: 78 },
];

/**
 * A rule as a picture made of notes: one missed and the rest played on, the one that broke and
 * nothing after it, or notes that come faster and faster.
 */
function ModeArt({ mode }: { mode: Mode }) {
  return (
    <svg className="mode-art" viewBox="0 0 300 290" aria-hidden>
      {mode === 'speed-up' &&
        FAST.map(({ lane, y, trail }) => (
          <g key={lane} style={{ fill: `var(--lane-${lane})` }}>
            {trail > 0 && <rect className="trail" x={42 + lane * 62} y={y - trail} width="30" height={trail + 8} rx="8" />}
            <rect x={30 + lane * 62} y={y} width="54" height="20" rx="10" />
          </g>
        ))}
      {(mode === 'speed-up' ? [] : NOTES).map(({ lane, x, y }, i) => {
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
  modifiers: Modifier[];
  /** The best accuracy on the chosen part and difficulty (undefined: not played). */
  accuracy: number | undefined;
  /** The furthest No Miss run, with Speed Up when that is on too, 0..1 (undefined for a set of several songs, where each has its own). */
  furthest: number | undefined;
  /** The top speed a Speed Up run was finished at (0: none; undefined for a set, as above). */
  fastest: number | undefined;
  onModifiers(modifiers: Modifier[]): void;
  onClose(): void;
}

/**
 * The rules a set is played by, in a drawer over Ready up. Modifiers go on and off by themselves, so
 * the drawer stays open; Standard is what is left with none on, and a press on it clears them.
 */
export function ModeDrawer({ modifiers, accuracy, furthest, fastest, onModifiers, onClose }: Props) {
  const closeRef = useRef<() => void>(() => {});
  const record = (id: Mode) => {
    if (id === 'standard') return accuracy === undefined ? 'Not played yet' : `Best accuracy ${Math.round(accuracy * 100)}%`;
    if (id === 'speed-up') {
      if (fastest === undefined) return 'Each song of the set starts at its own speed';
      return fastest ? `Top speed ${speedLabel(fastest)}` : 'Not finished yet';
    }
    if (furthest === undefined) return 'Each song of the set starts over by itself';
    return furthest >= 1 ? 'Played to the end' : furthest > 0 ? `Best run ${percentThrough(furthest)}%` : 'Not played yet';
  };
  const isOn = (id: Mode) => (id === 'standard' ? modifiers.length === 0 : modifiers.includes(id));
  // Where the focus starts; it stays put as modifiers go on and off.
  const first = useRef(modifiers[0] ?? 'standard').current;
  return (
    <Dialog
      title="Game mode"
      className="mode-drawer"
      onClose={onClose}
      closeLabel="Done"
      // The key that opened the drawer closes it too.
      actions={[
        {
          id: 'mode-close',
          label: 'Done',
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
            <h2 className="mode-title">
              Game mode <span>No Miss and Speed Up can both be on.</span>
            </h2>
            <div className="mode-row" role="group" aria-label="Game mode">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`poster mode-poster ${isOn(m.id) ? 'lit' : ''}`}
                  aria-pressed={isOn(m.id)}
                  data-autofocus={m.id === first ? '' : undefined}
                  onClick={() => onModifiers(m.id === 'standard' ? [] : toggled(modifiers, m.id))}
                >
                  <span className="tile-text">
                    <span className="tile-title">{MODE_LABEL[m.id]}</span>
                    <span className="tile-cap">{m.rule}</span>
                  </span>
                  <span className="mode-record">
                    {isOn(m.id) && <Check strokeWidth={ICON_STROKE} aria-hidden />}
                    {record(m.id)}
                  </span>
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
