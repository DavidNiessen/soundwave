import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckSquare,
  Cloud,
  Download,
  Ellipsis,
  Info,
  Play,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { isTextField } from '../input/inputMode';
import { canPlay, type AnalysisStatus } from '../analysis/manager';
import type { Settings } from '../game/settings';
import { bestAccuracies, formatTime, SET_MAX, type Pick } from '../game/setlist';
import { SongRating } from './ChartMeter';
import type { BestScore, SongMeta } from '../storage/db';
import type { SharedSong } from '@soundwave/core/net/protocol';
import { Hint, useActions, useHints } from './actions';
import { Cover } from './Cover';
import { ServerCover, SongCover } from './ServerCover';
import { useLeftPlace, useListPlace } from './listPlace';
import { PageHead } from './PageHead';
import { useNarrow } from './useNarrow';
import { TAB_EVENT } from '../input/menuNav';
import { ICON_STROKE } from './icons';
import { Figure, Grooves, Hex, tintStyle, useNear, useTint } from './MatchArt';
import { useStageCovered } from './useStageCovered';
import { useSetlistMotion } from './useSetlistMotion';
import { AnalysisButton, useAnalysisAction } from './AnalysisProgress';
import { SongMenu, type SongActions } from './SongMenu';
import { usePreviewRows } from './usePreviewRows';
import { keysOf } from '../input/bindings';

export type SongStatus = AnalysisStatus;

interface Props {
  ratingPick: Pick;
  songs: SongMeta[];
  status: Record<string, SongStatus>;
  /** Ids of the songs in the setlist, in order. */
  setlist: string[];
  scores: BestScore[];
  importing: number;
  settings: Settings;
  /** The song whose preview is sounding, if any. */
  previewing: string | null;
  /** Says which song is highlighted (its preview plays), or null when the screen goes. */
  onCurrent(id: string | null): void;
  onToggle(song: SongMeta): void;
  onDetails(song: SongMeta): void;
  onReady(): void;
  onBack(): void;
  onAdd(): void;
  /** Shows the songs being analyzed. */
  onAnalysis(): void;
  /** What a song's menu can do (the same as its detail sheet). */
  actions: SongActions;
  /** Signed in to a server that takes songs: its songs the player lacks, and sharing their own. */
  server?: ServerLibrary;
  /** Ready was pressed while setlist songs were still coming: how much of them has come, 0..1. */
  gathering?: number | null;
  /** Opened to pick a party's songs: Ready goes back to the party, and says so. */
  forParty?: boolean;
}

/** How long the player rests on a server song before it starts coming. */
const REST_MS = 600;

/** How much of something has come, as a ring that fills. */
export function ProgressRing({ value }: { value: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`progress-ring ${value > 0 ? '' : 'waiting'}`} viewBox="0 0 18 18" aria-hidden>
      <circle cx="9" cy="9" r={r} className="track" />
      <circle cx="9" cy="9" r={r} className="fill" strokeDasharray={`${c * Math.max(0.06, value)} ${c}`} />
    </svg>
  );
}

/** The server's side of the library. */
export interface ServerLibrary {
  /** The server's songs the player does not have. */
  songs: SharedSong[];
  /** Songs on their way (streamed or downloaded), with how much has come, 0..1. */
  coming: Record<string, { progress: number; meta: SongMeta }>;
  /** Songs streamed and held now: they can be in the setlist. */
  held: Record<string, SongMeta>;
  /** Songs that could not be streamed, with why. */
  failed: Record<string, string>;
  /** What is known of a server song (held, on its way or listed), for the setlist. */
  known(id: string): SongMeta | null;
  /** The player rested on a song (focus or the mouse, for a moment): it may start coming already, for its preview too. */
  onRest(song: SharedSong): void;
  /** Pressing one streams it into the setlist (true) or downloads it into the library. */
  stream: boolean;
  /** The player's songs are shared to the server. */
  sharing: boolean;
  /** The server takes players' songs (else only its admin adds them). */
  canShare: boolean;
  /** How many of them are still to go, while sharing runs. */
  left: number;
  /** The server's name. */
  name: string;
  onPlay(song: SharedSong): void;
  onShare(): void;
}

