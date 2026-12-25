---
name: Soundwave
description: A rhythm game that charts your own music; its menus are the posters of tonight's headliner.
colors:
  night: '#0c0a11'
  deep: '#1d1a25'
  panel: '#16131d'
  pane: '#1a1822'
  raised: '#26232f'
  raised-hi: '#34303f'
  row: '#1d1a25'
  row-hi: '#2b2736'
  well: '#0f0d14'
  line: 'rgb(255 255 255 / 0.13)'
  ink: '#ffffff'
  ink-2: '#c9c4d6'
  ink-3: '#958ea8'
  act: '#6b3ff2'
  act-hi: '#7b4dff'
  act-off: '#2f2745'
  act-text: '#ab90ff'
  focus: '#b9a3ff'
  lit: '#ffffff'
  lit-ink: '#0b0a0f'
  light-ink-2: '#514c5e'
  light-ink-3: '#6a6478'
  pale-violet: '#e9e4f5'
  gold: '#ffd23d'
  star: '#ab90ff'
  danger: '#ff5a72'
  danger-2: '#ff8597'
  danger-pale: '#fbe4e8'
  danger-pale-ink: '#c22a45'
  ok: '#62e89a'
  lane-0: '#3ddc5a'
  lane-1: '#ff3b4e'
  lane-2: '#ffd23d'
  lane-3: '#3a8bff'
  lane-4: '#ff8a1f'
  overdrive: '#bfe6ff'
  overdrive-card: '#2f7bff'
  showdown-1: '#3d6bff'
  showdown-2: '#8a4dff'
  showdown-3: '#c04dff'
typography:
  poster-title:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: 'clamp(2.9rem, min(6.5vw, 12vh), 7.5rem)'
    fontWeight: 700
    lineHeight: 0.82
    letterSpacing: '-0.045em'
  podium-title:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: 'clamp(2.6rem, 6.4vw, 6.4rem)'
    fontWeight: 700
    lineHeight: 0.9
    letterSpacing: '-0.045em'
  score:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: 'clamp(3.6rem, 12.4vw, 11.6rem)'
    fontWeight: 700
    lineHeight: 0.84
    letterSpacing: '-0.05em'
    fontFeature: "'tnum'"
  door-title:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: 'clamp(1.7rem, 3.7vw, 3.9rem)'
    fontWeight: 700
    lineHeight: 0.9
    letterSpacing: '-0.04em'
  display:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: 'clamp(1.7rem, 3.4vw, 3rem)'
    fontWeight: 700
    lineHeight: 1
    letterSpacing: '-0.02em'
  page-title:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: 'clamp(1.6rem, 2.5vw, 2.25rem)'
    fontWeight: 700
    lineHeight: 1
    letterSpacing: '-0.02em'
  wordmark:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1.25rem'
    fontWeight: 700
    lineHeight: 1
    letterSpacing: '0'
  button-big:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1.4rem'
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: '-0.02em'
  button:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1.06rem'
    fontWeight: 600
    lineHeight: 1.15
  tab:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1rem'
    fontWeight: 700
  item-title:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1.05rem'
    fontWeight: 700
    lineHeight: 1.2
  body:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1rem'
    fontWeight: 500
    lineHeight: 1.35
  hint:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '1rem'
    fontWeight: 500
    lineHeight: 1.45
  label:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '0.95rem'
    fontWeight: 700
    letterSpacing: '0.07em'
  pill:
    fontFamily: "'Bai Jamjuree', system-ui, sans-serif"
    fontSize: '0.85rem'
    fontWeight: 700
    letterSpacing: '0.04em'
rounded:
  s: '0.35rem'
  m: '0.6rem'
  button-big: '0.75rem'
  l: '0.95rem'
  notice: '1rem'
  hud: '1.25rem'
  pane: '1.4rem'
  card: '1.5rem'
  round: '50%'
spacing:
  pane-gap: '0.75rem'
  pane-pad: '1.4rem'
  card-pad: '1.75rem'
  gutter: 'clamp(0.9rem, 2.8vw, 3.2rem)'
  page-max: '124rem'
  target: '2.75rem'
  target-touch: '3rem'
  bar: '4.1rem'
  bar-touch: '4.5rem'
  hud-edge: '1.5rem'
