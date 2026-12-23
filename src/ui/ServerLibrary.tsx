/**
 * The server's own library, on the admin page: the songs everyone on the server can stream or
 * download, which the owner and moderators keep. A list with covers to search and sort, the song
 * picked shown beside it (change its details: every downloaded copy follows, the game checks each
 * song's hash; or remove it from the server), and songs added from the player's library, several at
 * once. Songs can be selected together, to remove them or to overwrite their details with those of
 * the player's own library, which the page compares with the server's.
 */
import { ArrowLeft, Check, CheckSquare, Clock3, HardDrive, Pencil, Plus, RefreshCw, Search, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isTextField } from '../input/inputMode';
import { coverHashOf, detailsDiff, type DetailsDiff } from '../net/songDetails';
import { albumName } from './albumName';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { online } from '../net/client';
import type { SharedSong } from '../net/protocol';
import { serverSongs } from '../net/serverSongs';
import type { SongMeta } from '../storage/db';
import { songFile } from '../storage/songFile';
import { EscHint, Hint, useActions, useHints, type Action } from './actions';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import { ICON_STROKE } from './icons';

type Sort = 'new' | 'title' | 'artist';
const SORTS: [Sort, string][] = [
  ['new', 'Newest'],
  ['title', 'Title'],
  ['artist', 'Artist'],
];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const hours = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`);
const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`);

/** Covers fetched from the server, by song and by the cover's hash (kept while the game runs). */
const covers = new Map<string, Promise<Blob | null>>();
function useServerCover(song: SharedSong) {
  const [blob, setBlob] = useState<Blob | undefined>();
  useEffect(() => {
    if (!song.cover) return setBlob(undefined);
    let live = true;
    const key = `${song.id}:${song.coverHash ?? ''}`;
    if (!covers.has(key))
      covers.set(
        key,
        online.songCover(song.id, song.coverHash).catch(() => null),
      );
    void covers.get(key)!.then((b) => live && setBlob(b ?? undefined));
    return () => {
      live = false;
    };
  }, [song.id, song.cover, song.coverHash]);
  return blob;
}

const songsOf = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/** What of a song would be overwritten, in words: "title, cover". */
const whatDiffers = (d: DetailsDiff) => (['title', 'artist', 'album', 'cover'] as const).filter((k) => d[k]).join(', ');

/** The server's songs that the player has too, under other details, by id. */
function useDiffs(library: SongMeta[], list: SharedSong[]) {
  const [diffs, setDiffs] = useState<ReadonlyMap<string, DetailsDiff>>(new Map());
  useEffect(() => {
    let live = true;
    const mine = new Map(library.map((s) => [s.id, s]));
    void Promise.all(
      list.map(async (there): Promise<[string, DetailsDiff] | null> => {
        const own = mine.get(there.id);
        const diff = own && detailsDiff(own, there, await coverHashOf(own.cover).catch(() => undefined));
        return diff ? [there.id, diff] : null;
      }),
    ).then((found) => live && setDiffs(new Map(found.filter((x) => x !== null))));
    return () => {
      live = false;
    };
  }, [library, list]);
  return diffs;
}

export function ServerCover({ song, className }: { song: SharedSong; className?: string }) {
  return <Cover blob={useServerCover(song)} title={song.title} className={className} />;
}

