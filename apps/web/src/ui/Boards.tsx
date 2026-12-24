/**
 * The server's leaderboards (docs/specs/online-play.md, 3.3, 4.4). A song stands on the left, its
 * cover, name and which board to show; the part and difficulty run across the top as tabs; the
 * ranked runs fill the rest, each one ready to Watch. The other view lists the replays players
 * shared.
 */
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, Search, Share2, Trash2, Trophy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { analysisManager } from '../analysis/manager';
import { playSfx } from '../audio/sfx';
import { DIFFICULTIES, PARTS, type Difficulty, type Part } from '@soundwave/core/chart/types';
import type { Settings } from '../game/settings';
import { partAmong, songParts, type Pick, type ThinParts } from '../game/setlist';
import { keysOf } from '../input/bindings';
import { TAB_EVENT } from '../input/menuNav';
import { menuPulse } from '../input/rumble';
import { online } from '@soundwave/client/client';
import { boardSongs, mostPlayedChart } from '../net/boards';
import { serverSongs, sharedMeta } from '../net/serverSongs';
import type { Board, RankLine } from '@soundwave/core/net/protocol';
import { chartId } from '../net/runs';
import type { SongMeta } from '../storage/db';
import { EscHint, Hint, useActions, useHints } from './actions';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import { EmptyPoster, Grooves, tintStyle, useTint } from './MatchArt';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_ICON, PART_LABEL, Stars } from './icons';
import { PageHead } from './PageHead';
import { Seg } from './Seg';
import { SongCover, useSongCover } from './ServerCover';
import { notify } from './notify';
import { FitTitle } from './FitTitle';
import { posterTitle } from './posterTitle';

interface Props {
  library: SongMeta[];
  /** Songs the player can play (analysed, with notes). */
  playable: (id: string) => boolean;
  setlist: SongMeta[];
  pick: Pick;
  /** Per song, the parts it hardly has: a board opens on a part the song has. */
  thin: ThinParts;
  settings: Settings;
  onWatch(scoreId: string): void;
  onBack(): void;
}

/** What was on the boards when a run was opened from them: coming back from it opens them there again. */
let watchedFrom: { songId: string; part: Part; difficulty: Difficulty; week: boolean; view: 'songs' | 'shared' } | null = null;

type Shared = Awaited<ReturnType<typeof online.sharedRuns>>[number];

