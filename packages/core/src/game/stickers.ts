/**
 * The stickers a player earns by playing: one for each milestone, one for each of their songs, and
 * a few secret ones. A sticker's finish says how far it has come: normal, silver, gold, then holo.
 *
 * All of it is worked out from finished songs (progress.ts): the game counts its own history, the
 * server the runs it judged again, with this same code. Only playing earns a sticker.
 */
import { PARTS, type Part } from '../chart/types.ts';
import { FAMILIES, playHour, progressOf, type FamilyId, type Play } from './progress.ts';
import { STICKER_SPOTS, type StuckOn, type StuckStickers, type WornSticker, type WornStickers } from '../net/protocol.ts';
import { isGold, shownStars } from './scoring.ts';

/** Normal, silver, gold, holo; and glow, which only the secret ones have. */
export type Finish = 0 | 1 | 2 | 3 | 4;
export const FINISHES = ['Normal', 'Silver', 'Gold', 'Holo', 'Glow'] as const;
export const GLOW: Finish = 4;
/** Whether it is a finish at all, and not a sticker still to be earned. */
export const isEarned = (f: Finish | -1): f is Finish => f >= 0;

/** The finish of each step of a milestone, by how many steps it has: the last is holo, the one before it gold. */
const STEPS: Record<number, readonly Finish[]> = { 5: [0, 1, 1, 2, 3], 6: [0, 0, 1, 1, 2, 3], 7: [0, 0, 1, 1, 2, 2, 3] };

/** How the milestones' stickers lie in the case: shapes and colours apart from their like. */
const IN_CASE: readonly FamilyId[] = [
  'plays',
  'fiveStars',
  'songs',
  'gold',
  'days',
  'everyPart',
  'hits',
  'fullCombos',
  'expert',
  'bestStreak',
  'hours',
  'everyGold',
];

/** What each finish of a song's own sticker takes. */
export const SONG_GOALS = [
  'Finish it on every part',
  'Get five stars on every part',
  'Get gold stars on every part',
  'Get gold stars on every part, on Expert',
] as const;

export type SecretId = 'night' | 'encore' | 'set' | 'photo' | 'last' | 'top';
export const SECRETS: { id: SecretId; name: string; how: string }[] = [
  { id: 'night', name: 'Night shift', how: 'Finish a song between midnight and four in the morning' },
  { id: 'encore', name: 'Encore', how: 'Finish the same song three times in a row' },
  { id: 'set', name: 'Perfect set', how: 'Get five stars on four different songs in a row' },
  { id: 'photo', name: 'Photo finish', how: 'Win a Versus song by less than 100 points' },
  { id: 'last', name: 'Last one standing', how: 'Win a Showdown' },
  { id: 'top', name: 'Top spot', how: 'Be first on a leaderboard with someone behind you' },
];
/** The secrets that take other players: only a server can say they happened. */
export type FeatId = Extract<SecretId, 'photo' | 'last' | 'top'>;
/** A Versus is a photo finish when this many points or fewer lie between the first two. */
export const PHOTO_POINTS = 99;

/** How far a song's own sticker has come. */
export interface SongStanding {
  id: string;
  title: string;
  artist: string;
  /** The parts it has. */
  parts: number;
  /** For each finish, the parts that are done. */
  done: [number, number, number, number];
  /** When each finish was earned; its length says how many are. */
  dates: number[];
}

/** Everything a count of finished songs says about the stickers: small enough to send. */
export interface Tally {
  values: Record<FamilyId, number>;
  /** Days in a row up to now. */
  streak: number;
  reached: { family: FamilyId; tier: number; date: number }[];
  songs: SongStanding[];
  secrets: { id: SecretId; date: number }[];
}

