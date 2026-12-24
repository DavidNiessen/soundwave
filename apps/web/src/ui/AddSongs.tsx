/**
 * Adding songs: the song the game is listening to in large, and beside it every file that was
 * picked, with how far each one is. Nothing here has to be waited for: closing it leaves the work
 * running in the background.
 */
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import type { SongMeta } from '../storage/db';
import { EnterHint, Hint, useHints } from './actions';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import type { SongStatus } from './LibraryScreen';
import { Figure, Grooves } from './MatchArt';
import { FitTitle } from './FitTitle';

/** A file on its way into the library. */
export interface Adding {
  /** The file's own number, so two files of one name stay apart. */
  key: number;
  name: string;
  /** Once the file has been read. */
  song?: SongMeta;
  /** It was in the library before. */
  had?: boolean;
  /** Why it could not be added. */
  problem?: string;
}

/** What the analysis is doing, by its step, as a sentence. */
const DOING: Record<string, string> = {
  Decoding: 'Reading the file',
  Listening: 'Listening to the song',
  Separating: 'Separating the parts',
  'Separating stems': 'Separating the parts',
  'Finding the beat': 'Finding the beat',
  'Reading chords': 'Listening for the chords',
  Transcribing: 'Listening for the notes',
  Charting: 'Writing the charts',
};
/** What the analysis is doing with a song, from its step. */
export const stepText = (step: string | undefined) => DOING[step ?? ''] ?? step ?? 'Getting started';
/** The three things the player can follow: before the step that starts the next one, it is under way. */
const STAGES: [string, string, string[]][] = [
  ['Separate the parts', 'Parts separated', ['Finding the beat', 'Reading chords', 'Transcribing', 'Charting']],
  ['Find the beat', 'Beat found', ['Reading chords', 'Transcribing', 'Charting']],
  ['Write the charts', 'Charts written', []],
];

/** A song that has just been read has no status yet: it is about to be looked at. */
const working = (s: SongStatus | undefined) => !s || s.state === 'queued' || s.state === 'analyzing';
const playable = (s: SongStatus | undefined) => s?.state === 'ready' && !s.noNotes;
const percent = (s: SongStatus | undefined) => Math.round((s?.progress ?? 0) * 100);
const plain = (file: string) => file.replace(/\.[^.]+$/, '');

function timeLeft(seconds: number): string {
  if (seconds < 10) return 'A few seconds left';
  if (seconds < 90) return `About ${Math.round(seconds / 5) * 5} seconds left`;
  return `About ${Math.round(seconds / 60)} minutes left`;
}

function rowState(a: Adding, s: SongStatus | undefined): { text: string; end?: string } {
  if (a.problem) return { text: a.problem };
  if (!a.song) return { text: 'Reading the file' };
  if (s?.state === 'ready') {
    if (s.noNotes) return { text: 'No notes were found, so it cannot be played' };
    return { text: a.had ? 'Already in your library' : 'Ready to play', end: '100%' };
  }
  if (s?.state === 'analyzing') return { text: stepText(s.step), end: `${percent(s)}%` };
  if (s?.state === 'error') return { text: s.error ?? 'The analysis failed' };
  if (working(s)) return { text: 'Waiting' };
  return { text: 'Not analyzed' };
}

