import { useRef, useState } from 'react';
import { prepareCover } from '../storage/coverImage';
import type { SongMeta } from '../storage/db';
import type { MetaChange } from '../storage/songFile';
import type { Settings } from '../game/settings';
import { backInput } from '../input/pads';
import { Hint, useHints } from './actions';
import { albumName } from './albumName';
import { Cover } from './Cover';
import { Dialog } from './Dialog';

interface Props {
  song: SongMeta;
  settings: Settings;
  /** Stores the change (in the game's own copy of the song). */
  onSave(change: MetaChange): Promise<void>;
  onClose(): void;
}

/**
 * A song's details, to change: title, artist, album and artwork (a new picture, or none at all).
 * They are kept in the game's .soundwave copy of the song; the audio file it came from is never
 * written to.
 */
export function MetadataSheet({ song, settings, onSave, onClose }: Props) {
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [album, setAlbum] = useState(song.album ?? '');
  // The artwork: unchanged (undefined), taken away (null) or a new picture.
  const [cover, setCover] = useState<Blob | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hints = useHints(settings);
  const picker = useRef<HTMLInputElement>(null);
  const shown = cover === undefined ? song.cover : (cover ?? undefined);

  const pick = async (file: File) => {
    setError(null);
    try {
      setCover(await prepareCover(file));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const save = async (close: () => void) => {
    if (busy || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSave({ title, artist, album, ...(cover !== undefined ? { cover } : {}) });
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Edit the details of ${song.title}`}
      variant="card"
      className="meta-card"
      onClose={onClose}
      closeLabel="Cancel"
      outsideCloses={false}
    >
      {(close) => (
        <form
          className="pause-card"
          onSubmit={(e) => {
            e.preventDefault();
            void save(close);
          }}
        >
          <h2 className="display">Edit metadata</h2>
          <div className="meta-columns">
            <div className="meta-art">
              <Cover blob={shown} title={title.trim() || song.title} />
              <button type="button" className="btn" onClick={() => picker.current?.click()}>
                Choose artwork
              </button>
              <button type="button" className="btn quiet" data-sfx="back" disabled={!shown} onClick={() => setCover(null)}>
                Take it off
              </button>
            </div>
            <div className="meta-fields">
              <label className="field">
                Title
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={300}
                  spellCheck={false}
                  data-autofocus
                />
              </label>
              <label className="field">
                Artist
                <input value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={300} spellCheck={false} />
              </label>
              <label className="field">
                Album
                <input
                  value={album}
                  onChange={(e) => setAlbum(e.target.value)}
                  maxLength={300}
                  spellCheck={false}
                  placeholder={albumName({ title: title.trim() || song.title })}
                />
              </label>
            </div>
          </div>
          <p className="pause-song">This changes the game&rsquo;s own copy. Your audio file stays as it is.</p>
          {error && <p className="error">{error}</p>}
          <div className="meta-actions">
            <button type="button" className="btn big" data-sfx="back" onClick={close}>
              Cancel
              <Hint kbd="Escape" pad={backInput(hints.style)} {...hints} />
            </button>
            <button type="submit" className="btn big primary" disabled={busy || !title.trim()}>
              {busy ? 'Saving…' : 'Save'}
              <Hint kbd="Enter" {...hints} />
            </button>
          </div>

          <input
            ref={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void pick(f);
            }}
          />
        </form>
      )}
    </Dialog>
  );
}