export function ServerLibrary({
  library,
  list,
  settings,
  onChange,
  onBack,
  extra = [],
}: {
  library: SongMeta[];
  list: SharedSong[];
  settings: Settings;
  onChange(): void;
  onBack(): void;
  /** The page's other actions (going to another section), kept while this one declares its own. */
  extra?: Action[];
}) {
  const hints = useHints(settings);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** Songs selected to act on together, where a Shift-click's run starts, and the song the player is on. */
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  /** The songs asked about: which of the player's details to put on the server, or whether to remove them. */
  const [syncing, setSyncing] = useState<SharedSong[] | null>(null);
  const [removing, setRemoving] = useState<SharedSong[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** Songs just added that the server has already in another file, to add anyway or leave out. */
  const [twins, setTwins] = useState<{ song: SongMeta; why: string }[]>([]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const found = list.filter((x) => !q || `${x.title} ${x.artist} ${x.by ?? ''}`.toLowerCase().includes(q));
    const by = (k: 'title' | 'artist') => (a: SharedSong, b: SharedSong) => a[k].localeCompare(b[k], undefined, { sensitivity: 'base' });
    return found.sort(sort === 'new' ? (a, b) => b.created - a.created : by(sort));
  }, [list, q, sort]);
  const song = list.find((x) => x.id === picked) ?? null;
  const onServer = new Set(list.map((x) => x.id));
  const addable = library.filter((x) => !onServer.has(x.id));
  const total = list.reduce((n, x) => n + x.duration, 0);
  const size = list.reduce((n, x) => n + x.size, 0);
  const diffs = useDiffs(library, list);
  const differing = list.filter((x) => diffs.has(x.id));
  // Songs that left the server leave the selection too.
  const selected = list.filter((x) => selection.has(x.id));
  const selecting = selected.length > 0;
  const here = shown.find((x) => x.id === current) ?? null;
  const allShown = shown.length > 0 && shown.every((x) => selection.has(x.id));

  const select = (id: string) => {
    setSelection((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setAnchor(id);
  };
  /** Selects every shown song from the last one selected to this one (Shift-click). */
  const selectRange = (id: string) => {
    const from = shown.findIndex((x) => x.id === (anchor ?? id));
    const to = shown.findIndex((x) => x.id === id);
    if (from < 0) return select(id);
    setSelection((was) => new Set([...was, ...shown.slice(Math.min(from, to), Math.max(from, to) + 1).map((x) => x.id)]));
  };
  const clear = () => setSelection(new Set());
  const selectAll = () => (allShown ? clear() : setSelection(new Set([...selection, ...shown.map((x) => x.id)])));
  // Ctrl+A (Cmd+A on a Mac) selects every song shown, as in the music library.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'KeyA' || !(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return;
      if (document.querySelector('[data-modal]')) return;
      e.preventDefault();
      setSelection(new Set(shown.map((x) => x.id)));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [shown]);

  const done = (text: string) => {
    setNote(text);
    onChange();
    void serverSongs.refresh();
  };
  const startSync = () => setSyncing(selecting ? selected.filter((x) => diffs.has(x.id)) : differing);

  useActions([
    selecting
      ? // Its own id: `back` presses the button at the top of the page, which leaves the section.
        { id: 'admin-clear', label: 'Clear selection', icon: X, kbd: 'Escape', sfx: 'back', run: clear }
      : { id: 'back', label: 'Overview', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', run: onBack },
    {
      id: 'admin-select',
      label: here && selection.has(here.id) ? 'Deselect' : 'Select several',
      icon: CheckSquare,
      ...keysOf('admin.select'),
      disabled: !here,
      run: () => here && select(here.id),
    },
    { id: 'admin-sync', label: 'Sync my details', icon: RefreshCw, ...keysOf('admin.sync'), bar: false, run: startSync },
    {
      id: 'admin-remove',
      label: 'Remove from the server',
      icon: Trash2,
      ...keysOf('admin.remove'),
      bar: false,
      disabled: !selecting && !here,
      // Asks first, as the button does.
      run: () => setRemoving(selecting ? selected : here ? [here] : null),
    },
    ...extra.filter((a) => a.id !== 'admin-library'),
    { id: 'admin-add', label: 'Add songs', icon: Plus, ...keysOf('admin.add'), bar: false, run: () => setAdding(true) },
    {
      id: 'admin-sort',
      label: 'Sort',
      icon: Clock3,
      ...keysOf('admin.sort'),
      bar: false,
      run: () => setSort(SORTS[(SORTS.findIndex(([s]) => s === sort) + 1) % SORTS.length][0]),
    },
  ]);

  return (
    <div className="srvlib">
      <div className="srvlib-bar">
        <p className="srvlib-stats">
          <strong>{list.length}</strong> {list.length === 1 ? 'song' : 'songs'}
          {list.length > 0 && (
            <span className="dim">
              {' '}
              · {hours(total)} · {bytes(size)}
            </span>
          )}
        </p>
        <label className="admin-search srvlib-search">
          <Search strokeWidth={ICON_STROKE} aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Song, artist or player"
            aria-label="Find a song"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="srvlib-clear" aria-label="Clear the search" onClick={() => setQuery('')}>
              <X strokeWidth={ICON_STROKE} aria-hidden />
            </button>
          )}
        </label>
        <div className="choice-pair srvlib-sort" role="radiogroup" aria-label="Sort by">
          {SORTS.map(([s, label]) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={sort === s}
              className={`choice ${sort === s ? 'on' : ''}`}
              onClick={() => setSort(s)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          data-action="admin-sync"
          title="Overwrites titles, artists, albums and covers on the server with those in your library"
          onClick={startSync}
        >
          <RefreshCw strokeWidth={ICON_STROKE} aria-hidden />
          Sync my details
          {differing.length > 0 && (
            <span className="srvlib-count" aria-label={`${songsOf(differing.length)} differ`}>
              {differing.length}
            </span>
          )}
          <Hint {...keysOf('admin.sync')} {...hints} />
        </button>
        <button type="button" className="btn primary" data-action="admin-add" data-autofocus onClick={() => setAdding(true)}>
          <Plus strokeWidth={ICON_STROKE} aria-hidden />
          Add songs
          <Hint {...keysOf('admin.add')} {...hints} />
        </button>
      </div>
      {note && (
        <p className="hint srvlib-note" role="status">
          {note}
        </p>
      )}

      <div className="srvlib-body">
        <ol className="srvlib-list" aria-label="The server's songs">
          {!list.length && (
            <li className="srvlib-empty">
              <p className="hint">No songs on the server yet. Add some from your library: everyone here can play them then.</p>
            </li>
          )}
          {list.length > 0 && !shown.length && (
            <li className="srvlib-empty">
              <p className="hint">No song like “{query.trim()}”.</p>
            </li>
          )}
          {shown.map((x) => (
            <li key={x.id} className={`srvlib-item ${selection.has(x.id) ? 'selected' : ''}`}>
              {/* The keys and the controller select the song they are on, so only pressing needs this one. */}
              <button
                type="button"
                className="srvlib-pick"
                role="checkbox"
                aria-checked={selection.has(x.id)}
                aria-label={`Select ${x.title}`}
                data-nav-skip
                onClick={(e) => (e.shiftKey ? selectRange(x.id) : select(x.id))}
              >
                <span className="srvlib-tick" aria-hidden>
                  {selection.has(x.id) && <Check strokeWidth={3} />}
                </span>
              </button>
              <button
                type="button"
                className={`srvlib-row ${!selecting && picked === x.id ? 'on' : ''}`}
                aria-pressed={selecting ? selection.has(x.id) : picked === x.id}
                onFocus={() => setCurrent(x.id)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setCurrent(x.id)}
                onClick={(e) => {
                  setCurrent(x.id);
                  if (e.shiftKey) return selectRange(x.id);
                  // Once some are selected, pressing a song selects it too.
                  if (e.ctrlKey || e.metaKey || selecting) return select(x.id);
                  setAnchor(x.id);
                  setPicked(picked === x.id ? null : x.id);
                }}
              >
                <ServerCover song={x} className="srvlib-cover" />
                <span className="srvlib-text">
                  <span className="srvlib-title">{x.title}</span>
                  <span className="srvlib-artist">{x.artist || 'Unknown artist'}</span>
                </span>
                {diffs.has(x.id) && (
                  <span className="srvlib-differs" title={`Yours has another ${whatDiffers(diffs.get(x.id)!)}`}>
                    Differs from yours
                  </span>
                )}
                {!x.audio && <span className="admin-role">Charts only</span>}
                <span className="srvlib-by">{x.by ?? 'a removed account'}</span>
                <span className="srvlib-len">{clock(x.duration)}</span>
              </button>
            </li>
          ))}
        </ol>
        {selecting ? (
          <aside className="srvlib-detail several" aria-label="The songs selected">
            <h2 className="srvlib-many">{songsOf(selected.length)} selected</h2>
            <div className="srvlib-facts">
              <span>
                <Clock3 strokeWidth={ICON_STROKE} aria-hidden /> {hours(selected.reduce((n, x) => n + x.duration, 0))}
              </span>
              <span>
                <HardDrive strokeWidth={ICON_STROKE} aria-hidden /> {bytes(selected.reduce((n, x) => n + x.size, 0))}
              </span>
            </div>
            <div className="srvlib-edit-row">
              <button type="button" className="btn" onClick={selectAll}>
                {allShown ? 'Select none' : query ? 'Select all found' : 'Select all'}
              </button>
              <button type="button" className="btn quiet" data-action="admin-clear" data-sfx="back" onClick={clear}>
                Clear
                <EscHint />
              </button>
            </div>
            <button type="button" className="btn" disabled={!selected.some((x) => diffs.has(x.id))} onClick={startSync}>
              <RefreshCw strokeWidth={ICON_STROKE} aria-hidden />
              Sync my details
            </button>
            <p className="hint">
              {selected.some((x) => diffs.has(x.id))
                ? `${songsOf(selected.filter((x) => diffs.has(x.id)).length)} of these ${selected.filter((x) => diffs.has(x.id)).length === 1 ? 'has' : 'have'} other details in your library.`
                : 'None of these has other details in your library.'}
            </p>
            <button type="button" className="btn danger srvlib-remove" onClick={() => setRemoving(selected)}>
              <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
              Remove {songsOf(selected.length)}
            </button>
          </aside>
        ) : (
          <SongDetail
            // Made anew once its details changed on the server, so its fields show those.
            key={song ? `${song.id}:${song.hash}` : 'none'}
            song={song}
            diff={song ? diffs.get(song.id) : undefined}
            onSync={() => song && setSyncing([song])}
            onRemove={() => song && setRemoving([song])}
            onDone={done}
          />
        )}
      </div>

      {syncing && (
        <SyncDetails
          songs={syncing.flatMap((there) => {
            const mine = library.find((s) => s.id === there.id);
            const diff = diffs.get(there.id);
            return mine && diff ? [{ there, mine, diff }] : [];
          })}
          older={list.some((x) => x.coverHash === undefined)}
          onClose={() => setSyncing(null)}
          onDone={(text) => (clear(), done(text))}
        />
      )}
      {removing && (
        <RemoveSongs songs={removing} onClose={() => setRemoving(null)} onDone={(text) => (clear(), setPicked(null), done(text))} />
      )}

      {adding && (
        <AddSongs
          songs={addable}
          onClose={() => setAdding(false)}
          onAdded={(n, failed, found) => {
            setNote(
              `${n} ${n === 1 ? 'song is' : 'songs are'} on the server now.${failed.length ? ` Not added: ${failed.join('; ')}` : ''}`,
            );
            setTwins(found);
            onChange();
            void serverSongs.refresh();
          }}
        />
      )}
      {twins.length > 0 && (
        <Dialog title="Already on the server" variant="card" closeLabel="Leave them out" onClose={() => setTwins([])}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Already on the server</h2>
              <p className="hint">
                {twins.length === 1 ? 'This song sounds like one' : 'These songs sound like ones'} the server has in another file:
              </p>
              <ul className="dup-found">
                {twins.map((t) => (
                  <li key={t.song.id}>
                    <strong>{t.song.title}</strong> <span className="dim">{t.why.replace(/^This song is /, '')}</span>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Leave {twins.length === 1 ? 'it' : 'them'} out
                <EscHint />
              </button>
              <button
                type="button"
                className="btn wide"
                onClick={() => {
                  const list = twins;
                  close();
                  void (async () => {
                    let n = 0;
                    for (const t of list)
                      await online.shareSong(await songFile(t.song.id), true).then(
                        () => n++,
                        () => {},
                      );
                    setNote(`${n} ${n === 1 ? 'song was' : 'songs were'} added anyway. They show under Possible duplicates.`);
                    onChange();
                    void serverSongs.refresh();
                  })();
                }}
              >
                Add {twins.length === 1 ? 'it' : 'them'} anyway
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}

/** The song picked: its cover large, what the server knows of it, changing its details and removing it. */
function SongDetail({
  song,
  diff,
  onSync,
  onRemove,
  onDone,
}: {
  song: SharedSong | null;
  /** What the player's own copy says differently, if they have one that does. */
  diff?: DetailsDiff;
  onSync(): void;
  onRemove(): void;
  onDone(note: string): void;
}) {
  const [title, setTitle] = useState(song?.title ?? '');
  const [artist, setArtist] = useState(song?.artist ?? '');
  const [album, setAlbum] = useState(song?.album ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!song)
    return (
      <aside className="srvlib-detail empty">
        <p className="hint">Pick a song to change its details or take it off the server. Tick several to do it to all of them.</p>
      </aside>
    );
  const changed = title.trim() !== song.title || artist.trim() !== song.artist || album.trim() !== (song.album ?? '');
  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
      onDone(done);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="srvlib-detail" aria-label={song.title}>
      <ServerCover song={song} className="srvlib-detail-cover" />
      <div className="srvlib-facts">
        <span>
          <Clock3 strokeWidth={ICON_STROKE} aria-hidden /> {clock(song.duration)}
        </span>
        <span>
          <HardDrive strokeWidth={ICON_STROKE} aria-hidden /> {song.audio ? bytes(song.size) : 'Charts only'}
        </span>
        <span>
          <UserRound strokeWidth={ICON_STROKE} aria-hidden /> {song.by ?? 'A removed account'} ·{' '}
          {new Date(song.created).toLocaleDateString()}
        </span>
      </div>
      <form
        className="srvlib-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed && title.trim())
            void run(
              () => online.editSong(song.id, { title: title.trim(), artist: artist.trim(), album: album.trim() }),
              'Saved. Every copy players downloaded follows.',
            );
        }}
      >
        <label className="meta-field">
          <span className="dim">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </label>
        <label className="meta-field">
          <span className="dim">Artist</span>
          <input value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={200} />
        </label>
        {song.album !== undefined && (
          <label className="meta-field">
            <span className="dim">Album</span>
            <input
              value={album}
              onChange={(e) => setAlbum(e.target.value)}
              maxLength={200}
              placeholder={albumName({ title: title.trim() || song.title })}
            />
          </label>
        )}
        <div className="srvlib-edit-row">
          <button type="submit" className="btn primary" disabled={!changed || !title.trim() || busy}>
            <Pencil strokeWidth={ICON_STROKE} aria-hidden />
            Save
          </button>
          {changed && (
            <button
              type="button"
              className="btn quiet"
              onClick={() => (setTitle(song.title), setArtist(song.artist), setAlbum(song.album ?? ''))}
            >
              Undo
            </button>
          )}
        </div>
      </form>
      {diff && (
        <div className="srvlib-yours">
          <p className="hint">Your copy has another {whatDiffers(diff)}.</p>
          <button type="button" className="btn" disabled={busy} onClick={onSync}>
            <RefreshCw strokeWidth={ICON_STROKE} aria-hidden />
            Sync my details
          </button>
        </div>
      )}
      <button type="button" className="btn danger srvlib-remove" disabled={busy} onClick={onRemove}>
        <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
        Remove from the server
      </button>
      {problem && <p className="party-error">{problem}</p>}
    </aside>
  );
}

/** Asks before songs leave the server, then removes them one after another. */
function RemoveSongs({ songs, onClose, onDone }: { songs: SharedSong[]; onClose(): void; onDone(note: string): void }) {
  const [at, setAt] = useState(0);
  const one = songs.length === 1 ? songs[0] : null;
  const remove = async (close: () => void) => {
    const failed: string[] = [];
    for (let i = 0; i < songs.length; i++) {
      setAt(i + 1);
      await online.removeSong(songs[i].id, 'Removed by an admin').catch((e: Error) => failed.push(`${songs[i].title} (${e.message})`));
    }
    const gone = songs.length - failed.length;
    onDone(
      `${one && gone ? `“${one.title}” was` : `${songsOf(gone)} ${gone === 1 ? 'was' : 'were'}`} removed from the server.${failed.length ? ` Not removed: ${failed.join('; ')}` : ''}`,
    );
    close();
  };
  return (
    <Dialog title={one ? 'Remove the song' : 'Remove the songs'} variant="card" closeLabel="Keep them" onClose={onClose}>
      {(close) => (
        <div className="pause-card">
          <h2 className="display">{one ? `Remove “${one.title}”?` : `Remove ${songsOf(songs.length)}?`}</h2>
          <p className="hint">
            {one ? 'It leaves' : 'They leave'} the server’s library, for everyone on the server. Copies players downloaded stay with them.
          </p>
          {at > 0 && (
            <div className="srvlib-progress" role="status">
              <span>
                Removing {at} of {songs.length}…
              </span>
              <span className="srvlib-progress-bar" style={{ ['--p' as string]: (at - 1) / songs.length }} />
            </div>
          )}
          <button type="button" className="btn primary big" data-autofocus data-sfx="back" disabled={at > 0} onClick={close}>
            Keep {one ? 'it' : 'them'}
            <EscHint />
          </button>
          <button type="button" className="btn danger wide" disabled={at > 0} onClick={() => void remove(close)}>
            Remove
          </button>
        </div>
      )}
    </Dialog>
  );
}

interface Differing {
  there: SharedSong;
  mine: SongMeta;
  diff: DetailsDiff;
}

/** What of one song would change on the server: the old words struck out, the player's after them. */
function Changes({ diff, mine }: { diff: DetailsDiff; mine: SongMeta }) {
  const line = (label: string, d: { from: string; to: string } | undefined, none: string) =>
    d && (
      <span className="srvlib-change">
        {label} <s>{d.from || none}</s> <strong>{d.to || none}</strong>
      </span>
    );
  return (
    <>
      {line('Title', diff.title, 'none')}
      {line('Artist', diff.artist, 'Unknown artist')}
      {line('Album', diff.album, 'none')}
      {diff.cover && <span className="srvlib-change">{mine.cover ? 'Your cover' : 'No cover'}</span>}
    </>
  );
}

/**
 * Songs whose details in the player's library differ from the server's: shown with what would change,
 * all ticked to begin with, then overwritten one after another.
 */
function SyncDetails({
  songs,
  older,
  onClose,
  onDone,
}: {
  songs: Differing[];
  /** The server is of an older build, which takes titles and artists only. */
  older: boolean;
  onClose(): void;
  onDone(note: string): void;
}) {
  // The songs as they were when this opened: the list behind it follows each one that is done.
  const [rows] = useState(songs);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(songs.map((x) => x.there.id)));
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const all = rows.every((x) => ticked.has(x.there.id));
  const toggle = (id: string) =>
    setTicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const sync = async (close: () => void) => {
    const todo = rows.filter((x) => ticked.has(x.there.id));
    const failed: string[] = [];
    for (let i = 0; i < todo.length; i++) {
      setProgress({ at: i + 1, of: todo.length });
      const { there, diff } = todo[i];
      try {
        if (diff.title || diff.artist || diff.album)
          await online.editSong(there.id, {
            title: diff.title?.to ?? there.title,
            artist: diff.artist?.to ?? there.artist,
            ...(diff.album ? { album: diff.album.to } : {}),
          });
        if (diff.cover) await online.setSongCover(there.id, diff.cover.to);
      } catch (e) {
        failed.push(`${there.title} (${(e as Error).message})`);
      }
    }
    const n = todo.length - failed.length;
    onDone(
      `${songsOf(n)} on the server ${n === 1 ? 'has' : 'have'} your details now. Copies players downloaded follow.${failed.length ? ` Not changed: ${failed.join('; ')}` : ''}`,
    );
    close();
  };
  return (
    <Dialog title="Sync my details" variant="card" className="wide-card" closeLabel="Cancel" onClose={onClose}>
      {(close) => (
        <div className="window-body srvlib-add">
          <h2 className="display">Sync my details</h2>
          {rows.length === 0 ? (
            <p className="hint">
              The songs you share with the server have the same details in your library. There is nothing to overwrite.
            </p>
          ) : (
            <>
              <div className="srvlib-add-bar">
                <p className="hint">These songs differ in your library. What is ticked overwrites the server’s, for everyone.</p>
                <button
                  type="button"
                  className="btn small"
                  disabled={!!progress}
                  onClick={() => setTicked(all ? new Set() : new Set(rows.map((x) => x.there.id)))}
                >
                  {all ? 'None' : 'All'}
                </button>
              </div>
              <ol className="srvlib-add-list">
                {rows.map(({ there, mine, diff }) => (
                  <li key={there.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={ticked.has(there.id)}
                      className={`srvlib-add-row ${ticked.has(there.id) ? 'on' : ''}`}
                      disabled={!!progress}
                      onClick={() => toggle(there.id)}
                    >
                      <span className="srvlib-tick" aria-hidden>
                        {ticked.has(there.id) && <Check strokeWidth={3} />}
                      </span>
                      <Cover blob={mine.cover} title={mine.title} className="srvlib-cover" />
                      <span className="srvlib-text">
                        <span className="srvlib-title">{mine.title}</span>
                        <Changes diff={diff} mine={mine} />
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
          {older && <p className="hint">This server is an older build: it takes titles and artists, but not albums and covers.</p>}
          {progress && (
            <div className="srvlib-progress" role="status">
              <span>
                Changing {progress.at} of {progress.of}…
              </span>
              <span className="srvlib-progress-bar" style={{ ['--p' as string]: (progress.at - 1) / progress.of }} />
            </div>
          )}
          <div className="srvlib-add-actions">
            <button type="button" className="btn" data-sfx="back" onClick={close} disabled={!!progress}>
              {rows.length ? 'Cancel' : 'Close'}
              <EscHint />
            </button>
            {rows.length > 0 && (
              <button
                type="button"
                className="btn primary"
                data-autofocus
                disabled={!ticked.size || !!progress}
                onClick={() => void sync(close)}
              >
                <RefreshCw strokeWidth={ICON_STROKE} aria-hidden />
                Overwrite {songsOf(ticked.size)}
              </button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Songs of the player's library to add to the server: ticked, then added one after another. */
function AddSongs({
  songs,
  onClose,
  onAdded,
}: {
  songs: SongMeta[];
  onClose(): void;
  /** `twins`: songs the server has already in another file (with why), to add anyway or not. */
  onAdded(n: number, failed: string[], twins: { song: SongMeta; why: string }[]): void;
}) {
  const [query, setQuery] = useState('');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const q = query.trim().toLowerCase();
  const shown = songs.filter((x) => !q || `${x.title} ${x.artist}`.toLowerCase().includes(q));
  const all = shown.length > 0 && shown.every((x) => ticked.has(x.id));
  const toggle = (id: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const tickAll = () =>
    setTicked((t) => {
      const next = new Set(t);
      for (const x of shown) {
        if (all) next.delete(x.id);
        else next.add(x.id);
      }
      return next;
    });
  const add = async (close: () => void) => {
    const todo = songs.filter((x) => ticked.has(x.id));
    const failed: string[] = [];
    const twins: { song: SongMeta; why: string }[] = [];
    let n = 0;
    for (let i = 0; i < todo.length; i++) {
      setProgress({ at: i + 1, of: todo.length });
      try {
        await online.shareSong(await songFile(todo[i].id));
        n++;
      } catch (e) {
        const why = (e as Error).message;
        if (/already on the server/.test(why)) twins.push({ song: todo[i], why });
        else failed.push(`${todo[i].title} (${why})`);
      }
    }
    onAdded(n, failed, twins);
    close();
  };
  return (
    <Dialog title="Add songs" variant="card" className="wide-card" closeLabel="Cancel" onClose={onClose}>
      {(close) => (
        <div className="window-body srvlib-add">
          <h2 className="display">Add songs</h2>
          <p className="hint">From your library. Once added, everyone on the server can stream or download them.</p>
          {songs.length === 0 ? (
            <p className="hint">Every song of yours is on the server already.</p>
          ) : (
            <>
              <div className="srvlib-add-bar">
                <label className="admin-search">
                  <Search strokeWidth={ICON_STROKE} aria-hidden />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Find a song"
                    aria-label="Find a song"
                    spellCheck={false}
                    data-autofocus
                  />
                </label>
                <button type="button" className="btn small" onClick={tickAll} disabled={!shown.length || !!progress}>
                  {all ? 'None' : 'All'}
                </button>
              </div>
              <ol className="srvlib-add-list">
                {shown.map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={ticked.has(x.id)}
                      className={`srvlib-add-row ${ticked.has(x.id) ? 'on' : ''}`}
                      disabled={!!progress}
                      onClick={() => toggle(x.id)}
                    >
                      <span className="srvlib-tick" aria-hidden>
                        {ticked.has(x.id) && <Check strokeWidth={3} />}
                      </span>
                      <Cover blob={x.cover} title={x.title} className="srvlib-cover" />
                      <span className="srvlib-text">
                        <span className="srvlib-title">{x.title}</span>
                        <span className="srvlib-artist">{x.artist || 'Unknown artist'}</span>
                      </span>
                      <span className="srvlib-len">{clock(x.duration)}</span>
                    </button>
                  </li>
                ))}
                {!shown.length && <li className="hint">No song like that.</li>}
              </ol>
            </>
          )}
          {progress && (
            <div className="srvlib-progress" role="status">
              <span>
                Adding {progress.at} of {progress.of}…
              </span>
              <span className="srvlib-progress-bar" style={{ ['--p' as string]: (progress.at - 1) / progress.of }} />
            </div>
          )}
          <div className="srvlib-add-actions">
            <button type="button" className="btn" data-sfx="back" onClick={close} disabled={!!progress}>
              Cancel
            </button>
            <button type="button" className="btn primary" disabled={!ticked.size || !!progress} onClick={() => void add(close)}>
              <Plus strokeWidth={ICON_STROKE} aria-hidden />
              {ticked.size ? `Add ${ticked.size} ${ticked.size === 1 ? 'song' : 'songs'}` : 'Add songs'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
