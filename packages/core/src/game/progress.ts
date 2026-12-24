/**
 * The player's progress, worked out from the songs they have finished: the totals, the days in a
 * row, and the milestones with the day each was reached. Nothing here is stored, so a milestone
 * added later counts everything played before it. The game counts its own history with this
 * (apps/web/src/storage/plays.ts), and the server the runs it judged again (apps/server/src/stickers.ts),
 * so the two never count differently.
 */
import { PARTS, type Difficulty, type Part } from '../chart/types.ts';
import { isGold, shownStars } from './scoring.ts';

/** A finished song, as the history keeps it. */
export interface Play {
  id: string;
  /** When it ended (ms since 1970). */
  date: number;
  songId: string;
  title: string;
  artist: string;
  part: Part;
  difficulty: Difficulty;
  score: number;
  stars: number;
  accuracy: number;
  fullCombo: boolean;
  bestStreak: number;
  /** Notes hit. */
  hits: number;
  /** Length of the song, seconds. */
  seconds: number;
  mode: 'solo' | 'versus' | 'showdown';
  /** The parts the song has (missing where it was not known: songs played before the history began). */
  parts?: Part[];
  /** How far the player's clock was ahead of UTC, minutes (the server's entries; without it, this device's clock is meant). */
  offset?: number;
}

/* Days --------------------------------------------------------------------------------------- */

/** The number of the day a moment falls on, by the player's own clock: neighbouring days differ by one, also when the clocks change. */
export function dayOf(ms: number): number {
  const d = new Date(ms);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

/** The day a song was finished on, by the clock of the player who played it. */
export const playDay = (p: Pick<Play, 'date' | 'offset'>) =>
  p.offset === undefined ? dayOf(p.date) : Math.floor((p.date + p.offset * 60_000) / 86_400_000);

/** The hour it was then, 0 to 23. */
export const playHour = (p: Pick<Play, 'date' | 'offset'>) =>
  p.offset === undefined ? new Date(p.date).getHours() : new Date(p.date + p.offset * 60_000).getUTCHours();

/** Midday of a day by the player's clock, to write its date. */
export function dateOfDay(day: number): Date {
  const u = new Date(day * 86_400_000);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), 12);
}

export interface DayStreak {
  /** Days in a row up to today; a streak that ended yesterday still stands until today is over. */
  current: number;
  longest: number;
  /** A song was finished today. */
  today: boolean;
}

export function dayStreak(plays: readonly Play[], now: number, offset?: number): DayStreak {
  const days = [...new Set(plays.map(playDay))].sort((a, b) => a - b);
  const today = playDay({ date: now, offset });
  let longest = 0;
  let run = 0;
  let current = 0;
  days.forEach((d, i) => {
    run = i > 0 && days[i - 1] === d - 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    if (d === today || d === today - 1) current = run;
  });
  return { current, longest, today: days.includes(today) };
}

/** Songs finished on each of the last `count` days, the oldest first and today last. */
export function playsPerDay(plays: readonly Play[], now: number, count: number): number[] {
  const out = new Array<number>(count).fill(0);
  const first = dayOf(now) - count + 1;
  for (const p of plays) {
    const i = playDay(p) - first;
    if (i >= 0 && i < count) out[i]++;
  }
  return out;
}

/* Totals and milestones ----------------------------------------------------------------------- */

export interface Totals {
  /** Songs finished, each time counted. */
  plays: number;
  songs: number;
  seconds: number;
  hits: number;
  bestStreak: number;
  /** Charts (a song's part at a difficulty) with five stars, with gold ones, and with every note hit. */
  fiveStars: number;
  gold: number;
  fullCombos: number;
  /** Songs finished on Expert. */
  expert: number;
  /** Songs finished on every part they have, and with gold stars on every one. */
  everyPart: number;
  everyGold: number;
  days: number;
}

export type FamilyId = Exclude<keyof Totals, 'seconds'> | 'hours';

interface Family {
  id: FamilyId;
  name: string;
  tiers: number[];
  of(t: Totals): number;
  /** What reaching `n` of it takes: "Finish 10 different songs". */
  goal(n: number): string;
}

const n = (x: number) => x.toLocaleString('en-US');
const some = (x: number, one: string, many: string) => (x === 1 ? one : `${n(x)} ${many}`);