export function AddSongs({
  items,
  status,
  settings,
  othersReady,
  onAdd,
  onClose,
  onLibrary,
}: {
  items: Adding[];
  status: Record<string, SongStatus>;
  settings: Settings;
  /** There are other songs to play in the meantime. */
  othersReady: boolean;
  onAdd(): void;
  onClose(): void;
  onLibrary(): void;
}) {
  const hints = useHints(settings);
  const st = (a: Adding) => (a.song ? status[a.song.id] : undefined);
  const now = items.find((a) => st(a)?.state === 'analyzing') ?? items.find((a) => !a.problem && (!a.song || working(st(a))));
  const s = now && st(now);
  const done = items.filter((a) => playable(st(a))).length;
  const failed = items.filter((a) => a.problem || (a.song && !working(st(a)) && !playable(st(a)))).length;

  // How long it still takes, from how fast it went so far. The first seconds say nothing yet.
  const pace = useRef({ id: '', from: 0, at: 0 });
  const [left, setLeft] = useState<number | null>(null);
  const progress = s?.progress ?? 0;
  const heard = s?.state === 'analyzing' ? now?.song?.id : undefined;
  useEffect(() => {
    // In an effect, not while rendering: the rule reads it wrongly here.
    // eslint-disable-next-line react/purity
    const at = performance.now();
    if (!heard || pace.current.id !== heard) {
      pace.current = { id: heard ?? '', from: progress, at };
      return setLeft(null);
    }
    const gone = progress - pace.current.from;
    const took = (at - pace.current.at) / 1000;
    if (gone > 0.06 && took > 4) setLeft((took / gone) * (1 - progress));
  }, [heard, progress]);

  // The row being worked on stays in view in a long list.
  const list = useRef<HTMLDivElement>(null);
  const nowKey = now?.key;
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('.on');
    // Only the list itself moves: on a phone the whole page scrolls, and that is the player's.
    if (!box || !row || box.scrollHeight <= box.clientHeight) return;
    box.scrollTop = row.offsetTop - box.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
  }, [nowKey]);

  const title = now
    ? (now.song?.title ?? plain(now.name))
    : done
      ? done === 1
        ? (items.find((a) => playable(st(a)))?.song?.title ?? 'Added')
        : 'All done'
      : 'Nothing to play yet';
  const caption = now
    ? !now.song
      ? 'Reading the file'
      : s?.state !== 'analyzing'
        ? 'Getting started'
        : [stepText(s?.step), left !== null ? timeLeft(left) : null].filter(Boolean).join('. ')
    : done
      ? done === 1
        ? 'It is in your library'
        : `${done} songs are in your library`
      : 'Try MP3, FLAC, WAV or a .soundwave file';
  const passed = (after: string[]) => (now ? after.includes(s?.step ?? '') : done > 0);

  return (
    <Dialog
      title="Adding songs"
      variant="page"
      hints={hints}
      closeLabel="Back"
      onClose={onClose}
      headEnd={
        <span className="add-count" role="status">
          <b>
            {done} of {items.length - failed}
          </b>{' '}
          {items.length - failed === 1 ? 'song ready' : 'songs ready'}
        </span>
      }
      actions={[{ id: 'add-more', label: 'Choose files', icon: Plus, ...keysOf('library.add'), run: onAdd }]}
    >
      {(close) => (
        <div className="panes add-panes">
          <section className="tile poster lit work-poster add-poster">
            <Grooves />
            <Figure who="bass" />
            <div className="tile-text">
              <FitTitle className="tile-title" title={title} />
              <p className="tile-cap">{caption}</p>
            </div>
            <div className="add-foot">
              <span className={`meter ${now && !now.song ? 'busy' : ''}`} aria-hidden>
                <span style={now && !now.song ? undefined : { transform: `scaleX(${now ? progress : done ? 1 : 0})` }} />
              </span>
              <span className="add-stages">
                {STAGES.map(([todo, did, after]) => (
                  <span key={did} className={passed(after) ? 'done' : ''}>
                    {passed(after) ? did : todo}
                  </span>
                ))}
              </span>
            </div>
          </section>
          <section className="add-side">
            <div className="add-list" ref={list}>
              {items.map((a) => {
                const row = rowState(a, st(a));
                return (
                  <div key={a.key} className={`pick-row ${a === now ? 'on' : ''} ${a.problem || st(a)?.state === 'error' ? 'failed' : ''}`}>
                    <Cover blob={a.song?.cover} title={a.song?.title ?? plain(a.name)} />
                    <span className="two">
                      <span className="two-title">{a.song?.title ?? plain(a.name)}</span>
                      <span className="two-sub">{row.text}</span>
                    </span>
                    {row.end && <b className="add-percent">{row.end}</b>}
                    {st(a)?.state === 'analyzing' && (
                      <span className="meter row-meter" aria-hidden>
                        <span style={{ width: `${percent(st(a))}%` }} />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <button type="button" className="dashed-card" onClick={onAdd}>
              <span className="dashed-title">{hints.mode === 'touch' ? 'Add more songs' : 'Drop more songs here'}</span>
              <span>Audio files and .soundwave files</span>
              <Hint {...keysOf('library.add')} {...hints} />
            </button>
            <button
              type="button"
              className="btn primary big"
              data-autofocus
              onClick={() => {
                if (now && !othersReady) return close();
                onLibrary();
              }}
            >
              {now ? (othersReady ? 'Play while you wait' : 'Wait in the background') : 'Open the library'}
              <EnterHint />
            </button>
          </section>
        </div>
      )}
    </Dialog>
  );
}
