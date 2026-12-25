# Soundwave server

<picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Node-24.7%2B-green.svg?logo=nodedotjs&amp;mode=dark"><img alt="Node 24.7 or newer" src="https://shieldcn.dev/badge/Node-24.7%2B-green.svg?logo=nodedotjs&amp;mode=light"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Docker-ready-blue.svg?logo=docker&amp;mode=dark"><img alt="Docker ready" src="https://shieldcn.dev/badge/Docker-ready-blue.svg?logo=docker&amp;mode=light"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/database-SQLite-blue.svg?logo=sqlite&amp;mode=dark"><img alt="SQLite" src="https://shieldcn.dev/badge/database-SQLite-blue.svg?logo=sqlite&amp;mode=light"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/servers-self--hosted-violet.svg?mode=dark"><img alt="Servers: self-hosted" src="https://shieldcn.dev/badge/servers-self--hosted-violet.svg?mode=light"></picture>

A server for playing Soundwave together: accounts, parties that play a set at the same moment with a
live board, Showdowns, leaderboards checked from each run, and a shared song library if you want one.
Anyone can run one, on a home PC, a small VPS or a NAS. There is no central server, and none is run
by the project: every server is someone's own. The design is in
[docs/specs/online-play.md](../../docs/specs/online-play.md).

**Setting one up?** Follow the step-by-step guide: **[docs/server-setup.md](../../docs/server-setup.md)**
(Coolify, Docker Compose with HTTPS, or your own PC; becoming its owner; inviting friends; updates,
backups and troubleshooting). This file is the reference.

It is TypeScript run directly by Node (24.7 or newer), with one dependency (`ws`). Everything it
keeps is in one SQLite database in its data folder. The Docker image is built on a fixed Node release
and installs from the repository's own `pnpm-lock.yaml`. What the server shares with the game (the
judging, the messages, the song file) is in [packages/core](../../packages/core).

## Quick start

```bash
pnpm install
node apps/server/src/main.ts          # data in ./data, port 7420
```

Or with Docker, from the repository's root:

```bash
docker build -f apps/server/Dockerfile -t soundwave-server .
docker run -d --name soundwave -p 7420:7420 -v soundwave-data:/data \
  -e SOUNDWAVE_NAME="Our server" -e SOUNDWAVE_PUBLIC_URL=https://play.example.com soundwave-server
```

The repository's `docker-compose.yml` builds the same image for Docker Compose and **Coolify** (a
_Docker Compose_ resource from this repository): it keeps everything in the named volume
`soundwave-data`, checks the server's health at `GET /health`, and takes the domain Coolify gives the
service as the server's public address.

The first start prints a **set-up code**. Join with it (in the game: the Online tab, **I know the
address**, your name, then the code where it asks for an invite) and that account becomes the server's admin (role
`owner`). It works once, and is printed on every start until the server has an admin.

## Settings

`soundwave-server.json` in the data folder, or environment variables (which win). Restart the server
after a change.