export const FAMILIES: Family[] = [
  {
    id: 'plays',
    name: 'Songs finished',
    tiers: [1, 10, 50, 100, 250, 500, 1000],
    of: (t) => t.plays,
    goal: (x) => `Finish ${some(x, 'a song', 'songs')}`,
  },
  {
    id: 'songs',
    name: 'Different songs',
    tiers: [5, 10, 25, 50, 100, 250],
    of: (t) => t.songs,
    goal: (x) => `Finish ${n(x)} different songs`,
  },
  { id: 'days', name: 'Days in a row', tiers: [2, 3, 7, 14, 30, 100, 365], of: (t) => t.days, goal: (x) => `Play ${n(x)} days in a row` },
  {
    id: 'hits',
    name: 'Notes hit',
    tiers: [1000, 10_000, 50_000, 100_000, 500_000, 1_000_000],
    of: (t) => t.hits,
    goal: (x) => `Hit ${n(x)} notes`,
  },
  {
    id: 'bestStreak',
    name: 'Longest note streak',
    tiers: [50, 100, 250, 500, 1000, 2000],
    of: (t) => t.bestStreak,
    goal: (x) => `Hit ${n(x)} notes in a row`,
  },
  {
    id: 'fiveStars',
    name: 'Five stars',
    tiers: [1, 10, 25, 50, 100, 250],
    of: (t) => t.fiveStars,
    goal: (x) => `Get five stars on ${some(x, 'a chart', 'charts')}`,
  },
  {
    id: 'gold',
    name: 'Gold stars',
    tiers: [1, 5, 10, 25, 50, 100],
    of: (t) => t.gold,
    goal: (x) => `Get gold stars on ${some(x, 'a chart', 'charts')}`,
  },
  {
    id: 'fullCombos',
    name: 'Full combos',
    tiers: [1, 5, 10, 25, 50, 100],
    of: (t) => t.fullCombos,
    goal: (x) => `Hit every note of ${some(x, 'a chart', 'charts')}`,
  },
  {
    id: 'expert',
    name: 'Expert',
    tiers: [1, 5, 10, 25, 50, 100],
    of: (t) => t.expert,
    goal: (x) => `Finish ${some(x, 'a song', 'songs')} on Expert`,
  },
  {
    id: 'everyPart',
    name: 'The whole band',
    tiers: [1, 5, 10, 25, 50],
    of: (t) => t.everyPart,
    goal: (x) => `Play every part of ${some(x, 'a song', 'songs')}`,
  },
  {
    id: 'everyGold',
    name: 'All gold',
    tiers: [1, 3, 5, 10, 25],
    of: (t) => t.everyGold,
    goal: (x) => `Get gold stars on every part of ${some(x, 'a song', 'songs')}`,
  },
  {
    id: 'hours',
    name: 'Time played',
    tiers: [1, 5, 10, 25, 50, 100],
    of: (t) => t.seconds / 3600,
    goal: (x) => `Play for ${some(x, 'an hour', 'hours')}`,
  },
];

export interface Reached {
  family: FamilyId;
  tier: number;
  goal: string;
  /** The song that reached it, and when. */
  playId: string;
  date: number;
}

export interface Milestone {
  id: FamilyId;
  name: string;
  value: number;
  tiers: number[];
  /** How many of the tiers are reached. */
  reached: number;
  /** What comes next (missing once every tier is reached), what there is of it, and how far along that is, 0..1. */
  next?: { tier: number; goal: string; share: number; have: number };
}

export interface Progress {
  totals: Totals;
  milestones: Milestone[];
  /** Every tier reached, the latest first. */
  reached: Reached[];
}

/** What is known of one song so far. */
interface SongTally {
  parts?: Part[];
  played: Set<Part>;
  gold: Set<Part>;
  expert: boolean;
}

/** A song of one part has no "every part" to speak of. */
const holds = (parts: readonly Part[], done: Set<Part>) => parts.length > 1 && parts.every((p) => done.has(p));

