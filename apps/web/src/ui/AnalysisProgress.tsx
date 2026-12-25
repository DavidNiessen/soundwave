/**
 * The songs being analyzed: a button in the menus' head while there are any, and the page it opens
 * with how far each one is.
 */
import { AudioLines } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { analysisHold } from '../analysis/hold';
import { analysisManager } from '../analysis/manager';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import type { SongMeta } from '../storage/db';
import { Hint, useHints, type Action } from './actions';
import { stepText } from './AddSongs';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import { ICON_STROKE } from './icons';
import type { SongStatus } from './LibraryScreen';

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** The songs under way and those waiting, in order, with how far each is. */
function useAnalysisWork() {
  const status = useSyncExternalStore(analysisManager.subscribe, analysisManager.snapshot);
  const held = useSyncExternalStore(analysisHold.watchHeld, analysisHold.heldNow);
  // Every change of the queue comes with a change of a song's status, so this is never behind it.
  return { status, held, ...analysisManager.work() };
}

/** Its key and controller button; `pad` false where the screen needs that button itself. */
const analysisKeys = (pad: boolean) => ({ ...keysOf('home.analysis'), ...(pad ? {} : { pad: undefined }) });

/** The action behind the button, for a screen's own list of them: none while nothing is analyzed. */
export function useAnalysisAction(onOpen: () => void, pad = true): Action[] {
  const { running, queued } = useAnalysisWork();
  if (!running.length && !queued.length) return [];
  return [{ id: 'analysis', label: 'Songs being analyzed', icon: AudioLines, ...analysisKeys(pad), bar: false, run: onOpen }];
}

/** Says that songs are being analyzed and how far they are; pressed, it shows each of them. */
export function AnalysisButton({ settings, pad = true, onOpen }: { settings: Settings; pad?: boolean; onOpen(): void }) {
  const hints = useHints(settings);
  const { status, held, running, queued } = useAnalysisWork();
  const left = running.length + queued.length;
  if (!left) return null;
  const progress = running.reduce((sum, id) => sum + (status[id]?.progress ?? 0), 0) / Math.max(1, running.length);
  const text = held ? 'Paused' : left === 1 ? pct(progress) : `${running.length} of ${left}`;
  return (
    <button
      type="button"
      className="btn head-btn analysis-btn"
      data-action="analysis"
      aria-label={`${left === 1 ? 'A song is' : `${left} songs are`} being analyzed${held ? `. ${held}` : ''}. Shows how far each one is.`}
      onClick={onOpen}
    >
      <AudioLines strokeWidth={ICON_STROKE} aria-hidden />
      <span className="analysis-word">Analyzing</span>
      <span className="analysis-count">{text}</span>
      <Hint {...analysisKeys(pad)} {...hints} />
      <span className="meter row-meter" aria-hidden>
        <span style={{ width: pct(progress) }} />
      </span>
    </button>
  );
}

/** Every song being analyzed, then those waiting for their turn. A press opens the song's page. */
export function AnalysisPage({
  songs,
  settings,
  atOnce,
  most,
  onSong,
  onClose,
}: {
  songs: ReadonlyMap<string, SongMeta>;
  settings: Settings;
  /** How many songs are analyzed at once, and how many this device could do. */
  atOnce: number;
  most: number;
  onSong(song: SongMeta): void;
  onClose(): void;
}) {
  const hints = useHints(settings);
  const { status, running, queued } = useAnalysisWork();
  const rows = [...running, ...queued].flatMap((id) => songs.get(id) ?? []);
  const says = (s: SongStatus | undefined) => (s?.state === 'analyzing' ? stepText(s.step) : 'Waiting');
  return (
    <Dialog
      title="Songs being analyzed"
      variant="page"
      hints={hints}
      closeLabel="Back"
      onClose={onClose}
      headEnd={
        rows.length > 0 && (
          <span className="add-count" role="status">
            <b>{running.length}</b> under way, {queued.length} waiting
          </span>
        )
      }
    >
      <div className="analysis-page">
        <p className="hint">
          {rows.length === 0
            ? 'Every song is done. New ones show here while the game listens to them.'
            : most > 1
              ? `Up to ${atOnce} ${atOnce === 1 ? 'song' : 'songs'} at once. Change that under Settings, Library and updates.`
              : 'One song after the other. You can play in the meantime; analyzing waits while you do.'}
        </p>
        <div className="analysis-list" data-nav-group="analysis">
          {rows.map((song, i) => {
            const s = status[song.id];
            const going = s?.state === 'analyzing';
            return (
              <button
                key={song.id}
                type="button"
                className={`pick-row ${going ? '' : 'waiting'}`}
                data-autofocus={i === 0 ? '' : undefined}
                onClick={() => onSong(song)}
              >
                <Cover blob={song.cover} title={song.title} />
                <span className="two">
                  <span className="two-title">{song.title}</span>
                  <span className="two-sub">{[song.artist, says(s)].filter(Boolean).join(' · ')}</span>
                </span>
                {going && <b className="add-percent">{pct(s.progress ?? 0)}</b>}
                {going && (
                  <span className="meter row-meter" aria-hidden>
                    <span style={{ width: pct(s.progress ?? 0) }} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
