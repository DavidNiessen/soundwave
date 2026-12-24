import { ArrowRight, Film, Flag, Home, ListMusic, Repeat, Target } from 'lucide-react';
import { useEffect, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import type { Results } from '@soundwave/core/game/GameSession';
import type { Settings } from '../game/settings';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { Hint, useActions, useHints } from './actions';
import { shownStars, isGold } from '@soundwave/core/game/scoring';
import { Figure, SceneGround, SongCard } from './MatchArt';
import { formatTime } from '../game/setlist';
import { confirmInput } from '../input/pads';
import { PART_ICON, PART_LABEL, Stars } from './icons';
import { Seg } from './Seg';
import { keysOf } from '../input/bindings';
import { clock, sectionAccuracy, timingWords, type RunDetail } from '../game/runDetail';
import { useStageCovered } from './useStageCovered';
import { FitTitle } from './FitTitle';
import { posterTitle } from './posterTitle';

/** One song of a set once it has been played (or skipped). */
export interface SetResult {
  song: SongMeta;
  results: Results | null;
  /** The best score before this run, when there was one. */
  best?: number;
  /** Its timing and sections, read from the run. */
  detail?: RunDetail;
  /** How the worst section went when it was last practiced (0..1). */
  practiced?: number;
  /** The result has been shown before: it comes back without its count and its stamps. */
  seen?: boolean;
}

const reducedMotion = () => document.documentElement.dataset.motion === 'reduced';

/**
 * Counts from 0 to `target` with an exponential ease-out (instantly with reduced motion), and says
 * whether it is still counting; `finish` jumps to the end.
 */
function useCountUp(target: number, ms = 1300, delay = 0, still = false) {
  const [value, setValue] = useState(() => (still || reducedMotion() ? target : 0));
  const [done, setDone] = useState(() => still || reducedMotion());
  useEffect(() => {
    if (done) return setValue(target);
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - start) / ms));
      setValue(Math.round(target * (1 - Math.pow(2, -10 * p))));
      if (p > 0 && p < 0.75) playSfx('count');
      if (p < 1) raf = requestAnimationFrame(tick);
      else setDone(true);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, delay, done]);
  return { value, done, finish: () => setDone(true) };
}

interface Props {
  song: SongMeta;
  /** "Lead, Expert". */
  subtitle: string;
  results: Results;
  /** The part it was played on: that band member stands beside the score. */
  part: Part;
  best?: number;
  detail?: RunDetail;
  practiced?: number;
  seen?: boolean;
  /** Plays the worst section on its own. */
  onPractice(): void;
  /** Position in the set, from 1, and its size. */
  position: number;
  total: number;
  /** The song that follows, if any. */
  next?: SongMeta;
  /** Its best accuracy so far (undefined: not played yet). */
  nextBest?: number;
  /** The part the next song is played on, the parts it has, and changing it (between songs of a set). */
  nextPart?: Part;
  nextParts?: Part[];
  onNextPart?(part: Part): void;
  settings: Settings;
  onRetry(): void;
  onNext(): void;
  /** Ends the set here (only offered while songs remain). */
  onEnd(): void;
}

