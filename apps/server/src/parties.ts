/**
 * Parties: players on a server who play a set together (docs/specs/online-play.md, 2.2–2.5 and 3.1).
 *
 * The host picks the set, everyone picks their own part and difficulty, and the host starts each
 * song. The server sends every player the chart they play (the host's, so everyone plays the
 * same notes), names the moment it starts on the server's clock, and passes the scores around ten
 * times a second. Each player's hits are judged on their own machine; only scores travel.
 *
 * A party can be a Showdown (4.1): players are ranked by score, the overdrive button
 * strikes the player above, and the lowest players go out after each song. The server decides whom
 * a Strike hits and how long the hit lasts, by the fairness rules below; the players' games apply
 * the hits.
 *
 * This holds no sockets: it is given a way to send a message to a player and a clock, so it can be
 * tested on its own (apps/server/tests).
 */
import { randomInt } from 'node:crypto';
import type { Chart } from '@soundwave/core/chart/types';
import { GameSession } from '@soundwave/core/game/GameSession';
import {
  BOARD_INTERVAL_MS,
  HIT_MAX_MS,
  HIT_MIN_MS,
  HIT_PROTECTION_MS,
  HIT_REPEAT_MS,
  HIT_WARNING_MS,
  MAX_ATTACKERS,
  PARTY_MAX,
  picksPerPlayer,
  RECONNECT_GRACE_MS,
  START_LEAD_MS,
  STRIKE_MIN_CHARGE,
  type Avatar,
  type BoardLine,
  type ClientMessage,
  type Member,
  type PartyState,
  type PartyMode,
  type ResultLine,
  type ServerMessage,
  type SetSong,
  type ShowdownOptions,
  type SongScore,
  type WireChart,
} from '@soundwave/core/net/protocol';
import { survivors } from '@soundwave/core/net/showdown';

/** How long after a song should have ended its results wait for a player's final score, ms. */
const FINISH_GRACE_MS = 30_000;
/** The least time between one watching player's cheers, ms. */
const CHEER_EVERY_MS = 1_500;
/** The least time between one player's Strikes, ms: a Strike spends the whole meter, which takes a phrase to fill again. */
const STRIKE_EVERY_MS = 2_000;
/** How far a player's song may run ahead of the server's reckoning of it (clocks and the network), seconds. */
const SONG_CLOCK_SLACK_S = 1;
/** The countdown before a song's first moment, which starts at the start's `at` (PlayController's LEAD_IN), seconds. */
const COUNTDOWN_S = 3;
/** The overdrive meter a completed phrase fills (packages/core/src/game/GameSession.ts, PHRASE_REWARD). */
const PHRASE_CHARGE = 0.25;

/** How long a Strike's hit lasts: 6 s for a quarter meter, 14 s for a full one, half for a repeat. */
export function hitLength(charge: number, repeat: boolean): number {
  const k = Math.max(0, Math.min(1, (charge - STRIKE_MIN_CHARGE) / (1 - STRIKE_MIN_CHARGE)));
  const ms = Math.round(HIT_MIN_MS + k * (HIT_MAX_MS - HIT_MIN_MS));
  return repeat ? Math.round(ms / 2) : ms;
}

/** The song times a chart's phrases end at (the time of each one's last note), earliest first. */
function phraseEnds(chart: Chart): number[] {
  const last = new Map<number, number>();
  for (const n of chart.notes) if (n.phrase >= 0) last.set(n.phrase, Math.max(last.get(n.phrase) ?? -Infinity, n.t));
  return [...last.values()].sort((a, b) => a - b);
}

/**
 * A party's code: five letters and digits from those that cannot be mistaken for one another when
 * read aloud or off a screen (no O and 0, no I, L and 1). 31^5, some 28 million codes.
 */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
/** A code as typed: upper case, without spaces or dashes. */
export const cleanCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

export interface Player {
  id: string;
  name: string;
  /** Their look on the stage, which the party shows at their part. */
  avatar?: Avatar;
}

type Send = (to: string, msg: ServerMessage) => void;
/** One message to several players: the server turns it into text once for all of them. */
type SendAll = (to: string[], msg: ServerMessage) => void;

