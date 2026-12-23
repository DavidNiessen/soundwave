import { bound, keysOf } from '../input/bindings';
import {
  ArrowLeft,
  Circle,
  Gamepad2,
  ListChecks,
  Magnet,
  Menu,
  Pause,
  Play,
  Redo2,
  Repeat,
  Square,
  SquareDashedMousePointer,
  Undo2,
  Wrench,
  Zap,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { DIFFICULTIES, PARTS, type Chart } from '@soundwave/core/chart/types';
import { EditorController, parkEditor, RATES, takeParked, type EditorSnapshot } from '../editor/EditorController';
import { SNAP_NAME, SNAPS, type Snap } from '../editor/grid';
import type { Results } from '@soundwave/core/game/GameSession';
import { keyLabel, type Settings } from '../game/settings';
import { formatTime } from '../game/setlist';
import { PadGlyph } from '../input/glyphs';
import type { InputMode } from '../input/inputMode';
import { NAV_EVENT, TAB_EVENT, type Dir } from '../input/menuNav';
import { confirmInput, type GlyphStyle } from '../input/pads';
import type { SongMeta } from '../storage/db';
import { CONFIRM_HINT, keyName, useActions, useHints } from './actions';
import { Cover } from './Cover';
import {
  AskCard,
  CheckCard,
  CopyFromCard,
  EditorMenu,
  SelectionCard,
  selectionActions,
  TempoSheet,
  ToolsCard,
  type MenuAsk,
} from './EditorDialogs';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_ICON, PART_LABEL, Stars } from './icons';
import { PageBack } from './PageHead';
import { Seg } from './Seg';

interface Props {
  song: SongMeta;
  settings: Settings;
  /** How the last test play of this chart went. */
  tested?: Results;
  /** Plays a chart from the editor: the real game, from `startAt` seconds, and back here afterwards. */
  onTest(chart: Chart, startAt: number): void;
  onBack(): void;
}

type Open = 'menu' | 'selection' | MenuAsk | null;