export function BoardsScreen({ library, playable, setlist, pick, thin, settings, onWatch, onBack }: Props) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const hints = useHints(settings);
  const mod = s.account?.role === 'owner' || s.account?.role === 'moderator';
  const server = useSyncExternalStore(serverSongs.subscribe, serverSongs.snapshot);
  // The server's songs have boards whether or not the player has them, on the web often none at all.
  const songs = useMemo(
    () =>
      boardSongs(
        library,
        playable,
        server.list.map((x) => server.held[x.id] ?? sharedMeta(x)),
      ),
    [library, playable, server.list, server.held],
  );
  const [from] = useState(() => watchedFrom);
  useEffect(() => void (watchedFrom = null), []);
  const [songId, setSongId] = useState<string>(() => from?.songId ?? setlist[0]?.id ?? songs[0]?.id ?? '');
  const at = Math.max(
    0,
    songs.findIndex((x) => x.id === songId),
  );
  const song = songs[at];
  // The board of the part and difficulty the player plays, or of whichever they choose to look at.
  const [part, setPart] = useState(from?.part ?? pick.part);
  const [difficulty, setDifficulty] = useState(from?.difficulty ?? pick.difficulty);
  const [week, setWeek] = useState(from?.week ?? false);
  const [view, setView] = useState<'songs' | 'shared'>(from?.view ?? 'songs');
  // The shared replays are a step into the boards, so back from them is the boards.
  const back = view === 'shared' ? () => setView('songs') : onBack;
  const watch = (scoreId: string) => {
    watchedFrom = { songId: song?.id ?? songId, part, difficulty, week, view };
    onWatch(scoreId);
  };
  const [find, setFind] = useState('');
  // The list narrowed by what is typed, in title or artist.
  const listed = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? songs.filter((x) => `${x.title} ${x.artist}`.toLowerCase().includes(q)) : songs;
  }, [songs, find]);
  const cover = useSongCover(song?.id ?? '', song?.cover);
  const tint = useTint(song && { title: song.title, cover });
  const own = song ? songParts(song.id, thin) : PARTS;
  const shown: Pick = { part: partAmong(part, own) ?? part, difficulty };

  const stepSong = (d: number) => {
    if (songs.length < 2) return;
    playSfx('tab');
    setSongId(songs[(at + d + songs.length) % songs.length].id);
  };
  const nextDifficulty = () => {
    playSfx('tab');
    setDifficulty(DIFFICULTIES[(DIFFICULTIES.indexOf(difficulty) + 1) % DIFFICULTIES.length]);
  };

  // The tab buttons (Q and E, the shoulder buttons) step through the parts the song has.
  const search = useRef<HTMLInputElement>(null);
  const nextPart = () => {
    if (own.length < 2) return;
    playSfx('tab');
    setPart(own[(own.indexOf(shown.part) + 1) % own.length]);
  };
  const tabRef = useRef({ own, shown });
  tabRef.current = { own, shown };
  useEffect(() => {
    const onTab = (e: Event) => {
      const d = (e as CustomEvent<number>).detail;
      const { own, shown } = tabRef.current;
      const i = own.indexOf(shown.part) + d;
      if (i < 0 || i >= own.length) return;
      playSfx('tab');
      menuPulse(d < 0 ? 'tab-left' : 'tab-right');
      setPart(own[i]);
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  useActions([
    { id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', bar: false, run: back },
    {
      id: 'boards-search',
      label: 'Find a song',
      icon: Search,
      ...keysOf('boards.search'),
      bar: false,
      run: () => (setView('songs'), search.current?.focus()),
    },
    { id: 'boards-prev', label: 'Previous song', icon: ChevronLeft, ...keysOf('boards.prevSong'), bar: false, run: () => stepSong(-1) },
    { id: 'boards-next', label: 'Next song', icon: ChevronRight, ...keysOf('boards.nextSong'), bar: false, run: () => stepSong(1) },
    { id: 'boards-part', label: 'Next part', icon: PART_ICON[shown.part], ...keysOf('boards.part'), bar: view === 'songs', run: nextPart },
    {
      id: 'boards-difficulty',
      label: 'Next difficulty',
      icon: Trophy,
      ...keysOf('boards.difficulty'),
      bar: view === 'songs',
      run: nextDifficulty,
    },
    {
      id: 'boards-week',
      label: week ? 'All time' : 'This week',
      icon: Trophy,
      ...keysOf('boards.week'),
      bar: view === 'songs',
      run: () => setWeek((w) => !w),
    },
    {
      id: 'boards-replays',
      label: view === 'songs' ? 'Shared replays' : 'Song boards',
      icon: Share2,
      ...keysOf('boards.replays'),
      bar: false,
      run: () => setView((v) => (v === 'songs' ? 'shared' : 'songs')),
    },
  ]);

  if (!s.account)
    return (
      <div className="page boards">
        <PageHead title="Leaderboards" hints={hints} onBack={onBack} />
        <p className="hint">Sign in to a server on the main menu’s Online tab to see its leaderboards.</p>
      </div>
    );

  const keys = hints.mode === 'keyboard' || hints.mode === 'mouse';
  return (
    <div className="page boards">
      <PageHead title={view === 'songs' ? 'Leaderboards' : 'Shared replays'} hints={hints} onBack={back}>
        {view === 'songs' && songs.length > 0 && (
          <label className="find white" data-ring-box>
            {keys ? <Hint kbd={keysOf('boards.search').kbd} {...hints} /> : <Search strokeWidth={ICON_STROKE} aria-hidden />}
            <input
              ref={search}
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find a song"
              aria-label="Find a song"
              spellCheck={false}
              enterKeyHint="search"
            />
          </label>
        )}
        <button type="button" className="btn" data-action="boards-replays" onClick={() => setView(view === 'songs' ? 'shared' : 'songs')}>
          {view === 'songs' ? 'Shared replays' : 'Leaderboards'}
          <Hint {...keysOf('boards.replays')} {...hints} />
        </button>
      </PageHead>
      {view === 'shared' ? (
        <main className="pane lb-shared">
          <p className="pane-note">Runs players chose to share, newest first. Watch any of them.</p>
          <SharedRuns library={library} onWatch={watch} onProblem={notify.error} />
        </main>
      ) : !song && !server.ready ? (
        <p className="pane-note">Loading the server’s songs…</p>
      ) : !song ? (
        <EmptyPoster who="lead" title="No boards yet">
          The server has no songs yet. Add one of your own and play it to see its board.
        </EmptyPoster>
      ) : (
        <div className="panes lb">
          {/* First the song, then its board: the player's own songs with charts, then the server's. */}
          <ol className="lb-songs" aria-label="Songs" data-nav-group="boards-side">
            {listed.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  className={x.id === song.id ? 'on' : ''}
                  aria-current={x.id === song.id}
                  data-autofocus={x.id === song.id ? '' : undefined}
                  onClick={() => setSongId(x.id)}
                >
                  <SongCover id={x.id} blob={x.cover} title={x.title} />
                  <span className="two">
                    <span className="two-title">{posterTitle(x.title, x.artist)}</span>
                    <span className="two-sub">{x.artist || 'Unknown artist'}</span>
                  </span>
                </button>
              </li>
            ))}
            {listed.length === 0 && <li className="hint">No song matches “{find}”.</li>}
          </ol>
          <main className="lb-board" style={tintStyle(tint)}>
            <Grooves />
            <header className="lb-head">
              <Cover blob={cover} title={song.title} key={song.id} />
              <span className="lb-words">
                <span className="lb-artist">{song.artist || 'Unknown artist'}</span>
                <FitTitle className="lb-title" title={song.title} artist={song.artist} />
              </span>
            </header>
            <div className="lb-segs">
              <Seg
                label="When"
                value={week ? 'week' : 'all'}
                options={[
                  { value: 'week', label: 'This week' },
                  { value: 'all', label: 'All time' },
                ]}
                onPick={(v) => setWeek(v === 'week')}
              />
              <Seg
                label="Part"
                value={shown.part}
                options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p], disabled: !own.includes(p) }))}
                onPick={setPart}
              />
              <Seg
                label="Difficulty"
                value={difficulty}
                options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
                onPick={setDifficulty}
              />
            </div>
            <SongBoard
              song={song}
              held={!!server.held[song.id]}
              pick={shown}
              week={week}
              mod={mod}
              onWatch={watch}
              onProblem={notify.error}
            />
          </main>
        </div>
      )}
    </div>
  );
}