interface Song {
  index: number;
  /** Players with a chart: their final scores once in, null when they quit or were gone. */
  playing: Map<string, SongScore | null | undefined>;
  board: Map<string, BoardLine>;
  /** When the results are made even without every final score (server clock, ms). */
  deadline: number;
  /** Showdown: each player's chart's par, which their score is a share of. */
  par: Map<string, number>;
  /** Showdown: the hit each player is under or about to be (server clock, ms). */
  hits: Map<string, { at: number; until: number }>;
  /** Showdown: when each player's last hit started. */
  lastHit: Map<string, number>;
  /** When the song's countdown starts (server clock, ms), and when its last chart is over. */
  at: number;
  over: number;
  /** The chart each player plays, to send again to one whose game lost it. */
  charts: Map<string, WireChart>;
  /** Showdown: the song times each player's chart's phrases end at, which fill their meter. */
  phrases: Map<string, number[]>;
  /** Showdown: the charge each player spent on Strikes so far, and when their last one went. */
  spent: Map<string, number>;
  lastStrike: Map<string, number>;
}

class Party {
  state: PartyState;
  song: Song | null = null;
  /** When each disconnected member went (server clock, ms). */
  gone = new Map<string, number>();
  lastBoard = 0;
  /** Showdown: how many players began the set, which the cut after each song is reckoned from. */
  started = 0;
  /** When each watching player last cheered. */
  cheered = new Map<string, number>();
  /** Players the host removed: they cannot come back into this party. */
  kicked = new Set<string>();
  /** The invite to the server in each player's link to this party: copied again, the link is the same. */
  invites = new Map<string, string>();

  constructor(code: string, host: Player) {
    this.state = {
      code,
      host: host.id,
      members: [],
      set: [],
      phase: 'lobby',
      songIndex: -1,
      results: [],
      mode: null,
      showdown: null,
      private: false,
    };
  }

  member(id: string): Member | undefined {
    return this.state.members.find((m) => m.id === id);
  }
}

export class Parties {
  private readonly parties = new Map<string, Party>();
  private readonly partyOf = new Map<string, Party>();

  private readonly send: Send;
  private readonly now: () => number;
  /** The server's Showdown rotation: the set a Showdown plays when the host does not pick one. */
  private readonly rotation: () => SetSong[];
  /** Whether the server holds a song for parties (apps/server/src/partySongs.ts). */
  private readonly cached: (songId: string) => boolean;

  private readonly sendAll: SendAll;
  /** Told how each song ended: every player's line, and who is still in (in a Versus, everyone). */
  private readonly onResults: (mode: PartyMode, lines: ResultLine[], standing: string[]) => void;

  constructor(
    send: Send,
    now: () => number,
    rotation: () => SetSong[] = () => [],
    cached: (songId: string) => boolean = () => false,
    sendAll: SendAll = (to, msg) => to.forEach((id) => send(id, msg)),
    onResults: (mode: PartyMode, lines: ResultLine[], standing: string[]) => void = () => {},
  ) {
    this.onResults = onResults;
    this.send = send;
    this.sendAll = sendAll;
    this.now = now;
    this.rotation = rotation;
    this.cached = cached;
  }

  /** Whether a song is in the set of the party a player is in: only then may they send it or get it. */
  inSet(player: string, songId: string): boolean {
    return !!this.partyOf.get(player)?.state.set.some((s) => s.id === songId);
  }

  /**
   * Whether a player may send a song of their party's set to the server: whoever brought it, the
   * host, or with everyone picking, a player who picked it. The others only fetch it.
   */
  maySend(player: string, songId: string): boolean {
    const party = this.partyOf.get(player);
    if (!party?.state.set.some((s) => s.id === songId)) return false;
    if (party.state.host === player) return true;
    return !!party.state.everyonePicks && !!party.member(player)?.picks?.some((p) => p.id === songId);
  }

  /** The server now holds a song: every party with it in its set hears so, and its players without it download it. */
  songCached(songId: string) {
    for (const party of this.parties.values()) {
      const song = party.state.set.find((s) => s.id === songId && !s.cached);
      if (!song) continue;
      song.cached = true;
      this.share(party);
    }
  }

