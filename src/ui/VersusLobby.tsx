/**
 * A Versus lobby, which is about the songs: they stand across the page as tall panels of their covers,
 * the next one wide with its title large (and whoever picked it standing on it), the played ones grey
 * with who took them. Under them are this player's part and difficulty, the others, and ready up.
 * PartyScreen's ModeLobby holds what it does.
 */
import { UserMinus } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatTime } from '../game/setlist';
import { keysOf } from '../input/bindings';
import { PARTY_MAX, picksPerPlayer, type Member, type PartyState } from '../net/protocol';
import type { SongMeta } from '../storage/db';
import { Hint, type useHints } from './actions';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_LABEL } from './icons';
import { Grooves } from './MatchArt';
import { ordinal } from './ordinal';
import { PlayerFigure, useSeats } from './PartyArt';
import { Seg } from './Seg';
import { SongCover } from './ServerCover';
import { useStageCovered } from './useStageCovered';
import { panelOrder, rowGrid, tookSong, totalsOf, versusLead } from './versusWords';

type Hints = ReturnType<typeof useHints>;

interface Props {
  party: PartyState;
  me: Member;
  host: boolean;
  hints: Hints;
  library: Map<string, SongMeta>;
  /** Seconds until the song starts by itself, or null while it is not counting. */
  left: number | null;
  nextIndex: number;
  /** The notes of this player's part over the whole set, once they are counted. */
  notesInSet: number | null;
  partSeg: ReactNode;
  diffSeg: ReactNode;
  /** The others' board, while a song plays without this player: it stands where the others were. */
  board: ReactNode;
  /** What needs a look before the song: songs that are missing or on their way, the audio offset. */
  notes: ReactNode;
  go: ReactNode;
  /** Opens the library for the set, or for this player's own picks; undefined for whoever cannot pick. */
  onPickSongs?: () => void;
  onEveryonePicks(): void;
  /** What is wrong with a player's setup, in a few words each. */
  troubles(m: Member): string[];
  onRemove(m: Member): void;
}