export function tallyOf(plays: readonly Play[], feats: readonly { id: FeatId; date: number }[] = [], now = Date.now()): Tally {
  const sorted = [...plays].sort((a, b) => a.date - b.date);
  const { milestones, reached } = progressOf(sorted, now);
  const secrets = new Map<SecretId, number>();
  const found = (id: SecretId, date: number) => {
    if (!secrets.has(id)) secrets.set(id, date);
  };
  const songs = new Map<string, { s: SongStanding; parts?: readonly Part[]; done: Set<Part>[] }>();
  sorted.forEach((p, i) => {
    let song = songs.get(p.songId);
    if (!song) {
      song = {
        s: { id: p.songId, title: p.title, artist: p.artist, parts: PARTS.length, done: [0, 0, 0, 0], dates: [] },
        done: [new Set(), new Set(), new Set(), new Set()],
      };
      songs.set(p.songId, song);
    }
    if (p.parts?.length) song.parts = p.parts;
    const gold = isGold(p.stars);
    [true, shownStars(p.stars) === 5, gold, gold && p.difficulty === 'expert'].forEach((ok, f) => ok && song.done[f].add(p.part));
    // A song whose parts are not known takes all four, which is enough for any song.
    const parts = song.parts ?? PARTS;
    song.s.title = p.title;
    song.s.artist = p.artist;
    song.s.parts = parts.length;
    song.s.done = song.done.map((d) => parts.filter((x) => d.has(x)).length) as SongStanding['done'];
    while (song.s.dates.length < 4 && song.s.done[song.s.dates.length] === parts.length) song.s.dates.push(p.date);

    if (playHour(p) < 4) found('night', p.date);
    if (i >= 2 && sorted[i - 1].songId === p.songId && sorted[i - 2].songId === p.songId) found('encore', p.date);
    const four = i >= 3 ? sorted.slice(i - 3, i + 1) : [];
    if (four.length && four.every((x) => shownStars(x.stars) === 5) && new Set(four.map((x) => x.songId)).size === 4) found('set', p.date);
  });
  for (const f of feats) found(f.id, f.date);
  const days = milestones.find((m) => m.id === 'days');
  return {
    values: Object.fromEntries(milestones.map((m) => [m.id, m.value])) as Tally['values'],
    streak: days?.next?.have ?? days?.value ?? 0,
    reached: reached.map(({ family, tier, date }) => ({ family, tier, date })),
    songs: [...songs.values()].map((x) => x.s),
    secrets: [...secrets].map(([id, date]) => ({ id, date })),
  };
}

/**
 * Two counts of one player (this device's and a server's) as one: of everything the further of the
 * two, so a song played on another device is not missing and one counted twice counts once.
 */
export function mergeTallies(a: Tally, b: Tally | null | undefined): Tally {
  if (!b) return a;
  const earliest = <T extends { date: number }>(list: readonly T[], key: (x: T) => string) => {
    const by = new Map<string, T>();
    for (const x of list) if (!((by.get(key(x))?.date ?? Infinity) <= x.date)) by.set(key(x), x);
    return [...by.values()];
  };
  const songs = new Map(a.songs.map((s) => [s.id, s]));
  for (const s of b.songs) {
    const mine = songs.get(s.id);
    const far = !mine || s.dates.length > mine.dates.length ? s : mine;
    const share = (x: SongStanding, f: number) => x.done[f] / x.parts;
    songs.set(s.id, {
      ...far,
      done: far.done.map((_, f) => {
        const best = mine && share(mine, f) > share(s, f) ? mine : s;
        return Math.min(far.parts, best.done[f]);
      }) as SongStanding['done'],
    });
  }
  return {
    values: Object.fromEntries(FAMILIES.map((f) => [f.id, Math.max(a.values[f.id] ?? 0, b.values[f.id] ?? 0)])) as Tally['values'],
    streak: Math.max(a.streak, b.streak),
    reached: earliest([...a.reached, ...b.reached], (r) => `${r.family}:${r.tier}`),
    songs: [...songs.values()],
    secrets: earliest([...a.secrets, ...b.secrets], (s) => s.id),
  };
}

/** One finish of a sticker: what it takes, and what is left of that. */
export interface StickerStep {
  finish: Finish;
  goal: string;
  /** The number printed on it (milestones). */
  label: string;
  /** "12 to go" while it is not earned. */
  left: string;
  /** When it was earned. */
  date?: number;
}