  /** The party a player is in (for tests and the moderation tools). */
  stateOf(player: string): PartyState | undefined {
    return this.partyOf.get(player)?.state;
  }

  /** The invite that goes into a player's links to their party: the one they have while it is `valid`, else a new one. */
  inviteOf(player: string, valid: (code: string) => boolean, make: () => string | null): string | null {
    const party = this.partyOf.get(player);
    if (!party) return null;
    const had = party.invites.get(player);
    if (had && valid(had)) return had;
    const code = make();
    if (code) party.invites.set(player, code);
    return code;
  }

  get count() {
    return this.parties.size;
  }

  /** A message from a signed-in player. Answers with an error for anything not allowed. */
  handle(player: Player, msg: ClientMessage) {
    const fail = (message: string) => this.send(player.id, { type: 'error', message });
    const party = this.partyOf.get(player.id);
    switch (msg.type) {
      case 'status':
        return;
      case 'party-create': {
        if (party) this.leave(player.id);
        const p = new Party(this.newCode(), player);
        this.parties.set(p.state.code, p);
        this.addMember(p, player);
        return;
      }
      case 'party-join': {
        const p = this.parties.get(cleanCode(msg.code));
        if (!p) return fail('There is no party with that code. Check it with the host.');
        if (p === party) return this.share(p);
        if (p.kicked.has(player.id)) return fail('The host removed you from that party.');
        if (p.state.members.length >= PARTY_MAX) return fail(`That party is full: it has ${PARTY_MAX} players.`);
        if (party) this.leave(player.id);
        this.addMember(p, player);
        return;
      }
      case 'party-leave':
        return party ? this.leave(player.id) : undefined;
    }
    if (!party) return fail('You are not in a party.');
    const me = party.member(player.id)!;
    const host = party.state.host === player.id;
    const s = party.state;
    switch (msg.type) {
      case 'set':
        if (!host) return fail('Only the host picks the set.');
        if (s.everyonePicks) return fail('Everyone picks the songs in this party. Turn that off to pick the whole set.');
        if (s.phase === 'playing') return fail('The set can be changed once this song is over.');
        if (s.showdown?.rotation) return fail('This Showdown plays the server’s rotation. Turn that off to pick your own set.');
        this.newSet(party, msg.songs);
        return this.share(party);
      case 'mode': {
        if (!host) return fail('Only the host picks what the party plays.');
        if (s.phase === 'playing') return fail('Wait for this song to end.');
        const wasRotation = !!s.showdown?.rotation;
        s.mode = msg.mode;
        s.showdown = msg.mode === 'showdown' ? (s.showdown ?? { hits: true, part: null, rotation: false }) : null;
        if (msg.mode !== 'versus') s.everyonePicks = false;
        this.newSet(party, wasRotation && !s.showdown?.rotation ? [] : s.set);
        return this.share(party);
      }
      case 'everyone-picks':
        if (!host) return fail('Only the host decides who picks the songs.');
        if (s.phase === 'playing') return fail('Wait for this song to end.');
        if (s.mode !== 'versus') return fail('Everyone picks songs in Versus.');
        s.everyonePicks = msg.on;
        if (msg.on) this.setFromPicks(party, true);
        return this.share(party);
      case 'picks':
        if (!s.everyonePicks) return fail('The host picks the set in this party.');
        if (s.phase === 'playing') return fail('Your picks can change once this song is over.');
        me.picks = msg.songs;
        this.setFromPicks(party);
        return this.share(party);
      case 'showdown':
        if (!host) return fail('Only the host sets up a Showdown.');
        if (s.phase === 'playing') return fail('A Showdown can be set up once this song is over.');
        if (s.mode !== 'showdown') return fail('Pick Showdown first.');
        return this.setShowdown(party, msg.options, fail);
      case 'ready':
        me.part = s.showdown?.part ?? msg.part;
        me.difficulty = msg.difficulty;
        me.ready = msg.ready;
        me.calibrated = msg.calibrated === true;
        me.have = msg.have.filter((id) => s.set.some((song) => song.id === id));
        return this.share(party);
      case 'start':
        return this.start(party, player, msg);
      case 'progress': {
        const line = party.song?.index === msg.songIndex ? party.song.board.get(player.id) : undefined;
        if (!line || line.done || line.out) return;
        line.score = msg.score;
        line.streak = msg.streak;
        line.stars = msg.stars;
        if (s.showdown) line.share = this.shareOf(party.song!, player.id, msg.score);
        return;
      }
      case 'strike':
        return this.strike(party, player, msg.songIndex, msg.charge);
      case 'cheer': {
        // Only a player watching cheers (out of the Showdown, or sitting the song out), and not too often.
        const song = party.song;
        if (!song || song.playing.has(player.id)) return;
        const now = this.now();
        if (now - (party.cheered.get(player.id) ?? -Infinity) < CHEER_EVERY_MS) return;
        party.cheered.set(player.id, now);
        this.sendAll([...song.playing.keys()], { type: 'cheer', from: player.name });
        return;
      }
      case 'finish':
      case 'quit': {
        const song = party.song;
        if (msg.type === 'finish' && song?.index !== msg.songIndex) return this.lateResult(party, player.id, msg.songIndex, msg.result);
        if (!song || song.index !== msg.songIndex || !song.playing.has(player.id) || song.playing.get(player.id) !== undefined) return;
        const result = msg.type === 'finish' ? msg.result : null;
        song.playing.set(player.id, result);
        const line = song.board.get(player.id)!;
        if (result) {
          Object.assign(line, { score: result.score, stars: result.stars, done: true });
          if (s.showdown) line.share = this.shareOf(song, player.id, result.score);
        } else line.out = true;
        return this.maybeEndSong(party);
      }
      case 'private':
        if (!host) return fail('Only the host makes the party private.');
        s.private = msg.on;
        return this.share(party);
      case 'lobby':
        if (!host) return fail('Only the host can take the party back to the lobby.');
        if (s.phase === 'playing') return fail('Wait for this song to end.');
        s.phase = 'lobby';
        for (const m of s.members) m.ready = false;
        return this.share(party);
      case 'kick': {
        if (!host) return fail('Only the host can remove players.');
        if (msg.id === player.id || !party.member(msg.id)) return;
        party.kicked.add(msg.id);
        this.removeMember(party, msg.id);
        this.send(msg.id, { type: 'error', message: 'The host removed you from the party.' });
        return;
      }
    }
  }