components:
  button:
    backgroundColor: '{colors.deep}'
    textColor: '{colors.ink}'
    typography: '{typography.button}'
    rounded: '{rounded.m}'
    padding: '0.4rem 0.9rem'
    height: '{spacing.target}'
  button-hover:
    backgroundColor: '{colors.raised-hi}'
    textColor: '{colors.ink}'
  button-disabled:
    backgroundColor: 'rgb(255 255 255 / 0.04)'
    textColor: 'rgb(148 141 166 / 0.75)'
  button-primary:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
  button-primary-hover:
    backgroundColor: '{colors.act-hi}'
    textColor: '{colors.ink}'
  button-primary-disabled:
    backgroundColor: '{colors.act-off}'
    textColor: '#a79fc0'
  button-big:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
    typography: '{typography.button-big}'
    rounded: '{rounded.button-big}'
    padding: '0.4rem 1rem'
    height: '3.75rem'
  button-small:
    backgroundColor: '{colors.deep}'
    textColor: '{colors.ink}'
    padding: '0.3rem 0.95rem'
    height: '2.4rem'
  button-quiet:
    backgroundColor: 'transparent'
    textColor: '{colors.ink-2}'
  button-on-card:
    backgroundColor: '{colors.pale-violet}'
    textColor: '{colors.lit-ink}'
  button-danger-on-card:
    backgroundColor: '{colors.danger-pale}'
    textColor: '{colors.danger-pale-ink}'
  icon-button:
    backgroundColor: 'transparent'
    textColor: '{colors.ink-2}'
    rounded: '{rounded.round}'
    size: '{spacing.target}'
  hold-button:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
    rounded: '{rounded.m}'
    height: '4.6rem'
  hold-button-fill:
    backgroundColor: '{colors.lit}'
  keycap-hint:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
    rounded: '0.35em'
    padding: '0 0.4em'
    height: '1.6em'
  keycap:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.ink}'
    rounded: '{rounded.s}'
    padding: '0 0.8rem'
    height: '{spacing.target}'
    width: '3rem'
  keycap-listening:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
  tab-row:
    backgroundColor: '{colors.well}'
    rounded: '0.9rem'
    padding: '0.3rem'
  tab:
    backgroundColor: 'transparent'
    textColor: '{colors.ink-2}'
    typography: '{typography.tab}'
    rounded: '{rounded.m}'
    padding: '0 0.85rem'
    height: '{spacing.target}'
  tab-selected:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
  segments:
    backgroundColor: '{colors.raised}'
    rounded: '0.9rem'
    padding: '0.25rem'
  segment-chosen:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
    rounded: '0.7rem'
  poster:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
    rounded: '{rounded.l}'
  poster-lit:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
    rounded: '{rounded.l}'
  song-card:
    backgroundColor: '#e4dff0'
    textColor: '{colors.lit-ink}'
    rounded: '{rounded.l}'
    padding: '0.35rem 0.35rem 0.6rem'
  accuracy-hexagon:
    backgroundColor: '{colors.lit-ink}'
    textColor: '{colors.ink}'
    width: '2.9rem'
    height: '3.2rem'
  pane:
    backgroundColor: '{colors.pane}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pane}'
    padding: '{spacing.pane-pad}'
  pane-light:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
    rounded: '{rounded.pane}'
    padding: '{spacing.pane-pad}'
  card:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
    rounded: '{rounded.card}'
    padding: '{spacing.card-pad}'
    width: '30rem'
  setting:
    backgroundColor: 'rgb(255 255 255 / 0.055)'
    textColor: '{colors.ink}'
    rounded: '0.75rem'
    height: '4.3rem'
  switch:
    backgroundColor: '#8f889f'
    rounded: '1.05rem'
    width: '3.6rem'
    height: '2.1rem'
  pill:
    backgroundColor: 'rgb(201 196 214 / 0.16)'
    textColor: '{colors.ink-2}'
    typography: '{typography.pill}'
    rounded: '{rounded.s}'
    padding: '0.2rem 0.6rem'
  notification:
    backgroundColor: '{colors.lit-ink}'
    textColor: '{colors.ink}'
    rounded: '{rounded.notice}'
    height: '4rem'
  hud-card:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
    rounded: '{rounded.hud}'
  hud-score:
    backgroundColor: '{colors.act}'
    textColor: '{colors.ink}'
  hud-lane-key:
    backgroundColor: '{colors.lit}'
    textColor: '{colors.lit-ink}'
    rounded: '0.56rem'
    height: '2.1rem'
---

# Design System: Soundwave

The look is called **Headliner**. The values above are the ones in `apps/web/src/ui/styles.css`, whose tokens stand at the top of that file; where the two differ, the stylesheet is right and this page is to be corrected.

## Overview

**Creative North Star: "Tonight's Headliner"**

The menus are the posters for tonight's show. The ground is a matte near-black, with light falling on it in soft blocks, and the band stands on it in pale cards: cut-out figures of the same musicians who play on the stage, drawn as comic figures (two flat tones, halftone dots where they meet, an ink line round everything), over a corner of halftone dots and the grooves of a record. One card is lit violet, the one the player is on, and its record turns. The words are large, tight and upper case, as on a printed bill. Songs bring the colour: a song's card, its page, its results and its place in a party all take the colours of its cover.

Surfaces are flat. There is no glass, no lip or shadow under a button and no glow; depth comes from the light on the art and from things lying over each other. The live 3D stage shows only where the screen is about it (the Stage tab, Online and parties) and rests while it is covered (`useStageCovered`).

The interface is built for four inputs and shows the one in use. The root element carries `data-input` (mouse, keyboard, pad or touch), set from the last input the player used, and the interface changes with it: keycaps or controller symbols as hints, hover or the travelling ring, larger targets under a finger. During play the menus step back: the HUD is a few white cards around the highway, and nothing in it moves for decoration.

**Key Characteristics:**

- Matte near-black ground, pale posters with the band on them, one of a group lit violet.
- Four light roles that never trade places: violet acts, pale violet is the focus ring, white with dark ink is the selection and the keycap, gold is earned.
- Colour comes from covers and lanes. Lane colours are data, not decoration.
- One family, upright: large, bold and upper case for titles and numbers, medium and in its own case for sentences.
- Small flat buttons with their key after the words; at most one large violet one, the step forward.
- Every function is reachable by keyboard, controller and touch, every interaction has a sound, and on a controller a pulse. `data-motion='reduced'` keeps state changes and drops travel.

## Colors

### Ground and surfaces

- **Night** (night): the page under every menu.
- **Deep** (deep): the resting fill of a button, the back button, the ground of a cover while its art loads.
- **Panel** (panel) and **Pane** (pane): the matte sheets screens are laid out in. A **light pane** is white with dark ink, for the pane the player reads or works in.
- **Raised** (raised) and **Raised Light** (raised-hi): troughs of choices and key caps; a button under the pointer.
- **Row** (row) and **Lit Row** (row-hi): rows at rest and under focus or the pointer.
- **Well** (well): recessed places: search on the dark, the trough of the tabs.
- **Hairline** (line): 1px dividers inside a sheet.
- **Ink**, **Ink 2**, **Ink 3** (ink, ink-2, ink-3): primary, secondary and tertiary text on the dark. On white they are Lit Ink, light-ink-2 and light-ink-3: a white surface sets the tokens again for what stands on it, so a control never needs to know which it is on.

### The four lights

