import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, RotateCcw, Search, Timer, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { stemModel, type ModelStatus } from '../analysis/separation/model';
import { MOST_AT_ONCE, mostAtOnce, type AnalysisDevice } from '../analysis/separation/support';
import { allowOutputList, canPickOutput, listOutputs, type OutputList } from '../audio/output';
import { playSfx } from '../audio/sfx';
import { fullscreenShortcut, inDesktopApp, onMac } from '../game/displayMode';
import { applyPreset, autoTier, resolveGraphics, type GraphicsPreset, type GraphicsSettings, type Level } from '../game/graphics';
import {
  clampReplayLimit,
  clampTrackSpeed,
  DEFAULT_SETTINGS,
  isCalibrated,
  keyLabel,
  TRACK_SPEED,
  type DisplayMode,
  type MotionPref,
  type RumbleLevel,
  type Settings,
} from '../game/settings';
import { PadGlyph, STYLE_LABEL } from '../input/glyphs';
import { getInputMode, usesFocus } from '../input/inputMode';
import { focusEl, focusStart, NAV_EVENT, nearest, TAB_EVENT, type Dir } from '../input/menuNav';
import { backInput, confirmInput, PAUSE_INPUT, pads, resolveStyle, styleFor, SYSTEM_INPUT, type GlyphStyle } from '../input/pads';
import { lightPads, type LightPad } from '../input/lightbar';
import { dualSenseHaptics, menuPulse, Rumbler } from '../input/rumble';
import { usePads } from '../input/usePads';
import { EscHint, Hint, keyName, useActions, useHints } from './actions';
import { online } from '@soundwave/client/client';
import { Calibration } from './Calibration';
import { Dialog } from './Dialog';
import { PageBack } from './PageHead';
import { IdentityDialog } from './IdentityDialog';
import { identity as identityStore, type IdentityState } from '@soundwave/client/identity';
import { Cover } from './Cover';
import { findSettings, litParts, namesGroup, type Placed } from './findSettings';
import { ICON_STROKE } from './icons';
import { Figure, Grooves, type Who } from './MatchArt';
import { deleteAllReplays } from '../storage/db';
import { REPLAY_LIMIT } from '../storage/replays';
import { useLibraryBackup, type LibraryBackup } from './LibraryBackup';
import { APP_VERSION } from '../app/release';
import { checkForUpdates, updates, type UpdateStatus } from '../app/updates';
import { UpdateCard } from './AppUpdates';

/** The update check's button, saying where things stand. */
function updateButton(u: UpdateStatus, upToDate: boolean): string {
  switch (u.state) {
    case 'available':
      return `Install ${u.version}`;
    case 'downloading':
      return u.total ? `Downloading ${Math.round((u.received / u.total) * 100)}%` : 'Downloading…';
    case 'installing':
      return 'Installing…';
    case 'checking':
      return 'Checking…';
    case 'current':
      return upToDate ? 'Up to date' : 'Check now';
    default:
      return 'Check now';
  }
}
import { laneHex } from '../render/tilePalette';
import { useSlide } from './useSlide';
import { useStageCovered } from './useStageCovered';
import { notify } from './notify';
import {
  AREAS,
  bound,
  chordOf,
  clashes,
  COMMANDS,
  keysOf,
  MODIFIER_CODES,
  MOUSE_NAMES,
  mouseInput,
  type BindingOverrides,
  type Command,
} from '../input/bindings';

interface Props {
  settings: Settings;
  /** The stem model on this device, and what it would run on (null while that is being found out). */
  model: ModelStatus;
  device: AnalysisDevice | null;
  onChange(s: Settings): void;
  onBack(): void;
  /** Opened from a paused song: what would disturb the song is switched off. */
  inSong?: boolean;
  /** Every saved replay was deleted from here. */
  onReplaysDeleted?(): void;
  /** Goes to the main menu's Online tab (absent over a paused song, which it would leave). */
  onOnline?(): void;
}

/** What the player thinks of a setting under: a card on the start page, and a page of its own. */
type Group = 'playing' | 'controls' | 'sound' | 'picture' | 'online' | 'library';
/** The pages under the start page: the groups, and the full list of shortcuts, which Controls leads to. */
type Page = Group | 'shortcuts';

const GROUPS: {
  id: Group;
  name: string;
  /** In the row of groups, where the name is long. */
  short?: string;
  about: string;
  /** Who stands on its card (the library has covers instead). */
  who?: Who;
  /** A dark card, for what is seldom opened. */
  dusk?: boolean;
}[] = [
  { id: 'playing', name: 'Playing', about: 'Note speed, timing and replays', who: 'lead' },
  { id: 'controls', name: 'Controls', about: 'Keys, controller, touch and rumble', who: 'drums' },
  { id: 'sound', name: 'Sound', about: 'Volumes, speakers and song previews', who: 'vocals' },
  { id: 'picture', name: 'Picture', about: 'Window, text size, motion, menu and the stage', who: 'bass' },
  { id: 'online', name: 'Online', about: 'Your server, name, backup and sharing', who: 'duo', dusk: true },
  { id: 'library', name: 'Library and updates', short: 'Library', about: 'Move your songs, updates and clearing up', dusk: true },
];
const FIGURES = GROUPS.flatMap((g) => g.who ?? []);
const groupOf = (page: Page): Group => (page === 'shortcuts' ? 'controls' : page);
const infoOf = (page: Page) => GROUPS.find((g) => g.id === groupOf(page))!;

/** Where the settings on a page come from (see buildRows). */
type Topic = 'video' | 'audio' | 'game' | 'lanes' | 'controller' | 'touch' | 'shortcuts' | 'online' | 'advanced';
/**
 * What each group's page shows, in order: its sections and the ids of their settings. One that does
 * not exist here (the window's mode in a browser) is left out, and so is a section left empty.
 * `more`: tucked away behind its name until asked for, as few players ever change it.
 */
const LAYOUT: Record<Group, { topics: Topic[]; sections: { title: string; more?: boolean; ids: string[] }[] }> = {
  playing: {
    topics: ['game'],
    sections: [
      { title: 'Notes', ids: ['trackSpeed', 'laneColours', 'laneShapes'] },
      { title: 'Timing', ids: ['calibrate', 'offsetMs'] },
      { title: 'Replays', ids: ['replays', 'replayLimit', 'deleteReplays'] },
    ],
  },
  controls: {
    topics: ['lanes', 'controller', 'touch'],
    sections: [
      { title: 'Keys and buttons for playing', ids: ['keys5', 'pad5', 'keys4', 'pad4', 'overdrive', 'shortcuts'] },
      { title: 'Controller', ids: ['connected', 'glyphs', 'rumble'] },
      { title: 'Touch', ids: ['touchHaptics', 'touchOverdriveSide'] },
      {
        title: 'When it rumbles',
        more: true,
        ids: ['rumbleHits', 'rumbleMisses', 'rumbleSustains', 'rumbleOverdrive', 'testRumble', 'ps5Haptics', 'lightbar'],
      },
    ],
  },
  sound: {
    topics: ['audio'],
    sections: [
      { title: 'How loud', ids: ['volume', 'musicVolume', 'sfxVolume', 'testSound'] },
      { title: 'Where it plays', ids: ['outputDevice'] },
      { title: 'When it plays', ids: ['songPreviews', 'muteUnfocused'] },
    ],
  },
  picture: {
    topics: ['video'],
    sections: [
      { title: 'Screen', ids: ['displayMode', 'uiScale', 'motion'] },
      { title: 'Main menu', ids: ['editTab'] },
      { title: 'Stage', ids: ['preset', 'fpsCap'] },
      {
        title: 'Stage details',
        more: true,
        ids: ['resolution', 'dynamicResolution', 'antialias', 'glow', 'crowd', 'beams', 'lights', 'effects'],
      },
    ],
  },
  online: {
    topics: ['online', 'advanced'],
    sections: [
      { title: 'You', ids: ['serverInfo', 'identityInfo', 'identityName', 'identityExport', 'identityImport'] },
      { title: 'What I share', ids: ['postScores', 'shareRuns', 'shareLibrary', 'shareSongs'] },
      { title: 'Other players’ songs', ids: ['serverSongs', 'streamQuality'] },
      { title: 'From the server', ids: ['serverContent', 'characterQuality', 'soundwaveShading'] },
      { title: 'Discord', ids: ['discordStatus', 'discordJoin'] },
    ],
  },
  library: {
    topics: ['advanced'],
    sections: [
      { title: 'Updates', ids: ['version', 'checkForUpdates', 'checkUpdates'] },
      { title: 'Move my library', ids: ['exportLibrary', 'importLibrary'] },
      { title: 'Getting songs ready', ids: ['analyzeAtOnce', 'stemModel', 'analysisDevice'] },
      { title: 'Start over', more: true, ids: ['deleteEverything'] },
    ],
  },
};
/** The settings changed most, right on the start page, and what they are called there. */
const QUICK: { id: string; group: Group; label: string }[] = [
  { id: 'volume', group: 'sound', label: 'Song volume' },
  { id: 'trackSpeed', group: 'playing', label: 'Note speed' },
  { id: 'offsetMs', group: 'playing', label: 'Timing' },
  // A browser has no window to choose for: there the size of the text takes its place.
  { id: inDesktopApp() ? 'displayMode' : 'uiScale', group: 'picture', label: inDesktopApp() ? 'Window' : 'Text size' },
];

function sectionsOf(page: Page, c: Ctx): Section[] {
  if (page === 'shortcuts') return buildRows('shortcuts', c);
  const { topics, sections } = LAYOUT[page];
  const rows = new Map(topics.flatMap((t) => buildRows(t, c)).flatMap((sec) => sec.rows.map((r) => [r.id, r] as const)));
  return sections
    .map(({ title, more, ids }) => ({ title, more, rows: ids.flatMap((id) => rows.get(id) ?? []) }))
    .filter((s) => s.rows.length);
}

type KeyGroup = 'keys4' | 'keys5' | 'overdriveKey';
type PadGroup = 'pad4' | 'pad5' | 'padOverdrive';
type Binding =
  | { kind: 'key'; group: KeyGroup; index: number }
  | { kind: 'pad'; group: PadGroup; index: number }
  /** A shortcut (see input/bindings): its key, controller button or mouse button. */
  | { kind: 'cmd'; id: string; input: 'key' | 'pad' | 'mouse' };

const RESERVED = new Set(['Escape', 'Enter', 'Tab']);

/** The settings that Restore defaults puts back, page by page. */
const FIELDS: Record<Page, readonly (keyof Settings)[]> = {
  playing: ['trackSpeed', 'laneColours', 'laneShapes', 'offsetMs', 'replays', 'replayLimit'],
  controls: [
    ...(['keys4', 'keys5', 'overdriveKey', 'pad4', 'pad5', 'padOverdrive', 'glyphs', 'touchHaptics', 'touchOverdriveSide'] as const),
    ...(['rumble', 'rumbleHits', 'rumbleMisses', 'rumbleSustains', 'rumbleOverdrive', 'ps5Haptics', 'lightbar'] as const),
  ],
  shortcuts: ['bindings'],
  sound: ['volume', 'musicVolume', 'sfxVolume', 'songPreviews', 'muteUnfocused', 'outputDevice', 'outputDeviceName'],
  picture: ['graphics', 'displayMode', 'uiScale', 'motion', 'editTab'],
  online: [
    'postScores',
    'shareRuns',
    'discordJoin',
    'discordStatus',
    'shareSongs',
    'shareLibrary',
    'serverSongs',
    'streamQuality',
    'serverContent',
    'characterQuality',
    'soundwaveShading',
  ],
  library: ['checkUpdates', 'analyzeAtOnce'],
};