  /** The Showdown's options: one part for everyone, and the server's rotation as the set, or the host's own. */
  private setShowdown(party: Party, o: ShowdownOptions, fail: (message: string) => void) {
    const s = party.state;
    if (o.rotation && !this.rotation().length) return fail('This server has no Showdown rotation yet. Its owner or a moderator sets one.');
    const wasRotation = !!s.showdown?.rotation;
    s.showdown = o;
    if (o.part) for (const m of s.members) m.part = o.part;
    // The rotation is the set while it is chosen; turned off, the set is the host's to pick again.
    this.newSet(party, o.rotation ? this.rotation() : wasRotation ? [] : s.set);
    this.share(party);
  }

  private start(party: Party, player: Player, msg: Extract<ClientMessage, { type: 'start' }>) {
    const s = party.state;
    const fail = (message: string) => this.send(player.id, { type: 'error', message });
    if (s.host !== player.id) return fail('Only the host starts a song.');
    if (s.phase === 'playing') return fail('A song is already playing.');
    if (!s.mode) return fail('Pick what to play first.');
    if (msg.songIndex < 0 || msg.songIndex >= s.set.length) return fail('That song is not in the set.');
    if (s.showdown) {
      // A set begins with everyone in it; later songs only with the players still in.
      if (msg.songIndex === 0) for (const m of s.members) m.eliminated = false;
      const left = s.members.filter((m) => !m.eliminated).length;
      if (msg.songIndex > 0 && left <= 1) return fail('This Showdown is decided. Go back to the lobby to play another.');
      if (msg.songIndex === 0) party.started = left;
    }
    const songId = s.set[msg.songIndex].id;
    const playing = new Map<string, SongScore | null | undefined>();
    const board = new Map<string, BoardLine>();
    const par = new Map<string, number>();
    const phrases = new Map<string, number[]>();
    for (const m of s.members) {
      const chart = msg.assign[m.id];
      const plays = chart !== undefined && m.connected && m.have.includes(songId) && !m.eliminated;
      if (plays && s.showdown) par.set(m.id, new GameSession(msg.charts[chart] as Chart).par);
      if (plays && s.showdown) phrases.set(m.id, phraseEnds(msg.charts[chart] as Chart));
      if (plays) playing.set(m.id, undefined);
      board.set(m.id, { id: m.id, score: 0, streak: 0, stars: 0, ...(plays ? {} : { out: true }) });
    }
    if (!playing.size) return fail('Nobody has this song, so it cannot be played.');
    const at = this.now() + START_LEAD_MS;
    const longest = Math.max(...[...playing.keys()].map((id) => msg.charts[msg.assign[id]].duration));
    const over = at + (COUNTDOWN_S + longest) * 1000;
    party.song = {
      index: msg.songIndex,
      playing,
      board,
      deadline: at + longest * 1000 + FINISH_GRACE_MS,
      over,
      charts: new Map([...playing.keys()].map((id) => [id, msg.charts[msg.assign[id]]])),
      par,
      hits: new Map(),
      lastHit: new Map(),
      at,
      phrases,
      spent: new Map(),
      lastStrike: new Map(),
    };
    s.phase = 'playing';
    s.songIndex = msg.songIndex;
    if (s.showdown) s.cut = Math.min(playing.size, survivors(party.started || playing.size, msg.songIndex, s.set.length));
    else delete s.cut;
    for (const m of s.members) {
      m.ready = false;
      const i = playing.has(m.id) ? msg.assign[m.id] : undefined;
      this.send(m.id, { type: 'start', songIndex: msg.songIndex, at, chart: i === undefined ? null : msg.charts[i] });
    }
    this.share(party);
  }