export interface Sticker {
  /** Names it for good: `m:plays`, `s:<song id>`, `x:night`. */
  key: string;
  kind: 'milestone' | 'song' | 'secret';
  /** The milestone's or secret's id, or the song's. */
  id: string;
  name: string;
  artist?: string;
  /** -1 while it is not earned. */
  finish: Finish | -1;
  /** How many steps are behind it: a milestone's number can grow within one finish. */
  steps: number;
  label: string;
  /** What earned it as it is now, and when. */
  got?: string;
  date?: number;
  /** One for each finish (none for a secret). */
  finishes: StickerStep[];
  next?: { goal: string; share: number; words: string; finish: Finish };
}

const n = (x: number) => x.toLocaleString('en-US');
/** A number as it fits on a sticker: 50, 1K, 1M. */
export const shortNumber = (x: number) => (x >= 1e6 ? `${x / 1e6}M` : x >= 1000 ? `${x / 1000}K` : String(x));

function milestoneSticker(f: (typeof FAMILIES)[number], tally: Tally): Sticker {
  const value = tally.values[f.id] ?? 0;
  const have = f.id === 'days' ? tally.streak : value;
  const dates = new Map(tally.reached.filter((r) => r.family === f.id).map((r) => [r.tier, r.date]));
  const steps = f.tiers.filter((t) => value >= t).length;
  const finishAt = STEPS[f.tiers.length];
  const tier = f.tiers[steps];
  const hours = f.id === 'hours';
  return {
    key: `m:${f.id}`,
    kind: 'milestone',
    id: f.id,
    name: f.name,
    finish: steps ? finishAt[steps - 1] : -1,
    steps,
    label: shortNumber(f.tiers[Math.max(0, steps - 1)]),
    ...(steps ? { got: f.goal(f.tiers[steps - 1]), date: dates.get(f.tiers[steps - 1]) } : {}),
    finishes: ([0, 1, 2, 3] as const).map((finish) => {
      const t = f.tiers[finishAt.indexOf(finish)];
      return {
        finish,
        goal: f.goal(t),
        label: shortNumber(t),
        left: value >= t ? '' : `${n(Math.ceil(t - have))} to go`,
        ...(value >= t ? { date: dates.get(t) } : {}),
      };
    }),
    ...(tier === undefined
      ? {}
      : {
          next: {
            goal: f.goal(tier),
            share: Math.min(1, have / tier),
            words: `${hours ? n(Math.floor(have * 10) / 10) : n(have)} of ${n(tier)}`,
            finish: finishAt[steps],
          },
        }),
  };
}

function songSticker(s: SongStanding): Sticker {
  const steps = s.dates.length;
  const parts = (x: number) => `${x} ${x === 1 ? 'part' : 'parts'}`;
  return {
    key: `s:${s.id}`,
    kind: 'song',
    id: s.id,
    name: s.title,
    artist: s.artist,
    finish: (steps - 1) as Finish | -1,
    steps,
    label: '',
    ...(steps ? { got: SONG_GOALS[steps - 1], date: s.dates[steps - 1] } : {}),
    finishes: ([0, 1, 2, 3] as const).map((finish) => ({
      finish,
      goal: SONG_GOALS[finish],
      label: '',
      left: finish < steps ? '' : `${parts(Math.max(1, s.parts - s.done[finish]))} to go`,
      ...(finish < steps ? { date: s.dates[finish] } : {}),
    })),
    ...(steps < 4
      ? {
          next: {
            goal: SONG_GOALS[steps],
            share: s.done[steps] / s.parts,
            words: `${s.done[steps]} of ${parts(s.parts)}`,
            finish: steps as Finish,
          },
        }
      : {}),
  };
}

export interface Collection {
  milestones: Sticker[];
  /** The furthest first; `songs` in the library that were never finished stand last. */
  songs: Sticker[];
  secrets: Sticker[];
}

