/**
 * What the game and a Soundwave server say to each other (docs/specs/online-play.md, section 6).
 * Shared by both: the server (apps/server/) imports this file as it is, so it holds only types and
 * plain constants, nothing that needs the game's code or a bundler.
 *
 * Over HTTP, the server answers JSON (accounts, invites, moderation). Over one WebSocket per
 * player, the messages below, each a JSON object with a `type`.
 */

/** Raised whenever a message changes in a way an older game or server would misread. */
export const PROTOCOL_VERSION = 6;
/** The most players in one party. */
export const PARTY_MAX = 16;
/**
 * How long a dropped player keeps their place in a party, ms. One who drops during a song keeps it
 * until the song is over, and this long after.
 */
export const RECONNECT_GRACE_MS = 30_000;
/**
 * The heartbeat: how often each side checks that it still hears the other, ms, and after how many
 * silent checks in a row it takes the connection for gone. A connection can die without a word (the
 * Wi-Fi goes, a laptop sleeps, a router forgets it), and neither side is told for minutes.
 */
export const HEARTBEAT_MS = 5_000;
export const HEARTBEAT_MISSES = 2;
/** How far ahead of now a song is started, so every player has it loaded and scheduled, ms. */
export const START_LEAD_MS = 5_000;
/** How often a player sends their score during a song, and the server the board, ms. */
export const BOARD_INTERVAL_MS = 100;
/** The longest a message may be, in bytes (a set's charts are the biggest). */
export const MESSAGE_MAX = 4 * 1024 * 1024;
/** Song ids are SHA-256 hashes of the audio, as hex. */
export const SONG_ID = /^[0-9a-f]{64}$/;

/* Showdown (docs/specs/online-play.md, 4.1). Starting values, to tune in play. */
/** The least charge a Strike takes (a quarter meter), and the hit it gives, ms; a full meter gives the longest. */
export const STRIKE_MIN_CHARGE = 0.25;
export const HIT_MIN_MS = 6_000;
export const HIT_MAX_MS = 14_000;
/** How long before a hit lands its target is warned, with the attacker's name, ms. */
export const HIT_WARNING_MS = 500;
/** After a hit ends, its target cannot be hit for this long, ms. */
export const HIT_PROTECTION_MS = 6_000;
/** A second hit on the same player within this long of the first lasts half as long, ms. */
export const HIT_REPEAT_MS = 30_000;
/** The most players who can have one player as their next target. */
export const MAX_ATTACKERS = 2;
/** Drain: a hit halves the streak's multiplier (GameSession's RULE.halve); overdrive still doubles what is left. */
export const DRAIN_RULE = 4;
/** The fewest players in the last song of a Showdown: a final of four. */
export const SHOWDOWN_FINAL = 4;

export type Part = 'vocals' | 'lead' | 'bass' | 'drums';
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type Role = 'owner' | 'moderator' | 'player';
/** Who may make an account on a server. */
export type JoinMode = 'public' | 'password' | 'invite';

/* HTTP ------------------------------------------------------------------------------------- */

/** `GET /info`: what a server is, for the server list and before signing in. */
export interface ServerInfo {
  name: string;
  description: string;
  protocol: number;
  mode: JoinMode;
  online: number;
  /** Whether players can share songs: not at all, everything but the audio, or whole songs. */
  sharing: SongSharing;
  /** Song covers are served to anyone (for the Discord status), not only to players signed in. */
  publicCovers: boolean;
  /**
   * A party's songs are passed on through the server: the host's game sends a song a player lacks,
   * the server keeps it for a while, and the player's game downloads it by itself.
   */
  partySongs: boolean;
  /** This server's own id, which a player's key for it is made from (apps/server/src/identity.ts). */
  id: string;
}

export type SongSharing = 'off' | 'charts' | 'songs';

/** `GET /presence`: who is online, and what they are doing. */
export interface Online {
  name: string;
  activity: string;
}

/** A song in a server's library. */
/**
 * How a song is streamed: as it was shared ('high'), or a smaller copy for a slow connection
 * ('medium', AAC at 128 kbit/s; 'low', at 64, or 96 where the encoder goes no lower).
 */