export function progressOf(plays: readonly Play[], now = Date.now()): Progress {
  const sorted = [...plays].sort((a, b) => a.date - b.date);
  const songs = new Map<string, SongTally>();
  const five = new Set<string>();
  const gold = new Set<string>();
  const full = new Set<string>();
  const everyPart = new Set<string>();
  const everyGold = new Set<string>();
  const t: Totals = {
    plays: 0,
    songs: 0,
    seconds: 0,
    hits: 0,
    bestStreak: 0,
    fiveStars: 0,
    gold: 0,
    fullCombos: 0,
    expert: 0,
    everyPart: 0,
    everyGold: 0,
    days: 0,
  };
  const at = FAMILIES.map(() => 0);
  const reached: Reached[] = [];
  let day = Number.NaN;
  let run = 0;

  for (const p of sorted) {
    const chart = `${p.songId}:${p.part}:${p.difficulty}`;
    let song = songs.get(p.songId);
    if (!song) songs.set(p.songId, (song = { played: new Set(), gold: new Set(), expert: false }));
    if (p.parts?.length) song.parts = p.parts;
    song.played.add(p.part);
    if (shownStars(p.stars) === 5) five.add(chart);
    if (isGold(p.stars)) {
      gold.add(chart);
      song.gold.add(p.part);
    }
    if (p.fullCombo) full.add(chart);
    if (p.difficulty === 'expert' && !song.expert) {
      song.expert = true;
      t.expert++;
    }
    // A song whose parts are not known counts once all four are done, which is enough for any song.
    if (holds(song.parts ?? PARTS, song.played)) everyPart.add(p.songId);
    if (holds(song.parts ?? PARTS, song.gold)) everyGold.add(p.songId);
    const d = playDay(p);
    if (d !== day) run = d === day + 1 ? run + 1 : 1;
    day = d;

    t.plays++;
    t.songs = songs.size;
    t.seconds += p.seconds;
    t.hits += p.hits;
    t.bestStreak = Math.max(t.bestStreak, p.bestStreak);
    t.fiveStars = five.size;
    t.gold = gold.size;
    t.fullCombos = full.size;
    t.everyPart = everyPart.size;
    t.everyGold = everyGold.size;
    t.days = Math.max(t.days, run);

    FAMILIES.forEach((f, i) => {
      const value = f.of(t);
      while (at[i] < f.tiers.length && value >= f.tiers[at[i]]) {
        const tier = f.tiers[at[i]++];
        reached.push({ family: f.id, tier, goal: f.goal(tier), playId: p.id, date: p.date });
      }
    });
  }

  // The longest run of days earned what it earned; the next goal is reached from the one going on now.
  const streak = dayStreak(plays, now, sorted.at(-1)?.offset).current;
  const milestones = FAMILIES.map((f, i): Milestone => {
    const value = f.of(t);
    const have = f.id === 'days' ? streak : value;
    const tier = f.tiers[at[i]];
    return {
      id: f.id,
      name: f.name,
      value,
      tiers: f.tiers,
      reached: at[i],
      ...(tier === undefined ? {} : { next: { tier, goal: f.goal(tier), share: Math.min(1, have / tier), have } }),
    };
  });
  return { totals: t, milestones, reached: reached.reverse() };
}

/** The milestones closest to being reached, the closest first; ones not begun come last. */
export function nextGoals(milestones: readonly Milestone[], count: number): (Milestone & { next: NonNullable<Milestone['next']> })[] {
  return milestones
    .filter((m): m is Milestone & { next: NonNullable<Milestone['next']> } => !!m.next)
    .sort((a, b) => b.next.share - a.next.share)
    .slice(0, count);
}

/** The milestones one song reached. Of one kind only the highest: ten songs finished says more than one. */
export function reachedBy(progress: Progress, playId: string): Reached[] {
  const best = new Map<FamilyId, Reached>();
  for (const r of progress.reached) if (r.playId === playId && r.tier > (best.get(r.family)?.tier ?? 0)) best.set(r.family, r);
  return [...best.values()];
}

/** A whole number as it is written everywhere, and time played as hours and minutes. */
export function valueWords(m: Pick<Milestone, 'id' | 'value'>): string {
  return m.id === 'hours' ? timeWords(m.value * 3600) : n(m.value);
}

export function timeWords(seconds: number): string {
  const min = Math.floor(seconds / 60);
  return min < 60 ? `${min} min` : `${n(Math.floor(min / 60))} h ${min % 60} min`;
}
