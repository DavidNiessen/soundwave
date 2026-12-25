# Playing together

Playing with friends on a self-hosted Soundwave server: joining, your identity, parties, Showdown, leaderboards, and Join from Discord in the desktop app. Running a server of your own is in [docs/server-setup.md](server-setup.md).

![A Showdown about to start: six players, each with their own character, part and difficulty](images/showdown.webp)

## On a server

The **Online** tab of the main menu plays with friends on a Soundwave server. Anyone can run one ([docs/server-setup.md](server-setup.md)); every server is self-hosted by someone, and none is run by the project. Signed out, it has three doors: **I was invited** takes the invite you were sent (an invite link also opens the game by itself, in the app or the browser), **I know the address** takes the server's address, and **I've been here before** brings you back. Then the game asks for the name you want there and, only if the server wants one, its password. You need no password of your own. Your game has an **identity**, a key it keeps on your device (Windows Credential Manager or the macOS keychain in the app, the browser's storage in the web game), and signs you in with it, on every server, from then on. Each server sees a key of its own, made for the address you reach it by, so servers cannot tell they see the same player and no server can sign in as you anywhere else. The last four servers you were on stand behind **I've been here before**, so going back to one takes a press. Keep to one address for a server: reached by another one (its IP instead of its name, say), it sees a new player. Signing out holds it back until you sign in again.

Back your identity up when the game asks (or any time in Settings → Online → **Back up my sign-in**): a small file locked with a passphrase you pick. Keep both apart from this device. **I've been here before** → **Open my backup file** on the signed-out Online tab (or **Use a backup** in Settings → Online) on another device or a new installation, and every server signs you in again. Lost it with no backup? An admin of the server can send you a **recovery link**: open it in your game (or paste it under **I've been here before**) and the account takes that game's identity. Rename yourself on a server under your account on the Online tab.

Signed in, the Online tab is your place on the server: start a party (`C`) or join one with its code (like `B7KQX`, `J`), the leaderboards (`G`), your look on stage (`V`, which opens the You tab), invites, and for the server's owner and moderators the **Admin** page (`M`). Your character stands beside it under your nametag.

**Copy invite** (`I`) in a party copies a link that brings a friend all the way in: it opens the game, in the app or the browser, asks a friend who is new to the server for a name, and joins your party, with no code to type. (A server with a password still asks for it, unless an admin or moderator copied the link.) It can also be pasted into the Online tab, under **I was invited** or in the code field. On an invite-only server the link lets friends make an account for a day, so send it to people you want there. **Invite** (`F`) on the Online tab makes a link to the server, which leads into your party too while you are in one.

A party picks a mode:

- **Versus**: everyone plays the same set at the same moment, each on their own part and difficulty, with a live board beside the highway and the set's standings at the end.
- **Showdown**: scores count as a share of each chart's par, the lowest players go out after each song (four players or fewer all stay in until the last one), and the overdrive button **strikes** the player above you as it starts your own overdrive (their highway fogs and their multiplier is halved for a while). The last one standing wins. It plays on a ring of podiums, one per player in their look.

Songs are matched by their audio. A song a player lacks reaches them by itself through the server, and the server's own library shows in everyone's music library, to stream or download. A streamed song goes into your setlist the moment you press it and comes in the background (a ring shows how far), starts coming as soon as you rest on it, and is kept on your device for a while, so it plays at once next time; it is never added to your library. On a slow connection, Settings → Online → Streaming quality streams smaller copies. Everything online stays live: a song shared, a score posted, a player online or a role given shows on every screen at once. When the host starts a song, every player gets the host's chart for their part, and the song starts at the same moment for all: each game measures its clock against the server's. Your hits are judged on your own machine, so the connection's delay never touches your timing; only scores travel.

When you are through a song before the others, you see their scores come in until the results are made. A party's song is played live with everyone, so it never pauses: the pause menu opens over it while it plays on. The game and the server check on each other every few seconds, so a connection that dies without a word is noticed within about 15 seconds. The game then gets it back in the background while you play on, with a note over the song, and the others see you as **reconnecting** on the board. Your place is kept until the song is over and for 30 seconds after (30 seconds in the lobby), and a score you finish meanwhile is sent once you are back. A host who is gone longer than that hands the party to the player who has been in it longest; a host who leaves on purpose ends it. If you closed the game in the middle of a song, open it again: it offers to take you back into the song where it is by then.