interface Option {
  value: string;
  label: string;
  help?: string;
}
interface Cap {
  id: string;
  name: string;
  content: ReactNode;
  lane?: number;
  listening?: boolean;
  bind?(): void;
}
interface Base {
  id: string;
  label: string;
  help: string;
  disabled?: boolean;
}
export type Row =
  | (Base & { kind: 'choice'; value: string; options: Option[]; set(v: string): void; /** What the choice looks like. */ art?: ReactNode })
  | (Base & { kind: 'slider'; value: number; min: number; max: number; step: number; format(v: number): string; set(v: number): void })
  | (Base & { kind: 'action'; button: string; run(): void; note?: ReactNode; danger?: boolean; /** Worth doing now. */ main?: boolean })
  | (Base & { kind: 'keys'; caps: Cap[]; /** One cap per lane, not a key, a button and a mouse button. */ lanes?: boolean })
  | (Base & { kind: 'text'; value: string; set(v: string): void; note?: ReactNode })
  | (Base & { kind: 'info'; body: ReactNode });
export interface Section {
  title: string;
  rows: Row[];
  /** Tucked away behind its name until asked for. */
  more?: boolean;
}

/** Stage options that follow the Quality preset: they differ from the defaults whenever it does. */
const FOLLOWS_QUALITY = new Set(['resolution', 'dynamicResolution', 'fpsCap', 'antialias', 'glow', 'crowd', 'beams', 'lights', 'effects']);

/** How a setting's value reads. */
function valueText(row: Row): string {
  if (row.kind === 'slider') return row.format(row.value);
  if (row.kind === 'choice') return row.options.find((o) => o.value === row.value)?.label ?? '';
  return '';
}

/** Swaps when the input is already used in the same layout, so every lane keeps one input. */
function assign(list: string[], index: number, input: string): string[] {
  const out = [...list];
  const existing = out.indexOf(input);
  if (existing >= 0) out[existing] = out[index];
  out[index] = input;
  return out;
}