export type StreamQuality = 'high' | 'medium' | 'low';
export const STREAM_QUALITIES: readonly StreamQuality[] = ['high', 'medium', 'low'];
/** The bit rate of each smaller copy. */
export const QUALITY_BITRATE: Record<Exclude<StreamQuality, 'high'>, number> = { medium: 128_000, low: 64_000 };

/** Two songs on a server that look like the same song (`GET /mod/duplicates`, see src/net/similarity.ts). */
export interface DuplicatePair {
  a: SharedSong;
  b: SharedSong;
  /** 'same': the same recording in two files; 'likely': probably the same song (another master, or the same name). */
  kind: 'same' | 'likely';
  /** How alike their loudness is, 0..1 (where both have an analysis). */
  score: number;
}

export interface SharedSong {
  /** The hash of the song's audio: the same song is the same id everywhere. */
  id: string;
  /** The song's own id on the server, which never changes. */
  uid: string;
  /** SHA-256 of the file the server keeps now: it changes when the server's copy is edited. */
  hash: string;
  title: string;
  artist: string;
  /** Its album, '' for none (older servers do not say). */
  album?: string;
  duration: number;
  /** Bytes the server keeps of it (0 without the audio). */
  size: number;
  /** The whole song can be downloaded; without it, only its charts, for a player with the same audio. */
  audio: boolean;
  /**
   * Smaller copies the server keeps for streaming, besides the song as shared ('high'): empty until
   * a game has made them, and for a song without its audio (see apps/web/src/net/streamQuality.ts).
   */
  qualities: StreamQuality[];
  cover: boolean;
  /** SHA-256 of its cover, '' for none: whether a player's own copy looks different (older servers do not say). */
  coverHash?: string;
  /** Who shared it (null once their account is gone). */
  by: string | null;
  created: number;
}

export interface Account {
  id: string;
  name: string;
  role: Role;
}

/** A player as the owner and moderators see them, in the admin's list of players (`GET /mod/users`). */
export interface UserEntry {
  name: string;
  role: Role;
  /** When the account was made (ms since 1970). */
  created: number;
  /** Banned until then (ms; far in the future for good), or null. */
  bannedUntil: number | null;
  banReason: string | null;
  /** Connected to the server now. */
  online: boolean;
}

/** What a player has played on the server, to know what removing them would delete (`POST /mod/played`). */
export interface Played {
  /** The runs the server holds. */
  runs: number;
  /** The length of the songs those runs are of, together. */
  seconds: number;
}

/** Removing a player who played longer than this asks for `REMOVE_WORD` as well: their runs go for good. */
export const REMOVE_FREELY_S = 60;
export const REMOVE_WORD = 'DELETE';

/** What signing up or in, or refreshing, gives back. */
export interface Session {
  user: Account;
  /** Short-lived: sent with every request and in `hello`. */
  access: string;
  /** Long-lived and single-use: trades for a new pair when `access` runs out. */
  refresh: string;
}

/** `POST /auth/signup`. Which of the extra fields are needed depends on the server's mode. */
/**
 * Proof that the game holds a player's identity for this server (apps/server/src/identity.ts): its public
 * key for the server, a challenge the server gave (`POST /auth/challenge`), and the challenge signed
 * with the key (Ed25519, of `signInMessage`). All base64url.
 */
export interface KeyProof {
  publicKey: string;
  nonce: string;
  signature: string;
}

/** What a game signs to sign in: the server's id and its challenge, so a signature fits one server and one try. */
export const signInMessage = (serverId: string, nonce: string) => `soundwave-sign-in\n${serverId}\n${nonce}`;

/** `POST /auth/signup`: an account made for an identity. */
export interface SignUp extends KeyProof {
  name: string;
  /** The server's password (mode `password`). */
  serverPassword?: string;
  /** An invite's code (it lets its holder in, whatever the mode), or the owner's set-up code. */
  invite?: string;
}

/** `POST /mod/recovery`: a one-time link that binds a player's new identity to their account. */
export interface Recovery {
  code: string;
  link: string;
  expires: number;
}

/** `POST /invites`: an invite, and the link it travels as (the server's join page). */
export interface Invite {
  code: string;
  link: string;
  /** Uses left; null for no limit. */
  uses: number | null;
  /** When it runs out (ms), or null: never. */
  expires: number | null;
}

