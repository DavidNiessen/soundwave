/**
 * The player's progress: the stickers they earned and can still earn (StickerCase.tsx), how much
 * they have played and what comes next, and each song they finished. All of it is worked out from
 * the history (packages/core/src/game/progress.ts and stickers.ts).
 */
import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { playSfx } from '../audio/sfx';
import { shownStars } from '@soundwave/core/game/scoring';
import {
  dateOfDay,
  dayOf,
  dayStreak,
  nextGoals,
  playsPerDay,
  progressOf,
  timeWords,
  valueWords,
  type Play,
  type Progress,
} from '@soundwave/core/game/progress';
import type { Collection, Sticker } from '@soundwave/core/game/stickers';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { TAB_EVENT } from '../input/menuNav';
import { menuPulse } from '../input/rumble';
import type { SongMeta } from '../storage/db';
import { MODE_LABEL } from '../storage/replays';
import { Hint, useActions, useHints, type Action } from './actions';
import { Cover } from './Cover';
import { DIFFICULTY_LABEL, PART_LABEL, Stars } from './icons';
import { EmptyPoster, Figure, Grooves } from './MatchArt';
import { PageHead } from './PageHead';
import { posterTitle } from './posterTitle';
import { StickerCase } from './StickerCase';
import { useSlide } from './useSlide';

interface Props {
  /** Every song finished, the latest first (null while it is read). */
  plays: Play[] | null;
  collection: Collection;
  /** The songs that can be played, by id. */
  songs: ReadonlyMap<string, SongMeta>;
  settings: Settings;
  /** Sets a song from the history up to be played again. */
  onPlay(songId: string): void;
  /** Picks up one of a row of stickers. */
  onSticker(list: Sticker[], index: number): void;
  /** Opens the stickers to wear. */
  onWear(): void;
  onBack(): void;
}

type Tab = 'stickers' | 'overview' | 'history';
const TABS: [Tab, string][] = [
  ['stickers', 'Stickers'],
  ['overview', 'Overview'],
  ['history', 'History'],
];
/** The tab it was on last: coming back from a song started in the history opens the history. */
let lastTab: Tab = 'stickers';

const WEEKS = 12;
/** The history is shown this many songs at a time: thousands of rows would hold the page up. */
const PAGE = 60;

const longDate = (d: Date) => d.toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
const songs = (n: number) => (n === 1 ? '1 song' : `${n.toLocaleString('en-US')} songs`);

