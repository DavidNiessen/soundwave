import { ArrowLeft, ChevronLeft, ChevronRight, RotateCcw, Search, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { stemModel, type ModelStatus } from '../analysis/separation/model';
import type { AnalysisDevice } from '../analysis/separation/support';
import { allowOutputList, canPickOutput, listOutputs, type OutputList } from '../audio/output';
import { playSfx } from '../audio/sfx';
import { fullscreenShortcut, inDesktopApp, onMac } from '../game/displayMode';
import { applyPreset, autoTier, resolveGraphics, type GraphicsPreset, type GraphicsSettings, type Level } from '../game/graphics';
import {
  clampReplayLimit,
  clampTrackSpeed,
  DEFAULT_SETTINGS,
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
import { online } from '../net/client';
import { Calibration } from './Calibration';
import { Dialog } from './Dialog';
import { PageBack } from './PageHead';
import { IdentityDialog } from './IdentityDialog';
import { identity as identityStore, type IdentityState } from '../net/identity';
import { findSettings } from './findSettings';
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

type Tab = 'video' | 'audio' | 'game' | 'controller' | 'touch' | 'shortcuts' | 'online' | 'advanced';
const TABS: [Tab, string][] = [
  ['video', 'Video'],
  ['audio', 'Audio'],
  ['game', 'Gameplay'],
  ['controller', 'Controller'],
  ['touch', 'Touch'],
  ['shortcuts', 'Shortcuts'],
  ['online', 'Online'],
  ['advanced', 'Advanced'],
];
/** Who stands under each section's explanations. */
const TAB_FIGURE: Record<Tab, Who> = {
  video: 'band',
  audio: 'vocals',
  game: 'lead',
  controller: 'bass',
  touch: 'drums',
  shortcuts: 'lead',
  online: 'duo',
  advanced: 'drums',
};
const FIGURES = [...new Set(Object.values(TAB_FIGURE))];
const TAB_KEY = 'soundwave.settings-tab';

type KeyGroup = 'keys4' | 'keys5' | 'overdriveKey';
type PadGroup = 'pad4' | 'pad5' | 'padOverdrive';
type Binding =
  | { kind: 'key'; group: KeyGroup; index: number }
  | { kind: 'pad'; group: PadGroup; index: number }
  /** A shortcut (see input/bindings): its key, controller button or mouse button. */
  | { kind: 'cmd'; id: string; input: 'key' | 'pad' | 'mouse' };

const RESERVED = new Set(['Escape', 'Enter', 'Tab']);

/** The settings each tab's Restore defaults puts back. */
const FIELDS: Record<Tab, readonly (keyof Settings)[]> = {
  video: ['graphics', 'displayMode', 'uiScale', 'motion'],
  audio: ['volume', 'musicVolume', 'sfxVolume', 'songPreviews', 'muteUnfocused', 'outputDevice', 'outputDeviceName'],
  game: ['trackSpeed', 'offsetMs', 'replays', 'replayLimit'],
  controller: ['glyphs', 'rumble', 'rumbleHits', 'rumbleMisses', 'rumbleSustains', 'rumbleOverdrive', 'ps5Haptics', 'lightbar'],
  touch: ['touchHaptics', 'touchOverdriveSide'],
  shortcuts: ['keys4', 'keys5', 'overdriveKey', 'pad4', 'pad5', 'padOverdrive', 'bindings'],
  online: ['postScores', 'shareRuns', 'discordJoin', 'shareSongs', 'shareLibrary', 'serverSongs', 'streamQuality'],
  advanced: ['checkUpdates', 'discordStatus'],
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
  | (Base & { kind: 'choice'; value: string; options: Option[]; set(v: string): void })
  | (Base & { kind: 'slider'; value: number; min: number; max: number; step: number; format(v: number): string; set(v: number): void })
  | (Base & { kind: 'action'; button: string; run(): void; note?: ReactNode; danger?: boolean })
  | (Base & { kind: 'keys'; caps: Cap[]; /** One cap per lane, not a key, a button and a mouse button. */ lanes?: boolean })
  | (Base & { kind: 'text'; value: string; set(v: string): void; note?: ReactNode })
  | (Base & { kind: 'info'; body: ReactNode });
export interface Section {
  title: string;
  rows: Row[];
}

/** Stage options that follow the Quality preset: they differ from the defaults whenever it does. */
const FOLLOWS_QUALITY = new Set(['resolution', 'dynamicResolution', 'fpsCap', 'antialias', 'glow', 'crowd', 'beams', 'lights', 'effects']);

/** How a setting's value reads. */
function valueText(row: Row): string {
  if (row.kind === 'slider') return row.format(row.value);
  if (row.kind === 'choice') return row.options.find((o) => o.value === row.value)?.label ?? '';
  return '';
}

function loadTab(): Tab {
  try {
    const t = localStorage.getItem(TAB_KEY);
    if (TABS.some(([id]) => id === t)) return t as Tab;
  } catch {
    /* storage unavailable */
  }
  return 'video';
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
  const [tab, setTabState] = useState<Tab>(loadTab);
  /** What is looked for: with something here, the list holds the settings found on every tab. */
  const [query, setQuery] = useState('');
  const searching = !!query.trim();
  const searchField = useRef<HTMLInputElement>(null);
  const [binding, setBinding] = useState<Binding | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  /** Asking whether to put the open tab's settings back to their defaults. */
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
  const [turn, setTurn] = useState<'fwd' | 'back'>('fwd');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const set = (patch: Partial<Settings>) => onChange({ ...settingsRef.current, ...patch });
  const hints = useHints(settings);
  const snap = usePads();
  // Plain ground, so the settings are all there is to look at; a paused song stays in view behind.
  useStageCovered(!inSong);

  const setTab = (t: Tab) => {
    setTurn(TABS.findIndex(([id]) => id === t) >= TABS.findIndex(([id]) => id === tabRef.current) ? 'fwd' : 'back');
    setTabState(t);
    setQuery('');
    setBinding(null);
    setActiveId(null);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* ignore */
    }
  };
  const tabRef = useRef(tab);
  tabRef.current = tab;

  // Shoulder buttons (Q and E) switch tabs.
  useEffect(() => {
    const onTab = (e: Event) => {
      if (document.querySelector('.calib-card')) return;
      const d = (e as CustomEvent<number>).detail;
      const i = (TABS.findIndex(([id]) => id === tabRef.current) + d + TABS.length) % TABS.length;
      playSfx('tab');
      menuPulse(d < 0 ? 'tab-left' : 'tab-right');
      follow.current = true;
      setTab(TABS[i][0]);
    };
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  // Switched from the shoulder buttons, focus follows onto the new tab's first setting.
  const follow = useRef(false);
  useEffect(() => {
    // On a narrow screen the tab row scrolls: keep the chosen tab in view.
    document.getElementById(`tab-${tab}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!follow.current) return;
    follow.current = false;
    const list = document.querySelector('.set-list');
    if (list && usesFocus(getInputMode())) focusStart(list);
  }, [tab]);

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
    if (!ps5 || (tab !== 'controller' && !searching)) return setHaptics(null);
    let live = true;
    const check = () => void dualSenseHaptics().then((ok) => live && setHaptics(ok));
    check();
    const timer = setInterval(check, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [ps5, tab, searching]);

  // A PlayStation controller's light bar can be set by the desktop app over USB; say which it is.
  const playstation = snap.pads.some((p) => p.family === 'ps5' || p.family === 'ps4');
  const [lights, setLights] = useState<LightPad[] | null>(null);
  useEffect(() => {
    if (!playstation || (tab !== 'controller' && !searching)) return setLights(null);
    let live = true;
    const check = () => void lightPads().then((found) => live && setLights(found));
    check();
    const timer = setInterval(check, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [playstation, tab, searching]);

  // The audio outputs, kept current while the Audio tab is open (plugging one in changes the list).
  const [outputs, setOutputs] = useState<OutputList>({ devices: [], listed: false });
  const [outputsRefused, setOutputsRefused] = useState(false);
  useEffect(() => {
    if ((tab !== 'audio' && !searching) || !canPickOutput()) return;
    let live = true;
    const load = () => void listOutputs().then((o) => live && setOutputs(o));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => {
      live = false;
      navigator.mediaDevices.removeEventListener('devicechange', load);
    };
  }, [tab, searching]);
  const askOutputs = async () => {
    const ok = await allowOutputList();
    setOutputsRefused(!ok);
    if (ok) setOutputs(await listOutputs());
  };

  const me = useSyncExternalStore(identityStore.subscribe, identityStore.snapshot);
  useEffect(() => void identityStore.load(), []);
  const [identityDialog, setIdentityDialog] = useState<'export' | 'import' | null>(null);

  const resetTab = () => {
    const patch: Partial<Settings> = {};
    for (const f of FIELDS[tab]) (patch as Record<string, unknown>)[f] = structuredClone(DEFAULT_SETTINGS[f]);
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
    inSong,
    outputs,
    outputsRefused,
    askOutputs: () => void askOutputs(),
    identity: me,
    openIdentity: setIdentityDialog,
    onOnline,
  };
  const everyTab = (c: Ctx) =>
    TABS.flatMap(([id, label]) =>
      buildSections(id, c).map((sec) => ({ ...sec, title: sec.title === label ? label : `${label} · ${sec.title}` })),
    );
  const build = (c: Ctx) => (searching ? everyTab(c) : buildSections(tab, c));
  const sections = searching ? findSettings(build(ctx), query) : build(ctx);
  const rows = sections.flatMap((s) => s.rows);
  const active = rows.find((r) => r.id === activeId) ?? rows[0];

  // The same rows with the settings the game came with say what each one's default is.
  const defaults = new Map(
    build({ ...ctx, settings: DEFAULT_SETTINGS })
      .flatMap((sec) => sec.rows)
      .map((r) => [r.id, r]),
  );
  /** A setting's default, where the player has it another way (null otherwise). */
  const changedFrom = (row: Row): Row | null => {
    const def = defaults.get(row.id);
    if (!def || FOLLOWS_QUALITY.has(row.id)) return null;
    if (row.kind === 'choice' && def.kind === 'choice') return row.value === def.value ? null : def;
    if (row.kind === 'slider' && def.kind === 'slider') return Math.abs(row.value - def.value) < row.step / 2 ? null : def;
    return null;
  };
  const activeDefault = active && !active.disabled ? changedFrom(active) : null;
  const resetActive = () => {
    if (!active || !activeDefault) return;
    playSfx('toggle-off');
    if (active.kind === 'choice' && activeDefault.kind === 'choice') active.set(activeDefault.value);
    else if (active.kind === 'slider' && activeDefault.kind === 'slider') active.set(activeDefault.value);
  };

  useActions([
    { id: 'back', label: 'Back', icon: ArrowLeft, kbd: 'Escape', sfx: 'back', run: () => (searching ? leaveSearch() : onBack()) },
    { id: 'search', label: 'Search', icon: Search, ...keysOf('settings.search'), bar: false, run: () => searchField.current?.focus() },
    ...(activeDefault
      ? [
          {
            id: 'reset-one',
            label: `Back to ${valueText(activeDefault)}`,
            icon: Undo2,
            ...keysOf('settings.resetOne'),
            sfx: 'none' as const,
            run: resetActive,
          },
        ]
      : []),
    // Found settings come from several tabs: there is no one tab to put back.
    ...(searching
      ? []
      : [
          {
            id: 'reset',
            label: 'Restore defaults',
            icon: RotateCcw,
            ...keysOf('settings.reset'),
            bar: false,
            run: () => setAskReset(true),
          },
        ]),
  ]);
  /** Back from the settings found to the tab that was open. */
  const leaveSearch = () => {
    setQuery('');
    setActiveId(null);
    searchField.current?.blur();
  };
  const tabRow = useSlide<HTMLDivElement>(searching ? '' : tab);
  const tabName = TABS.find(([id]) => id === tab)![1];

  return (
    <div className="page settings">
      <header className="page-head settings-head">
        <PageBack hints={hints} onBack={() => (searching ? leaveSearch() : onBack())} />
        <h1 className="page-title">Settings</h1>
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
              enterKeyHint="search"
              onChange={(e) => (setQuery(e.target.value), setActiveId(null))}
            />
            {query && (
              <button type="button" className="icon-btn small" aria-label="Clear search" onClick={leaveSearch}>
                <X strokeWidth={ICON_STROKE} />
              </button>
            )}
          </label>
          {/* Found settings come from several tabs: there is no one tab to put back. */}
          {!searching && (
            <button type="button" className="btn" data-action="reset" data-nav-skip onClick={() => setAskReset(true)}>
              Restore defaults
              <Hint {...keysOf('settings.reset')} {...hints} />
            </button>
          )}
        </div>
      </header>

      <div className="tabs set-tabs">
        <Hint {...keysOf('menus.tabPrev')} {...hints} />
        <div className="tab-row slide" role="tablist" aria-label="Settings sections" ref={tabRow} data-nav-group="tabs">
          <span className="sel" aria-hidden />
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="settings-panel"
              data-on={tab === id && !searching}
              className={`tab ${tab === id && !searching ? 'on' : ''}`}
              onClick={() => setTab(id)}
            >
              <span className="tab-label">{label}</span>
            </button>
          ))}
        </div>
        <Hint {...keysOf('menus.tabNext')} {...hints} />
      </div>

      <div className="settings-body">
        <div
          className={`set-list ${turn}`}
          key={searching ? 'found' : tab}
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={searching ? undefined : `tab-${tab}`}
          aria-label={searching ? 'Settings found' : undefined}
          data-nav-group="settings"
        >
          {sections.map((sec) => (
            <section key={sec.title} className="set-section">
              <h2 className="set-heading">{sec.title}</h2>
              {sec.rows.map((row, i) => (
                <RowView
                  key={row.id}
                  row={row}
                  active={active?.id === row.id}
                  first={sec === sections[0] && i === 0}
                  touch={hints.mode === 'touch'}
                  changed={!!changedFrom(row)}
                  onActive={() => setActiveId(row.id)}
                />
              ))}
            </section>
          ))}
          {searching && !sections.length && (
            <div className="set-none">
              <p className="set-none-title">No setting matches “{query.trim()}”</p>
              <p>Try one word, like volume, speed or rumble.</p>
              <button type="button" className="btn small" onClick={leaveSearch}>
                Show every setting
              </button>
            </div>
          )}
        </div>
        <aside className="set-detail poster lit">
          <Grooves />
          <div className="set-detail-text" aria-live="polite">
            {active && <Detail row={active} from={activeDefault} key={active.id} />}
          </div>
          {/* Every tab's figure stays in place and only the one in view changes: a picture put there
              anew on each switch would be blank for a moment, which flickers. */}
          <div className="set-detail-art" aria-hidden>
            {FIGURES.map((who) => (
              <Figure key={who} who={who} still={who !== TAB_FIGURE[tab]} className={who === TAB_FIGURE[tab] ? 'on' : ''} />
            ))}
          </div>
        </aside>
      </div>

      {askReset && (
        <Dialog title="Restore defaults" variant="card" closeLabel="Keep my settings" onClose={() => setAskReset(false)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Restore the {tabName} defaults?</h2>
              <p className="hint">Every setting on this tab goes back to how the game came. The other tabs stay as they are.</p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep my settings
                <EscHint />
              </button>
              <button
                type="button"
                className="btn wide"
                onClick={() => {
                  resetTab();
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
/* What each tab holds                                                                          */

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
  inSong: boolean;
  outputs: OutputList;
  outputsRefused: boolean;
  askOutputs(): void;
  /** The player's identity (null before it is made), and the dialogs that back it up and bring it back. */
  identity: IdentityState | null;
  openIdentity(kind: 'export' | 'import'): void;
  onOnline?(): void;
}

function buildSections(tab: Tab, c: Ctx): Section[] {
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
                label: 'Window mode',
                help: `How the game fills the screen. ${fullscreenShortcut()} switches between a window and the fullscreen mode you used last.`,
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
                        label: 'Windowed fullscreen',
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
                        label: 'Windowed fullscreen',
                        help: 'A borderless window that fills the screen. Switching to other apps stays instant.',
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
            label: 'Interface size',
            help: 'Makes every menu larger or smaller. The interface already grows with the window; this adjusts it for your eyes and your distance from the screen.',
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
              { value: 'system', label: 'System', help: 'Follows the reduced motion setting of your device.' },
              { value: 'full', label: 'Full', help: 'Screens slide, the focus ring travels, results count up.' },
              { value: 'reduced', label: 'Reduced', help: 'Changes appear in place without sliding or bouncing.' },
            ],
            set: (v) => set({ motion: v as MotionPref }),
          },
        ],
      },
      {
        title: 'Stage',
        rows: [
          {
            kind: 'choice',
            id: 'preset',
            label: 'Quality',
            help: 'The highway always runs at full quality. These settings only change the stage behind it.',
            value: g.preset,
            options: presets,
            set: (v) => set({ graphics: applyPreset(g, v as GraphicsPreset) }),
          },
          {
            kind: 'slider',
            id: 'resolution',
            label: 'Stage resolution',
            help: 'Render size of the stage relative to the screen. Lower is faster and softer.',
            value: shown.resolution,
            min: 0.5,
            max: 1,
            step: 0.05,
            format: pct,
            set: (v) => setG({ resolution: v }),
          },
          toggle(
            'dynamicResolution',
            'Adaptive resolution',
            'Lowers the stage resolution for a moment when frames run long.',
            shown.dynamicResolution,
            (v) => setG({ dynamicResolution: v }),
          ),
          {
            kind: 'choice',
            id: 'fpsCap',
            label: 'Stage frame rate',
            help: 'Caps how often the stage redraws. The highway is never capped.',
            value: String(shown.fpsCap),
            options: [
              { value: '0', label: 'No limit', help: 'As often as your screen refreshes.' },
              { value: '30', label: '30' },
              { value: '60', label: '60' },
              { value: '120', label: '120' },
            ],
            set: (v) => setG({ fpsCap: Number(v) as GraphicsSettings['fpsCap'] }),
          },
          toggle('antialias', 'Smooth edges', 'Removes jagged edges on the stage.', shown.antialias, (v) => setG({ antialias: v })),
          toggle('glow', 'Glow', 'A bloom around bright lights.', shown.glow, (v) => setG({ glow: v })),
          level('crowd', 'Crowd', 'How many people fill the field.'),
          level('beams', 'Beams', 'Moving light beams in the haze.'),
          level('lights', 'Lights and bulbs', 'Washes, bulbs and glowing details.'),
          level('effects', 'Fireworks and smoke', 'Fireworks and smoke jets on big moments.'),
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
      const base = { id: 'outputDevice', label: 'Output device' };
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
        help: 'Where the game’s sound plays: songs, menu music and interface sounds together.',
        value: s.outputDevice,
        options,
        set: (v) => set({ outputDevice: v, outputDeviceName: v ? (options.find((o) => o.value === v)?.label ?? '') : '' }),
      };
    };
    return [
      {
        title: 'Volume',
        rows: [
          volume('volume', 'Songs', 'The songs you play and their previews.'),
          volume('musicVolume', 'Menu music', 'The theme behind the menus.'),
          volume('sfxVolume', 'Interface sounds', 'Moves, presses and the results fanfare.'),
          {
            kind: 'action',
            id: 'testSound',
            label: 'Test the sound',
            help:
              s.sfxVolume > 0
                ? 'Plays a short fanfare through the output the game uses, as loud as the interface sounds are set.'
                : 'Interface sounds are at 0%, so there is nothing to hear. Raise them first.',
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
            'Plays a part of a song while you are on it in the music library or on the Edit tab, or while its page is open. Off, the menu music keeps playing there.',
            s.songPreviews,
            (v) => set({ songPreviews: v }),
          ),
        ],
      },
      {
        title: 'Output',
        rows: [
          outputRow(),
          toggle(
            'muteUnfocused',
            'Mute in the background',
            'Silences the game while its window is not the one in front, and brings the sound back when you return to it. A song keeps running unless the window is hidden, which pauses it.',
            s.muteUnfocused,
            (v) => set({ muteUnfocused: v }),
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
            help: 'How fast the track and its notes come towards you; 1.00x is the usual speed. Faster spreads dense passages apart; slower gives more time to read.',
            value: s.trackSpeed,
            min: TRACK_SPEED.min,
            max: TRACK_SPEED.max,
            step: TRACK_SPEED.step,
            format: (v) => `${v.toFixed(2)}x`,
            set: (v) => set({ trackSpeed: clampTrackSpeed(v) }),
          },
        ],
      },
      {
        title: 'Timing',
        rows: [
          {
            kind: 'slider',
            id: 'offsetMs',
            label: 'Audio offset',
            help: 'If notes feel late, raise the offset. If they feel early, lower it. Wireless speakers and TVs usually need a higher value.',
            value: s.offsetMs,
            min: -200,
            max: 300,
            step: 5,
            format: (v) => `${Math.round(v)} ms`,
            set: (v) => set({ offsetMs: Math.round(v) }),
          },
          {
            kind: 'action',
            id: 'calibrate',
            label: 'Calibrate by tapping',
            help: c.inSong
              ? 'Tap along to twenty clicks. This needs the song out of the way: open it from the main menu.'
              : 'Tap along to twenty clicks. The offset is set from how early or late you tapped.',
            button: 'Start',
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
            'Record replays',
            'Saves every song you finish as a replay, with the notes as you played them, to watch again from the Replays tab of the main menu. Off: nothing new is recorded, and the replays you have stay.',
            s.replays,
            (v) => set({ replays: v }),
          ),
          {
            kind: 'slider',
            id: 'replayLimit',
            label: 'Replays kept',
            help: 'How many of your newest replays are saved. Each new one makes the oldest go once there are more; replays you keep never go and do not count. A lower number removes the oldest when you leave the settings.',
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
            help: 'Deletes every saved replay, the ones you kept too. It asks first.',
            button: 'Delete',
            danger: true,
            run: c.deleteReplays,
          },
        ],
      },
    ];
  }

  if (tab === 'shortcuts') {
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
        : 'Select the key, controller button or mouse button to change, then press the one to use instead.';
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
        help: `${prompt}${also.length ? ` Also used by: ${also.join(', ')}.` : ''}`,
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
          : 'Select a lane, then press the key or button to use instead. One already in the row swaps places.';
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
        label: 'Lane keys, Expert',
        help: `Five lanes. ${laneHelp}`,
        caps: s.keys5.map((k, i) => laneKey('keys5', i, k, i)),
      },
      {
        kind: 'keys',
        lanes: true,
        id: 'pad5',
        label: 'Lane buttons, Expert',
        help: `Five lanes. ${laneHelp}`,
        caps: s.pad5.map((b, i) => lanePad('pad5', i, b, i)),
      },
      {
        kind: 'keys',
        lanes: true,
        id: 'keys4',
        label: 'Lane keys, Easy to Hard',
        help: `Four lanes. ${laneHelp}`,
        caps: s.keys4.map((k, i) => laneKey('keys4', i, k, i)),
      },
      {
        kind: 'keys',
        lanes: true,
        id: 'pad4',
        label: 'Lane buttons, Easy to Hard',
        help: `Four lanes. ${laneHelp}`,
        caps: s.pad4.map((b, i) => lanePad('pad4', i, b, i)),
      },
      {
        kind: 'keys',
        id: 'overdrive',
        label: 'Overdrive',
        help: `Starts overdrive when the meter is at least a quarter full. ${laneHelp}`,
        caps: [
          laneKey('overdriveKey', 0, s.overdriveKey),
          lanePad('padOverdrive', 0, s.padOverdrive),
          { id: 'mouse', name: 'Overdrive: no mouse button', content: none },
        ],
      },
    ];
    // A song's controls first: they are what is changed most.
    return [...AREAS.filter((a) => a.id === 'song'), ...AREAS.filter((a) => a.id !== 'song')].map((a) => ({
      title: a.label,
      rows: [...(a.id === 'song' ? lanes : []), ...COMMANDS.filter((cmd) => cmd.area === a.id).map(rowFor)],
    }));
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
            label: 'Connected controllers',
            help: 'Every controller the game can see. Press any button on a controller to wake it.',
            body: none ? (
              <span className="dim">None yet. Press any button on yours.</span>
            ) : (
              <ul className="pad-list">
                {c.snap.pads.map((p) => (
                  <li key={p.index}>
                    <span className="pad-name">{p.name}</span>
                    {!p.standard && <span className="dim">Unusual layout: bind its buttons below.</span>}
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
            label: 'Strength',
            help: 'How hard the controller shakes, in menus and in songs.',
            value: s.rumble,
            options: [
              { value: 'off', label: 'Off' },
              { value: 'weak', label: 'Weak' },
              { value: 'strong', label: 'Strong' },
            ],
            set: (v) => set({ rumble: v as RumbleLevel }),
          },
          toggle('rumbleHits', 'Hits', 'A pulse on every note you hit.', s.rumbleHits, (v) => set({ rumbleHits: v }), s.rumble === 'off'),
          toggle(
            'rumbleMisses',
            'Misses',
            'A dull thud on a missed note.',
            s.rumbleMisses,
            (v) => set({ rumbleMisses: v }),
            s.rumble === 'off',
          ),
          toggle(
            'rumbleSustains',
            'Held notes',
            'A hum while a long note is held.',
            s.rumbleSustains,
            (v) => set({ rumbleSustains: v }),
            s.rumble === 'off',
          ),
          toggle(
            'rumbleOverdrive',
            'Overdrive',
            'A pulse on every beat while overdrive lasts.',
            s.rumbleOverdrive,
            (v) => set({ rumbleOverdrive: v }),
            s.rumble === 'off',
          ),
          {
            kind: 'action',
            id: 'testRumble',
            label: 'Test rumble',
            help: 'Plays one pulse per lane, left to right.',
            button: 'Test',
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
                  `With 3D haptics, hits play on the left or right side following the lane, with a different feel for hits, misses, held notes and overdrive. Off, the controller rumbles like any other. ${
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
                  `The light around the touchpad flashes in a lane’s colour every time you press that lane, glows gold while your streak holds the top multiplier, and light blue in overdrive. ${lightNote}`.trim(),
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
          toggle(
            'touchHaptics',
            'Tap vibration',
            'A short vibration on every pad press, on devices that can vibrate.',
            s.touchHaptics,
            (v) => set({ touchHaptics: v }),
          ),
          {
            kind: 'choice',
            id: 'touchOverdriveSide',
            label: 'Overdrive button',
            help: 'Which side of the screen the overdrive button sits on during a song.',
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
  const modelHelp = `Before a song is charted it is split into drums, bass, vocals and the other instruments, so each part follows its own instrument. The model that does this (Demucs, ${mb(stemModel.bytes)}) is downloaded once and kept on this device.${m.state === 'error' && m.error ? ` ${m.error}` : ''}`;
  const lib = c.library;
  const u = c.update;
  const updateRows: Row[] =
    u.state === 'unsupported'
      ? [
          {
            kind: 'info',
            id: 'version',
            label: 'Version',
            help: 'The game in the browser is always the newest release: there is nothing to update here. The desktop app looks for updates itself.',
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
            help: `You have version ${APP_VERSION}. The game looks for a newer release on GitHub and, when you say so, downloads it, checks that it is genuine, installs it and starts again. Your library, scores and settings stay.${u.state === 'error' ? ` ${u.message}` : ''}`,
          },
          toggle(
            'checkUpdates',
            'Look for updates on start',
            'When the game starts it asks GitHub whether a new release is out, and the main menu shows an Update button when there is one. Nothing is installed until you choose to.',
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
                'Show on Discord',
                'While Discord runs on this computer, your profile shows that you are playing Soundwave: where you are in the menus, and in a song its title, artist, part, difficulty and the time left. Turn it off to show nothing.',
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
          label: 'Export library',
          button: 'Export',
          disabled: lib.busy,
          run: lib.exportLibrary,
          note: lib.exportNote,
          help: 'Saves every song with its charts, the charts you edited by hand, your best scores, your replays and your settings in one file, to move the game to another computer or keep a copy safe. Separated stems are left out: a song makes them again when it is analyzed again.',
        },
        {
          kind: 'action',
          id: 'importLibrary',
          label: 'Import library',
          button: 'Import',
          disabled: lib.busy || c.inSong,
          run: lib.importLibrary,
          note: lib.importNote,
          help: c.inSong
            ? 'Leave the song first: importing restarts the game.'
            : 'Adds the songs from a library backup with their charts and its replays, keeps the better of each best score, and takes over the backup’s settings. Songs you already have stay as they are. The game restarts afterwards.',
        },
        {
          kind: 'action',
          id: 'deleteEverything',
          label: 'Delete everything',
          button: 'Delete',
          danger: true,
          disabled: lib.busy || c.inSong,
          run: lib.deleteEverything,
          help: c.inSong
            ? 'Leave the song first: deleting everything restarts the game.'
            : 'Deletes every song with its charts, the charts you edited by hand, all best scores and replays, and puts every setting back to how the game came. It asks first, and you hold the button to confirm. The downloaded analysis model stays.',
        },
      ],
    },
    {
      title: 'Song analysis',
      rows: [
        // A button only while there is something to press it for.
        m.state === 'absent' || m.state === 'error'
          ? {
              kind: 'action',
              id: 'stemModel',
              label: 'Analysis model',
              help: modelHelp,
              button: m.state === 'error' ? 'Try again' : 'Download',
              disabled: unsupported,
              run: () => void stemModel.ensure().catch(() => {}),
              note: modelNote,
            }
          : { kind: 'info', id: 'stemModel', label: 'Analysis model', help: modelHelp, body: modelNote },
        {
          kind: 'info',
          id: 'analysisDevice',
          label: 'Songs are analyzed by',
          help: 'On a graphics card a song takes about a minute. Without one the processor does the work, which takes several minutes per song. Splitting a song into its instruments needs about 2.5 GB of memory while it runs: on a phone or tablet the browser may close the game partway through, and the song is then best analyzed on a computer.',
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
  first,
  touch,
  changed = false,
  onActive,
}: {
  row: Row;
  active: boolean;
  first: boolean;
  touch: boolean;
  /** The player has it another way than the game came. */
  changed?: boolean;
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
    className: `set-row ${row.kind} ${row.kind === 'keys' && row.lanes ? 'lanes' : ''} ${active ? 'active' : ''} ${row.disabled ? 'disabled' : ''}`,
    onFocus: onActive,
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && onActive(),
    onPointerDown: onActive,
    'data-autofocus': first ? '' : undefined,
  };
  const help = <p className="set-help">{row.help}</p>;
  const label = (
    <span className="set-label">
      {row.label}
      {changed && (
        <span className="set-changed" title="Changed from the default">
          <span className="sr-only"> (changed from the default)</span>
        </span>
      )}
    </span>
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
        {label}
        <span className="set-control toggle" aria-hidden>
          <span className="switch-word">{on ? 'On' : 'Off'}</span>
          <span className={`switch ${on ? 'on' : ''}`} />
        </span>
        {help}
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
        {label}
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
        {help}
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
        {label}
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
        {help}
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
        {label}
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
        {help}
      </div>
    );
  }

  if (row.kind === 'action') {
    return (
      <div {...common}>
        {label}
        <span className="set-control">
          <button type="button" className={`btn small ${row.danger ? 'danger' : ''}`} disabled={row.disabled} onClick={row.run}>
            {row.button}
          </button>
          {row.note}
        </span>
        {help}
      </div>
    );
  }

  if (row.kind === 'keys') {
    return (
      <div {...common} role="group" aria-label={row.label}>
        {label}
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
        {help}
      </div>
    );
  }

  if (row.kind === 'text') {
    return (
      <div {...common}>
        <label className="set-label" htmlFor={`set-${row.id}`}>
          {row.label}
        </label>
        <span className="set-control">
          <input
            id={`set-${row.id}`}
            className="text"
            value={row.value}
            disabled={row.disabled}
            spellCheck={false}
            inputMode="url"
            autoCapitalize="off"
            onChange={(e) => row.set(e.target.value)}
          />
          {row.note}
        </span>
        {help}
      </div>
    );
  }

  return (
    <div {...common} tabIndex={0} role="group" aria-label={row.label}>
      {label}
      <span className="set-control info">{row.body}</span>
      {help}
    </div>
  );
}

/** The poster on wide screens: what the highlighted setting does, as it is set now. */
function Detail({ row, from }: { row: Row; from: Row | null }) {
  const chosen = row.kind === 'choice' ? row.options.find((o) => o.value === row.value) : undefined;
  return (
    <div className="detail-card">
      <h2 className="panel-title">{row.label}</h2>
      <p className="detail-help">{row.help}</p>
      {chosen?.help && (
        <p className="detail-help">
          <b>{chosen.label}:</b> {chosen.help}
        </p>
      )}
      {row.kind === 'slider' && (
        <p className="detail-range">
          <span className="num">{row.format(row.value)}</span>
          <span className="dim">
            {row.format(row.min)} to {row.format(row.max)}
          </span>
        </p>
      )}
      {from && (
        <p className="detail-default">
          The game came with <b>{valueText(from)}</b>.
        </p>
      )}
      {row.disabled && (
        <p className="detail-note">{row.kind === 'action' ? 'Not available right now.' : 'Turned off by another setting on this page.'}</p>
      )}
    </div>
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
            ? 'The Soundwave server you play on. The Online tab has your parties, your account and the way to another server.'
            : 'Playing with friends needs a Soundwave server. The Online tab takes its address or an invite link; the settings below apply once you are on one.',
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
            ? 'Your identity signs you in, with no passwords. It is made the first time you join a server and kept on this device.'
            : c.identity.backedUp
              ? 'Keep the backup file and its passphrase somewhere safe: they sign you in on another device or a new installation.'
              : 'Your identity signs you in, and it is only on this device. If it is lost or the game’s data is cleared, a backup is the way back to your accounts.',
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
          help: 'The name you join new servers with. Each server can have you by another name: change it there, on the Online tab under your account.',
          value: c.identity?.name ?? '',
          set: (v) => void identityStore.setName(v.slice(0, 24)),
        },
        {
          kind: 'action',
          id: 'identityExport',
          label: 'Back up',
          help: 'Saves your identity as a small file, locked with a passphrase you pick. It holds your accounts on every server.',
          button: 'Back up…',
          disabled: !c.identity,
          run: () => c.openIdentity('export'),
        },
        {
          kind: 'action',
          id: 'identityImport',
          label: 'Bring back',
          help: 'Signs you in with a backup file from another device or an earlier installation. It replaces the identity here.',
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
          label: 'When you play one',
          help: 'How a song you do not have reaches you: one shared on the server, or one a party plays.',
          value: s.serverSongs,
          options: [
            {
              value: 'stream',
              label: 'Stream it',
              help: 'Plays without going into your library. Kept on this device for a while, so it starts at once next time.',
            },
            { value: 'download', label: 'Download it', help: 'Goes into your library, to keep and to play offline.' },
          ],
          set: (v) => set({ serverSongs: v as Settings['serverSongs'] }),
        },
        {
          kind: 'choice',
          id: 'streamQuality',
          label: 'Streaming quality',
          help: 'Lower uses less data, for a slow or metered connection. A song the server has no smaller copy of yet comes as shared.',
          disabled: s.serverSongs !== 'stream',
          value: s.streamQuality,
          options: [
            { value: 'high', label: 'High', help: 'As it was shared. The best sound.' },
            { value: 'medium', label: 'Medium', help: 'About 1 MB a minute. Hard to tell apart.' },
            { value: 'low', label: 'Low', help: 'Under 1 MB a minute, for a weak connection.' },
          ],
          set: (v) => set({ streamQuality: v as Settings['streamQuality'] }),
        },
      ],
    },
    {
      title: 'Your songs',
      rows: [
        onOff(
          'shareLibrary',
          'Share my songs with the server',
          'Your analysed songs go to the server, where its owner takes songs, so everyone there can play them. Songs you add later go too. Off: nothing of yours is shared.',
          s.shareLibrary,
          (v) => set({ shareLibrary: v }),
        ),
        onOff(
          'shareSongs',
          'Send party songs to friends without them',
          'In a party you host, a song a player does not have reaches them through the server, so nobody sits it out. The server keeps it only for your party.',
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
          'Post my scores to the leaderboards',
          'Every song you finish while signed in goes to the server’s leaderboards with its run, which the server checks by judging it again.',
          s.postScores,
          (v) => set({ postScores: v }),
        ),
        onOff(
          'shareRuns',
          'Share my runs',
          'Your best run on each chart joins the server’s list of replays by itself, where everyone can watch it. A better one takes its place. Needs your scores to be posted.',
          s.shareRuns && s.postScores,
          (v) => set({ shareRuns: v }),
          !s.postScores,
        ),
        onOff(
          'discordJoin',
          'Let Discord friends join',
          'Your party shows a Join button on your Discord status, and works with Discord’s invites and Ask to Join. Never for a private party. Desktop app only.',
          s.discordJoin,
          (v) => set({ discordJoin: v }),
        ),
      ],
    },
  ];
}
