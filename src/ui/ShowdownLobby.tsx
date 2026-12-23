/**
 * A Showdown's lobby as a fight poster: this player large on the lit card, with their part and
 * difficulty on it, everyone else on a card of their own, and under them the songs with what each
 * one decides, the rules, and ready up. PartyScreen's ModeLobby holds what it does.
 */
import { UserMinus } from 'lucide-react';
import type { ReactNode } from 'react';
import { keysOf } from '../input/bindings';
import { PARTY_MAX, type Member, type PartyState } from '../net/protocol';
import type { SongMeta } from '../storage/db';
import { Hint, type useHints } from './actions';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_LABEL } from './icons';
import { Grooves } from './MatchArt';
import { PlayerFigure, Seat, useSeats } from './PartyArt';
import { SongCover } from './ServerCover';
import { posterGrid, setStakes, songStakes } from './showdownWords';
import { useStageCovered } from './useStageCovered';

type Hints = ReturnType<typeof useHints>;

export interface Rule {
  id: string;
  binding: string;
  on: boolean;
  label: string;
  text: string;
  run(): void;
}

interface Props {
  party: PartyState;
  me: Member;
  host: boolean;
  hints: Hints;
  library: Map<string, SongMeta>;
  /** Seconds until the song starts by itself, or null while it is not counting. */
  left: number | null;
  nextIndex: number;
  rules: Rule[];
  /** The player's part and difficulty switches. */
  partSeg: ReactNode;
  diffSeg: ReactNode;
  /** The others' board, while a song plays without this player: it stands where their cards were. */
  board: ReactNode;
  /** What needs a look before the song: songs that are missing or on their way, the audio offset. */
  notes: ReactNode;
  go: ReactNode;
  /** Opens the library for the set; undefined for whoever cannot pick. */
  onPickSongs?: () => void;
  /** What is wrong with a player's setup, in a few words each. */
  troubles(m: Member): string[];
  onRemove(m: Member): void;
}

export function ShowdownLobby(p: Props) {
  useStageCovered();
  const { party, me, host, hints, left } = p;
  const others = party.members.filter((m) => m.id !== me.id);
  const seats = useSeats(others.map((m) => m.id));
  const { cols, rows, spare } = posterGrid(others.length);
  const free = PARTY_MAX - party.members.length;
  const songs = party.set.length;
  /** How many the set is reckoned with: the server counts those who are here when it starts. */
  const playing = party.members.filter((m) => m.connected).length;
  const mine = [me.id === party.host ? 'You, the host' : 'You', me.eliminated ? 'out of this one' : me.ready ? 'ready' : '']
    .filter(Boolean)
    .join(', ');
  // Fewer cards leave more room for their words.
  const size = others.length <= 1 ? 'xl' : others.length <= 3 ? 'l' : others.length <= 8 ? 'm' : 's';

  return (
    <div className="sd-lobby">
      <div className="sd-top">
        {/* The count stands in the title's place: it is what everyone looks at then. */}
        <h1 className="sd-title" aria-label="Showdown">
          {left === null ? 'Showdown' : left > 0 ? left : 'Go'}
        </h1>
        <p className="sd-lead">{setStakes(playing, songs)}</p>
      </div>

      <div className="sd-cards" data-others={size}>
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
              <span className={party.showdown?.part ? 'held' : 'hint-place'}>
                <Hint {...keysOf('party.part')} {...hints} />
              </span>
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
            className="sd-others"
            ref={seats.ref}
            aria-label="The other players"
            style={{ ['--cols' as string]: cols, ['--rows' as string]: rows }}
          >
            {others.map((m, i) => {
              const notes = m.connected ? p.troubles(m) : ['Reconnecting…'];
              return (
                <Seat key={m.id} id={m.id} i={i} part={m.part} look={m.avatar} lit={false} landed={seats.landed(m.id)} gone={!m.connected}>
                  <span className="sd-who">
                    <span className="player-name">{m.name}</span>
                    <span className="player-pick">
                      {PART_LABEL[m.part]}, {DIFFICULTY_LABEL[m.difficulty]}
                      {m.id === party.host && '. Host'}
                    </span>
                  </span>
                  <span className="sd-foot">
                    <span className={`sd-stamp ${m.ready ? 'on' : ''}`}>{m.ready ? 'Ready' : 'Not ready'}</span>
                    {notes.length > 0 && (
                      <span className="sd-trouble" title={notes.join('. ')}>
                        {notes.join('. ')}
                      </span>
                    )}
                  </span>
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
                </Seat>
              );
            })}
            {free > 0 && spare > 0 && (
              <li className="seat-free" data-seat="free" style={{ gridColumn: `span ${Math.min(spare, cols)}` }}>
                <span className="player-name">Room for {free} more</span>
                <span className="player-pick">Friends join with the code</span>
              </li>
            )}
          </ul>
        )}
      </div>

      {p.notes}

      <div className="sd-strip">
        <ol className="sd-songs" aria-label="The songs">
          {party.set.map((song, i) => {
            const played = party.results.some((r) => r.songIndex === i);
            const now = party.phase === 'playing' && i === party.songIndex;
            return (
              <li
                key={song.id}
                className={party.phase !== 'playing' && i === p.nextIndex ? 'next' : ''}
                title={`${song.title}, ${song.artist}`}
              >
                <SongCover id={song.id} blob={p.library.get(song.id)?.cover} title={song.title} />
                <span className="num-tag">{i + 1}</span>
                <span className="sd-song-words">
                  <span className="sd-song-title">{song.title}</span>
                  <span>{now ? 'Playing now' : played ? 'Played' : songStakes(playing, i, songs)}</span>
                </span>
              </li>
            );
          })}
          {p.onPickSongs ? (
            <li className="sd-add">
              <button type="button" data-action="party-pick-songs" onClick={p.onPickSongs}>
                <Hint {...keysOf('party.pickSongs')} {...hints} />
                {songs === 0 ? 'Pick up to four songs' : songs < 4 ? 'Add a song' : 'Change songs'}
              </button>
            </li>
          ) : (
            songs === 0 && (
              <li className="sd-none">{party.members.find((m) => m.id === party.host)?.name ?? 'The host'} is picking the songs.</li>
            )
          )}
        </ol>
        <div className="sd-rules" role="group" aria-label="Rules">
          {p.rules.map((x) => (
            <button
              key={x.id}
              type="button"
              className="rule"
              role="switch"
              aria-checked={x.on}
              data-action={x.id}
              disabled={!host}
              onClick={x.run}
            >
              {host && <Hint {...keysOf(x.binding)} {...hints} />}
              <span className="rule-text">
                <span className="rule-name">{x.label}</span>
                <span className="rule-cap">{x.text}</span>
              </span>
              <span className={`switch ${x.on ? 'on' : ''}`} aria-hidden />
            </button>
          ))}
        </div>
        {p.go}
      </div>
    </div>
  );
}
