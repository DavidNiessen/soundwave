/**
 * Searching the settings: what a player types, matched to the setting they mean. The name counts
 * most, then other words for the same thing, then where a setting is, and last its explanation, so
 * a word that is only mentioned somewhere never comes before the setting that is called it.
 */
import type { Row } from './SettingsScreen';

/** A setting and where it is. */
export interface Placed {
  row: Row;
  /** The group it is in, which the results can be narrowed to. */
  group: string;
  /** The names of its group and section. */
  where: string;
  /** A shortcut: it comes after the settings, and beside them only if it has the very word. */
  shortcut?: boolean;
}

/** Words players use for a setting that are not on the screen, by the setting's id. */
const ALSO: Record<string, string> = {
  trackSpeed: 'fast slow hard read scroll track highway velocity',
  laneColours: 'colour color colors blind blindness deuteranopia protanopia tritanopia accessibility palette notes',
  laneShapes: 'colour color blind blindness symbols icons accessibility notes',
  offsetMs: 'late early delay lag latency sync calibrate calibration bluetooth wireless timing',
  calibrate: 'late early delay lag latency sync calibration bluetooth wireless offset tap tapping',
  replays: 'record recording save',
  replayLimit: 'replays storage space',
  deleteReplays: 'clear erase remove',
  keys4: 'bind rebind keyboard lanes controls',
  keys5: 'bind rebind keyboard lanes controls',
  pad4: 'bind rebind gamepad controller lanes controls',
  pad5: 'bind rebind gamepad controller lanes controls',
  overdrive: 'bind rebind star power key button',
  shortcuts: 'keyboard keys bind rebind hotkeys controls mouse',
  connected: 'gamepad controller xbox playstation',
  glyphs: 'icons xbox playstation switch prompts',
  rumble: 'vibration vibrate haptics shake',
  rumbleHits: 'vibration haptics',
  rumbleMisses: 'vibration haptics',
  rumbleSustains: 'vibration haptics sustain',
  rumbleOverdrive: 'vibration haptics',
  testRumble: 'vibration haptics',
  ps5Haptics: 'dualsense vibration playstation',
  lightbar: 'dualsense dualshock led playstation',
  touchHaptics: 'vibration haptics phone mobile tablet',
  touchOverdriveSide: 'phone mobile tablet left right',
  volume: 'volume loud quiet silent mute music sound',
  musicVolume: 'volume loud quiet silent mute theme sound',
  sfxVolume: 'volume loud quiet silent mute effects interface clicks sound',
  testSound: 'audio volume',
  outputDevice: 'output device headphones headset bluetooth audio sound',
  songPreviews: 'preview listen',
  muteUnfocused: 'background unfocused tab alt silent',
  displayMode: 'fullscreen borderless windowed screen monitor display',
  uiScale: 'interface scale zoom big small tiny font letters',
  characterQuality: 'realistic characters materials quality textures auto high classic',
  soundwaveShading: 'realistic characters dots outlines comic',
  serverContent: 'characters custom content skins players look models',
  motion: 'animation animations dizzy sick reduced',
  editTab: 'editor edit track chart charting make hide show remove tabs menu',
  preset: 'graphics quality fps lag stutter choppy slow performance',
  fpsCap: 'fps choppy battery cap limit',
  resolution: 'resolution blurry sharp graphics',
  dynamicResolution: 'adaptive resolution blurry graphics',
  antialias: 'antialiasing jagged graphics',
  glow: 'bloom graphics',
  crowd: 'people audience graphics',
  beams: 'lasers graphics',
  lights: 'graphics',
  effects: 'particles graphics',
  serverInfo: 'account sign login',
  identityInfo: 'account identity login lost',
  identityName: 'nickname username player',
  identityExport: 'account identity save login lost passphrase password',
  identityImport: 'account identity restore import login password',
  postScores: 'leaderboard privacy',
  shareRuns: 'replays privacy',
  shareLibrary: 'library upload privacy',
  shareSongs: 'upload',
  streamQuality: 'data internet slow connection',
  discordStatus: 'activity presence privacy',
  discordJoin: 'activity invite',
  checkForUpdates: 'version update',
  version: 'update',
  exportLibrary: 'export backup transfer move copy',
  importLibrary: 'import restore transfer move load',
  stemModel: 'model demucs download analysis',
  analyzeAtOnce: 'parallel concurrent simultaneous analysis gpu queue several faster',
  analysisDevice: 'gpu cpu analysis slow',
  deleteEverything: 'reset factory clear erase remove wipe',
};

