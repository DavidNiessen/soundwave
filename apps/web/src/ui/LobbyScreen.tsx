import { ArrowLeft, Gauge, ListChecks, Settings as SettingsIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { analysisManager } from '../analysis/manager';
import { chartRating } from '../game/chartRating';
import { ChartMeter } from './ChartMeter';
import { DIFFICULTIES, lanesFor, PARTS, type Difficulty, type Part } from '@soundwave/core/chart/types';
import type { Settings } from '../game/settings';
import { partAmong, partFor, songParts, type Pick, type ThinParts } from '../game/setlist';
import { noMissKey, noMissRecord, percentThrough, runKey, type Modifier } from '../game/noMiss';
import { PadGlyph } from '../input/glyphs';
import { TAB_EVENT } from '../input/menuNav';
import { confirmInput } from '../input/pads';
import { playSfx } from '../audio/sfx';
import { menuPulse } from '../input/rumble';
import type { BestScore, SongMeta } from '../storage/db';
import { Hint, useActions, useHints } from './actions';
import { HoldButton } from './HoldButton';
import { DIFFICULTY_LABEL, PART_ICON, PART_LABEL } from './icons';
import { Figure, Grooves, Hex } from './MatchArt';
import { speedLabel, topSpeed } from '../game/speedUp';
import { MODE_LABEL, ModeDrawer } from './ModeDrawer';
import { PageHead } from './PageHead';
import { useLean } from './useLean';
import { useStageCovered } from './useStageCovered';
import { useSlide } from './useSlide';
import { posterTitle } from './posterTitle';
import { keysOf } from '../input/bindings';

interface Props {
  songs: SongMeta[];
  pick: Pick;
  /** Per song, the parts it hardly has: a part no song of the set has cannot be chosen. */
  thin: ThinParts;
  scores: BestScore[];
  settings: Settings;
  onPick(pick: Pick): void;
  /** What changes the rules of the set. */
  modifiers: Modifier[];
  onModifiers(modifiers: Modifier[]): void;
  onStart(): void;
  onBack(): void;
  onSettings(): void;
}

/** Per song, its notes on each part at the chosen difficulty, as they are counted. */
type Counts = Record<string, Partial<Record<Part, number>> | undefined>;

/** What a song has almost none of, in a sentence. */
const PART_STUFF: Record<Part, string> = { vocals: 'vocals', lead: 'lead instrument', bass: 'bass', drums: 'drums' };

/** Ready up: who to play, how hard, and the button that starts the set. */
export function LobbyScreen({ songs, pick, thin, scores, settings, onPick, modifiers, onModifiers, onStart, onBack, onSettings }: Props) {
  const hints = useHints(settings);
  const [counts, setCounts] = useState<Counts>({});
  const [ratings, setRatings] = useState<Partial<Record<Part, number | null>>>({});
  const [modeOpen, setModeOpen] = useState(false);
  // The parts each song has: those it does not hardly have, less any without a note at this
  // difficulty (once counted).
  const own = (s: SongMeta) => songParts(s.id, thin).filter((p) => (counts[s.id]?.[p] ?? 1) > 0);
  // The part chosen here is the first song's: only the parts it has notes on can be chosen, and
  // the set starts on the chosen one, or on the first song's first part when it lacks that one (the
  // choice itself is kept for the next set). The songs after it follow the part where they have it
  // and can be changed between songs.
  const open = songs.length ? own(songs[0]) : [];
  const part = partFor(pick, open);
  // A song without the part is played on one it has instead.
  const partOf = (s: SongMeta) => partAmong(part, own(s));

  // The notes each song has on each of its parts, at the chosen difficulty.
  useEffect(() => {
    let cancelled = false;
    setCounts({});
    setRatings({});
    const first: Partial<Record<Part, number | null>> = {};
    void (async () => {
      for (const s of songs) {
        const n: Partial<Record<Part, number>> = {};
        for (const p of songParts(s.id, thin)) {
          const chart = await analysisManager.chart(s.id, p, pick.difficulty).catch(() => undefined);
          if (cancelled) return;
          n[p] = chart?.notes.length ?? 0;
          if (s === songs[0] && chart) first[p] = chartRating(chart);
        }
        if (s === songs[0]) setRatings(first);
        setCounts((c) => ({ ...c, [s.id]: n }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [songs, pick.difficulty, thin]);

  // Shoulder buttons (Q and E) step through the difficulties.
  useEffect(() => {
    const onTab = (e: Event) => {
      // The drawer lies over the difficulties.
      if (modeOpen) return;
      const d = (e as CustomEvent<number>).detail;
      const i = DIFFICULTIES.indexOf(pick.difficulty) + d;
      if (i < 0 || i >= DIFFICULTIES.length) return;
      playSfx('tab');
      menuPulse(d < 0 ? 'tab-left' : 'tab-right');
      onPick({ ...pick, difficulty: DIFFICULTIES[i] });
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, [pick, onPick, modeOpen]);

  // The top face button (Triangle, Y, X on a Switch pad) steps to the next part the set has, round and round.
  const nextPart = () => {
    if (open.length < 2) return;
    playSfx('tab');
    menuPulse('tab-right');
    onPick({ ...pick, part: open[(open.indexOf(part) + 1) % open.length] });
  };

  // The left face button (Square, X, Y on a Switch pad) does the same for the difficulty.
  const nextDifficulty = () => {
    playSfx('tab');
    menuPulse('tab-right');
    onPick({ ...pick, difficulty: DIFFICULTIES[(DIFFICULTIES.indexOf(pick.difficulty) + 1) % DIFFICULTIES.length] });
  };

  // The records in the game modes, for a set of one (each song of a longer set has its own).
  const key = songs.length === 1 ? runKey(songs[0].id, part, pick.difficulty) : undefined;
  const furthest = key ? noMissRecord(noMissKey(key, modifiers)).best : undefined;
  const fastest = key ? topSpeed(key) : undefined;
  const captions: Record<Modifier, string> = {
    'no-miss': !furthest ? 'One miss ends the song' : furthest >= 1 ? 'Played to the end' : `Best run ${percentThrough(furthest)}%`,
    'speed-up': fastest ? `Top speed ${speedLabel(fastest)}` : 'Clean playing speeds it up',
  };
  const modeNames = modifiers.length ? modifiers.map((m) => MODE_LABEL[m]) : ['Standard'];

  useActions([
    { id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', bar: false, run: onBack },
    { id: 'part-next', label: 'Next part', icon: PART_ICON[part], ...keysOf('lobby.part'), bar: false, run: nextPart },
    { id: 'difficulty-next', label: 'Next difficulty', icon: Gauge, ...keysOf('lobby.difficulty'), bar: false, run: nextDifficulty },
    ...PARTS.map((p, i) => ({
      id: `part-${p}`,
      label: PART_LABEL[p],
      icon: PART_ICON[p],
      ...keysOf(`lobby.part${i + 1}`),
      bar: false,
      run: () => open.includes(p) && onPick({ ...pick, part: p }),
    })),
    { id: 'mode', label: 'Game mode', icon: ListChecks, ...keysOf('lobby.mode'), bar: false, run: () => setModeOpen(true) },
    { id: 'settings', label: 'Settings', icon: SettingsIcon, ...keysOf('lobby.settings'), run: onSettings },
  ]);

  const pad = hints.mode === 'pad';
  useStageCovered();
  const lean = useLean('.figure');
  const diffRow = useSlide<HTMLDivElement>(pick.difficulty);
  const known = songs.every((s) => counts[s.id] !== undefined);
  const notesOf = (s: SongMeta) => {
    const p = partOf(s);
    return counts[s.id] === undefined ? undefined : p ? (counts[s.id]?.[p] ?? 0) : 0;
  };
  /** A part's notes over the whole set, and the best accuracy on it, at the chosen difficulty. */
  const notesOn = (p: Part) => songs.reduce((t, s) => t + (counts[s.id]?.[p] ?? 0), 0);
  const bestOn = (p: Part) => {
    const mine = scores.filter((b) => b.part === p && b.difficulty === pick.difficulty && songs.some((s) => s.id === b.songId));
    return mine.length ? Math.max(...mine.map((b) => b.accuracy)) : undefined;
  };
  const playable = songs.filter((s) => (notesOf(s) ?? 0) > 0).length;
  return (
    <div className="page lobby">
      <PageHead title="Who are you playing?" hints={hints} onBack={onBack}>
        <ol className="lobby-songs" aria-label="Setlist">
          {songs.map((s, i) => {
            const skipped = notesOf(s) === 0;
            return (
              <li
                key={s.id}
                className={skipped ? 'skipped' : ''}
                title={skipped ? 'No notes found. This song will be skipped.' : undefined}
              >
                <span className="num-tag" aria-hidden>
                  {i + 1}
                </span>
                <span className="lobby-song">{posterTitle(s.title, s.artist)}</span>
                {skipped && <span className="lobby-skip">skipped, no notes</span>}
              </li>
            );
          })}
        </ol>
      </PageHead>
      <div className="lobby-body">
        <section className="ready-panel" data-nav-group="ready" aria-label="Part and difficulty">
          <h2 className="sr-only" id="part-label">
            Part
          </h2>
          <div className="who-line">
            {/* On a controller this button steps through the band. */}
            {pad && (
              <span className="pick-hint" aria-hidden>
                <PadGlyph input={keysOf('lobby.part').pad ?? 'b3'} style={hints.style} />
              </span>
            )}
            <div className="who-row" ref={lean} role="radiogroup" aria-labelledby="part-label">
              {PARTS.map((p, i) => {
                const on = part === p;
                const off = !open.includes(p);
                const why = `${songs.length === 1 ? 'This song has' : 'The first song has'} no ${PART_STUFF[p]}`;
                return (
                  <button
                    key={p}
                    type="button"
                    className={`poster who ${on ? 'lit' : ''}`}
                    style={{ ['--i' as string]: i }}
                    data-on={on}
                    data-action={`part-${p}`}
                    role="radio"
                    aria-checked={on}
                    disabled={off}
                    title={off ? why : undefined}
                    aria-label={off ? `${PART_LABEL[p]}: not available. ${why}.` : undefined}
                    onClick={() => onPick({ ...pick, part: p })}
                  >
                    <Grooves />
                    <Figure who={p} />
                    <span className="tile-text">
                      <span className="tile-title">{PART_LABEL[p]}</span>
                      {!off && <ChartMeter value={ratings[p]} label={'Difficulty · ' + songs[0].title} />}
                      <span className="tile-cap">{off ? why : known ? `${notesOn(p).toLocaleString()} notes` : 'Counting notes…'}</span>
                    </span>
                    {!off && (
                      <Hex
                        value={bestOn(p)}
                        label={bestOn(p) === undefined ? 'Not played yet' : `Best accuracy ${Math.round(bestOn(p)! * 100)} percent`}
                      />
                    )}
                    {!off && <Hint kbd={keysOf(`lobby.part${i + 1}`).kbd} mode={pad ? 'touch' : hints.mode} style={hints.style} />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="start-line">
            <h2 className="sr-only" id="diff-label">
              Difficulty
            </h2>
            <div className="pick-line">
              {pad && (
                <span className="pick-hint" aria-hidden>
                  <PadGlyph input={keysOf('lobby.difficulty').pad ?? 'b2'} style={hints.style} />
                </span>
              )}
              <div className="diff-row slide" ref={diffRow} role="radiogroup" aria-labelledby="diff-label">
                <span className="sel" aria-hidden />
                {DIFFICULTIES.map((d: Difficulty) => {
                  const on = pick.difficulty === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`choice diff ${on ? 'on' : ''}`}
                      data-on={on}
                      role="radio"
                      aria-checked={on}
                      onClick={() => onPick({ ...pick, difficulty: d })}
                    >
                      <span>{DIFFICULTY_LABEL[d]}</span>
                      <span className="diff-lanes">{lanesFor(d)} lanes</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              className={`mode-button ${modifiers.length ? 'on' : ''}`}
              aria-haspopup="dialog"
              aria-label={`Game mode: ${modeNames.join(' and ')}`}
              data-action="mode"
              onClick={() => setModeOpen(true)}
            >
              <span className="mode-button-text">
                {modeNames.map((name, i) => (
                  <span key={name} className="mode-button-name">
                    {i > 0 && '+ '}
                    {name}
                  </span>
                ))}
                {/* With several on, their names take the room; the records are in the drawer. */}
                {modifiers.length < 2 && (
                  <span className="mode-button-cap">{modifiers.length ? captions[modifiers[0]] : 'Change the rules'}</span>
                )}
              </span>
              <Hint {...keysOf('lobby.mode')} {...hints} />
            </button>

            <HoldButton
              label={`${PART_LABEL[part]}, ${DIFFICULTY_LABEL[pick.difficulty]}`}
              hint={!known ? 'Getting the charts ready…' : playable === 0 ? 'No notes on this part. Pick another one.' : 'Hold to start'}
              disabled={!known || playable === 0}
              glyph={pad ? <PadGlyph input={confirmInput(hints.style)} style={hints.style} /> : <Hint kbd="Enter" {...hints} />}
              glyphStyle={hints.style}
              onComplete={onStart}
            />
          </div>
        </section>
      </div>
      {modeOpen && (
        <ModeDrawer
          modifiers={modifiers}
          accuracy={bestOn(part)}
          furthest={furthest}
          fastest={fastest}
          onModifiers={onModifiers}
          onClose={() => setModeOpen(false)}
        />
      )}
    </div>
  );
}