type Sort = 'title' | 'artist' | 'newest' | 'length' | 'stars';
const SORTS: [Sort, string][] = [
  ['newest', 'Newest first'],
  ['title', 'By title'],
  ['artist', 'By artist'],
  ['length', 'Shortest first'],
  ['stars', 'Best played first'],
];
/** Which songs the grid shows, where a server has some too. */
type Source = 'all' | 'device' | 'server';
const SOURCES: [Source, string][] = [
  ['all', 'All songs'],
  ['device', 'On this device'],
  ['server', 'From the server'],
];
const SORT_KEY = 'soundwave.library-sort';

function loadSort(): Sort {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (SORTS.some(([id]) => id === v)) return v as Sort;
  } catch {
    /* storage unavailable */
  }
  return 'newest';
}

/** What analysis is doing right now, for the label beside its progress bar. */
export const analysisLabel = (status: SongStatus) =>
  status.state === 'queued' ? 'Waiting to analyze' : `${status.step ?? 'Analyzing'} · ${Math.round((status.progress ?? 0) * 100)}%`;

/** Only problems get a pill: a playable song needs no label, and analysis shows as a lit bar. */
export function StatusPill({ status }: { status: SongStatus }) {
  if (status.state === 'ready' && status.noNotes)
    return (
      <span className="pill error" title="No notes were found on any part, so it cannot go in a set.">
        No notes
      </span>
    );
  if (status.state === 'ready' || status.state === 'analyzing' || status.state === 'queued') return null;
  return (
    <span className={`pill ${status.state}`} title={status.error}>
      {status.state === 'error' ? 'Analysis failed' : 'Not analyzed'}
    </span>
  );
}