- **Violet acts** (act; act-hi under the pointer; act-off when it cannot be pressed): the one step forward on a screen, the chosen one of a row of choices, the lit poster, and whatever is sounding or listening right now (a playing or recording button, a key binding waiting for a press). As text or a line on the dark it is **Violet Text** (act-text). It is also the player: their row on a board, their seat, their card.
- **Pale violet is focus** (focus): the 3px ring that travels between controls. It marks nothing else, except songs picked for a menu that acts on several at once.
- **White selects** (lit with lit-ink): the sheet behind the open tab and the chosen difficulty, and the keycaps, so that a key reads as a printed cap.
- **Gold is earned** (gold): gold stars (the tier beyond five: a score 13% over the song's par, where par is a flawless run without overdrive; a chart with little overdrive to give asks for less, down to par itself), full combos, a first place, the winner of a Showdown. Ordinary stars are **Star Violet** (star). On the highway gold is also the full streak: once it holds the top multiplier the rails and the deck's front lip turn a light, glowing gold (#ffd66b lit toward white) with sparks of gold light (#ffb52e) rising along both rails.

### Signals

- **Red** (danger, danger-2; pale on a white card: danger-pale with danger-pale-ink): what failed, and the button that deletes.
- **Green** (ok): what is done or connected. **Amber** (#ffc98a): what the player can act on.

### Song colours

A song's card takes two colours from its cover (`useTint`: `--t1`, `--t2`), read once it comes near the screen, as a gradient from the darker at the top to the lighter, always light enough for dark ink. The song's page, the results and the next song of a Showdown stand on the same two. A song without art gets a cover of flat shapes like cut paper (`apps/web/src/ui/coverArt.ts`): one of 14 motifs in one of 8 colour sets, placed and mirrored by the title, so a song always has the same one. No letters: the title is already beside it.

### Lane colours (data)

- **Green, Red, Yellow, Blue, Orange** (lane-0 to lane-4): the five note lanes left to right: tiles, strike targets, the light of a played lane, the underline of a bound key, and difficulty pips (Easy green, Medium yellow, Hard orange, Expert red).
- **Other sets** (`LANE_COLOURS` in `apps/web/src/render/tilePalette.ts`; Settings → Playing): five colours for players who mix up red and green, and five for blue and yellow, chosen to stay apart in lightness as well as hue. App sets them as `--lane-0` to `--lane-4`, so read lane colours from there and never write one out.
- **Lane shapes** (off by default): a white shape with a dark edge in the middle of a tile and its target, one per lane left to right: dot, triangle, square, cross, diamond.
- **Overdrive** (overdrive; its card in the HUD: overdrive-card): the deck's rails and tiles turn light blue while it lasts.
- **Showdown Blue to Violet** (showdown-1 to showdown-3): a Showdown player's pill over the stage, one gradient that reads over any stage without taking a light role. The host's crown and the owner's role are neutral marks, not gold: they are not earned.

### Named Rules

**The One Step Rule.** A screen or dialog has at most one large violet button at rest, and it is the step forward. The others are dark (or pale violet on a white card).

**The One Lit Rule.** One card in a group is lit violet: the one under focus or the pointer, or the chosen part.

**The Lanes Are Data Rule.** A lane colour always means a lane or a difficulty. Never use one as an accent or a stripe.

**The Gold Rule.** Gold is only ever something the player earned.

## Typography

**Font:** Bai Jamjuree (`packages/brand/fonts/bai-jamjuree`, self-hosted) at 500, 600 and 700, with system-ui behind it. Always upright.

**Character:** a printed bill. Titles and numbers are 700, upper case and set tight, tighter the larger they are (-0.02em for a page's title, -0.045em on a poster), with a line height under 1. Sentences are 500 or 600, in their own case.

### Hierarchy

- **Poster title:** what a party's screen is about ("Round 3", "You win") and the podium's words. The screen's largest type, sized by the window's width and height both.
- **Score:** the result, tabular, counting up until any press.
- **Door title and line:** joining a server. What is typed is as large as the door has room for, and gets smaller as it gets longer.
- **Display:** the title of a card that asks, and of a song. A song's title is made smaller until it fits (`FitTitle`), and loses what its artist or a bracket adds first (`posterTitle`).
- **Page title:** one per screen, in its head beside Back. The main menu has the wordmark there instead: a violet ring and the name, set in type. The name is a working title; no layout depends on it.
- **Big button:** 1.4rem, 700, upper case. Other buttons are 1.06rem, 600, in their own case.
- **Tab:** 700, upper case.
- **Item title:** a song or a setting, on one line with an ellipsis. On a song card it is upper case.
- **Body and hint:** artists, explanations, errors; at most 62 characters to a line.
- **Label and pill:** 0.95rem and 0.85rem, upper case and spaced. The smallest text in the interface, with the keycaps (0.8rem).

Numbers that change (scores, times, counts, values) use tabular figures.

### Named Rules

**The Two Voices Rule.** A title or a number is bold, tight and upper case. Anything read as a sentence is medium and in its own case. Never set a sentence in the large voice.

**The Root Scale Rule.** The root size is `clamp(16px, 0.62vw + 7px, 26px)` multiplied by the player's interface-size setting (`--ui-scale`). Sizes are in rem, so the interface grows with the window and with the player's choice. Type that fills a poster is sized by its container (`cqw`, `cqh`).

## Layout

A screen is a page: a column capped at 124rem, a gutter of clamp(0.9rem, 2.8vw, 3.2rem) plus the device's safe areas, a head, and a body that fills the page down to the hints and scrolls inside itself.

**Heads** (`PageHead`): Back and its key, the screen's name, and at the far end what can be done from it. The main menu's head has the wordmark, the six tabs (Play, Online, You, Edit, Stage, Replays) and the tab's own button beside Settings.

**Panes** (`.panes`, `.pane`, `.pane.light`): most screens are a few sheets side by side, 0.75rem apart.

**Actions.** What a screen or dialog can do is given to `useActions`, which binds the key and the controller button. An action stands as a button where it belongs on the screen with its key after its words (`bar: false`), or in the **action bar** along the foot (4.1rem, 4.5rem by touch). A dialog's actions replace its screen's while it is open. During a song there is no bar.

### Screens

- **Play:** a wall of posters (`HomeScreen.tsx`). The player's setlist is the large one, with the pair on it and how many songs it holds; the suggested sets are smaller, a shuffled one as a hand of song cards. With no songs yet the whole tab is one bright scene that says how to add music.
- **Music library:** search, sort and Add songs in the head; the songs as a grid of cards; the setlist at the right with its four slots and Ready up under them. Songs on the server the player is on stand in the same grid with a cloud.
- **A song's page:** headed by its sleeve on the song's colours; its record slides out and turns while the preview plays. The best score of every part and difficulty, then what can be done with the song.
- **Adding songs** (`AddSongs.tsx`): the song being listened to on a violet poster, with what the game is doing and how long it takes; each picked file is a row beside it. Nothing has to be waited for: a song that finishes after the page was closed says so in a notification.
- **Songs being analyzed** (`AnalysisProgress.tsx`): while there are any, a button stands beside the logo on the main menu and in the library's head, with how many are under way and their progress along its foot. It opens a page with a row for every song: what the game is doing with it and how far it is, then the ones waiting. A row opens the song's page.
- **Ready up** ("Who are you playing?"): the four band members as posters, each with its notes and best accuracy, the chosen one lit. Under them the difficulties, and the button that is held to start. A part the song hardly has stays in its place, says why, and cannot be chosen. Between the difficulties and the start stands the game mode (Standard, or No Miss and Speed Up, alone or together), white while it is not Standard; it opens a drawer from the bottom with each mode as a poster, its rule drawn in notes. A press on No Miss or Speed Up switches it on or off, a press on Standard clears them, and the drawer stays open until it is closed; what is on is lit and has a check mark.
- **Results:** a bright ground in the song's colours beside the band member who played it: title, score, stars, then the counts between two rules, and under them the timing of the presses and the song section by section, drawn in the ground's own ink with the worst section outlined. The next song and the way on are at the foot and stay in view; what is above scrolls where a window is short. After a set its cards turn over one by one.
- **Settings:** open on a start page: the four settings changed most, as cards that work right there, over a poster for each of the six groups (Playing, Controls, Sound, Picture, Online, Library and updates), each with a line of what is in it and a chip that says how it stands. A group's page has its poster at the left with Restore defaults for that page, and its settings at the right under plain headings. What few players change is folded into one row that says how many there are.
- **Stage:** the stage is the picture and the controls stand beside it.
- **You:** the player stands in the middle of a dark violet room, playing, with a black label at each thing that can be changed (who they are, top, instrument, bottom), a close-up of it as it is now, and a line from it to the figure. A label opens where it is into a pale violet card with everything about that thing, its colour and the stickers on it, and the player steps aside for it; the labels on the other side stay, to go straight to them. Every choice is on the figure at once and there is no Save. A card opens on the stickers for its first place, with the camera up to it: one press opens, one more sticks. Changing the part walks them on with the next instrument as the last walks off, "Surprise me" turns them once around. On a phone the card lies at the foot, under the figure. The stickers and the stats are sheets from the side.
- **Boards:** a leaderboard lies on its song's ground, each run a white card with its place in a square, the player's own in violet with Share on it.
- **Exporting a video** (`ExportVideo.tsx`): a large real frame of the replay, the song as a line to cut a clip from, and what is in the video. The button that exports says how large it is and how long it takes, and fills while it is made.
- **Nothing here yet** is a poster too (`EmptyPoster`): what will stand here, and the button that starts it.

### Playing together

- **Joining a server** (`WayIn.tsx`): three doors from edge to edge, violet, white and near-black, each with a band member: I was invited, I know the address, I've been here before (the servers the player has been on, a backup file, a recovery link). The open door takes the room and asks one thing at a time in the middle, on a line and in no box: the address, the name, then the password or invite only if the server wants one. What was read stands under the line, and a button is never dead: pressed too early, it says what is missing. The Online tab signed out and the Play together screen are the same scene, so the next question comes where the last one was.
- **The page an invite link opens** (`apps/server/src/joinPage.ts`): the same scene in a browser, before there is a game. The server's name is as large as the page has room for on the near-black, with one violet button that opens the app, and the door stands beside it: violet with the pair for an invite, white with the bass player for an account that comes back, dark and grey for a link that has run out. Nothing on it runs; its picture and typeface are in the page.
- **The room:** every player has a seat, a poster with their character in the colours of their look, lit when they are ready. Someone who joins drops into their seat and the others make room.
- **The Showdown lobby** is a fight poster: the player on a large lit card with their part and difficulty on it, everyone else on a pale card with a printed foot that says whether they are ready, and under them the songs (each with what it decides: "2 go out", "One wins"), the rules and ready up. The countdown takes the title's place.
- **The Versus lobby** is about its songs: tall panels of their covers across the page, the next one wide with its title large on white and, with everyone picking, the player who picked it standing on it. A played one is grey and says who took it. More than eight go in two rows beside the next one. Under them are the player's lit card, the others as rows that turn white when they are ready, and ready up; the line beside the title says who leads and by how much.
- **Between a Showdown's songs** (`ShowdownBetween.tsx`): everyone stands on a poster in order; then the cut lands, and whoever is out turns grey and tilts. Those cards drop off the screen, the rest close up into a row, and the next song takes the room on its cover's colours; the button that starts it fills as the countdown runs. It ends with the winner on a large gold poster.
- **A Versus result** is a podium on the song's ground: third place rises first and the winner last, each carrying their player, and any press skips to the end.
- **A Strike** is a bolt across the page (`strikeBolt.ts`), from who struck to whom it hits, and the one hit shakes as it lands.

### Responsive

At 900px wide panes stand one over the other and the page scrolls through them; the setlist becomes a dock at the foot; the doors stack. At 640px buttons lose what is not needed and dialogs rise from the foot of the screen. A low window (under about 760px, and again under 560px, a phone on its side) tightens its heads and leaves out pictures before it leaves out words: what is asked or chosen stays in view.

**Input variants.** Touch raises the target size from 2.75rem to 3rem; no hint and no ring is shown. Hover styles apply only when `data-input` is mouse. The ring follows focus with the keyboard or a controller and the pointer with a mouse. On a controller the pointer is hidden until the mouse moves.

**On-screen keyboard.** Pressing a text field with a controller opens a panel of keys along the foot of the screen while the screen behind stays in view, so a search narrows as it is typed. Each shortcut's controller symbol is drawn on its key.

## Elevation & Depth

Depth is light and overlap. A poster has soft blocks of light on it (`--light`), a corner of halftone dots and grooves behind its figure; figures and cards run over the edges of what they stand on. Sheets are told apart by their fill alone.

- **Nothing has a shadow at rest**, and a button has no lip.
- **A card that asks** lies over the screen dimmed to 55% and blurred by 14px: the one blur in the interface. A side sheet dims to 74% without one.
- **A bound key** carries its lane's colour as a bar along its foot.
- **Gameplay may glow:** a full streak, overdrive and a played lane give off light on the highway.

## Shapes

Rounded, upright and never skewed. 0.35rem for caps and pills, 0.6rem for buttons, rows and tabs, 0.95rem for posters and song cards, 1.4rem for panes and 1.5rem for cards that ask. A trough is a little rounder than what it holds. Icon buttons are full circles. The hexagon holds a best accuracy and nothing else; the record (grooves, a label, a notch that shows it turns) is what stands for music being ready, playing or loading.

There are no borders on filled shapes. Icons are line icons at one stroke weight (2.25). A button says what it does in words, with no picture beside them: the picture would say it twice.

## Components

### Buttons

- **Default:** flat, dark, 0.6rem radius, at least 2.75rem tall, the words and then the key. On a white card it is pale violet with dark ink.
- **Primary:** violet with white words. **Big** is 3.75rem tall and upper case, the words at the left and the key at the right.
- **Quiet:** no fill, for what is seldom used. **Small** is 2.4rem (2.75rem by touch).
- **Live:** violet while what it started is sounding or recording.
- **Danger:** red; on a white card pale red with red words. It is never the large one: where something is lost, the large button keeps it.
- **States:** a step lighter under the mouse, 0.96 while pressed. Where it can, a button that is not ready yet stays pressable and says what is missing.
- **Hold to start:** white fills the violet button from the left while a pointer, Enter, Space or the controller's confirm button is down; letting go early drains it. It carries the part and difficulty, and a line that says what to do or why it cannot start. Activated without a press (assistive technology) it fires at once.
- **Counting down:** a button that will press itself fills as the time runs (`--p`).

### Hints

A hint says how to reach a control from the input in use. Keyboard and mouse: a small white keycap with dark ink. Controller (`PadGlyph`): the button's own symbol, solid white with a dark sign, in the style of the controller in use; Xbox and PlayStation 4 face buttons keep their colours, and the pressed direction of a D-pad is violet. Touch: none. On a white surface both swap (`--glyph`, `--glyph-ink`).

### Focus ring

One element for the whole interface (`FocusRing.tsx`). It reads the control's box and corner radius and moves to it: a 3px pale violet outline 3px off the control. Between controls it glides in 200ms; from nowhere, or onto a new screen, it fades in on the spot. Controls in a row where one is filled in (tabs, difficulties, switches) stand `--ring-gap` apart, so the ring on one is never drawn over the next. The control also carries `.is-focus` for its own lit state. `data-ring="none"` opts a control out, `data-ring-box` puts the ring round the larger box a control belongs to.

### Choices

- **Tabs and difficulties:** a trough with one white sheet that slides to the chosen item, whose words turn dark. The first placement appears in place.
- **Segments** (`Seg.tsx`): up to five short choices all in view, the chosen one violet.
- **Posters:** the parts, the modes, the groups of the settings. The chosen or focused one is lit.
- **Pips:** four dots lit to the difficulty's level in its colour.

### Posters, song cards and slots

- **Poster** (`.poster`, `MatchArt.tsx`): white shading to a pale violet grey, 0.95rem radius, words at the top left, a figure standing in the lower part and cropped by the edge. Lit, it is violet with white words and the figure plays.
- **Figure:** a band member cut out of the stage's own band. It moves while its poster is lit and is decoration: it says nothing to a screen reader.
- **Song card** (`.song-card`): the cover, the best accuracy in a hexagon over its foot, title and artist, in the cover's colours. A card not ready says so in words (`StatusPill`), one being analyzed shows how far.
- **Slot:** a song in the setlist keeps its card's colours, with its number and a remove mark. An open slot has a large number, and the next one to fill is lit violet and says "Pick a song". A song added flies there from its card and lands on its cover.

### Stickers

What a player earned is a die-cut sticker: one bold shape of its own, two or three flat colours, an ink outline, and a thick white edge. The finish is the material, not a badge beside it: silver and gold replace the ground and the edge with brushed metal and a band of light, holo with a spectrum that slides as the sticker tilts, and the secret ones glow with the lights off. They lie a few degrees askew in a violet flight case with steel corners. A sticker still to be earned is a dashed outline of its shape. The chosen one straightens, grows a little and gets a white line along its own outline with an ink gap between, never a circle or a box. Gold here is earned like any other gold.

A worn sticker is part of the figure, not a picture laid over it: it follows the surface, bends over a sleeve or a drum shell, takes the figure's two tones and its ink line, and its foil catches the light as the figure moves. The chosen one is marked along its own outline here too.

The case comes in from the side of the You tab, the chosen sticker under it with what it takes next. "Wear it" asks one question, where it goes, and one press answers it. What the stickers are counted from (days in a row, totals, history) is the sheet beside it, Stats.

### Settings

One card a setting: its name, always a sentence of what it does, and the control. The one in use is tinted violet, never white. On and off is a switch, up to five short choices are segments, an amount is a line with a knob, a key binding is a cap with its lane's colour that turns violet while it listens. A changed setting carries "put back" beside its name. The search (`findSettings.ts`) goes through every group at once: names first, then other words players use, then explanations; it forgives a wrong letter, marks what it found and says which group it is in.

### Cards and sheets

A dialog takes focus and directional navigation, keeps Tab inside, and closes on Esc, the controller's back button or a press outside; focus returns where it was. A **card** asks or tells: white over the blurred screen, the title, a sentence, the big violet answer, the others below it in pale violet, each with its key. A **sheet** stands at the right edge and rises from the foot on a phone. The pause menu is a card (Resume, Restart song, Settings, Skip to next song, Leave); what loses something asks first in a second card, with the way back focused. Settings opened from it show the paused song behind them, held still, and a change of volume, offset or note speed applies at once.

### Notifications

Short news that comes and goes by itself (`ui/notify.ts` raises them, `ui/Notifications.tsx` shows them): a flat ink card that starts with a block in the colour of its kind with its icon, the first clause as the headline, the rest under it, and the key that dismisses the newest. A place on a server's board has the place itself in the block, gold for the first.

- **Error** (red, a cross): something the player asked for failed. The error sound and pulse. At least 8s.
- **Warning** (amber, a triangle): the game did not do something, for a reason the player can act on. The back sound and pulse. At least 6s.
- **Done** (green, a tick): something that finishes out of sight is done. The toggle-on sound and a select pulse. At least 5s.
- **News** (violet, a circled i): worth knowing, nothing went wrong. The move sound, no pulse. At least 5s.

A longer message stays longer (about 55ms a character, at most 14s). The same message again is not a second card: the one on screen counts it. At most three are kept, and a pointer resting on them stops their time. In the menus they stand at the top right under the head, newest first and each in full; during a song or replay they fold along the top edge and make no sound. What went wrong is said once, there, and not on the screen as well; only a form keeps its own problem by its fields.

### Highway

A solid violet deck in perspective, a shade lighter toward the far end and fading out there, with hairlines between lanes, neighbouring lanes a breath apart in tone, lit violet rails along both edges and a lit lip across the front. Beat lines cross it faintly; bar lines are thicker.

- **Tiles:** rounded pills with a bright rim, a top face in the lane's colour and a short white gloss line. A missed tile dims to 28%. A tile never pops onto the deck: over the farthest sixth of the highway it grows from nothing to full size. It is solid all the way (a half see-through tile reads as a shadow against the bright stage behind) and has no glow of its own outside overdrive. Release markers grow in the same way and beat lines draw themselves in.
- **Sustain trails:** beams of light: a thin white-hot core in a tight glow of the lane's colour, drawn as light. The glow falls away quickly and stops well short of the neighbouring lanes, so it never smears over the deck. A held beam burns brighter, is a touch wider and breathes; a missed one is all but out. a release marker (a light tile with an upright pointer) stands at the end of a hold that has to be let go in time.
- **Strike targets:** a thin pill outline per lane in its colour, dark inside. On touch they are finger-sized rounded squares set a little toward the player.
- **Deck:** violet glass, lighter toward both rails and darkest down the middle, cut in large facets that travel with the notes and answer the beat. A lane that is played lights along its length in its colour, with dashes of light running up its middle.
- **Lane light:** a lane that is played, by key, button or touch, lights up along its length in its own colour, brightest at the player's end, and its target glows; a hit adds a flash and a burst of sparks.
- **Holds:** a glowing tail behind the tile, wider while held. A hold-and-release note ends in a release marker: a lighter tile with an upright, translucent five-sided pointer standing on it, gently breathing until judged; a release on time bursts white sparks and pops "<grade> RELEASE", a missed one dims the marker.
- **Overdrive:** phrase notes are ice white; while overdrive lasts every tile turns light blue and glows, the rails turn blue, and a soft glow lies along the outside of both edges.

### HUD

White cards with dark ink around the highway, which it reads its geometry from (`--hw-x`, `--hw-y`, `--hw-w`, `--lane-w`, `--hw-foot`). An exported video carries the same HUD (pictured from the page, `video/hudFilm.tsx`).

- **The song bar**, top left: the cover, title, part and difficulty, the score on violet, the time left on ink, and the timeline along the foot. The timeline is thick wherever there are notes and thins through every longer stretch without any.
- **The run**, bottom left: five stars and the note streak. The next star fills as the score nears it; after the fifth, gold rises inside all five, and they turn gold together.
- **The multiplier** is a white card on the deck's foot, under the strike line, where the eyes already are. It fills with violet from below as the streak nears the next step; its number turns white where the violet reaches it. At a step the number pops and the card starts over white; at 6x it stays violet; when the streak breaks it dips once. It never touches the lane keys above it: where the strike line leaves no room the card is made smaller.
- **Overdrive** stands beside the multiplier. Empty, it is not there and the multiplier stands alone in the middle; with enough to use, the card slides out from behind it, violet, and says which key or button to press, a ring running off it three times. While it lasts both cards are blue and it says "Double points". The words change in place, and the meter drains evenly. When it has run out the card slides back in.
- **The timing tag**, left of the strike line: how the last note was hit, in the grade's colour (Perfect gold, Great light blue, Good violet, Miss red), with a small target whose bar sits in the middle for a perfect hit, above it for an early press and below it for a late one. It holds about a second.
- **The lane keys:** each lane's key or controller button under its lane, with the lane's colour along its foot.
- **A break** shows the bars left in a ring, which turns gold on the last.
- **A Showdown:** the Strike stands in overdrive's place and names whom it hits ("Strike Teo", then "Struck Teo"); only first place reads "Overdrive". A hit on the player stands right above the highway's far end: a card built like the song bar, red mark and who strikes as it comes, then "Half multiplier" and the seconds left. On a wide screen the standings stand bottom right, the player's own row in violet, with scissors at the cut and how far above (green) or below it (red) they are.
- **By touch** the lanes are the controls: the deck runs to the foot of the screen, the strike targets become finger-sized, and a tap anywhere along a lane plays it. The cards move up and to the sides, overdrive is a button at the right (or the left, see Settings), never under the fingers, and in a Showdown the standings are left out for one card with the player's place and gap.
- **A replay's controls** are a white dock along the foot.

### Track editor

The one screen where the player makes something. Its tools stand at the right, the chart's place, counts and tempo at the left, both on white panes, the lanes between them and the transport along the foot, with the whole song on one line.

- **The lanes** are drawn from above on a canvas (`apps/web/src/editor/EditorView.ts`), a column per lane, a hairline for every grid step that has room, a brighter one per beat and a 2px line per bar. Later is higher.
- **The now line** is the edit position and the playhead: the chart moves past it and it never moves. With the keyboard or a controller the cursor is a focus ring round the target of a lane; the track itself opts out of the travelling ring, so there is still one ring on screen.
- **Notes** are the highway's tiles seen from above. A long note has a beam in its lane's colour, and a white tile at its end when it must be let go on time. Notes of an overdrive phrase are ice white with a rim in the lane's colour.
- **Selection** is white, as everywhere: a wash over a marked stretch, a ring round a selected note. With a mouse or a finger its actions stand in a strip along the foot of the lanes; with a controller the confirm button opens them.
- **Violet** is what has been played or is sounding: the waveform up to the now line, the button that plays or records.
- **The menu and the tempo sheet** are side sheets made of the settings' rows, with a line under every one that says what it does; here the row in use is white. Clearing a chart and putting the game's chart back ask first.
- **The controls legend** has one line per thing that can be done, for the input in use. Every control that has a key or a controller button carries it.

### Loading screen

Drawn by the page itself (`index.html`, its own small stylesheet), so it is there before any script: a bright scene with a record cropped at the right, turning, the wordmark large at the lower left, a line that fills and one sentence that says what is loading. The words are there from the first frame, in the game's typeface, which the page carries itself. It stays until the library, the scores and the chart statuses are there (after 8 seconds the game opens without what has not come); the stage is not waited for. Then the word flies to its place in the menu. With calm motion the record stands still.

### Motion

- **Curves:** `--ease-out` for what enters, `--ease-in-out` for what moves across the screen, `--ease-in` for what leaves.
- **Only transform, opacity and clip-path move**, nothing waits for an animation, and a press during one is taken.
- **Screens:** going deeper enters from the right, going back from the left (0.45s).
- **Things that are the same thing travel:** a cover flies to its slot, a player's poster shrinks into the row, the selection sheet slides. Things that are new arrive where they belong.
- **Press:** buttons scale to 0.96, posters to 0.98, step arrows to 0.85.
- **Launching a song:** a circle closes over the screen and a record turns in it while the song loads; it opens again on the highway.
- **Motes:** the light beside the rails on a full streak or in overdrive is soft discs of every size, small and bright with a few larger ones among them, keeping close to the rails as they drift up and fading in and out over one to three seconds, about 120 a second. They are gameplay feedback, not decoration: they appear only in those two states.
- **Reduced motion:** `data-motion='reduced'` on the root (the player's setting, or the system preference when the setting is left on System) cuts every animation and transition to nothing: screens, sheets, the ring and the selection change in place, figures stand still, and scores appear at their final value. Hit feedback and the break ring's draining stay.

### Sound and rumble

The menus have a cinematic theme: a 96-second loop in B minor at 100 BPM. It comes in from nothing, with no opening hit: the first time, two bars rise out of silence before the tune starts (a separate file, played once, that hands over to the loop). Big drums and low strings drive straight eighth notes, snares and short, high violins run in sixteenths over them, and above that the harmony and the melody move slowly in long held notes: the energy is in the rhythm, and the tune never hurries. The five eight-bar sections differ in how many players are in (horns as the orchestra arrives, then violins, a second theme with trumpets, an interlude that builds back, everyone), and the last bar ebbs so the loop returns to the quiet opening. It plays behind every menu at its own volume and fades out for a song preview, the calibration clicks, the launch and the song. A song previews by itself: the one whose row has the focus in the music library or on the Edit tab (with a mouse, the row under the pointer), or the one whose page is open, starts after 0.4 seconds of staying put (so moving down a list starts nothing), from a third of the way in, fades in over 0.7 seconds, goes round the same half minute, and fades across to the next song. It stops the moment the player is on no row: the search field, a button in the head, the tabs, the pointer off the list. With Song previews switched off (Settings, Sound) nothing previews, no row is marked, and the theme keeps playing. A small speaker in Violet Text marks its card. It plays at the songs' volume, a little under a song that is played, and the stage behind the menus moves to it. After a short interruption it fades back in where it left off; after a song it starts again from the top. The menu backdrop moves with it.

The everyday interface sounds are short, dry and tactile, a key click with a small tuned bar under it, so they answer a press at once and stay out of the way; the grand ones (hold, launch, finale) are recordings of the theme's orchestra. All are in the theme's key (B minor / D major), so a press never clashes with the music underneath. The sounds have their own volume, separate from the music and the songs. Everything the game plays leaves through one master output: Settings → Sound can send it to a chosen output device (System default unless the player picks one; a device that is unplugged falls back to the default and is taken up again when it returns) and mutes it while the window is in the background (on by default). Pulses play only on the controller in use, scaled by the player's rumble setting; a keyboard, mouse or touch player feels nothing. In a song a hit's rumble tells its timing apart: great and good are short taps on the lane's side (50ms and 45ms, at 60% and 40%), a perfect hit is a punch at full strength for 130ms in both grips, with a low thump under the click on a DualSense.

The light bar of a PlayStation controller (desktop app, USB cable) lights up with the player during a song: off between flashes so that each one stands out, a flash in the lane's colour every time a lane is pressed, a note there or not (fading out over 360ms), gold while the streak holds the top multiplier, light blue in overdrive, each winning over the ones before. Gold and blue hold their colour: a press, and in overdrive each beat, only brighten them from about 60% to full. The LED's colours are its own, pushed apart from the screen's (its green and red outshine its blue), so yellow, gold and Overdrive Ice read as themselves and not as white. When the song ends the controller is given back its resting dim blue.

- **Move** (focus change or pointer entering a control): a soft key tick with a trace of a small wooden bar, in three takes that rotate; light centred pulse (22ms). Rate-limited so held directions do not pile up.
- **Select:** a key click that lands with a low knock, and two wooden notes rising a fifth; medium pulse (45ms).
- **Back** (Back in the action bar, Esc, the controller's back button, Close, Cancel, Keep, taking a song out of a slot, leaving a set): the same fifth falling, darker; pulse leaning left.
- **Tab** (settings groups by press, Q and E or the shoulder buttons; stepping the part or the difficulty on Ready up): a short breath of air sliding up into a click; pulse on the side moved toward.
- **Next / previous choice** (a settings row stepped right or left): a switch thrown: two quick clicks with notes up or down a fifth.
- **Launch** (the Ready up button filling, Play again and Next song on results, Play the set again on the summary): a confirm, not a fanfare. One tight, bright slam the instant the button goes down (damped bass drum, a giant drum, a whip crack, an anvil and choked cymbals, brass and strings on a short open fifth), a run of bells out of it, and the crowd answering and settling within about four seconds; full-strength sweep (480ms).
- **Finale** (the four seconds between the last note and the result): the whole crowd clapping and cheering, up at once, held, and down quickly as the result comes up. On the stage every flame jet fires and burns at full height in one long burst until the result comes up, the fireworks go off in salvos (the middle, the sides, the lot) with smoke on every third, and the crowd applauds: most clap, each in a time of their own, the rest cheer with their arms up.
- **Results:** the crowd has had its say in the finale, so the screen opens on the stars. Each star lands with a knock and rings a step higher up the D major chord (the fifth opens into the whole chord), a small tick counts the score, and a new best runs up to a low drop and a bright chord. The set summary opens quietly: the crowd cheered each song already.
- **Hold** (the Ready up button filling): a charge-up: a plucked cello and bass under the finger, a timpani roll and tremolo violins swelling on the key note, a harp running up two octaves, quicker as it climbs, with bells on its top notes, air opening upward and a cymbal swelling into the end. It stops short of an arrival, because the launch is the arrival; letting go early fades it out where it is, and pressing again picks it up from where the fill stands. It is levelled with the select and add sounds, not under them.
- **Stickers:** what paper and glue do, dry and close, with one small wooden note in it. Picked up, it lets go of its sheet in small catches that quicken; stuck on, a flat slap and a thumb run over it, two notes rising (three takes); taken off, the glue lets go downward; each 15 degrees of turning is a tick; turned over, a card flips. Foil adds light running over it, a few glass bells, more of them for silver, gold and holo, and only for a finish that is earned. No fanfare and no crowd: those belong to a song. Only the card after a song, where a sticker is earned, has the new best's run.
- **Add / pause / resume / error:** a pop and three notes up the chord on import, two plucked low strings down onto a soft drum on pause and back up with a harp on resume (the orchestra's, as these are heard in a song), two dull low knocks a semitone apart with a thud pulse for errors.
  During a song only the pause menu makes sounds: nothing is laid over the music, overdrive included. In the track editor a step of the cursor is a move, a note set down the rising choice sound and one taken away the falling one, undo is a back and a change of grid a tab, each with its pulse; while the song plays in the editor the sounds stay silent and only the pulses remain.

Sounds are wired in one place: a shared handler gives every button, tab and row its move and select sound, and a control picks another with `data-sfx` (back, tab, launch, or none when it makes its own). The theme and the sounds are rendered by `tools/audio` (see the README); new sounds belong there, levelled against the others, and not as synthesized tones in the app.

## Do's and Don'ts

### Do:

- **Do** keep the four light roles: violet acts, pale violet is the focus ring, white with dark ink is the selection and the keycap, gold is earned.
- **Do** make the thing the screen is about large (a player, a song, a question) and let its picture carry the screen.
- **Do** let a song bring its own colours, always light enough for dark ink.
- **Do** keep buttons small and flat, with their words and then their key.
- **Do** ask one thing at a time, and say what is missing instead of greying a button out.
- **Do** say what a thing does in a plain sentence under its name.
- **Do** give what a screen can do to `useActions` with a key and a controller button, and let the hint follow `data-input`.
- **Do** gate hover styles behind `data-input='mouse'` and raise targets under `data-input='touch'`.
- **Do** give every new control a sound through the shared handler (`data-sfx`) and its controller pulse.
- **Do** make every new entrance or travel respect `data-motion='reduced'`, keeping the state change.
- **Do** draw anything on a canvas with the same tokens and light roles as the page around it.

### Don't:

- **Don't** put a lip, a shadow, a glow or a border on a button, a pane or a poster, and don't use frosted glass.
- **Don't** put more than one large violet button on a screen or dialog at rest.
- **Don't** light the row in use white on the settings' own pages.
- **Don't** use gold for what was not earned, or a lane colour as an accent.
- **Don't** set type in italics or skew a shape.
- **Don't** set sentences in the large upper-case voice.
- **Don't** put a picture on a button beside words that say the same.
- **Don't** show hover effects, key hints or the focus ring to a touch player.
- **Don't** animate anything in the HUD for decoration, or let menu motion run during play.
- **Don't** let a layout depend on the product name: the wordmark is set in type.
- **Don't** name, imitate or recreate any existing commercial rhythm game in look, copy, assets or layout.