| Setting          | Variable                     | Default             | What it is                                                                              |
| ---------------- | ---------------------------- | ------------------- | --------------------------------------------------------------------------------------- |
| `name`           | `SOUNDWAVE_NAME`             | `Soundwave server`  | Shown in the game.                                                                      |
| `description`    | `SOUNDWAVE_DESCRIPTION`      |                     | One line about the server.                                                              |
| `port`           | `PORT`                       | `7420`              |                                                                                         |
| `host`           | `HOST`                       | `0.0.0.0`           |                                                                                         |
| `mode`           | `SOUNDWAVE_MODE`             | `invite`            | Who can join: `public`, `password` or `invite`.                                         |
| `password`       | `SOUNDWAVE_PASSWORD`         |                     | The server's password, which joining needs in `password` mode.                          |
| `publicUrl`      | `SOUNDWAVE_PUBLIC_URL`       | `http://localhost…` | The address players use, written into invite and recovery links. Set it.                |
| `webGameUrl`     | `SOUNDWAVE_WEB_GAME`         | the game's website  | The web game that invite and recovery links offer.                                      |
| `trustProxy`     | `SOUNDWAVE_TRUST_PROXY`      | `false`             | Behind proxies: `true` (or `1`) for one, a number for that many in a row. See below.    |
| `songSharing`    | `SOUNDWAVE_SONG_SHARING`     | `off`               | `songs`, `charts` or `off`: see [Shared songs](#shared-songs).                          |
| `songMaxMb`      | `SOUNDWAVE_SONG_MAX_MB`      | `100`               | The largest song file, MB.                                                              |
| `quotaMb`        | `SOUNDWAVE_QUOTA_MB`         | `2000`              | What each player may share in all, MB (all the server keeps of their songs).            |
| `publicCovers`   | `SOUNDWAVE_PUBLIC_COVERS`    | `false`             | Serve song covers without signing in (for Discord statuses).                            |
| `partySongs`     | `SOUNDWAVE_PARTY_SONGS`      | `true`              | Pass a party's songs on to its players: see [A party's songs](#a-partys-songs).         |
| `partyCacheMb`   | `SOUNDWAVE_PARTY_CACHE_MB`   | `4000`              | The most the party song cache holds, MB.                                                |
| `partyCacheDays` | `SOUNDWAVE_PARTY_CACHE_DAYS` | `7`                 | How long a party's song is kept after it was last used.                                 |
| `contentItems`   | `SOUNDWAVE_CONTENT_ITEMS`    | `50`                | How many characters of its own the server may have; `0` for none. See [Characters](#characters-of-the-servers-own). |
| `contentMb`      | `SOUNDWAVE_CONTENT_MB`       | `100`               | The most they may take on the disk in all, MB. |
| (data folder)    | `SOUNDWAVE_DATA`             | `./data`            | Where the database (with the server's signing secret) and its files live. Back this up. |

The modes:

- **public**: anyone with the address can join.
- **password**: joining needs the server's password, or an invite.
- **invite**: joining needs an invite.

## Signing in

There are no passwords. Each installation of the game has one **identity**: a secret kept where the
system keeps secrets (Windows Credential Manager, the macOS keychain, a file only its user reads on
Linux; the browser's storage for the web game). From it the game makes an Ed25519 key of its own for
each server, from the server's permanent id (`GET /info` → `id`), so a server keeps one public key
per player and two servers cannot tell they see the same player.

- **Signing in**: the game asks for a challenge (`POST /auth/challenge` → `{ nonce }`), signs
  `soundwave-sign-in\n<server id>\n<nonce>` with its key, and sends `{ publicKey, nonce, signature }`
  (base64url) to `POST /auth/key`. A challenge lasts two minutes and is used once, refused or not. A
  key with no account here answers 404, and the game offers to join.
- **Joining**: the same proof with a name, and an invite or the server's password as the mode asks,
  to `POST /auth/signup`. One key makes one account.
- **Staying signed in**: the session's refresh token (`POST /auth/refresh`); when it runs out, the
  game signs in with its key again by itself. A player who signs out stays out until they sign in.
- **Backup**: the player saves their identity as a small file locked with a passphrase (Settings →
  Online → Your identity) and brings it back on another device or a new installation. The server
  never sees it.
- **A lost identity**: an admin makes a one-time **recovery link** (Admin → Players → Recovery link,
  `POST /mod/recovery`), good for a week. Opened in the game, it gives the account that game's
  identity (`POST /auth/recover` with the code and a proof) and ends every sign-in the old one had:
  its tokens stop working at once, and a game still online with it is signed out. A banned account
  takes no new identity.
  An admin's own link, when there are several admins, comes from the server's command line (see
  [Command line](#command-line)), never from another admin.

Players rename themselves on the Online tab, under their account (`POST /me/name`, five times a
minute at most); their party sees the new name at once, and the moderation log keeps the old one.

## Command line

For whoever runs the server, on its data folder, beside the running server (no account needed:
having the server's files is the right to use it). In the Docker image:

```bash
docker exec soundwave node apps/server/src/cli.ts admins            # the server's admins
docker exec soundwave node apps/server/src/cli.ts recover <name>    # a one-time recovery link for <name>
```

Outside Docker, run `node apps/server/src/cli.ts …` from the repository with the same `SOUNDWAVE_DATA`
(and `SOUNDWAVE_PUBLIC_URL`, which the link carries) as the server. `recover` is the way back in for
an admin who lost their identity.

## Invite links

An invite is a link to the server's own join page, `https://play.example.com/join?invite=…`, so it
works with nothing hosted anywhere else. The page offers to open the desktop app (it follows
`soundwave://join?…` links), to play in the browser (the web game, with the invite filled in), or to
paste the link into the game by hand. The game takes the whole link wherever it asks for a server's
address, and on its Online tab under **I was invited**. A recovery link (`/join?recover=…`) opens the
same way, and goes under **I've been here before**. The page shows the server's name and description,
and carries its picture and typeface in itself, so a proxy needs to pass on nothing but `/join`.

On an invite-only server every player can make invites (Online tab → **Invite**), each for one
account and a week. The owner and moderators make them in any mode (Admin → **Invites**), for one
person, a group of ten, or with no limit to post for a whole community. An invite lets its holder
past a server password too.

A party's link (**Copy invite** in the party) is the same page with the party's code,
`/join?party=B7KQX&invite=…`: the game joins the party once the player is signed in. Its invite is
made with it where the server wants one, for a full party's 15 friends and a day: on an invite-only
server by any player, on one with a password by the owner and moderators. A public server's has none.

## Leaderboards

A finished song comes with its run, the inputs as they were played. The server plays them into the
game's own judging (it runs `packages/core/src/game/` as it is, so a score is checked by exactly the rules it was
played by) and takes the score only if it comes out exactly the same: there is no tolerance for a
cheat to use. Boards are per song, chart (a hash of its notes), part and difficulty, all time and
this week. Any run on a board can be watched, and players can share runs to the server's replay
list. A game set to share by itself (the default) marks each run it sends with `share`: the server
lists it if it beats what that player shares on that board, in place of the last one listed this way. The owner and moderators remove cheated runs.

## Profiles

A player's look on the stage is a character and up to three colours (`GET` and `PUT /me/profile`, body
`{ avatar: { character, custom, top, bottom, finish } }`, each of them optional but at least one given, `null` for none; `custom` is the id of one of [the server's own characters](#characters-of-the-servers-own) and comes before `character`). Their party sees it at once. The stickers they wear are
kept beside it (`PUT /me/stickers`, body `{ stickers: { lead: [{ spot, key, turn }] } }`, a list per part). The game
sends no finish and no number: the server works those out from its own count each time a look is shown, and
leaves out a sticker that count does not have.

## Characters of the server's own

A server can offer its players characters beside the game's own ([how to make one](../../docs/server-characters.md)).
**Whoever runs the server is responsible for having the rights to them.** Admins add, rename and remove them,
in the game or by the API; everyone signed in may list and download them. Each is stored under `content` in the
data folder: a `.figure` file for each part they play, and a small picture. The id is drawn at random (32 hex
digits), so it is never one of the game's own nor another server's.

Nothing is stored before the server has looked at it (`src/content.ts`): the size of each file, how far it
unpacks, the counts of vertices, triangles, joints, frames and colours, and that every index in it points at something
that is there. A picture has to be a WebP, PNG or JPEG. Files are data and media only and are sent as downloads
that no page may run. After a removal, whoever wore the character is the band's own again, in every party at once.

## Showdown

A party's host can make it a Showdown: scores count as a share of each chart's par, the lowest
players go out after each song, and (with hits on) the overdrive button strikes the player above.
The server decides whom a Strike hits and for how long, and holds each Strike to the charge the
player's chart's phrases can have given them by then (a quarter of the meter each), one every two
seconds at most. Once a Showdown's first song has started, a player who joins (a knocked-out one who
left and came back too) watches until the host starts the set over; a player the host removed
cannot rejoin that party. The host can play the server's Showdown
rotation instead of their own set: the owner and moderators set it on the Admin page (**Showdown
rotation**; `GET` and `POST /showdown/rotation`, body `{ songs }`).

## Shared songs

Off by default. Sharing music with others can infringe copyright, and you answer for what your
server hands out, so turning it on is your decision: set `songSharing` to `songs` for whole songs,
audio included, or `charts` to keep everything but the audio (a player then adds their own copy of
the very same recording, which the game checks). `songMaxMb` limits one song, `quotaMb` what each
player shares in all: everything the server keeps of their songs counts, the audio, its smaller
copies, the charts and the covers. A cover over 4 MB is left out, and a song whose analysis comes to
more than 32 MB is refused (a real one is a few MB). Every song records who shared it and when; players can report a song, and the
uploader, you or a moderator can remove it everywhere at once.

With `publicCovers` on, song covers are served without signing in, so a player's Discord status can
show the cover of the song they play. Only covers, never audio.

The owner and moderators keep the server's own library (Admin → **Server library**), whatever players
may share: songs they add keep their audio and count against no quota. Every song has its own id on
the server (`uid`) and the SHA-256 of the file the server keeps (`hash`). Changing a song's title,
artist, album or cover writes its file anew, so its hash changes, and every game that downloaded it takes the new details over the
next time it signs in: the server is the single point of truth for its songs. **Sync my details** on
that page compares the admin's own library with the server's (the song list says each song's `album`
and the SHA-256 of its cover, `coverHash`) and overwrites what differs, for the songs ticked. A
change to what a song says already is no change: its file and hash stay.

**Duplicates.** The same song shared twice in other files (an MP3 and a FLAC of it) has other
bytes, so another id. The server also compares songs by their loudness from moment to moment (from
their analysis), their length and their names: a song that is the same recording as one already
there is refused with a sentence naming it (the owner and moderators can add it anyway with
`POST /songs?force=1`), and Admin → **Possible duplicates** lists every pair alike enough, the same
recording or probably the same song (another master, or the same name and length), to keep one or
mark them as different.

**Streaming quality.** A whole song can also be kept in two smaller copies for players on a slow
connection (Settings → Online → Streaming quality): `medium` (AAC at 128 kbit/s) and `low`
(64 kbit/s, or 96 where the encoder goes no lower). The server has no audio encoder, so it does not make them: the game of whoever shared
the song, or of the owner or a moderator, makes them in the background (lined up with the song to
the sample, so the notes stay in time) and sends them. Until a song has them, it streams as shared.
They are kept next to the song (`songs/<id>.medium.soundwave`, `<id>.low.soundwave`) and go with it.

## A party's songs

A player can only play a song they have. So, on by default, a party's songs are passed on through the
server: when a player in a party lacks one of the set's songs, the host's game sends it here (unless
the host turned that off in Settings → Online), and the game of every player without it downloads it
by itself. This is separate from shared songs: nothing lists these songs, and only the players of a
party with the song in its set can get it, and only whoever brought it can send it (the host, or
with everyone picking, the player who picked it), at most a set's worth (20 new songs) at once and
20 more an hour. The server checks that the file holds the song its id names.

They are a cache, kept in `party-songs/` in the data folder: a song goes `partyCacheDays` after it
was last used, and the least recently used go first once the cache passes `partyCacheMb`. Turn it off
with `partySongs: false`; players without a song then sit it out. `songMaxMb` limits one song here
too.

## HTTPS

The server speaks plain HTTP. The game connects over plain HTTP only to a server on the player's own
machine or network; anywhere else it needs HTTPS, so sign-ins and invites never travel in the clear. Put the
server behind a proxy that adds HTTPS and passes WebSockets on (`/ws`). With
[Caddy](https://caddyserver.com), which gets certificates by itself, the whole `Caddyfile` is:

```
play.example.com {
	reverse_proxy localhost:7420
}
```

and set `SOUNDWAVE_PUBLIC_URL=https://play.example.com` and `SOUNDWAVE_TRUST_PROXY=1`. Coolify does
both for you. With `trustProxy` the server counts each player by the last `X-Forwarded-For` entry,
the one the proxy in front added; with `trustProxy` set to a number of proxies in a row, that many
entries back from the end (so behind two, the address the outer one saw): so
turn it on only where players reach the server through the proxy alone, never with its port open to
the internet. Rate limits count an IPv6 address by its /64, as one home or server usually has a
whole /64 to pick addresses from. nginx needs the WebSocket headers: see
[the setup guide](../../docs/server-setup.md#b-docker-compose-on-a-vps).

## Moderation

The owner names more admins (role `owner`: each can do all the first one can) and moderators;
admins and moderators sign players out, ban them (for a time or for good); admins also remove
players for good, with their runs,
and read the log of every moderation action, which records who did what to whom, when and why. In
the game this is all on the **Admin** page (`M` on the Online tab): the players list, invites, the
server library, the Showdown rotation, the moderation log and reported songs. The API takes a
signed-in owner's or moderator's access token:

| Request                      | Body                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| `GET /mod/users`             | Every account, with its role, bans and whether it is online             |
| `POST /mod/kick`             | `{ name, reason? }`                                                     |
| `POST /mod/played` (owner)   | `{ name }`: answers `{ runs, seconds }`, what removing them would delete |
| `POST /mod/remove` (owner)   | `{ name, reason?, confirm? }`: deletes the account and its runs         |
| `POST /mod/ban`              | `{ name, hours?, reason? }` (no hours: for good)                        |
| `POST /mod/unban`            | `{ name, reason? }`                                                     |
| `POST /mod/role` (owner)     | `{ name, role: "owner" \| "moderator" \| "player" }`                    |
| `POST /mod/recovery` (owner) | `{ name }`: answers `{ code, link, expires }`, a one-time recovery link |
| `GET /mod/audit`             | The moderation log                                                      |
| `GET /mod/reports`           | Reported songs                                                          |
| `GET /mod/duplicates`        | Songs that may be the same song twice, most alike first                 |
| `POST /mod/duplicates/ok`    | `{ a, b }`: these two differ; the pair is not listed again              |
| `POST /content` (owner) | `{ kind: "character", name, files }`: a new character, files in base64 |
| `POST /content/:id/name` (owner) | `{ name }` |
| `DELETE /content/:id` (owner) | Removes it for everyone |

A kick only signs a player out: they can sign in again. `/mod/remove` deletes the account and
everything with it except songs they shared, and needs `confirm: "DELETE"` for a player with more
than a minute of playing. A ban goes with the account, so ban, not remove, to keep someone out.
The log keeps a removed player's name.

Moderators can only act on players, and admins on anyone but admins. An admin steps down only
themselves (`/mod/role` with their own name), and never as the server's last admin; the last admin's
account cannot be deleted either. Recovery links are for admins to make: for players, for
moderators, and for themselves, but for another admin only when that admin is the only one (else it
comes from the [command line](#command-line)). Making one ends any earlier link for the same account.

## What it keeps

Only what the features need: each account's name, role, when it was made, and the public key of the
player's identity for this server (never a password, and nothing secret); sign-ins as hashes of
their tokens; recovery links as single-use codes; invites; bans; the moderation log; scores with
their runs; shared songs; the server's own characters. Parties live in memory and are gone when the server stops. There is no
telemetry. A player can save everything the server holds about them from the game (**Save my
data**, `GET /me/export`) and delete their account (`DELETE /me`).

## API

Every request but `/health`, `/info`, the join page, the `/auth/…` requests, and public
covers needs a signed-in player's access token (`Authorization: Bearer …`). Bodies and answers are
JSON unless said otherwise. A proof is `{ publicKey, nonce, signature }` (see
[Signing in](#signing-in)).

| Request                                             | What it does                                                                        |
| --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /health`                                       | `{ ok, players, parties, users }` while the server and its database work            |
| `GET /info`                                         | The server's name, description, join mode, protocol version, players online, its id |
| `GET /join?invite=…`, `?party=…`, `?recover=…`      | The page an invite or recovery link opens (HTML)                                    |
| `POST /auth/challenge`                              | A challenge to sign: `{ nonce }`, good for two minutes and one try                  |
| `POST /auth/key`                                    | Sign in with a proof (404: that key has no account here)                            |
| `POST /auth/signup`                                 | Join: a proof and `{ name, invite?, serverPassword? }`                              |
| `POST /auth/recover`                                | A recovery link used: a proof and `{ code }`; the account takes that key            |
| `POST /auth/refresh`                                | Trade a refresh token (single-use) for new tokens                                   |
| `POST /me/name`                                     | Rename yourself: `{ name }`                                                         |
| `GET /me`, `DELETE /me`                             | The signed-in account; delete it and everything with it                             |
| `GET /me/export`                                    | Everything held about the player: a zip with a README (`application/zip`)           |
| `GET /me/profile`, `PUT /me/profile`                | The player's avatar: `{ avatar: { character?, custom?, top?, bottom?, finish? } \| null }`    |
| `PUT /me/stickers`                                  | The stickers they wear: `{ stickers }`, per part (`GET /me/profile` has them too)   |
| `GET /content` | The server's own characters: `{ items, most, used, room }` |
| `GET /content/:id/:file` | One of a character's files: `vocals`, `lead`, `bass`, `drums` or `picture` |
| `GET /presence`                                     | Who is online and what they are doing                                               |
| `POST /invites`                                     | Make an invite link: `{ uses?, hours? }`                                            |
| `POST /party/invite`                                | What a link to your party carries: `{ party, invite }` (`invite` may be null)       |
| `POST /scores`                                      | A finished run, judged again before it is taken; `share` lists it if it is the best |
| `GET /stickers`                                     | What the server has counted of your songs, for your stickers                        |
| `GET /boards/top`                                   | The week's top players                                                              |
| `GET /boards/:songId`                               | The charts of a song that have boards                                               |
| `GET /boards/:songId/:chartId/:part/:difficulty`    | A board (`?week=1` for this week's)                                                 |
| `GET /scores/:id/run`                               | A run on a board, to watch it                                                       |
| `POST /scores/:id/share`                            | Share your run to the replay list, or not: `{ shared }`                             |
| `DELETE /scores/:id?reason=…`                       | Remove a cheated run (owner and moderators)                                         |
| `GET /replays?song=…`                               | The replays players shared                                                          |
| `GET /showdown/rotation`, `POST /showdown/rotation` | The Showdown rotation; set it (owner and moderators): `{ songs }`                   |
| `GET /songs?q=…`, `POST /songs`                     | Shared songs; share one (the `.soundwave` file as the body)                         |
| `POST /songs/:id/edit`                              | Change a song (owner, moderators): `{ title, artist, album }`; copies follow        |
| `PUT /songs/:id/cover`                              | Its cover, a picture of at most 4 MB as the body; an empty body takes it away       |
| `GET /songs/:id/file`, `GET /songs/:id/charts`      | A shared song's file (`?quality=medium\|low` for a smaller copy), or its charts     |
| `PUT /songs/:id/copies/:quality`                    | Send a smaller copy for streaming (its sharer, the owner, moderators)               |
| `POST /songs/:id/report`, `DELETE /songs/:id`       | Report a song; remove it (its uploader, the owner, moderators)                      |
| `GET /covers/:songId.jpg`                           | A shared song's cover (public with `publicCovers`)                                  |
| `PUT /party/songs/:id`, `GET /party/songs/:id`      | Send one of your party's songs to the server; get it (party players only)           |
| `GET /mod/…`, `POST /mod/…`                         | Moderation, see above                                                               |
| `/ws`                                               | The WebSocket: parties and Showdown (see Protocol)                                  |

## Protocol

The messages are in [packages/core/src/net/protocol.ts](../../packages/core/src/net/protocol.ts), shared with the game. A game and a
server with different `PROTOCOL_VERSION`s refuse each other with a sentence saying which one to update.

A connection's first message is its `hello`, at most 4 KB, within ten seconds; anything else before
it closes the connection. One address may hold 40 connections. Each connection sends at most 60
messages a second on average, and of those that change something for others (everything but
`progress` and `ping`) 5 a second; the rest of those are dropped.

**Heartbeat and reconnecting.** Every 5 seconds the server pings each connection (a WebSocket ping,
which browsers answer by themselves) and cuts one that nothing came over for two checks in a row; the
game does the same with `ping` and `pong`. A player whose connection went shows as not `connected` and
keeps their place for 30 seconds, or during a song until it is over and 30 seconds more. The results
do not wait for a player gone that long once everyone else is done; in Versus their score still goes
into them when it comes. When the host's place runs out, the connected player who joined first hosts
the party from then on; it ends only with nobody left in it, or when its host leaves on purpose. A game's `hello` says the last `start` it got (`started`): one that comes
back in the middle of a song it knows nothing of is sent the `start` again.

**Live updates.** Every game online hears, over its WebSocket, what changed on the server: a
`changed` message names the topics (`songs`, `rotation`, `replays`, `boards`, `presence`, and for the
owner and moderators `users`, `log` and `reports`), gathered over a quarter of a second, and the game
fetches just those again. A player whose role an admin changed gets `you` with their account. Only
the names of what changed are sent, never the data.