/**
 * `POST /party/invite`: what a link to the player's party carries. `invite` lets a friend with no
 * account onto a server that wants one; null where none is needed, or the player may not give one.
 */
export interface PartyInvite {
  party: string;
  invite: string | null;
}

/** A party's code as it stands in a link (the server makes five letters and digits). */
export const PARTY_CODE = /^[A-Z0-9]{4,12}$/;

/** What a link to a server's join page carries, as a query: only what there is. */
export const joinQuery = (carries: { invite?: string | null; recover?: string | null; party?: string | null }) =>
  Object.entries(carries)
    .filter(([, code]) => code)
    .map(([kind, code]) => `${kind}=${encodeURIComponent(code!)}`)
    .join('&');

/** A failed request's body. */
export interface ApiError {
  error: string;
}

/* The party's state ------------------------------------------------------------------------ */

/** A song in a party's set. Players match it to their own library by its id. */
export interface SetSong {
  id: string;
  title: string;
  artist: string;
  duration: number;
  /** The server holds this song for the party: a player without it downloads it from there. */
  cached?: boolean;
}

/**
 * What a party plays. A party starts as just its players; the host picks a mode, and its set and
 * options, before the first song.
 * - versus: everyone plays the set, and the scores are compared;
 * - showdown: the lowest go out after each song, and overdrive strikes the player above (spec 4.1).
 */
export type PartyMode = 'versus' | 'showdown';
export const PARTY_MODES: PartyMode[] = ['versus', 'showdown'];

/** A party's Showdown, chosen by the host in the lobby; a party without one plays for scores alone. */
export interface ShowdownOptions {
  /** Strikes and hits; off for a pure race of shares. */
  hits: boolean;
  /** Everyone plays this part, or any part when null. */
  part: Part | null;
  /** The set is the server's Showdown rotation instead of the host's own. */
  rotation: boolean;
}

/** The characters a player can be on the stage (apps/web/public/players has each of them on every part). */
export const CHARACTERS = [
  'blaze',
  'nova',
  'pixel',
  'rook',
  'dez',
  'vex',
  'kit',
  'moss',
  'sol',
  'ace',
  'jinx',
  'duke',
  'crumb',
  'gill',
  'gary',
  'chomp',
  'peel',
  'gus',
  'mabel',
  'boo',
  'flex',
  'spike',
  'suds',
  'boxy',
] as const;
export type CharacterId = (typeof CHARACTERS)[number];
export const isCharacter = (v: unknown): v is CharacterId => (CHARACTERS as readonly unknown[]).includes(v);

/**
 * What a server adds to the game for the players on it. Data and media only, never anything that
 * runs. Characters are the only kind so far; another kind is one more word here, and what its files
 * are and how they are checked in apps/server/src/content.ts.
 */
export type ContentKind = 'character';
/**
 * A thing from a server: 32 hex digits the server drew at random when it was added, so it is never
 * taken for one of the game's own, nor for one of another server's.
 */
export type ContentId = string;
export const CONTENT_ID = /^[0-9a-f]{32}$/;
export const isContentId = (v: unknown): v is ContentId => typeof v === 'string' && CONTENT_ID.test(v);
/** Whoever stands on the stage: one of the game's own, or one from a server. */
export type AnyCharacter = CharacterId | ContentId;
export interface ContentFile {
  /** SHA-256 of the file, which the game checks what it downloads against. */
  hash: string;
  size: number;
}
/** One thing a server offers. A character's files are its figures by part (not every part has to be there) and its `picture`. */
export interface ContentItem {
  id: ContentId;
  kind: ContentKind;
  name: string;
  files: Record<string, ContentFile>;
  created: number;
}
/** `GET /content`: all of it, and how much there may be (`most` 0: the owner has it switched off). */
export interface ContentList {
  items: ContentItem[];
  most: number;
  /** Bytes it takes on the server, and may take. */
  used: number;
  room: number;
}
/** `POST /content`: a new thing, its files in base64. */
export interface ContentUpload {
  kind: ContentKind;
  name: string;
  files: Record<string, string>;
}
export const CONTENT_NAME_MAX = 24;
/** The picture of a thing, for the menus: a small square WebP, PNG or JPEG. */
export const CONTENT_PICTURE_MAX = 128 * 1024;

