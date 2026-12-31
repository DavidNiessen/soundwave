import { MOST_AT_ONCE } from '../analysis/separation/support';
import { normalizeBindings, type BindingOverrides } from '../input/bindings';
import type { GlyphStyle, PadInput } from '../input/pads';
import { isLaneColours, type LaneColours, type LaneLook } from '../render/tilePalette';
import { DEFAULT_REPLAY_LIMIT, REPLAY_LIMIT } from '../storage/replays';
import { DEFAULT_GRAPHICS, normalizeGraphics, type GraphicsSettings } from './graphics';
import { DEFAULT_STAGES, normalizeStages, type StageSettings } from './stages';
import { DEFAULT_VIDEO_EXPORT, normalizeVideoExport, type VideoExportSettings } from './videoExport';

/** Just me; with friends nearby (a session the desktop app hosts); on a server. */

/** Whether the audio offset was calibrated on the output device in use. */
export const isCalibrated = (s: Settings) => s.calibratedOn !== null && s.calibratedOn === s.outputDevice;

export interface Settings {
  /** How fast the track scrolls, as a multiple of the usual speed (see TRACK_SPEED). */
  trackSpeed: number;
  /** The five lanes' colours: the usual ones, or a set for players who mix some of them up. */
  laneColours: LaneColours;
  /** Each lane's tiles and target carry a shape of their own as well. */
  laneShapes: boolean;
  /** Audio/visual offset in milliseconds (positive = notes later). */
  offsetMs: number;
  volume: number;
  /** The orchestral theme behind the menus, 0..1. */
  musicVolume: number;
  /** Menu and interface sound effects, 0..1 (separate from the music). */
  sfxVolume: number;
  /** A song plays a preview by itself while its row is highlighted or its page is open. */
  songPreviews: boolean;
  /** Silence while the game's window is not the focused one. */
  muteUnfocused: boolean;
  /** The audio output to play through: a device id of this browser, or '' for the system's default. */
  outputDevice: string;
  /** That device's name, to show it while it is unplugged. */
  outputDeviceName: string;
  keys4: string[];
  keys5: string[];
  overdriveKey: string;
  /** Controller lanes (positional button names, see input/pads.ts) for 4 and 5 lanes. */
  pad4: PadInput[];
  pad5: PadInput[];
  padOverdrive: PadInput;
  /** Button glyphs: matched to the controller in use, or a fixed style. */
  glyphs: 'auto' | GlyphStyle;
  rumble: RumbleLevel;
  rumbleHits: boolean;
  rumbleMisses: boolean;
  rumbleSustains: boolean;
  rumbleOverdrive: boolean;
  /** A PS5 controller's own haptics (desktop app, by cable) instead of its plain rumble. */
  ps5Haptics: boolean;
  /** A PlayStation controller's light bar follows the song (desktop app, by cable). */
  lightbar: boolean;
  /** The player's own keys, buttons and mouse buttons for the game's shortcuts (see input/bindings). */
  bindings: BindingOverrides;
  /** The 3D stage behind the highway. */
  graphics: GraphicsSettings;
  /** How the stage looks: the one in use and the player's own (see stages.ts). */
  stage: StageSettings;
  /** How the desktop app's window fills the screen. */
  displayMode: DisplayMode;
  /** Interface size relative to the automatic one (which already grows with the window), 0.85..1.3. */
  uiScale: number;
  /** Menu motion: follow the system preference, or always calm / always full. */
  motion: MotionPref;
  /** Whether the main menu has its Edit tab. Edited charts are played either way. */
  editTab: boolean;
  /** A short vibration on every touch-pad press, where the device supports it. */
  touchHaptics: boolean;
  /** Which side of the screen the touch overdrive button sits on. */
  touchOverdriveSide: 'left' | 'right';
  /** Every finished song is saved as a replay. */
  replays: boolean;
  /** How many replays are kept; older ones make room for new ones (kept replays aside). */
  replayLimit: number;
  /** How a replay's video is made (asked each time it is exported, remembered from the last). */
  videoExport: VideoExportSettings;
  /** The desktop app looks for a new release when it starts. */
  checkUpdates: boolean;
  /** The desktop app shows what is being played on the player's Discord profile. */
  discordStatus: boolean;
  /** Finished songs go to the server's leaderboards, with their runs, while signed in. */
  postScores: boolean;
  /** A posted run also joins the server's list of replays when it is the player's best shared one on its chart. */
  shareRuns: boolean;
  /** Discord friends can join this player's session or party from their status (never a private one). */
  discordJoin: boolean;
  /** The songs of a party this player hosts go to the players who lack them, through the server (src/net/partySongs.ts). */
  shareSongs: boolean;
  /**
   * Songs that come from a server (another player's shared song, or a party's song this player
   * lacks): streamed (kept on the device for a while, never in the library) or downloaded into the
   * library.
   */
  serverSongs: 'stream' | 'download';
  /** Whether what a server adds to the game (characters) is shown, and downloaded for it. */
  serverContent: boolean;
  characterQuality: 'classic' | 'auto' | 'high';
  soundwaveShading: boolean;
  /** The quality songs are streamed in: as shared, or a smaller copy for a slow connection (src/net/streamQuality.ts). */
  streamQuality: 'high' | 'medium' | 'low';
  /** This player's songs are shared to the servers they sign in to (where the server takes songs). */
  shareLibrary: boolean;
  /** The servers already asked whether to share this player's songs, by address. */
  shareAsked: string[];
  /** How many songs are analyzed at once, on a device that can do several (see mostAtOnce in analysis/separation/support.ts). */
  analyzeAtOnce: number;
  /** The output device the offset was last calibrated on ('' for the system default), or null: never calibrated. */
  calibratedOn: string | null;
  /** Which volume defaults the stored volumes have been brought up to (not shown; see normalizeSettings). */
  volumeDefaults: number;
}

