import { ArrowRight, Flag, Home, Repeat } from 'lucide-react';
import { useEffect, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { PARTS, type Part } from '../chart/types';
import type { Results } from '../game/GameSession';
import type { Settings } from '../game/settings';
import { PadGlyph } from '../input/glyphs';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { Hint, useActions, useHints } from './actions';
import { Cover } from './Cover';
import { shownStars, isGold } from '../game/scoring';
import { Figure, SceneGround, SongCard } from './MatchArt';
import { ICON_STROKE, PART_ICON, PART_LABEL, Stars } from './icons';
import { keysOf } from '../input/bindings';
import { useStageCovered } from './useStageCovered';
import { useSlide } from './useSlide';

/** One song of a set once it has been played (or skipped). */
export interface SetResult {
  song: SongMeta;
  results: Results | null;
  /** The best score before this run, when there was one. */
  best?: number;
}

const reducedMotion = () => document.documentElement.dataset.motion === 'reduced';

/**
 * Counts from 0 to `target` with an exponential ease-out (instantly with reduced motion), and says
 * whether it is still counting; `finish` jumps to the end.
 */
function useCountUp(target: number, ms = 1300, delay = 0) {
  const [value, setValue] = useState(() => (reducedMotion() ? target : 0));
  const [done, setDone] = useState(reducedMotion);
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
  subtitle: string;
  results: Results;
  /** The part it was played on: that band member stands beside the score. */
  part: Part;
  best?: number;
  /** Position in the set, from 1, and its size. */
  position: number;
  total: number;
  /** The song that follows, if any. */
  next?: SongMeta;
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
  position,
  total,
  next,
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
  const score = useCountUp(r.score);
  const [skipped, setSkipped] = useState(false);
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
  const partRow = useSlide<HTMLDivElement>(nextPart ?? '');
  useActions([
    ...(choosing
      ? [
          { id: 'next-part', label: 'Next part', icon: PART_ICON[nextPart!], ...keysOf('results.part'), bar: false, run: cyclePart },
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
    { id: 'retry', label: 'Play again', icon: Repeat, ...keysOf('results.retry'), sfx: 'launch', run: onRetry },
    {
      id: 'next',
      label: last ? (total > 1 ? 'Set summary' : 'Done') : 'Next song',
      icon: last && total === 1 ? Home : ArrowRight,
      kbd: 'Enter',
      primary: true,
      sfx: last ? undefined : 'launch',
      run: onNext,
    },
  ]);

  return (
    <>
      <SceneGround song={song} />
      <div className="page results" data-skipped={skipped || undefined} onPointerDown={skip}>
        <Figure who={part} className="results-figure" />
        <div className="results-body">
          <section className="results-main" aria-label="Result">
            <div className="results-song">
              <Cover blob={song.cover} title={song.title} />
              <div>
                <h1 className="display results-title">{song.title}</h1>
                <p className="results-sub">
                  {subtitle}
                  {total > 1 && ` · song ${position} of ${total}`}
                </p>
              </div>
            </div>
            <Stars n={r.stars} className="results-stars" />
            <div className="results-score num" role="img" aria-label={`Score ${r.score.toLocaleString()}`}>
              {score.value.toLocaleString()}
            </div>
            <div className="results-tags">
              {newBest && <span className="tag hot">New best</span>}
              {isGold(r.stars) && <span className="tag gold">Gold stars</span>}
              {r.fullCombo && <span className="tag gold">Full combo</span>}
              {!newBest && best !== undefined && <span className="tag">Best {best.toLocaleString()}</span>}
            </div>
          </section>

          <section className="results-side" aria-label="Details">
            <dl className="results-stats">
              <div>
                <dt>Accuracy</dt>
                <dd>{Math.round(r.accuracy * 100)}%</dd>
              </div>
              <div>
                <dt>Best streak</dt>
                <dd>{r.bestStreak}</dd>
              </div>
              <div>
                <dt>Perfect</dt>
                <dd>{r.counts.perfect}</dd>
              </div>
              <div>
                <dt>Great</dt>
                <dd>{r.counts.great}</dd>
              </div>
              <div>
                <dt>Good</dt>
                <dd>{r.counts.good}</dd>
              </div>
              <div className="miss">
                <dt>Miss</dt>
                <dd>{r.counts.miss}</dd>
              </div>
              <div>
                <dt>Overdrives</dt>
                <dd>{r.overdriveActivations}</dd>
              </div>
              {r.releases.total > 0 && (
                <div>
                  <dt>Releases</dt>
                  <dd>
                    {r.releases.hit}/{r.releases.total}
                  </dd>
                </div>
              )}
              <div>
                <dt>Notes</dt>
                <dd>{r.totalNotes}</dd>
              </div>
            </dl>
            {next && (
              <div className="next-up">
                <span className="label">Next up</span>
                <SongCard song={next} accuracy={null} />
                <span className="song-text">
                  <span className="song-title">{next.title}</span>
                  <span className="song-artist">{next.artist}</span>
                </span>
                {choosing && (
                  // Out of controller navigation: Square (or P, or 1 to 4) changes it, so the buttons
                  // never hold the focus that confirm and the action bar need.
                  <div className="next-part" data-nav-skip>
                    <span className="label" id="next-part-label">
                      Part
                    </span>
                    {/* On a controller the button that steps through the row sits to its left. */}
                    <div className="pick-line">
                      {hints.mode === 'pad' && (
                        <span className="pick-hint" aria-hidden>
                          <PadGlyph input={keysOf('results.part').pad ?? 'b2'} style={hints.style} />
                        </span>
                      )}
                      <div className="part-row slide" ref={partRow} role="radiogroup" aria-labelledby="next-part-label">
                        <span className="sel" aria-hidden />
                        {PARTS.map((p, i) => {
                          const Icon = PART_ICON[p];
                          const on = nextPart === p;
                          const off = !nextParts!.includes(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              className={`choice part ${on ? 'on' : ''}`}
                              data-on={on}
                              data-action={`next-part-${p}`}
                              tabIndex={-1}
                              role="radio"
                              aria-checked={on}
                              disabled={off}
                              title={off ? `This song has almost no ${PART_LABEL[p].toLowerCase()}` : undefined}
                              onClick={() => onNextPart!(p)}
                            >
                              <Icon strokeWidth={ICON_STROKE} aria-hidden />
                              <span>{PART_LABEL[p]}</span>
                              {!off && hints.mode !== 'pad' && (
                                <Hint kbd={keysOf(`results.part${i + 1}`).kbd} mode={hints.mode} style={hints.style} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

interface SummaryProps {
  set: SetResult[];
  subtitle: string;
  onAgain(): void;
  onDone(): void;
}

/** The whole set at the end: every song's stars and score, and the totals. */
export function SummaryScreen({ set, subtitle, onAgain, onDone }: SummaryProps) {
  const played = set.filter((s) => s.results);
  const totalScore = played.reduce((t, s) => t + s.results!.score, 0);
  const stars = played.reduce((t, s) => t + shownStars(s.results!.stars), 0);
  // (No crowd here: it had its say at the end of each song.)
  useStageCovered();
  const score = useCountUp(totalScore, 1400, 300);

  useActions([
    { id: 'again', label: 'Play the set again', icon: Repeat, ...keysOf('results.retry'), sfx: 'launch', run: onAgain },
    { id: 'done', label: 'Done', icon: Home, kbd: 'Enter', primary: true, run: onDone },
  ]);

  return (
    <>
      <SceneGround />
      <div className="page results summary" data-skipped={score.done || undefined} onPointerDown={score.finish}>
        <Figure who="band" className="results-figure" />
        <div className="summary-body">
          <header className="summary-head">
            <h1 className="display">Set complete</h1>
            <p className="results-sub">{subtitle}</p>
          </header>
          <div className="summary-total">
            <div className="results-score num" role="img" aria-label={`Total score ${totalScore.toLocaleString()}`}>
              {score.value.toLocaleString()}
            </div>
            <p className="summary-stars">
              <span className="num">{stars}</span> of {set.length * 5} stars
            </p>
          </div>
          <ol className="summary-list">
            {set.map((s, i) => {
              const newBest = s.results && s.results.score > 0 && (s.best === undefined || s.results.score > s.best);
              return (
                <li key={s.song.id} className={`summary-song ${s.results ? '' : 'skipped'}`} style={{ ['--i' as string]: i }}>
                  <SongCard song={s.song} accuracy={s.results?.accuracy ?? null}>
                    <span className="song-card-by">{s.song.artist}</span>
                    {s.results ? (
                      <>
                        <Stars n={s.results.stars} />
                        <span className="num">{s.results.score.toLocaleString()}</span>
                      </>
                    ) : (
                      <span className="summary-skip">Skipped</span>
                    )}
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
        </div>
      </div>
    </>
  );
}
