/**
 * The player's stats, in from the side of the You tab: the days in a row, what they add up to, the
 * last weeks, and the songs they finished, each to be played again. All of it is worked out from
 * the history (packages/core/src/game/progress.ts).
 */
import { useMemo, useState } from 'react';
import { shownStars } from '@soundwave/core/game/scoring';
import { dateOfDay, dayOf, dayStreak, playsPerDay, progressOf, timeWords, type Play } from '@soundwave/core/game/progress';
import type { SongMeta } from '../storage/db';
import { MODE_LABEL } from '../storage/replays';
import { Cover } from './Cover';
import { DIFFICULTY_LABEL, PART_LABEL, Stars } from './icons';
import { posterTitle } from './posterTitle';

const WEEKS = 12;
/** The history opens with the last few songs, and then shows this many more at a time: thousands of rows would hold the page up. */
const FIRST = 6;
const PAGE = 60;

const longDate = (d: Date) => d.toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
const songCount = (n: number) => (n === 1 ? '1 song' : `${n.toLocaleString('en-US')} songs`);
const dayCount = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

interface Props {
  /** Every song finished, the latest first. */
  plays: Play[];
  /** The songs that can be played, by id. */
  songs: ReadonlyMap<string, SongMeta>;
  /** Sets a song from the history up to be played again. */
  onPlay(songId: string): void;
}

export function Stats({ plays, songs, onPlay }: Props) {
  const [now] = useState(Date.now);
  const [shown, setShown] = useState(FIRST);
  const t = useMemo(() => progressOf(plays).totals, [plays]);
  const streak = dayStreak(plays, now);
  if (!plays.length) return <p className="you-none">Finish a song, and your days in a row and your history start here.</p>;
  return (
    <div className="you-stats">
      <p className="you-days">
        <b className="num">{streak.current}</b>
        <span>
          {streak.current === 1 ? 'day in a row' : 'days in a row'}
          <small>
            {streak.current > 0 && !streak.today
              ? 'Finish a song today to keep it going.'
              : streak.longest > streak.current
                ? `Your longest is ${dayCount(streak.longest)}.`
                : streak.current > 1
                  ? 'Your longest so far.'
                  : ''}
          </small>
        </span>
      </p>
      <dl className="you-totals">
        {(
          [
            ['Songs finished', t.plays.toLocaleString('en-US')],
            ['Time played', timeWords(t.seconds)],
            ['Notes hit', t.hits.toLocaleString('en-US')],
            ['Full combos', t.fullCombos.toLocaleString('en-US')],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="look-label">The last {WEEKS} weeks</h3>
      <Days plays={plays} now={now} />
      <h3 className="look-label">Played last</h3>
      <ul className="you-history" data-nav-group="you-history">
        {plays.slice(0, shown).map((p) => (
          <HistoryRow key={p.id} p={p} song={songs.get(p.songId)} now={now} onPlay={onPlay} />
        ))}
      </ul>
      {shown < plays.length && (
        <button type="button" className="btn wide" onClick={() => setShown((n) => n + PAGE)}>
          Show older songs
        </button>
      )}
    </div>
  );
}

/** Twelve weeks as columns of seven days, today last: a day is stronger the more songs it had. */
function Days({ plays, now }: { plays: Play[]; now: number }) {
  // The last column ends with today, so the first one is cut short to keep each row one weekday.
  const today = dayOf(now);
  const weekday = (dateOfDay(today).getDay() + 6) % 7;
  const count = (WEEKS - 1) * 7 + weekday + 1;
  const days = playsPerDay(plays, now, count);
  const active = days.filter((x) => x > 0).length;
  return (
    <div className="you-weeks" role="img" aria-label={`Played on ${active} of the last ${count} days`}>
      {days.map((x, i) => (
        <i
          key={i}
          data-n={Math.min(3, x)}
          title={`${longDate(dateOfDay(today - count + 1 + i))}: ${x ? songCount(x) : 'nothing played'}`}
        />
      ))}
    </div>
  );
}

function HistoryRow({ p, song, now, onPlay }: { p: Play; song?: SongMeta; now: number; onPlay(id: string): void }) {
  const title = posterTitle(p.title, p.artist);
  const ago = dayOf(now) - dayOf(p.date);
  const day =
    ago === 0
      ? 'Today'
      : ago === 1
        ? 'Yesterday'
        : new Date(p.date).toLocaleDateString('en', { day: 'numeric', month: 'short', ...(ago > 300 ? { year: 'numeric' } : {}) });
  const chart = [PART_LABEL[p.part], DIFFICULTY_LABEL[p.difficulty], ...(p.mode === 'solo' ? [] : [MODE_LABEL[p.mode]])].join(', ');
  const words = `${title}, ${chart}, ${day}, ${shownStars(p.stars)} stars, ${Math.round(p.accuracy * 100)}%, ${p.score.toLocaleString('en-US')} points`;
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
          <span className="two-sub">{`${day} · ${chart}${p.fullCombo ? ' · Full combo' : ''}`}</span>
        </span>
        <span className="you-score">
          <b className="num">{p.score.toLocaleString('en-US')}</b>
          <Stars n={p.stars} />
        </span>
      </button>
    </li>
  );
}