/**
 * The track speed's range and steps. 1x moves notes at BASE_SPEED highway units per second (the
 * speed the game always had by default).
 */
export const TRACK_SPEED = { min: 0.5, max: 3, step: 0.05 } as const;
const BASE_SPEED = 9;

/** How the player has the lanes look, for whatever draws them. */
export const laneLook = (s: Settings): LaneLook => ({ colours: s.laneColours, shapes: s.laneShapes });

/** Highway units per second at a track speed. */
export const highwaySpeed = (trackSpeed: number) => trackSpeed * BASE_SPEED;

/** A track speed on the slider's steps and within its range. */
export function clampTrackSpeed(v: number): number {
  if (!Number.isFinite(v)) return 1;
  const stepped = Math.round(v / TRACK_SPEED.step) * TRACK_SPEED.step;
  return Math.min(TRACK_SPEED.max, Math.max(TRACK_SPEED.min, Number(stepped.toFixed(2))));
}

/** A number of replays to keep, on the slider's steps and within its range. */
export function clampReplayLimit(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_REPLAY_LIMIT;
  return Math.min(REPLAY_LIMIT.max, Math.max(REPLAY_LIMIT.min, Math.round(v / REPLAY_LIMIT.step) * REPLAY_LIMIT.step));
}

export type MotionPref = 'system' | 'reduced' | 'full';

export type RumbleLevel = 'off' | 'weak' | 'strong';
/** Fullscreen, a borderless window covering the monitor, or a normal window. */
export type DisplayMode = 'fullscreen' | 'borderless' | 'windowed';
export const DISPLAY_MODES: readonly DisplayMode[] = ['fullscreen', 'borderless', 'windowed'];

/**
 * The volume defaults in use. 1: menu music 60%, interface sounds 70%. 2: 30% and 90%. Settings are
 * stored whole, so a raised number lets stored volumes that were never changed follow, once.
 */
const VOLUME_DEFAULTS = 2;