/** Words that say nothing about which setting is meant. */
const FILLER = new Set(
  'a an the my i to of is it its in on and or for too so how do does when what where are be not me can with at game soundwave'.split(' '),
);
/** Choices many settings have, so finding a setting by them would find most of them. */
const COMMON_CHOICE = new Set(['off', 'on', 'low', 'medium', 'high', 'auto', 'no']);

const split = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}’]+/u)
    .filter(Boolean);
const telling = (text: string) => split(text).filter((w) => !FILLER.has(w));

/** What was typed, without filler; a search of filler alone keeps it, and finds nothing. */
const termsOf = (query: string) => {
  const all = split(query);
  const kept = all.filter((w) => !FILLER.has(w));
  return kept.length ? kept : all;
};

/** One letter wrong, missing, added or swapped with the next: "volmue" still finds the volume. */
function near(a: string, b: string): boolean {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

interface Words {
  name: string[];
  also: string[];
  where: string[];
  help: string[];
}
function wordsOf({ row, where, shortcut }: Placed): Words {
  const choices = row.kind === 'choice' ? row.options.flatMap((o) => split(o.label)).filter((w) => !COMMON_CHOICE.has(w)) : [];
  return {
    name: telling(row.label),
    also: shortcut ? ['shortcut', 'key'] : [...split(ALSO[row.id] ?? ''), ...choices],
    where: telling(where),
    // Under a shortcut stands where it works, which is in `where` already.
    help: shortcut ? [] : telling(row.help),
  };
}

/** How well one typed word fits a setting (0: not at all). */
function fit(term: string, w: Words): number {
  const at = w.name.findIndex((x) => x.startsWith(term));
  if (at >= 0) return 100 + (at ? 0 : 20) + (w.name[at] === term ? 10 : 0);
  // One letter, or filler, is only looked for in the names: it starts some word of every explanation.
  if (term.length < 2 || FILLER.has(term)) return 0;
  if (w.also.some((x) => x.startsWith(term))) return 70;
  if (w.name.some((x) => near(term, x))) return 60;
  if (w.where.some((x) => x.startsWith(term))) return 50;
  if (w.also.some((x) => near(term, x))) return 45;
  return term.length > 2 && w.help.some((x) => x.startsWith(term)) ? 25 : 0;
}

/** The settings meant by `query`, the best match first. */
export function findSettings(all: Placed[], query: string): Placed[] {
  const terms = termsOf(query);
  if (!terms.length) return [];
  let hits = all
    .map((placed) => {
      const words = wordsOf(placed);
      const fits = terms.map((t) => fit(t, words));
      return {
        placed,
        every: fits.every(Boolean),
        score: fits.reduce((a, b) => a + b, 0),
        exact: terms.some((t) => words.name.includes(t)),
      };
    })
    .filter((h) => h.score > 0);
  // Every word has to fit; only where no setting has them all do those with some of them count.
  if (hits.some((h) => h.every)) hits = hits.filter((h) => h.every);
  if (hits.some((h) => !h.placed.shortcut)) hits = hits.filter((h) => !h.placed.shortcut || h.exact);
  const best = Math.max(0, ...hits.map((h) => h.score));
  // What is only mentioned somewhere is noise once a setting really fits.
  return hits
    .filter((h) => h.score >= best * 0.5)
    .sort(
      (a, b) =>
        Number(!!a.placed.shortcut) - Number(!!b.placed.shortcut) ||
        b.score - a.score ||
        Number(!!a.placed.row.disabled) - Number(!!b.placed.row.disabled),
    )
    .map((h) => h.placed);
}

/** The groups whose name starts with a word that was typed ("sound" is the Sound group as well). */
export const namesGroup = (name: string, query: string) => termsOf(query).some((t) => t.length > 2 && split(name)[0]?.startsWith(t));

/** A text in pieces, those that were found marked. In an explanation only words of three letters and up. */
export function litParts(text: string, query: string, long = false): { text: string; on: boolean }[] {
  const terms = termsOf(query).filter((t) => !long || t.length > 2);
  const parts: { text: string; on: boolean }[] = [];
  const add = (t: string, on: boolean) => {
    const last = parts.at(-1);
    if (!t) return;
    if (last && last.on === on) last.text += t;
    else parts.push({ text: t, on });
  };
  for (const piece of text.split(/([\p{L}\p{N}’]+)/u)) {
    const word = piece.toLowerCase();
    const term = FILLER.has(word) ? undefined : terms.find((t) => word.startsWith(t));
    if (term) {
      add(piece.slice(0, term.length), true);
      add(piece.slice(term.length), false);
    } else add(piece, !long && terms.some((t) => near(t, word)));
  }
  return parts;
}