/** A run's line: place, name, score and accuracy, and Watch. */
function Row({
  l,
  me,
  mod,
  onWatch,
  onRemove,
  onShare,
}: {
  l: RankLine;
  me: boolean;
  /** A moderator's board: every row keeps room for Remove, so the columns stay in line. */
  mod: boolean;
  onWatch(): void;
  onRemove?: () => void;
  onShare?: () => void;
}) {
  return (
    <li className={me ? 'me' : ''} style={{ ['--i' as string]: Math.min(l.rank, 12) }}>
      <span className="lb-rank">{l.rank}</span>
      <span className="lb-name">
        <span className="lb-who">{l.name}</span>
        {me && <span className="lb-tag you">You</span>}
        {l.fullCombo && <span className="lb-tag">Full combo</span>}
      </span>
      {onShare && (
        <button
          type="button"
          className={`btn small lb-share ${l.shared ? 'on' : ''}`}
          aria-pressed={l.shared}
          title={l.shared ? 'Everyone finds it under Shared replays. Press to stop sharing it.' : 'Puts your run under Shared replays'}
          onClick={onShare}
        >
          {l.shared ? 'Shared' : 'Share'}
        </button>
      )}
      <Stars n={l.stars} />
      <span className="lb-acc">{Math.round(l.accuracy * 100)}%</span>
      <span className="lb-score">{l.score.toLocaleString()}</span>
      <span className="lb-acts">
        <button type="button" className="icon-btn" aria-label={`Watch ${l.name}’s run`} title="Watch" onClick={onWatch}>
          <Eye strokeWidth={ICON_STROKE} aria-hidden />
        </button>
        {mod && !onRemove && <span className="icon-btn" aria-hidden />}
        {onRemove && (
          <button type="button" className="icon-btn" aria-label={`Remove ${l.name}’s run`} title="Remove" onClick={onRemove}>
            <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
          </button>
        )}
      </span>
    </li>
  );
}

