import { ListPlus, Volume2 } from 'lucide-react';
import { canPlay } from '../analysis/manager';
import { useState } from 'react';
import { DIFFICULTIES, PARTS, type Difficulty } from '@soundwave/core/chart/types';
import { SongRating } from './ChartMeter';
import { formatTime } from '../game/setlist';
import type { BestScore, SongMeta } from '../storage/db';
import { albumName } from './albumName';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import { Grooves, Hex, tintStyle, useTint } from './MatchArt';
import type { Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { EscHint, Hint, useHints } from './actions';
import { DIFFICULTY_LABEL, PART_LABEL, starsLabel } from './icons';
import { analysisLabel, StatusPill, type SongStatus } from './LibraryScreen';
import { FitTitle } from './FitTitle';

interface Props {
  difficulty: Difficulty;
  song: SongMeta;
  status: SongStatus;
  scores: BestScore[];
  settings: Settings;
  /** Where back leads, in words. */
  backText: string;
  /** Position in the setlist, or -1. */
  slot: number;
  setFull: boolean;
  /** Whether the song's preview is sounding (it plays by itself while the page is open). */
  previewing: boolean;
  onToggle(): void;
  /** Starts the preview, or stops it. */
  onPreview(): void;
  onMeta(): void;
  onAnalyze(): void;
  /** Opens the song's charts in the track editor. */
  onEdit(): void;
  /** Saves the song as a .soundwave file, to share it. */
  onExport(): void;
  onDelete(): void;
  onClose(): void;
}

/** Everything about one song: its best scores, its place in the setlist, analysis, editing, sharing and removal. */
export function SongSheet({
  difficulty,
  song,
  status,
  scores,
  slot,
  setFull,
  previewing,
  settings,
  backText,
  onToggle,
  onPreview,
  onMeta,
  onAnalyze,
  onEdit,
  onExport,
  onDelete,
  onClose,
}: Props) {
  const hints = useHints(settings);
  const [level, setLevel] = useState(difficulty);
  const tint = useTint(song);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Playable: analysed, with notes on some part (only such a song goes in the setlist).
  const ready = canPlay(status);
  const busy = status.state === 'analyzing' || status.state === 'queued';
  const canSet = ready && (slot >= 0 || !setFull);
  const mine = scores.filter((s) => s.songId === song.id);

  const facts = [song.artist, albumName(song), song.duration > 0 ? formatTime(song.duration) : ''].filter(Boolean).join('. ');
  /** What else can be done with it, as links under the buttons. */
  const more: [string, () => void, boolean?][] = [
    ['Edit charts', onEdit, !ready],
    ['Edit metadata', onMeta],
    ...(busy ? [] : ([[ready && !status.manual ? 'Analyze again' : 'Analyze', onAnalyze]] as [string, () => void][])),
    ['Export', onExport],
    ['Remove…', () => setConfirmDelete(true)],
  ];

  return (
    <>
      <Dialog
        title={`${song.title} details`}
        variant="page"
        className="bright song-page"
        hints={hints}
        backText={backText}
        onClose={onClose}
        actions={[
          {
            id: 'song-set',
            label: 'Add to the setlist',
            icon: ListPlus,
            ...keysOf('details.set'),
            bar: false,
            disabled: !canSet,
            run: onToggle,
          },
          { id: 'song-preview', label: 'Preview', icon: Volume2, ...keysOf('details.preview'), bar: false, run: onPreview },
        ]}
      >
        <div className="song-scene" style={tintStyle(tint)} aria-hidden>
          <Grooves />
        </div>
        <div className="song-page-body">
          <section className="song-page-text">
            <FitTitle className="song-page-title" title={song.title} artist={song.artist} min={0.4} />
            <p className="song-page-facts">{facts}</p>
            {(busy || status.state !== 'ready' || status.noNotes || !!status.edited) && (
              <div className="sheet-status">
                <StatusPill status={status} />
                {!!status.edited && (
                  <span className="pill">
                    {status.edited} {status.edited === 1 ? 'chart' : 'charts'} edited by hand
                  </span>
                )}
                {busy && (
                  <>
                    <span className="meter" aria-hidden>
                      <span style={{ width: `${Math.round((status.progress ?? 0) * 100)}%` }} />
                    </span>
                    <span role="status">{analysisLabel(status)}</span>
                  </>
                )}
                {status.state === 'error' && <span>{status.error}</span>}
              </div>
            )}
            <table className="song-scores" aria-label="Chart difficulty and best scores">
              <thead>
                <tr>
                  <th scope="col">{ready ? 'Difficulty' : 'Best scores'}</th>
                  {DIFFICULTIES.map((d) => (
                    <th key={d} scope="col">
                      {ready ? (
                        <button
                          type="button"
                          className="rating-level"
                          aria-pressed={level === d}
                          aria-label={'Compare ' + DIFFICULTY_LABEL[d] + ' difficulty'}
                          onClick={() => setLevel(d)}
                        >
                          {DIFFICULTY_LABEL[d]}
                        </button>
                      ) : (
                        DIFFICULTY_LABEL[d]
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PARTS.map((p) => (
                  <tr key={p}>
                    <th scope="row">
                      {PART_LABEL[p]}
                      {ready && <SongRating id={song.id} status={status} part={p} difficulty={level} />}
                    </th>
                    {DIFFICULTIES.map((d) => {
                      const b = mine.find((s) => s.part === p && s.difficulty === d);
                      return (
                        <td key={d} title={b ? `${b.score.toLocaleString('en')} points${b.fullCombo ? ', full combo' : ''}` : undefined}>
                          {b ? (
                            <Hex value={b.accuracy} label={`${Math.round(b.accuracy * 100)} percent, ${starsLabel(b.stars)}`} />
                          ) : (
                            <span className="none" role="img" aria-label="Not played" />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="song-page-buttons" data-nav-group="song-main">
              <button
                type="button"
                className="btn primary"
                data-action="song-set"
                data-autofocus
                data-sfx={slot >= 0 ? 'back' : undefined}
                aria-label={slot >= 0 ? `In your setlist at ${slot + 1}. Press to take it out.` : undefined}
                disabled={!canSet}
                onClick={onToggle}
              >
                {slot >= 0 ? `In your setlist: ${slot + 1}` : setFull ? 'Your setlist is full' : 'Add to your setlist'}
                <Hint {...keysOf('details.set')} {...hints} />
              </button>
              <button type="button" className="btn" data-action="song-preview" aria-pressed={previewing} onClick={onPreview}>
                {previewing ? 'Stop the preview' : 'Play a preview'}
                <Hint {...keysOf('details.preview')} {...hints} />
              </button>
            </div>
            <div className="song-page-links" data-nav-group="song-more">
              {more.map(([label, run, off]) => (
                <button key={label} type="button" className="link" disabled={off} onClick={run}>
                  {label}
                </button>
              ))}
            </div>
          </section>
          {/* The record comes out of its sleeve and turns while the song's preview is heard. */}
          <div className="sleeve" data-out={previewing || undefined} style={tintStyle(tint)} aria-hidden>
            <span className="disc">
              <span />
            </span>
            <Cover blob={song.cover} title={song.title} />
          </div>
        </div>
      </Dialog>
      {/* Removing asks first, in a card of its own over the sheet: Keep is where the focus lands. */}
      {confirmDelete && (
        <Dialog title={`Remove ${song.title}`} variant="card" closeLabel="Keep" onClose={() => setConfirmDelete(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Remove {song.title}?</h2>
              <p className="hint">
                Its charts, the ones you edited too, and its best scores go with it. This cannot be undone. The audio file you added stays
                where it is.
              </p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep it
                <EscHint />
              </button>
              <button type="button" className="btn danger wide" onClick={onDelete}>
                Remove the song
              </button>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