While you are signed in, every song you finish goes to the server's leaderboards with its run, and the server judges the run again before it takes the score (Settings → Online can switch this off). **Leaderboards** shows the board of each of your songs and of every song on the server, for any part and difficulty, with **Watch** on every run. Your best run on each chart is shared to the server's list of replays by itself, in place of the one before it (Settings → Online → **Share my best runs** switches this off); any other run of yours can be shared, or taken back, from its board.

In the desktop app, Discord friends can join your party from your status, from an invite you post in a chat, or by asking to join (see [Discord status and Join from Discord](#discord-status-and-join-from-discord)).

## Stickers

The stickers you earn ([Your stickers](playing.md#you-your-stickers-and-your-stats)) are counted twice: by your game, from its own history, and by the server you are signed in to, from the runs you send it. Your game's history lies on your computer and could be edited, so the server never takes its word: it counts only runs it has judged again, by its own clock. Some it judges true and still does not count: a run that was sent before (also one with every press shifted a little, also another player's), one that came sooner than its song could have been played, one hit more evenly than a person can, and songs under 30 seconds or 20 notes. A picked-up sticker says whether the server has checked it.

Three of the secret stickers take other players, so only a server can give them. Songs you play signed out, offline or with **Post my scores** switched off count on your device alone. What no server can tell is a program that plays as unevenly, and takes as long, as a person would; a moderator who removes a run takes it out of the player's stickers too.

The stickers you wear are seen by your party. Your game only tells the server which sticker is where; whether you have it, and in which finish, the server says from its own count. One it has not counted is seen by you alone.

## Characters from the server

An admin can add characters to a server that the game itself does not have. Everyone signed in there can play as them (the **You** tab, under the server's name) and sees them on stage. A character that is removed, or cannot be loaded, is replaced by the band's own member at that part. Settings → Online → **The server's own characters** switches them off for you. [How to make and add one](server-characters.md).

## Running a server

A server is one small Node program with everything in one folder: on Coolify, with Docker Compose behind HTTPS, or on your own PC for your own network. **[docs/server-setup.md](server-setup.md)** walks through it step by step: installing it, becoming its admin with the set-up code it prints, getting back in if you lose your identity, inviting friends, its settings, updates, backups and troubleshooting. [apps/server/README.md](../apps/server/README.md) is the reference for every setting and the API.

## Discord status and Join from Discord

The desktop app shows what the player is doing on their Discord profile, and lets Discord friends join their party, for a
Discord application the build names. Without one both are off.

1. Make an application at [discord.com/developers/applications](https://discord.com/developers/applications) and copy
   its Application ID. Nothing else needs setting up there: the pictures come by address.
2. Give the build the id as `SOUNDWAVE_DISCORD_CLIENT_ID`: for the release workflows a repository variable (Settings →
   Secrets and variables → Actions → Variables), for a development build an environment variable where it starts
   (`$env:SOUNDWAVE_DISCORD_CLIENT_ID = "…"; pnpm tauri dev`).
3. In the game: the Discord status on (Settings → Online) and **Let Discord friends join** on (in the party's lobby, or
   **Let friends join my party** under Settings → Online). While the party is not **Private** (`T` in its lobby), your
   profile then carries it:
   - a **Join** button on your status, greyed out once the party is full;
   - **Invite to play Soundwave** in the chat box's **+**, which posts an invite card with Join;
   - **Ask to Join**, which shows a card in your game to let the friend in or not.

A friend who joins needs the desktop app, started once (it registers the `discord-<id>` link Discord opens to start it; on
macOS the game has to be running already), a build with the same application id, and an account on the party's server, or a
way to make one there. A game that is already running takes the join itself rather than opening a second window. To run two
development builds side by side on one computer, start the second with `SOUNDWAVE_SECOND_INSTANCE=1`.