  /** Makes a song's results once every player's final score is in, or the wait for them is over. */
  private maybeEndSong(party: Party, force = false) {
    const song = party.song;
    if (!song) return;
    if (!force && [...song.playing.values()].some((r) => r === undefined)) return;
    const s = party.state;
    const lines: ResultLine[] = s.members.map((m) => {
      if (!song.playing.has(m.id)) return { id: m.id, name: m.name, result: null, missing: 'sat-out' };
      const r = song.playing.get(m.id);
      return r ? { id: m.id, name: m.name, result: r } : { id: m.id, name: m.name, result: null, missing: 'left' };
    });
    if (s.showdown) this.eliminate(party, song, lines);
    else lines.sort((a, b) => (b.result?.score ?? -1) - (a.result?.score ?? -1));
    this.sendBoard(party);
    party.song = null;
    // Players who dropped during the song had their place kept through it: from here on they have as
    // long to come back as anyone.
    for (const id of party.gone.keys()) if (song.playing.has(id)) party.gone.set(id, this.now());
    s.results = [...s.results.filter((r) => r.songIndex !== song.index), { songIndex: song.index, lines }];
    s.phase = 'results';
    if (s.mode)
      this.onResults(
        s.mode,
        lines,
        s.members.filter((m) => !m.eliminated).map((m) => m.id),
      );
    this.share(party);
  }

  /**
   * Showdown, after a song: the players still in are ranked by score (a result still missing
   * counts as their last score on the board), and the lowest go out, down to the number the set's
   * cut leaves. Players level at the cut all stay. Each line also carries its share of par.
   */
  private eliminate(party: Party, song: Song, lines: ResultLine[]) {
    const s = party.state;
    const member = (id: string) => s.members.find((m) => m.id === id);
    const scoreOf = (l: ResultLine) => (song.playing.has(l.id) ? (l.result?.score ?? song.board.get(l.id)?.score ?? 0) : -1);
    for (const l of lines) if (song.playing.has(l.id)) l.share = this.shareOf(song, l.id, scoreOf(l));
    const alive = lines.filter((l) => !member(l.id)?.eliminated);
    alive.sort((a, b) => scoreOf(b) - scoreOf(a));
    const keep = Math.min(alive.length, survivors(party.started || alive.length, song.index, s.set.length));
    const bar = alive[keep - 1] ? scoreOf(alive[keep - 1]) : 0;
    for (const l of alive)
      if (scoreOf(l) < bar) {
        l.eliminated = true;
        member(l.id)!.eliminated = true;
      }
    // Still in first, by score; then those out.
    lines.sort((a, b) => Number(!!member(a.id)?.eliminated) - Number(!!member(b.id)?.eliminated) || scoreOf(b) - scoreOf(a));
  }