/** Every sticker as it stands. `library`: the songs that can be played, and the parts each has. */
export function collectionOf(
  tally: Tally,
  library: readonly { id: string; title: string; artist: string; parts?: number }[] = [],
): Collection {
  const played = new Set(tally.songs.map((s) => s.id));
  const waiting = library
    .filter((s) => !played.has(s.id))
    .map((s): SongStanding => ({ ...s, parts: s.parts || PARTS.length, done: [0, 0, 0, 0], dates: [] }));
  return {
    milestones: [...FAMILIES].sort((a, b) => IN_CASE.indexOf(a.id) - IN_CASE.indexOf(b.id)).map((f) => milestoneSticker(f, tally)),
    songs: [...tally.songs, ...waiting]
      .map(songSticker)
      .sort((a, b) => b.finish - a.finish || (b.next?.share ?? 1) - (a.next?.share ?? 1) || a.name.localeCompare(b.name)),
    secrets: SECRETS.map(({ id, name, how }): Sticker => {
      const got = tally.secrets.find((s) => s.id === id);
      return {
        key: `x:${id}`,
        kind: 'secret',
        id,
        // Nobody is told how a secret is found before they found it.
        name: got ? name : 'A secret',
        finish: got ? GLOW : -1,
        steps: got ? 1 : 0,
        label: '',
        ...(got ? { got: how, date: got.date } : {}),
        finishes: [],
      };
    }),
  };
}

export const allStickers = (c: Collection) => [...c.milestones, ...c.songs, ...c.secrets];

/**
 * What a player has stuck on, as anyone sent it: only what has the right shape, one sticker to a
 * place and each sticker once at a part. Undefined when it is no such thing at all.
 */
export function cleanStuck(v: unknown): StuckStickers | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const out: StuckStickers = {};
  for (const part of PARTS) {
    const list = (v as Record<string, unknown>)[part];
    if (!Array.isArray(list)) continue;
    const kept: StuckOn[] = [];
    for (const s of list.slice(0, STICKER_SPOTS) as Partial<StuckOn>[]) {
      const { spot, key, turn } = s ?? {};
      if (typeof key !== 'string' || !/^[msx]:./.test(key) || key.length > 200) continue;
      if (typeof spot !== 'number' || !Number.isInteger(spot) || spot < 0 || spot >= STICKER_SPOTS) continue;
      if (kept.some((k) => k.spot === spot || k.key === key)) continue;
      const by = typeof turn === 'number' && Number.isFinite(turn) ? ((Math.round(turn) % 360) + 360) % 360 : 0;
      kept.push({ spot, key, ...(by ? { turn: by } : {}) });
    }
    if (kept.length) out[part] = kept;
  }
  return out;
}

/** What is stuck on as it looks: each sticker with the finish it has in this collection, without those not earned in it. */
export function wornFrom(stuck: StuckStickers, collection: Collection): WornStickers | undefined {
  const all = new Map(allStickers(collection).map((s) => [s.key, s]));
  const out: WornStickers = {};
  for (const part of PARTS) {
    const worn = (stuck[part] ?? []).flatMap((on): WornSticker[] => {
      const s = all.get(on.key);
      if (!s || !isEarned(s.finish)) return [];
      return [{ ...on, finish: s.finish, label: s.label, ...(s.kind === 'song' ? { name: s.name, artist: s.artist } : {}) }];
    });
    if (worn.length) out[part] = worn;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The stickers that went a step further between two collections: a song's own first, then the ones whose finish changed. */
export function newlyEarned(before: Collection, after: Collection): { sticker: Sticker; was: Finish | -1 }[] {
  const old = new Map(allStickers(before).map((s) => [s.key, s]));
  const kinds = { song: 0, secret: 1, milestone: 2 };
  return allStickers(after)
    .filter((s) => s.steps > (old.get(s.key)?.steps ?? 0))
    .map((sticker) => ({ sticker, was: old.get(sticker.key)?.finish ?? (-1 as const) }))
    .sort(
      (a, b) =>
        kinds[a.sticker.kind] - kinds[b.sticker.kind] ||
        Number(b.sticker.finish > b.was) - Number(a.sticker.finish > a.was) ||
        b.sticker.finish - a.sticker.finish,
    );
}