/** A line of the controls legend: what to press, and what it does. */
function Legend({ rows }: { rows: [ReactNode, string][] }) {
  return (
    <ul className="legend">
      {rows.map(([keys, text], i) => (
        <li key={i}>
          <span className="legend-keys">{typeof keys === 'string' ? <Key>{keys}</Key> : keys}</span>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

const Key = ({ children }: { children: ReactNode }) => <kbd className="keycap-hint">{children}</kbd>;

/**
 * The mark on a control: how to reach it without pointing at it. A keycap for the keyboard and the
 * mouse, the controller's own symbol for a controller, nothing under a finger.
 */
/** A command's key (or two commands' keys, side by side) and controller button, for a Mark. */
function markOf(id: string, also?: string): { keys?: string; pad?: string } {
  const a = bound(id);
  const b = also ? bound(also) : null;
  const keys = [a.key, b?.key].filter((k): k is string => !!k).map(keyName);
  return { keys: keys.length ? keys.join(' ') : undefined, pad: (b?.pad ?? a.pad) || undefined };
}

function Mark({ keys, pad, mode, style }: { keys?: string; pad?: string; mode: InputMode; style: GlyphStyle }) {
  if (mode === 'touch') return null;
  if (mode === 'pad') return pad ? <PadGlyph input={pad} style={style} className="hint-glyph mark" /> : null;
  return keys ? <kbd className="keycap-hint mark">{keys}</kbd> : null;
}

const SNAP_WORD = { grid: 'Grid', sounds: 'Sounds', off: 'Off' } as const;

/** How the editor is worked with the input in use. */
function legendFor(mode: InputMode, style: GlyphStyle, lanes: number, settings: Settings): [ReactNode, string][] {
  // Every key and button below is the player's (see input/bindings), except moving, confirm and Enter.
  const pads = (...ids: string[]) =>
    ids
      .map((id) => bound(id).pad)
      .filter((p): p is string => !!p)
      .map((p, i) => <PadGlyph key={i} input={p} style={style} />);
  const keys = (...ids: string[]) =>
    ids
      .map((id) => bound(id).key)
      .filter((k): k is string => !!k)
      .map((k, i) => <Key key={i}>{keyName(k)}</Key>);
  /** A row only when something is bound to it. */
  const row = (shown: ReactNode[], what: string): [ReactNode, string][] => (shown.length ? [[<>{shown}</>, what]] : []);
  if (mode === 'pad') {
    const G = (input: string) => <PadGlyph input={input} style={style} />;
    const ok = confirmInput(style);
    return [
      [
        <>
          {G('b12')}
          {G('b15')}
        </>,
        'Move along the song and across the lanes',
      ],
      [G(ok), 'Set a note down, or take it away'],
      [
        <>
          {G(ok)}
          <span className="legend-plus">+</span>
          {G('b12')}
        </>,
        'Hold and move up for a long note',
      ],
      [G(ok), 'On a long note, or stretched into a tile: it must be let go there'],
      ...row(pads('editor.mark'), 'Mark a stretch, then press confirm to copy, repeat or delete it'),
      ...row(pads('editor.play'), 'Play from here'),
      ...row(pads('menus.tabPrev', 'menus.tabNext'), 'Coarser or finer grid'),
      ...row(pads('editor.barPrev', 'editor.barNext'), 'A bar back, a bar on'),
      [G('a3-'), 'Push to run through the song'],
      ...row(pads('editor.zoomOut', 'editor.zoomIn'), 'Zoom out, zoom in'),
      ...row(pads('editor.snapMode'), 'Notes snap to the grid, to sounds, or to nothing'),
      ...row(pads('editor.loop'), 'Loop the marked stretch'),
      ...row(pads('editor.undo'), 'Undo'),
      ...row(pads('editor.menu'), 'Menu: record, test play, tools, tempo, hold-and-release, and all of the above'),
    ];
  }
  if (mode === 'keyboard') {
    return [
      [
        <>
          <Key>↑</Key>
          <Key>↓</Key>
          <Key>←</Key>
          <Key>→</Key>
        </>,
        'Move along the song and across the lanes',
      ],
      [
        <>
          <Key>Enter</Key>
          {keys(...Array.from({ length: lanes }, (_, i) => `editor.lane${i + 1}`))}
        </>,
        'Set a note down, or take it away',
      ],
      [
        <>
          <Key>Enter</Key>
          <span className="legend-plus">+</span>
          <Key>↑</Key>
        </>,
        'Hold and move up for a long note',
      ],
      [<Key key="enter">Enter</Key>, 'On a long note, or stretched into a tile: it must be let go there'],
      [
        <>
          <Key>Shift</Key>
          <span className="legend-plus">+</span>
          <Key>↑</Key>
        </>,
        'Mark a stretch; Enter for what to do with it',
      ],
      ...row(keys('menus.tabPrev', 'menus.tabNext', 'editor.snapMode'), 'Coarser or finer grid; what notes snap to'),
      ...row(keys('editor.barNext', 'editor.barPrev'), 'A bar on, a bar back'),
      ...row(keys('editor.noteUp', 'editor.soundNext'), 'Move the notes later; to the next sound'),
      ...row(keys('editor.undo', 'editor.redo'), 'Undo, redo'),
      ...row(keys('editor.copy', 'editor.paste', 'editor.repeat', 'editor.quantize'), 'Copy, paste, repeat, snap to the grid'),
      ...row(keys('editor.phrase', 'editor.release', 'editor.loop'), 'Overdrive phrase; let go on time; loop'),
      ...row(keys('editor.record', 'editor.test', 'editor.menu'), 'Record; test play; menu'),
    ];
  }
  if (mode === 'touch') {
    return [
      ['Tap', 'Set a note down, or take it away'],
      ['Hold', 'Then drag up for a long note'],
      ['Tap', 'On a long note: it must be let go on time'],
      ['Drag', 'Move through the song; pinch to zoom'],
      ['Select', 'Drag a box round notes, then move, copy or delete them'],
      ['Record', 'Tap the lanes in time with the song'],
    ];
  }
  const laneKeys = (lanes === 5 ? settings.keys5 : settings.keys4).map(keyLabel).join(' ');
  return [
    ['Click', 'Set a note down, or take it away'],
    ['Drag', 'Up from a note, for a long one'],
    ['Click', 'On a long note: it must be let go on time'],
    ['Right-click', 'Take a note away'],
    ['Wheel', 'Move through the song; with Ctrl, zoom'],
    [
      <>
        <Key>Shift</Key>
        <span className="legend-plus">+</span>drag
      </>,
      'Box notes in, then drag them',
    ],
    ...row(keys(...Array.from({ length: lanes }, (_, i) => `editor.lane${i + 1}`)), 'Note in that lane, at the line'),
    ...row(keys('editor.snapMode', 'editor.loop'), 'What notes snap to; loop'),
    ...row(keys('editor.record'), `Record: play ${laneKeys} in time`),
  ];
}

const SNAP_HELP = {
  grid: 'Notes snap to the grid',
  sounds: 'Notes snap to sounds in the song',
  off: 'Notes go exactly where you put them',
} as const;

const GRID_WORD: Record<Snap, string> = {
  1: 'Quarters',
  2: 'Eighths',
  3: 'Eighth triplets',
  4: 'Sixteenths',
  6: 'Sixteenth triplets',
  8: 'Thirty-seconds',
};

const beatsWord = (n: number) => `${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'][n] ?? n} ${n === 1 ? 'beat' : 'beats'}`;

/** A tooltip with the key that does the same. */
const titled = (text: string, id: string) => {
  const key = bound(id).key;
  return key ? `${text} (${keyName(key)})` : text;
};

const saveText = (s: EditorSnapshot) => (s.save === 'saved' ? 'Saved' : 'Saving…');

/** The track editor: one chart of a song on its lanes, to be changed note by note or played in. */
export function EditorScreen({ song, settings, tested, onTest, onBack }: Props) {
  const hints = useHints(settings);
  const { mode, style } = hints;
  const [ctrl, setCtrl] = useState<EditorController | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [notice, setNotice] = useState('');
  const track = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  /** Set when the player leaves the editor: it is then closed for good instead of put aside. */
  const closing = useRef(false);

  // The editor itself: picked up again after a test play, with its history, or opened afresh.
  useEffect(() => {
    const c = takeParked(song.id) ?? new EditorController(song, settingsRef.current);
    closing.current = false;
    c.attach({
      track: track.current!,
      canvas: canvas.current!,
      overview: overview.current!,
      bar: bar.current!,
      time: time.current!,
      clock: clock.current!,
      status: status.current!,
    });
    if (c.snapshot().phase === 'loading') void c.load();
    // In development the editor can be reached from the console.
    if (import.meta.env.DEV) Object.assign(window, { __editor: c });
    setCtrl(c);
    return () => {
      c.detach();
      // Put aside rather than thrown away: it comes back with its history after a test play.
      if (closing.current) c.dispose();
      else parkEditor(c);
      setCtrl(null);
    };
  }, [song]);

  useEffect(() => ctrl?.applySettings(settings), [ctrl, settings]);

  // What is said in passing shows for a moment over the lanes.
  const noticeTimer = useRef(0);
  const say = (text: string) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 3600);
  };
  useEffect(() => {
    if (!ctrl) return;
    ctrl.onNotice = say;
    ctrl.onSelectionMenu = () => setOpen('selection');
    return () => clearTimeout(noticeTimer.current);
  }, [ctrl]);

  // Directions on the track move the cursor instead of the focus; Q and E (the shoulder buttons) change the grid.
  useEffect(() => {
    const el = track.current;
    if (!ctrl || !el) return;
    const onNav = (e: Event) => {
      e.preventDefault();
      ctrl.direction((e as CustomEvent<{ dir: Dir }>).detail.dir);
    };
    const onTab = (e: Event) => {
      if (document.querySelector('[data-modal]')) return;
      ctrl.stepSnap((e as CustomEvent<number>).detail < 0 ? -1 : 1);
    };
    el.addEventListener(NAV_EVENT, onNav);
    window.addEventListener(TAB_EVENT, onTab);
    return () => {
      el.removeEventListener(NAV_EVENT, onNav);
      window.removeEventListener(TAB_EVENT, onTab);
    };
  }, [ctrl]);

  const snap = useSyncExternalStore(ctrl?.subscribe ?? noSubscribe, ctrl?.snapshot ?? noSnapshot);
  const ready = snap?.phase === 'ready';
  const recording = !!snap?.recording;

  const leave = () => {
    closing.current = true;
    void ctrl?.flush();
    onBack();
  };
  const test = (fromStart = false) => {
    if (!ctrl || !ready) return;
    const { chart, startAt } = ctrl.testChart(fromStart);
    if (!chart.notes.length)
      return say(
        snap.stats.notes
          ? 'There are no notes from here on. Move back, or test play from the start.'
          : 'There is nothing to play yet. Set some notes down first.',
      );
    void ctrl.flush().then(() => onTest(chart, startAt));
  };
  const record = () => void ctrl?.startRecording();

  useActions(
    recording
      ? [
          // On a controller every other button is a lane: Options stops, as it pauses a song.
          {
            id: 'stop',
            label: 'Stop recording',
            icon: Square,
            ...(mode === 'pad' ? { pad: 'b9' } : { kbd: 'Escape' }),
            bar: false,
            sfx: 'none',
            run: () => ctrl?.stopRecording(),
          },
          { id: CONFIRM_HINT, label: '', icon: Circle, bar: false, run: () => {} },
        ]
      : [
          {
            id: 'back',
            label: snap?.selected || snap?.ranged ? 'Clear selection' : 'Back',
            icon: ArrowLeft,
            kbd: 'Escape',
            bar: false,
            sfx: 'back',
            run: () => (ctrl?.hasSelection ? ctrl.clearSelection() : leave()),
          },
          // What the confirm button does here, beside Back.
          { id: CONFIRM_HINT, label: snap?.selected || snap?.ranged ? 'Selection' : 'Note', icon: Circle, bar: false, run: () => {} },
          {
            id: 'mark',
            label: snap?.marking ? 'Stop marking' : 'Mark',
            icon: SquareDashedMousePointer,
            ...keysOf('editor.mark'),
            bar: false,
            disabled: !ready,
            sfx: 'none',
            run: () => ctrl?.toggleMark(),
          },
          {
            id: 'play',
            label: snap?.playing ? 'Pause' : 'Play',
            icon: snap?.playing ? Pause : Play,
            ...keysOf('editor.play'),
            bar: false,
            disabled: !ready,
            sfx: 'none',
            run: () => ctrl?.togglePlay(),
          },
          {
            id: 'record',
            label: 'Record',
            icon: Circle,
            ...keysOf('editor.record'),
            bar: false,
            disabled: !ready,
            sfx: 'none',
            run: record,
          },
          {
            id: 'phrase',
            label: 'Overdrive phrase',
            icon: Zap,
            ...keysOf('editor.phrase'),
            bar: false,
            disabled: !ready,
            sfx: 'none',
            run: () => ctrl?.togglePhrase(),
          },
          {
            id: 'release',
            label: 'Let go on time',
            icon: Zap,
            ...keysOf('editor.release'),
            bar: false,
            disabled: !ready,
            sfx: 'none',
            run: () => ctrl?.toggleRelease(),
          },
          {
            id: 'snap-mode',
            label: 'Snap to',
            icon: Magnet,
            ...keysOf('editor.snapMode'),
            bar: false,
            disabled: !ready,
            sfx: 'none',
            run: () => ctrl?.cycleSnapMode(),
          },
          {
            id: 'loop',
            label: 'Loop',
            icon: Repeat,
            ...keysOf('editor.loop'),
            bar: false,
            disabled: !ready,
            sfx: 'tab',
            run: () => ctrl?.setLoop(!snap.loop),
          },
          { id: 'menu', label: 'Menu', icon: Menu, ...keysOf('editor.menu'), bar: false, disabled: !ready, run: () => setOpen('menu') },
          {
            id: 'test',
            label: 'Test play',
            icon: Gamepad2,
            ...keysOf('editor.test'),
            bar: false,
            disabled: !ready || !snap.stats.notes,
            sfx: 'launch',
            run: () => test(),
          },
        ],
  );

  // The Draw and Select tools, and the bar for the selected notes, are for the mouse and touch. They
  // stay while the keyboard is in use too (Space to play, Ctrl+Z ...), which on a desktop goes with
  // the mouse; only a controller, which marks notes its own way, puts them away.
  const pointer = mode !== 'pad';

  // The head stays on one line: while what is in it is wider than the window, it gives things away
  // in steps (see data-tight in the styles). Measured again whenever its content or its width changes.
  const toolbar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = toolbar.current;
    if (!el) return;
    const fit = () => {
      let tight = 0;
      el.dataset.tight = '0';
      while (tight < 3 && el.scrollWidth > el.clientWidth + 1) el.dataset.tight = String(++tight);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [mode, style, ready]);
  const PartIcon = PART_ICON[snap?.part ?? 'vocals'];
  const legend = <Legend rows={legendFor(mode, style, snap?.lanes ?? 5, settings)} />;
  const snapIndex = snap ? SNAPS.indexOf(snap.snap) : 0;
  const nextRate = snap ? RATES[(RATES.indexOf(snap.rate as (typeof RATES)[number]) + 1) % RATES.length] : 1;

  return (
    <div className={`page editor ${recording ? 'is-recording' : ''}`} data-nav-off={recording ? '' : undefined}>
      <header className="editor-head" ref={toolbar} data-nav-skip inert={recording || undefined}>
        <PageBack hints={hints} onBack={leave} label="Back" />
        <Cover blob={song.cover} title={song.title} />
        <div className="editor-name">
          <h1 title={song.title}>{song.title}</h1>
          <p role="status">
            {ready
              ? `${snap.edited ? 'Your chart' : snap.hasAnalysis ? 'The game’s chart' : 'Not charted yet'}. ${saveText(snap)}`
              : song.artist}
          </p>
        </div>
        {/* Which chart: where room is short one button that opens the menu, elsewhere the choices themselves. */}
        <button type="button" className="ed-btn editor-chart-btn" disabled={!ready} onClick={() => setOpen('menu')}>
          <PartIcon strokeWidth={ICON_STROKE} aria-hidden />
          <span>
            {PART_LABEL[snap?.part ?? 'vocals']}, {DIFFICULTY_LABEL[snap?.difficulty ?? 'expert']}
          </span>
        </button>
        <Seg
          label="Part"
          value={snap?.part ?? 'vocals'}
          options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p], disabled: !ready }))}
          onPick={(p) => snap && void ctrl?.setChart(p, snap.difficulty)}
        />
        <Seg
          label="Difficulty"
          value={snap?.difficulty ?? 'expert'}
          options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d], disabled: !ready }))}
          onPick={(d) => snap && void ctrl?.setChart(snap.part, d)}
        />
        <div className="editor-end">
          <button
            type="button"
            className="ed-btn editor-undo"
            data-sfx="none"
            aria-label="Undo"
            title={titled('Undo', 'editor.undo')}
            disabled={!snap?.canUndo}
            onClick={() => ctrl?.undo()}
          >
            <Undo2 strokeWidth={ICON_STROKE} aria-hidden />
          </button>
          <button
            type="button"
            className="ed-btn editor-undo editor-redo"
            data-sfx="none"
            aria-label="Redo"
            title={titled('Redo', 'editor.redo')}
            disabled={!snap?.canRedo}
            onClick={() => ctrl?.redo()}
          >
            <Redo2 strokeWidth={ICON_STROKE} aria-hidden />
          </button>
          <button type="button" className="ed-btn" aria-label="Menu" disabled={!ready} onClick={() => setOpen('menu')}>
            <Menu strokeWidth={ICON_STROKE} aria-hidden />
            <span className="btn-label">Menu</span>
            <Mark {...markOf('editor.menu')} mode={mode} style={style} />
          </button>
          <button
            type="button"
            className="ed-btn go"
            data-sfx="launch"
            aria-label="Test play"
            disabled={!ready || !snap.stats.notes}
            onClick={() => test()}
          >
            <Gamepad2 strokeWidth={ICON_STROKE} aria-hidden />
            <span className="btn-label">Test play</span>
            {/* On a controller the menu's first button is the test play. */}
            {mode !== 'pad' && <Mark {...markOf('editor.test')} mode={mode} style={style} />}
          </button>
        </div>
      </header>

      <div className="editor-body">
        <aside className="editor-side editor-about" aria-label="This chart">
          <section className="pane light editor-now">
            <span className="dim">Edit position</span>
            <span className="num" ref={bar}>
              Bar 1
            </span>
            <span className="at" ref={time}>
              Beat 1, 0:00.0
            </span>
          </section>
          {ready && (
            <section className="pane light">
              <h2 className="pane-label">In this chart</h2>
              <dl className="editor-stats">
                <dt>Notes</dt>
                <dd>{snap.stats.notes.toLocaleString()}</dd>
                <dt>Long notes</dt>
                <dd>{snap.stats.long.toLocaleString()}</dd>
                <dt>Chords</dt>
                <dd>{snap.stats.chords.toLocaleString()}</dd>
                <dt>Overdrive phrases</dt>
                <dd>{snap.stats.phrases}</dd>
                {snap.stats.peak > 0 && (
                  <>
                    <dt>Most in a second</dt>
                    <dd>{snap.stats.peak}</dd>
                  </>
                )}
              </dl>
              {snap.issues > 0 && (
                <button type="button" className="btn small" data-nav-skip onClick={() => setOpen('check')}>
                  <ListChecks strokeWidth={ICON_STROKE} aria-hidden />
                  {snap.issues} worth a look
                </button>
              )}
              {tested && (
                <p className="editor-tested">
                  Last test play <Stars n={tested.stars} /> {Math.round(tested.accuracy * 100)}%
                </p>
              )}
            </section>
          )}
          {ready && (
            <section className="pane light">
              <h2 className="pane-label">Tempo</h2>
              <span className="editor-tempo">{snap.grid.bpm.toFixed(2).replace(/\.?0+$/, '')} BPM</span>
              <p>
                {snap.grid.mode === 'song' ? 'Follows the song.' : 'One tempo for the whole song.'} {beatsWord(snap.grid.beatsPerBar)} in a
                bar.
              </p>
              <button type="button" className="btn small" data-nav-skip onClick={() => setOpen('tempo')}>
                Tempo and bars
              </button>
            </section>
          )}
        </aside>

        <div
          ref={track}
          className="editor-track"
          tabIndex={0}
          role="application"
          aria-label={`${PART_LABEL[snap?.part ?? 'vocals']} chart, ${DIFFICULTY_LABEL[snap?.difficulty ?? 'expert']}. Arrow keys move through the song and across the lanes; Enter sets a note down or takes it away.`}
          data-ring="none"
          data-autofocus
          data-sfx="none"
        >
          <canvas ref={canvas} className="editor-canvas" />
          <span ref={status} className="sr-only" aria-live="polite" />
          {snap?.phase === 'loading' && (
            <div className="editor-wait" role="status">
              <span className="meter busy" aria-hidden>
                <span />
              </span>
              Opening the song…
            </div>
          )}
          {snap?.phase === 'error' && (
            <div className="editor-wait" role="alert">
              <p className="error">{snap.error}</p>
              <button type="button" className="btn" data-sfx="back" onClick={leave}>
                Back
              </button>
            </div>
          )}
          {ready && snap.stats.notes === 0 && !recording && (
            <p className="editor-empty">
              {mode === 'touch'
                ? 'Tap a lane to set down the first note.'
                : mode === 'mouse'
                  ? 'Click a lane to set down the first note.'
                  : 'Move to where the first note goes and press confirm.'}{' '}
              Or record: play the song and tap along.
            </p>
          )}
          {recording && (
            <div className="editor-rec" role="status">
              <span className="rec-dot" aria-hidden />
              Recording
              <span className="rec-how">
                {mode === 'touch'
                  ? 'Tap the lanes'
                  : mode === 'pad'
                    ? 'Play the lanes'
                    : `Play ${(snap.lanes === 5 ? settings.keys5 : settings.keys4).map(keyLabel).join(' ')}`}
              </span>
            </div>
          )}
          {notice && !recording && (
            <p className="editor-notice" role="status">
              {notice}
            </p>
          )}
          {ready && pointer && snap.selected > 0 && !recording && (
            <div className="editor-selbar" data-nav-skip role="toolbar" aria-label={`${snap.selected} notes selected`}>
              <span className="editor-selcount">
                {snap.selected} {snap.selected === 1 ? 'note' : 'notes'}
              </span>
              {selectionActions(ctrl!, snap).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="btn small"
                  data-sfx={a.id === 'delete' ? 'back' : undefined}
                  aria-label={a.label}
                  title={a.label}
                  disabled={a.disabled}
                  onClick={a.run}
                >
                  <a.icon strokeWidth={ICON_STROKE} aria-hidden />
                  <span className="btn-label">{a.short}</span>
                </button>
              ))}
              <button type="button" className="btn small" aria-label="More tools" title="More tools" onClick={() => setOpen('tools')}>
                <Wrench strokeWidth={ICON_STROKE} aria-hidden />
                <span className="btn-label">Tools</span>
              </button>
            </div>
          )}
        </div>

        <aside className="editor-side editor-tools" aria-label="Tools" data-nav-skip inert={recording || !ready || undefined}>
          <section className="pane light">
            <h2 className="pane-label">Snap</h2>
            <Seg
              label="What notes snap to"
              value={snap?.snapMode ?? 'grid'}
              options={(['grid', 'sounds', 'off'] as const).map((m) => ({
                value: m,
                label: SNAP_WORD[m],
                disabled: m === 'sounds' && ready && !snap.hasSounds,
                title: titled(SNAP_HELP[m], 'editor.snapMode'),
              }))}
              onPick={(m) => ctrl?.setSnapMode(m)}
            />
            <h2 className="pane-label">Grid</h2>
            <div className="editor-grid" role="group" aria-label={`Grid: ${snap ? SNAP_NAME[snap.snap] : ''}`}>
              <button
                type="button"
                className="btn"
                data-sfx="none"
                aria-label="Coarser grid"
                title="Coarser grid"
                disabled={snapIndex <= 0}
                onClick={() => ctrl?.stepSnap(-1)}
              >
                {mode === 'touch' ? '‹' : <Mark {...markOf('menus.tabPrev')} mode={mode} style={style} />}
              </button>
              <span className="value">{snap ? GRID_WORD[snap.snap] : ''}</span>
              <button
                type="button"
                className="btn"
                data-sfx="none"
                aria-label="Finer grid"
                title="Finer grid"
                disabled={snapIndex >= SNAPS.length - 1}
                onClick={() => ctrl?.stepSnap(1)}
              >
                {mode === 'touch' ? '›' : <Mark {...markOf('menus.tabNext')} mode={mode} style={style} />}
              </button>
            </div>
            {pointer && (
              <>
                <h2 className="pane-label">Tool</h2>
                <Seg
                  label="Tool"
                  value={snap?.tool ?? 'draw'}
                  options={[
                    { value: 'draw', label: 'Draw', title: 'Set notes down and take them away' },
                    { value: 'select', label: 'Select', title: 'Box notes in, then move, copy or delete them' },
                  ]}
                  onPick={(t) => ctrl?.setTool(t)}
                />
              </>
            )}
          </section>
          <section className="pane light">
            <h2 className="pane-label">Controls</h2>
            {legend}
          </section>
        </aside>
      </div>

      <footer className="editor-foot" data-nav-skip role="group" aria-label="Playback" inert={!ready || undefined}>
        <button
          type="button"
          className={`ed-btn ${snap?.playing && !recording ? 'on' : ''}`}
          data-sfx="none"
          aria-label={snap?.playing ? 'Pause' : 'Play from here'}
          disabled={recording}
          onClick={() => ctrl?.togglePlay()}
        >
          {snap?.playing && !recording ? (
            <Pause fill="currentColor" strokeWidth={0} aria-hidden />
          ) : (
            <Play fill="currentColor" strokeWidth={0} aria-hidden />
          )}
          <span className="btn-label">{snap?.playing && !recording ? 'Pause' : 'Play'}</span>
          <Mark {...markOf('editor.play')} mode={mode} style={style} />
        </button>
        <button
          type="button"
          className={`ed-btn ${recording ? 'live' : ''}`}
          data-sfx="none"
          aria-label={recording ? 'Stop recording' : 'Record'}
          aria-pressed={recording}
          onClick={() => (recording ? ctrl?.stopRecording() : record())}
        >
          {recording ? <Square fill="currentColor" strokeWidth={0} aria-hidden /> : <Circle className="rec" aria-hidden />}
          <span className="btn-label">{recording ? 'Stop' : 'Record'}</span>
          {/* On a controller every other button is a lane: Options stops, as it pauses a song. */}
          <Mark {...(recording ? { keys: 'Esc', pad: 'b9' } : markOf('editor.record'))} mode={mode} style={style} />
        </button>
        <button
          type="button"
          className={`ed-btn ${snap?.loop ? 'on' : ''}`}
          data-sfx="tab"
          aria-pressed={!!snap?.loop}
          aria-label="Loop the marked stretch"
          title="Loop: playback goes round the marked stretch"
          disabled={recording}
          onClick={() => ctrl?.setLoop(!snap.loop)}
        >
          <Repeat strokeWidth={ICON_STROKE} aria-hidden />
          <Mark {...markOf('editor.loop')} mode={mode} style={style} />
        </button>
        <button
          type="button"
          className="ed-btn"
          data-sfx="tab"
          aria-label={`Speed: ${snap?.rate ?? 1} times. Press to change.`}
          title="How fast the song plays here"
          disabled={recording}
          onClick={() => ctrl?.setRate(nextRate)}
        >
          <span className="dim">Speed</span>
          {snap?.rate ?? 1}x
        </button>
        <span className="editor-clock" ref={clock}>
          0:00
        </span>
        <canvas
          ref={overview}
          className="editor-overview"
          role="slider"
          tabIndex={0}
          aria-label="Position in the song"
          aria-valuemin={0}
          aria-valuemax={Math.round(snap?.duration ?? 0)}
          aria-valuenow={0}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            e.stopPropagation();
            ctrl?.overviewStep(e.key === 'ArrowLeft' ? -1 : 1);
          }}
        />
        <span className="editor-clock end">{formatTime(snap?.duration ?? 0)}</span>
      </footer>

      {ctrl && ready && open === 'menu' && (
        <EditorMenu
          ctrl={ctrl}
          snap={snap}
          hints={hints}
          legend={legend}
          onTest={test}
          onRecord={record}
          onAsk={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
      {ctrl && ready && open === 'tempo' && <TempoSheet ctrl={ctrl} snap={snap} mode={mode} onClose={() => setOpen(null)} />}
      {ctrl && ready && open === 'selection' && (
        <SelectionCard
          ctrl={ctrl}
          snap={snap}
          onTools={() => setOpen('tools')}
          onClose={() => setOpen((o) => (o === 'selection' ? null : o))}
        />
      )}
      {ctrl && ready && open === 'tools' && <ToolsCard ctrl={ctrl} snap={snap} onClose={() => setOpen(null)} />}
      {ctrl && ready && open === 'check' && (
        <CheckCard
          issues={ctrl.issues()}
          where={(pos) => {
            const bb = ctrl.grid.barBeat(pos);
            return `${bb.bar}.${bb.beat}`;
          }}
          onGo={(issue) => ctrl.jumpTo(issue.pos, issue.lane)}
          onClose={() => setOpen(null)}
        />
      )}
      {ctrl && ready && open === 'simplify' && snap.harder && (
        <AskCard
          title={`Simplify from ${DIFFICULTY_LABEL[snap.harder]}?`}
          hint={`${PART_LABEL[snap.part]} · ${DIFFICULTY_LABEL[snap.difficulty]} is written again as a simpler version of ${DIFFICULTY_LABEL[snap.harder]}: fewer notes, smaller chords, the same skeleton. Undo brings the old chart back while the editor stays open.`}
          yes="Simplify"
          onYes={() => void ctrl.simplifyFrom(snap.harder!)}
          onClose={() => setOpen(null)}
        />
      )}
      {ctrl && ready && open === 'easier' && (
        <AskCard
          title="Write the easier charts?"
          hint={`${snap.easier.map((d) => DIFFICULTY_LABEL[d]).join(', ')} of ${PART_LABEL[snap.part]} ${snap.easier.length === 1 ? 'is' : 'are'} written again from this chart, each a simpler version of the one above it. What is in them now is replaced; undo in each chart brings it back while the editor stays open.`}
          yes="Write them"
          onYes={() =>
            void ctrl
              .writeEasier()
              .then((done) => done.length && say(`Wrote ${done.map((d) => DIFFICULTY_LABEL[d]).join(', ')} from this chart.`))
          }
          onClose={() => setOpen(null)}
        />
      )}
      {ctrl && ready && open === 'copy-from' && <CopyFromCard ctrl={ctrl} snap={snap} onClose={() => setOpen(null)} />}
      {ctrl && ready && open === 'clear' && (
        <AskCard
          title="Clear the chart?"
          hint={`Every note of ${PART_LABEL[snap.part]} · ${DIFFICULTY_LABEL[snap.difficulty]} is taken away. Undo brings them back while the editor stays open.`}
          yes="Clear the chart"
          onYes={() => ctrl.clearChart()}
          onClose={() => setOpen(null)}
        />
      )}
      {ctrl && ready && open === 'revert' && (
        <AskCard
          title="Put back the game’s chart?"
          hint={`What you changed in ${PART_LABEL[snap.part]} · ${DIFFICULTY_LABEL[snap.difficulty]} is replaced by the chart the game wrote from the song. Undo brings your version back while the editor stays open.`}
          yes="Put it back"
          onYes={() => void ctrl.revert()}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

const noSubscribe = () => () => {};
const noSnapshot = () => null as unknown as EditorSnapshot;
