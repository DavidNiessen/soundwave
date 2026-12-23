import { Ellipsis, Film, Pin, PinOff, Play, Search, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import type { Settings } from '../game/settings';
import { getInputMode, usesFocus } from '../input/inputMode';
import { focusEl, focusStart } from '../input/menuNav';
import type { SongMeta } from '../storage/db';
import { MODE_LABEL, type ReplayMeta } from '../storage/replays';
import { EscHint, Hint, useHints } from './actions';
import { Cover } from './Cover';
import { exportOf, exportShort, exportStatus, useExports } from './ExportProgress';
import { videoExports } from '../video/exports';
import { Dialog } from './Dialog';
import { isGold } from '@soundwave/core/game/scoring';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_LABEL, Stars } from './icons';
import { FitTitle } from './FitTitle';
import { posterTitle } from './posterTitle';
import { replayDate } from './ReplayScreen';
import { keysOf } from '../input/bindings';
import { confirmInput } from '../input/pads';
import { EmptyPoster, Figure, Grooves, tintStyle, useTint } from './MatchArt';

/** What can be done with saved replays. */
export interface ReplayActions {
  watch(replay: ReplayMeta): void;
  /** Asks how to export the replay as a video. */
  exportVideo(replay: ReplayMeta): void;
  /** Keeps a replay (it is never removed to make room) or lets it go again. */
  keep(replay: ReplayMeta, kept: boolean): Promise<void>;
  remove(replays: ReplayMeta[]): Promise<void>;
}

/** What the main menu's action bar does to the highlighted replay (see HomeScreen). */
export interface ReplayCommands {
  options(): void;
  exportVideo(): void;
  keep(): void;
  remove(): void;
}

interface Props {
  replays: ReplayMeta[];
  /** The library, for the covers (a replay outlives its song). */
  songs: SongMeta[];
  settings: Settings;
  actions: ReplayActions;
  onSettings(): void;
  commands: Ref<ReplayCommands | null>;
}

/** The replay highlighted last, for as long as the game is open: back from one lands on it. */
let lastWatched: string | null = null;