/** Places for stickers on a figure, at each part: what they are is the part's (ui/wearing.ts). */
export const STICKER_SPOTS = 4;
/** A sticker stuck on: which one, on which place, and turned by how many degrees. */
export interface StuckOn {
  spot: number;
  key: string;
  turn?: number;
}
/** The same with how it looks, which is whatever its player has earned by now. */
export interface WornSticker extends StuckOn {
  finish: 0 | 1 | 2 | 3 | 4;
  /** The number on it. */
  label: string;
  /** A song's own sticker: which song. */
  name?: string;
  artist?: string;
}
export type StuckStickers = Partial<Record<Part, StuckOn[]>>;
export type WornStickers = Partial<Record<Part, WornSticker[]>>;

/**
 * A player's look on the stage (spec 4.2): who they are at whatever part they play (their part's
 * own band member when not given), and colours of their own for what that character wears (the
 * character's own where not given). Colours are `#rrggbb`.
 */
export interface Avatar {
  character?: CharacterId;
  /**
   * A character of the server's own instead, which comes before `character`. Apart from it, so a
   * game or a server that knows nothing of these shows the part's own band member.
   */
  custom?: ContentId;
  top?: string;
  bottom?: string;
  /** The instrument's painted body. */
  finish?: string;
  /** What they wear at each part. Others see the ones the server has counted as earned (PUT /me/stickers). */
  stickers?: WornStickers;
}
export const AVATAR_COLOR = /^#[0-9a-f]{6}$/;

export interface Member {
  id: string;
  name: string;
  part: Part;
  difficulty: Difficulty;
  ready: boolean;
  /** The set's songs this player has (by id): the others they sit out. */
  have: string[];
  /** False while the player's connection is gone (their place is kept, see RECONNECT_GRACE_MS). */
  connected: boolean;
  /** Their audio offset was calibrated on the output they play through (a hint: scores are compared). */
  calibrated: boolean;
  /** Showdown: knocked out of this set; they watch the rest. */
  eliminated?: boolean;
  /** Their look on the stage, if they made one. */
  avatar?: Avatar;
  /** Versus with everyone picking (PartyState.everyonePicks): the songs this player put in, in order. */
  picks?: SetSong[];
}

/**
 * Versus with everyone picking: how many songs each player puts in the set. Two players pick two
 * each, more pick one each, so a set stays a handful of songs.
 */
export const picksPerPlayer = (players: number) => (players <= 2 ? 2 : 1);

/** How one player's song went: the score of record, judged again from their inputs. */
export interface SongScore {
  score: number;
  stars: number;
  accuracy: number;
  bestStreak: number;
  fullCombo: boolean;
}

/** One player's line in a song's results. */
export interface ResultLine {
  id: string;
  name: string;
  /** Null: they sat the song out, left it, or never finished. */
  result: SongScore | null;
  /** Why there is no result. */
  missing?: 'sat-out' | 'left';
  /** Showdown: the share of their chart's par they scored (0..1, past 1 with overdrive). */
  share?: number;
  /** Showdown: knocked out by this song. */
  eliminated?: boolean;
}

export interface SongResults {
  songIndex: number;
  lines: ResultLine[];
}

export type PartyPhase = 'lobby' | 'playing' | 'results';

export interface PartyState {
  code: string;
  host: string;
  members: Member[];
  set: SetSong[];
  phase: PartyPhase;
  /** The song being played, or whose results are showing; -1 before the first. */
  songIndex: number;
  /** Every finished song's results, by song index. */
  results: SongResults[];
  /** What the party plays, or null while the host has not picked yet (the party is just its players). */
  mode: PartyMode | null;
  /** Showdown: how many players go through after the song being played (or whose results show); 1 in the final. */
  cut?: number;
  /** The party plays a Showdown, with these options; null for any other mode. */
  showdown: ShowdownOptions | null;
  /** Private: never offered to friends on Discord (spec 5.4). */
  private: boolean;
  /**
   * Versus: every player puts songs in the set (picksPerPlayer each), taken in turn (the host's
   * first, then the next player's, and round again), rather than the host picking it all.
   */
  everyonePicks?: boolean;
}

