import { Download as DownloadIcon } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  APP_VERSION,
  currentPlatform,
  latestRelease,
  RELEASES_URL,
  type Download,
  type LatestRelease,
  type Platform,
} from '../app/release';
import { installUpdate, updates } from '../app/updates';
import type { Settings } from '../game/settings';
import { EnterHint, EscHint, Hint, useHints } from './actions';
import { Dialog } from './Dialog';
import { Figure, Grooves } from './MatchArt';

const PLATFORM_NAME: Record<Platform, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };
const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** The release notes, as a few plain lines: GitHub's markdown without its marks. */
function plainNotes(notes: string): string[] {
  return notes
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .map((l) =>
      l
        .replace(/^[-*]\s+/, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim(),
    )
    .filter(Boolean)
    .slice(0, 6);
}

/** Offers the update the desktop app found: what is new, then install and restart. */
export function UpdateCard({ onClose }: { settings: Settings; onClose(): void }) {
  const status = useSyncExternalStore(updates.subscribe, updates.snapshot);
  const working = status.state === 'downloading' || status.state === 'installing';
  const version = 'version' in status ? status.version : '';
  const notes = status.state === 'available' ? plainNotes(status.notes) : [];
  const share = status.state === 'downloading' && status.total ? status.received / status.total : null;
  const offered = status.state === 'available';
  return (
    <Dialog
      title="Update Soundwave"
      variant="card"
      className="wide-card update-dialog"
      closeLabel={working ? 'Hide' : offered ? 'Later' : 'Close'}
      onClose={onClose}
    >
      {(close) => (
        <>
          <div className="tile poster lit card-poster" aria-hidden>
            <Grooves />
            <Figure who="band" />
          </div>
          <div className="pause-card update-card">
            <h2 className="display">{version ? 'A new version is here' : 'Update'}</h2>
            <p className="hint" role="status">
              {offered
                ? `Soundwave ${version}. Your songs, scores and settings stay.`
                : status.state === 'downloading'
                  ? `Downloading ${version}${share !== null ? `, ${Math.round(share * 100)}%` : ''}`
                  : status.state === 'installing'
                    ? 'Installing. The game starts again in a moment.'
                    : status.state === 'error'
                      ? status.message
                      : `You have the newest version, ${APP_VERSION}.`}
            </p>
            {notes.length > 0 && (
              <ul className="update-notes" aria-label="What is new">
                {notes.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
            {working && (
              <span className={`meter ${share === null ? 'busy' : ''}`} aria-hidden>
                <span style={share !== null ? { width: `${Math.round(share * 100)}%` } : undefined} />
              </span>
            )}
            {offered && (
              <button type="button" className="btn primary big" data-autofocus onClick={() => void installUpdate()}>
                Update and restart
                <EnterHint />
              </button>
            )}
            <button type="button" className="btn wide" data-sfx="back" data-autofocus={offered ? undefined : ''} onClick={close}>
              {working ? 'Hide' : offered ? 'Later' : 'Close'}
              <EscHint />
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** The key that gets the app for a system, on the card and in its hint. */
const PLATFORM_KEY: Record<Platform, string> = { windows: 'KeyW', macos: 'KeyM', linux: 'KeyL' };

/** On the website: where to get the desktop app, for this computer first. */
export function InstallAppCard({ settings, onClose }: { settings: Settings; onClose(): void }) {
  const hints = useHints(settings);
  const [release, setRelease] = useState<LatestRelease | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    latestRelease().then(
      (r) => live && setRelease(r),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  const platform = currentPlatform();
  const all = release?.downloads ?? [];
  const best = all.find((d) => d.platform === platform);
  // One for each other system in reach, the rest (other formats of the same) folded away.
  const second = (Object.keys(PLATFORM_NAME) as Platform[])
    .filter((p) => p !== platform)
    .map((p) => all.find((d) => d.platform === p))
    .filter((d): d is Download => !!d);
  const rest = all.filter((d) => d !== best && !second.includes(d));
  // The download arrives after the card has opened: the focus waiting on the way out moves to it.
  const main = useRef<HTMLAnchorElement>(null);
  const bestUrl = best?.url;
  useEffect(() => {
    if (bestUrl && document.activeElement?.matches('.install-card [data-sfx="back"]')) main.current?.focus({ preventScroll: true });
  }, [bestUrl]);
  const get = (d: Download) => window.location.assign(d.url);
  return (
    <Dialog
      title="Get the app"
      variant="card"
      closeLabel="Keep playing here"
      onClose={onClose}
      actions={second.map((d) => ({
        id: `get-${d.platform}`,
        label: PLATFORM_NAME[d.platform],
        icon: DownloadIcon,
        kbd: PLATFORM_KEY[d.platform],
        bar: false,
        run: () => get(d),
      }))}
    >
      {(close) => (
        <div className="pause-card install-card">
          <h2 className="display">Get the app</h2>
          <p className="hint">
            {platform
              ? 'It plays with less delay, has PS5 haptics, opens Soundwave files with a double-click and keeps itself up to date.'
              : 'The app is made for Windows, macOS and Linux computers. Phones and tablets play here, in the browser.'}
          </p>
          {release === undefined && !failed && (
            <span className="meter busy" aria-hidden>
              <span />
            </span>
          )}
          {(failed || release === null) && (
            <p className="hint">{failed ? 'The list of downloads could not be loaded.' : 'The first release is not out yet.'}</p>
          )}
          {best && (
            <a ref={main} className="btn primary big" href={best.url} data-autofocus title={`${best.kind}, ${mb(best.size)}`}>
              Download for {PLATFORM_NAME[best.platform]}
              <EnterHint />
            </a>
          )}
          {second.length > 0 && (
            <div className="btn-pair">
              {second.map((d) => (
                <a key={d.url} className="btn" href={d.url} data-action={`get-${d.platform}`} title={`${d.kind}, ${mb(d.size)}`}>
                  {PLATFORM_NAME[d.platform]}
                  <Hint kbd={PLATFORM_KEY[d.platform]} {...hints} />
                </a>
              ))}
            </div>
          )}
          {rest.length > 0 && (
            <details className="install-others">
              <summary>Other formats</summary>
              <div className="install-list">
                {rest.map((d) => (
                  <a key={d.url} className="btn" href={d.url}>
                    {PLATFORM_NAME[d.platform]}, {d.kind}
                    <span className="dim">{mb(d.size)}</span>
                  </a>
                ))}
              </div>
            </details>
          )}
          <p className="hint small">
            Your songs and scores stay in this browser. Export your library in Settings to take them along.
            {best && platform === 'macos' && ' The app is not signed by Apple yet: open it the first time with a right-click and Open.'}
            {best && platform === 'windows' && ' If Windows warns about the app, choose More info, then Run anyway: it is not signed yet.'}
          </p>
          <a className="text-link" href={release?.url ?? RELEASES_URL} target="_blank" rel="noreferrer">
            Every release on GitHub
          </a>
          <button type="button" className="btn wide" data-sfx="back" data-autofocus={best ? undefined : ''} onClick={close}>
            Keep playing here
            <EscHint />
          </button>
        </div>
      )}
    </Dialog>
  );
}