export const DEFAULT_SETTINGS: Settings = {
  trackSpeed: 1,
  laneColours: 'standard',
  laneShapes: false,
  offsetMs: 0,
  volume: 0.9,
  musicVolume: 0.3,
  sfxVolume: 0.9,
  songPreviews: true,
  muteUnfocused: true,
  outputDevice: '',
  outputDeviceName: '',
  keys4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  keys5: ['KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
  overdriveKey: 'Space',
  // The usual five-lane controller layout: D-pad left and right for the left hand, the left, top
  // and right face buttons for the right hand (four lanes skip the top one), right trigger for
  // overdrive. Positional names, so the same buttons on every controller.
  pad4: ['b14', 'b15', 'b2', 'b1'],
  pad5: ['b14', 'b15', 'b2', 'b3', 'b1'],
  padOverdrive: 'b7',
  glyphs: 'auto',
  rumble: 'strong',
  rumbleHits: true,
  rumbleMisses: true,
  rumbleSustains: true,
  rumbleOverdrive: true,
  ps5Haptics: true,
  lightbar: true,
  bindings: {},
  graphics: DEFAULT_GRAPHICS,
  stage: DEFAULT_STAGES,
  displayMode: 'borderless',
  uiScale: 1,
  motion: 'system',
  editTab: true,
  touchHaptics: true,
  touchOverdriveSide: 'right',
  replays: true,
  replayLimit: DEFAULT_REPLAY_LIMIT,
  videoExport: DEFAULT_VIDEO_EXPORT,
  checkUpdates: true,
  discordStatus: true,
  postScores: true,
  shareRuns: true,
  discordJoin: false,
  shareSongs: true,
  serverSongs: 'stream',
  serverContent: true,
  characterQuality: 'classic',
  soundwaveShading: false,
  streamQuality: 'high',
  shareLibrary: false,
  shareAsked: [],
  analyzeAtOnce: 2,
  calibratedOn: null,
  volumeDefaults: VOLUME_DEFAULTS,
};

/** Controller defaults of an earlier version, replaced by the current ones when stored unchanged. */
const OLD_PAD_DEFAULTS = { pad4: 'b6,b4,b5,b7', pad5: 'b6,b4,b0,b5,b7', padOverdrive: 'b3' };

/** Settings stored by an older version may lack fields or have bindings of the wrong length. */
export function normalizeSettings(raw: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...raw };
  if (`${s.pad4}` === OLD_PAD_DEFAULTS.pad4 && `${s.pad5}` === OLD_PAD_DEFAULTS.pad5 && s.padOverdrive === OLD_PAD_DEFAULTS.padOverdrive) {
    Object.assign(s, { pad4: [...DEFAULT_SETTINGS.pad4], pad5: [...DEFAULT_SETTINGS.pad5], padOverdrive: DEFAULT_SETTINGS.padOverdrive });
  }
  // Rumble used to be on/off plus a strength.
  const r = s.rumble as unknown;
  if (r === true) s.rumble = 'strong';
  else if (r === false) s.rumble = 'off';
  else if (r !== 'off' && r !== 'weak' && r !== 'strong') s.rumble = DEFAULT_SETTINGS.rumble;
  // Note speed (highway units per second) became the track speed, a multiple of the old default.
  const noteSpeed = (raw as { noteSpeed?: unknown }).noteSpeed;
  if (raw.trackSpeed === undefined && typeof noteSpeed === 'number') s.trackSpeed = noteSpeed / BASE_SPEED;
  s.trackSpeed = clampTrackSpeed(Number(s.trackSpeed));
  if (!isLaneColours(s.laneColours)) s.laneColours = 'standard';
  s.laneShapes = s.laneShapes === true;
  // The analysis service's switch and address went when the analysis moved into the game.
  for (const old of ['noteSpeed', 'rumbleStrength', 'dualSenseHaptics', 'mlEnabled', 'mlUrl']) delete (s as Record<string, unknown>)[old];
  // Volumes still at the first defaults move to the current ones, once; a choice made after that stays.
  if (!(Number(raw.volumeDefaults) >= 2) && s.musicVolume === 0.6 && s.sfxVolume === 0.7) {
    s.musicVolume = DEFAULT_SETTINGS.musicVolume;
    s.sfxVolume = DEFAULT_SETTINGS.sfxVolume;
  }
  s.volumeDefaults = VOLUME_DEFAULTS;
  s.graphics = normalizeGraphics(s.graphics);
  s.stage = normalizeStages(s.stage);
  if (!DISPLAY_MODES.includes(s.displayMode)) s.displayMode = DEFAULT_SETTINGS.displayMode;
  s.uiScale = Math.min(1.3, Math.max(0.85, Number(s.uiScale) || 1));
  if (!['system', 'reduced', 'full'].includes(s.motion)) s.motion = 'system';
  s.touchHaptics = Boolean(s.touchHaptics);
  s.ps5Haptics = Boolean(s.ps5Haptics);
  s.lightbar = Boolean(s.lightbar);
  s.bindings = normalizeBindings(s.bindings);
  s.muteUnfocused = Boolean(s.muteUnfocused);
  s.songPreviews = Boolean(s.songPreviews);
  s.checkUpdates = Boolean(s.checkUpdates);
  s.replays = Boolean(s.replays);
  s.replayLimit = clampReplayLimit(Number(s.replayLimit));
  s.videoExport = normalizeVideoExport(s.videoExport);
  s.discordStatus = Boolean(s.discordStatus);
  delete (s as unknown as { displayName?: string }).displayName;
  s.postScores = s.postScores !== false;
  s.editTab = s.editTab !== false;
  s.shareRuns = s.shareRuns !== false;
  s.discordJoin = Boolean(s.discordJoin);
  s.shareSongs = s.shareSongs !== false;
  if (s.characterQuality !== 'auto' && s.characterQuality !== 'high') s.characterQuality = 'classic';
  s.soundwaveShading = s.soundwaveShading === true;
  s.serverContent = s.serverContent !== false;
  // Keeping a party's songs was the setting before songs could be streamed or downloaded.
  const legacy = (s as unknown as { keepPartySongs?: boolean }).keepPartySongs;
  if (s.serverSongs !== 'stream' && s.serverSongs !== 'download') s.serverSongs = legacy ? 'download' : 'stream';
  if (s.streamQuality !== 'high' && s.streamQuality !== 'medium' && s.streamQuality !== 'low') s.streamQuality = 'high';
  delete (s as unknown as { keepPartySongs?: boolean }).keepPartySongs;
  s.shareLibrary = s.shareLibrary === true;
  s.analyzeAtOnce = Math.min(MOST_AT_ONCE, Math.max(1, Math.round(Number(s.analyzeAtOnce)) || DEFAULT_SETTINGS.analyzeAtOnce));
  s.shareAsked = Array.isArray(s.shareAsked) ? s.shareAsked.filter((x): x is string => typeof x === 'string').slice(-50) : [];
  // Settings from before the game kept where the offset was set: an offset already set came from a
  // calibration on the output used then.
  if (!('calibratedOn' in raw) && typeof s.offsetMs === 'number' && s.offsetMs !== 0)
    s.calibratedOn = typeof s.outputDevice === 'string' ? s.outputDevice : '';
  if (typeof s.calibratedOn !== 'string') s.calibratedOn = null;
  if (typeof s.outputDevice !== 'string') s.outputDevice = '';
  if (typeof s.outputDeviceName !== 'string' || !s.outputDevice) s.outputDeviceName = '';
  if (s.touchOverdriveSide !== 'left') s.touchOverdriveSide = 'right';
  for (const k of ['keys4', 'keys5', 'pad4', 'pad5'] as const) {
    if (!Array.isArray(s[k]) || s[k].length !== DEFAULT_SETTINGS[k].length) s[k] = [...DEFAULT_SETTINGS[k]];
  }
  return s;
}

const KEY = 'soundwave.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeSettings(JSON.parse(raw));
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

export const keyLabel = (code: string) => (code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code);
