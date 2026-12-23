/**
 * A dropped connection as the player sees it: the note over a party's song while the game gets the
 * connection back, and the way back into a song for a game that was closed in the middle of it.
 */
import { Wifi, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { online } from '@soundwave/client/client';
import { partySongs } from '../net/partySongs';
import { EnterHint, EscHint } from './actions';
import { Dialog } from './Dialog';
import { ICON_STROKE } from './icons';

/** How long the note says the connection is back, ms. */
const BACK_MS = 2500;

export function ConnectionNote() {
  const { status } = useSyncExternalStore(online.subscribe, online.snapshot);
  const gone = status === 'reconnecting';
  const wasGone = useRef(false);
  const [back, setBack] = useState(false);
  useEffect(() => {
    const returned = wasGone.current && status === 'online';
    wasGone.current = gone;
    if (!returned) return;
    setBack(true);
    const timer = window.setTimeout(() => setBack(false), BACK_MS);
    return () => {
      clearTimeout(timer);
      setBack(false);
    };
  }, [status, gone]);
  if (!gone && !back) return null;
  return (
    <p className={`connection-note ${gone ? '' : 'back'}`} role="status">
      {gone ? <WifiOff strokeWidth={ICON_STROKE} aria-hidden /> : <Wifi strokeWidth={ICON_STROKE} aria-hidden />}
      {gone ? 'Connection lost, reconnecting. Play on: your score still counts.' : 'Connected again'}
    </p>
  );
}

export function RejoinDialog({
  title,
  songId,
  here,
  onBack,
  onSkip,
}: {
  title: string;
  songId: string;
  /** The song can be played: it is in the library, or came for the party. */
  here: boolean;
  onBack(): void;
  onSkip(): void;
}) {
  const transfer = useSyncExternalStore(partySongs.subscribe, partySongs.transfers)[songId];
  const failed = !here && transfer?.state === 'failed' ? transfer.message : null;
  return (
    <Dialog title="Back into the song?" variant="card" closeLabel="Sit it out" outsideCloses={false} onClose={onSkip}>
      {() => (
        <div className="pause-card">
          <h2 className="display">Your party is still playing</h2>
          <p className="hint">
            {failed
              ? `"${title}" could not be fetched: ${failed}`
              : `"${title}" is under way. You come in where it is now, and the notes before that count as missed.`}
          </p>
          <button type="button" className="btn primary big" data-autofocus disabled={!here} onClick={onBack}>
            {here ? 'Back into the song' : failed ? 'Song not available' : 'Getting the song…'}
            {here && <EnterHint />}
          </button>
          <button type="button" className="btn wide" data-sfx="back" onClick={onSkip}>
            Sit it out
            <EscHint />
          </button>
        </div>
      )}
    </Dialog>
  );
}