export function VersusLobby(p: Props) {
  useStageCovered();
  const { party, me, host, hints, left, library } = p;
  const watching = party.phase === 'playing';
  const everyone = !!party.everyonePicks;
  const quota = picksPerPlayer(party.members.length);
  const songs = party.set.length;
  const hostName = party.members.find((m) => m.id === party.host)?.name ?? 'The host';
  const others = party.members.filter((m) => m.id !== me.id);
  const seats = useSeats(others.map((m) => m.id));
  const { cols, figures } = rowGrid(others.length);
  const free = PARTY_MAX - party.members.length;
  const spare = others.length % cols > 0;

  const played = (i: number) => party.results.some((r) => r.songIndex === i);
  // Once every song was played the set stands ready to be played again, so none of it is behind them.
  const over = songs > 0 && party.set.every((_, i) => played(i));
  const big = watching ? party.songIndex : p.nextIndex;
  const { order, grid } = panelOrder(songs, big, (i) => !over && played(i));
  const totals = totalsOf(party).filter((t) => t.songs > 0);
  /** A player's place and points in the set so far; nothing before its first song. */
  const standing = (id: string) => {
    const t = totals.find((x) => x.id === id);
    return t && `${ordinal(1 + totals.filter((x) => x.score > t.score).length)}, ${t.score.toLocaleString()}`;
  };
  const mine =
    standing(me.id) ??
    `${host ? 'You, the host' : 'You'}${p.notesInSet === null ? '' : `. ${p.notesInSet.toLocaleString()} notes in the set`}`;
  const myPicks = Math.min(me.picks?.length ?? 0, quota);
  const pickLabel = everyone
    ? myPicks < quota
      ? quota === 1
        ? 'Pick your song'
        : `Pick your songs, ${myPicks} of ${quota}`
      : `Change your ${quota === 1 ? 'song' : 'songs'}`
    : songs
      ? 'Change songs'
      : 'Pick songs';
  const addSong = !everyone && !!p.onPickSongs && songs < 4;

  const panel = (i: number) => {
    const song = party.set[i];
    const by = everyone ? party.members.find((m) => m.picks?.slice(0, quota).some((x) => x.id === song.id)) : undefined;
    const lead = i === big;
    const done = !over && !lead && played(i);
    const picked = by && (by.id === me.id ? 'Your pick' : `${by.name}’s pick`);
    return (
      <li
        key={song.id}
        className={`vs-song ${lead ? 'lead' : ''} ${done ? 'done' : ''}`}
        title={`${song.title}, ${song.artist}`}
        aria-current={lead || undefined}
      >
        <SongCover id={song.id} blob={library.get(song.id)?.cover} title={song.title} />
        {lead && by && (
          <span className="vs-picker" key={`${by.id}-${by.part}`} aria-hidden>
            <PlayerFigure part={by.part} look={by.avatar} id={`pick-${by.id}`} />
          </span>
        )}
        <span className="vs-n">{lead ? (watching ? 'Playing now' : i === 0 ? 'First' : 'Next') : i + 1}</span>
        <span className="vs-words">
          <span className="vs-title">{song.title}</span>
          <span className="vs-sub">{tookSong(party, i, me.id) ?? picked ?? song.artist}</span>
        </span>
      </li>
    );
  };

  return (
    <div className="sd-lobby vs-lobby">
      <div className="vs-top">
        {/* The count stands in the title's place: it is what everyone looks at then. */}
        <h1 className="sd-title" aria-label="Versus">
          {left === null ? 'Versus' : left > 0 ? left : 'Go'}
        </h1>
        <p className="sd-lead">{versusLead(party, me.id, p.nextIndex)}</p>
        <div className="vs-who">
          <span className="vs-who-label">
            Who picks the songs
            {host && <Hint {...keysOf('party.everyonePicks')} {...hints} />}
          </span>
          <Seg
            label="Who picks the songs"
            value={everyone ? 'all' : 'host'}
            options={[
              { value: 'host', label: 'Host', disabled: !host || watching },
              { value: 'all', label: 'Everyone', disabled: !host || watching },
            ]}
            onPick={(v) => (v === 'all') !== everyone && p.onEveryonePicks()}
          />
          {p.onPickSongs ? (
            <button type="button" className="btn" data-action="party-pick-songs" onClick={p.onPickSongs}>
              {pickLabel}
              <Hint {...keysOf('party.pickSongs')} {...hints} />
            </button>
          ) : (
            <span className="vs-who-host">{hostName} picks them</span>
          )}
        </div>
      </div>

      <ol
        className={`vs-songs ${grid ? 'grid' : ''}`}
        data-many={songs > 5 || undefined}
        aria-label="The songs"
        style={{ ['--cols' as string]: Math.ceil((songs - 1) / 2) }}
      >
        {order.map(panel)}
        {grid && songs % 2 === 0 && (
          <li className="vs-total">
            <b>{songs} songs</b>
            {formatTime(party.set.reduce((t, x) => t + x.duration, 0))}
          </li>
        )}
        {addSong && (
          <li className="vs-add">
            <button type="button" data-action="party-pick-songs" onClick={p.onPickSongs}>
              <Hint {...keysOf('party.pickSongs')} {...hints} />
              {songs ? 'Add a song' : 'Pick up to four songs'}
              {!songs && <span className="vs-add-cap">Players who lack one get it from you.</span>}
            </button>
          </li>
        )}
        {!songs && !addSong && (
          <li className="vs-total">
            <b>{everyone ? `Each of you puts in ${quota === 1 ? 'one song' : `${quota} songs`}` : `${hostName} is picking the songs`}</b>
            {everyone ? 'The first of your setlist. Players who lack one get it.' : 'Songs you lack come to you by themselves.'}
          </li>
        )}
      </ol>

      {p.notes}

      <div className="vs-low">
        <section className="tile poster lit sd-me" aria-label="You">
          <Grooves />
          <span className="part-figure" key={me.part} aria-hidden>
            <PlayerFigure part={me.part} look={me.avatar} id={`mine-${me.id}`} />
          </span>
          <span className="sd-who">
            <span className="player-name">{me.name}</span>
            <span className="player-pick">{mine}</span>
          </span>
          <span className="pane-gap" />
          <div className="sd-picks">
            <div className="sd-pick">
              <Hint {...keysOf('party.part')} {...hints} />
              {p.partSeg}
            </div>
            <div className="sd-pick">
              <Hint {...keysOf('party.difficulty')} {...hints} />
              {p.diffSeg}
            </div>
          </div>
        </section>
        {p.board ? (
          <section className="pane sd-board-pane">{p.board}</section>
        ) : (
          <ul
            className="vs-players"
            ref={seats.ref}
            aria-label="The other players"
            data-size={others.length <= 1 ? 'l' : others.length <= 3 ? 'm' : others.length <= 7 ? 's' : 'xs'}
            style={{ ['--cols' as string]: cols }}
          >
            {others.map((m) => {
              const wrong = p.troubles(m).join('. ');
              return (
                <li key={m.id} data-seat={m.id} className={`${m.ready ? 'ready' : ''} ${m.connected ? '' : 'gone'}`}>
                  <span className="vs-player">
                    <span className="player-name">{m.name}</span>
                    <span className={`player-pick ${wrong ? 'wrong' : ''}`} title={wrong || undefined}>
                      {wrong || (standing(m.id) ?? `${PART_LABEL[m.part]}, ${DIFFICULTY_LABEL[m.difficulty]}`)}
                    </span>
                  </span>
                  {figures && (
                    <span className="vs-figure" key={m.part} aria-hidden>
                      <PlayerFigure part={m.part} look={m.avatar} id={m.id} />
                    </span>
                  )}
                  <span className="vs-state">{m.ready ? 'Ready' : 'Not ready'}</span>
                  {host && (
                    <button
                      type="button"
                      className="icon-btn party-remove"
                      aria-label={`Remove ${m.name} from the party`}
                      onClick={() => p.onRemove(m)}
                    >
                      <UserMinus strokeWidth={ICON_STROKE} aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
            {free > 0 && (spare || !others.length) && (
              <li data-seat="free" className="vs-free">
                Room for {free} more. Friends join with the code.
              </li>
            )}
          </ul>
        )}
        {p.go}
      </div>
    </div>
  );
}