/** The day a replay was played, as the list's headings say it. */
function dayOf(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Everything the search looks through: what a replay's row and its poster say about it. */
const wordsOf = (r: ReplayMeta) =>
  [
    r.title,
    r.artist,
    PART_LABEL[r.part],
    DIFFICULTY_LABEL[r.difficulty],
    r.mode ? MODE_LABEL[r.mode] : '',
    r.kept ? 'kept' : '',
    r.results.fullCombo ? 'full combo' : '',
    r.best ? 'new best' : '',
    dayOf(r.date),
  ]
    .join(' ')
    .toLowerCase();

/**
 * The Replays tab: every saved run by day, newest first, and the highlighted one's result beside the list.
 * A press on a replay plays it; its options keep it (it is then never removed to make room) or
 * delete it.
 */
export function ReplaysPanel({ replays, songs, settings, actions, onSettings, commands }: Props) {
  const hints = useHints(settings);
  const byId = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  /** The videos being made: a replay whose video is made shows how far it is on its row. */
  const exports = useExports();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [menu, setMenu] = useState<ReplayMeta | null>(null);
  const [asking, setAsking] = useState<ReplayMeta | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? replays.filter((r) => words.every((w) => wordsOf(r).includes(w))) : replays;
  }, [replays, query]);
  const current = shown.find((r) => r.id === currentId) ?? shown[0] ?? null;
  const startId = (lastWatched && replays.some((r) => r.id === lastWatched) ? lastWatched : replays[0]?.id) ?? null;
  const kept = replays.filter((r) => r.kept).length;

  const watch = (r: ReplayMeta) => {
    lastWatched = r.id;
    actions.watch(r);
  };
  const toggleKeep = (r: ReplayMeta) => void actions.keep(r, !r.kept);
  /** Deletes a replay, and puts focus on the row that takes its place. */
  const remove = async (r: ReplayMeta) => {
    const i = replays.findIndex((x) => x.id === r.id);
    const next = replays[i + 1] ?? replays[i - 1] ?? null;
    await actions.remove([r]);
    setCurrentId(next?.id ?? null);
    requestAnimationFrame(() => {
      if (!usesFocus(getInputMode())) return;
      const row = next && list.current?.querySelector<HTMLElement>(`[data-replay="${next.id}"] .pick-row`);
      if (row) focusEl(row, false);
      else focusStart(list.current?.closest('.home-body') ?? undefined);
    });
  };

  // The action bar's shortcuts act on whichever replay is highlighted when they are pressed.
  const latest = useRef<ReplayCommands>({ options() {}, exportVideo() {}, keep() {}, remove() {} });
  latest.current = {
    options: () => current && setMenu(current),
    exportVideo: () => current && actions.exportVideo(current),
    keep: () => current && toggleKeep(current),
    remove: () => current && setAsking(current),
  };
  useImperativeHandle(
    commands,
    () => ({
      options: () => latest.current.options(),
      exportVideo: () => latest.current.exportVideo(),
      keep: () => latest.current.keep(),
      remove: () => latest.current.remove(),
    }),
    [],
  );

  // A highlighted replay that was deleted elsewhere (the settings) hands the card to the first.
  useEffect(() => {
    if (currentId && !replays.some((r) => r.id === currentId)) setCurrentId(null);
  }, [replays, currentId]);

  const none = replays.length === 0;
  // Esc in the search empties it, then goes back to the list. Caught here, before the menu's own back.
  useEffect(() => {
    const el = search.current;
    if (!el) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (el.value) setQuery('');
      else document.querySelector<HTMLElement>('.track-picker .pick-row')?.focus();
    };
    el.addEventListener('keydown', key);
    return () => el.removeEventListener('keydown', key);
  }, [none]);

  const limit = settings.replayLimit;
  const caption = !settings.replays
    ? 'Recording is off: songs you finish are not saved as replays.'
    : `Your newest ${limit} replays are saved. ${kept ? `The ${kept === 1 ? 'one' : kept} you keep never ${kept === 1 ? 'goes' : 'go'}.` : 'Ones you keep never go.'}`;

  return (
    <div className="track-picker replays-panel">
      <h2 className="sr-only">Watch a replay</h2>
      <div className="panes">
        <section className="pick-column" aria-label="Replays">
          {replays.length === 0 && (
            <div className="replays-none">
              <EmptyPoster who="vocals" title="No replays yet">
                {settings.replays
                  ? 'Finish a song and its replay is here: watch your run again, slow down the hard parts, or turn it into a video.'
                  : 'Recording is switched off in the settings.'}
                {!settings.replays && (
                  <button type="button" className="btn" data-autofocus onClick={onSettings}>
                    Open the settings
                  </button>
                )}
              </EmptyPoster>
            </div>
          )}
          {replays.length > 0 && (
            <label className="find" data-ring-box data-nav-group="toolbar">
              {hints.mode === 'keyboard' || hints.mode === 'mouse' ? (
                <Hint kbd={keysOf('home.search').kbd} {...hints} />
              ) : (
                <Search strokeWidth={ICON_STROKE} aria-hidden />
              )}
              <input
                ref={search}
                type="search"
                placeholder="Song, part, kept or full combo"
                aria-label="Search your replays by song, artist, part, difficulty or day, or for kept ones and full combos"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                spellCheck={false}
                enterKeyHint="search"
              />
              {query && (
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label="Clear search"
                  data-nav-skip
                  onClick={() => (setQuery(''), search.current?.focus())}
                >
                  <X strokeWidth={ICON_STROKE} aria-hidden />
                </button>
              )}
            </label>
          )}
          <ul className="pick-list" data-nav-group="replays" aria-label="Replays" ref={list}>
            {shown.map((r, i) => {
              const day = dayOf(r.date);
              const song = byId.get(r.songId);
              const making = exportOf(exports, r.id);
              const accuracy = `${Math.round(r.results.accuracy * 100)}%`;
              return (
                <Fragment key={r.id}>
                  {(i === 0 || dayOf(shown[i - 1].date) !== day) && <li className="pick-day">{day}</li>}
                  <li data-replay={r.id} className="replay-item">
                    <button
                      type="button"
                      className={`pick-row ${current?.id === r.id ? 'on' : ''}`}
                      data-autofocus={r.id === startId ? '' : undefined}
                      aria-label={`${r.title} by ${r.artist}, ${PART_LABEL[r.part]} on ${DIFFICULTY_LABEL[r.difficulty]}, played ${replayDate(r.date)}. Score ${r.results.score}, ${accuracy}.${r.kept ? ' Kept.' : ''}${making ? ` ${exportStatus(making)}.` : ''} Plays the replay.`}
                      onFocus={() => setCurrentId(r.id)}
                      onPointerEnter={(e) => e.pointerType === 'mouse' && setCurrentId(r.id)}
                      onClick={() => (setCurrentId(r.id), watch(r))}
                    >
                      <Cover blob={song?.cover} title={r.title} />
                      <span className="two">
                        <span className="two-title">{posterTitle(r.title, r.artist)}</span>
                        <span className="two-sub">
                          {PART_LABEL[r.part]}, {DIFFICULTY_LABEL[r.difficulty]}. {timeOf(r.date)}
                          {r.mode && r.mode !== 'solo' ? `. ${MODE_LABEL[r.mode]}` : ''}
                        </span>
                      </span>
                      {making && <span className="song-busy">{exportShort(making)}</span>}
                      {r.kept && (
                        <span className="replay-kept" role="img" aria-label="Kept">
                          <Pin strokeWidth={ICON_STROKE} aria-hidden />
                        </span>
                      )}
                      <span className="pick-end">
                        {accuracy}
                        <small>{num(r.results.score)}</small>
                      </span>
                      {making && (
                        <span className="meter row-meter" aria-hidden>
                          <span style={{ width: `${Math.round(making.progress * 100)}%` }} />
                        </span>
                      )}
                    </button>
                    {/* A finger has no key for the options. */}
                    {hints.mode === 'touch' && (
                      <button
                        type="button"
                        className="icon-btn"
                        data-nav-skip
                        aria-label={`Options for the replay of ${r.title}`}
                        onClick={() => (setCurrentId(r.id), setMenu(r))}
                      >
                        <Ellipsis strokeWidth={ICON_STROKE} aria-hidden />
                      </button>
                    )}
                  </li>
                </Fragment>
              );
            })}
            {shown.length === 0 && query && (
              <li className="empty-note">
                <p>No replay matches “{query.trim()}”.</p>
                <button type="button" className="btn" onClick={() => setQuery('')}>
                  Clear the search
                </button>
              </li>
            )}
          </ul>
          <p className="pick-note">{caption}</p>
        </section>
        {current && (
          <ReplayCard
            replay={current}
            song={byId.get(current.songId)}
            others={replays.filter(
              (r) => r.id !== current.id && r.songId === current.songId && r.part === current.part && r.difficulty === current.difficulty,
            )}
            hints={hints}
            onWatch={() => watch(current)}
            onExport={() => actions.exportVideo(current)}
            onKeep={() => toggleKeep(current)}
            onDelete={() => setAsking(current)}
          />
        )}
      </div>

      {menu && (
        <Dialog title={`Replay of ${menu.title}`} variant="card" closeLabel="Close" onClose={() => setMenu(null)}>
          {(close) => (
            <div className="pause-card">
              <div className="setup-song">
                <Cover blob={byId.get(menu.songId)?.cover} title={menu.title} />
                <div className="song-text">
                  <span className="song-title">{menu.title}</span>
                  <span className="song-artist">
                    {PART_LABEL[menu.part]} · {DIFFICULTY_LABEL[menu.difficulty]} · {replayDate(menu.date)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn primary wide"
                data-autofocus
                onClick={() => {
                  close();
                  watch(menu);
                }}
              >
                <Play strokeWidth={ICON_STROKE} aria-hidden />
                Watch
              </button>
              <button
                type="button"
                className="btn wide"
                onClick={() => {
                  close();
                  const making = exportOf(exports, menu.id);
                  if (making) videoExports.cancel(making.id);
                  else actions.exportVideo(menu);
                }}
              >
                <Film strokeWidth={ICON_STROKE} aria-hidden />
                {exportOf(exports, menu.id) ? 'Cancel the video' : 'Export video'}
              </button>
              <button
                type="button"
                className="btn wide"
                onClick={() => {
                  close();
                  toggleKeep(menu);
                }}
              >
                {menu.kept ? <PinOff strokeWidth={ICON_STROKE} aria-hidden /> : <Pin strokeWidth={ICON_STROKE} aria-hidden />}
                {menu.kept ? 'Stop keeping it' : 'Keep it'}
              </button>
              <button
                type="button"
                className="btn wide"
                onClick={() => {
                  close();
                  setAsking(menu);
                }}
              >
                <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
                Delete
              </button>
              <button type="button" className="btn quiet wide" data-sfx="back" onClick={close}>
                Close
                <EscHint />
              </button>
            </div>
          )}
        </Dialog>
      )}
      {asking && (
        <Dialog title="Delete this replay" variant="card" closeLabel="Keep it" onClose={() => setAsking(null)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Delete this replay?</h2>
              <p className="hint">
                The replay of {asking.title} from {replayDate(asking.date)} is gone for good. The song and its best score stay.
              </p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep it
                <EscHint />
              </button>
              <button
                type="button"
                className="btn danger wide"
                onClick={() => {
                  const r = asking;
                  setAsking(null);
                  void remove(r);
                }}
              >
                <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
                Delete replay
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}

interface CardProps {
  replay: ReplayMeta;
  song: SongMeta | undefined;
  /** The other saved runs on the same song, part and difficulty. */
  others: ReplayMeta[];
  hints: ReturnType<typeof useHints>;
  onWatch(): void;
  onExport(): void;
  onKeep(): void;
  onDelete(): void;
}

/** The hits of a run, best first, as they stand in its bar. */
const HITS = [
  ['perfect', 'Perfect'],
  ['great', 'Great'],
  ['good', 'Good'],
  ['miss', 'Missed'],
] as const;
const num = (n: number) => n.toLocaleString('en');

/**
 * The highlighted replay on a poster in its song's colours: how the run went, and what can be done
 * with it. The buttons keep their place along its foot, however long the song's name is.
 */
function ReplayCard({ replay: r, song, others, hints, onWatch, onExport, onKeep, onDelete }: CardProps) {
  const res = r.results;
  const tint = useTint(song ?? { title: r.title });
  const hits = HITS.reduce((t, [k]) => t + res.counts[k], 0);
  const top = Math.max(0, ...others.map((o) => o.results.score));
  return (
    <section className="run-poster" aria-label="Highlighted replay" aria-live="off" style={tintStyle(tint)}>
      <Grooves />
      <Figure who={r.part} key={r.part} />
      <span className="run-tag">
        {PART_LABEL[r.part]}, {DIFFICULTY_LABEL[r.difficulty]}
        {r.best && <b>New best</b>}
        {isGold(res.stars) && <b className="gold">Gold stars</b>}
        {res.fullCombo && <b className="gold">Full combo</b>}
      </span>
      <div className="run-words">
        <FitTitle className="run-title" title={r.title} artist={r.artist} />
        <p className="run-by">
          {[r.artist, r.mode && r.mode !== 'solo' ? `Played in a ${MODE_LABEL[r.mode]}` : ''].filter(Boolean).join('. ')}
        </p>
      </div>
      <div className="run-total">
        <span className="run-score">{num(res.score)}</span>
        <Stars n={res.stars} />
      </div>
      {others.length > 0 && (
        <p className="run-rank">
          {res.score >= top
            ? `The best of your ${others.length + 1} saved runs on this chart`
            : `${num(top - res.score)} behind your best saved run on this chart`}
        </p>
      )}
      <div className="run-hits">
        <span className="run-bar" aria-hidden>
          {HITS.map(([k]) => res.counts[k] > 0 && <i key={k} data-hit={k} style={{ flexGrow: res.counts[k] / (hits || 1) }} />)}
        </span>
        <dl>
          {HITS.map(([k, label]) => (
            <div key={k} data-hit={k}>
              <dt>{label}</dt>
              <dd>{num(res.counts[k])}</dd>
            </div>
          ))}
        </dl>
      </div>
      <dl className="run-facts">
        <div>
          <dt>Accuracy</dt>
          <dd>{Math.round(res.accuracy * 100)}%</dd>
        </div>
        <div>
          <dt>Longest streak</dt>
          <dd>{num(res.bestStreak)}</dd>
        </div>
      </dl>
      {!song && <p className="run-note">The song is no longer in your library: the replay plays without its music.</p>}
      <div className="run-actions" data-nav-group="replay-card">
        <button type="button" className="btn primary" onClick={onWatch}>
          Watch
          <Hint kbd="Enter" pad={confirmInput(hints.style)} {...hints} />
        </button>
        <button type="button" className="btn" data-action="replay-export" onClick={onExport}>
          Export video
          <Hint {...keysOf('home.replayExport')} {...hints} />
        </button>
        <button type="button" className="btn" data-action="replay-keep" aria-pressed={r.kept} onClick={onKeep}>
          {r.kept ? 'Kept' : 'Keep'}
          <Hint {...keysOf('home.replayKeep')} {...hints} />
        </button>
        <button type="button" className="btn" data-action="replay-delete" aria-label="Delete this replay" onClick={onDelete}>
          Delete
          <Hint {...keysOf('lists.delete')} {...hints} />
        </button>
      </div>
    </section>
  );
}