/** A chart as it is sent: the same shape as the game's own (src/chart/types.ts). */
export interface WireChart {
  part: Part;
  difficulty: Difficulty;
  lanes: number;
  notes: { t: number; lane: number; dur: number; phrase: number; release?: boolean }[];
  beats: number[];
  downbeats: number[];
  secondsPerBeat: number;
  duration: number;
}

/** A player's line on the board during a song. */
export interface BoardLine {
  id: string;
  score: number;
  streak: number;
  stars: number;
  /** Finished the song (their final score is in). */
  done?: boolean;
  /** Not playing this song (no song, or left it). */
  out?: boolean;
  /** Showdown: the share of their chart's par so far, which ranks the board. */
  share?: number;
  /** Showdown: the player their Strike would hit now (who is above them and can be hit). */
  aim?: string;
  /** Showdown: under a hit now, or about to be. */
  hit?: boolean;
}

/* WebSocket messages ------------------------------------------------------------------------ */

export type ClientMessage =
  /**
   * `started`: the moment (`at`) of the last `start` this game got, 0 for none. A player back in the
   * middle of a song their game knows nothing of (it was closed, or missed the start) gets its
   * `start` again. Without it (an older game) nothing is sent again.
   */
  | { type: 'hello'; protocol: number; token: string; started?: number }
  /** Clock sync: `t` is the client's own clock, sent back as it was. */
  | { type: 'ping'; t: number }
  | { type: 'party-create' }
  | { type: 'party-join'; code: string }
  | { type: 'party-leave' }
  /** The host picks the set. */
  | { type: 'set'; songs: SetSong[] }
  /** Versus: the host lets every player pick songs for the set, or takes it back. */
  | { type: 'everyone-picks'; on: boolean }
  /** Versus with everyone picking: the songs this player puts in (the first picksPerPlayer count). */
  | { type: 'picks'; songs: SetSong[] }
  /** A player's own choices, and which of the set's songs they have. */
  | { type: 'ready'; part: Part; difficulty: Difficulty; ready: boolean; have: string[]; calibrated?: boolean }
  /**
   * The host starts a song: the charts in play, and which one each player gets (by index into
   * `charts`; a player missing from `assign` sits the song out). Everyone plays the host's charts.
   */
  | { type: 'start'; songIndex: number; charts: WireChart[]; assign: Record<string, number> }
  | { type: 'progress'; songIndex: number; score: number; streak: number; stars: number }
  | { type: 'finish'; songIndex: number; result: SongScore }
  /** The player left the song early. */
  | { type: 'quit'; songIndex: number }
  /** The host takes everyone back to the lobby (to pick another set). */
  | { type: 'lobby' }
  /** The host removes a player from the party. */
  | { type: 'kick'; id: string }
  /** What the player is doing, in a line for others ("In the menus", "Playing Song · Lead"). */
  | { type: 'status'; activity: string }
  /** The host picks what the party plays, or goes back to just the players (null). */
  | { type: 'mode'; mode: PartyMode | null }
  /** The host changes the Showdown's options (the party plays a Showdown). */
  | { type: 'showdown'; options: ShowdownOptions }
  /** Showdown: the player spends their charge (0..1) on a hit against the player above them. */
  | { type: 'strike'; songIndex: number; charge: number }
  /** A player who is not playing this song cheers the others on. */
  | { type: 'cheer' }
  /** The host makes the party private (never offered on Discord), or not. */
  | { type: 'private'; on: boolean };

/**
 * What can change on a server while a player looks at it. The server says which changed (`changed`)
 * and the games showing them fetch them again, so every screen stays live without asking over and
 * over. `users`, `log` and `reports` go to the owner and moderators only.
 */
export type Topic = 'songs' | 'reports' | 'users' | 'log' | 'rotation' | 'replays' | 'boards' | 'presence' | 'content';
export const TOPICS: readonly Topic[] = ['songs', 'reports', 'users', 'log', 'rotation', 'replays', 'boards', 'presence', 'content'];
/** The topics only the owner and moderators are told about. */
export const MOD_TOPICS: readonly Topic[] = ['users', 'log', 'reports'];