/**
 * One song's board on a part and difficulty: of the chart this device plays, or, for a song only the
 * server has, of the chart most players there have played (so looking at a board downloads no song).
 */
function SongBoard({
  song,
  held,
  pick,
  week,
  mod,
  onWatch,
  onProblem,
}: {
  song: SongMeta;
  /** Streamed from the server: its charts are on this device from then on. */
  held: boolean;
  pick: Pick;
  week: boolean;
  mod: boolean;
  onWatch(id: string): void;
  onProblem(m: string): void;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [none, setNone] = useState(false);
  /** The board did not come (said in a notification): nothing is loading any more. */
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  /** The run a moderator asked to remove, waiting for them to say yes. */
  const [removing, setRemoving] = useState<RankLine | null>(null);
  const problemRef = useRef(onProblem);
  problemRef.current = onProblem;
  // A run posted, shared or taken off this song's boards elsewhere: the board is fetched again, quietly.
  useEffect(() => online.onChanged(['boards'], (songs) => (!songs || songs.has(song.id)) && setVersion((v) => v + 1)), [song.id]);
  /** What the board on screen is of: a new one starts from Loading, a live refresh keeps the old one up meanwhile. */
  const shownKey = useRef('');
  useEffect(() => {
    let live = true;
    const key = `${song.id}/${pick.part}/${pick.difficulty}/${week}`;
    if (key !== shownKey.current) {
      shownKey.current = key;
      setBoard(null);
      setNone(false);
      setFailed(false);
    }
    void (async () => {
      const chart = await analysisManager.chart(song.id, pick.part, pick.difficulty).catch(() => undefined);
      if (!live) return;
      if (chart && !chart.notes.length) return setNone(true);
      try {
        const id = chart ? await chartId(chart) : mostPlayedChart(await online.songBoards(song.id), pick.part, pick.difficulty);
        const b = id ? await online.rankings(song.id, id, pick.part, pick.difficulty, week) : { lines: [], me: null };
        if (!live) return;
        setBoard(b);
        setFailed(false);
      } catch (e) {
        if (!live) return;
        setFailed(true);
        problemRef.current((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [song.id, held, pick.part, pick.difficulty, week, version]);

  if (none) return <p className="lb-none">This song has no {PART_LABEL[pick.part].toLowerCase()} notes at this difficulty.</p>;
  if (!board)
    return <p className="lb-none">{failed ? 'The board did not load. Pick the song again to try once more.' : 'Loading the board…'}</p>;
  const mine = board.me;
  const remove = (l: RankLine) =>
    void online.removeScore(l.scoreId, 'Removed from the leaderboard by a moderator').then(
      () => setVersion((v) => v + 1),
      (e) => onProblem((e as Error).message),
    );
  const share = () =>
    mine &&
    void online.share(mine.scoreId, !mine.shared).then(
      () => setVersion((v) => v + 1),
      (e) => onProblem((e as Error).message),
    );
  const row = (l: RankLine) => (
    <Row
      key={l.scoreId}
      l={l}
      me={l.scoreId === mine?.scoreId}
      mod={mod}
      onShare={l.scoreId === mine?.scoreId ? share : undefined}
      onWatch={() => onWatch(l.scoreId)}
      onRemove={mod && l.scoreId !== mine?.scoreId ? () => setRemoving(l) : undefined}
    />
  );
  return (
    <div className="lb-list">
      {board.lines.length === 0 ? (
        <p className="lb-none">
          {week ? 'Nobody has played this chart here this week.' : 'Nobody has played this chart on this server yet.'} Finish it to be
          first.
        </p>
      ) : (
        <ol className="lb-rows" aria-label="Rankings">
          {board.lines.map(row)}
        </ol>
      )}
      {mine && mine.rank > board.lines.length && <ol className="lb-rows pinned">{row(mine)}</ol>}
      {removing && (
        <Dialog title="Remove the run" variant="card" closeLabel="Keep it" onClose={() => setRemoving(null)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Remove {removing.name}’s run?</h2>
              <p className="hint">
                It leaves the server’s boards for good: rank {removing.rank} here, {removing.score.toLocaleString()}.
              </p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep it
                <EscHint />
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  remove(removing);
                  close();
                }}
              >
                Remove
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}

/** The replays players shared, newest first. */
function SharedRuns({ library, onWatch, onProblem }: { library: SongMeta[]; onWatch(id: string): void; onProblem(m: string): void }) {
  const [shared, setShared] = useState<Shared[] | null>(null);
  const problemRef = useRef(onProblem);
  problemRef.current = onProblem;
  useEffect(() => {
    const load = () => void online.sharedRuns().then(setShared, (e) => (setShared([]), problemRef.current((e as Error).message)));
    load();
    return online.onChanged(['replays'], load);
  }, []);
  const have = (id: string) => library.some((x) => x.id === id);
  const server = useSyncExternalStore(serverSongs.subscribe, serverSongs.snapshot);
  /** Where the music of a run comes from: the library, streamed from the server, or none. */
  const music = (id: string) => (have(id) || server.held[id] ? 'own' : server.list.some((x) => x.id === id && x.audio) ? 'stream' : 'none');
  if (!shared) return <p className="pane-note">Loading the shared replays…</p>;
  if (!shared.length)
    return (
      <EmptyPoster who="vocals" title="Nothing shared yet">
        Nobody has shared a replay. Share yours from a song’s board.
      </EmptyPoster>
    );
  return (
    <ol className="lb-rows dark" aria-label="Shared replays">
      {shared.map((r, i) => {
        const from = music(r.songId);
        return (
          <li key={r.scoreId} style={{ ['--i' as string]: Math.min(i, 12) }}>
            <span className="two">
              <span className="two-title">{r.title}</span>
              <span className="two-sub">
                {r.name}, {PART_LABEL[r.part]}, {DIFFICULTY_LABEL[r.difficulty]}
                {from === 'stream' ? '. Streams the song' : from === 'none' ? '. Plays without music' : ''}
              </span>
            </span>
            <span className="lb-score">{r.score.toLocaleString()}</span>
            <span className="lb-acc">{Math.round(r.accuracy * 100)}%</span>
            <button
              type="button"
              className="btn"
              title={
                {
                  own: undefined,
                  stream: 'Streams the song from the server',
                  none: 'Plays without music: neither you nor the server has this song',
                }[from]
              }
              onClick={() => onWatch(r.scoreId)}
            >
              Watch
            </button>
          </li>
        );
      })}
    </ol>
  );
}
