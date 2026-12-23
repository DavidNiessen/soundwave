/**
 * Backing up the player's identity and bringing it back (packages/client/src/identity.ts): a small file locked
 * with a passphrase, saved anywhere, and read back on another device or a new installation.
 */
import { useRef, useState } from 'react';
import { identity } from '@soundwave/client/identity';
import { online } from '@soundwave/client/client';
import { chooseSaveTarget } from '../storage/share';
import { EnterHint, EscHint } from './actions';
import { Dialog } from './Dialog';

const MIN = 8;

/** Reads a backed up identity, which takes the place of the one here. Throws a sentence for the player. */
export async function bringBackIdentity(file: File, pass: string) {
  const me = await identity.import(file, pass);
  // Signed in on a server now with another identity: sign in again with this one.
  online.signOut();
  online.letIdentitySignIn();
  online.resume();
  return me;
}

export function IdentityDialog({ kind, onClose, onDone }: { kind: 'export' | 'import'; onClose(): void; onDone(message: string): void }) {
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const exporting = kind === 'export';
  const ready = exporting ? pass.length >= MIN && pass === again : !!file && pass.length > 0;

  const go = async (close: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      if (exporting) {
        // Asked where first: a browser shows its save dialog only straight after a press.
        const target = await chooseSaveTarget('my.soundwave-id', 'identity');
        if (!target) return;
        await target.write(await identity.export(pass));
        await target.close();
        // Only a file that was written counts as a backup.
        await identity.backedUp();
        close();
        onDone('Your identity is backed up. Keep the file and the passphrase: both are needed to bring it back.');
      } else {
        const me = await bringBackIdentity(file!, pass);
        close();
        onDone(`Welcome back${me.name ? `, ${me.name}` : ''}. Your accounts sign in with this identity now.`);
      }
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={exporting ? 'Back up your identity' : 'Bring back an identity'} variant="card" closeLabel="Cancel" onClose={onClose}>
      {(close) => (
        <form
          className="pause-card identity-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) void go(close);
          }}
        >
          <h2 className="display">{exporting ? 'Back up your identity' : 'Bring back an identity'}</h2>
          <p className="hint">
            {exporting
              ? 'Your identity is how every server knows you. The file is locked with a passphrase: without it nobody can open it, and neither can you. Keep both apart from this computer.'
              : 'Pick the file you backed up and type its passphrase. It replaces the identity here, if there is one: back that one up first if you still need it.'}
          </p>
          {!exporting && (
            <>
              <input
                ref={picker}
                type="file"
                accept=".soundwave-id,application/json"
                hidden
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <button type="button" className="btn wide" data-autofocus onClick={() => picker.current?.click()}>
                {file ? file.name : 'Pick the file'}
              </button>
            </>
          )}
          <label className="meta-field">
            <span className="dim">Passphrase</span>
            <input
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              autoComplete={exporting ? 'new-password' : 'current-password'}
              data-autofocus={exporting ? '' : undefined}
            />
            {exporting && <span className={pass && pass.length < MIN ? 'warn' : 'dim'}>At least {MIN} characters</span>}
          </label>
          {exporting && (
            <label className="meta-field">
              <span className="dim">The passphrase again</span>
              <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
              {again && again !== pass && <span className="warn">They differ</span>}
            </label>
          )}
          {problem && (
            <p className="party-error" role="alert">
              {problem}
            </p>
          )}
          <button type="submit" className="btn primary big" disabled={!ready || busy}>
            {busy ? 'One moment' : exporting ? 'Save the file' : 'Bring it back'}
            <EnterHint />
          </button>
          <button type="button" className="btn wide" data-sfx="back" onClick={close}>
            Cancel
            <EscHint />
          </button>
        </form>
      )}
    </Dialog>
  );
}