export function ResultsScreen({
  song,
  subtitle,
  results: r,
  part,
  best,
  detail,
  practiced,
  seen = false,
  onPractice,
  position,
  total,
  next,
  nextBest,
  nextPart,
  nextParts,
  onNextPart,
  settings,
  onRetry,
  onNext,
  onEnd,
}: Props) {
  const hints = useHints(settings);
  const newBest = r.score > 0 && (best === undefined || r.score > best);
  useStageCovered();
  const score = useCountUp(r.score, 1300, 0, seen);
  const [skipped, setSkipped] = useState(seen);
  /** A press anywhere shows the whole result at once. */
  const skip = () => {
    if (score.done) return;
    score.finish();
    setSkipped(true);
  };
  // (The crowd has already had its say: it claps through the finale before this screen comes up.)
  // The stars land one by one (see .results-stars in styles.css); each rings a little higher.
  useEffect(() => {
    if (skipped) return;
    const timers = Array.from({ length: shownStars(r.stars) }, (_, k) =>
      window.setTimeout(
        () => {
          playSfx('star', { index: k });
          menuPulse('star');
        },
        250 + k * 140 + 120,
      ),
    );
    if (newBest)
      timers.push(
        window.setTimeout(() => {
          playSfx('best');
          menuPulse('select');
        }, 1250),
      );
    return () => timers.forEach(clearTimeout);
  }, [r.stars, newBest, skipped]);

  const last = !next;
  // The next song's part: the left face button (or P) steps through the parts it has, 1 to 4 pick one.
  const choosing = !!next && !!nextPart && !!nextParts && !!onNextPart;
  const cyclePart = () => {
    if (!choosing || nextParts!.length < 2) return;
    playSfx('tab');
    menuPulse('tab-right');
    onNextPart!(nextParts![(nextParts!.indexOf(nextPart!) + 1) % nextParts!.length]);
  };
  // A song that is all one section is practiced by playing it again.
  const worst = detail && detail.sections.length > 1 && detail.worst !== undefined ? detail.sections[detail.worst] : undefined;
  const practiceLabel = practiced === undefined ? 'Practice your worst section' : 'Practice it again';
  const nextLabel = last ? (total > 1 ? 'Set summary' : 'Done') : 'Next song';
  useActions([
    ...(choosing
      ? [
          { id: 'next-part', label: 'Next part', icon: PART_ICON[nextPart!], ...keysOf('results.part'), run: cyclePart },
          ...PARTS.map((p, i) => ({
            id: `next-part-${p}`,
            label: PART_LABEL[p],
            icon: PART_ICON[p],
            ...keysOf(`results.part${i + 1}`),
            bar: false,
            run: () => nextParts!.includes(p) && onNextPart!(p),
          })),
        ]
      : []),
    ...(last ? [] : [{ id: 'end', label: 'End the set', icon: Flag, kbd: 'Escape', sfx: 'back', run: onEnd }]),
    { id: 'retry', label: 'Play again', icon: Repeat, ...keysOf('results.retry'), sfx: 'launch', bar: false, run: onRetry },
    ...(worst
      ? [{ id: 'practice', label: practiceLabel, icon: Target, ...keysOf('results.practice'), sfx: 'launch', bar: false, run: onPractice }]
      : []),
    {
      id: 'next',
      label: nextLabel,
      icon: last && total === 1 ? Home : ArrowRight,
      kbd: 'Enter',
      primary: true,
      bar: false,
      sfx: last ? undefined : 'launch',
      run: onNext,
    },
  ]);

  return (
    <>
      <SceneGround song={song} />
      <div className="page results" data-skipped={skipped || undefined} onPointerDown={skip}>
        <Figure who={part} className="results-figure" />
        <header className="results-head">
          <span className="wordmark">Soundwave</span>
          {total > 1 && (
            <span className="dark-tag">
              Song {position} of {total}
            </span>
          )}
        </header>
        <div className="results-body">
          <div className="results-told">
            <section className="results-main" aria-label="Result">
              <p className="run-tag">
                {subtitle}
                {newBest && <b>New best</b>}
                {isGold(r.stars) && <b className="gold">Gold stars</b>}
                {r.fullCombo && <b className="gold">Full combo</b>}
              </p>
              <FitTitle as="h1" className="results-title" title={song.title} artist={song.artist} />
              <p className="results-artist">{song.artist}</p>
              <div className="results-score num" role="img" aria-label={`Score ${r.score.toLocaleString()}`}>
                {score.value.toLocaleString()}
              </div>
              <div className="results-line">
                <Stars n={r.stars} className="results-stars" />
                {best !== undefined && (
                  <span>{newBest ? `${(r.score - best).toLocaleString()} more than before` : `Your best is ${best.toLocaleString()}`}</span>
                )}
              </div>
            </section>

            <dl className="results-stats" aria-label="Details">
              {(
                [
                  ['Accuracy', `${Math.round(r.accuracy * 100)}%`],
                  ['Longest streak', r.bestStreak],
                  ['Perfect', r.counts.perfect],
                  ['Great', r.counts.great],
                  ['Good', r.counts.good],
                  ['Missed', r.counts.miss],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>

            {detail && <RunDetails detail={detail} practiced={practiced} />}
          </div>

          <div className="results-foot">
            {next && <SongCard song={next} accuracy={nextBest} />}
            <div className="results-next">
              {choosing && (
                // Out of controller navigation: Square (or P, or 1 to 4) changes it, so the buttons
                // never hold the focus that confirm and the action bar need.
                <div data-nav-skip>
                  <p className="results-ask">Next up: {posterTitle(next.title, next.artist)}. Your part:</p>
                  <Seg
                    label="Part for the next song"
                    value={nextPart!}
                    options={PARTS.map((p) => ({
                      value: p,
                      label: PART_LABEL[p],
                      disabled: !nextParts!.includes(p),
                      title: nextParts!.includes(p) ? undefined : `This song has almost no ${PART_LABEL[p].toLowerCase()}`,
                    }))}
                    onPick={(p) => onNextPart!(p)}
                  />
                </div>
              )}
              <BigButtons
                hints={hints}
                go={{ id: 'next', label: nextLabel, sfx: last ? undefined : 'launch', run: onNext }}
                again={{ id: 'retry', label: 'Play again', sfx: 'launch', run: onRetry }}
                practice={worst && { id: 'practice', label: practiceLabel, sfx: 'launch', run: onPractice }}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Whether the presses came early or late, and how each section of the song went. */
function RunDetails({ detail, practiced }: { detail: RunDetail; practiced?: number }) {
  const { timing, sections } = detail;
  const worst = sections.length > 1 && detail.worst !== undefined ? sections[detail.worst] : undefined;
  const most = timing ? Math.max(...timing.bins) : 1;
  if (!timing && sections.length < 2) return null;
  return (
    <div className="results-detail">
      {timing && (
        <section className="run-timing" aria-label="Your timing">
          <h2>Your timing</h2>
          <p className="run-detail-big">{timingWords(timing.medianMs)}</p>
          <div className="run-bins" aria-hidden>
            {timing.bins.map((n, i) => (
              <i key={i} className={i === (timing.bins.length - 1) / 2 ? 'mid' : undefined} style={{ ['--h' as string]: n / most }} />
            ))}
          </div>
          <p className="run-ends" aria-hidden>
            <span>Early</span>
            <span>Late</span>
          </p>
        </section>
      )}
      {sections.length > 1 && (
        <section className="run-sections" aria-label="Accuracy by section">
          <h2>{worst ? 'Your worst section' : 'Every section'}</h2>
          <p className="run-detail-big">
            {worst ? `${clock(worst.start)} to ${clock(worst.end)}, ${percent(sectionAccuracy(worst))}` : 'Not a note missed'}
            {practiced !== undefined && <b>Practiced: {percent(practiced)}</b>}
          </p>
          <ol className="run-bars">
            {sections.map((s) => {
              const words = `${clock(s.start)} to ${clock(s.end)}: ${percent(sectionAccuracy(s))}, ${s.hits} of ${s.notes} notes`;
              return (
                <li
                  key={s.start}
                  className={s === worst ? 'worst' : undefined}
                  style={{ ['--h' as string]: sectionAccuracy(s), flexGrow: s.end - s.start }}
                  title={words}
                  aria-label={words}
                />
              );
            })}
          </ol>
          <p className="run-ends" aria-hidden>
            <span>{clock(sections[0].start)}</span>
            <span>{clock(sections[sections.length - 1].end)}</span>
          </p>
        </section>
      )}
    </div>
  );
}

interface BigButton {
  id: string;
  label: string;
  sfx?: string;
  run(): void;
}

/** What comes next, where the focus starts, and doing it again. */
function BigButtons({
  hints,
  go,
  again,
  practice,
}: {
  hints: ReturnType<typeof useHints>;
  go: BigButton;
  again: BigButton;
  practice?: BigButton;
}) {
  return (
    <div className="results-buttons">
      <button type="button" className="btn big primary" data-action={go.id} data-sfx={go.sfx} data-autofocus onClick={go.run}>
        {go.label}
        <Hint kbd="Enter" pad={confirmInput(hints.style)} {...hints} />
      </button>
      <button type="button" className="btn big dark" data-action={again.id} data-sfx={again.sfx} onClick={again.run}>
        {again.label}
        <Hint {...keysOf('results.retry')} {...hints} />
      </button>
      {practice && (
        <button type="button" className="btn big dark" data-action={practice.id} data-sfx={practice.sfx} onClick={practice.run}>
          {practice.label}
          <Hint {...keysOf('results.practice')} {...hints} />
        </button>
      )}
    </div>
  );
}

interface SummaryProps {
  set: SetResult[];
  settings: Settings;
  onAgain(): void;
  /** Picks the songs of the next set. */
  onLibrary(): void;
  onReplays(): void;
  onDone(): void;
}

/** The whole set at the end: the total, every song's card with how it went, and what to do next. */
export function SummaryScreen({ set, settings, onAgain, onLibrary, onReplays, onDone }: SummaryProps) {
  const hints = useHints(settings);
  const played = set.filter((s) => s.results);
  const totalScore = played.reduce((t, s) => t + s.results!.score, 0);
  const stars = played.reduce((t, s) => t + shownStars(s.results!.stars), 0);
  // (No crowd here: it had its say at the end of each song.)
  useStageCovered();
  const score = useCountUp(totalScore, 1400, 300);

  const seconds = played.reduce((t, s) => t + s.song.duration, 0);
  const bests = played.filter((s) => s.results!.score > 0 && (s.best === undefined || s.results!.score > s.best)).length;

  useActions([
    { id: 'library', label: 'Pick new songs', icon: ListMusic, kbd: 'Enter', primary: true, bar: false, run: onLibrary },
    { id: 'again', label: 'Play the set again', icon: Repeat, ...keysOf('results.retry'), sfx: 'launch', bar: false, run: onAgain },
    { id: 'replays', label: 'Watch the replays', icon: Film, ...keysOf('results.replays'), run: onReplays },
    { id: 'done', label: 'Main menu', icon: Home, kbd: 'Escape', sfx: 'back', run: onDone },
  ]);

  return (
    <>
      <SceneGround />
      <div className="page results summary" data-skipped={score.done || undefined} onPointerDown={score.finish}>
        <Figure who="band" className="results-figure" />
        <header className="results-head">
          <span className="wordmark">Soundwave</span>
          <span className="dark-tag">
            {played.length} {played.length === 1 ? 'song' : 'songs'}, {formatTime(seconds)} played
          </span>
        </header>
        <div className="results-body">
          <section className="results-main" aria-label="The set">
            <h1 className="results-title">Set complete</h1>
            <div className="results-score num" role="img" aria-label={`Total score ${totalScore.toLocaleString()}`}>
              {score.value.toLocaleString()}
            </div>
            <div className="results-line">
              <Stars n={played.length ? Math.round(stars / set.length) : 0} className="results-stars" />
              <span>
                {stars} of {set.length * 5} stars{bests > 0 && `, ${bests} new ${bests === 1 ? 'best' : 'bests'}`}
              </span>
            </div>
          </section>
          <ol className="summary-list">
            {set.map((s, i) => {
              const newBest = s.results && s.results.score > 0 && (s.best === undefined || s.results.score > s.best);
              return (
                <li key={s.song.id} className={`summary-song ${s.results ? '' : 'skipped'}`} style={{ ['--i' as string]: i }}>
                  <SongCard song={s.song} accuracy={s.results?.accuracy ?? null}>
                    <span className="song-card-by">{s.results ? s.results.score.toLocaleString() : 'Skipped'}</span>
                  </SongCard>
                  {(newBest || s.results?.fullCombo) && (
                    <span className="summary-tags">
                      {newBest && <span className="tag hot">New best</span>}
                      {s.results?.fullCombo && <span className="tag gold">Full combo</span>}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <BigButtons
            hints={hints}
            go={{ id: 'library', label: 'Pick new songs', run: onLibrary }}
            again={{ id: 'again', label: 'Play the set again', sfx: 'launch', run: onAgain }}
          />
        </div>
      </div>
    </>
  );
}