  /** Showdown: a score as a share of the player's chart's par. */
  private shareOf(song: Song, id: string, score: number) {
    const par = song.par.get(id) ?? 0;
    return par > 0 ? score / par : 0;
  }

  /** Showdown: whether a player can be hit now (not under a hit, nor protected after one). */
  private open(song: Song, id: string, now: number) {
    const h = song.hits.get(id);
    return !h || now >= h.until + HIT_PROTECTION_MS;
  }

  /**
   * Showdown: whom each player's Strike would hit now. Ranked by score, each player aims at the
   * nearest player above who can be hit and is not already the target of two others; first place
   * aims at nobody. Players who finished, or are not playing, neither strike nor are struck.
   */
  private aims(party: Party): Map<string, string> {
    const song = party.song;
    const out = new Map<string, string>();
    if (!song || !party.state.showdown?.hits) return out;
    const now = this.now();
    const ranked = [...song.board.values()]
      .filter((l) => !l.out && !l.done && song.playing.has(l.id))
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    const count = new Map<string, number>();
    for (let i = 1; i < ranked.length; i++)
      for (let j = i - 1; j >= 0; j--) {
        const t = ranked[j].id;
        if (!this.open(song, t, now) || (count.get(t) ?? 0) >= MAX_ATTACKERS) continue;
        out.set(ranked[i].id, t);
        count.set(t, (count.get(t) ?? 0) + 1);
        break;
      }
    return out;
  }

  /**
   * Showdown: the charge a player can have earned by now: a quarter of the meter for each phrase
   * of their chart that has ended, less what they spent on Strikes already. The server does not
   * see their meter, so this is the most it can be (overdrive spends it too).
   */
  private earned(song: Song, id: string, now: number) {
    const t = (now - song.at) / 1000 - COUNTDOWN_S + SONG_CLOCK_SLACK_S;
    const ends = song.phrases.get(id) ?? [];
    let done = 0;
    while (done < ends.length && ends[done] <= t) done++;
    return done * PHRASE_CHARGE - (song.spent.get(id) ?? 0);
  }

  /**
   * Showdown: a player spends their charge. The server picks the target and the hit's length. The
   * charge is the player's word, so it is held to what their chart's phrases can have given them,
   * and Strikes to one every STRIKE_EVERY_MS.
   */
  private strike(party: Party, player: Player, songIndex: number, claimed: number) {
    const song = party.song;
    const now = this.now();
    const charge = song ? Math.min(claimed, this.earned(song, player.id, now) + 1e-9) : 0;
    const ready = !!song && now - (song.lastStrike.get(player.id) ?? -Infinity) >= STRIKE_EVERY_MS;
    const line =
      party.state.showdown?.hits && song?.index === songIndex && ready && charge >= STRIKE_MIN_CHARGE
        ? song.board.get(player.id)
        : undefined;
    const target = line && !line.done && !line.out ? this.aims(party).get(player.id) : undefined;
    if (!target || !song) return this.send(player.id, { type: 'struck', songIndex, target: null });
    song.spent.set(player.id, (song.spent.get(player.id) ?? 0) + charge);
    song.lastStrike.set(player.id, now);
    const repeat = now - (song.lastHit.get(target) ?? -Infinity) < HIT_REPEAT_MS;
    const ms = hitLength(Math.min(1, charge), repeat);
    this.send(player.id, { type: 'struck', songIndex, target, ms });
    const at = now + HIT_WARNING_MS;
    song.hits.set(target, { at, until: at + ms });
    song.lastHit.set(target, now);
    this.send(target, { type: 'hit', songIndex, from: player.name, at, ms });
    this.sendAll(this.online(party), { type: 'strikeFired', songIndex, from: player.id, to: target, at });
    this.sendBoard(party);
  }