export function ProgressScreen({ plays, collection, songs: library, settings, onPlay, onSticker, onWear, onBack }: Props) {
  const hints = useHints(settings);
  const [tab, setTab] = useState<Tab>(lastTab);
  const pick = (t: Tab) => {
    lastTab = t;
    setTab(t);
  };
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const row = useSlide<HTMLDivElement>(tab);
  useEffect(() => {
    const onTab = (e: Event) => {
      // A sticker in the hand, or being worn, has these buttons for itself.
      if (document.querySelector('[data-modal]')) return;
      const d = (e as CustomEvent<number>).detail;
      const next = TABS[TABS.findIndex(([id]) => id === tabRef.current) + d]?.[0];
      if (!next) return;
      playSfx('tab');
      menuPulse(d < 0 ? 'tab-left' : 'tab-right');
      pick(next);
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);
  // A focus that stood on the tab before goes along to the one that is open now.
  useEffect(() => {
    const on = document.activeElement?.closest('.progress-page .tab');
    if (on && on.id !== `progress-tab-${tab}`) document.getElementById(`progress-tab-${tab}`)?.focus({ preventScroll: true });
  }, [tab]);
  const actions: Action[] = [{ id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', bar: false, run: onBack }];
  // The case has actions of its own beside these, and declares them all.
  useActions(actions, { passive: tab === 'stickers' && !!plays });
  const progress = useMemo(() => progressOf(plays ?? []), [plays]);

  return (
    <div className="page progress-page">
      <PageHead title="Progress" hints={hints} onBack={onBack}>
        {plays && (
          <div className="tabs">
            <Hint {...keysOf('menus.tabPrev')} {...hints} />
            <div className="tab-row slide" role="tablist" aria-label="Progress" ref={row} data-nav-group="progress-tabs">
              <span className="sel" aria-hidden />
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`progress-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls="progress-panel"
                  data-on={tab === id}
                  className={`tab ${tab === id ? 'on' : ''}`}
                  onClick={() => pick(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <Hint {...keysOf('menus.tabNext')} {...hints} />
          </div>
        )}
      </PageHead>
      {plays && !plays.length && tab !== 'stickers' ? (
        <EmptyPoster who="lead" title="Nothing played yet">
          Finish a song, and your history and your streaks start here.
        </EmptyPoster>
      ) : (
        plays && (
          <main className="progress-body" id="progress-panel" role="tabpanel" aria-labelledby={`progress-tab-${tab}`} key={tab}>
            {tab === 'stickers' ? (
              <StickerCase collection={collection} songs={library} hints={hints} actions={actions} onPick={onSticker} onWear={onWear} />
            ) : tab === 'overview' ? (
              <Overview plays={plays} progress={progress} />
            ) : (
              <History plays={plays} songs={library} onPlay={onPlay} />
            )}
          </main>
        )
      )}
    </div>
  );
}

function Overview({ plays, progress }: { plays: Play[]; progress: Progress }) {
  const [now] = useState(Date.now);
  const streak = dayStreak(plays, now);
  const t = progress.totals;
  const goals = nextGoals(progress.milestones, 4);
  const latest = progress.reached.slice(0, 3);
  return (
    <div className="panes progress-over">
      <section className="poster lit progress-streak" aria-label="Days in a row">
        <Grooves />
        <Figure who="band" />
        <h2 className="progress-days">
          <span className="num">{streak.current}</span>
          {streak.current === 1 ? 'day in a row' : 'days in a row'}
        </h2>
        <p>
          {streak.current > 0 && !streak.today ? 'Finish a song today to keep it going. ' : ''}
          {streak.longest > streak.current && `Your longest is ${streak.longest} ${streak.longest === 1 ? 'day' : 'days'}.`}
        </p>
      </section>
      <section className="pane progress-totals" aria-label="In all">
        <h2 className="pane-title">In all</h2>
        <dl>
          {(
            [
              ['Songs finished', t.plays.toLocaleString('en-US')],
              ['Time played', timeWords(t.seconds)],
              ['Notes hit', t.hits.toLocaleString('en-US')],
              ['Longest note streak', t.bestStreak.toLocaleString('en-US')],
              ['Charts with five stars', t.fiveStars.toLocaleString('en-US')],
              ['Full combos', t.fullCombos.toLocaleString('en-US')],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <h3 className="pane-label">The last {WEEKS} weeks</h3>
        <Days plays={plays} now={now} />
      </section>
      <section className="pane light progress-next" aria-label="Next up">
        <h2 className="pane-title">Next up</h2>
        <ul>
          {goals.map((m) => (
            <li key={m.id}>
              <span className="progress-goal">{m.next.goal}</span>
              <Meter share={m.next.share} />
              <span className="progress-left">
                {valueWords({ id: m.id, value: m.next.have })} of{' '}
                {m.id === 'hours' ? `${m.next.tier} h` : m.next.tier.toLocaleString('en-US')}
              </span>
            </li>
          ))}
        </ul>
        {latest.length > 0 && (
          <>
            <h3 className="pane-label">Reached last</h3>
            <ul className="progress-latest">
              {latest.map((r) => (
                <li key={`${r.family}-${r.tier}`}>
                  <span>{r.goal}</span>
                  <time dateTime={new Date(r.date).toISOString()}>
                    {new Date(r.date).toLocaleDateString('en', { day: 'numeric', month: 'short' })}
                  </time>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

const Meter = ({ share }: { share: number }) => (
  <span className="meter thick" aria-hidden>
    <span style={{ width: `${share * 100}%` }} />
  </span>
);

/** Twelve weeks as columns of seven days, today last: a day is stronger the more songs it had. */
function Days({ plays, now }: { plays: Play[]; now: number }) {
  // The last column ends with today, so the first one is cut short to keep each row one weekday.
  const today = dayOf(now);
  const weekday = (dateOfDay(today).getDay() + 6) % 7;
  const count = (WEEKS - 1) * 7 + weekday + 1;
  const days = playsPerDay(plays, now, count);
  const active = days.filter((x) => x > 0).length;
  return (
    <div className="progress-weeks" role="img" aria-label={`Played on ${active} of the last ${count} days`}>
      {days.map((x, i) => (
        <i key={i} data-n={Math.min(3, x)} title={`${longDate(dateOfDay(today - count + 1 + i))}: ${x ? songs(x) : 'nothing played'}`} />
      ))}
    </div>
  );
}

function History({ plays, songs: library, onPlay }: { plays: Play[]; songs: ReadonlyMap<string, SongMeta>; onPlay(id: string): void }) {
  const [shown, setShown] = useState(PAGE);
  const days = useMemo(() => {
    const out: { day: number; plays: Play[] }[] = [];
    for (const p of plays.slice(0, shown)) {
      const day = dayOf(p.date);
      if (out.at(-1)?.day !== day) out.push({ day, plays: [] });
      out.at(-1)!.plays.push(p);
    }
    return out;
  }, [plays, shown]);
  const [now] = useState(Date.now);
  const today = dayOf(now);
  return (
    <div className="progress-history">
      {days.map((d) => (
        <section key={d.day}>
          <h2>{d.day === today ? 'Today' : d.day === today - 1 ? 'Yesterday' : longDate(dateOfDay(d.day))}</h2>
          <ul>
            {d.plays.map((p) => (
              <HistoryRow key={p.id} p={p} song={library.get(p.songId)} onPlay={onPlay} />
            ))}
          </ul>
        </section>
      ))}
      {shown < plays.length && (
        <button type="button" className="btn wide" onClick={() => setShown((n) => n + PAGE)}>
          Show older songs
        </button>
      )}
    </div>
  );
}

function HistoryRow({ p, song, onPlay }: { p: Play; song?: SongMeta; onPlay(id: string): void }) {
  const title = posterTitle(p.title, p.artist);
  const chart = [PART_LABEL[p.part], DIFFICULTY_LABEL[p.difficulty], ...(p.mode === 'solo' ? [] : [MODE_LABEL[p.mode]])].join(', ');
  const words = `${title}, ${chart}, ${shownStars(p.stars)} stars, ${Math.round(p.accuracy * 100)}%, ${p.score.toLocaleString('en-US')} points`;
  return (
    <li>
      <button
        type="button"
        // A song no longer in the library stays in the list, and in the controller's way through it.
        aria-disabled={!song}
        title={song ? 'Play it again' : 'This song is not in your library any more'}
        aria-label={song ? `Play again: ${words}` : words}
        onClick={() => song && onPlay(p.songId)}
      >
        <Cover blob={song?.cover} title={p.title} />
        <span className="two">
          <span className="two-title">{title}</span>
          <span className="two-sub">{[p.artist, chart].filter(Boolean).join(' · ')}</span>
        </span>
        {p.fullCombo && <span className="tag gold">Full combo</span>}
        <Stars n={p.stars} />
        <span className="progress-acc num">{Math.round(p.accuracy * 100)}%</span>
        <span className="progress-score num">{p.score.toLocaleString('en-US')}</span>
      </button>
    </li>
  );
}