export const ON_OFF: Option[] = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
];
const LEVELS: Option[] = [
  { value: 'off', label: 'Off' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];
const PRESET_LABEL: Record<Exclude<GraphicsPreset, 'auto' | 'custom'>, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
};
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function SettingsScreen({ settings, model, device, onChange, onBack, inSong = false, onReplaysDeleted, onOnline }: Props) {
  /** The page that is open; null is the start page. */
  const [page, setPage] = useState<Page | null>(null);
  /** The sections of the open page that were asked for (see LAYOUT's `more`). */
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  /** The card that is lit on the start page. */
  const [lit, setLit] = useState<Group>('playing');
  /** A setting that was just led to from the search: it lights up for a moment. */
  const [pointed, setPointed] = useState<string | null>(null);
  /** What is looked for: with something here, the list holds the settings found in every group. */
  const [query, setQuery] = useState('');
  /** The group the found settings are narrowed to. */
  const [only, setOnly] = useState<Group | null>(null);
  const searching = !!query.trim();
  const searchField = useRef<HTMLInputElement>(null);
  const [binding, setBinding] = useState<Binding | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  /** Asking whether to put the open page's settings back to their defaults. */
  const [askReset, setAskReset] = useState(false);
  /** Asking whether to delete every saved replay. */
  const [askReplays, setAskReplays] = useState(false);
  const library = useLibraryBackup(settings);
  const update = useSyncExternalStore(updates.subscribe, updates.snapshot);
  const [updateOpen, setUpdateOpen] = useState(false);
  // A check that found nothing new says so on its button for a few seconds, then the button is
  // ready to check again.
  const [upToDate, setUpToDate] = useState(false);
  const updateWas = useRef(update.state);
  useEffect(() => {
    const was = updateWas.current;
    updateWas.current = update.state;
    if (was !== 'checking' || update.state !== 'current') return;
    setUpToDate(true);
    const done = window.setTimeout(() => setUpToDate(false), 3000);
    return () => {
      clearTimeout(done);
      setUpToDate(false);
    };
  }, [update.state]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const set = (patch: Partial<Settings>) => onChange({ ...settingsRef.current, ...patch });
  const hints = useHints(settings);
  const snap = usePads();
  // Plain ground, so the settings are all there is to look at; a paused song stays in view behind.
  useStageCovered(!inSong);

  /** Where the focus goes once what was opened is there: the element, or the first control in it. */
  const goTo = useRef<string | null>(null);
  const open = (to: Page | null, focus: string | null) => {
    setPage(to);
    setShown(new Set());
    setQuery('');
    setOnly(null);
    setBinding(null);
    setActiveId(null);
    setPointed(null);
    goTo.current = focus;
  };
  useEffect(() => {
    const el = goTo.current ? document.querySelector<HTMLElement>(goTo.current) : null;
    goTo.current = null;
    if (!el) return;
    if (el.matches('.set-row')) el.scrollIntoView({ block: 'center' });
    if (!usesFocus(getInputMode())) return;
    if (el.matches('button, [tabindex="0"]')) focusEl(el, false);
    else focusStart(el);
  });
  // On a narrow screen the row of groups scrolls: keep the open one in view.
  useEffect(() => {
    document.querySelector('.set-tabs .tab.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [page, only, searching]);
  const turnTab = useRef<(d: number) => void>(() => {});
  useEffect(() => {
    const onTab = (e: Event) => turnTab.current((e as CustomEvent<number>).detail);
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  /** Sets (or with null, clears) a shortcut's key, button or mouse button, keeping only what differs from its default. */
  const setShortcut = useCallback(
    (id: string, input: 'key' | 'pad' | 'mouse', value: string | null) => {
      const s = settingsRef.current;
      const def = COMMANDS.find((c) => c.id === id)!;
      const entry = { ...s.bindings[id], [input]: value };
      if (value === (input === 'key' ? (def.key ?? null) : input === 'pad' ? (def.pad ?? null) : (def.mouse ?? null))) delete entry[input];
      const next: BindingOverrides = { ...s.bindings, [id]: entry };
      if (!Object.keys(entry).length) delete next[id];
      onChange({ ...s, bindings: next });
      setBinding(null);
    },
    [onChange],
  );

  // A key press completes a key binding; Esc cancels the prompt. Nothing else hears the key.
  useEffect(() => {
    if (!binding) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') return setBinding(null);
      if (binding.kind === 'cmd') {
        // Backspace clears; Ctrl, Alt and Shift wait for the key they go with.
        if (e.code === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey)
          return setShortcut(binding.id, binding.input, null);
        if (binding.input !== 'key' || MODIFIER_CODES.has(e.code) || RESERVED.has(e.code)) return;
        return setShortcut(binding.id, 'key', chordOf(e));
      }
      if (binding.kind !== 'key' || RESERVED.has(e.code)) return;
      const s = settingsRef.current;
      if (binding.group === 'overdriveKey') onChange({ ...s, overdriveKey: e.code });
      else onChange({ ...s, [binding.group]: assign(s[binding.group], binding.index, e.code) });
      setBinding(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [binding, onChange, setShortcut]);

  // A shortcut's controller button: the next one pressed after everything was let go. Back cancels;
  // confirm and the directions stay the menus' own.
  useEffect(() => {
    if (binding?.kind !== 'cmd' || binding.input !== 'pad') return;
    let armed = !pads.anyHeld();
    return pads.capture((e) => {
      if (!e.down) {
        if (!pads.anyHeld()) armed = true;
        return true;
      }
      const style = resolveStyle(settingsRef.current.glyphs, pads.snapshot().family);
      if (e.input === backInput(style)) {
        setBinding(null);
        return true;
      }
      if (!armed || e.input === SYSTEM_INPUT || e.input === confirmInput(style) || /^(b1[2-5]|a[01][+-])$/.test(e.input)) return true;
      setShortcut(binding.id, 'pad', e.input);
      return true;
    });
  }, [binding, onChange, setShortcut]);

  // A shortcut's mouse button: the middle, back or forward button. A left click elsewhere cancels.
  useEffect(() => {
    if (binding?.kind !== 'cmd' || binding.input !== 'mouse') return;
    const onDown = (e: MouseEvent) => {
      const input = mouseInput(e.button);
      if (input) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setShortcut(binding.id, 'mouse', input);
      } else if (e.button === 0 && !(e.target as Element | null)?.closest?.('.keycap.listening')) setBinding(null);
    };
    // The press that chose the cap must not end the prompt.
    const start = window.setTimeout(() => window.addEventListener('mousedown', onDown, true), 0);
    return () => {
      clearTimeout(start);
      window.removeEventListener('mousedown', onDown, true);
    };
  }, [binding, onChange, setShortcut]);

  // Controller binding prompt: the next input pressed after everything was let go.
  useEffect(() => {
    if (binding?.kind !== 'pad') return;
    let armed = !pads.anyHeld();
    return pads.capture((e) => {
      if (!e.down) {
        if (!pads.anyHeld()) armed = true;
        return true;
      }
      if (e.input === PAUSE_INPUT) {
        setBinding(null);
        return true;
      }
      if (!armed || e.input === SYSTEM_INPUT) return true;
      const s = settingsRef.current;
      if (binding.group === 'padOverdrive') onChange({ ...s, padOverdrive: e.input });
      else onChange({ ...s, [binding.group]: assign(s[binding.group], binding.index, e.input) });
      setBinding(null);
      return true;
    });
  }, [binding, onChange, setShortcut]);

  // A PS5 controller gets 3D haptics when the desktop app can reach it (USB); say which it is.
  const ps5 = snap.pads.some((p) => p.family === 'ps5');
  const [haptics, setHaptics] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ps5 || (page !== 'controls' && !searching)) return setHaptics(null);
    let live = true;
    const check = () => void dualSenseHaptics().then((ok) => live && setHaptics(ok));
    check();
    const timer = setInterval(check, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [ps5, page, searching]);

  // A PlayStation controller's light bar can be set by the desktop app over USB; say which it is.
  const playstation = snap.pads.some((p) => p.family === 'ps5' || p.family === 'ps4');
  const [lights, setLights] = useState<LightPad[] | null>(null);
  useEffect(() => {
    if (!playstation || (page !== 'controls' && !searching)) return setLights(null);
    let live = true;
    const check = () => void lightPads().then((found) => live && setLights(found));
    check();
    const timer = setInterval(check, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [playstation, page, searching]);

  // The audio outputs, kept current while the Sound page is open (plugging one in changes the list).
  const [outputs, setOutputs] = useState<OutputList>({ devices: [], listed: false });
  const [outputsRefused, setOutputsRefused] = useState(false);
  useEffect(() => {
    if ((page !== 'sound' && !searching) || !canPickOutput()) return;
    let live = true;
    const load = () => void listOutputs().then((o) => live && setOutputs(o));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => {
      live = false;
      navigator.mediaDevices.removeEventListener('devicechange', load);
    };
  }, [page, searching]);
  const askOutputs = async () => {
    const ok = await allowOutputList();
    setOutputsRefused(!ok);
    if (ok) setOutputs(await listOutputs());
  };

  const me = useSyncExternalStore(identityStore.subscribe, identityStore.snapshot);
  useEffect(() => void identityStore.load(), []);
  const [identityDialog, setIdentityDialog] = useState<'export' | 'import' | null>(null);

  const resetPage = (p: Page) => {
    const patch: Partial<Settings> = {};
    for (const f of FIELDS[p]) (patch as Record<string, unknown>)[f] = structuredClone(DEFAULT_SETTINGS[f]);
    // An offset that is not the player's any more was not found by tapping either.
    if (p === 'playing') patch.calibratedOn = null;
    set(patch);
  };

  const ctx: Ctx = {
    settings,
    set,
    binding,
    setBinding,
    snap,
    haptics,
    lights,
    model,
    device,
    library,
    update,
    upToDate,
    showUpdate: () => setUpdateOpen(true),
    calibrate: () => setCalibrating(true),
    deleteReplays: () => setAskReplays(true),
    openShortcuts: () => open('shortcuts', '.set-list'),
    inSong,
    outputs,
    outputsRefused,
    askOutputs: () => void askOutputs(),
    identity: me,
    openIdentity: setIdentityDialog,
    onOnline,
  };
  const came: Ctx = { ...ctx, settings: DEFAULT_SETTINGS };

  // What is on screen: the start page's few, a page's sections, or what was found on all of them.
  const placed = (p: Page, c: Ctx): Placed[] => {
    const shortcut = p === 'shortcuts';
    return sectionsOf(p, c).flatMap((sec) =>
      sec.rows
        // The keys that open a group carry the group's name, and the search shows the group itself.
        .filter((row) => !shortcut || !GROUPS.some((g) => row.id === `settings.${g.id}`))
        .map((row) => ({
          // Away from its page, a shortcut says where it works.
          row: shortcut && !row.help ? { ...row, help: sec.title } : row,
          group: groupOf(p),
          where: `${shortcut ? 'Shortcuts' : infoOf(p).name} ${sec.title}`,
          shortcut,
        })),
    );
  };
  const pages: Page[] = [...GROUPS.map((g) => g.id), 'shortcuts'];
  const everything = searching ? pages.flatMap((p) => placed(p, ctx)) : [];
  const found = searching ? findSettings(everything, query) : [];
  const foundIn = GROUPS.filter((g) => found.some((f) => f.group === g.id));
  const narrowed = foundIn.length > 1 && foundIn.some((g) => g.id === only) ? only : null;
  const foundShown = found.filter((f) => !narrowed || f.group === narrowed);
  const sections = searching || !page ? [] : sectionsOf(page, ctx);
  const quick =
    searching || page
      ? []
      : QUICK.flatMap((q) => {
          const row = sectionsOf(q.group, ctx)
            .flatMap((s) => s.rows)
            .find((r) => r.id === q.id);
          return row ? [{ ...row, label: q.label }] : [];
        });
  const rows = searching ? foundShown.map((f) => f.row) : page ? sections.flatMap((s) => s.rows) : quick;
  const active = rows.find((r) => r.id === activeId);

  // The same rows with the settings the game came with say what each one's default is.
  const defaultsOf = (list: Page[]) =>
    new Map(list.flatMap((p) => sectionsOf(p, came).flatMap((sec) => sec.rows)).map((r) => [r.id, r] as const));
  const defaults = defaultsOf(searching || !page ? GROUPS.map((g) => g.id) : page === 'shortcuts' ? [] : [page]);
  /** A setting's default, where the player has it another way (null otherwise). */
  const changedFrom = (row: Row): Row | null => {
    const def = defaults.get(row.id);
    if (!def || row.disabled || FOLLOWS_QUALITY.has(row.id)) return null;
    if (row.kind === 'choice' && def.kind === 'choice') return row.value === def.value ? null : def;
    if (row.kind === 'slider' && def.kind === 'slider') return Math.abs(row.value - def.value) < row.step / 2 ? null : def;
    return null;
  };
  const putBack = (row: Row, def: Row) => {
    playSfx('toggle-off');
    if (row.kind === 'choice' && def.kind === 'choice') row.set(def.value);
    else if (row.kind === 'slider' && def.kind === 'slider') row.set(def.value);
  };
  const activeDefault = active ? changedFrom(active) : null;
  const changedIn = (g: Group) =>
    sectionsOf(g, ctx)
      .flatMap((s) => s.rows)
      .filter(changedFrom).length;
  const pageChanged = !!page && !searching && FIELDS[page].some((f) => JSON.stringify(settings[f]) !== JSON.stringify(DEFAULT_SETTINGS[f]));

  /** Where a group stands, on its card: what a player would open it to find out. */
  const stateOf = (g: Group): { text: string; warn?: boolean } => {
    switch (g) {
      case 'playing':
        return { text: isCalibrated(settings) || settings.offsetMs ? 'Timing set' : 'Timing not set yet' };
      case 'controls':
        return { text: snap.pads.length ? 'Controller connected' : 'No controller' };
      case 'sound':
        return { text: `Songs at ${pct(settings.volume)}` };
      case 'picture':
        return { text: `Stage: ${settings.graphics.preset[0].toUpperCase()}${settings.graphics.preset.slice(1)}` };
      case 'online':
        return !me ? { text: 'Not signed in' } : me.backedUp ? { text: 'Backed up' } : { text: 'Not backed up', warn: true };
      case 'library':
        return update.state === 'available'
          ? { text: `Update ${update.version}`, warn: true }
          : { text: update.state === 'current' ? 'Up to date' : `Version ${APP_VERSION}` };
    }
  };

  /** Shows a found setting in its place, among the others of its group. */
  const showPlace = (id: string) => {
    const p = pages.find((x) => sectionsOf(x, ctx).some((sec) => sec.rows.some((r) => r.id === id)));
    if (!p) return;
    const tucked = sectionsOf(p, ctx).find((sec) => sec.more && sec.rows.some((r) => r.id === id));
    open(p, `[data-row="${id}"]`);
    if (tucked) setShown(new Set([tucked.title]));
    setPointed(id);
  };

  const back = () => {
    if (searching) return leaveSearch();
    if (page === 'shortcuts') return open('controls', '[data-row="shortcuts"]');
    if (page) return open(null, `#group-${page}`);
    onBack();
  };
  /** Back from the settings found to the page that was open. */
  const leaveSearch = () => {
    setQuery('');
    setOnly(null);
    setActiveId(null);
    searchField.current?.blur();
    goTo.current = page ? '.set-list' : '.quick';
  };

  // The tab buttons (Q and E, the shoulder buttons): the next group; what was found, group by group;
  // on the start page the settings in its top row, whose own left and right change them.
  turnTab.current = (d) => {
    if (document.querySelector('.calib-card')) return;
    const step = <T,>(list: T[], at: T) => list[(list.indexOf(at) + d + list.length) % list.length];
    if (!searching && !page) {
      const cards = [...document.querySelectorAll<HTMLElement>('.quick .set-row')];
      const at = cards.indexOf(document.activeElement as HTMLElement);
      const next = cards[at < 0 ? (d > 0 ? 0 : cards.length - 1) : (at + d + cards.length) % cards.length];
      if (next) focusEl(next);
      return;
    }
    if (searching && foundIn.length < 2) return;
    playSfx('tab');
    menuPulse(d < 0 ? 'tab-left' : 'tab-right');
    if (searching) {
      setOnly(step<Group | null>([null, ...foundIn.map((g) => g.id)], narrowed));
      goTo.current = '.set-list';
    } else
      open(
        step(
          GROUPS.map((g) => g.id),
          groupOf(page!),
        ),
        '.set-list',
      );
  };

  useActions([
    { id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', run: back },
    { id: 'search', label: 'Search', icon: Search, ...keysOf('settings.search'), bar: false, run: () => searchField.current?.focus() },
    ...(active && activeDefault
      ? [
          {
            id: 'reset-one',
            label: `Back to ${valueText(activeDefault)}`,
            icon: Undo2,
            ...keysOf('settings.resetOne'),
            sfx: 'none' as const,
            run: () => putBack(active, activeDefault),
          },
        ]
      : []),
    ...(searching && active
      ? [{ id: 'show', label: 'Show in its group', icon: ArrowRight, ...keysOf('settings.show'), run: () => showPlace(active.id) }]
      : []),
    ...(pageChanged
      ? [{ id: 'reset', label: 'Restore defaults', icon: RotateCcw, ...keysOf('settings.reset'), bar: false, run: () => setAskReset(true) }]
      : []),
    ...(inSong
      ? []
      : [
          {
            id: 'timing',
            label: 'Find my timing',
            icon: Timer,
            ...keysOf('settings.timing'),
            bar: false,
            run: () => setCalibrating(true),
          },
        ]),
    ...(searching
      ? []
      : GROUPS.map((g) => ({
          id: `open-${g.id}`,
          label: g.name,
          icon: ArrowRight,
          ...keysOf(`settings.${g.id}`),
          bar: false,
          run: () => open(g.id, '.set-list'),
        }))),
  ]);

  const tabRow = useSlide<HTMLDivElement>(`${searching}|${page}|${narrowed}|${foundIn.length}`);
  const group = page ? infoOf(page) : null;
  const title = searching ? 'Search' : page === 'shortcuts' ? 'Shortcuts' : (group?.name ?? 'Settings');
  const rowView = (row: Row, extra: Partial<Parameters<typeof RowView>[0]> = {}) => {
    const def = changedFrom(row);
    return (
      <RowView
        key={row.id}
        row={row}
        active={activeId === row.id}
        touch={hints.mode === 'touch'}
        from={def ? valueText(def) : undefined}
        onPutBack={def ? () => putBack(row, def) : undefined}
        pointed={pointed === row.id}
        onActive={() => setActiveId(row.id)}
        {...extra}
      />
    );
  };
  const chip = (g: Group) => {
    const s = stateOf(g);
    return <span className={`set-state-chip ${s.warn ? 'warn' : ''}`}>{s.text}</span>;
  };

  return (
    <div className="page settings">
      <header className="page-head settings-head">
        <PageBack hints={hints} onBack={back} />
        <h1 className="page-title">{title}</h1>
        <div className="head-end">
          <label className="find white set-search" data-ring-box>
            {hints.mode === 'keyboard' || hints.mode === 'mouse' ? (
              <Hint {...keysOf('settings.search')} {...hints} />
            ) : (
              <Search strokeWidth={ICON_STROKE} aria-hidden />
            )}
            <input
              ref={searchField}
              type="search"
              value={query}
              placeholder="Search all settings"
              aria-label="Search all settings"
              spellCheck={false}
              autoComplete="off"
              enterKeyHint="search"
              onChange={(e) => (setQuery(e.target.value), setOnly(null), setActiveId(null))}
              onKeyDown={(e) => {
                // On to the first setting found.
                if (!searching || (e.key !== 'Enter' && e.key !== 'ArrowDown')) return;
                e.preventDefault();
                const list = document.querySelector('.set-list');
                if (list) focusStart(list);
              }}
            />
            {query && (
              <button type="button" className="icon-btn small" aria-label="Clear search" data-nav-skip onClick={leaveSearch}>
                <X strokeWidth={ICON_STROKE} />
              </button>
            )}
          </label>
        </div>
      </header>

      {(searching ? foundIn.length > 1 : page) && (
        <div className="tabs set-tabs">
          <Hint {...keysOf('menus.tabPrev')} {...hints} />
          <div
            className="tab-row slide"
            role="tablist"
            aria-label={searching ? 'Where to look' : 'Groups of settings'}
            ref={tabRow}
            data-nav-group="tabs"
          >
            <span className="sel" aria-hidden />
            {(searching ? [null, ...foundIn] : GROUPS).map((g) => {
              const on = searching ? narrowed === (g?.id ?? null) : group?.id === g?.id;
              return (
                <button
                  key={g?.id ?? 'all'}
                  type="button"
                  role="tab"
                  id={`tab-${g?.id ?? 'all'}`}
                  aria-selected={on}
                  aria-controls="settings-panel"
                  data-on={on}
                  className={`tab ${on ? 'on' : ''}`}
                  onClick={() => (searching ? setOnly(g?.id ?? null) : open(g!.id, null))}
                >
                  <span className="tab-label">
                    {g ? (g.short ?? g.name) : 'All'}
                    {searching && <span className="tab-count">{g ? found.filter((f) => f.group === g.id).length : found.length}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <Hint {...keysOf('menus.tabNext')} {...hints} />
        </div>
      )}

      {searching ? (
        <div className="set-list found" key="found" id="settings-panel" role="region" aria-label="Settings found" data-nav-group="settings">
          {!found.length && (
            <div className="set-none">
              <p className="set-none-title">Nothing for “{query.trim()}”</p>
              <p>Try what bothers you, in a word or two:</p>
              <div className="set-tries">
                {['late', 'stutter', 'quiet', 'tiny', 'rumble', 'privacy'].map((w) => (
                  <button key={w} type="button" className="btn small" onClick={() => setQuery(w)}>
                    {w}
                  </button>
                ))}
              </div>
            </div>
          )}
          {found.length > 0 && foundIn.length < 2 && <h2 className="set-heading">{found.length} found</h2>}
          <div className="set-section" data-autofocus>
            {!narrowed &&
              found.length > 0 &&
              GROUPS.filter((g) => namesGroup(g.name, query)).map((g) => (
                <button key={g.id} type="button" className="set-more" onClick={() => open(g.id, '.set-list')}>
                  <b>
                    <Lit text={g.name} query={query} />
                  </b>
                  <span>{g.about}</span>
                  <i>Open all of it</i>
                </button>
              ))}
            {foundShown.map((f) =>
              rowView(f.row, {
                query,
                tag: f.shortcut ? 'Shortcuts' : (infoOf(f.group as Group).short ?? infoOf(f.group as Group).name),
                onShow: () => showPlace(f.row.id),
              }),
            )}
          </div>
        </div>
      ) : page && group ? (
        <div className="settings-body" key="page">
          <aside className={`set-side poster ${group.dusk ? 'dusk' : page === 'playing' ? 'lit' : ''}`}>
            <Grooves />
            <div className="set-side-text">
              <h2 className="tile-title">{group.name}</h2>
              <p className="tile-cap">{group.about}</p>
              {chip(group.id)}
            </div>
            {/* Every group's figure stays in place and only the one in view changes: a picture put there
                anew on each switch would be blank for a moment, which flickers. */}
            <div className="set-side-art" aria-hidden>
              {FIGURES.map((who) => (
                <Figure key={who} who={who} still={who !== group.who} className={who === group.who ? 'on' : ''} />
              ))}
              {!group.who && <CoverFan />}
            </div>
            <button
              type="button"
              className="btn set-reset"
              data-action="reset"
              data-nav-skip
              disabled={!pageChanged}
              onClick={() => setAskReset(true)}
            >
              Restore defaults
              <Hint {...keysOf('settings.reset')} {...hints} />
            </button>
          </aside>
          <div
            className="set-list"
            key={page}
            id="settings-panel"
            role="tabpanel"
            aria-labelledby={`tab-${group.id}`}
            data-nav-group="settings"
          >
            {page === 'shortcuts' && (
              <p className="set-intro">Select the key, controller button or mouse button to change, then press the one to use instead.</p>
            )}
            {sections.map((sec, i) =>
              sec.more && !shown.has(sec.title) ? (
                <button
                  key={sec.title}
                  type="button"
                  className="set-more"
                  onClick={() => {
                    setShown(new Set(shown).add(sec.title));
                    goTo.current = `[data-section="${sec.title}"]`;
                  }}
                >
                  <b>{sec.title}</b>
                  <span>
                    {sec.rows.length} more, for the few who change {sec.rows.length > 1 ? 'them' : 'it'}
                  </span>
                  <i>Show</i>
                </button>
              ) : (
                <section key={sec.title} className="set-section" data-section={sec.title} data-autofocus={i === 0 ? '' : undefined}>
                  <h2 className="set-heading">{sec.title}</h2>
                  {sec.rows.map((row) => rowView(row))}
                </section>
              ),
            )}
          </div>
        </div>
      ) : (
        <div className="set-hub" key="hub">
          <h2 className="set-heading">
            Changed most
            <Hint {...keysOf('menus.tabPrev')} {...hints} />
            <Hint {...keysOf('menus.tabNext')} {...hints} />
          </h2>
          <div className="quick" data-nav-group="quick" data-autofocus>
            {quick.map((row) => (
              <div key={row.id} className="quick-card">
                {rowView(row)}
                {row.id === 'offsetMs' && !inSong && (
                  <button
                    type="button"
                    className="btn small quick-tap"
                    data-action="timing"
                    data-nav-skip
                    onClick={() => setCalibrating(true)}
                  >
                    Find it for me
                    <Hint {...keysOf('settings.timing')} {...hints} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <h2 className="set-heading">All settings</h2>
          <div className="set-tiles" data-nav-group="groups">
            {GROUPS.map((g) => {
              const n = changedIn(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  id={`group-${g.id}`}
                  data-action={`open-${g.id}`}
                  className={`poster set-tile ${lit === g.id ? 'lit' : ''} ${g.dusk ? 'dusk' : ''}`}
                  onFocus={() => setLit(g.id)}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setLit(g.id)}
                  onClick={() => open(g.id, '.set-list')}
                >
                  <Grooves />
                  {g.who ? <Figure who={g.who} still /> : <CoverFan />}
                  <span className="tile-text">
                    <span className="tile-title">{g.name}</span>
                    <span className="tile-cap">{g.about}</span>
                  </span>
                  {chip(g.id)}
                  <span className="set-tile-end">
                    {n > 0 && <span className="set-tile-n">{n} changed</span>}
                    <Hint {...keysOf(`settings.${g.id}`)} {...hints} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {askReset && page && (
        <Dialog title="Restore defaults" variant="card" closeLabel="Keep my settings" onClose={() => setAskReset(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Restore the defaults of {title}?</h2>
              <p className="hint">Everything on this page goes back to how the game came. The other pages stay as they are.</p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep my settings
                <EscHint />
              </button>
              <button
                type="button"
                className="btn wide"
                onClick={() => {
                  resetPage(page);
                  setAskReset(false);
                }}
              >
                Restore defaults
              </button>
            </div>
          )}
        </Dialog>
      )}
      {askReplays && (
        <Dialog title="Delete all replays" variant="card" closeLabel="Keep them" onClose={() => setAskReplays(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Delete all replays?</h2>
              <p className="hint">Every saved replay goes, the ones you kept too. Your best scores stay.</p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep them
                <EscHint />
              </button>
              <button
                type="button"
                className="btn danger wide"
                onClick={() => {
                  setAskReplays(false);
                  void deleteAllReplays()
                    .catch(() => {})
                    .then(() => onReplaysDeleted?.());
                }}
              >
                Delete all replays
              </button>
            </div>
          )}
        </Dialog>
      )}
      {/* Done out of sight (a file saved, a sign-in changed): a notification says so, not another window. */}
      {identityDialog && (
        <IdentityDialog kind={identityDialog} onClose={() => setIdentityDialog(null)} onDone={(text) => notify.success(text)} />
      )}
      {library.ui}
      {updateOpen && <UpdateCard settings={settings} onClose={() => setUpdateOpen(false)} />}
      {calibrating && (
        <Calibration
          onDone={(ms) => {
            setCalibrating(false);
            if (ms !== null) set({ offsetMs: ms, calibratedOn: settings.outputDevice });
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- */
/* Every setting, by topic                                                                       */

interface Ctx {
  settings: Settings;
  set(patch: Partial<Settings>): void;
  binding: Binding | null;
  setBinding(b: Binding): void;
  snap: ReturnType<typeof usePads>;
  haptics: boolean | null;
  /** The controllers with a light bar the desktop app found (null while it looks). */
  lights: LightPad[] | null;
  model: ModelStatus;
  device: AnalysisDevice | null;
  library: LibraryBackup;
  update: UpdateStatus;
  /** A check just found nothing new (for a few seconds after it). */
  upToDate: boolean;
  /** Opens the card that offers the update found. */
  showUpdate(): void;
  calibrate(): void;
  /** Asks whether to delete every saved replay. */
  deleteReplays(): void;
  openShortcuts(): void;
  inSong: boolean;
  outputs: OutputList;
  outputsRefused: boolean;
  askOutputs(): void;
  /** The player's identity (null before it is made), and the dialogs that back it up and bring it back. */
  identity: IdentityState | null;
  openIdentity(kind: 'export' | 'import'): void;
  onOnline?(): void;
}

/** The settings of a topic. LAYOUT says where on the pages each one stands. */
function buildRows(tab: Topic, c: Ctx): Section[] {
  const { settings: s, set } = c;
  if (tab === 'online') return onlineSections(s, set, c);
  const toggle = (id: string, label: string, help: string, value: boolean, change: (v: boolean) => void, disabled = false): Row => ({
    kind: 'choice',
    id,
    label,
    help,
    disabled,
    value: value ? 'on' : 'off',
    options: ON_OFF,
    set: (v) => change(v === 'on'),
  });

  if (tab === 'video') {
    const g = s.graphics;
    // Auto shows what it picked; touching any option turns that into a custom setup.
    const shown = resolveGraphics(g);
    const setG = (patch: Partial<GraphicsSettings>) => set({ graphics: { ...shown, ...patch, preset: 'custom' } });
    const level = (id: 'crowd' | 'beams' | 'lights' | 'effects', label: string, help: string): Row => ({
      kind: 'choice',
      id,
      label,
      help,
      value: shown[id],
      options: LEVELS,
      set: (v) => setG({ [id]: v as Level }),
    });
    const presets: Option[] = [
      { value: 'auto', label: `Auto (${PRESET_LABEL[autoTier()]})`, help: 'Picked for this device’s graphics hardware.' },
      ...(['low', 'medium', 'high', 'ultra'] as const).map((p) => ({ value: p, label: PRESET_LABEL[p] })),
      ...(g.preset === 'custom' ? [{ value: 'custom', label: 'Custom', help: 'Your own mix of the options below.' }] : []),
    ];
    const display: Section[] = inDesktopApp()
      ? [
          {
            title: 'Display',
            rows: [
              {
                kind: 'choice',
                id: 'displayMode',
                label: 'Window',
                help: `${fullscreenShortcut()} switches to a window and back.`,
                value: s.displayMode,
                options: onMac()
                  ? [
                      {
                        value: 'fullscreen',
                        label: 'Fullscreen',
                        help: 'The game gets a space of its own, like any Mac app in full screen. Switching apps slides between spaces.',
                      },
                      {
                        value: 'borderless',
                        label: 'Borderless',
                        help: 'The game covers the whole screen and hides the menu bar and Dock, without a space of its own. Switching apps is instant.',
                      },
                      {
                        value: 'windowed',
                        label: 'Window',
                        help: 'A window with the usual close, minimize and full-screen buttons. Drag its top edge to move it.',
                      },
                    ]
                  : [
                      { value: 'fullscreen', label: 'Fullscreen', help: 'The game takes over the whole screen.' },
                      {
                        value: 'borderless',
                        label: 'Borderless',
                        help: 'Fills the screen too, and switching to other apps stays instant.',
                      },
                      {
                        value: 'windowed',
                        label: 'Window',
                        help: 'A window without a title bar. Drag its top edge to move it and its sides to resize it.',
                      },
                    ],
                set: (v) => set({ displayMode: v as DisplayMode }),
              },
            ],
          },
        ]
      : [];
    return [
      ...display,
      {
        title: 'Interface',
        rows: [
          {
            kind: 'slider',
            id: 'uiScale',
            label: 'Text and button size',
            help: 'Makes every menu larger or smaller. This page changes with it.',
            value: s.uiScale,
            min: 0.85,
            max: 1.3,
            step: 0.05,
            format: pct,
            set: (v) => set({ uiScale: v }),
          },
          {
            kind: 'choice',
            id: 'motion',
            label: 'Menu motion',
            help: 'How much the menus move.',
            value: s.motion,
            options: [
              { value: 'system', label: 'Like my device', help: 'Follows the reduced motion setting of your device.' },
              { value: 'full', label: 'Full', help: 'Screens slide, the focus ring travels, results count up.' },
              { value: 'reduced', label: 'Reduced', help: 'Changes appear in place without sliding or bouncing.' },
            ],
            set: (v) => set({ motion: v as MotionPref }),
          },
        ],
      },
      {
        title: 'Main menu',
        rows: [
          toggle(
            'editTab',
            'Edit tab',
            'Shows the Edit tab, where you change charts by hand. Hiding it keeps your edited charts, and songs still play them.',
            s.editTab,
            (editTab) => set({ editTab }),
          ),
        ],
      },
      {
        title: 'Stage',
        rows: [
          {
            kind: 'choice',
            id: 'preset',
            label: 'Stage quality',
            help: 'Does the game stutter? Pick a lower one. The notes always run at full quality.',
            value: g.preset,
            options: presets,
            set: (v) => set({ graphics: applyPreset(g, v as GraphicsPreset) }),
          },
          {
            kind: 'slider',
            id: 'resolution',
            label: 'Stage sharpness',
            help: 'Lower is faster and softer.',
            value: shown.resolution,
            min: 0.5,
            max: 1,
            step: 0.05,
            format: pct,
            set: (v) => setG({ resolution: v }),
          },
          toggle(
            'dynamicResolution',
            'Soften when it gets busy',
            'Lowers the sharpness for a moment, so the game stays smooth.',
            shown.dynamicResolution,
            (v) => setG({ dynamicResolution: v }),
          ),
          {
            kind: 'choice',
            id: 'fpsCap',
            label: 'Stage frame rate',
            help: 'How often the stage is redrawn. Lower saves battery. The notes are never held back.',
            value: String(shown.fpsCap),
            options: [
              { value: '0', label: 'No limit' },
              { value: '30', label: '30' },
              { value: '60', label: '60' },
              { value: '120', label: '120' },
            ],
            set: (v) => setG({ fpsCap: Number(v) as GraphicsSettings['fpsCap'] }),
          },
          toggle('antialias', 'Smooth edges', 'Removes jagged edges on the stage.', shown.antialias, (v) => setG({ antialias: v })),
          toggle('glow', 'Glow', 'A soft glow around bright lights.', shown.glow, (v) => setG({ glow: v })),
          level('crowd', 'Crowd', 'How many people fill the field.'),
          level('beams', 'Light beams', 'Moving beams in the haze.'),
          level('lights', 'Lights and bulbs', 'Washes, bulbs and glowing details.'),
          level('effects', 'Fireworks and smoke', 'On the big moments of a song.'),
        ],
      },
    ];
  }

  if (tab === 'audio') {
    const volume = (id: 'volume' | 'musicVolume' | 'sfxVolume', label: string, help: string): Row => ({
      kind: 'slider',
      id,
      label,
      help,
      value: s[id],
      min: 0,
      max: 1,
      step: 0.05,
      format: pct,
      set: (v) => set({ [id]: v }),
    });
    // Browsers add the USB id to a device's name: "Headset (046d:0a44)".
    const tidy = (label: string) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '');
    const outputRow = (): Row => {
      const base = { id: 'outputDevice', label: 'Speakers' };
      if (!canPickOutput()) {
        return {
          ...base,
          kind: 'info',
          help: 'This browser always plays through the system’s default output. To hear the game somewhere else, change the output in the system’s sound settings.',
          body: 'System default',
        };
      }
      if (!c.outputs.listed) {
        return {
          ...base,
          kind: 'action',
          button: 'Show devices',
          run: c.askOutputs,
          help: c.outputsRefused
            ? 'Microphone access was refused, so the outputs cannot be listed. The game plays through the system’s default output.'
            : 'The game plays through the system’s default output. To list speakers and headphones by name, the browser first asks for microphone access. The microphone is closed again at once and nothing is recorded.',
        };
      }
      const options: Option[] = [
        { value: '', label: 'System default', help: 'Follows the output the system is set to.' },
        ...c.outputs.devices.map((d) => ({ value: d.id, label: tidy(d.label) })),
      ];
      if (s.outputDevice && !options.some((o) => o.value === s.outputDevice)) {
        options.push({
          value: s.outputDevice,
          label: s.outputDeviceName || 'Unknown device',
          help: 'Not connected. The system default plays until it is back.',
        });
      }
      return {
        ...base,
        kind: 'choice',
        help: 'Songs, menu music and menu sounds all play here.',
        value: s.outputDevice,
        options,
        set: (v) => set({ outputDevice: v, outputDeviceName: v ? (options.find((o) => o.value === v)?.label ?? '') : '' }),
      };
    };
    return [
      {
        title: 'Volume',
        rows: [
          volume('volume', 'Songs', 'The songs you play, and their previews.'),
          volume('musicVolume', 'Menu music', 'The theme behind the menus.'),
          volume('sfxVolume', 'Menu sounds', 'Moving, pressing, and the fanfare after a song.'),
          {
            kind: 'action',
            id: 'testSound',
            label: 'Test the sound',
            help:
              s.sfxVolume > 0
                ? 'Plays a short fanfare, as loud as the menu sounds.'
                : 'The menu sounds are at 0%, so there is nothing to hear. Raise them first.',
            button: 'Play a sound',
            disabled: s.sfxVolume <= 0,
            run: () => playSfx('best'),
          },
        ],
      },
      {
        title: 'Menus',
        rows: [
          toggle(
            'songPreviews',
            'Song previews',
            'Plays part of a song while you rest on it in the library or on the Edit tab, or have its page open.',
            s.songPreviews,
            (v) => set({ songPreviews: v }),
          ),
        ],
      },
      {
        title: 'Output',
        rows: [
          outputRow(),
          toggle('muteUnfocused', 'Mute when I switch away', 'Silences the game while another window is in front.', s.muteUnfocused, (v) =>
            set({ muteUnfocused: v }),
          ),
        ],
      },
    ];
  }

  if (tab === 'game') {
    return [
      {
        title: 'Highway',
        rows: [
          {
            kind: 'slider',
            id: 'trackSpeed',
            label: 'Note speed',
            help: 'How fast notes come at you. Faster spreads busy parts out, slower gives you more time to read.',
            value: s.trackSpeed,
            min: TRACK_SPEED.min,
            max: TRACK_SPEED.max,
            step: TRACK_SPEED.step,
            format: (v) => `${v.toFixed(2)}x`,
            set: (v) => set({ trackSpeed: clampTrackSpeed(v) }),
          },
          {
            kind: 'choice',
            id: 'laneColours',
            label: 'Lane colours',
            help: '',
            value: s.laneColours,
            options: [
              { value: 'standard', label: 'Standard', help: 'Green, red, yellow, blue and orange.' },
              { value: 'redGreen', label: 'Red-green', help: 'Five colours that stay apart if you mix up red and green.' },
              { value: 'blueYellow', label: 'Blue-yellow', help: 'Five colours that stay apart if you mix up blue and yellow.' },
            ],
            art: <LaneSwatches colours={s.laneColours} shapes={s.laneShapes} />,
            set: (v) => set({ laneColours: v as Settings['laneColours'] }),
          },
          toggle(
            'laneShapes',
            'Lane shapes',
            'Every note also carries its lane’s shape: a dot, a triangle, a square, a cross or a diamond.',
            s.laneShapes,
            (v) => set({ laneShapes: v }),
          ),
        ],
      },
      {
        title: 'Timing',
        rows: [
          {
            kind: 'slider',
            id: 'offsetMs',
            label: 'Audio offset',
            help: 'Notes feel late? Move it right. Early? Move it left. Wireless speakers and TVs usually need more.',
            value: s.offsetMs,
            min: -200,
            max: 300,
            step: 5,
            format: (v) => `${v > 0 ? '+' : ''}${Math.round(v)} ms`,
            set: (v) => set({ offsetMs: Math.round(v) }),
          },
          {
            kind: 'action',
            id: 'calibrate',
            label: 'Find my timing',
            help: c.inSong
              ? 'Tap along to twenty clicks and the game sets the timing for you. Leave the song first.'
              : 'Tap along to twenty clicks and the game sets the timing for you. Do this once for every speaker or headset.',
            button: 'Start tapping',
            main: !isCalibrated(s),
            disabled: c.inSong,
            run: c.calibrate,
          },
        ],
      },
      {
        title: 'Replays',
        rows: [
          toggle(
            'replays',
            'Save my replays',
            'Every song you finish is saved, so you can watch it again on the Replays tab.',
            s.replays,
            (v) => set({ replays: v }),
          ),
          {
            kind: 'slider',
            id: 'replayLimit',
            label: 'How many to keep',
            help: 'The oldest go first, once you leave the settings. Replays you marked to keep always stay and do not count.',
            value: s.replayLimit,
            min: REPLAY_LIMIT.min,
            max: REPLAY_LIMIT.max,
            step: REPLAY_LIMIT.step,
            disabled: !s.replays,
            format: (v) => String(Math.round(v)),
            set: (v) => set({ replayLimit: clampReplayLimit(v) }),
          },
          {
            kind: 'action',
            id: 'deleteReplays',
            label: 'Delete all replays',
            help: 'The ones you marked to keep go too. It asks first.',
            button: 'Delete…',
            danger: true,
            run: c.deleteReplays,
          },
        ],
      },
    ];
  }

  if (tab === 'shortcuts' || tab === 'lanes') {
    const style: GlyphStyle = s.glyphs === 'auto' ? styleFor(c.snap.family) : s.glyphs;
    const listening = (id: string, input: 'key' | 'pad' | 'mouse') =>
      c.binding?.kind === 'cmd' && c.binding.id === id && c.binding.input === input;
    const none = <span className="dim">—</span>;
    const prompt =
      c.binding?.kind === 'cmd'
        ? c.binding.input === 'key'
          ? 'Press the key to use, with Ctrl, Alt or Shift if you like. Backspace clears it, Esc cancels.'
          : c.binding.input === 'pad'
            ? 'Press the button to use. Back cancels; Backspace on a keyboard clears it.'
            : 'Press the mouse’s middle, back or forward button. Backspace clears it, Esc cancels.'
        : '';
    const rowFor = (cmd: Command): Row => {
      const b = bound(cmd.id);
      const also = [...new Set((['key', 'pad', 'mouse'] as const).flatMap((k) => clashes(cmd.id, k)).map((o) => o.label))];
      const keyCap: Cap = cmd.fixedKey
        ? { id: 'key', name: `${cmd.label}: ${keyName(b.key ?? '')} (fixed)`, content: keyName(b.key ?? '') }
        : {
            id: 'key',
            name: `${cmd.label}, key: ${b.key ? keyName(b.key) : 'none'}`,
            listening: listening(cmd.id, 'key'),
            content: b.key ? keyName(b.key) : none,
            bind: () => c.setBinding({ kind: 'cmd', id: cmd.id, input: 'key' }),
          };
      return {
        kind: 'keys',
        id: cmd.id,
        label: cmd.label,
        help: [c.binding?.kind === 'cmd' && c.binding.id === cmd.id ? prompt : '', also.length ? `Also used by: ${also.join(', ')}.` : '']
          .join(' ')
          .trim(),
        caps: [
          keyCap,
          cmd.fixedPad
            ? {
                id: 'pad',
                name: `${cmd.label}: the controller's back button (fixed)`,
                content: <PadGlyph input={backInput(style)} style={style} />,
              }
            : {
                id: 'pad',
                name: `${cmd.label}, controller button`,
                listening: listening(cmd.id, 'pad'),
                content: b.pad ? <PadGlyph input={b.pad} style={style} /> : none,
                bind: () => c.setBinding({ kind: 'cmd', id: cmd.id, input: 'pad' }),
              },
          {
            id: 'mouse',
            name: `${cmd.label}, mouse button: ${b.mouse ? MOUSE_NAMES[b.mouse] : 'none'}`,
            listening: listening(cmd.id, 'mouse'),
            content: b.mouse ? MOUSE_NAMES[b.mouse].replace(' button', '') : none,
            bind: () => c.setBinding({ kind: 'cmd', id: cmd.id, input: 'mouse' }),
          },
        ],
      };
    };
    // A song's lanes and overdrive: a key and a controller button for each lane, in its colour.
    // Bound in their own settings (keys4/5, pad4/5); a key or button already in the row swaps places.
    const laneHelp =
      c.binding?.kind === 'key'
        ? 'Press the key to use. Esc cancels.'
        : c.binding?.kind === 'pad'
          ? 'Press a button, trigger or stick direction. The pause button or Esc cancels.'
          : 'Press one here, then the one you want instead.';
    const laneKey = (group: KeyGroup, index: number, code: string, lane?: number): Cap => ({
      id: `${group}${index}`,
      name: lane !== undefined ? `Lane ${lane + 1}: ${keyLabel(code)}` : `Overdrive: ${keyLabel(code)}`,
      lane,
      listening: c.binding?.kind === 'key' && c.binding.group === group && c.binding.index === index,
      content: keyLabel(code),
      bind: () => c.setBinding({ kind: 'key', group, index }),
    });
    const lanePad = (group: PadGroup, index: number, input: string, lane?: number): Cap => ({
      id: `${group}${index}`,
      name: lane !== undefined ? `Lane ${lane + 1}, controller button` : 'Overdrive, controller button',
      lane,
      listening: c.binding?.kind === 'pad' && c.binding.group === group && c.binding.index === index,
      content: <PadGlyph input={input} style={style} />,
      bind: () => c.setBinding({ kind: 'pad', group, index }),
    });
    const lanes: Row[] = [
      {
        kind: 'keys',
        lanes: true,
        id: 'keys5',
        label: 'Lane keys on Expert',
        help: `Five lanes. ${laneHelp}`,
        caps: s.keys5.map((k, i) => laneKey('keys5', i, k, i)),
      },
      {
        kind: 'keys',
        lanes: true,
        id: 'pad5',
        label: 'Lane buttons on Expert',
        help: `Five lanes. ${laneHelp}`,
        caps: s.pad5.map((b, i) => lanePad('pad5', i, b, i)),
      },
      {
        kind: 'keys',
        lanes: true,
        id: 'keys4',
        label: 'Lane keys on Easy to Hard',
        help: `Four lanes. ${laneHelp}`,
        caps: s.keys4.map((k, i) => laneKey('keys4', i, k, i)),
      },
      {
        kind: 'keys',
        lanes: true,
        id: 'pad4',
        label: 'Lane buttons on Easy to Hard',
        help: `Four lanes. ${laneHelp}`,
        caps: s.pad4.map((b, i) => lanePad('pad4', i, b, i)),
      },
      {
        kind: 'keys',
        id: 'overdrive',
        label: 'Overdrive',
        help: `Starts overdrive once the meter is a quarter full. ${laneHelp}`,
        caps: [laneKey('overdriveKey', 0, s.overdriveKey), lanePad('padOverdrive', 0, s.padOverdrive)],
      },
      {
        kind: 'action',
        id: 'shortcuts',
        label: 'Every other shortcut',
        help: 'Keys, controller buttons and mouse buttons for the menus, replays and the track editor.',
        button: 'Open the list',
        run: c.openShortcuts,
      },
    ];
    if (tab === 'lanes') return [{ title: '', rows: lanes }];
    return AREAS.map((a) => ({ title: a.label, rows: COMMANDS.filter((cmd) => cmd.area === a.id).map(rowFor) }));
  }

  if (tab === 'controller') {
    const detected = styleFor(c.snap.family);
    const none = !c.snap.pads.length;
    const ps5 = c.snap.pads.some((p) => p.family === 'ps5');
    const playstation = c.snap.pads.some((p) => p.family === 'ps5' || p.family === 'ps4');
    const lightNote = !inDesktopApp()
      ? 'It works in the desktop app with a USB cable.'
      : c.lights === null
        ? 'Checking the controller…'
        : c.lights.some((p) => p.usb)
          ? ''
          : 'It needs a USB cable: by Bluetooth, setting the light would stop the game reading the controller’s buttons.';
    return [
      {
        title: 'Controllers',
        rows: [
          {
            kind: 'info',
            id: 'connected',
            label: 'Connected',
            help: 'Press any button on a controller to wake it.',
            body: none ? (
              <span className="pill">None yet</span>
            ) : (
              <ul className="pad-list">
                {c.snap.pads.map((p) => (
                  <li key={p.index}>
                    <span className="pad-name">{p.name}</span>
                    {!p.standard && <span className="dim">Unusual layout: set its buttons above.</span>}
                  </li>
                ))}
              </ul>
            ),
          },
          {
            kind: 'choice',
            id: 'glyphs',
            label: 'Button symbols',
            help: 'Which controller’s symbols the game shows.',
            value: s.glyphs,
            options: [
              { value: 'auto', label: `Auto (${STYLE_LABEL[detected]})`, help: 'Matches the controller you used last.' },
              ...(['xbox', 'ps4', 'ps5', 'switch'] as const).map((v) => ({ value: v, label: STYLE_LABEL[v] })),
            ],
            set: (v) => set({ glyphs: v as Settings['glyphs'] }),
          },
        ],
      },
      {
        title: 'Rumble',
        rows: [
          {
            kind: 'choice',
            id: 'rumble',
            label: 'Rumble',
            help: 'How hard the controller shakes, in menus and songs.',
            value: s.rumble,
            options: [
              { value: 'off', label: 'Off' },
              { value: 'weak', label: 'Weak' },
              { value: 'strong', label: 'Strong' },
            ],
            set: (v) => set({ rumble: v as RumbleLevel }),
          },
          toggle(
            'rumbleHits',
            'On hits',
            'A pulse on every note you hit.',
            s.rumbleHits,
            (v) => set({ rumbleHits: v }),
            s.rumble === 'off',
          ),
          toggle(
            'rumbleMisses',
            'On misses',
            'A dull thud when you miss.',
            s.rumbleMisses,
            (v) => set({ rumbleMisses: v }),
            s.rumble === 'off',
          ),
          toggle(
            'rumbleSustains',
            'On held notes',
            'A hum while a long note is held.',
            s.rumbleSustains,
            (v) => set({ rumbleSustains: v }),
            s.rumble === 'off',
          ),
          toggle(
            'rumbleOverdrive',
            'In overdrive',
            'A pulse on every beat.',
            s.rumbleOverdrive,
            (v) => set({ rumbleOverdrive: v }),
            s.rumble === 'off',
          ),
          {
            kind: 'action',
            id: 'testRumble',
            label: 'Try the rumble',
            help: 'One pulse for each lane, left to right.',
            button: 'Try it',
            disabled: none || s.rumble === 'off',
            run: () => {
              const r = new Rumbler(s, 5, s.pad5);
              void r.test().then(() => setTimeout(() => r.dispose(), 5 * 160 + 600));
            },
          },
          ...(ps5
            ? [
                toggle(
                  'ps5Haptics',
                  'PS5 3D haptics',
                  `You feel each note on its own side. ${
                    c.haptics === null
                      ? 'Checking the controller…'
                      : c.haptics
                        ? ''
                        : inDesktopApp()
                          ? 'They need a USB cable: over Bluetooth the controller uses standard rumble.'
                          : 'They work in the desktop app with a USB cable: here the controller uses standard rumble.'
                  }`.trim(),
                  s.ps5Haptics,
                  (v) => set({ ps5Haptics: v }),
                  s.rumble === 'off',
                ),
              ]
            : []),
        ],
      },
      ...(playstation
        ? [
            {
              title: 'Light bar',
              rows: [
                toggle(
                  'lightbar',
                  'Light bar',
                  `Lights up in the colour of the lane you press, gold on a long streak and light blue in overdrive. ${lightNote}`.trim(),
                  s.lightbar,
                  (v) => set({ lightbar: v }),
                ),
              ],
            },
          ]
        : []),
    ];
  }

  if (tab === 'touch') {
    return [
      {
        title: 'Touch play',
        rows: [
          toggle('touchHaptics', 'Vibrate on every tap', 'On phones and tablets that can vibrate.', s.touchHaptics, (v) =>
            set({ touchHaptics: v }),
          ),
          {
            kind: 'choice',
            id: 'touchOverdriveSide',
            label: 'Overdrive button',
            help: 'Which side of the screen it sits on.',
            value: s.touchOverdriveSide,
            options: [
              { value: 'left', label: 'Left' },
              { value: 'right', label: 'Right' },
            ],
            set: (v) => set({ touchOverdriveSide: v as Settings['touchOverdriveSide'] }),
          },
        ],
      },
    ];
  }

  const m = c.model;
  const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
  const unsupported = c.device === 'none';
  const modelNote = unsupported ? (
    <span className="pill">Not used here</span>
  ) : m.state === 'ready' ? (
    <span className="pill ready">Ready</span>
  ) : m.state === 'downloading' ? (
    <span className="pill">{`${Math.round((m.received / m.total) * 100)}% of ${mb(m.total)}`}</span>
  ) : m.state === 'error' ? (
    <span className="pill error">Failed</span>
  ) : (
    <span className="pill">{m.state === 'absent' ? 'Not downloaded' : 'Checking…'}</span>
  );
  const modelHelp = `Splits a song into drums, bass, vocals and the rest, so each part plays its own instrument. Downloaded once (${mb(stemModel.bytes)}).${m.state === 'error' && m.error ? ` ${m.error}` : ''}`;
  const lib = c.library;
  const u = c.update;
  const updateRows: Row[] =
    u.state === 'unsupported'
      ? [
          {
            kind: 'info',
            id: 'version',
            label: 'Version',
            help: 'In the browser you always have the newest release.',
            body: APP_VERSION,
          },
        ]
      : [
          {
            kind: 'action',
            id: 'checkForUpdates',
            label: 'Updates',
            // The button says where things stand (nothing stands beside it): what was found, how far the
            // download is, and for a moment after a check that found nothing, that it is up to date.
            button: updateButton(u, c.upToDate),
            disabled: u.state === 'checking' || u.state === 'downloading' || u.state === 'installing',
            run:
              u.state === 'available' || u.state === 'downloading' || u.state === 'installing'
                ? c.showUpdate
                : () => void checkForUpdates(),
            help: `You have version ${APP_VERSION}. Your songs, scores and settings stay when you update.${u.state === 'error' ? ` ${u.message}` : ''}`,
          },
          toggle(
            'checkUpdates',
            'Look for updates on start',
            'Asks GitHub for a new release. Nothing is installed until you say so.',
            s.checkUpdates,
            (v) => set({ checkUpdates: v }),
          ),
        ];
  return [
    { title: 'Updates', rows: updateRows },
    ...(inDesktopApp()
      ? [
          {
            title: 'Discord',
            rows: [
              toggle(
                'discordStatus',
                'Show what I play',
                'Your Discord profile shows the song, part, difficulty and time left, or where you are in the menus.',
                s.discordStatus,
                (v) => set({ discordStatus: v }),
              ),
            ],
          },
        ]
      : []),
    {
      title: 'Your library',
      rows: [
        {
          kind: 'action',
          id: 'exportLibrary',
          label: 'Save everything to a file',
          button: 'Export',
          disabled: lib.busy,
          run: lib.exportLibrary,
          note: lib.exportNote,
          help: 'Songs, charts, best scores, replays and settings, to move to another computer or keep safe.',
        },
        {
          kind: 'action',
          id: 'importLibrary',
          label: 'Bring a library in',
          button: 'Import',
          disabled: lib.busy || c.inSong,
          run: lib.importLibrary,
          note: lib.importNote,
          help: c.inSong
            ? 'Leave the song first: importing restarts the game.'
            : 'Adds the songs and replays from such a file, keeps the better of each score and takes over its settings. Songs you have stay as they are. The game restarts.',
        },
        {
          kind: 'action',
          id: 'deleteEverything',
          label: 'Delete everything',
          button: 'Delete…',
          danger: true,
          disabled: lib.busy || c.inSong,
          run: lib.deleteEverything,
          help: c.inSong
            ? 'Leave the song first: deleting everything restarts the game.'
            : 'Every song, chart, score and replay goes, and all settings go back to how the game came. It asks first.',
        },
      ],
    },
    {
      title: 'Song analysis',
      rows: [
        {
          kind: 'slider',
          id: 'analyzeAtOnce',
          label: 'Songs analyzed at once',
          help:
            mostAtOnce(c.device) > 1
              ? 'Gets a pile of new songs done sooner. Each needs about 3 GB of your graphics card’s memory: two suit a card with 8 GB. More than fit make every song slower.'
              : c.device === null
                ? 'Checking what this device can do.'
                : 'Several at once needs a graphics card with memory to spare. This device analyzes one song after the other.',
          disabled: mostAtOnce(c.device) === 1,
          value: Math.min(s.analyzeAtOnce, mostAtOnce(c.device)),
          min: 1,
          max: MOST_AT_ONCE,
          step: 1,
          format: (v) => `${v} ${v === 1 ? 'song' : 'songs'}`,
          set: (v) => set({ analyzeAtOnce: v }),
        },
        // A button only while there is something to press it for.
        m.state === 'absent' || m.state === 'error'
          ? {
              kind: 'action',
              id: 'stemModel',
              label: 'Song splitter',
              help: modelHelp,
              button: m.state === 'error' ? 'Try again' : 'Download',
              disabled: unsupported,
              run: () => void stemModel.ensure().catch(() => {}),
              note: modelNote,
            }
          : { kind: 'info', id: 'stemModel', label: 'Song splitter', help: modelHelp, body: modelNote },
        {
          kind: 'info',
          id: 'analysisDevice',
          label: 'Works on',
          help: 'A song takes about a minute on a graphics card, several without one. It needs about 2.5 GB of memory: a phone’s browser may close the game partway, and a computer is better then.',
          body:
            c.device === 'gpu'
              ? 'Your graphics card'
              : c.device === 'native'
                ? 'Graphics card and processor'
                : c.device === 'cpu'
                  ? 'Your processor (slower)'
                  : c.device === 'none'
                    ? 'Not available on this device'
                    : 'Checking…',
        },
      ],
    },
  ];
}

/* ------------------------------------------------------------------------------------------- */
/* Rows                                                                                         */

/** Lets a row answer left and right itself (see menuNav), for the keyboard and controllers alike. */
function useSideways(ref: React.RefObject<HTMLElement | null>, step: (d: -1 | 1) => void, on = true) {
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const onNav = (e: Event) => {
      const dir = (e as CustomEvent<{ dir: Dir }>).detail.dir;
      if (dir !== 'left' && dir !== 'right') return;
      e.preventDefault();
      stepRef.current(dir === 'left' ? -1 : 1);
    };
    el.addEventListener(NAV_EVENT, onNav);
    return () => el.removeEventListener(NAV_EVENT, onNav);
  }, [ref, on]);
}

/**
 * A row of bindings moves the focus itself. Left and right go through its buttons in order (also
 * onto a second line where the row wraps) and stop at its ends. Up and down go to the button above
 * or below: on another line of this row, else in the next row when that holds bindings too, so a
 * short row (overdrive, one button) is not passed over from a button that is not right above it.
 */
function useBindingMoves(ref: React.RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const capsOf = (row: Element) => [...row.querySelectorAll<HTMLElement>('button.keycap')];
    const onNav = (e: Event) => {
      const dir = (e as CustomEvent<{ dir: Dir }>).detail.dir;
      const from = e.target as HTMLElement;
      const caps = capsOf(el);
      const at = caps.indexOf(from);
      if (at < 0) return;
      if (dir === 'left' || dir === 'right') {
        e.preventDefault();
        const next = caps[at + (dir === 'left' ? -1 : 1)];
        if (next) focusEl(next);
        return;
      }
      const pick = (list: HTMLElement[]) =>
        list[
          nearest(
            from.getBoundingClientRect(),
            dir,
            list.map((c) => c.getBoundingClientRect()),
          )
        ];
      let to = pick(caps.filter((c) => c !== from));
      if (!to) {
        const rows = [...(el.closest('.set-list')?.querySelectorAll<HTMLElement>('.set-row') ?? [])].filter(
          (r) => r.tabIndex >= 0 || r.querySelector('button:not([disabled]):not([tabindex="-1"])'),
        );
        const next = rows[rows.indexOf(el) + (dir === 'down' ? 1 : -1)];
        if (next?.classList.contains('keys')) to = pick(capsOf(next));
      }
      if (!to) return;
      e.preventDefault();
      focusEl(to);
    };
    el.addEventListener(NAV_EVENT, onNav);
    return () => el.removeEventListener(NAV_EVENT, onNav);
  }, [ref, on]);
}

const isSwitch = (options: Option[]) => options.length === 2 && options[0].value === 'off' && options[1].value === 'on';
/** Whether a setting's choices fit beside its name, all of them in view. */
const isShort = (options: Option[]) => options.length <= 5 && options.reduce((n, o) => n + o.label.length, 0) <= 52;

export function RowView({
  row,
  active,
  touch,
  from,
  onPutBack,
  pointed = false,
  query,
  tag,
  onShow,
  onActive,
}: {
  row: Row;
  active: boolean;
  touch: boolean;
  /** The value the game came with, where the player has another, and what puts it back. */
  from?: string;
  onPutBack?(): void;
  /** Led to from the search: it lights up for a moment. */
  pointed?: boolean;
  /** Found by searching: what was looked for, the group it is in and what shows it there. */
  query?: string;
  tag?: string;
  onShow?(): void;
  onActive(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const index =
    row.kind === 'choice'
      ? Math.max(
          0,
          row.options.findIndex((o) => o.value === row.value),
        )
      : 0;

  const step = (d: -1 | 1, wrap = false) => {
    if (row.disabled) return;
    if (row.kind === 'choice') {
      const n = row.options.length;
      const next = wrap ? (index + d + n) % n : Math.min(n - 1, Math.max(0, index + d));
      if (next === index) return;
      playSfx(d > 0 ? 'toggle-on' : 'toggle-off');
      row.set(row.options[next].value);
    } else if (row.kind === 'slider') {
      const next = Math.min(row.max, Math.max(row.min, Math.round((row.value + d * row.step) / row.step) * row.step));
      if (next === row.value) return;
      playSfx('move');
      row.set(Number(next.toFixed(4)));
    }
  };
  // The other kinds have nothing to step: left and right go on to what stands beside them.
  useSideways(ref, (d) => step(d), row.kind === 'choice' || row.kind === 'slider');
  useBindingMoves(ref, row.kind === 'keys');

  // A touch screen reader cannot send a slider its arrow keys, so on touch the row is a group whose
  // step buttons are the controls; everywhere else the row itself is the slider.
  const valueProps = (min: number, max: number, now: number, text: string) =>
    touch
      ? ({ role: 'group', 'aria-label': `${row.label}: ${text}` } as const)
      : ({
          role: 'slider',
          'aria-label': row.label,
          'aria-valuemin': min,
          'aria-valuemax': max,
          'aria-valuenow': now,
          'aria-valuetext': text,
        } as const);
  const stepProps = (d: -1 | 1) => (touch ? { 'aria-label': `${d < 0 ? 'Lower' : 'Raise'} ${row.label}` } : { 'aria-hidden': true });

  const common = {
    ref,
    className: `set-row ${row.kind} ${row.kind === 'keys' && !row.lanes && row.caps.length === 3 ? 'three' : ''} ${active ? 'at' : ''} ${pointed ? 'pointed' : ''} ${row.disabled ? 'disabled' : ''}`,
    'data-row': row.id,
    onFocus: onActive,
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && onActive(),
    onPointerDown: onActive,
  };
  const chosen = row.kind === 'choice' ? row.options[index]?.help : undefined;
  const text = (
    <div className="set-text">
      <div className="set-label">
        <span>{query ? <Lit text={row.label} query={query} /> : row.label}</span>
        {/* Both are out of the way of the arrows: a key of their own does the same (see useActions). */}
        {onPutBack && (
          <button
            type="button"
            className="set-undo"
            tabIndex={-1}
            data-sfx="none"
            title={`Back to ${from}`}
            onClick={(e) => (e.stopPropagation(), onPutBack())}
          >
            Changed<span> · put back</span>
          </button>
        )}
        {onShow && (
          <button type="button" className="set-tag" tabIndex={-1} title={`Show in ${tag}`} onClick={(e) => (e.stopPropagation(), onShow())}>
            {tag}
            <ChevronRight strokeWidth={3} aria-hidden />
          </button>
        )}
      </div>
      <p className="set-help">
        {query ? <Lit text={row.help} query={query} long /> : row.help}
        {chosen && `${row.help ? ' ' : ''}${chosen}`}
      </p>
      {row.kind === 'choice' && row.art}
    </div>
  );

  // On or off is a switch: the whole row turns it.
  if (row.kind === 'choice' && isSwitch(row.options)) {
    const on = row.value === 'on';
    return (
      <div
        {...common}
        role="switch"
        aria-checked={on}
        aria-label={row.label}
        tabIndex={0}
        data-sfx="none"
        aria-disabled={row.disabled}
        onClick={() => step(on ? -1 : 1)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), step(on ? -1 : 1))}
      >
        {text}
        <span className="set-control toggle" aria-hidden>
          <span className="switch-word">{on ? 'On' : 'Off'}</span>
          <span className={`switch ${on ? 'on' : ''}`} />
        </span>
      </div>
    );
  }

  // A few short choices all stand in view, each a press away.
  if (row.kind === 'choice' && isShort(row.options)) {
    return (
      <div
        {...common}
        {...valueProps(0, row.options.length - 1, index, row.options[index]?.label ?? '')}
        tabIndex={0}
        data-sfx="none"
        aria-disabled={row.disabled}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), step(1, true))}
      >
        {text}
        <span className="set-control seg">
          {row.options.map((o, i) => (
            <button
              key={o.value}
              type="button"
              className={`seg-btn ${i === index ? 'on' : ''}`}
              tabIndex={-1}
              data-nav-skip
              data-sfx="none"
              disabled={row.disabled}
              {...(touch ? { 'aria-pressed': i === index } : { 'aria-hidden': true })}
              onClick={() => {
                if (i === index) return;
                playSfx(i > index ? 'toggle-on' : 'toggle-off');
                row.set(o.value);
              }}
            >
              {o.label}
            </button>
          ))}
        </span>
      </div>
    );
  }

  if (row.kind === 'choice') {
    const opt = row.options[index];
    return (
      <div
        {...common}
        {...valueProps(0, row.options.length - 1, index, opt?.label ?? '')}
        tabIndex={0}
        data-sfx="none"
        aria-disabled={row.disabled}
        onClick={() => step(1, true)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), step(1, true))}
      >
        {text}
        <span className="set-control">
          <button
            type="button"
            className="step"
            tabIndex={-1}
            data-sfx="none"
            {...stepProps(-1)}
            disabled={row.disabled || index === 0}
            onClick={(e) => (e.stopPropagation(), step(-1))}
          >
            <ChevronLeft strokeWidth={3} />
          </button>
          <span className="set-value">
            <span className="set-value-text" key={row.value}>
              {opt?.label}
            </span>
            <span className="ticks" aria-hidden>
              {row.options.map((o, i) => (
                <span key={o.value} className={i === index ? 'on' : ''} />
              ))}
            </span>
          </span>
          <button
            type="button"
            className="step"
            tabIndex={-1}
            data-sfx="none"
            {...stepProps(1)}
            disabled={row.disabled || index === row.options.length - 1}
            onClick={(e) => (e.stopPropagation(), step(1))}
          >
            <ChevronRight strokeWidth={3} />
          </button>
        </span>
      </div>
    );
  }

  if (row.kind === 'slider') {
    const p = (row.value - row.min) / (row.max - row.min);
    const drag = (e: React.PointerEvent) => {
      if (row.disabled || !(e.buttons & 1 || e.pointerType !== 'mouse')) return;
      const r = bar.current!.getBoundingClientRect();
      const raw = row.min + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (row.max - row.min);
      const v = Number((Math.round(raw / row.step) * row.step).toFixed(4));
      if (v !== row.value) row.set(Math.min(row.max, Math.max(row.min, v)));
    };
    return (
      <div
        {...common}
        {...valueProps(row.min, row.max, row.value, row.format(row.value))}
        tabIndex={0}
        data-sfx="none"
        aria-disabled={row.disabled}
        onKeyDown={(e) => (e.key === 'Home' ? row.set(row.min) : e.key === 'End' ? row.set(row.max) : undefined)}
      >
        {text}
        <span className="set-control">
          <button
            type="button"
            className="step"
            tabIndex={-1}
            data-sfx="none"
            {...stepProps(-1)}
            disabled={row.disabled || row.value <= row.min}
            onClick={() => step(-1)}
          >
            <ChevronLeft strokeWidth={3} />
          </button>
          <span
            className="set-bar"
            ref={bar}
            style={{ ['--p' as string]: p }}
            onPointerDown={(e) => {
              if (row.disabled) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag(e);
            }}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
          >
            <span className="set-bar-fill" />
            <span className="set-bar-knob" />
          </span>
          <button
            type="button"
            className="step"
            tabIndex={-1}
            data-sfx="none"
            {...stepProps(1)}
            disabled={row.disabled || row.value >= row.max}
            onClick={() => step(1)}
          >
            <ChevronRight strokeWidth={3} />
          </button>
          <span className="set-bar-value">{row.format(row.value)}</span>
        </span>
      </div>
    );
  }

  if (row.kind === 'action') {
    return (
      <div {...common}>
        {text}
        <span className="set-control">
          <button
            type="button"
            className={`btn small ${row.danger ? 'danger' : row.main ? 'main' : ''}`}
            disabled={row.disabled}
            onClick={row.run}
          >
            {row.button}
          </button>
          {row.note}
        </span>
      </div>
    );
  }

  if (row.kind === 'keys') {
    return (
      <div {...common} role="group" aria-label={row.label}>
        {text}
        <span className="set-control caps">
          {row.caps.map((cap) =>
            cap.bind ? (
              <button
                key={cap.id}
                type="button"
                className={`keycap ${cap.lane !== undefined ? `lane-${cap.lane}` : ''} ${cap.listening ? 'listening' : ''}`}
                aria-label={cap.listening ? 'Waiting for a press' : `${cap.name}. Press to change.`}
                onClick={cap.bind}
              >
                {cap.listening ? '…' : cap.content}
              </button>
            ) : (
              <span key={cap.id} className="keycap fixed" title={cap.name}>
                {cap.content}
              </span>
            ),
          )}
        </span>
      </div>
    );
  }

  if (row.kind === 'text') {
    return (
      <div {...common}>
        {text}
        <span className="set-control">
          <input
            className="text"
            aria-label={row.label}
            value={row.value}
            disabled={row.disabled}
            spellCheck={false}
            inputMode="url"
            autoCapitalize="off"
            onChange={(e) => row.set(e.target.value)}
          />
          {row.note}
        </span>
      </div>
    );
  }

  return (
    <div {...common} tabIndex={0} role="group" aria-label={row.label}>
      {text}
      <span className="set-control info">{row.body}</span>
    </div>
  );
}

/** A text with what was looked for lit up in it. */
function Lit({ text, query, long }: { text: string; query: string; long?: boolean }) {
  return litParts(text, query, long).map((p, i) => (p.on ? <mark key={i}>{p.text}</mark> : p.text));
}

/** The library has no player of its own: three covers, fanned out. */
/** Each lane's shape, as the highway draws it: a dot, a triangle, a square, a cross and a diamond. */
const LANE_MARKS = [
  <circle key="dot" cx="20" cy="9" r="4" />,
  <path key="triangle" d="M20 4.2 24.4 11.8H15.6Z" />,
  <rect key="square" x="16.4" y="5.4" width="7.2" height="7.2" />,
  <path key="cross" d="M18.5 4.4h3v3.1h3.1v3h-3.1v3.1h-3v-3.1h-3.1v-3h3.1Z" />,
  <path key="diamond" d="M20 4l5 5-5 5-5-5Z" />,
];

/** The five lanes as notes, in the colours chosen, with their shapes when those are on. */
function LaneSwatches({ colours, shapes }: { colours: Settings['laneColours']; shapes: boolean }) {
  return (
    <span className="lane-swatches" aria-hidden>
      {laneHex(colours).map((c, i) => (
        <svg key={c} viewBox="0 0 40 18">
          <rect x="1" y="1" width="38" height="16" rx="6" fill={c} stroke="#fff" strokeOpacity="0.6" strokeWidth="1.5" />
          {shapes && (
            <g fill="#fff" stroke="#0b0a14" strokeWidth="3" strokeLinejoin="round" paintOrder="stroke">
              {LANE_MARKS[i]}
            </g>
          )}
        </svg>
      ))}
    </span>
  );
}

function CoverFan() {
  return (
    <span className="set-covers" aria-hidden>
      {['Sunrise', 'Weekend', 'Neon'].map((title) => (
        <Cover key={title} title={title} />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------------------------------- */
/* Online (docs/specs/online-play.md, 5.1)                                                      */

function onlineSections(s: Settings, set: (patch: Partial<Settings>) => void, c: Ctx): Section[] {
  const o = online.snapshot();
  const signedIn = !!o.account;
  const onOff = (
    id: keyof Settings & string,
    label: string,
    help: string,
    value: boolean,
    change: (v: boolean) => void,
    disabled = false,
  ): Row => ({
    kind: 'choice',
    id,
    label,
    help,
    disabled,
    value: value ? 'on' : 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'on', label: 'On' },
    ],
    set: (v) => change(v === 'on'),
  });
  const where = o.info?.name ?? o.server?.replace(/^https?:\/\//, '');
  return [
    {
      title: 'Your server',
      rows: [
        {
          ...(c.onOnline
            ? { kind: 'action' as const, button: signedIn ? 'Open' : 'Sign in…', run: c.onOnline }
            : { kind: 'info' as const, body: signedIn ? '' : 'Not signed in' }),
          id: 'serverInfo',
          label: signedIn ? `${o.account!.name} on ${where}` : o.server ? `${where}: signed out` : 'No server yet',
          help: signedIn
            ? 'The server you play on. Your parties and your account are on the Online tab.'
            : 'Playing with friends needs a Soundwave server. The Online tab takes its address or an invite link.',
        },
      ],
    },
    {
      title: 'Your identity',
      rows: [
        {
          kind: 'info',
          id: 'identityInfo',
          label: 'Backup',
          help: !c.identity
            ? 'There is no password: your sign-in is made when you first join a server, and kept on this device.'
            : c.identity.backedUp
              ? 'Keep the file and its passphrase safe: they sign you in on another device.'
              : 'There is no password: your sign-in lives only on this device. A backup is the way back if you lose it.',
          body: !c.identity ? (
            'Nothing to back up yet'
          ) : c.identity.backedUp ? (
            <span className="pill ready">Backed up</span>
          ) : (
            <span className="pill warn">Not backed up</span>
          ),
        },
        {
          kind: 'text',
          id: 'identityName',
          label: 'Your name',
          help: 'The name you join new servers with. On a server you are on, change it on the Online tab.',
          value: c.identity?.name ?? '',
          set: (v) => void identityStore.setName(v.slice(0, 24)),
        },
        {
          kind: 'action',
          id: 'identityExport',
          label: 'Back up my sign-in',
          help: 'A small file for all your servers, locked with a passphrase you pick.',
          button: 'Back up…',
          main: !!c.identity && !c.identity.backedUp,
          disabled: !c.identity,
          run: () => c.openIdentity('export'),
        },
        {
          kind: 'action',
          id: 'identityImport',
          label: 'Use a backup',
          help: 'Signs you in with a backup file from another device. It replaces the sign-in here.',
          button: 'Choose file…',
          run: () => c.openIdentity('import'),
        },
      ],
    },
    {
      title: 'Other players’ songs',
      rows: [
        {
          kind: 'choice',
          id: 'serverSongs',
          label: 'When I play one',
          help: 'How a song you do not have reaches you.',
          value: s.serverSongs,
          options: [
            {
              value: 'stream',
              label: 'Stream',
              help: 'It plays without going into your library.',
            },
            { value: 'download', label: 'Download', help: 'It goes into your library, to play offline.' },
          ],
          set: (v) => set({ serverSongs: v as Settings['serverSongs'] }),
        },
        {
          kind: 'choice',
          id: 'streamQuality',
          label: 'Streaming quality',
          help: 'Slow connection? Pick a lower one.',
          disabled: s.serverSongs !== 'stream',
          value: s.streamQuality,
          options: [
            { value: 'high', label: 'High', help: 'As it was shared.' },
            { value: 'medium', label: 'Medium', help: 'About 1 MB a minute.' },
            { value: 'low', label: 'Low', help: 'Under 1 MB a minute.' },
          ],
          set: (v) => set({ streamQuality: v as Settings['streamQuality'] }),
        },
      ],
    },
    {
      title: 'From the server',
      rows: [
        onOff(
          'serverContent',
          'The server’s own characters',
          'A server can add characters to the game. Off, the band’s own stand in for them, and none are downloaded.',
          s.serverContent,
          (v) => set({ serverContent: v }),
        ),
        {
          kind: 'choice',
          id: 'characterQuality',
          label: 'Realistic characters',
          help: 'Optional material downloads for supported characters. Only you see this change.',
          value: s.characterQuality,
          disabled: !s.serverContent,
          options: [
            { value: 'classic', label: 'Classic', help: 'Original Soundwave look. No extra downloads.' },
            { value: 'auto', label: 'Auto', help: 'Upgrade on stage when frame time allows.' },
            { value: 'high', label: 'High', help: 'Use available maps up to 1024 px.' },
          ],
          set: (v) => set({ characterQuality: v as Settings['characterQuality'] }),
        },
        onOff(
          'soundwaveShading',
          'Soundwave shading',
          'Add two-tone shadows, dots, rim light and outlines over realistic materials.',
          s.soundwaveShading,
          (v) => set({ soundwaveShading: v }),
          !s.serverContent || s.characterQuality === 'classic',
        ),
      ],
    },
    {
      title: 'Your songs',
      rows: [
        onOff(
          'shareLibrary',
          'Share my songs',
          'Everyone on the server can play your songs, the ones you add later too. Only where the server takes songs.',
          s.shareLibrary,
          (v) => set({ shareLibrary: v }),
        ),
        onOff(
          'shareSongs',
          'Send party songs to friends',
          'In a party you host, players get the songs they do not have, only for that party.',
          s.shareSongs,
          (v) => set({ shareSongs: v }),
        ),
      ],
    },
    {
      title: 'Scores and friends',
      rows: [
        onOff(
          'postScores',
          'Post my scores',
          'Songs you finish while signed in go on the server’s leaderboards and count for your stickers there.',
          s.postScores,
          (v) => set({ postScores: v }),
        ),
        onOff(
          'shareRuns',
          'Share my best runs',
          'Everyone on the server can watch your best run of each song. Needs your scores to be posted.',
          s.shareRuns && s.postScores,
          (v) => set({ shareRuns: v }),
          !s.postScores,
        ),
        onOff(
          'discordJoin',
          'Let friends join my party',
          'Adds a Join button to your Discord status. Never for a private party. Desktop app only.',
          s.discordJoin,
          (v) => set({ discordJoin: v }),
        ),
      ],
    },
  ];
}