  /**
   * Versus with everyone picking: the set is the players' picks taken in turn (the host's first song,
   * the next player's first, and round again), each player's cut to their share, a song picked twice
   * in once. A new set only when the songs change (`always`: even when they do not).
   */
  private setFromPicks(party: Party, always = false) {
    const s = party.state;
    if (!s.everyonePicks) return;
    const each = picksPerPlayer(s.members.length);
    const order = [...s.members].sort((a, b) => (a.id === s.host ? -1 : b.id === s.host ? 1 : 0));
    const songs: SetSong[] = [];
    for (let round = 0; round < each; round++)
      for (const m of order) {
        const song = m.picks?.[round];
        if (song && !songs.some((x) => x.id === song.id))
          songs.push({ id: song.id, title: song.title, artist: song.artist, duration: song.duration });
      }
    const same = songs.length === s.set.length && songs.every((x, i) => x.id === s.set[i].id);
    if (!same || always) this.newSet(party, songs);
  }

  /** A new set: no results yet, nobody ready, and in a Showdown everyone in again. */
  private newSet(party: Party, songs: SetSong[]) {
    const s = party.state;
    party.started = 0;
    s.set = songs.map((song) => ({ ...song, cached: this.cached(song.id) }));
    s.results = [];
    s.songIndex = -1;
    s.phase = 'lobby';
    for (const m of s.members) {
      m.ready = false;
      m.eliminated = false;
      m.have = m.have.filter((id) => s.set.some((song) => song.id === id));
    }
  }

  private sendBoard(party: Party) {
    const song = party.song;
    if (!song) return;
    let lines = [...song.board.values()];
    if (party.state.showdown?.hits) {
      const aims = this.aims(party);
      const now = this.now();
      lines = lines.map((l) => {
        const h = song.hits.get(l.id);
        return { ...l, aim: aims.get(l.id), hit: !!h && now < h.until };
      });
    }
    this.sendAll(this.online(party), { type: 'board', songIndex: song.index, lines });
  }

  /** Runs every few tens of ms: the board, results that waited long enough, and players who did not come back. */
  tick() {
    const now = this.now();
    for (const party of this.parties.values()) {
      if (party.song) {
        if (now - party.lastBoard >= BOARD_INTERVAL_MS) {
          party.lastBoard = now;
          this.sendBoard(party);
        }
        if (now >= party.song.deadline || this.onlyGoneLeft(party, now)) this.maybeEndSong(party, true);
      }
      for (const [id, at] of party.gone) {
        if (now - at < RECONNECT_GRACE_MS) continue;
        // Dropped during the song: it plays on in their own game, so their place is kept until it is over.
        if (party.song?.playing.has(id)) continue;
        party.gone.delete(id);
        if (id === party.state.host && !this.passHost(party)) this.end(party, 'The host lost their connection, so the party ended.');
        else this.removeMember(party, id);
      }
    }
  }

  /**
   * Versus: the final score of a player who was gone when a song's results were made takes its place
   * in them. A Showdown's stay as they were: who went out was decided by them.
   */
  private lateResult(party: Party, id: string, songIndex: number, result: SongScore) {
    if (party.state.showdown) return;
    const lines = party.state.results.find((r) => r.songIndex === songIndex)?.lines;
    const line = lines?.find((l) => l.id === id && l.missing === 'left');
    if (!lines || !line) return;
    line.result = result;
    delete line.missing;
    lines.sort((a, b) => (b.result?.score ?? -1) - (a.result?.score ?? -1));
    this.share(party);
  }

  /**
   * The host is gone for good: the player who has been in the party longest hosts it from here on,
   * one who is connected before one who may still come back. False when nobody else is left.
   */
  private passHost(party: Party): boolean {
    const others = party.state.members.filter((m) => m.id !== party.state.host);
    const next = others.find((m) => m.connected) ?? others[0];
    if (next) party.state.host = next.id;
    return !!next;
  }

  /**
   * Whether the song's results wait only for players who dropped a while ago, with somebody's score
   * already in: whoever finished is not kept waiting for a player who may never be back.
   */
  private onlyGoneLeft(party: Party, now: number): boolean {
    const results = [...party.song!.playing];
    if (!results.some(([, r]) => r)) return false;
    return results.every(([id, r]) => r !== undefined || now - (party.gone.get(id) ?? now) >= RECONNECT_GRACE_MS);
  }

