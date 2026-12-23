/**
 * Between the songs of a Showdown. Everyone who played stands on a poster in the order they ended
 * up in; then the cut lands: whoever is out turns grey and tilts. After a while those cards drop off
 * the screen, the others close up into a row, and the next song takes the room, with the player's
 * part and difficulty for it. The button that starts it fills as the countdown runs. After the last
 * song the winner's card is the large one, in gold.
 */
import { Gauge, LogOut, Pause, SkipForward, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { playShowdownSfx } from '../audio/showdownSfx';
import { DIFFICULTIES, PARTS, type Difficulty, type Part } from '@soundwave/core/chart/types';
import type { Results } from '@soundwave/core/game/GameSession';
import type { Pick } from '../game/setlist';
import { isCalibrated, type Settings } from '../game/settings';
import { keysOf } from '../input/bindings';
import { TAB_EVENT } from '../input/menuNav';
import { online } from '@soundwave/client/client';
import type { Member, PartyState, ResultLine } from '@soundwave/core/net/protocol';
import type { SongMeta } from '../storage/db';
import { EscHint, Hint, useActions, useHints } from './actions';
import { Dialog } from './Dialog';
import { DIFFICULTY_LABEL, PART_ICON, PART_LABEL } from './icons';
import { Grooves, tintStyle, useTint } from './MatchArt';
import { ordinal } from './ordinal';
import { PageBack } from './PageHead';
import { PlayerFigure } from './PartyArt';
import { Seg } from './Seg';
import { SongCover } from './ServerCover';
import { cutGap, nextStakes } from './showdownWords';
import { useStageCovered } from './useStageCovered';

/** How long a Showdown waits between songs before the host's game starts the next one, s. */
const WAIT_S = 20;
/** Of that, how long the results show before the next song takes over, s. */
const RESULTS_S = 8;
const TURN_AT = WAIT_S - RESULTS_S;
/** How long everyone's place stands before the cut lands, ms. */
const CUT_AFTER_MS = 1700;

/** The player's own last song in this party, as their game judged it (for their numbers). */
export interface LastRun {
  songIndex: number;
  results: Results;
  part: Part;
  difficulty: Difficulty;
}

interface Props {
  party: PartyState;
  me: Member;
  host: boolean;
  settings: Settings;
  library: Map<string, SongMeta>;
  /** The songs this player has, sent along with their pick. */
  have: string[];
  lastRun?: LastRun;
  partsOf(songId: string): Part[];
  onPick(p: Pick): void;
  onStartSong(index: number): void;
}

const scoreOf = (l: ResultLine) => l.result?.score ?? 0;
const sum = (n: number) => n.toLocaleString();

export function ShowdownBetween({ party, me, host, settings, library, have, lastRun, partsOf, onPick, onStartSong }: Props) {
  useStageCovered();
  const hints = useHints(settings);
  const i = party.songIndex;
  const songs = party.set.length;
  const song = party.set[i];
  const nextSong = party.set[i + 1];
  const member = (id: string) => party.members.find((m) => m.id === id);
  const lines = party.results.find((r) => r.songIndex === i)?.lines ?? [];
  const stays = lines.filter((l) => !member(l.id)?.eliminated && !l.eliminated);
  const outNow = lines.filter((l) => l.eliminated);
  const outBefore = lines.filter((l) => member(l.id)?.eliminated && !l.eliminated);
  const last = i + 1 >= songs || stays.length <= 1;
  /** Everyone this song was about, the best first: those still in, then those it sent out. */
  const field = [...stays, ...outNow];
  const winner = stays[0] ?? field[0];

  const [left, setLeft] = useState(WAIT_S);
  const [held, setHeld] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [cut, setCut] = useState(false);
  const [asking, setAsking] = useState(false);
  const next = !last && showNext;
  const start = () => onStartSong(i + 1);
  useEffect(() => {
    if (held || last) return;
    const t = window.setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, [held, last]);
  useEffect(() => {
    if (left === TURN_AT) setShowNext(true);
  }, [left]);
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (host && !last && !held && left === 0) startRef.current();
  }, [host, last, held, left]);
  // The tab buttons go to the next song and back to the results.
  const turn = () => !last && setShowNext((x) => !x);
  const turnRef = useRef(turn);
  turnRef.current = turn;
  useEffect(() => {
    const onTab = () => turnRef.current();
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  const locked = party.showdown?.part ?? null;
  const nextParts = nextSong ? partsOf(nextSong.id) : PARTS;
  const choose = (part: Part, difficulty: Difficulty) => {
    onPick({ part, difficulty });
    online.ready(part, difficulty, true, have, isCalibrated(settings));
  };
  const picking = !last && !me.eliminated;
  const nextPart = () => {
    if (picking && !locked) choose(nextParts[(nextParts.indexOf(me.part) + 1) % nextParts.length] ?? me.part, me.difficulty);
  };
  const nextDifficulty = () => {
    if (picking) choose(me.part, DIFFICULTIES[(DIFFICULTIES.indexOf(me.difficulty) + 1) % DIFFICULTIES.length]);
  };
  const leaveWords = host ? 'End the party' : 'Leave the party';
  const toLobby = () => online.backToLobby();
  const toggleHold = () => setHeld((h) => !h);

  // Every one of these has its button on the screen, so none is in the bar.
  useActions([
    // Esc leaves the party, after asking: there is no going back to the menus mid-Showdown.
    { id: 'back', label: leaveWords, icon: LogOut, kbd: 'Escape', sfx: 'back', bar: false, run: () => setAsking(true) },
    ...(host && !last
      ? [
          { id: 'party-next', label: 'Start now', icon: SkipForward, ...keysOf('party.next'), bar: false, run: start },
          { id: 'party-hold', label: held ? 'Count down' : 'Hold', icon: Pause, ...keysOf('party.hold'), bar: false, run: toggleHold },
        ]
      : []),
    ...(host && last
      ? [{ id: 'party-lobby', label: 'Back to the lobby', icon: Undo2, ...keysOf('party.lobby'), bar: false, primary: true, run: toLobby }]
      : []),
    { id: 'party-part', label: 'Next part', icon: PART_ICON[me.part], ...keysOf('party.part'), bar: false, run: nextPart },
    { id: 'party-difficulty', label: 'Next difficulty', icon: Gauge, ...keysOf('party.difficulty'), bar: false, run: nextDifficulty },
  ]);

  const at = field.findIndex((l) => l.id === me.id);
  const mine = at >= 0 ? field[at] : undefined;
  const out = !!mine?.eliminated;
  const gap = cutGap(field, me.id);
  const run = lastRun?.songIndex === i ? lastRun.results : null;

  // The verdict sounds as the cut lands, a win at once.
  const verdict = last ? (winner?.id === me.id ? 'win' : mine ? 'out' : null) : out ? 'out' : mine?.result ? 'through' : null;
  useEffect(() => {
    const t = window.setTimeout(() => setCut(true), CUT_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  const sounded = useRef(false);
  useEffect(() => {
    if (sounded.current || !verdict || !(cut || last)) return;
    sounded.current = true;
    playShowdownSfx(verdict);
  }, [cut, last, verdict]);
  const turned = useRef(false);
  useEffect(() => {
    if (turned.current !== next) playShowdownSfx('turn');
    turned.current = next;
  }, [next]);
  useEffect(() => {
    if (!held && !last && left > 0 && left <= 5) playShowdownSfx('tick');
  }, [left, held, last]);

  // Those who began the Showdown: the server cuts by that number, and the first song's results have it.
  const began = party.results.find((r) => r.songIndex === 0)?.lines.filter((l) => l.result || l.missing !== 'sat-out').length;
  const stakes = nextSong ? nextStakes(stays.length, began ?? stays.length, i + 1, songs) : '';
  const title = last ? (!winner ? 'The end' : winner.id === me.id ? 'You win' : `${winner.name} wins`) : `Round ${next ? i + 2 : i + 1}`;
  const lead = last
    ? `${began ?? field.length} players, ${songs} ${songs === 1 ? 'song' : 'songs'}, one left.`
    : next
      ? `${stakes}.`
      : !cut
        ? song.title
        : outNow.length === 0
          ? 'Everyone stays in.'
          : !mine
            ? `${outNow.length} ${outNow.length === 1 ? 'is' : 'are'} out.`
            : out
              ? `You are out${gap === null ? '' : `, ${sum(-gap)} short of the cut`}.`
              : `You are through${gap === null ? '' : `, ${sum(gap)} above the cut`}.`;

  // Up to eight stand side by side, more in rows of at most six.
  const across = next
    ? Math.max(1, stays.length)
    : field.length <= 8
      ? Math.max(1, field.length)
      : Math.ceil(field.length / Math.ceil(field.length / 6));
  const rows = last ? Math.max(1, field.length - 1) : next ? 1 : Math.ceil(field.length / across);
  const view = last ? 'end' : next ? 'next' : 'results';
  const tint = useTint(nextSong && { title: nextSong.title, cover: library.get(nextSong.id)?.cover });

  const lobby = host ? (
    <button type="button" className="btn primary sdc-go" data-action="party-lobby" data-autofocus onClick={toLobby}>
      <span className="sdc-go-word">Back to the lobby</span>
      <Hint {...keysOf('party.lobby')} {...hints} />
    </button>
  ) : (
    <p className="sdc-go idle">{member(party.host)?.name ?? 'The host'} picks what comes next.</p>
  );
  const goWords = held ? 'On hold' : left > 0 ? `Starts in ${left}` : 'Starting';
  const fill = { ['--p' as string]: 1 - left / WAIT_S };
  const go = host ? (
    <button type="button" className="sdc-go count" data-action="party-next" style={fill} onClick={start}>
      <span className="sdc-go-word">{goWords}</span>
      <span className="sdc-go-now">
        Start now
        <Hint {...keysOf('party.next')} {...hints} />
      </span>
    </button>
  ) : (
    <p className="sdc-go count" style={fill}>
      <span className="sdc-go-word">{goWords}</span>
    </p>
  );

  return (
    <div className="sdc" data-view={view}>
      <header className="sdc-head">
        <PageBack hints={hints} onBack={() => setAsking(true)} label={leaveWords} text={host ? 'End the party' : 'Leave'} />
        <div className="sdc-head-end">
          {host && !last && (
            <button type="button" className="btn" data-action="party-hold" aria-pressed={held} onClick={toggleHold}>
              {held ? 'Count down' : 'Hold'}
              <Hint {...keysOf('party.hold')} {...hints} />
            </button>
          )}
          {!last && (
            <button type="button" className="btn" onClick={turn}>
              {next ? 'The results' : 'Next song'}
              <Hint {...keysOf(next ? 'menus.tabPrev' : 'menus.tabNext')} {...hints} />
            </button>
          )}
        </div>
      </header>
      <div className="sd-top">
        <h1 className="sd-title">{title}</h1>
        <p className="sd-lead" role="status">
          {lead}
        </p>
      </div>

      <div className="sdc-field">
        {next && nextSong && (
          <section className="sdc-song" style={tintStyle(tint)} aria-label="Next song">
            <Grooves />
            <SongCover id={nextSong.id} blob={library.get(nextSong.id)?.cover} title={nextSong.title} />
            <div className="sdc-song-side">
              <div>
                <h2 className={`sdc-song-title ${nextSong.title.length > 26 ? 'long' : ''}`}>{nextSong.title}</h2>
                <p className="sdc-song-by">{nextSong.artist}</p>
              </div>
              <div className="sdc-picks">
                {picking ? (
                  <>
                    <div className="sdc-pick">
                      <span className={locked ? 'held' : ''}>
                        <Hint {...keysOf('party.part')} {...hints} />
                      </span>
                      <Seg
                        label="Your part"
                        value={me.part}
                        options={PARTS.map((p) => ({
                          value: p,
                          label: PART_LABEL[p],
                          disabled: (!!locked && p !== locked) || !nextParts.includes(p),
                        }))}
                        onPick={(p) => choose(p, me.difficulty)}
                      />
                    </div>
                    <div className="sdc-pick">
                      <Hint {...keysOf('party.difficulty')} {...hints} />
                      <Seg
                        label="Your difficulty"
                        value={me.difficulty}
                        options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
                        onPick={(d) => choose(me.part, d)}
                      />
                    </div>
                  </>
                ) : (
                  <p className="sdc-watch">You watch the rest, and can cheer the others on once it starts.</p>
                )}
                {go}
              </div>
            </div>
          </section>
        )}

        <ol
          className="sdc-cards"
          aria-label="Everyone, the best first"
          style={{ ['--cols' as string]: across, ['--rows' as string]: rows }}
        >
          {field.map((l, n) => {
            const m = member(l.id);
            const part = m?.part ?? 'lead';
            const gone = !!l.eliminated && !last;
            const place = last ? Math.max(0, n - 1) : n;
            return (
              <li
                key={l.id}
                className={[
                  'poster sdc-card',
                  l.id === me.id && 'lit',
                  gone && (cut || next) && 'out',
                  gone && next && 'gone',
                  last && n === 0 && 'win',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-hidden={gone && next ? true : undefined}
                style={{
                  ['--i' as string]: n,
                  ['--c' as string]: last ? 0 : place % across,
                  ['--r' as string]: last ? place : Math.floor(place / across),
                  ['--tilt' as string]: n % 2 ? '-2.2deg' : '2.4deg',
                }}
              >
                <Grooves />
                <span className="sdc-figure" aria-hidden>
                  <PlayerFigure part={part} look={m?.avatar} />
                </span>
                <span className="sdc-rank">{n + 1}</span>
                <span className="sdc-who">
                  <span className="sdc-name">{l.name}</span>
                  <span className="sdc-score">{l.result ? sum(l.result.score) : l.missing === 'sat-out' ? 'Sat out' : 'Left'}</span>
                  {l.result && (
                    <span className="sdc-more">
                      {PART_LABEL[part]}, {Math.round(l.result.accuracy * 100)}%
                    </span>
                  )}
                </span>
                {cut && view === 'results' && outNow.length > 0 && <span className="sdc-stamp">{l.eliminated ? 'Out' : 'Through'}</span>}
              </li>
            );
          })}
        </ol>

        {view === 'results' && (
          <section className="sdc-foot" aria-label="Your numbers">
            {mine?.result ? (
              <dl className="sdc-nums">
                <div className="big">
                  <dt>Your score</dt>
                  <dd>{sum(mine.result.score)}</dd>
                </div>
                <div>
                  <dt>Accuracy</dt>
                  <dd>{Math.round(mine.result.accuracy * 100)}%</dd>
                </div>
                {run &&
                  (
                    [
                      ['Perfect', run.counts.perfect],
                      ['Great', run.counts.great],
                      ['Good', run.counts.good],
                      ['Missed', run.counts.miss],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{n}</dd>
                    </div>
                  ))}
                <div>
                  <dt>Best streak</dt>
                  <dd>{mine.result.bestStreak}</dd>
                </div>
                {mine.result.fullCombo && <div className="combo">Full combo</div>}
                <div className="place">
                  <dt>Your place</dt>
                  <dd>
                    {ordinal(at + 1)} of {field.length}
                  </dd>
                </div>
              </dl>
            ) : (
              <p>{me.eliminated && !mine ? 'You are out and watch the rest.' : 'You have no score for this song.'}</p>
            )}
            {outBefore.length > 0 && <p className="sdc-before">Out earlier: {outBefore.map((l) => l.name).join(', ')}</p>}
          </section>
        )}
        {view === 'end' && (
          <section className="sdc-foot end">
            <ol className="sdc-set" aria-label="The best at each song">
              {party.results.map((r) => {
                const s = party.set[r.songIndex];
                const best = r.lines.reduce<ResultLine | null>((a, l) => (l.result && (!a || scoreOf(l) > scoreOf(a)) ? l : a), null);
                return (
                  s && (
                    <li key={r.songIndex}>
                      <SongCover id={s.id} blob={library.get(s.id)?.cover} title={s.title} />
                      <span>
                        <span className="sdc-set-title">{s.title}</span>
                        <span className="sdc-set-best">
                          {best ? `${best.id === me.id ? 'You were' : `${best.name} was`} best` : 'Nobody finished it'}
                        </span>
                      </span>
                    </li>
                  )
                );
              })}
            </ol>
            {lobby}
          </section>
        )}
      </div>

      {asking && (
        <Dialog title={leaveWords} variant="card" closeLabel="Stay" onClose={() => setAsking(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">{leaveWords}?</h2>
              <p className="hint">{host ? 'It ends for everyone in it.' : 'You leave the Showdown. The others play on.'}</p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Stay
                <EscHint />
              </button>
              <button type="button" className="btn wide" onClick={() => online.leaveParty()}>
                {host ? 'End the party' : 'Leave'}
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
