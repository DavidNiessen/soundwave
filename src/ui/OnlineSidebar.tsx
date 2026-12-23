/**
 * The panel beside the Online tab's posters: the server and whether it is reached, the week's best
 * players, who is online and what they do, and the songs shared last.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { online } from '../net/client';
import type { Online } from '../net/protocol';
import { serverSongs } from '../net/serverSongs';
import { Cover } from './Cover';

export function OnlineSidebar({ onBoards }: { onBoards(): void }) {
  const s = useSyncExternalStore(online.subscribe, online.snapshot);
  const songs = useSyncExternalStore(serverSongs.subscribe, serverSongs.snapshot);
  const [top, setTop] = useState<{ name: string; score: number }[]>([]);
  const [people, setPeople] = useState<Online[]>([]);
  const signedIn = !!s.account && (s.status === 'online' || s.status === 'reconnecting');

  // Fetched as the menu opens and again whenever the server says the scores or who is online changed.
  useEffect(() => {
    if (!signedIn) return;
    const top = () => void online.topThisWeek().then(setTop, () => {});
    const people = () => void online.presence().then(setPeople, () => {});
    top();
    people();
    const stopTop = online.onChanged(['boards'], top);
    const stopPeople = online.onChanged(['presence'], people);
    return () => (stopTop(), stopPeople());
  }, [signedIn]);

  if (!signedIn) return null;
  const me = s.account!.name;
  const others = people.filter((p) => p.name !== me);
  const connected = s.status === 'online';
  const n = songs.list.length;
  return (
    <aside className="pane online-side" aria-label="Your server" data-nav-group="online-side">
      <h3 className="pane-title online-server">
        <span className={`online-dot ${connected ? 'on' : ''}`} aria-hidden />
        <span>{s.info?.name ?? 'Soundwave server'}</span>
      </h3>
      <p className="online-state">
        {connected
          ? `Connected. ${people.length || 1} online, ${n} ${n === 1 ? 'song' : 'songs'}`
          : 'The connection is lost. Trying again…'}
      </p>
      <h4 className="pane-label">Top this week</h4>
      {top.length ? (
        <button type="button" className="online-top" onClick={onBoards} aria-label="Top this week: open the leaderboards">
          {top.slice(0, 4).map((t, i) => (
            <span key={t.name} className={`online-top-row ${t.name === me ? 'me' : ''}`}>
              <span className="num">{i + 1}</span>
              <span className="grow">{t.name === me ? 'You' : t.name}</span>
              <span className="num">{t.score.toLocaleString('en')}</span>
            </span>
          ))}
        </button>
      ) : (
        <p className="online-none">Nobody has played this week yet.</p>
      )}
      <h4 className="pane-label">Online now</h4>
      {others.length ? (
        <ul className="online-people">
          {others.slice(0, 6).map((p) => (
            <li key={p.name}>
              <span className="initial" aria-hidden>
                {p.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="two">
                <span className="two-title">{p.name}</span>
                <span className="two-sub">{p.activity}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="online-none">Only you right now. Invite some friends.</p>
      )}
      {n > 0 && (
        <>
          <h4 className="pane-label">Newest songs</h4>
          <div className="online-new">
            {songs.list.slice(0, 4).map((x) => {
              const url = x.cover ? online.coverUrl(x.id) : undefined;
              return (
                <span key={x.id} title={`${x.title}, ${x.artist}`}>
                  {url ? <img className="cover" src={url} alt={x.title} draggable={false} /> : <Cover title={x.title} />}
                </span>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}