export function LibraryScreen({
  ratingPick,
  songs,
  status,
  setlist,
  scores,
  importing,
  settings,
  previewing,
  onCurrent,
  onToggle,
  onDetails,
  onReady,
  onBack,
  onAdd,
  onAnalysis,
  actions,
  server,
  gathering,
  forParty = false,
}: Props) {
  const left = useLeftPlace('library');
  const [query, setQuery] = useState(left?.query ?? '');
  /** Songs picked for a menu that acts on several at once, and where a Shift-click range starts. */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  /** The open song menu: the songs it is for and where it opens. */
  const [menu, setMenu] = useState<{ ids: string[]; at: { x: number; y: number } | null; remove?: boolean } | null>(null);
  const [sort, setSort] = useState<Sort>(loadSort);
  const [currentId, setCurrentId] = useState<string | null>(left?.id ?? null);
  const search = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source>('all');
  // Once the server's songs are gone (signed out), the player's own are all there is.
  const sources = (server?.songs.length ?? 0) > 0;
  const from: Source = sources ? source : 'all';
  // Previous and next tab step through them.
  useEffect(() => {
    if (!sources) return;
    const step = (e: Event) => {
      if (document.querySelector('[data-modal]')) return;
      const at = SOURCES.findIndex(([id]) => id === from) + (e as CustomEvent<number>).detail;
      if (SOURCES[at]) setSource(SOURCES[at][0]);
    };
    window.addEventListener(TAB_EVENT, step);
    return () => window.removeEventListener(TAB_EVENT, step);
  }, [sources, from]);
  const narrow = useNarrow();
  const hints = useHints(settings);

  /** Best stars per song, over every part and difficulty. */
  const bestStars = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of scores) m.set(s.songId, Math.max(m.get(s.songId) ?? 0, s.stars));
    return m;
  }, [scores]);

  const best = useMemo(() => bestAccuracies(scores), [scores]);
  useStageCovered();
  const slots = useSetlistMotion<HTMLOListElement>(setlist);

  // The server's songs, narrowed by the search too.
  const serverShown = useMemo(() => {
    if (from === 'device') return [];
    const q = query.trim().toLowerCase();
    const list = server?.songs ?? [];
    return q ? list.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q)) : list;
  }, [server?.songs, query, from]);
  const shown = useMemo(() => {
    if (from === 'server') return [];
    const q = query.trim().toLowerCase();
    const list = q ? songs.filter((s) => `${s.title} ${s.artist} ${s.album ?? ''}`.toLowerCase().includes(q)) : [...songs];
    const text = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
    list.sort((a, b) =>
      sort === 'artist'
        ? text(a.artist, b.artist) || text(a.title, b.title)
        : sort === 'newest'
          ? b.addedAt - a.addedAt
          : sort === 'length'
            ? a.duration - b.duration
            : sort === 'stars'
              ? (bestStars.get(b.id) ?? -1) - (bestStars.get(a.id) ?? -1) || text(a.title, b.title)
              : text(a.title, b.title),
    );
    return list;
  }, [songs, query, sort, bestStars, from]);

  const byId = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  const current = (currentId && byId.get(currentId)) || shown[0] || null;
  const picked = setlist.map((id) => byId.get(id) ?? server?.known(id)).filter((s): s is SongMeta => !!s);
  // Resting on a server song for a moment starts it coming, so pressing it plays at once.
  const restTimer = useRef(0);
  const rest = (song: SharedSong) => {
    clearTimeout(restTimer.current);
    restTimer.current = window.setTimeout(() => server?.onRest(song), REST_MS);
  };
  useEffect(() => () => clearTimeout(restTimer.current), []);
  const setTime = formatTime(picked.reduce((t, s) => t + s.duration, 0));

  const grid = useRef<HTMLUListElement>(null);
  useListPlace('library', grid, { id: currentId, query });
  /** Focus starts on the song the player was on, else the first. */
  const startId = (left?.id && shown.some((s) => s.id === left.id) ? left.id : shown[0]?.id) ?? null;

  // The song the player is on plays its preview, and only while they are on it.
  usePreviewRows(onCurrent);

  const cycleSort = () => {
    const next = SORTS[(SORTS.findIndex(([id]) => id === sort) + 1) % SORTS.length][0];
    setSort(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {
      /* ignore */
    }
  };

  // Songs that leave the library leave the selection too.
  useEffect(() => {
    setSelected((was) => {
      const kept = [...was].filter((id) => byId.has(id));
      return kept.length === was.size ? was : new Set(kept);
    });
  }, [byId]);

  /** Selects or deselects one song (Ctrl-click, or Select). */
  const pick = (id: string) => {
    setSelected((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setAnchor(id);
  };
  /** Selects every shown song from the last one picked to this one (Shift-click). */
  const pickRange = (id: string) => {
    const from = shown.findIndex((s) => s.id === (anchor ?? id));
    const to = shown.findIndex((s) => s.id === id);
    if (from < 0 || to < 0) return pick(id);
    const [a, b] = from < to ? [from, to] : [to, from];
    setSelected((was) => new Set([...was, ...shown.slice(a, b + 1).map((s) => s.id)]));
  };

  /**
   * Opens the song menu: for the selection when there is one (and the song pressed is in it), else
   * for that song alone. Without a pointer it opens as a card in the middle of the screen.
   */
  const openMenu = (song: SongMeta | null = current, at?: { x: number; y: number }, remove = false) => {
    let ids: string[];
    if (selected.size && (!song || selected.has(song.id))) ids = shown.filter((s) => selected.has(s.id)).map((s) => s.id);
    else if (song) {
      ids = [song.id];
      if (selected.size) setSelected(new Set());
    } else return;
    setMenu({ ids, at: at ?? null, remove });
  };

  // The keyboard's menu key and Shift+F10 open the menu too; Ctrl+A selects every song shown.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTextField(e.target)) return;
      if (e.code === 'ContextMenu' || (e.code === 'F10' && e.shiftKey)) {
        e.preventDefault();
        openMenu();
      } else if (e.code === 'KeyA' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        e.preventDefault();
        setSelected(new Set(shown.map((s) => s.id)));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // Esc in the search field clears it first, then leaves the field.
  useEffect(() => {
    const el = search.current!;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (el.value) setQuery('');
      else document.querySelector<HTMLElement>('.song-row')?.focus();
    };
    el.addEventListener('keydown', key);
    return () => el.removeEventListener('keydown', key);
  }, []);

  const analysisAction = useAnalysisAction(onAnalysis);
  const gettingThem = gathering !== null && gathering !== undefined;
  const readyLabel = gettingThem ? `Getting the songs… ${Math.round(gathering * 100)}%` : forParty ? 'Back to the party' : 'Ready up';
  const selecting = selected.size > 0;
  const isSelected = !!current && selected.has(current.id);
  useActions([
    selecting
      ? { id: 'back', label: 'Clear selection', icon: X, kbd: 'Escape', sfx: 'back', run: () => setSelected(new Set()) }
      : { id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', bar: false, run: onBack },
    ...(server?.canShare
      ? [
          {
            id: 'share',
            label: server.sharing ? 'Stop sharing' : 'Share my songs',
            icon: Share2,
            ...keysOf('library.share'),
            bar: false,
            run: server.onShare,
          },
        ]
      : []),
    {
      id: 'details',
      label: 'Song details',
      icon: Info,
      ...keysOf('library.details'),
      // A controller has no button for it unless the player gives it one: there it is in the options.
      bar: hints.mode !== 'pad' || !!keysOf('library.details').pad,
      disabled: !current,
      run: () => current && onDetails(current),
    },
    {
      id: 'options',
      label: selecting ? `Options for ${selected.size}` : 'Options',
      icon: Ellipsis,
      ...keysOf('lists.options'),
      disabled: !current && !selecting,
      run: () => openMenu(),
    },
    {
      id: 'select',
      label: isSelected ? 'Deselect' : 'Select several',
      icon: CheckSquare,
      ...keysOf('lists.select'),
      disabled: !current,
      run: () => current && pick(current.id),
    },
    {
      id: 'delete',
      label: selecting ? `Remove ${selected.size}` : 'Remove',
      icon: Trash2,
      ...keysOf('lists.delete'),
      bar: false,
      disabled: !current && !selecting,
      // Asks first, as Remove in the song menu does.
      run: () => openMenu(selecting ? null : current, undefined, true),
    },
    { id: 'search', label: 'Search', icon: Search, ...keysOf('library.search'), bar: false, run: () => search.current?.focus() },
    { id: 'sort', label: 'Sort', icon: ArrowUpDown, ...keysOf('library.sort'), bar: false, run: cycleSort },
    { id: 'add', label: 'Add songs', icon: Upload, ...keysOf('library.add'), bar: false, run: onAdd },
    ...analysisAction,
    {
      id: 'ready',
      label: readyLabel,
      icon: Play,
      ...keysOf('library.ready'),
      primary: true,
      // On a wide screen it stands under the setlist.
      bar: narrow,
      disabled: picked.length === 0 || gettingThem,
      run: onReady,
    },
  ]);

  const sortLabel = SORTS.find(([id]) => id === sort)![1];

  return (
    <div className="page library">
      <PageHead
        title="Music library"
        hints={hints}
        onBack={selecting ? () => setSelected(new Set()) : onBack}
        backLabel={selecting ? 'Clear selection' : 'Back'}
      >
        <div className="head-tools" data-nav-group="toolbar">
          <AnalysisButton settings={settings} onOpen={onAnalysis} />
          <label className="find white" data-ring-box>
            {hints.mode === 'keyboard' || hints.mode === 'mouse' ? (
              <Hint kbd={keysOf('library.search').kbd} mode={hints.mode} style={hints.style} />
            ) : (
              <Search strokeWidth={ICON_STROKE} aria-hidden />
            )}
            <input
              ref={search}
              type="search"
              placeholder="Title, artist or album"
              aria-label="Search your library by title, artist or album"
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
          <button
            type="button"
            className="btn"
            data-action="sort"
            onClick={cycleSort}
            aria-label={`Sorted: ${sortLabel}. Press to change.`}
          >
            {sortLabel}
            <Hint {...keysOf('library.sort')} {...hints} />
          </button>
          {server?.canShare && (
            <button
              type="button"
              className={`btn ${server.sharing ? 'is-on' : ''}`}
              data-action="share"
              aria-pressed={server.sharing}
              title={`Your songs ${server.sharing ? 'are' : 'are not'} shared with ${server.name}`}
              onClick={server.onShare}
            >
              {server.sharing ? (server.left ? `Sharing, ${server.left} to go` : 'Sharing my songs') : 'Share my songs'}
              <Hint {...keysOf('library.share')} {...hints} />
            </button>
          )}
          <button
            type="button"
            className="btn"
            data-action="add"
            aria-label={importing ? `Importing ${importing} songs` : 'Add songs'}
            onClick={onAdd}
          >
            {importing ? `Importing ${importing}…` : 'Add songs'}
            <Hint {...keysOf('library.add')} {...hints} />
          </button>
        </div>
      </PageHead>

      <div className="library-body">
        <div className="library-songs">
          {sources && (
            <div className="source-row" role="tablist" aria-label="Which songs" data-nav-group="sources">
              {SOURCES.map(([id, label]) => (
                <button key={id} type="button" role="tab" className="source" aria-selected={from === id} onClick={() => setSource(id)}>
                  {label}
                </button>
              ))}
              {hints.mode !== 'touch' && (
                <span className="source-keys" aria-hidden>
                  <Hint {...keysOf('menus.tabPrev')} {...hints} />
                  <Hint {...keysOf('menus.tabNext')} {...hints} />
                </span>
              )}
            </div>
          )}
          <ul ref={grid} className="song-list song-grid" data-nav-group="songs" aria-label="Songs">
            {shown.map((s, i) => {
              const st = status[s.id] ?? { state: 'idle' };
              const slot = setlist.indexOf(s.id);
              // Playable: analysed, with notes on some part. Only such a song goes in the setlist.
              const ready = canPlay(st);
              const busy = st.state === 'analyzing' || st.state === 'queued';
              const full = setlist.length >= SET_MAX && slot < 0;
              const chosen = selected.has(s.id);
              return (
                <SongTile
                  key={s.id}
                  song={s}
                  className={`song-item ${slot >= 0 ? 'picked' : ''} ${current?.id === s.id ? 'current' : ''} ${chosen ? 'selected' : ''}`}
                  style={{ ['--i' as string]: Math.min(i, 12) }}
                >
                  <button
                    type="button"
                    className="song-row"
                    data-autofocus={s.id === startId ? '' : undefined}
                    aria-pressed={ready ? slot >= 0 : undefined}
                    aria-describedby={ready ? 'rating-' + s.id : undefined}
                    aria-label={`${chosen ? 'Selected. ' : ''}${s.title} by ${s.artist}. ${!ready ? (busy ? 'Being analyzed.' : st.noNotes ? 'No notes found.' : 'Not ready to play.') + ' Opens song details.' : slot >= 0 ? `In the setlist at ${slot + 1}. Press to remove.` : full ? 'The setlist is full.' : 'Press to add to the setlist.'}`}
                    onFocus={() => setCurrentId(s.id)}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setCurrentId(s.id)}
                    onClick={(e) => {
                      setCurrentId(s.id);
                      // Ctrl (Cmd on a Mac) picks one song more or less, Shift a run of them.
                      if (e.ctrlKey || e.metaKey) return pick(s.id);
                      if (e.shiftKey) return pickRange(s.id);
                      if (selecting) setSelected(new Set());
                      setAnchor(s.id);
                      if (ready) onToggle(s);
                      else onDetails(s);
                    }}
                    onContextMenu={(e) => {
                      // A right-click, or a long press on a touchscreen.
                      e.preventDefault();
                      setCurrentId(s.id);
                      openMenu(s, { x: e.clientX, y: e.clientY });
                    }}
                  >
                    {chosen && (
                      <span className="select-mark" aria-hidden>
                        <Check strokeWidth={3} />
                      </span>
                    )}
                    <span className="song-cover">
                      <Cover blob={s.cover} title={s.title} />
                      {previewing === s.id && (
                        <span className="song-playing" role="img" aria-label="Playing a preview">
                          <Volume2 strokeWidth={ICON_STROKE} aria-hidden />
                        </span>
                      )}
                    </span>
                    <Hex value={best.get(s.id)} />
                    <span className="song-text">
                      <span className="song-title">{s.title}</span>
                      <span className="song-artist">
                        {busy
                          ? st.state === 'queued'
                            ? 'Waiting to be analyzed'
                            : `Being analyzed, ${Math.round((st.progress ?? 0) * 100)}%`
                          : [s.artist, s.duration > 0 ? formatTime(s.duration) : ''].filter(Boolean).join(', ')}
                      </span>
                      {ready && <SongRating compact id={s.id} status={st} {...ratingPick} />}
                      {!busy && !ready && <StatusPill status={st} />}
                    </span>
                    <span className={`slot-badge ${slot >= 0 ? 'on' : ''}`} aria-hidden>
                      {slot >= 0 ? slot + 1 : ready && !full ? <Plus strokeWidth={ICON_STROKE} /> : null}
                    </span>
                    {busy && (
                      <span className="meter row-meter" aria-hidden>
                        <span style={{ width: `${Math.round((st.progress ?? 0) * 100)}%` }} />
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="icon-btn row-info"
                    data-nav-skip
                    aria-label={`Options for ${s.title}`}
                    onClick={() => (setCurrentId(s.id), openMenu(s))}
                  >
                    <Ellipsis strokeWidth={3} aria-hidden />
                  </button>
                </SongTile>
              );
            })}
            {shown.length === 0 && query && (
              <li className="empty-note">
                <p>No song matches “{query.trim()}”.</p>
                <button type="button" className="btn" onClick={() => setQuery('')}>
                  Clear search
                </button>
              </li>
            )}
            {/* Nothing here yet: the one thing to do is a card as large as the library. */}
            {!query && songs.length === 0 && (from === 'device' || (from === 'all' && !sources)) && (
              <li className="song-item add only">
                <button type="button" className="tile poster lit" data-autofocus onClick={onAdd}>
                  <Grooves />
                  <Figure who="band" />
                  <span className="tile-text">
                    <span className="tile-title">Add your music</span>
                    <span className="tile-cap">
                      {hints.mode === 'touch' ? 'Pick files from this device.' : 'Drop files anywhere or browse.'} MP3, WAV, FLAC, OGG and
                      M4A. Each song takes about a minute to turn into charts.
                    </span>
                  </span>
                </button>
              </li>
            )}
            {/* The server's songs the player does not have: pressed, streamed to play, or downloaded. */}
            {server &&
              serverShown.map((x, i) => {
                const coming = server.coming[x.id];
                const slot = setlist.indexOf(x.id);
                const full = setlist.length >= SET_MAX && slot < 0;
                const failed = server.failed[x.id];
                return (
                  <SongTile
                    key={x.id}
                    // It previews as a song of the library does, once its audio has come (resting on it fetches it).
                    song={{ id: x.id, title: x.title }}
                    className={`song-item server-song ${slot >= 0 ? 'in-set' : ''} ${coming ? 'coming' : ''} ${failed && !coming ? 'failed' : ''}`}
                  >
                    <button
                      type="button"
                      className="song-row"
                      // With no songs of the player's own, the first of the server's is where the screen starts.
                      data-autofocus={i === 0 && startId === null ? '' : undefined}
                      aria-pressed={server.stream ? slot >= 0 : undefined}
                      aria-label={`${x.title} by ${x.artist}, on the server${x.by ? `, shared by ${x.by}` : ''}. ${
                        coming ? `${Math.round(coming.progress * 100)}% here. ` : ''
                      }${
                        !server.stream
                          ? coming
                            ? 'Being downloaded.'
                            : 'Press to download it.'
                          : slot >= 0
                            ? `In the setlist at ${slot + 1}. Press to remove.`
                            : full
                              ? 'The setlist is full.'
                              : 'Press to stream it into the setlist.'
                      }`}
                      onClick={() => !(coming && !server.stream) && server.onPlay(x)}
                      onFocus={() => rest(x)}
                      onBlur={() => clearTimeout(restTimer.current)}
                      onPointerEnter={(e) => e.pointerType === 'mouse' && rest(x)}
                      onPointerLeave={() => clearTimeout(restTimer.current)}
                    >
                      <ServerCover song={x} />
                      <Hex value={undefined} />
                      <span className="song-text">
                        <span className="song-title">{x.title}</span>
                        <span className="song-artist">
                          {coming
                            ? `On its way, ${Math.round(coming.progress * 100)}%`
                            : [x.artist, x.duration > 0 ? formatTime(x.duration) : ''].filter(Boolean).join(', ')}
                        </span>
                      </span>
                      <span className={`slot-badge ${slot >= 0 ? 'on' : ''}`} aria-hidden>
                        {coming ? (
                          <ProgressRing value={coming.progress} />
                        ) : slot >= 0 ? (
                          slot + 1
                        ) : !server.stream ? (
                          <Download strokeWidth={ICON_STROKE} />
                        ) : full ? null : (
                          <Plus strokeWidth={ICON_STROKE} />
                        )}
                      </span>
                      {/* Whose it is, where a song of the player's own has its options. */}
                      <span className="from-server" title={x.by ? `Shared by ${x.by}` : `On ${server.name}`} aria-hidden>
                        <Cloud strokeWidth={ICON_STROKE} />
                      </span>
                    </button>
                  </SongTile>
                );
              })}
          </ul>
        </div>

        <aside className="side" aria-label="Your setlist">
          <section className="setlist" data-nav-group="setlist">
            <header className="setlist-head">
              <h2 className="pane-title">Your setlist</h2>
              <p className="setlist-count" role="status">
                {picked.length} of {SET_MAX} songs{setTime && `, ${setTime}`}
              </p>
            </header>
            <ol className="slots" ref={slots}>
              {Array.from({ length: SET_MAX }, (_, i) => {
                const s = picked[i];
                return (
                  <SetSlot key={s ? s.id : `empty-${i}`} song={s}>
                    {s ? (
                      <button
                        type="button"
                        className="slot filled"
                        data-sfx="back"
                        aria-label={`Remove ${s.title} from the setlist`}
                        onClick={() => onToggle(s)}
                      >
                        <span className="slot-num" aria-hidden>
                          {i + 1}
                        </span>
                        <SongCover id={s.id} blob={s.cover} title={s.title} />
                        <span className="song-text">
                          <span className="song-title">{s.title}</span>
                          <span className="song-artist">{s.artist}</span>
                        </span>
                        {/* A song still coming from the server shows how far, where its remove mark goes. */}
                        {server?.coming[s.id] ? (
                          <span className="slot-x">
                            <ProgressRing value={server.coming[s.id].progress} />
                          </span>
                        ) : (
                          <span className="slot-x" aria-hidden>
                            <X strokeWidth={ICON_STROKE} />
                          </span>
                        )}
                      </button>
                    ) : (
                      <div className={`slot empty ${i === picked.length ? 'next' : ''}`}>
                        <span className="slot-num" aria-hidden>
                          {i + 1}
                        </span>
                        <span className="slot-blank">
                          Open slot
                          {i === picked.length && <small>Pick a song</small>}
                        </span>
                      </div>
                    )}
                  </SetSlot>
                );
              })}
            </ol>
            <button
              type="button"
              className="btn primary big setlist-ready"
              data-action="ready"
              disabled={picked.length === 0 || gettingThem}
              onClick={onReady}
            >
              {readyLabel}
              <Hint {...keysOf('library.ready')} {...hints} />
            </button>
          </section>
        </aside>
      </div>
      {menu && (
        <SongMenu
          songs={menu.ids.map((id) => byId.get(id)).filter((x): x is SongMeta => !!x)}
          status={status}
          setlist={setlist}
          at={menu.at}
          confirming={menu.remove}
          actions={actions}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** A place in the setlist: a song's card is in its cover's colours, like its card in the grid. */
function SetSlot({ song, children }: { song?: SongMeta; children: ReactNode }) {
  const tint = useTint(song);
  return (
    <li data-slot={song?.id} style={tintStyle(tint)}>
      {children}
    </li>
  );
}

/** A song's place in the grid: a card in its cover's colours, which are read once it comes near the screen. */
function SongTile({
  song,
  className,
  style,
  children,
}: {
  song: { id: string; title: string; cover?: Blob };
  className: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [ref, near] = useNear<HTMLLIElement>();
  const tint = useTint(song, near);
  return (
    <li ref={ref} data-preview={song.id} className={className} style={{ ...tintStyle(tint), ...style }}>
      {children}
    </li>
  );
}
