import {
  Ellipsis,
  FilePlus2,
  Film,
  Pin,
  Trash2,
  Power,
  Search,
  Settings as SettingsIcon,
  Upload,
  Globe,
  Download,
  Medal,
  MonitorDown,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from 'react';
import type { AnalysisStatus } from '../analysis/manager';
import { playSfx } from '../audio/sfx';
import { formatTime, SET_MAX, suggestSets, type PlayTab, type SuggestedSet } from '../game/setlist';
import type { Collection, Sticker } from '@soundwave/core/game/stickers';
import type { SongMeta } from '../storage/db';
import { getInputMode, useInputMode, usesFocus } from '../input/inputMode';
import type { Settings } from '../game/settings';
import { focusStart, TAB_EVENT } from '../input/menuNav';
import { confirmInput } from '../input/pads';
import { menuPulse } from '../input/rumble';
import { useGlyphStyle } from '../input/usePads';
import { Hint, useActions, type Action } from './actions';
import { Figure, Grooves, SceneGround, SongCard, type Who } from './MatchArt';
import { useSongCover } from './ServerCover';
import { useLean } from './useLean';
import { OnlinePanel, type OnlinePanelProps } from './OnlinePanel';
import { useStageBrowser } from './StageBrowser';
import { TrackPicker, type TrackPickerProps } from './TrackPicker';
import { ReplaysPanel, type ReplayActions, type ReplayCommands } from './ReplaysPanel';
import { ExportsChip } from './ExportProgress';
import { StickerCase } from './StickerCase';
import { AnalysisButton, useAnalysisAction } from './AnalysisProgress';
import type { ReplayMeta } from '../storage/replays';
import { useStageCovered } from './useStageCovered';
import { useSlide } from './useSlide';
import { keysOf } from '../input/bindings';
import { online as onlineClient } from '@soundwave/client/client';

interface Props {
  songs: SongMeta[];
  status: Record<string, AnalysisStatus>;
  /** The player's own setlist, as songs. */
  setlist: SongMeta[];
  /** Songs with at least one score. */
  played: ReadonlySet<string>;
  /** The best accuracy on each song played, over every part and difficulty. */
  best: ReadonlyMap<string, number>;
  /** Changes when the shuffle should deal again. */
  seed: number;
  importing: number;
  /** What the Play tab shows: sets, or what to do while there is no song to play (game/setlist.ts). */
  playTab: PlayTab;
  /** The songs sets are dealt from: the player's own and, where they are streamed, the server's. */
  deck: SongMeta[];
  /** The name of the server the player is on. */
  serverName: string;
  /** The set pressed last, while songs of it are still coming from the server: how much has come, 0..1. */
  getting: { ids: string[]; progress: number } | null;
  /** The player went to another tab: a set still coming no longer opens by itself. */
  onLeaveSet(): void;
  onLibrary(): void;
  onSet(ids: string[]): void;
  onAdd(): void;
  /** Shows the songs being analyzed. */
  onAnalysis(): void;
  /** What the Online tab needs: the party, the server's boards and songs, the player's look. */
  online: Omit<OnlinePanelProps, 'base' | 'settings' | 'accountSignal'>;
  /** The player is in a party: the Online tab shows a dot. */
  inParty: boolean;
  /** What the Edit tab's list of tracks needs to bring songs in and open them in the editor. */
  tracks: Omit<TrackPickerProps, 'songs' | 'status' | 'settings'>;
  /** The saved replays, newest first, and what can be done with them (the Replays tab). */
  replays: ReplayMeta[];
  replayActions: ReplayActions;
  onSettings(): void;
  /** The Stickers tab: the player's stickers, picking one up, wearing them, and what they come from. */
  stickers: {
    /** Null until the history they are counted from is read. */
    collection: Collection | null;
    songs: ReadonlyMap<string, SongMeta>;
    /** The tab is opened: what the server has counted is asked for again. */
    onOpen(): void;
    onPick(list: Sticker[], index: number): void;
    onWear(): void;
    /** Opens the player's totals, streaks and history. */
    onRecord(): void;
  };
  /** The player's stages changed in the Stage tab. */
  onStages(next: Settings['stage']): void;
  /** Asks whether to close the game (absent where the game cannot close itself, as in a browser tab). */
  onExit?(): void;
  /** The version of an update that is ready to install, when the desktop app found one. */
  update?: string;
  onUpdate(): void;
  /** Offers the desktop app (absent in the desktop app itself). */
  onInstallApp?(): void;
  settings: Settings;
}

/** The main menu's tabs: playing sets, playing online, making charts, picking the stage, the stickers earned, and watching runs again. */
type Tab = 'play' | 'online' | 'edit' | 'stage' | 'stickers' | 'replays';
const TABS: [Tab, string][] = [
  ['play', 'Play'],
  ['online', 'Online'],
  ['stickers', 'Stickers'],
  ['edit', 'Edit'],
  ['stage', 'Stage'],
  ['replays', 'Replays'],
];
const tabIndex = (t: Tab) => TABS.findIndex(([id]) => id === t);
/**
 * The tab the menu was on last, for as long as the game is open: coming back from the editor lands
 * on Edit again, back from a replay on Replays, and a fresh start is always Play.
 */
let lastTab: Tab = 'play';
/** Opens the main menu on the Online tab next time (leaving a party lands there). */
export function showOnlineTab() {
  lastTab = 'online';
}
/** Opens it on the Replays tab next time (the end of a set leads there). */
export function showReplaysTab() {
  lastTab = 'replays';
}

const total = (songs: SongMeta[]) => formatTime(songs.reduce((t, s) => t + s.duration, 0));
/** "3 songs · 9:12", or just "3 songs" while the length is not known yet. */
const summary = (songs: SongMeta[]) => [count(songs.length), total(songs)].filter(Boolean).join(' · ');
const count = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/** Who stands on a suggested set's card (the shuffle shows its songs instead). */
const SET_FIGURE: Record<string, Who> = { newest: 'bass', unplayed: 'drums' };

function TileText({ title, cap }: { title: string; cap?: string }) {
  return (
    <span className="tile-text">
      <span className="tile-title">{title}</span>
      {cap && <span className="tile-cap">{cap}</span>}
    </span>
  );
}

/** How many songs a poster holds, in its corner. */
const Count = ({ n }: { n: number }) => (
  <span className="tile-count" aria-hidden>
    {n}
  </span>
);

/** A song of the shuffle's hand: a server's song has its cover fetched. */
function DealtCard({ song, accuracy, style }: { song: SongMeta; accuracy?: number; style: CSSProperties }) {
  return <SongCard song={{ ...song, cover: useSongCover(song.id, song.cover) }} accuracy={accuracy} style={style} />;
}

export function HomeScreen({
  songs,
  status,
  setlist,
  played,
  best,
  seed,
  importing,
  playTab,
  deck,
  serverName,
  getting,
  onLeaveSet,
  onLibrary,
  onSet,
  onAdd,
  onAnalysis,
  online,
  inParty,
  tracks,
  replays,
  replayActions,
  onSettings,
  stickers,
  onStages,
  onExit,
  update,
  onUpdate,
  onInstallApp,
  settings,
}: Props) {
  const style = useGlyphStyle(settings.glyphs);
  const mode = useInputMode();
  const [tab, setTabState] = useState<Tab>(lastTab);
  const [turn, setTurn] = useState<'fwd' | 'back'>('fwd');
  const tabRef = useRef(tab);
  tabRef.current = tab;
  /** Set when the tab was switched from the shoulder buttons (Q and E): focus then follows into it. */
  const follow = useRef(false);
  /** Presses of New track in the action bar, passed on to the list that owns the file chooser. */
  const [picks, setPicks] = useState(0);
  /** The player's name on the server they are signed in to: the Online tab's button to their account. */
  const account = useSyncExternalStore(onlineClient.subscribe, () => onlineClient.snapshot().account?.name);
  /** Presses of it, passed on to the panel that owns the account window. */
  const [accountPresses, setAccountPresses] = useState(0);
  /** The Replays tab's shortcuts, which act on its highlighted replay. */
  const replayCommands = useRef<ReplayCommands | null>(null);
  const setTab = (t: Tab) => {
    if (t === tabRef.current) return;
    lastTab = t;
    onLeaveSet();
    setTurn(tabIndex(t) > tabIndex(tabRef.current) ? 'fwd' : 'back');
    setTabState(t);
  };
  const pickTab = (t: Tab, then?: () => void) => {
    then?.();
    setTab(t);
  };

  useEffect(() => {
    const onTab = (e: Event) => {
      if (document.querySelector('[data-modal]')) return;
      const step = (e as CustomEvent<number>).detail;
      const next = TABS[tabIndex(tabRef.current) + step]?.[0];
      if (!next) return;
      playSfx('tab');
      menuPulse(step > 0 ? 'tab-right' : 'tab-left');
      pickTab(next, () => (follow.current = true));
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    const body = document.querySelector('.home-body');
    if (body && usesFocus(getInputMode())) focusStart(body);
  }, [tab]);

  const empty = playTab !== 'sets';
  const byId = useMemo(() => new Map(deck.map((s) => [s.id, s])), [deck]);
  const sets: SuggestedSet[] = useMemo(() => suggestSets(deck, played, seed), [deck, played, seed]);

  const pickFrom = songs.length ? 'Pick up to four songs from your library' : 'Pick up to four songs from the server';

  const touch = mode === 'touch';
  // Tiles that were here when the screen opened arrive together; one that turns up later (a set
  // that became possible after an import) opens its own space instead of shoving the others aside.
  const opening = useRef<Set<string> | null>(null);
  opening.current ??= new Set(sets.map((s) => s.id));
  const late = (id: string) => (opening.current!.has(id) ? '' : 'late');

  /** The card that is lit: the one under the pointer or the focus, or the player's own set. */
  const [lit, setLit] = useState('own');
  const light = (id: string) => ({
    onFocus: () => setLit(id),
    onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && setLit(id),
  });
  const lean = useLean('.figure, .fan');
  /** What pressing the lit card does, with the key or button that does it. */
  const go = (id: string, label: string) => (
    <span className="tile-go" aria-hidden data-on={lit === id}>
      {label}
      <Hint kbd="Enter" pad={confirmInput(style)} mode={mode} style={style} />
    </span>
  );

  const stage = useStageBrowser({ stages: settings.stage, settings, on: tab === 'stage', onChange: onStages });

  // The case turns its pages with the button the songs being analyzed have elsewhere: there they keep only their key.
  const analysisPad = tab !== 'stickers';
  const analysisAction = useAnalysisAction(onAnalysis, analysisPad);
  // What every tab has: T for Online, the settings, an update, the app, and the way out. The
  // Online tab declares its own actions over these (OnlinePanel), so it is handed them.
  const common: Action[] = [
    {
      id: 'together',
      label: 'Online tab',
      icon: Globe,
      ...keysOf('home.together'),
      bar: tab === 'play' && !touch,
      run: () => pickTab('online'),
    },
    { id: 'settings', label: 'Settings', icon: SettingsIcon, ...keysOf('home.settings'), bar: false, run: onSettings },
    {
      id: 'stickers',
      label: 'Stickers tab',
      icon: Medal,
      ...keysOf('home.stickers'),
      bar: false,
      run: () => pickTab('stickers', () => (follow.current = true)),
    },
    ...analysisAction,
    ...(update
      ? [{ id: 'update', label: `Update to ${update}`, icon: Download, ...keysOf('home.update'), bar: false, run: onUpdate }]
      : []),
    ...(onInstallApp
      ? [{ id: 'install-app', label: 'Get the app', icon: MonitorDown, ...keysOf('home.install'), bar: tab === 'play', run: onInstallApp }]
      : []),
    // Esc and the controller's back button: there is nowhere further back than out.
    ...(onExit && !stage.editing ? [{ id: 'exit', label: 'Exit', icon: Power, kbd: 'Escape', run: onExit }] : []),
  ];

  /** The search over the list, on Edit and Replays. */
  const find: Action = {
    id: 'search',
    label: 'Search',
    icon: Search,
    ...keysOf('home.search'),
    run: () => document.querySelector<HTMLInputElement>('.track-picker input[type=search]')?.focus(),
  };

  useActions(
    [
      ...(tab === 'stage'
        ? stage.actions
        : tab === 'play'
          ? [
              {
                id: 'add',
                label: importing ? `Importing ${importing}…` : 'Add songs',
                icon: Upload,
                ...keysOf('home.add'),
                bar: false,
                run: onAdd,
              },
            ]
          : tab === 'online' || tab === 'stickers'
            ? []
            : tab === 'replays'
              ? replays.length
                ? [
                    find,
                    {
                      id: 'replay-options',
                      label: 'Options',
                      icon: Ellipsis,
                      ...keysOf('lists.options'),
                      run: () => replayCommands.current?.options(),
                    },
                    {
                      id: 'replay-export',
                      label: 'Export video',
                      icon: Film,
                      ...keysOf('home.replayExport'),
                      // Its button, and Keep's and Delete's, stand on the poster in view.
                      bar: false,
                      run: () => replayCommands.current?.exportVideo(),
                    },
                    {
                      id: 'replay-keep',
                      label: 'Keep',
                      icon: Pin,
                      ...keysOf('home.replayKeep'),
                      bar: false,
                      run: () => replayCommands.current?.keep(),
                    },
                    {
                      id: 'replay-delete',
                      label: 'Delete',
                      icon: Trash2,
                      ...keysOf('lists.delete'),
                      bar: false,
                      run: () => replayCommands.current?.remove(),
                    },
                  ]
                : []
              : [
                  find,
                  {
                    id: 'new',
                    label: 'New track',
                    icon: FilePlus2,
                    ...keysOf('home.new'),
                    bar: false,
                    run: () => setPicks((n) => n + 1),
                  },
                ]),
      ...common,
      // The Online and Stickers tabs declare their actions themselves (with these); this one stands aside for them.
    ],
    { passive: tab === 'online' || (tab === 'stickers' && !!stickers.collection) },
  );

  // Only the Stage and Online tabs show the live stage behind them.
  useStageCovered(tab !== 'stage' && tab !== 'online');
  // The row of tabs is wider than a phone: the open one is brought into view.
  useEffect(() => {
    // (In braces: newer browsers return a promise from it, which React would take for a clean-up.)
    document.getElementById(`home-tab-${tab}`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);
  const openStickers = useRef(stickers.onOpen);
  openStickers.current = stickers.onOpen;
  useEffect(() => {
    if (tab === 'stickers') openStickers.current();
  }, [tab]);
  const tabRow = useSlide<HTMLDivElement>(tab);
  /** A button in the head: what the open tab adds to, and what every tab has. */
  const headBtn = (id: string, label: string, command: string, run: () => void, extra = '') => (
    <button key={id} type="button" className={`btn head-btn ${extra}`} data-action={id} onClick={run}>
      {label}
      <Hint {...keysOf(command)} mode={mode} style={style} />
    </button>
  );

  return (
    <div
      className={`page home ${tab === 'play' && empty ? 'first-start' : ''} ${tab === 'online' && !account ? 'way-page' : ''}`}
      data-nav-bar
    >
      {tab === 'play' && empty && <SceneGround />}
      <header className="page-head home-head">
        <div className="home-lead" data-nav-group="home-lead">
          <h1 className="wordmark">Soundwave</h1>
          <AnalysisButton settings={settings} pad={analysisPad} onOpen={onAnalysis} />
        </div>
        <div className="tabs home-tabs">
          <Hint {...keysOf('menus.tabPrev')} mode={mode} style={style} />
          <div className="tab-row slide" role="tablist" aria-label="Main menu" ref={tabRow} data-nav-group="home-tabs">
            <span className="sel" aria-hidden />
            {TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`home-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="home-panel"
                data-on={tab === id}
                className={`tab ${tab === id ? 'on' : ''}`}
                onClick={() => pickTab(id)}
              >
                <span className="tab-label">{label}</span>
                {id === 'online' && inParty && <span className="tab-dot" aria-label="In a party" />}
              </button>
            ))}
          </div>
          <Hint {...keysOf('menus.tabNext')} mode={mode} style={style} />
        </div>
        <div className="head-end" data-nav-group="home-head">
          <ExportsChip />
          {update && headBtn('update', 'Update', 'home.update', onUpdate, 'update-btn')}
          {tab === 'play' && !empty && headBtn('add', importing ? `Importing ${importing}…` : 'Add songs', 'home.add', onAdd)}
          {tab === 'edit' && headBtn('new', 'New track', 'home.new', () => setPicks((n) => n + 1))}
          {tab === 'stage' && !stage.editing && headBtn('new-stage', 'New stage', 'stages.new', stage.add)}
          {tab === 'online' && account && headBtn('party-account', account, 'party.signOut', () => setAccountPresses((n) => n + 1))}
          {headBtn('settings', 'Settings', 'home.settings', onSettings)}
        </div>
      </header>
      <main
        className={`page-body home-body ${turn}`}
        data-tab={tab}
        key={tab}
        id="home-panel"
        role="tabpanel"
        aria-labelledby={`home-tab-${tab}`}
      >
        {tab === 'stage' ? (
          stage.view
        ) : tab === 'stickers' ? (
          stickers.collection && (
            <>
              <h2 className="sr-only">Your stickers</h2>
              <StickerCase
                collection={stickers.collection}
                songs={stickers.songs}
                hints={{ mode, style }}
                actions={common}
                onPick={stickers.onPick}
                onWear={stickers.onWear}
                onRecord={stickers.onRecord}
              />
            </>
          )
        ) : tab === 'replays' ? (
          <ReplaysPanel
            replays={replays}
            songs={songs}
            settings={settings}
            actions={replayActions}
            onSettings={onSettings}
            commands={replayCommands}
          />
        ) : tab === 'online' ? (
          // The panel titles itself: signed out, its landing page has a title of its own.
          <OnlinePanel {...online} settings={settings} base={common} accountSignal={accountPresses} />
        ) : tab === 'play' && empty ? (
          // Nothing to play yet: the whole screen says what to do first, or that a server may have songs.
          <section className="first-scene" aria-label={playTab === 'connecting' ? 'Getting the server’s songs' : 'Add your music'}>
            <Figure who="duo" />
            <div className="first-text">
              {playTab === 'connecting' ? (
                <>
                  <h2 className="first-title">Getting songs</h2>
                  <p role="status">
                    Waiting for {serverName} to answer. The songs shared there show here as soon as it does. You can add your own meanwhile.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="first-title">Add your music</h2>
                  <p>
                    Bring in a song from this {touch ? 'device' : 'computer'}. The game listens to it and writes charts for vocals, lead,
                    bass and drums. That takes about a minute with a graphics card.
                  </p>
                </>
              )}
              <button type="button" className="btn big primary" data-action="add" data-autofocus onClick={onAdd}>
                {importing ? `Importing ${importing}…` : 'Add songs'}
                <Hint {...keysOf('home.add')} mode={mode} style={style} />
              </button>
              <p className="first-note">{touch ? '' : 'Or drop audio files on this window. '}Your songs stay on this device.</p>
            </div>
          </section>
        ) : tab === 'play' ? (
          <>
            <h2 className="sr-only">Pick a set</h2>
            <div className="tiles posters" data-nav-group="tiles" data-sets={sets.length} ref={lean}>
              {/* The feature: the player's own set, with the band and its covers in order. */}
              <button
                type="button"
                className={`tile poster hero ${lit === 'own' ? 'lit' : ''}`}
                data-autofocus
                aria-label={
                  setlist.length
                    ? `Your setlist: ${summary(setlist).replace(' · ', ', ')}. ${setlist.map((s) => s.title).join(', ')}.`
                    : `Your setlist: empty. ${pickFrom}.`
                }
                {...light('own')}
                onClick={onLibrary}
              >
                <Grooves />
                <Figure who="duo" />
                <TileText
                  title="Your setlist"
                  cap={setlist.length ? [total(setlist), 'ready to play'].filter(Boolean).join(', ') : pickFrom}
                />
                {setlist.length > 0 && <Count n={setlist.length} />}
                {go('own', setlist.length ? 'Open setlist' : 'Pick songs')}
              </button>
              {sets.map((set, i) => {
                const list = set.songs.map((id) => byId.get(id)!).filter(Boolean);
                const coming =
                  getting?.ids.join() === set.songs.join() ? `Getting the songs… ${Math.round(getting.progress * 100)}%` : null;
                return (
                  <button
                    type="button"
                    key={set.id}
                    aria-label={`${set.title}: ${set.caption}. ${summary(list).replace(' · ', ', ')}.${coming ? ` ${coming}` : ''}`}
                    aria-busy={!!coming}
                    className={`tile poster ${late(set.id)} ${lit === set.id ? 'lit' : ''}`}
                    data-set={set.id}
                    style={{ ['--i' as string]: i + 1 }}
                    {...light(set.id)}
                    onClick={() => !coming && onSet(set.songs)}
                  >
                    <Grooves />
                    {set.id === 'shuffle' ? (
                      <span className="fan" key={seed} aria-hidden>
                        {list.slice(0, SET_MAX).map((s, k) => (
                          <DealtCard
                            key={s.id}
                            song={s}
                            accuracy={best.get(s.id)}
                            style={{ ['--k' as string]: k - (list.length - 1) / 2 }}
                          />
                        ))}
                      </span>
                    ) : (
                      <Figure who={SET_FIGURE[set.id] ?? 'lead'} />
                    )}
                    {/* The two short posters are named by their title alone; what is in them is said to a screen reader. */}
                    <TileText
                      title={set.title}
                      cap={coming ?? (set.id === 'shuffle' ? `${count(list.length)}, dealt at random` : undefined)}
                    />
                    <Count n={list.length} />
                    {go(set.id, 'Play')}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {/* Edit is a workbench, not a shelf: the tracks themselves, and a press on one opens it in the editor. */}
            <h2 className="sr-only">Edit a track</h2>
            <TrackPicker songs={songs} status={status} settings={settings} pickSignal={picks} {...tracks} />
          </>
        )}
      </main>
    </div>
  );
}