export type ServerMessage =
  | { type: 'welcome'; you: Account; server: string; protocol: number }
  /** These changed (gathered over a moment). `songs`: with `boards`, the songs whose boards did. */
  | { type: 'changed'; topics: Topic[]; songs?: string[] }
  /** The player's own account changed (an admin gave them another role). */
  | { type: 'you'; you: Account }
  | { type: 'pong'; t: number; serverT: number }
  | { type: 'party'; party: PartyState | null }
  /** `at`: the server's clock (see `pong`) when the song's first moment plays. */
  | { type: 'start'; songIndex: number; at: number; chart: WireChart | null }
  | { type: 'board'; songIndex: number; lines: BoardLine[] }
  | { type: 'error'; message: string }
  /** The server closes the connection, and says why. */
  | { type: 'bye'; reason: string }
  /**
   * Showdown, to the striker: whom their Strike hits, or null when nobody above can be hit (then
   * their press is an overdrive, and the charge stays theirs).
   */
  /** `ms`: how long the hit on the target lasts (with a target), for the striker's banner. */
  | { type: 'struck'; songIndex: number; target: string | null; ms?: number }
  /** Showdown, to the target: a hit from `from` (a name) lands at `at` (the server's clock) and lasts `ms`. */
  | { type: 'hit'; songIndex: number; from: string; at: number; ms: number }
  /** Showdown, to everyone in the party: `from` struck `to` (player ids); it lands at `at` (the server's clock). */
  | { type: 'strikeFired'; songIndex: number; from: string; to: string; at: number }
  /** A player watching cheers the players on. */
  | { type: 'cheer'; from: string };

/* Leaderboards ------------------------------------------------------------------------------ */

/**
 * What a chart id is the hash of (SHA-256, hex): its lanes and notes, written the same way on
 * every machine. A new analysis or a hand edit makes a new id, and so a board of its own.
 */
export const chartKey = (c: Pick<WireChart, 'lanes' | 'notes'>) =>
  JSON.stringify([c.lanes, c.notes.map((n) => [n.t, n.lane, n.dur, n.phrase, n.release ? 1 : 0])]);

/** `POST /scores`: a finished run, which the server judges again from its inputs before taking it. */
export interface ScoreSubmission {
  songId: string;
  title: string;
  artist: string;
  chart: WireChart;
  /** The run's operations (src/game/replay.ts): one byte each, base64. */
  ops: string;
  /** Their song times, float32 little-endian, base64. */
  times: string;
  result: SongScore;
  /** Share it to the list of replays too, if it beats every run of the player's shared on this chart. */
  share?: boolean;
  /** For the player's stickers: how far their clock is ahead of UTC (minutes), so a day ends at their midnight. */
  offset?: number;
  /** The parts the song has. */
  parts?: Part[];
  /** What it was played in, unless alone. A Showdown's runs go on no board. */
  mode?: PartyMode;
}

/** The answer to it. */
export interface ScoreTaken {
  id: string;
  /** The player's place on the board (0: it went on none). */
  rank: number;
  /** It beats the player's earlier runs there. */
  best: boolean;
  /** The server counts it for the player's stickers (`GET /stickers`). */
  counted: boolean;
}

export interface RankLine {
  rank: number;
  scoreId: string;
  name: string;
  score: number;
  stars: number;
  accuracy: number;
  fullCombo: boolean;
  at: number;
  shared: boolean;
}

/** `GET /boards/:songId`: one of a song's boards, with how many players have runs on it and its highest score. */
export interface SongBoardEntry {
  chartId: string;
  part: Part;
  difficulty: Difficulty;
  players: number;
  top: number;
}

/** `GET /boards/:songId/:chartId/:part/:difficulty`: the best run of each player, best first. */
export interface Board {
  lines: RankLine[];
  /** The player's own line, wherever it ranks. */
  me: RankLine | null;
}

/** `GET /scores/:id/run`: everything needed to watch a run. */
export interface Run {
  scoreId: string;
  name: string;
  songId: string;
  title: string;
  artist: string;
  chart: WireChart;
  ops: string;
  times: string;
  result: SongScore;
  at: number;
}