  /** A player's connection went: they keep their place for RECONNECT_GRACE_MS, or through the song they play. */
  disconnected(player: string) {
    const party = this.partyOf.get(player);
    const m = party?.member(player);
    if (!party || !m) return;
    m.connected = false;
    party.gone.set(player, this.now());
    // A song they were playing goes on without them; their result counts once they are back.
    this.share(party);
  }

  /** A player renamed themselves: their party sees the new name at once. */
  rename(player: string, name: string) {
    const party = this.partyOf.get(player);
    const m = party?.member(player);
    if (!party || !m || m.name === name) return;
    m.name = name;
    this.share(party);
  }

  /** A player changed their avatar: the party sees it at once. */
  setAvatar(player: string, avatar: Avatar | undefined) {
    const party = this.partyOf.get(player);
    const m = party?.member(player);
    if (!party || !m) return;
    if (avatar) m.avatar = avatar;
    else delete m.avatar;
    this.share(party);
  }

  /**
   * A player signed in again: back into their party, if they still have one. `started` is the last
   * start their game got (see `hello`): in a song it knows nothing of, it gets the start again, and
   * comes in where the song is by now.
   */
  reconnected(player: string, started?: number) {
    const party = this.partyOf.get(player);
    const m = party?.member(player);
    if (!party || !m) return this.send(player, { type: 'party', party: null });
    m.connected = true;
    party.gone.delete(player);
    this.share(party);
    const song = party.song;
    if (!song || started === undefined || started === song.at || this.now() >= song.over) return;
    if (!song.playing.has(player) || song.playing.get(player) !== undefined) return;
    this.send(player, { type: 'start', songIndex: song.index, at: song.at, chart: song.charts.get(player)! });
  }

  /** A player leaves their party (or is removed from the server). The host leaving ends it. */
  leave(player: string) {
    const party = this.partyOf.get(player);
    if (!party) return;
    if (party.state.host === player) this.end(party, 'The host ended the party.');
    else this.removeMember(party, player);
  }

  private end(party: Party, reason: string) {
    this.parties.delete(party.state.code);
    for (const m of party.state.members) {
      this.partyOf.delete(m.id);
      this.send(m.id, { type: 'party', party: null });
      if (m.id !== party.state.host) this.send(m.id, { type: 'error', message: reason });
    }
  }

  private addMember(party: Party, player: Player) {
    // A Showdown under way is watched by whoever comes in: a player knocked out who left and came
    // back is still out, and nobody joins halfway to skip the songs before.
    const underway = !!party.state.showdown && party.started > 0;
    party.state.members.push({
      id: player.id,
      name: player.name,
      part: party.state.showdown?.part ?? 'lead',
      ...(player.avatar ? { avatar: player.avatar } : {}),
      difficulty: 'medium',
      ready: false,
      calibrated: false,
      have: [],
      connected: true,
      ...(underway ? { eliminated: true } : {}),
    });
    this.partyOf.set(player.id, party);
    // One more player can change how many songs each picks.
    if (party.state.phase !== 'playing') this.setFromPicks(party);
    this.share(party);
  }

  private removeMember(party: Party, id: string) {
    party.state.members = party.state.members.filter((m) => m.id !== id);
    party.gone.delete(id);
    this.partyOf.delete(id);
    this.send(id, { type: 'party', party: null });
    // Gone from the song too: the others' results no longer wait for them.
    party.song?.board.delete(id);
    party.song?.playing.delete(id);
    // Their picks leave the set with them.
    if (party.state.phase !== 'playing') this.setFromPicks(party);
    this.share(party);
    this.maybeEndSong(party);
  }

  /** The members of a party who are connected now. */
  private online(party: Party): string[] {
    return party.state.members.filter((m) => m.connected).map((m) => m.id);
  }

  /** Sends everyone in a party its state as it is now. */
  private share(party: Party) {
    this.sendAll(this.online(party), { type: 'party', party: party.state });
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
      if (!this.parties.has(code)) return code;
    }
  }
}
